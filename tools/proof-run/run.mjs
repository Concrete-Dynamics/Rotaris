#!/usr/bin/env node
// `pnpm proofs:run` — one build, then the named proof suites several at a time.
//
// A proof launches the built application against a scratch profile of its own under `.proof/<id>/`, so two proofs
// share nothing but the build and the host. Run one after another, the suites a change touches took about an hour
// (the owner, 2026-11-20); eight of them side by side took the time of the slowest, each no slower than alone. So
// this builds once, passes `--skip-build` to every proof whose registry record lists it, and keeps `--jobs` of them
// running until none is left. A red stops nothing: every proof runs to its end and the summary names each red, so one
// run reads the whole suite.
//
// A proof that went red beside others is then run again alone, one at a time, which is how a proof is defined to run:
// two of twenty-four went red only beside seven neighbours on the day this was measured (a link's click, a sampler's
// window). The reading alone decides, and the summary says which proofs needed it, so a suite that cannot stand
// neighbours is seen and not hidden. The exit status is 1 when any proof was red alone. A failure that is plainly
// systemic (every proof red, or two or more reds failing with the same error) is NOT re-run alone: it is red, said to be
// systemic, and the machine or the build is what to fix.
//
// A proof that rewrites the tree it runs in (the registry's `exclusive` field: directive-proof moves the register aside
// and regenerates the symbols) never runs beside another: it runs last, alone, once.
//
//   pnpm proofs:run <proof-id>…        the named proofs (`<id>:<scenario>[,…]` runs a proof's scenarios alone — PARTIAL)
//   pnpm proofs:run --plan             the proofs `pnpm verify:plan --strict` names for the diff (--base=<ref> is passed
//                                      on); it refuses while the plan says REVIEW REQUIRED, until --reviewed (naming any
//                                      extra ids) — a person's local reading; CI's proof job (`ci.mjs`) never passes it
//   pnpm proofs:run --smoke            the readiness smoke: preflight, build, then the registry's `smoke` scenarios
//   --jobs=<n>                         how many run at once (default: a third of the cores, at least one)
//   --no-build                         the build is already current; every proof is still told to skip its own
//   --dry-run                          say what would run and what it needs first, and run nothing
//
// What is planned is read strictly (`readPlan`): an unreadable or incomplete plan, a planner that failed, a proof the
// registry does not hold or never runs unattended stop the run with exit 2 before anything is built. One preflight
// (`pnpm preflight`'s own checks, for exactly the proofs that will run) precedes the build; a failed check stops the run
// before anything is built or launched. A proof the host is not in its registry `platforms` is OWED elsewhere (named,
// never silent; incomplete batches exit 2); a proof whose requirement this host cannot meet unattended (`hostSupport`: a
// package to build, an endpoint, a requirement no rule reads) and the registry's `manual` entries are refused.
//
// Each proof's output goes to `.proof/proofs-run/<id>.log`, bounded to its first and last few KiB (the proof's own
// evidence stays under `.proof/<id>/`), and `.proof/proofs-run/results.json` holds the run, rewritten after every proof
// and removed before the preflight, so an earlier run's never stands for this one: the ids planned, `interrupted` (the
// signal that ended it, `UNFINISHED` while it runs, null only once it reached its end), `partial`, `owed`, `complete`,
// per proof its exit status and duration, under `alone` the second reading where one was taken (`<id>.alone.log`),
// `exclusive: true` on a proof that ran alone by design, and at the end the `verdict` the exit status reads.
// `durations.json` beside it orders the next run longest first. A proof records itself in the development-time store as it does alone.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EXCLUSIVE, MANUAL_ONLY, PROOFS, SMOKE } from '../proof-registry/registry.mjs';
import { formatReport, runPreflight } from '../../apps/desktop/scripts/preflight.mjs';

export { EXCLUSIVE };

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const USAGE = `pnpm proofs:run [--plan [--reviewed] [--base=<ref>] | --smoke | --full | <proof-id>[:<scenario>,…]…] [--jobs=<n>] [--no-build] [--dry-run]

  one preflight, one build, then the named proof suites side by side; a red stops nothing and the summary names each one
  --plan       the proofs pnpm verify:plan names for the diff; refused while it says REVIEW REQUIRED unless --reviewed
  --reviewed   the review-required paths were read; ids named beside --plan are added to the plan's proofs
  --smoke      the built desktop app's readiness smoke (preflight, build, the registry's smoke scenarios) — not a suite pass
  --full       all automatic proof suites for this host; requires their prerequisites, never calls live endpoints
  --jobs=<n>   how many run at once (default: a third of the cores, at least one)
  --no-build   skip the build (it is current); each proof still skips its own
  --dry-run    name what would run and what it needs first, and run nothing
`;

/** Whether the runner may start an entry: a proof, and not one the registry marks `manual`. @param {{ id: string, manual?: string }} record */
const unattended = (record) => record.id.endsWith('-proof') && record.manual === undefined;

/** Never run by this runner, named or planned: the registry's `manual` entries and its entries that are no proof (the UI tools a person drives). */
export const NOT_UNATTENDED = Object.freeze(PROOFS.filter((record) => !unattended(record)).map((record) => record.id));

/** What `interrupted` reads while the run has not reached its end: a file left by a killed run is never green. */
export const UNFINISHED = 'unfinished: the run did not reach its end';

/**
 * What an unattended run can do about a requirement a registry record names: `install` it before the run (CI's step,
 * `pnpm code-intel:bundle`), leave it to the `host` (the preflight checks it), ignore one only a `flag` this runner
 * never passes asks for, or find it unmet — a package (`artifact`) no unattended run builds, an endpoint (`never`), or a
 * requirement no rule here reads (`unknown`, and the test beside this file keeps that set empty).
 * @param {string} requirement
 * @returns {{ kind: 'install' | 'host' | 'flag' | 'artifact' | 'never' | 'unknown' }}
 */
export function requirementRule(requirement) {
  if (requirement === 'code-intelligence bundle') return { kind: 'install' };
  if (requirement === 'a Rust toolchain (`cargo`)') return { kind: 'host' };
  if (requirement.startsWith('a packaged build for `--packaged`')) return { kind: 'flag' };
  if (requirement.startsWith('an installed Debian package ')) return { kind: 'artifact' };
  if (requirement === 'a registered endpoint with a stored key') return { kind: 'never' };
  return { kind: 'unknown' };
}

/**
 * Whether `pnpm package` has left a Debian package where linux-acceptance-proof looks for one. Whether it is installed is
 * the proof's own reading, and its refusal says so: an unattended run installs nothing.
 */
function debBuilt() {
  const dir = join(repo, 'apps', 'desktop', 'release');
  return existsSync(dir) && readdirSync(dir).some((f) => /^Rotaris-.*-linux-x86_64\.deb$/.test(f));
}

/**
 * What these proofs need on this host before an unattended run, and which of them it cannot run at all. An unsupported
 * proof is never skipped: the caller refuses the run and names it.
 * @param {readonly string[]} ids
 * @param {{ platform?: string, registry?: ReadonlyArray<{ id: string, platforms: readonly string[], requires: readonly string[] }>, packageBuilt?: boolean }} [options]
 * @returns {{ prerequisites: string[], unsupported: Array<{ id: string, reason: string }> }}
 */
export function hostSupport(ids, { platform = process.platform, registry = PROOFS, packageBuilt = debBuilt() } = {}) {
  /** @type {Set<string>} */
  const prerequisites = new Set();
  /** @type {Array<{ id: string, reason: string }>} */
  const unsupported = [];
  for (const id of ids) {
    const record = registry.find((p) => p.id === id);
    if (record === undefined) { unsupported.push({ id, reason: 'not a proof the registry knows (tools/proof-registry/registry.mjs)' }); continue; }
    if (NOT_UNATTENDED.includes(id)) { unsupported.push({ id, reason: 'never run unattended (AGENTS.md): run it by hand, where its own rules allow' }); continue; }
    if (!record.platforms.includes(platform)) { unsupported.push({ id, reason: `runs to its end on ${record.platforms.join(', ')} only, not ${platform}` }); continue; }
    for (const requirement of record.requires) {
      const { kind } = requirementRule(requirement);
      if (kind === 'install') prerequisites.add(requirement);
      else if (kind === 'artifact' && !packageBuilt) unsupported.push({ id, reason: `needs ${requirement}; an unattended run builds no package` });
      else if (kind === 'never') unsupported.push({ id, reason: `needs ${requirement}` });
      else if (kind === 'unknown') unsupported.push({ id, reason: `no rule reads "${requirement}"; the runner does not guess what it needs` });
    }
  }
  return { prerequisites: [...prerequisites].sort(), unsupported };
}

/** The planner's command: verify:plan as JSON, strict, against `base` when one is named. @param {string | null} base */
export const plannerCommand = (base) => [join(repo, 'tools', 'verify-plan', 'plan.mjs'), '--json', '--strict', ...(base === null ? [] : [`--base=${base}`])];

/** How many proofs run at once by default: a third of the cores, where eight ran side by side on 24 without one slowing. @param {number} cores */
export const defaultJobs = (cores) => Math.max(1, Math.floor(cores / 3));

/**
 * @param {string[]} args
 * @returns {{ ids: string[], plan: boolean, base: string | null, jobs: number | null, build: boolean, smoke: boolean, full: boolean, reviewed: boolean, dryRun: boolean, help: boolean, unknown: string[] }}
 */
export function parseArgs(args) {
  /** @type {ReturnType<typeof parseArgs>} */
  const parsed = { ids: [], plan: false, base: null, jobs: null, build: true, smoke: false, full: false, reviewed: false, dryRun: false, help: false, unknown: [] };
  for (const a of args) {
    if (a === '--help' || a === '-h') parsed.help = true;
    else if (a === '--plan') parsed.plan = true;
    else if (a === '--smoke') parsed.smoke = true;
    else if (a === '--full') parsed.full = true;
    else if (a === '--reviewed') parsed.reviewed = true;
    else if (a === '--no-build') parsed.build = false;
    else if (a === '--dry-run') parsed.dryRun = true;
    else if (a.startsWith('--base=')) parsed.base = a.slice('--base='.length);
    else if (/^--jobs=[1-9]\d*$/.test(a)) parsed.jobs = Number(a.slice('--jobs='.length));
    else if (a.startsWith('-')) parsed.unknown.push(a);
    else parsed.ids.push(a);
  }
  return parsed;
}

/**
 * `id` or `id:scenario[,…]`. A scenario list is a PARTIAL run and only a proof whose registry flags include `--only` takes it.
 * @param {string} arg
 * @returns {{ id: string, only: string | null }}
 */
export function splitSelector(arg) {
  const at = arg.indexOf(':');
  return at < 0 ? { id: arg, only: null } : { id: arg.slice(0, at), only: arg.slice(at + 1) };
}

/**
 * The command that runs one proof without its own build: the `node <script>` its pnpm script names, and
 * `--skip-build` where the registry says the script reads it (a script that does not builds nothing itself), and
 * `--only=<scenarios>` where a selector names them and the registry says the script reads it.
 * @param {string} id
 * @param {Record<string, string>} scripts the root package's scripts
 * @param {ReadonlyArray<{ id: string, flags: readonly string[] }>} [registry]
 * @param {string | null} [only]
 * @returns {{ file: string, args: string[] }}
 */
export function commandFor(id, scripts, registry = PROOFS, only = null) {
  const record = registry.find((p) => p.id === id);
  if (!record) throw new Error(`${id} is not a proof the registry knows (tools/proof-registry/registry.mjs)`);
  const m = /^node (\S+\.mjs)$/.exec(scripts[id] ?? '');
  if (!m) throw new Error(`${id}'s pnpm script is not \`node <script>.mjs\`: ${scripts[id] ?? '(none)'}`);
  const reads = (/** @type {string} */ flag) => record.flags.some((f) => f.split(/[ =]/)[0] === flag);
  if (only !== null && !reads('--only')) throw new Error(`${id} has no scenarios to select (its registry flags hold no --only)`);
  return { file: /** @type {string} */ (m[1]), args: [...(reads('--skip-build') ? ['--skip-build'] : []), ...(only === null ? [] : [`--only=${only}`])] };
}

/**
 * Which of the ids this host runs to its end on, and which are owed on another host (the registry's `platforms`).
 * @param {readonly string[]} ids
 * @param {string} [platform]
 * @param {ReadonlyArray<{ id: string, platforms: readonly string[] }>} [registry]
 */
export function hostSplit(ids, platform = process.platform, registry = PROOFS) {
  const hosts = (/** @type {string} */ id) => registry.find((p) => p.id === id)?.platforms ?? [];
  return { hosted: ids.filter((id) => hosts(id).includes(platform)), owed: ids.filter((id) => !hosts(id).includes(platform)).map((id) => ({ id, platforms: [...hosts(id)] })) };
}

/** @param {string} [platform] */
export function hostSuite(platform = process.platform) {
  return PROOFS.filter((p) => unattended(p) && p.platforms.includes(platform)).map((p) => p.id);
}

/**
 * A plan is the whole suite only when nobody has to read anything: its review and unmapped paths are the reasons a plan
 * may name too few proofs. Unless `reviewed`, they stop the run (every one named); manual proofs the plan could not
 * schedule are named either way.
 * @param {{ proofs: string[], manual?: string[], review: Array<{ path: string, reason: string }>, unknown: string[] }} plan
 * @param {boolean} reviewed
 * @returns {{ ids: string[], problems: string[], manual: string[] }}
 */
export function gatePlan(plan, reviewed) {
  const problems = reviewed ? [] : [
    ...plan.review.map((r) => `${r.path}: ${r.reason}`),
    ...plan.unknown.filter((u) => !plan.review.some((r) => r.path === u)).map((u) => `${u}: unmapped path`),
  ];
  return { ids: plan.proofs, problems, manual: plan.manual ?? [] };
}

/**
 * The proofs a plan names, read strictly: the planner's output as `plannerCommand` prints it and the status it exited
 * with. A plan with a review or an unmapped path is refused even beside the proofs it names, unless a person read it
 * (`reviewed`, local alone); so is output that is not a whole plan, a planner that failed, an exit 2 with nothing to
 * review, and a proof the registry does not hold or this runner never runs. Only a plan with nothing to review may name
 * no proof.
 * @param {{ status: number | null, stdout: string, stderr: string }} planned
 * @param {{ registry?: ReadonlyArray<{ id: string }>, reviewed?: boolean }} [options]
 * @returns {{ ok: true, ids: string[], base: string | null, manual: string[] } | { ok: false, reason: string }}
 */
export function readPlan({ status, stdout, stderr }, { registry = PROOFS, reviewed = false } = {}) {
  if (status !== 0 && status !== 2) return { ok: false, reason: `verify:plan exited ${status}: ${(stderr || stdout).trim() || 'nothing said'}` };
  /** @type {any} */
  let plan;
  try {
    plan = JSON.parse(stdout);
  } catch {
    return { ok: false, reason: `the plan is unreadable: ${stdout.trim().slice(0, 200) || '(empty)'}` };
  }
  const strings = (/** @type {unknown} */ v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  if (plan === null || typeof plan !== 'object' || !Array.isArray(plan.paths) || !strings(plan.proofs) || !Array.isArray(plan.review)
    || !strings(plan.unknown) || (plan.manual !== undefined && !strings(plan.manual))) {
    return { ok: false, reason: 'the plan is incomplete: it lacks paths, proofs, review or unknown' };
  }
  const gate = gatePlan(plan, reviewed);
  if (gate.problems.length > 0) {
    return { ok: false, reason: `the plan says REVIEW REQUIRED, so its proofs may be too few — map these paths (tools/verify-plan/map.mjs) or name their suites; no proof ran:\n${gate.problems.map((p) => `  ${p}`).join('\n')}` };
  }
  if (status === 2 && plan.review.length === 0 && plan.unknown.length === 0) return { ok: false, reason: 'verify:plan exited 2 with nothing to review' };
  const unknownIds = gate.ids.filter((id) => !registry.some((p) => p.id === id));
  if (unknownIds.length > 0) return { ok: false, reason: `the plan names proofs the registry does not know: ${unknownIds.join(', ')}` };
  const refused = gate.ids.filter((id) => NOT_UNATTENDED.includes(id));
  if (refused.length > 0) return { ok: false, reason: `the plan names proofs never run unattended: ${refused.join(', ')}` };
  return { ok: true, ids: [...gate.ids], base: typeof plan.base === 'string' ? plan.base : null, manual: [...gate.manual] };
}

/** Longest first, so the slowest proof starts at once and the run ends near the time of the longest; unknown durations start first. @param {readonly string[]} ids @param {Record<string, number>} durations */
export function orderByDuration(ids, durations) {
  const weight = (/** @type {string} */ id) => durations[id] ?? Number.POSITIVE_INFINITY;
  return ids.map((id, i) => ({ id, i })).sort((a, b) => weight(b.id) - weight(a.id) || a.i - b.i).map((x) => x.id);
}

/** The last error-looking line of a log with the numbers, paths and timings taken out, so two reds of one cause read alike. @param {string} log */
export function failureSignature(log) {
  const lines = log.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  const line = [...lines].reverse().find((l) => /error|exited|overran|absent|not found|cannot|failed/i.test(l)) ?? '';
  return line.replace(/[A-Za-z]:[\\/][^\s"')]+|\/[^\s"')]+/g, '<path>').replace(/\d+(\.\d+)?/g, '#').slice(0, 160);
}

/** Reds that a second reading alone cannot explain: every proof red, or two or more failing with the same error. @param {number} total @param {ReadonlyArray<{ id: string, signature: string }>} reds */
export function systemicReds(total, reds) {
  if (reds.length < 2) return false;
  if (reds.length === total) return true;
  const counts = new Map();
  for (const r of reds) if (r.signature) counts.set(r.signature, (counts.get(r.signature) ?? 0) + 1);
  return [...counts.values()].some((n) => n >= 2);
}

/** A log sink keeping the first `head` and last `tail` bytes of what is written; the rest is counted, not kept. @param {string} file @param {number} [head] @param {number} [tail] */
export function boundedLog(file, head = 64 * 1024, tail = 64 * 1024) {
  /** @type {Buffer[]} */ const start = [];
  /** @type {Buffer[]} */ const end = [];
  let startSize = 0;
  let endSize = 0;
  let omitted = 0;
  return {
    /** @param {Buffer | string} chunk */
    write(chunk) {
      let buf = Buffer.from(chunk);
      if (startSize < head) { const take = buf.subarray(0, head - startSize); start.push(take); startSize += take.length; buf = buf.subarray(take.length); }
      if (buf.length === 0) return;
      end.push(buf); endSize += buf.length;
      while (endSize > tail) {
        const first = /** @type {Buffer} */ (end[0]);
        const drop = Math.min(first.length, endSize - tail);
        if (drop === first.length) end.shift();
        else end[0] = first.subarray(drop);
        endSize -= drop;
        omitted += drop;
      }
    },
    /** @returns {string} the kept text, with a marker where bytes were left out */
    end() {
      const text = `${Buffer.concat(start).toString()}${omitted > 0 ? `\n… ${omitted} bytes omitted (the proof's own evidence is under .proof/) …\n` : ''}${Buffer.concat(end).toString()}`;
      writeFileSync(file, text);
      return text;
    },
  };
}

/**
 * @typedef {{ id: string, status: number | null, signal: string | null, durationMs: number, systemic?: boolean, exclusive?: boolean, alone?: { status: number | null, signal: string | null, durationMs: number } }} ProofResult
 * @typedef {'beside' | 'alone' | 'exclusive'} Mode
 */

/**
 * Keep `jobs` proofs running until every id has run, or a stop is asked for (`stopped`: nothing more starts, and an id
 * never started has no result); results come back in the order given. A start that throws is a red of that proof, not
 * of the run.
 * @param {{ ids: readonly string[], jobs: number, start: (id: string) => Promise<{ status: number | null, signal?: string | null }>, now?: () => number, stopped?: () => boolean, onEnd?: (result: ProofResult) => void }} options
 * @returns {Promise<ProofResult[]>}
 */
export async function runPool({ ids, jobs, start, now = Date.now, stopped = () => false, onEnd = () => undefined }) {
  /** @type {ProofResult[]} */
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < ids.length && !stopped()) {
      const index = next;
      next += 1;
      const id = /** @type {string} */ (ids[index]);
      const began = now();
      /** @type {{ status: number | null, signal?: string | null }} */
      let ended;
      try {
        ended = await start(id);
      } catch {
        ended = { status: null, signal: null };
      }
      const result = { id, status: ended.status, signal: ended.signal ?? null, durationMs: now() - began };
      results[index] = result;
      onEnd(result);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, ids.length)) }, worker));
  return results.filter((r) => r !== undefined);
}

/**
 * The whole run in its three phases: every proof but the exclusive ones, `jobs` at a time; each red among them again,
 * alone, one at a time — only where they ran beside others, and never when `systemic` calls the reds one cause (they
 * stay red, marked `systemic`); then each exclusive proof, alone, once. A stop asked for (`stopped`, a signal) starts
 * nothing more. Results come back in the order given, an id that never started without one.
 * @param {{ ids: readonly string[], jobs: number, start: (id: string, mode: Mode) => Promise<{ status: number | null, signal?: string | null }>, now?: () => number, stopped?: () => boolean, systemic?: (reds: ProofResult[], total: number) => boolean, onEnd?: (result: ProofResult, mode: Mode) => void }} options
 * @returns {Promise<ProofResult[]>}
 */
export async function runAll({ ids, jobs, start, now = Date.now, stopped = () => false, systemic = () => false, onEnd = () => undefined }) {
  const shared = ids.filter((id) => !EXCLUSIVE.includes(id));
  const exclusive = ids.filter((id) => EXCLUSIVE.includes(id));
  const beside = await runPool({ ids: shared, jobs, start: (id) => start(id, 'beside'), now, stopped, onEnd: (r) => onEnd(r, 'beside') });
  const again = beside.filter((r) => r.status !== 0);
  if (jobs > 1 && shared.length > 1 && again.length > 0 && !stopped()) {
    if (systemic(again, beside.length)) {
      for (const r of again) r.systemic = true;
    } else {
      const alone = await runPool({ ids: again.map((r) => r.id), jobs: 1, start: (id) => start(id, 'alone'), now, stopped, onEnd: (r) => onEnd(r, 'alone') });
      for (const second of alone) {
        const first = /** @type {ProofResult} */ (again.find((r) => r.id === second.id));
        first.alone = { status: second.status, signal: second.signal, durationMs: second.durationMs };
      }
    }
  }
  /** @type {ProofResult[]} */
  let last = [];
  if (exclusive.length > 0 && !stopped()) {
    last = (await runPool({ ids: exclusive, jobs: 1, start: (id) => start(id, 'exclusive'), now, stopped, onEnd: (r) => onEnd({ ...r, exclusive: true }, 'exclusive') }))
      .map((r) => ({ ...r, exclusive: true }));
  }
  const byId = new Map([...beside, ...last].map((r) => [r.id, r]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** @param {number} ms */
const seconds = (ms) => `${(ms / 1000).toFixed(0)}s`;

/** Whether a proof counts as green: green beside the others, or green alone after a red there. @param {ProofResult} r */
export const isGreen = (r) => r.status === 0 || r.alone?.status === 0;

/**
 * Whether a reading is one a launch can give: an integer exit status and no signal, a signal and no status, or neither
 * (a proof that could not be started, `runPool` — red, not broken) — and a finite duration.
 * @param {unknown} r
 */
function wellFormed(r) {
  if (r === null || typeof r !== 'object') return false;
  const { status, signal, durationMs } = /** @type {{ status?: unknown, signal?: unknown, durationMs?: unknown }} */ (r);
  const reading = (Number.isInteger(status) && signal === null) || (status === null && (signal === null || typeof signal === 'string'));
  return reading && typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0;
}

/**
 * @typedef {{ ok: boolean, interrupted: string | null, missing: string[], repeated: string[], unplanned: string[], broken: string[], red: string[] }} Verdict
 */

/**
 * The run's verdict over what was planned, the one the exit status and CI's results step both read. Green only when the
 * run reached its end uninterrupted and every planned proof has exactly one well-formed result, and that result is
 * green; a missing, repeated, unplanned, malformed or red result is named, and none of them is ever green. A plan of no
 * proof with no result is green: nothing was owed.
 * @param {{ planned: readonly string[], results: readonly unknown[], interrupted?: string | null }} run
 * @returns {Verdict}
 */
export function verdict({ planned, results, interrupted = null }) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {string[]} */ const unplanned = [];
  /** @type {string[]} */ const broken = [];
  /** @type {string[]} */ const red = [];
  for (const [i, r] of results.entries()) {
    const id = r !== null && typeof r === 'object' && typeof (/** @type {{ id?: unknown }} */ (r)).id === 'string' ? /** @type {{ id: string }} */ (r).id : null;
    if (id === null) { broken.push(`result ${i + 1} (no id)`); continue; }
    seen.set(id, (seen.get(id) ?? 0) + 1);
    if (!planned.includes(id) && !unplanned.includes(id)) unplanned.push(id);
    const alone = /** @type {{ alone?: unknown }} */ (r).alone;
    if (!wellFormed(r) || (alone !== undefined && !wellFormed(alone))) { broken.push(id); continue; }
    if (!isGreen(/** @type {ProofResult} */ (r))) red.push(id);
  }
  /** @type {string[]} */ const missing = [];
  /** @type {string[]} */ const repeated = [];
  for (const [i, id] of planned.entries()) {
    if (planned.indexOf(id) !== i) { if (!repeated.includes(id)) repeated.push(id); continue; }
    const n = seen.get(id) ?? 0;
    if (n === 0) missing.push(id);
    else if (n > 1 && !repeated.includes(id)) repeated.push(id);
  }
  const ok = interrupted === null && [missing, repeated, unplanned, broken, red].every((list) => list.length === 0);
  return { ok, interrupted, missing, repeated, unplanned, broken, red };
}

/** What keeps a verdict from green, beyond the reds the summary names, one line each. @param {Verdict} v */
export function verdictLines(v) {
  /** @type {string[]} */
  const lines = [];
  if (v.interrupted !== null) {
    lines.push(v.interrupted.startsWith('SIG')
      ? `interrupted by ${v.interrupted}: the run is incomplete, and an incomplete run is never green`
      : `${v.interrupted}: an incomplete run is never green`);
  }
  if (v.missing.length > 0) lines.push(`no result for ${v.missing.join(', ')}`);
  if (v.repeated.length > 0) lines.push(`more than one result for ${v.repeated.join(', ')}`);
  if (v.unplanned.length > 0) lines.push(`a result for what was not planned: ${v.unplanned.join(', ')}`);
  if (v.broken.length > 0) lines.push(`a malformed result: ${v.broken.join(', ')}`);
  return lines;
}

/** The summary: one line per proof, then the count, the reds, and the proofs that were green only alone. @param {readonly ProofResult[]} results @param {number} wallMs */
export function summary(results, wallMs) {
  const how = (/** @type {{ status: number | null, signal: string | null }} */ r) => r.signal ?? `exit ${r.status}`;
  const lines = results.map((r) => {
    if (r.exclusive) return `  ${r.status === 0 ? 'green' : 'RED  '}  ${r.id}  ${seconds(r.durationMs)}  (exclusive, alone${r.status === 0 ? '' : `; ${how(r)}`})`;
    if (r.status === 0) return `  green  ${r.id}  ${seconds(r.durationMs)}`;
    const beside = `${seconds(r.durationMs)}  (${how(r)})`;
    if (r.alone === undefined) return `  RED    ${r.id}  ${beside}${r.systemic ? '  systemic: not re-run alone' : ''}`;
    return `  ${r.alone.status === 0 ? 'green' : 'RED  '}  ${r.id}  ${beside} beside the others; alone ${seconds(r.alone.durationMs)}${r.alone.status === 0 ? '' : `  (${how(r.alone)})`}`;
  });
  const red = results.filter((r) => !isGreen(r));
  const onlyAlone = results.filter((r) => r.status !== 0 && r.alone?.status === 0);
  const sum = results.reduce((a, r) => a + r.durationMs, 0);
  lines.push(`proofs:run: ${results.length - red.length} green, ${red.length} red in ${seconds(wallMs)} (${seconds(sum)} one after another)`);
  if (onlyAlone.length > 0) lines.push(`proofs:run: green only alone: ${onlyAlone.map((r) => r.id).join(', ')}`);
  if (red.length > 0) lines.push(`proofs:run: red: ${red.map((r) => r.id).join(', ')}`);
  return lines.join('\n');
}

/** As `tools/verify-plan/plan.mjs` has it: true when this module is the entry point. @param {string | undefined} argv1 */
function isMainModule(argv1) {
  return argv1 !== undefined && import.meta.url === pathToFileURL(resolve(argv1)).href;
}

if (isMainModule(process.argv[1])) {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.help) { process.stdout.write(USAGE); process.exit(0); }
  /** @param {string} message */
  const refuse = (message) => { process.stderr.write(`proofs:run: ${message}\n`); process.exit(2); };
  const modes = [parsed.plan, parsed.smoke, parsed.full, parsed.ids.length > 0 && !parsed.plan].filter(Boolean).length;
  if (parsed.unknown.length > 0) refuse(`unknown argument ${parsed.unknown.join(' ')}\n${USAGE}`);
  if (modes !== 1 || (parsed.plan && parsed.ids.length > 0 && !parsed.reviewed) || (parsed.reviewed && !parsed.plan) || (parsed.base !== null && !parsed.plan)) {
    refuse(`name the proofs, or pass --plan (ids beside it only with --reviewed), --full or --smoke\n${USAGE}`);
  }
  const scripts = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).scripts;
  /** @type {{ id: string, only: string | null }[]} */
  let wanted = parsed.ids.map(splitSelector);
  const partial = parsed.smoke || wanted.some((w) => w.only !== null);
  if (parsed.smoke) wanted = SMOKE.map((s) => ({ id: s.id, only: s.only.join(',') }));
  if (parsed.full) wanted = hostSuite().map((id) => ({ id, only: null }));
  if (parsed.plan) {
    const planned = spawnSync(process.execPath, plannerCommand(parsed.base), { cwd: repo, encoding: 'utf8' });
    const read = readPlan({ status: planned.status, stdout: planned.stdout ?? '', stderr: planned.stderr ?? '' }, { reviewed: parsed.reviewed });
    if (!read.ok) {
      process.stderr.write(`proofs:run: ${read.reason}\n${parsed.reviewed ? '' : 'proofs:run: read the paths, then map them, or re-run with --reviewed (naming any extra proofs) — a local reading; the pull request\'s proof job never takes it\n'}`);
      process.exit(2);
    }
    if (wanted.some((w) => w.only !== null)) refuse('a scenario selector never narrows a plan');
    wanted = [...new Set([...read.ids, ...wanted.map((w) => w.id)])].map((id) => ({ id, only: null }));
    for (const id of read.manual) process.stdout.write(`proofs:run: ${id} is manual (never automatic) — not run; run it by hand if the change needs it\n`);
    if (wanted.length === 0) { process.stdout.write('proofs:run: the plan names no proof, and asks for no review\n'); process.exit(0); }
  }
  const manual = wanted.filter((w) => MANUAL_ONLY.includes(w.id));
  if (manual.length > 0) refuse(`${manual.map((w) => w.id).join(', ')} is manual: never automatic, it spends money or needs the owner (AGENTS.md, "The live run")`);
  if (new Set(wanted.map((w) => w.id)).size !== wanted.length) refuse('name each proof once; combine scenarios with commas');
  const split = hostSplit(wanted.map((w) => w.id));
  const unknown = split.owed.filter((o) => !o.platforms.length);
  if (unknown.length) refuse(`unknown proofs: ${unknown.map((o) => o.id).join(', ')}`);
  const owed = split.owed;
  wanted = wanted.filter((w) => split.hosted.includes(w.id));
  const ids = wanted.map((w) => w.id);
  // What this host cannot meet unattended is never skipped: the run is refused, before a preflight or a build.
  const support = hostSupport(ids);
  if (support.unsupported.length > 0) {
    refuse(`not runnable unattended on ${process.platform} — run these where they can run, or say why they do not apply; no proof ran:\n${support.unsupported.map((u) => `  ${u.id}: ${u.reason}`).join('\n')}`);
  }
  /** @type {Map<string, { file: string, args: string[] }>} */
  const commands = new Map();
  try {
    for (const w of wanted) commands.set(w.id, commandFor(w.id, scripts, PROOFS, w.only));
  } catch (error) {
    refuse(error instanceof Error ? error.message : String(error));
  }
  if (parsed.dryRun) {
    process.stdout.write(`proofs:run: would run ${ids.join(' ') || 'nothing'}${partial ? ' (PARTIAL)' : ''}${support.prerequisites.length > 0 ? `; needs first: ${support.prerequisites.join(', ')}` : ''}${owed.length > 0 ? `; owed on another host: ${owed.map((o) => o.id).join(', ')}` : ''}\n`);
    process.exit(0);
  }
  const output = join(repo, '.proof', 'proofs-run');
  mkdirSync(output, { recursive: true });
  const resultsFile = join(output, 'results.json');
  // A results file from an earlier run never stands for this one: gone before the preflight, rewritten as this run goes.
  rmSync(resultsFile, { force: true });
  // The single preflight for what will run: a failed check stops the run before a build or a launch.
  const report = runPreflight({ ids });
  if (!report.ok) { process.stderr.write(`${formatReport(report)}\nproofs:run: preflight failed — nothing was built or launched\n`); process.exit(2); }
  process.stdout.write(`proofs:run: preflight ok (${report.headline}${report.summary.warn > 0 ? `; ${report.summary.warn} warned — pnpm preflight ${ids.join(' ')} names them` : ''})\n`);
  for (const o of owed) process.stdout.write(`proofs:run: OWED on another host: ${o.id} (runs on ${o.platforms.join(', ')}; this is ${process.platform})\n`);
  if (ids.length === 0) refuse('nothing this host can run; the plan is incomplete');
  const durationsFile = join(output, 'durations.json');
  /** @type {Record<string, number>} */
  const durations = {};
  if (existsSync(durationsFile)) {
    try {
      const prior = JSON.parse(readFileSync(durationsFile, 'utf8'));
      for (const { id } of PROOFS) if (Number.isFinite(prior[id]) && prior[id] >= 0) durations[id] = prior[id];
    } catch (error) {
      process.stderr.write(`proofs:run: cannot read previous durations; using registry order: ${error}\n`);
    }
  }
  const jobs = parsed.jobs ?? defaultJobs(availableParallelism());
  const order = orderByDuration(ids, durations);
  const exclusive = ids.filter((id) => EXCLUSIVE.includes(id));
  process.stdout.write(`proofs:run: ${ids.length} proof(s)${partial ? ' (PARTIAL: not a pass of the whole suite)' : ''}, ${jobs} at a time, longest first${exclusive.length > 0 ? `, then ${exclusive.join(', ')} alone` : ''}; logs under ${output}\n`);
  if (parsed.build) {
    const pnpm = process.platform === 'win32' ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'pnpm run build'], { cwd: repo, stdio: 'inherit' }) : spawnSync('pnpm', ['run', 'build'], { cwd: repo, stdio: 'inherit' });
    if (pnpm.status !== 0) { process.stderr.write(`proofs:run: the build exited ${pnpm.status ?? pnpm.signal} — no proof ran\n`); process.exit(1); }
  }

  /** @type {Set<import('node:child_process').ChildProcess>} */
  const live = new Set();
  // A proof that is signalled takes every launch it started with it (docs/proofs/README.md, "How a proof launch is
  // bounded"), so ending the run is passing the signal on. The run is then incomplete, which its verdict says: nothing
  // more starts, and the exit status is never 0, whatever the proofs that finished read.
  /** @type {string | null} */
  let interrupted = null;
  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
    process.on(signal, () => { interrupted ??= signal; for (const child of live) child.kill(signal); });
  }
  /** The bounded text of each proof's log, by file name, for the failure's tail and its signature. @type {Map<string, string>} */
  const logs = new Map();
  /** @param {string} suffix */
  const starter = (suffix) => (/** @type {string} */ id) => new Promise((settle, fail) => {
    const { file, args } = /** @type {{ file: string, args: string[] }} */ (commands.get(id));
    const sink = boundedLog(join(output, `${id}${suffix}.log`));
    const child = spawn(process.execPath, [join(repo, file), ...args], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] });
    live.add(child);
    child.stdout.on('data', (chunk) => sink.write(chunk));
    child.stderr.on('data', (chunk) => sink.write(chunk));
    child.on('error', (error) => { live.delete(child); logs.set(`${id}${suffix}`, sink.end()); fail(error); });
    child.on('close', (status, signal) => { live.delete(child); logs.set(`${id}${suffix}`, sink.end()); settle({ status, signal }); });
  });
  const began = Date.now();
  /** What has ended so far, by id, for the file rewritten as the run goes. @type {Map<string, ProofResult>} */
  const ended = new Map();
  let done = 0;
  /** @param {ProofResult[]} results @param {Verdict | null} outcome */
  const save = (results, outcome) => {
    const body = outcome === null
      ? { planned: ids, interrupted: UNFINISHED, partial, owed, complete: false, jobs, wallMs: Date.now() - began, results }
      : { planned: ids, interrupted, partial, owed, complete: interrupted === null && !partial && owed.length === 0 && outcome.missing.length === 0, jobs, wallMs: Date.now() - began, results, verdict: outcome };
    writeFileSync(`${resultsFile}.tmp`, `${JSON.stringify(body, null, 2)}\n`);
    renameSync(`${resultsFile}.tmp`, resultsFile);
  };
  const progress = () => save(ids.flatMap((id) => ended.get(id) ?? []), null);
  /** @param {ProofResult} r @param {Mode} mode */
  const said = (r, mode) => {
    if (mode === 'alone') {
      const first = ended.get(r.id);
      if (first !== undefined) first.alone = { status: r.status, signal: r.signal, durationMs: r.durationMs };
    } else {
      ended.set(r.id, r);
      done += 1;
    }
    process.stdout.write(`  ${r.status === 0 ? 'green' : 'RED  '}  ${r.id}  ${seconds(r.durationMs)}${mode === 'alone' ? '  (alone)' : `  [${done}/${ids.length}]${mode === 'exclusive' ? '  (exclusive, alone)' : ''}`}\n`);
    if (r.status === 0) {
      if (!partial && mode !== 'alone') { durations[r.id] = r.durationMs; writeFileSync(durationsFile, `${JSON.stringify(durations)}\n`); }
    }
    else process.stdout.write(`${(logs.get(`${r.id}${mode === 'alone' ? '.alone' : ''}`) ?? '').trimEnd().split('\n').slice(-8).map((l) => `      | ${l}`).join('\n')}\n`);
    progress();
  };
  progress();
  const results = await runAll({
    ids: order,
    jobs,
    start: (id, mode) => starter(mode === 'alone' ? '.alone' : '')(id),
    stopped: () => interrupted !== null,
    systemic: (reds, total) => {
      const found = systemicReds(total, reds.map((r) => ({ id: r.id, signature: failureSignature(logs.get(r.id) ?? '') })));
      process.stdout.write(found
        ? `proofs:run: ${reds.length} of ${total} red; all failed or errors repeated. Stopping without serial retries; inspect the failures.\n`
        : `proofs:run: ${reds.length} red beside the others — each again, alone\n`);
      return found;
    },
    onEnd: said,
  });
  const wallMs = Date.now() - began;
  const outcome = verdict({ planned: ids, results, interrupted });
  save(results, outcome);
  process.stdout.write(`${[summary(results, wallMs), ...verdictLines(outcome).map((l) => `proofs:run: ${l}`)].join('\n')}\n`);
  const red = results.filter((r) => !isGreen(r));
  if (red.length > 0) process.stdout.write(`proofs:run: next: ${red.slice(0, 3).map((r) => `pnpm ${r.id} --skip-build`).join(' ; ')} (logs: ${output})\n`);
  if (partial) process.stdout.write('proofs:run: PARTIAL — green here is not a pass of the whole suite; the pull request\'s proof job runs the whole suites\n');
  if (owed.length > 0) process.stdout.write(`proofs:run: INCOMPLETE — owed on another host: ${owed.map((o) => o.id).join(', ')}\n`);
  process.exit(!outcome.ok ? 1 : owed.length > 0 ? 2 : 0);
}
