#!/usr/bin/env node
// @ts-check
// CI's side of the proof run (`.github/workflows/ci.yml`; the owner, 2026-12-15: the proofs a change owes run as a
// pull request's check, on a GitHub-hosted machine, and the merge waits for them). One command per step:
//
//   node tools/proof-run/ci.mjs identity   the commit the job tests, on the run's page: HEAD is the event's commit, the
//                                          clone is whole and the tree clean, and on a pull request HEAD is GitHub's test
//                                          merge whose parents are exactly the event's base and head (B, H), its tree T.
//                                          Any difference fails the step — a base that moved since the event asks for a
//                                          new event, never a re-run of this one.
//   node tools/proof-run/ci.mjs plan       the proofs `pnpm verify:plan --json --strict` names for that test merge
//                                          against B, read as `pnpm proofs:run` reads a plan (`readPlan`) and held to
//                                          this host (`hostSupport`): a review, an unmapped path, a plan against another
//                                          base or a proof this host cannot run unattended fails the step (exit 2) and
//                                          says why. The ids and whether the code-intelligence bundle is needed go to
//                                          the step's outputs (`ids`, `bundle`). linux-acceptance-proof alone is set
//                                          apart (`SEPARATE`, output `separate`): named on the run's page as NOT checked
//                                          here, owed before the merge by a dispatch of this workflow on the branch at
//                                          head H with tree T, read by `pnpm worktree:land --pr <n>`. A manual entry the
//                                          plan names (`live-run`, `slice-proof`: never automatic) is never run here and
//                                          named on the page for a person (output `manual`).
//   node tools/proof-run/ci.mjs results <planned id>…
//                                          `.proof/proofs-run/results.json` as a table on the run's page, held to the
//                                          ids the plan step named: no file, an unreadable one, an interrupted or
//                                          unfinished run, a PARTIAL one (a scenario selection), one with proofs owed on
//                                          another host, an id without exactly one well-formed result, an unplanned
//                                          result or a red one fails the step (exit 1). No id planned and no file is
//                                          green. Every list the page shows is bounded (`bounded`).
//
// It reads the event from GITHUB_EVENT_NAME, GITHUB_SHA and the payload at GITHUB_EVENT_PATH — never an interpolated
// expression — and writes to GITHUB_STEP_SUMMARY and GITHUB_OUTPUT when they are set. It reads git and writes nothing in
// the tree. The pure parts are exported for `ci.test.ts`.
import { assigned, matrix, shards } from './shards.mjs';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hostSupport, isGreen, plannerCommand, readPlan, verdict, verdictLines } from './run.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHA = /^[0-9a-f]{40}$/;

/** At most this many lines of any list on the run's page; the rest are counted, never dropped silently. */
export const PAGE_LINES = 40;

/** A list cut to `max` lines, the rest counted on a last line. @param {readonly string[]} lines @param {number} [max] */
export function bounded(lines, max = PAGE_LINES) {
  return lines.length <= max ? [...lines] : [...lines.slice(0, max), `… ${lines.length - max} more (the step's log holds them all)`];
}

/**
 * A git that answers in `dir` and throws on a failure, with its first line.
 * @param {string} dir
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {(args: string[]) => string}
 */
export function gitIn(dir, env = process.env) {
  return (args) => {
    try {
      return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    } catch (err) {
      const e = /** @type {Error & { stderr?: string }} */ (err);
      throw new Error(`git ${args.join(' ')} failed: ${(e.stderr ?? e.message).trim().split('\n')[0]}`);
    }
  };
}

/**
 * @typedef {{ event: string, number: number | null, ref: string | null, commit: string | null, tree: string | null, parents: string[], base: string | null, head: string | null }} Facts
 * @typedef {{ ok: boolean, reasons: string[], facts: Facts }} Identity
 */

/**
 * The commit a job tests, and every way it differs from what the event says it is.
 * @param {{ event: string, sha: string, payload: any, git: (args: string[]) => string }} input
 * @returns {Identity}
 */
export function identity({ event, sha, payload, git }) {
  /** @type {string[]} */
  const reasons = [];
  /** @param {string[]} args */
  const read = (args) => {
    try {
      return git(args);
    } catch (err) {
      reasons.push(/** @type {Error} */ (err).message);
      return null;
    }
  };
  /** @type {Facts} */
  const facts = { event, number: null, ref: null, commit: read(['rev-parse', 'HEAD']), tree: read(['rev-parse', 'HEAD^{tree}']), parents: [], base: null, head: null };
  facts.parents = (read(['rev-list', '--parents', '-n', '1', 'HEAD']) ?? '').split(/\s+/).filter(Boolean).slice(1);
  if (read(['rev-parse', '--is-shallow-repository']) !== 'false') reasons.push('the clone is shallow, so its history cannot show the parents: check out with fetch-depth: 0');
  const dirty = read(['status', '--porcelain', '--untracked-files=all']);
  if (dirty) reasons.push(`the tree is not clean: ${dirty.split('\n').slice(0, 5).join('; ')}`);
  if (facts.commit !== sha) reasons.push(`HEAD is ${facts.commit}, while the event's commit is ${sha}`);

  if (event === 'pull_request') {
    const pr = payload?.pull_request;
    facts.number = pr?.number ?? payload?.number ?? null;
    facts.base = typeof pr?.base?.sha === 'string' ? pr.base.sha : null;
    facts.head = typeof pr?.head?.sha === 'string' ? pr.head.sha : null;
    if (facts.base === null || facts.head === null) {
      reasons.push('the event names no base or head');
    } else if (facts.parents.length !== 2) {
      reasons.push(`the tested commit has ${facts.parents.length} parent${facts.parents.length === 1 ? '' : 's'}: it is not GitHub's test merge of the event's base and head`);
    } else {
      if (facts.parents[0] !== facts.base) reasons.push(`the test merge's first parent is ${facts.parents[0]}, not the event's base ${facts.base}: the base moved since this event — a new push, or the pull request closed and reopened, makes a new test merge`);
      if (facts.parents[1] !== facts.head) reasons.push(`the test merge's second parent is ${facts.parents[1]}, not the event's head ${facts.head}`);
    }
  } else if (event === 'push') {
    facts.ref = typeof payload?.ref === 'string' ? payload.ref : null;
    facts.base = typeof payload?.before === 'string' ? payload.before : null;
    facts.head = typeof payload?.after === 'string' ? payload.after : null;
    if (facts.head !== sha) reasons.push(`the pushed commit is ${facts.head}, while the event's commit is ${sha}`);
  } else if (event === 'workflow_dispatch') {
    facts.ref = typeof payload?.ref === 'string' ? payload.ref : null;
  } else {
    reasons.push(`${event || '(no event)'} is not an event this workflow runs on`);
  }
  return { ok: reasons.length === 0, reasons, facts };
}

/** @param {string | null} value */
const code = (value) => (value === null ? '—' : `\`${value}\``);

/** The identity as the run's page shows it. @param {Identity} read */
export function formatIdentity({ ok, reasons, facts }) {
  const pr = facts.event === 'pull_request';
  const rows = [
    ['event', `${code(facts.event)}${facts.number === null ? '' : ` #${facts.number}`}${facts.ref === null ? '' : ` ${code(facts.ref)}`}`],
    [pr ? 'tested commit (M, the test merge)' : 'tested commit', code(facts.commit)],
    [pr ? 'its tree (T)' : 'its tree', code(facts.tree)],
    [pr ? 'base (B), the first parent' : facts.event === 'push' ? 'before the push' : 'base', code(facts.base)],
    [pr ? 'head (H), the second parent' : facts.event === 'push' ? 'the pushed commit' : 'head', code(facts.head)],
  ];
  const lines = ['## The commit under test', '', '| | |', '|---|---|', ...rows.map(([k, v]) => `| ${k} | ${v} |`)];
  if (pr && ok) lines.push('', 'Tree T is what this pull request lands only while its head H already holds B (a rebased branch): the owner\'s rebase integration then lands exactly T, and the push to main that follows names the commit and tree that landed.');
  if (!ok) lines.push('', '**Refused** — what this job would test is not what the event names:', ...reasons.map((r) => `- ${r}`));
  return lines.join('\n');
}

/**
 * The one proof the pull request's job plans and never runs (2026-12-15): linux-acceptance-proof measures the Debian
 * package `pnpm package` builds, installed (PD-STARTUP-013 revision 2, since 2026-12-16; the AppImage until then), and a
 * pull request builds and installs no package. ci.yml's `package (linux-x86_64, development)` job runs it, in its step
 * "The installed Debian package's acceptance criteria (ADR-0066)", on a dispatch; the evidence a pull request owes is that
 * job dispatched on its branch at head H whose tree is T, read by `pnpm worktree:land --pr <n>` before the merge. No other
 * proof is set apart: every other one the plan names runs here, or the job fails and names it.
 */
export const SEPARATE = Object.freeze(['linux-acceptance-proof']);

/**
 * @typedef {{ status: number | null, stdout: string, stderr: string }} Planned
 * @typedef {{ ok: boolean, ids: string[], prerequisites: string[], reasons: string[], base: string | null, separate: string[], manual: string[], head: string | null, tree: string | null, number: number | null }} CiPlan
 */

/** verify:plan's command line for the event's base: `--json --strict --base=<B>`. @param {string} base */
export const plannerArgs = (base) => plannerCommand(base);

/** @param {string} base @returns {Planned} */
function runPlanner(base) {
  const r = spawnSync(process.execPath, plannerArgs(base), { cwd: repo, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? (r.error ? String(r.error) : '') };
}

/**
 * The proofs a pull request's job runs: planned against the event's base on a clean tree, read strictly, held to this
 * host; a `SEPARATE` proof the plan names is set apart, named with the head and tree its dispatched evidence must match.
 * @param {{ event: string, payload: any, git: (args: string[]) => string, planner?: (base: string) => Planned, platform?: string, packageBuilt?: boolean }} input
 * @returns {CiPlan}
 */
export function ciPlan({ event, payload, git, planner = runPlanner, platform = process.platform, packageBuilt }) {
  /** @type {string[]} */
  const reasons = [];
  /** @type {string[]} */
  let separate = [];
  /** @type {string[]} */
  let manual = [];
  const head = typeof payload?.pull_request?.head?.sha === 'string' ? payload.pull_request.head.sha : null;
  const number = typeof payload?.pull_request?.number === 'number' ? payload.pull_request.number : null;
  /** @type {string | null} */
  let tree = null;
  /** @returns {CiPlan} */
  const refuse = (/** @type {string | null} */ base) => ({ ok: false, ids: [], prerequisites: [], reasons, base, separate, manual, head, tree, number });
  if (event !== 'pull_request') {
    reasons.push(`the proof job plans a pull request's test merge; this event is ${event || '(none)'}`);
    return refuse(null);
  }
  const base = payload?.pull_request?.base?.sha;
  if (typeof base !== 'string' || !SHA.test(base)) {
    reasons.push('the event names no base commit');
    return refuse(null);
  }
  try {
    const dirty = git(['status', '--porcelain', '--untracked-files=all']);
    if (dirty) reasons.push(`the tree is not clean, so the plan would not be the commit's: ${dirty.split('\n').slice(0, 5).join('; ')}`);
  } catch (err) {
    reasons.push(/** @type {Error} */ (err).message);
  }
  if (reasons.length > 0) return refuse(base);
  const read = readPlan(planner(base));
  if (!read.ok) {
    reasons.push(read.reason);
    return refuse(base);
  }
  if (read.base !== base) reasons.push(`the plan measured the diff against ${read.base}, not the event's base ${base}`);
  manual = read.manual;
  separate = read.ids.filter((id) => SEPARATE.includes(id));
  const here = read.ids.filter((id) => !SEPARATE.includes(id));
  const support = hostSupport(here, { platform, ...(packageBuilt === undefined ? {} : { packageBuilt }) });
  for (const u of support.unsupported) reasons.push(`${u.id}: ${u.reason}`);
  if (separate.length > 0) {
    try {
      tree = git(['rev-parse', 'HEAD^{tree}']);
    } catch (err) {
      reasons.push(/** @type {Error} */ (err).message);
    }
    if (head === null || !SHA.test(head)) reasons.push('the event names no head commit for the evidence set apart to match');
  }
  if (reasons.length > 0) return refuse(base);
  return { ok: true, ids: here, prerequisites: support.prerequisites, reasons, base, separate, manual, head, tree, number };
}

/** The step's outputs: the ids to run, whether the bundle is fetched first, the proofs set apart and the manual ones. @param {CiPlan} plan */
export const githubOutputs = (plan) =>
  `ids=${plan.ok ? plan.ids.join(' ') : ''}\nbundle=${plan.ok && plan.prerequisites.includes('code-intelligence bundle')}\nseparate=${plan.separate.join(' ')}\nmanual=${plan.ok ? plan.manual.join(' ') : ''}\n`;

/** The plan as the run's page shows it. @param {CiPlan} plan */
export function formatPlanSummary(plan) {
  const lines = ['## Proofs for this test merge', ''];
  if (plan.base !== null) lines.push(`Planned by \`pnpm verify:plan --json --strict\` against the event's base \`${plan.base}\`.`, '');
  if (!plan.ok) {
    lines.push('**Refused** — no proof ran:', ...bounded(plan.reasons.flatMap((r) => r.split('\n')).map((r) => `- ${r.trim()}`)));
  } else if (plan.ids.length === 0) {
    lines.push(plan.separate.length === 0 && plan.manual.length === 0 ? 'The plan names no proof, and asks for no review.' : 'No proof runs here: the plan names only what is checked elsewhere (below).');
  } else {
    lines.push(...plan.ids.map((id) => `- \`${id}\``));
    if (plan.prerequisites.length > 0) lines.push('', `Installed first: ${plan.prerequisites.join(', ')}.`);
  }
  if (plan.ok && plan.manual.length > 0) {
    lines.push('', '### NOT run here — manual, a person\'s to judge', '',
      ...plan.manual.map((id) => `- \`${id}\`: never automatic (AGENTS.md); the change touches it, and a person decides whether and where it runs.`));
  }
  if (plan.ok && plan.separate.length > 0) {
    const pr = plan.number === null ? '<number>' : String(plan.number);
    lines.push('', '### NOT checked here — required before the merge', '',
      ...plan.separate.map((id) => `- \`${id}\`: it measures the Debian package \`pnpm package\` builds, installed, and a pull request builds and installs no package.`),
      '',
      `Before the merge, dispatch this workflow (CI, \`workflow_dispatch\`) on this pull request's branch at head H \`${plan.head}\`, whose tree must be T \`${plan.tree}\` — this test merge's tree. Its job \`package (linux-x86_64, development)\` runs the proof in the step "The installed Debian package's acceptance criteria (ADR-0066)". Then \`pnpm worktree:land --pr ${pr}\` reads that run. Without it green, or on another head or tree, the merge waits: this job's green does not stand for it.`);
  }
  return lines.join('\n');
}

/** @param {number} ms */
const seconds = (ms) => `${(ms / 1000).toFixed(0)}s`;

/**
 * @typedef {{ planned?: unknown, interrupted?: unknown, partial?: unknown, owed?: unknown, complete?: unknown, jobs?: unknown, wallMs?: unknown, results?: unknown }} RunFile
 * @typedef {{ ok: boolean, reasons: string[] }} ResultsCheck
 */

/**
 * The run held to what CI planned: the results file exists and is whole, it planned exactly these ids, it reached its
 * end uninterrupted, it was no PARTIAL run and owed nothing to another host, and every planned proof has exactly one
 * well-formed, green result (`verdict`, the runner's own exit rule). Nothing planned and no file is green: a plan of no
 * proof owes nothing.
 * @param {RunFile | null} run the parsed `results.json`, or null when there is none
 * @param {readonly string[]} planned the ids the plan step handed the run
 * @param {string | null} [problem] why the file could not be read, when it could not
 * @returns {ResultsCheck}
 */
export function checkResults(run, planned, problem = null) {
  if (problem !== null) return { ok: false, reasons: [problem] };
  if (run === null) return planned.length === 0 ? { ok: true, reasons: [] } : { ok: false, reasons: ['there are no results: `pnpm proofs:run` did not reach its end'] };
  if (typeof run !== 'object' || !Array.isArray(run.results)) return { ok: false, reasons: ['the results file holds no list of results'] };
  /** @type {string[]} */
  const reasons = [];
  if (Array.isArray(run.planned)) {
    const said = [...run.planned].map(String).sort();
    if (JSON.stringify(said) !== JSON.stringify([...planned].sort())) reasons.push(`the run planned ${said.join(' ') || 'nothing'}, the plan step ${[...planned].sort().join(' ') || 'nothing'}`);
  } else {
    reasons.push('the results file does not say what it planned');
  }
  // Only an explicit null says the run ran to its end; a missing, boolean or empty value says nothing, and is not green.
  const interrupted = typeof run.interrupted === 'string' && run.interrupted !== '' ? run.interrupted : null;
  if (run.interrupted !== null && interrupted === null) reasons.push(`the results file does not say whether the run was interrupted (${JSON.stringify(run.interrupted) ?? 'missing'})`);
  // A scenario selection or the smoke is never a pass of a suite, and a proof owed elsewhere was not run at all.
  if (run.partial !== false) reasons.push(run.partial === true ? 'the run is PARTIAL (a scenario selection or the smoke): not a pass of the whole suites' : 'the results file does not say whether the run was partial');
  if (!Array.isArray(run.owed)) reasons.push('the results file does not say what was owed on another host');
  else if (run.owed.length > 0) reasons.push(`owed on another host, not run: ${run.owed.map((o) => (o !== null && typeof o === 'object' && typeof o.id === 'string' ? o.id : JSON.stringify(o))).join(', ')}`);
  const v = verdict({ planned, results: run.results, interrupted });
  reasons.push(...verdictLines(v));
  if (v.red.length > 0) reasons.push(`red: ${v.red.join(', ')}`);
  if (reasons.length === 0 && run.complete !== true) reasons.push('the run does not call itself complete');
  return { ok: reasons.length === 0, reasons };
}

/**
 * `pnpm proofs:run`'s results as a table — every proof, its reading, its time, a second reading alone where one was
 * taken — and what keeps the run from green.
 * @param {RunFile | null} run
 * @param {ResultsCheck} check
 */
export function formatResults(run, check) {
  const lines = ['## Proof results', ''];
  const results = run !== null && Array.isArray(run.results) ? /** @type {unknown[]} */ (run.results) : [];
  const how = (/** @type {{ status: number | null, signal: string | null }} */ r) => (r.status === 0 ? '' : ` (${r.signal ?? `exit ${r.status}`})`);
  const rows = results.flatMap((raw) => {
    const r = /** @type {import('./run.mjs').ProofResult} */ (raw);
    if (r === null || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.durationMs !== 'number') return [];
    const alone = r.alone === undefined ? '' : `; alone ${seconds(r.alone.durationMs)}${how(r.alone)}`;
    return [`| \`${r.id}\` | ${isGreen(r) ? 'green' : 'RED'} | ${seconds(r.durationMs)}${how(r)}${alone}${r.exclusive ? ' (exclusive, alone)' : ''}${r.systemic ? ' (systemic: not re-run alone)' : ''} |`];
  });
  if (rows.length > 0) lines.push('| proof | reading | time |', '|---|---|---|', ...bounded(rows, 2 * PAGE_LINES), '');
  if (check.ok) {
    const n = rows.length;
    lines.push(n === 0 ? 'Nothing was planned.' : `${n} green${typeof run?.wallMs === 'number' ? ` in ${seconds(run.wallMs)}` : ''}${typeof run?.jobs === 'number' ? `, ${run.jobs} at a time` : ''}. Logs and evidence: the \`proof-evidence-*\` artifact.`);
  } else {
    lines.push('**Not green:**', ...bounded(check.reasons.map((r) => `- ${r}`)), '', 'Logs and evidence: the `proof-evidence-*` artifact and the step\'s log.');
  }
  return lines.join('\n');
}

/**
 * Reads a results file: the parsed run, or why it could not be read.
 * @param {string} file
 * @returns {{ run: RunFile | null, problem: string | null }}
 */
export function readResults(file) {
  if (!existsSync(file)) return { run: null, problem: null };
  try {
    const run = JSON.parse(readFileSync(file, 'utf8'));
    return run !== null && typeof run === 'object' ? { run, problem: null } : { run: null, problem: 'the results file is not a run' };
  } catch {
    return { run: null, problem: 'the results file is unreadable' };
  }
}

/** @param {string | undefined} argv1 */
function isMainModule(argv1) {
  return argv1 !== undefined && import.meta.url === pathToFileURL(resolve(argv1)).href;
}

if (isMainModule(process.argv[1])) {
  const env = process.env;
  const event = env['GITHUB_EVENT_NAME'] ?? '';
  const payload = env['GITHUB_EVENT_PATH'] && existsSync(env['GITHUB_EVENT_PATH']) ? JSON.parse(readFileSync(env['GITHUB_EVENT_PATH'], 'utf8')) : {};
  const summary = env['GITHUB_STEP_SUMMARY'];
  const say = (/** @type {string} */ text) => {
    process.stdout.write(`${text}\n`);
    if (summary) appendFileSync(summary, `${text}\n\n`);
  };
  const command = process.argv[2];
  if (command === 'identity' && process.argv.length === 3) {
    const read = identity({ event, sha: env['GITHUB_SHA'] ?? '', payload, git: gitIn(repo) });
    say(formatIdentity(read));
    process.exit(read.ok ? 0 : 1);
  } else if (command === 'plan' && process.argv.length === 3) {
    const plan = ciPlan({ event, payload, git: gitIn(repo) });
    const groups = shards(plan.ids);
    if (plan.ok && env['PROOF_MATRIX'] !== undefined) {
      plan.ids = assigned(groups, env);
      plan.prerequisites = hostSupport(plan.ids).prerequisites;
    } else if (plan.ok && env['GITHUB_OUTPUT']) {
      appendFileSync(env['GITHUB_OUTPUT'], `matrix=${matrix(groups)}\n`);
    }
    say(formatPlanSummary(plan));
    if (env['GITHUB_OUTPUT']) appendFileSync(env['GITHUB_OUTPUT'], githubOutputs(plan));
    process.exit(plan.ok ? 0 : 2);
  } else if (command === 'results' && process.argv.slice(3).every((a) => /^[a-z0-9-]+$/.test(a) || a.startsWith('--results='))) {
    const rest = process.argv.slice(3);
    const named = rest.find((a) => a.startsWith('--results='));
    const file = named === undefined ? join(repo, '.proof', 'proofs-run', 'results.json') : resolve(named.slice('--results='.length));
    const planned = rest.filter((a) => !a.startsWith('--results='));
    const { run, problem } = readResults(file);
    const check = checkResults(run, planned, problem);
    say(formatResults(run, check));
    process.exit(check.ok ? 0 : 1);
  } else {
    process.stderr.write('usage: node tools/proof-run/ci.mjs identity | plan | results [<planned id>…] [--results=<file>]\n');
    process.exit(2);
  }
}
