// The heavy steps `pnpm worktree:new` takes, and the two reads `pnpm worktree:land` makes, gathered as seams: the
// tests run the wrappers end to end against a scratch repository with git real and only these replaced. Each step
// answers `{ ok }` (the plan throws), so the wrappers decide and the seams only run and report.
//
// Each setup step also records itself in the development-time store (R-075): the owner asked for "time spent on
// setup… and repeated rebases", and these are that time wherever a wrapper ran them.
//
// No seam here runs the gate or a proof suite: since 2026-12-15 they are the pull request's remote checks
// (docs/development/workflow.md), and `worktree:land` only reads whether they ran green.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { recordSpan } from '../dev-time/dev-time.mjs';
import { planFor } from '../verify-plan/plan.mjs';
import { run, runPnpm } from './exec.mjs';

/** Where electron's binary lands inside a worktree's node_modules. @param {string} dir */
export function electronBinary(dir) {
  return process.platform === 'win32'
    ? join(dir, 'node_modules', 'electron', 'dist', 'electron.exe')
    : join(dir, 'node_modules', 'electron', 'dist', 'electron');
}

/** True when a tree still needs the two setup steps: no node_modules, or no electron binary in one. @param {string} dir */
export function needsSetup(dir) {
  return !existsSync(join(dir, 'node_modules')) || !existsSync(electronBinary(dir));
}

/**
 * @typedef {Object} StepResult
 * @property {boolean} ok
 * @property {string} [step]
 */

/**
 * @typedef {Object} Deps
 * @property {(line: string) => void} log
 * @property {(line: string) => void} error
 * @property {(dir: string) => StepResult} setup
 * @property {(dir: string, ids: string[]) => StepResult} preflight
 * @property {(files: string[]) => Plan} plan
 * @property {(args: string[]) => import('./exec.mjs').RunResult} gh
 */

/**
 * What `worktree:land` reads of verify:plan's answer: the suites a diff needs, and what it cannot map.
 * @typedef {{ proofs: string[], review: Array<{ path: string, reason: string }>, unknown: string[] }} Plan
 */

/**
 * Time one step and record it (R-075). A store that cannot be written never fails a step: the write is attempted
 * after the step ran, its result passed through untouched, and a step that threw is recorded as failed before it
 * is rethrown.
 * @template T
 * @param {{ kind: string, label: string, command?: string | null, cwd?: string, via?: string | null }} span
 * @param {() => T} step
 * @returns {T}
 */
export function measured(span, step) {
  const began = Date.now();
  /** @type {unknown} */
  let failure = null;
  /** @type {T | undefined} */
  let result;
  try {
    result = step();
  } catch (error) {
    failure = error;
  }
  const status = /** @type {{ status?: number } | undefined} */ (result)?.status;
  recordSpan({
    kind: span.kind,
    label: span.label,
    command: span.command ?? null,
    cwd: span.cwd,
    durationMs: Date.now() - began,
    exitCode: typeof status === 'number' ? status : null,
    error: failure === null ? null : failure instanceof Error ? failure.message : String(failure),
    via: span.via ?? null,
  });
  if (failure !== null) throw failure;
  return /** @type {T} */ (result);
}

/**
 * The real steps, on this machine; `via` names the wrapper they run for (`worktree:new`, `worktree:land`).
 * @param {{ via?: string | null }} [options]
 * @returns {Deps}
 */
export function defaultDeps({ via = null } = {}) {
  return {
    log: (line) => process.stdout.write(`${line}\n`),
    error: (line) => process.stderr.write(`${line}\n`),
    setup(dir) {
      const install = measured({ kind: 'setup', label: 'install', command: 'pnpm install --prefer-offline', cwd: dir, via }, () =>
        runPnpm(['install', '--prefer-offline'], { cwd: dir, stdio: 'inherit' }),
      );
      if (install.status !== 0) return { ok: false, step: 'pnpm install --prefer-offline' };
      const electron = measured({ kind: 'setup', label: 'electron', command: 'node node_modules/electron/install.js', cwd: dir, via }, () =>
        run(process.execPath, [join(dir, 'node_modules', 'electron', 'install.js')], { cwd: dir, stdio: 'inherit' }),
      );
      if (electron.status !== 0) return { ok: false, step: "electron's install.js" };
      return { ok: true };
    },
    preflight(dir, ids) {
      const command = ids.length > 0 ? `pnpm preflight ${ids.join(' ')}` : 'pnpm preflight';
      const pre = measured({ kind: 'other', label: 'preflight', command, cwd: dir, via }, () =>
        runPnpm(['run', 'preflight', ...ids], { cwd: dir, stdio: 'inherit' }),
      );
      return { ok: pre.status === 0 };
    },
    plan(files) {
      // verify:plan's classification, run in this process from this tool's own copy over a list of paths: nothing
      // of the tree being judged — a pull request's head among them — is executed to plan it.
      const { proofs, review, unknown } = planFor(files);
      return { proofs, review, unknown };
    },
    gh(args) {
      // Captured, never inherited: the answer is JSON for the reader. `pr.mjs`'s `ghReader` is the only caller, and
      // it passes nothing but `api --method GET repos/…`.
      return run('gh', args);
    },
  };
}
