// @ts-check
/**
 * Independently selectable, timed scenarios for a proof script that runs several launches against one scratch profile.
 *
 * A proof such as `git-proof` is one profile and thirteen launches, and some launches read what an earlier one left
 * behind (the delete scenario removes the worktree the create scenario made). `--only=<scenario>[,…]` therefore takes
 * the scenarios named AND what they declare: `needs` (earlier scenarios whose state they read) and `closedBy` (a later
 * scenario that restores what this one leaves, so a selected scenario never poisons a neighbour). The scenarios pulled in
 * that way are named in the run, never hidden.
 *
 * Each scenario is timed, and the time is split between the expensive part (an Electron launch, wrapped in
 * `expensive()`) and the headless part (everything else: reading logs, probing the store, asserting), so a slow suite says
 * which of the two it is paying for. A run that selects fewer scenarios than the script has is PARTIAL: it says so, and
 * `results.json` carries `partial: true`; only the whole script is a proof of its area.
 *
 * Pure over an injected clock and logger. The script owns its scenarios and reads its own argv (`registry.test.ts` holds
 * the flags a script reads against the registry), so it hands `--only`'s value to `parseOnly` here.
 */

/** @typedef {{ name: string, needs?: readonly string[], closedBy?: string }} ScenarioSpec */
/** @typedef {{ name: string, status: 'passed' | 'failed', ms: number, launchMs: number, headlessMs: number, error?: string }} ScenarioTiming */

/**
 * `--only=a,b` → `['a', 'b']`; no flag → `null`. An empty list is an error, not "everything".
 * @param {string | undefined} argument the whole `--only=…` argument, or undefined
 * @returns {string[] | null}
 */
export function parseOnly(argument) {
  if (argument === undefined) return null;
  const names = argument.slice('--only='.length).split(',').map((name) => name.trim()).filter((name) => name !== '');
  if (names.length === 0) throw new Error('--only names no scenario');
  return names;
}

/**
 * The declaration is checked once: a prerequisite must exist and come earlier, a `closedBy` must exist and come later,
 * so the order the script runs in is the order the declaration holds and a selection can never need the future.
 * @param {readonly ScenarioSpec[]} specs
 */
function check(specs) {
  const index = new Map(specs.map((spec, i) => [spec.name, i]));
  if (index.size !== specs.length) throw new Error('a scenario is declared twice');
  for (const [i, spec] of specs.entries()) {
    for (const need of spec.needs ?? []) {
      const at = index.get(need);
      if (at === undefined || at >= i) throw new Error(`scenario ${spec.name} needs ${need}, which is not declared before it`);
    }
    if (spec.closedBy !== undefined) {
      const at = index.get(spec.closedBy);
      if (at === undefined || at <= i) throw new Error(`scenario ${spec.name} is closed by ${spec.closedBy}, which is not declared after it`);
    }
  }
}

/**
 * What a selection runs, in declaration order. `only === null` is every scenario.
 * @param {readonly ScenarioSpec[]} specs
 * @param {readonly string[] | null} only
 * @returns {{ requested: string[], names: string[], pulled: string[], partial: boolean }}
 */
export function resolveScenarios(specs, only) {
  check(specs);
  const all = specs.map((spec) => spec.name);
  if (only === null) return { requested: all, names: all, pulled: [], partial: false };
  for (const name of only) if (!all.includes(name)) throw new Error(`--only takes ${all.join(', ')}; got ${name}`);
  const byName = new Map(specs.map((spec) => [spec.name, spec]));
  const chosen = new Set(only);
  const queue = [...only];
  while (queue.length > 0) {
    const spec = /** @type {ScenarioSpec} */ (byName.get(/** @type {string} */ (queue.pop())));
    for (const next of [...(spec.needs ?? []), ...(spec.closedBy === undefined ? [] : [spec.closedBy])]) {
      if (!chosen.has(next)) { chosen.add(next); queue.push(next); }
    }
  }
  const names = all.filter((name) => chosen.has(name));
  return { requested: [...new Set(only)], names, pulled: names.filter((name) => !only.includes(name)), partial: names.length < all.length };
}

/**
 * The scenarios, one per line, for `--list`: what each needs and what closes it.
 * @param {readonly ScenarioSpec[]} specs
 */
export function listing(specs) {
  check(specs);
  return specs.map((spec) => {
    const notes = [...(spec.needs?.length ? [`needs ${spec.needs.join(', ')}`] : []), ...(spec.closedBy ? [`pulls in ${spec.closedBy}`] : [])];
    return notes.length === 0 ? spec.name : `${spec.name}  (${notes.join('; ')})`;
  }).join('\n');
}

/** @param {number} ms */
const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;

/**
 * @param {{ specs: readonly ScenarioSpec[], only: readonly string[] | null, now?: () => number, log?: (line: string) => void }} options
 */
export function createScenarios({ specs, only, now = Date.now, log = (line) => console.log(line) }) {
  const selection = resolveScenarios(specs, only);
  const selected = new Set(selection.names);
  /** @type {ScenarioTiming[]} */
  const timings = [];
  let launchMs = 0;
  if (selection.partial) {
    log(`scenarios: PARTIAL run — ${selection.names.join(', ')} of ${specs.length}${selection.pulled.length > 0 ? ` (pulled in by their declarations: ${selection.pulled.join(', ')})` : ''}; not a pass of the whole proof`);
  }
  return {
    ...selection,
    /** @param {string} name */
    has: (name) => selected.has(name),
    /**
     * The expensive part of a scenario — a launch — whose time is the scenario's `launchMs`.
     * @template T
     * @param {() => Promise<T>} fn
     * @returns {Promise<T>}
     */
    async expensive(fn) {
      const began = now();
      try {
        return await fn();
      } finally {
        launchMs += now() - began;
      }
    },
    /**
     * Run a scenario if it is selected, timed; a throw is recorded as failed and rethrown, never swallowed.
     * @param {string} name
     * @param {() => Promise<void>} body
     */
    async run(name, body) {
      if (!specs.some((spec) => spec.name === name)) throw new Error(`${name} is not a declared scenario`);
      if (!selected.has(name)) return;
      launchMs = 0;
      const began = now();
      /** @type {ScenarioTiming['status']} */
      let status = 'passed';
      /** @type {string | undefined} */
      let error;
      try {
        await body();
      } catch (caught) {
        status = 'failed';
        error = (caught instanceof Error ? caught.message : String(caught)).split('\n')[0];
        throw caught;
      } finally {
        const ms = now() - began;
        /** @type {ScenarioTiming} */
        const timing = { name, status, ms, launchMs, headlessMs: Math.max(0, ms - launchMs), ...(error === undefined ? {} : { error }) };
        timings.push(timing);
        log(`scenario ${name}: ${status} in ${seconds(ms)} (launch ${seconds(launchMs)}, headless ${seconds(timing.headlessMs)})`);
      }
    },
    /** What `results.json` records: the selection, whether it was partial, and each scenario's time. */
    report: () => ({ requested: selection.requested, selected: selection.names, pulled: selection.pulled, partial: selection.partial, scenarios: [...timings] }),
  };
}
