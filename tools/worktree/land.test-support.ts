// What both halves of `worktree:land`'s tests share (`land.test.ts`, the local verification; `land-pr.test.ts`, `--pr`):
// the development-time capture switched off, the scratch repository removed, and the handoff's shape. They are two files
// so that CI's shards can run them on two machines; together they were the slowest file of the suite.
import { afterEach, beforeEach, expect } from 'vitest';
import { DISABLE_ENV } from '../dev-time/dev-time.mjs';
import { removeRepo, type ScratchRepo } from './scratch.test-support.js';

/**
 * The scratch repository of the test that runs, removed after it. The wrappers run in this process and their steps
 * record themselves (R-075), so the capture is switched off for the whole file — no test may append to the operator's
 * store. The one test that reads records sets its own home.
 */
export function scratchPerTest(): { repo: ScratchRepo | null } {
  const held: { repo: ScratchRepo | null } = { repo: null };
  let priorDisable: string | undefined;
  beforeEach(() => {
    priorDisable = process.env[DISABLE_ENV];
    process.env[DISABLE_ENV] = '1';
  });
  afterEach(() => {
    if (priorDisable === undefined) delete process.env[DISABLE_ENV];
    else process.env[DISABLE_ENV] = priorDisable;
    if (held.repo !== null) {
      removeRepo(held.repo);
      held.repo = null;
    }
  });
  return held;
}

/**
 * The handoff `docs/clean-room/agent-workflow.md` ("The handoff") fixes: one heading, then exactly the four
 * labelled lines, in
 * order — and the block closes the run, so nothing follows it. Reads a recorded run's log.
 */
export function expectHandoff(log: string[]): void {
  const lines = log.join('\n').split('\n');
  const at = lines.indexOf('worktree:land: handoff');
  expect(at).toBeGreaterThanOrEqual(0);
  expect(lines.slice(at)).toEqual([
    'worktree:land: handoff',
    expect.stringMatching(/^ {2}Zustand: /),
    expect.stringMatching(/^ {2}Beweise: /),
    expect.stringMatching(/^ {2}Offen: /),
    expect.stringMatching(/^ {2}Nächster Schritt: /),
  ]);
}
