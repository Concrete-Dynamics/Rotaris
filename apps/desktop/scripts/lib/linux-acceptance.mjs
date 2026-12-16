// @ts-check
/**
 * The launches linux-acceptance-proof makes and the criteria it reads from them (ADR-0066; since 2026-12-16 the installed
 * Debian package of PD-STARTUP-013 revision 2, RQ-20261216-K5ETNZ). Both subjects — the installed package's entry and,
 * on a target where it is not deferred, the AppImage — are launched the same way:
 *
 *   five INDEPENDENT launches, one after another, each on a scratch profile of its own and each ended at its bound;
 *   on every one, `/proc` read for its own process tree SANDBOX_READ_AT_MS after the spawn, past REQ-STARTUP-155's bound,
 *   with the invoking user's uid (`renderer-sandbox.mjs`: the sandbox layers, and no process running as root);
 *   on the first, a second launch on the same profile SECOND_LAUNCH_AT_MS after its spawn, which must be handed over.
 *
 * `criteriaOf` is pure and reads only what the launches recorded: a launch with no first paint leaves no median, a launch
 * whose sandbox reading is missing or not held fails the reading, and fewer than five launches fail both. A missing piece
 * of evidence is never a pass.
 */
import { readFileSync } from 'node:fs';
import { spawnBounded } from './bounded-launch.mjs';
import { LIMITS, readProcEntries, rendererSandboxEvidence } from './renderer-sandbox.mjs';

/** REQ-STARTUP-155's bound on first paint. */
export const FIRST_PAINT_BOUND_MS = 5_000;
/** How many independent launches the criteria are read over. */
export const LAUNCHES = 5;
/** How long the first launch stays up: long enough for the second launch to be made and handed over. */
export const FIRST_INSTANCE_MS = 14_000;
/** How long each later launch may run before it is ended. */
export const SOLO_LAUNCH_MS = 9_000;
/** When `/proc` is read for a launch, from its spawn: REQ-STARTUP-155's bound and a second. */
export const SANDBOX_READ_AT_MS = 6_000;
/** When the second launch is made, counted from the first's spawn. */
export const SECOND_LAUNCH_AT_MS = 7_000;
/** How long the second launch may take to be handed over and exit. */
export const SECOND_LAUNCH_MS = 10_000;

/**
 * Ubuntu 24.04 x86_64, REQ-STARTUP-024's baseline release: the target on which the installed Debian package is the
 * supported route and the AppImage is deferred (PD-STARTUP-013 revision 2), so an AppImage is never measured there.
 * @param {{ id: string | null, versionId: string | null, arch: string }} host
 */
export const ubuntu2404x64 = (host) => host.id === 'ubuntu' && host.versionId === '24.04' && host.arch === 'x64';

/** The time of the first log line matching `line`, from the main process's own `[main <iso>]` stamp. @param {string} log @param {RegExp} line */
export function stamp(log, line) {
  for (const l of log.split('\n')) {
    if (!line.test(l)) continue;
    const m = /\[main (\S+)\]/.exec(l);
    if (m) return Date.parse(/** @type {string} */ (m[1]));
  }
  return null;
}

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
const load1 = () => Number(readFileSync('/proc/loadavg', 'utf8').split(' ')[0]);

/**
 * @typedef {{ held: boolean, problems: string[] } & Record<string, unknown>} Sandbox
 * @typedef {{ afterMs: number, status: number | null, overran: unknown, elapsedMs: number, log: string }} Second
 * @typedef {{ firstPaintMs: number | null, claimedAfterMs: number | null, load1: number, sandbox: Sandbox | null,
 *   status: number | null, signal: string | null, endedAtItsBound: boolean, log: string, second: Second | null }} Launch
 */

/**
 * One launch of `command` on the profile `env` names, ended at `timeoutMs`; `handOver` makes the second launch on it.
 * @param {{ command: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number, uid: number, handOver?: boolean }} o
 * @returns {Promise<Launch>}
 */
export async function launch({ command, args, env, timeoutMs, uid, handOver = false }) {
  const load = load1();
  const t0 = Date.now();
  /** @type {number | null} */
  let pid = null;
  const running = spawnBounded(command, args, { timeoutMs, env, onSpawn: (child) => { pid = child.pid ?? null; } });
  await sleep(SANDBOX_READ_AT_MS);
  const sandbox = rendererSandboxEvidence(readProcEntries(), pid, { uid });
  /** @type {Second | null} */
  let second = null;
  if (handOver) {
    await sleep(Math.max(0, t0 + SECOND_LAUNCH_AT_MS - Date.now()));
    const at = Date.now();
    const r = await spawnBounded(command, args, { timeoutMs: SECOND_LAUNCH_MS, env });
    second = { afterMs: at - t0, status: r.status, overran: r.overran, elapsedMs: r.elapsedMs, log: `${r.stdout}${r.stderr}` };
  }
  const r = await running;
  const log = `${r.stdout}${r.stderr}`;
  const shown = stamp(log, /main window 1 shown/);
  const claimed = stamp(log, /instance claimed/);
  return {
    firstPaintMs: shown === null ? null : shown - t0,
    claimedAfterMs: claimed === null ? null : claimed - t0,
    load1: load,
    sandbox,
    status: r.status,
    signal: r.signal,
    endedAtItsBound: r.overran !== null,
    log,
    second,
  };
}

/**
 * AC-2, AC-4 and the renderer-sandbox reading from the launches as recorded (the header).
 * @param {readonly Launch[]} launches
 */
export function criteriaOf(launches) {
  const complete = launches.length === LAUNCHES;
  const measured = /** @type {number[]} */ (launches.map((l) => l.firstPaintMs).filter((t) => t !== null)).sort((a, b) => a - b);
  const all = complete && measured.length === LAUNCHES;
  const medianMs = all ? /** @type {number} */ (measured[Math.floor(LAUNCHES / 2)]) : null;
  const maxMs = all ? /** @type {number} */ (measured[LAUNCHES - 1]) : null;
  const first = launches[0];
  const second = first?.second ?? null;
  const handedOver = first !== undefined && /hand-over surfaced window/.test(first.log);
  const secondClaimed = second !== null && /instance claimed/.test(second.log);
  const readings = launches.map((l, i) => ({ launch: i + 1, ...(l.sandbox ?? { held: false, problems: ['no reading was taken'] }) }));
  /** @type {string[]} */
  const sandboxProblems = [];
  if (!complete) sandboxProblems.push(`${launches.length} launches were read, not ${LAUNCHES}`);
  for (const r of readings) if (!r.held) sandboxProblems.push(`launch ${r.launch}: ${(Array.isArray(r.problems) ? r.problems : []).join('; ') || 'not held'}`);
  return {
    'AC-2': {
      held: medianMs !== null && medianMs <= FIRST_PAINT_BOUND_MS,
      strictHeld: maxMs !== null && maxMs <= FIRST_PAINT_BOUND_MS,
      medianMs,
      maxMs,
      boundMs: FIRST_PAINT_BOUND_MS,
      launches: launches.map((l, i) => ({ launch: i + 1, firstPaintMs: l.firstPaintMs, load1: l.load1 })),
      firstLaunchClaimedAfterMs: first?.claimedAfterMs ?? null,
    },
    'AC-4': {
      held: handedOver && second !== null && !secondClaimed && second.status === 0 && second.overran === null,
      secondExit: second?.status ?? null,
      secondElapsedMs: second?.elapsedMs ?? null,
      secondAfterMs: second?.afterMs ?? null,
      secondClaimedAnInstance: secondClaimed,
      firstLoggedTheHandOver: handedOver,
    },
    'renderer-sandbox': {
      held: sandboxProblems.length === 0,
      problems: sandboxProblems,
      launches: readings,
      limits: `${LIMITS} Read once on each of the ${LAUNCHES} launches.`,
    },
  };
}

/** How many of the launches reached first paint. @param {readonly Launch[]} launches */
export const painted = (launches) => launches.filter((l) => l.firstPaintMs !== null).length;
