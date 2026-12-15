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
//   pnpm proofs:run <proof-id>…        the named proofs (`<id>:<scenario>[,…]` runs a proof's scenarios alone — PARTIAL)
//   pnpm proofs:run --plan             the proofs `pnpm verify:plan` names for the diff (--base=<ref> is passed on); it
//                                      refuses while the plan says REVIEW REQUIRED, until --reviewed (naming any extra ids)
//   pnpm proofs:run --smoke            the readiness smoke: preflight, build, then the registry's `smoke` scenarios
//   --jobs=<n>                         how many run at once (default: a third of the cores, at least one)
//   --no-build                         the build is already current; every proof is still told to skip its own
//
// One preflight (`pnpm preflight`'s own checks, for exactly the proofs that will run) precedes the build; a failed check
// stops the run before anything is built or launched. A proof the host is not in its registry `platforms` is OWED
// elsewhere (named, never silent; incomplete batches exit 2); `manual` proofs (live-run, slice-proof) are refused.
//
// Each proof's output goes to `.proof/proofs-run/<id>.log`, bounded to its first and last few KiB (the proof's own
// evidence stays under `.proof/<id>/`), and `.proof/proofs-run/results.json` is rewritten after every proof: per proof
// its exit status and duration, and under `alone` the second reading where one was taken (`<id>.alone.log`).
// `durations.json` beside it orders the next run longest first. A proof records itself in the development-time store as it does alone.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MANUAL_ONLY, PROOFS, SMOKE } from '../proof-registry/registry.mjs';
import { formatReport, runPreflight } from '../../apps/desktop/scripts/preflight.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const USAGE = `pnpm proofs:run [--plan [--reviewed] [--base=<ref>] | --smoke | --full | <proof-id>[:<scenario>,…]…] [--jobs=<n>] [--no-build]

  one preflight, one build, then the named proof suites side by side; a red stops nothing and the summary names each one
  --plan       the proofs pnpm verify:plan names for the diff; refused while it says REVIEW REQUIRED unless --reviewed
  --reviewed   the review-required paths were read; ids named beside --plan are added to the plan's proofs
  --smoke      the built desktop app's readiness smoke (preflight, build, the registry's smoke scenarios) — not a suite pass
  --full       all automatic proof suites for this host; requires their prerequisites, never calls live endpoints
  --jobs=<n>   how many run at once (default: a third of the cores, at least one)
  --no-build   skip the build (it is current); each proof still skips its own
`;

/** How many proofs run at once by default: a third of the cores, where eight ran side by side on 24 without one slowing. @param {number} cores */
export const defaultJobs = (cores) => Math.max(1, Math.floor(cores / 3));

/**
 * @param {string[]} args
 * @returns {{ ids: string[], plan: boolean, base: string | null, jobs: number | null, build: boolean, smoke: boolean, full: boolean, reviewed: boolean, help: boolean, unknown: string[] }}
 */
export function parseArgs(args) {
  /** @type {ReturnType<typeof parseArgs>} */
  const parsed = { ids: [], plan: false, base: null, jobs: null, build: true, smoke: false, full: false, reviewed: false, help: false, unknown: [] };
  for (const a of args) {
    if (a === '--help' || a === '-h') parsed.help = true;
    else if (a === '--plan') parsed.plan = true;
    else if (a === '--smoke') parsed.smoke = true;
    else if (a === '--full') parsed.full = true;
    else if (a === '--reviewed') parsed.reviewed = true;
    else if (a === '--no-build') parsed.build = false;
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
  return PROOFS.filter((p) => p.id.endsWith('-proof') && !p.manual && p.platforms.includes(platform)).map((p) => p.id);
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
 * @typedef {{ id: string, status: number | null, signal: string | null, durationMs: number, systemic?: boolean, alone?: { status: number | null, signal: string | null, durationMs: number } }} ProofResult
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

/** @param {number} ms */
const seconds = (ms) => `${(ms / 1000).toFixed(0)}s`;

/** Whether a proof counts as green: green beside the others, or green alone after a red there. @param {ProofResult} r */
export const isGreen = (r) => r.status === 0 || r.alone?.status === 0;

/** The summary: one line per proof, then the count, the reds, and the proofs that were green only alone. @param {readonly ProofResult[]} results @param {number} wallMs */
export function summary(results, wallMs) {
  const how = (/** @type {{ status: number | null, signal: string | null }} */ r) => r.signal ?? `exit ${r.status}`;
  const lines = results.map((r) => {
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
    const planned = spawnSync(process.execPath, [join(repo, 'tools', 'verify-plan', 'plan.mjs'), '--json', ...(parsed.base === null ? [] : [`--base=${parsed.base}`])], { cwd: repo, encoding: 'utf8' });
    if (planned.status !== 0) refuse(`verify:plan exited ${planned.status}: ${(planned.stderr || planned.stdout).trim()}`);
    const gate = gatePlan(JSON.parse(planned.stdout), parsed.reviewed);
    if (gate.problems.length > 0) {
      process.stderr.write(`proofs:run: the plan says REVIEW REQUIRED, so its proofs may be too few. Read, then re-run with --reviewed (naming any extra proofs):\n${gate.problems.map((p) => `  ${p}`).join('\n')}\n`);
      process.exit(2);
    }
    if (wanted.some((w) => w.only !== null)) refuse('a scenario selector never narrows a plan');
    wanted = [...new Set([...gate.ids, ...wanted.map((w) => w.id)])].map((id) => ({ id, only: null }));
    for (const id of gate.manual) process.stdout.write(`proofs:run: ${id} is manual (never automatic) — not run; run it by hand if the change needs it\n`);
    if (wanted.length === 0) { process.stdout.write('proofs:run: the plan names no proof\n'); process.exit(0); }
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
  /** @type {Map<string, { file: string, args: string[] }>} */
  const commands = new Map();
  try {
    for (const w of wanted) commands.set(w.id, commandFor(w.id, scripts, PROOFS, w.only));
  } catch (error) {
    refuse(error instanceof Error ? error.message : String(error));
  }
  // The single preflight for what will run: a failed check stops the run before a build or a launch.
  const report = runPreflight({ ids });
  if (!report.ok) { process.stderr.write(`${formatReport(report)}\nproofs:run: preflight failed — nothing was built or launched\n`); process.exit(2); }
  process.stdout.write(`proofs:run: preflight ok (${report.headline}${report.summary.warn > 0 ? `; ${report.summary.warn} warned — pnpm preflight ${ids.join(' ')} names them` : ''})\n`);
  for (const o of owed) process.stdout.write(`proofs:run: OWED on another host: ${o.id} (runs on ${o.platforms.join(', ')}; this is ${process.platform})\n`);
  if (ids.length === 0) refuse('nothing this host can run; the plan is incomplete');
  const output = join(repo, '.proof', 'proofs-run');
  mkdirSync(output, { recursive: true });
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
  process.stdout.write(`proofs:run: ${ids.length} proof(s)${partial ? ' (PARTIAL: not a pass of the whole suite)' : ''}, ${jobs} at a time, longest first; logs under ${output}\n`);
  if (parsed.build) {
    const pnpm = process.platform === 'win32' ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'pnpm run build'], { cwd: repo, stdio: 'inherit' }) : spawnSync('pnpm', ['run', 'build'], { cwd: repo, stdio: 'inherit' });
    if (pnpm.status !== 0) { process.stderr.write(`proofs:run: the build exited ${pnpm.status ?? pnpm.signal} — no proof ran\n`); process.exit(1); }
  }

  /** @type {Set<import('node:child_process').ChildProcess>} */
  const live = new Set();
  // A proof that is signalled takes every launch it started with it (docs/proofs/README.md, "How a proof launch is
  // bounded"), so ending the run is passing the signal on.
  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
    process.on(signal, () => { for (const child of live) child.kill(signal); process.exitCode = 1; });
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
  /** @type {ProofResult[]} */
  let results = [];
  /** @type {ProofResult[]} */
  const seen = [];
  let done = 0;
  const save = (finished = false) => {
    const file = join(output, 'results.json');
    writeFileSync(`${file}.tmp`, `${JSON.stringify({ jobs, wallMs: Date.now() - began, complete: finished && !partial && owed.length === 0 && done === ids.length, partial, owed, results: results.length > 0 ? results : seen }, null, 2)}\n`);
    renameSync(`${file}.tmp`, file);
  };
  /** @param {ProofResult} r @param {string} suffix */
  const said = (r, suffix) => {
    done += suffix === '' ? 1 : 0;
    process.stdout.write(`  ${r.status === 0 ? 'green' : 'RED  '}  ${r.id}  ${seconds(r.durationMs)}${suffix === '' ? `  [${done}/${ids.length}]` : '  (alone)'}\n`);
    if (r.status === 0) {
      if (!partial) { durations[r.id] = r.durationMs; writeFileSync(durationsFile, `${JSON.stringify(durations)}\n`); }
    }
    else process.stdout.write(`${(logs.get(`${r.id}${suffix === '' ? '' : '.alone'}`) ?? '').trimEnd().split('\n').slice(-8).map((l) => `      | ${l}`).join('\n')}\n`);
  };
  save();
  results = await runPool({ ids: order, jobs, start: starter(''), onEnd: (r) => { seen.push(r); said(r, ''); save(); } });
  const again = results.filter((r) => r.status !== 0);
  if (jobs > 1 && ids.length > 1 && again.length > 0 && process.exitCode === undefined) {
    const reds = again.map((r) => ({ id: r.id, signature: failureSignature(logs.get(r.id) ?? '') }));
    if (systemicReds(results.length, reds)) {
      for (const r of again) r.systemic = true;
      process.stdout.write(`proofs:run: ${again.length} of ${results.length} red; all failed or errors repeated. Stopping without serial retries; inspect the failures.\n`);
    } else {
      process.stdout.write(`proofs:run: ${again.length} red beside the others — each again, alone\n`);
      await runPool({ ids: again.map((r) => r.id), jobs: 1, start: starter('.alone'), onEnd: (r) => {
        const first = /** @type {ProofResult} */ (again.find((initial) => initial.id === r.id));
        first.alone = { status: r.status, signal: r.signal, durationMs: r.durationMs };
        said(r, '.alone');
        save();
      } });
    }
  }
  save(process.exitCode === undefined);
  const wallMs = Date.now() - began;
  process.stdout.write(`${summary(results, wallMs)}\n`);
  const red = results.filter((r) => !isGreen(r));
  if (red.length > 0) process.stdout.write(`proofs:run: next: ${red.slice(0, 3).map((r) => `pnpm ${r.id} --skip-build`).join(' ; ')} (logs: ${output})\n`);
  if (partial) process.stdout.write('proofs:run: PARTIAL — green here is not a pass of the whole suite; run `pnpm proofs:run --plan` before landing\n');
  if (owed.length > 0) process.stdout.write(`proofs:run: INCOMPLETE — owed on another host: ${owed.map((o) => o.id).join(', ')}\n`);
  process.exit(process.exitCode ?? (red.length ? 1 : owed.length ? 2 : 0));
}
