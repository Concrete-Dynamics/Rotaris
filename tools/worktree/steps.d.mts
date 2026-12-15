import type { RunResult } from './exec.mjs';

export interface StepResult {
  ok: boolean;
  step?: string;
}

/** What `worktree:land` reads of verify:plan's answer: the suites a diff needs, and what it cannot map. */
export interface Plan {
  proofs: string[];
  review: Array<{ path: string; reason: string }>;
  unknown: string[];
}

export interface Deps {
  log(line: string): void;
  error(line: string): void;
  setup(dir: string): StepResult;
  preflight(dir: string, ids: string[]): StepResult;
  plan(files: string[]): Plan;
  gh(args: string[]): RunResult;
}

export function electronBinary(dir: string): string;
export function needsSetup(dir: string): boolean;
export function defaultDeps(options?: { via?: string | null }): Deps;
/** Time one step and record it (R-075); the step's result passed through, a throw recorded as failed and rethrown. */
export function measured<T>(span: { kind: string; label: string; command?: string | null; cwd?: string | undefined; via?: string | null }, step: () => T): T;
