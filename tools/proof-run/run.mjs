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
// neighbours is seen and not hidden. The exit status is 1 when any proof was red alone.
//
// A proof that rewrites the tree it runs in (`EXCLUSIVE`: directive-proof moves the register aside and regenerates the
// symbols) never runs beside another: it runs last, alone, once.
//
// What is planned is read strictly (2026-12-15, the owner's move of the proofs to a pull request's checks): a plan that
// asks for review or names an unmapped path, beside proofs or not, an unreadable or incomplete plan, and a proof this
// host cannot run unattended (another platform, a package it would have to build, an endpoint) stop the run with exit
// 2 and the reason, before anything is built. "The plan names no proof" is said only of a plan that has nothing to
// review. `live-run`, `slice-proof` and the manual UI tools are never run here, named or planned.
//
//   pnpm proofs:run <proof-id>…        the named proofs
//   pnpm proofs:run --plan             the proofs `pnpm verify:plan` names for the diff (--base=<ref> is passed on)
//   --jobs=<n>                         how many run at once (default: a third of the cores, at least one)
//   --no-build                         the build is already current; every proof is still told to skip its own
//   --dry-run                          say what would run and what it needs first, and run nothing
//
// Each proof's output goes to `.proof/proofs-run/<id>.log`, and `.proof/proofs-run/results.json` holds the run: the
// ids planned, the signal that interrupted it (or null), per proof its exit status and duration, under `alone` the second
// reading where one was taken (`<id>.alone.log`), `exclusive: true` on a proof that ran alone by design, and the
// `verdict`. The exit status is 0 only when that verdict is: not interrupted, every planned proof exactly once,
// well-formed and green. A proof records itself in the development-time store as it does alone.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PROOFS } from '../proof-registry/registry.mjs';
import { NEVER_AUTOMATIC } from '../verify-plan/map.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const USAGE = `pnpm proofs:run [--plan [--base=<ref>] | <proof-id>…] [--jobs=<n>] [--no-build] [--dry-run]

  one build, then the named proof suites side by side; a red stops nothing and the summary names each one
  --plan       the proofs pnpm verify:plan names for the diff; a review or an unmapped path stops it (exit 2)
  --jobs=<n>   how many run at once (default: a third of the cores, at least one)
  --no-build   skip the build (it is current); each proof still skips its own
  --dry-run    name what would run and what it needs first, and run nothing
`;

/** The proofs that rewrite the tree they run in, and so run alone, after every other (directive-proof: the register and the symbols). */
export const EXCLUSIVE = Object.freeze(['directive-proof']);

/** Never run by this runner, named or planned: what spends the owner's money, and the report-only UI tools a person drives. */
export const NOT_UNATTENDED = Object.freeze([...NEVER_AUTOMATIC, 'ui-audit', 'ui-review']);

/**
 * What an unattended run can do about a requirement a registry record names: `install` it before the run (the job's
 * step, `pnpm code-intel:bundle`), leave it to the `host` (the preflight checks it), ignore one only a `flag` this runner
 * never passes asks for, or find it unmet — a package (`artifact`) no unattended run builds, an endpoint (`never`), or a
 * requirement no rule here reads (`unknown`, and the test beside this file keeps that set empty).
 * @param {string} requirement
 * @returns {{ kind: 'install' | 'host' | 'flag' | 'artifact' | 'never' | 'unknown' }}
 */
export function requirementRule(requirement) {
  if (requirement === 'code-intelligence bundle') return { kind: 'install' };
  if (requirement === 'a Rust toolchain (`cargo`)') return { kind: 'host' };
  if (requirement.startsWith('a packaged build for `--packaged`')) return { kind: 'flag' };
  if (requirement.startsWith('a built AppImage ')) return { kind: 'artifact' };
  if (requirement === 'a registered endpoint with a stored key') return { kind: 'never' };
  return { kind: 'unknown' };
}

/** Whether `pnpm package` has left a Linux AppImage where linux-acceptance-proof looks for one. */
function appImageBuilt() {
  const dir = join(repo, 'apps', 'desktop', 'release');
  return existsSync(dir) && readdirSync(dir).some((f) => /^Rotaris-.*-linux-x86_64\.AppImage$/.test(f));
}

/**
 * What these proofs need on this host before an unattended run, and which of them it cannot run at all. An unsupported
 * proof is never skipped: the caller refuses the run and names it.
 * @param {readonly string[]} ids
 * @param {{ platform?: string, registry?: ReadonlyArray<{ id: string, platforms: readonly string[], requires: readonly string[] }>, appImage?: boolean }} [options]
 * @returns {{ prerequisites: string[], unsupported: Array<{ id: string, reason: string }> }}
 */
export function hostSupport(ids, { platform = process.platform, registry = PROOFS, appImage = appImageBuilt() } = {}) {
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
      else if (kind === 'artifact' && !appImage) unsupported.push({ id, reason: `needs ${requirement}; an unattended run builds no package` });
      else if (kind === 'never') unsupported.push({ id, reason: `needs ${requirement}` });
      else if (kind === 'unknown') unsupported.push({ id, reason: `no rule reads "${requirement}"; the runner does not guess what it needs` });
    }
  }
  return { prerequisites: [...prerequisites].sort(), unsupported };
}

/**
 * The proofs a plan names, read strictly: the planner's output as `node tools/verify-plan/plan.mjs --json --strict`
 * prints it and the status it exited with. A plan with a review or an unmapped path is refused even beside the proofs
 * it names; so is output that is not a whole plan, a planner that failed, and a proof the registry does not hold or
 * this runner never runs. Only a plan with nothing to review may name no proof.
 * @param {{ status: number | null, stdout: string, stderr: string }} planned
 * @param {ReadonlyArray<{ id: string }>} [registry]
 * @returns {{ ok: true, ids: string[], base: string | null } | { ok: false, reason: string }}
 */
export function readPlan({ status, stdout, stderr }, registry = PROOFS) {
  if (status !== 0 && status !== 2) return { ok: false, reason: `verify:plan exited ${status}: ${(stderr || stdout).trim() || 'nothing said'}` };
  /** @type {any} */
  let plan;
  try {
    plan = JSON.parse(stdout);
  } catch {
    return { ok: false, reason: `the plan is unreadable: ${stdout.trim().slice(0, 200) || '(empty)'}` };
  }
  const list = (/** @type {unknown} */ v) => Array.isArray(v);
  if (plan === null || typeof plan !== 'object' || !list(plan.paths) || !list(plan.proofs) || !list(plan.review) || !list(plan.unknown)
    || !plan.proofs.every((/** @type {unknown} */ p) => typeof p === 'string')) {
    return { ok: false, reason: 'the plan is incomplete: it lacks paths, proofs, review or unknown' };
  }
  if (plan.review.length > 0 || plan.unknown.length > 0) {
    const lines = plan.review.map((/** @type {{ path: string, reason: string }} */ r) => `  ${r.path}: ${r.reason}`);
    for (const path of plan.unknown) if (!plan.review.some((/** @type {{ path: string }} */ r) => r.path === path)) lines.push(`  ${path}: unmapped`);
    return { ok: false, reason: `the plan asks for review — name the suites these paths belong to, or why none applies; no proof ran:\n${lines.join('\n')}` };
  }
  if (status === 2) return { ok: false, reason: 'verify:plan exited 2 with nothing to review' };
  const unknownIds = plan.proofs.filter((/** @type {string} */ id) => !registry.some((p) => p.id === id));
  if (unknownIds.length > 0) return { ok: false, reason: `the plan names proofs the registry does not know: ${unknownIds.join(', ')}` };
  const refused = plan.proofs.filter((/** @type {string} */ id) => NOT_UNATTENDED.includes(id));
  if (refused.length > 0) return { ok: false, reason: `the plan names proofs never run unattended: ${refused.join(', ')}` };
  return { ok: true, ids: [...plan.proofs], base: typeof plan.base === 'string' ? plan.base : null };
}

/** The planner's command: verify:plan as JSON, strict, against `base` when one is named. @param {string | null} base */
export const plannerCommand = (base) => [join(repo, 'tools', 'verify-plan', 'plan.mjs'), '--json', '--strict', ...(base === null ? [] : [`--base=${base}`])];

/** How many proofs run at once by default: a third of the cores, where eight ran side by side on 24 without one slowing. @param {number} cores */
export const defaultJobs = (cores) => Math.max(1, Math.floor(cores / 3));

/**
 * @param {string[]} args
 * @returns {{ ids: string[], plan: boolean, base: string | null, jobs: number | null, build: boolean, dryRun: boolean, help: boolean, unknown: string[] }}
 */
export function parseArgs(args) {
  /** @type {ReturnType<typeof parseArgs>} */
  const parsed = { ids: [], plan: false, base: null, jobs: null, build: true, dryRun: false, help: false, unknown: [] };
  for (const a of args) {
    if (a === '--help' || a === '-h') parsed.help = true;
    else if (a === '--plan') parsed.plan = true;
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
 * The command that runs one proof without its own build: the `node <script>` its pnpm script names, and
 * `--skip-build` where the registry says the script reads it (a script that does not builds nothing itself).
 * @param {string} id
 * @param {Record<string, string>} scripts the root package's scripts
 * @param {ReadonlyArray<{ id: string, flags: readonly string[] }>} [registry]
 * @returns {{ file: string, args: string[] }}
 */
export function commandFor(id, scripts, registry = PROOFS) {
  const record = registry.find((p) => p.id === id);
  if (!record) throw new Error(`${id} is not a proof the registry knows (tools/proof-registry/registry.mjs)`);
  const m = /^node (\S+\.mjs)$/.exec(scripts[id] ?? '');
  if (!m) throw new Error(`${id}'s pnpm script is not \`node <script>.mjs\`: ${scripts[id] ?? '(none)'}`);
  return { file: /** @type {string} */ (m[1]), args: record.flags.some((f) => f.split(/[ =]/)[0] === '--skip-build') ? ['--skip-build'] : [] };
}

/**
 * @typedef {{ id: string, status: number | null, signal: string | null, durationMs: number, exclusive?: boolean, alone?: { status: number | null, signal: string | null, durationMs: number } }} ProofResult
 */

/**
 * Keep `jobs` proofs running until every id has run; results come back in the order given. A start that throws is a
 * red of that proof, not of the run.
 * @param {{ ids: readonly string[], jobs: number, start: (id: string) => Promise<{ status: number | null, signal?: string | null }>, now?: () => number, onEnd?: (result: ProofResult) => void }} options
 * @returns {Promise<ProofResult[]>}
 */
export async function runPool({ ids, jobs, start, now = Date.now, onEnd = () => undefined }) {
  /** @type {ProofResult[]} */
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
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
  return results;
}

/**
 * The whole run in its three phases: every proof but the exclusive ones, `jobs` at a time; each red among them again,
 * alone, one at a time (only where they ran beside others); then each exclusive proof, alone, once. A stop asked for
 * between the phases (`stopped`, a signal) starts nothing more. Results come back in the order given.
 * @param {{ ids: readonly string[], jobs: number, start: (id: string, mode: 'beside' | 'alone' | 'exclusive') => Promise<{ status: number | null, signal?: string | null }>, now?: () => number, stopped?: () => boolean, onEnd?: (result: ProofResult, mode: 'beside' | 'alone' | 'exclusive') => void }} options
 * @returns {Promise<ProofResult[]>}
 */
export async function runAll({ ids, jobs, start, now = Date.now, stopped = () => false, onEnd = () => undefined }) {
  const shared = ids.filter((id) => !EXCLUSIVE.includes(id));
  const exclusive = ids.filter((id) => EXCLUSIVE.includes(id));
  const beside = await runPool({ ids: shared, jobs, start: (id) => start(id, 'beside'), now, onEnd: (r) => onEnd(r, 'beside') });
  const again = beside.filter((r) => r.status !== 0);
  if (jobs > 1 && again.length > 0 && !stopped()) {
    const alone = await runPool({ ids: again.map((r) => r.id), jobs: 1, start: (id) => start(id, 'alone'), now, onEnd: (r) => onEnd(r, 'alone') });
    for (const [i, r] of again.entries()) {
      const second = /** @type {ProofResult} */ (alone[i]);
      r.alone = { status: second.status, signal: second.signal, durationMs: second.durationMs };
    }
  }
  /** @type {ProofResult[]} */
  let last = [];
  if (exclusive.length > 0 && !stopped()) {
    last = (await runPool({ ids: exclusive, jobs: 1, start: (id) => start(id, 'exclusive'), now, onEnd: (r) => onEnd({ ...r, exclusive: true }, 'exclusive') }))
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
 * run was not interrupted and every planned proof has exactly one well-formed result, and that result is green; a
 * missing, repeated, unplanned, malformed or red result is named, and none of them is ever green. A plan of no proof
 * with no result is green: nothing was owed.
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
  if (v.interrupted !== null) lines.push(`interrupted by ${v.interrupted}: the run is incomplete, and an incomplete run is never green`);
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
    if (r.alone === undefined) return `  RED    ${r.id}  ${beside}`;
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
  if (parsed.unknown.length > 0 || (parsed.plan && parsed.ids.length > 0) || (!parsed.plan && parsed.ids.length === 0)) {
    process.stderr.write(parsed.unknown.length > 0 ? `proofs:run: unknown argument ${parsed.unknown.join(' ')}\n${USAGE}` : `proofs:run: name the proofs, or pass --plan (never both)\n${USAGE}`);
    process.exit(2);
  }
  let ids = parsed.ids;
  if (parsed.plan) {
    const planned = spawnSync(process.execPath, plannerCommand(parsed.base), { cwd: repo, encoding: 'utf8' });
    const read = readPlan({ status: planned.status, stdout: planned.stdout ?? '', stderr: planned.stderr ?? '' });
    if (!read.ok) { process.stderr.write(`proofs:run: ${read.reason}\n`); process.exit(2); }
    ids = read.ids;
    if (ids.length === 0) { process.stdout.write('proofs:run: the plan names no proof, and asks for no review\n'); process.exit(0); }
  }
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (twice.length > 0) { process.stderr.write(`proofs:run: named more than once: ${[...new Set(twice)].join(', ')}\n`); process.exit(2); }
  const support = hostSupport(ids);
  if (support.unsupported.length > 0) {
    process.stderr.write(`proofs:run: not runnable unattended on ${process.platform} — run these where they can run, or say why they do not apply; no proof ran:\n${support.unsupported.map((u) => `  ${u.id}: ${u.reason}`).join('\n')}\n`);
    process.exit(2);
  }
  if (parsed.dryRun) {
    process.stdout.write(`proofs:run: would run ${ids.join(' ')}${support.prerequisites.length > 0 ? `; needs first: ${support.prerequisites.join(', ')}` : ''}\n`);
    process.exit(0);
  }
  const scripts = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).scripts;
  /** @type {Map<string, { file: string, args: string[] }>} */
  const commands = new Map();
  try {
    for (const id of ids) commands.set(id, commandFor(id, scripts));
  } catch (error) {
    process.stderr.write(`proofs:run: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }
  const output = join(repo, '.proof', 'proofs-run');
  // A results file from an earlier run never stands for this one: gone before the build, written only at this run's end.
  rmSync(join(output, 'results.json'), { force: true });
  if (parsed.build) {
    const pnpm = process.platform === 'win32' ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'pnpm run build'], { cwd: repo, stdio: 'inherit' }) : spawnSync('pnpm', ['run', 'build'], { cwd: repo, stdio: 'inherit' });
    if (pnpm.status !== 0) { process.stderr.write(`proofs:run: the build exited ${pnpm.status ?? pnpm.signal} — no proof ran\n`); process.exit(1); }
  }
  mkdirSync(output, { recursive: true });
  const jobs = parsed.jobs ?? defaultJobs(availableParallelism());
  process.stdout.write(`proofs:run: ${ids.length} proof(s), ${jobs} at a time; logs under ${output}\n`);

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
  /** @param {string} suffix */
  const starter = (suffix) => (/** @type {string} */ id) => new Promise((settle, fail) => {
    const { file, args } = /** @type {{ file: string, args: string[] }} */ (commands.get(id));
    const log = createWriteStream(join(output, `${id}${suffix}.log`));
    const child = spawn(process.execPath, [join(repo, file), ...args], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] });
    live.add(child);
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.on('error', (error) => { live.delete(child); log.end(); fail(error); });
    child.on('close', (status, signal) => { live.delete(child); log.end(); settle({ status, signal }); });
  });
  const said = (/** @type {ProofResult} */ r, /** @type {string} */ mode) => process.stdout.write(`  ${r.status === 0 ? 'green' : 'RED  '}  ${r.id}  ${seconds(r.durationMs)}${mode === 'beside' ? '' : `  (${mode === 'alone' ? 'alone' : 'exclusive, alone'})`}\n`);
  const began = Date.now();
  const results = await runAll({
    ids,
    jobs,
    start: (id, mode) => starter(mode === 'alone' ? '.alone' : '')(id),
    stopped: () => interrupted !== null,
    onEnd: said,
  });
  const wallMs = Date.now() - began;
  const outcome = verdict({ planned: ids, results, interrupted });
  writeFileSync(join(output, 'results.json'), `${JSON.stringify({ planned: ids, interrupted, jobs, wallMs, results, verdict: outcome }, null, 2)}\n`);
  process.stdout.write(`${[summary(results, wallMs), ...verdictLines(outcome).map((l) => `proofs:run: ${l}`)].join('\n')}\n`);
  process.exit(outcome.ok ? 0 : 1);
}
