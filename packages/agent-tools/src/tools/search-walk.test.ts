import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeClock } from '@rotaris/kernel';
import { globTool, grepTool } from './search.js';
import type { FenceConfig } from './fence.js';
import type { ToolContext } from './types.js';

/**
 * The search walk yields to the run host's event loop while it scans
 * (docs/archive/defects/a-workspace-wide-grep-blocks-the-run-hosts-event-loop.md). The run host answers main's requests —
 * `session.resume` within 10 s among them — on the same loop the tools run on, so a scan that never lets the loop turn makes
 * every other reply wait for its end. The loop's turns are counted with a `setImmediate` chain, so the bound is in turns, not
 * milliseconds, and holds at any load on the host: the synchronous walk this replaced let the chain run zero times.
 */
const DIRS = 10;
const PER_DIR = 40;
const FILES = DIRS * PER_DIR;
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'rotaris-search-walk-'));
  for (let d = 0; d < DIRS; d += 1) {
    mkdirSync(join(root, `d${d}`));
    for (let f = 0; f < PER_DIR; f += 1) writeFileSync(join(root, `d${d}`, `f${f}.txt`), `line one\nneedle ${d}-${f}\n`);
  }
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const fence = (): FenceConfig => ({ workspaceRoot: root, allowOutsideWorkspace: false, additionalReadOnlyRoots: [] });
const clock = new FakeClock();
const ctx = (): ToolContext => ({ workspaceRoot: root, sessionId: 's', agentName: 'a', persona: 'p', monotonic: clock, wall: clock, signal: new AbortController().signal, warn: () => undefined });

/** Run `work` while counting how many times the event loop turns; the count is read once the work has ended. */
async function turnsDuring(work: () => Promise<unknown>): Promise<{ turns: number; result: unknown }> {
  let turns = 0;
  let ticking = true;
  const tick = (): void => { turns += 1; if (ticking) setImmediate(tick); };
  setImmediate(tick);
  const result = await work();
  ticking = false;
  return { turns, result };
}

describe('the search walk yields to the event loop while it scans the workspace', () => {
  it('a grep with no paths lets the loop turn between the files it reads, and still finds every match', async () => {
    const { turns, result } = await turnsDuring(() => grepTool(fence()).execute({ pattern: '^needle', max_matches: 10_000 }, ctx()));
    const text = (result as { text: string }).text;
    expect(text.split('\n').filter((l) => l.includes(':2:needle'))).toHaveLength(FILES);
    // One status read and one file read per file, each awaited on its own: the loop turns at least once per file.
    // The synchronous walk read all 400 files in one turn and this count was 0.
    expect(turns).toBeGreaterThanOrEqual(FILES / 2);
  });

  it('a glob over the whole workspace lets the loop turn as well', async () => {
    const { turns, result } = await turnsDuring(() => globTool(fence()).execute({ pattern: '**/*.txt' }, ctx()));
    const text = (result as { text: string }).text;
    expect(text.split('\n')).toHaveLength(FILES);
    expect(turns).toBeGreaterThanOrEqual(FILES / 2);
  });

  it('max_matches still stops the walk at the match that reaches it', async () => {
    const result = await grepTool(fence()).execute({ pattern: '^needle', max_matches: 3 }, ctx());
    const text = (result as { text: string }).text;
    expect(text.split('\n')).toEqual(['d0/f0.txt:2:needle 0-0', 'd0/f1.txt:2:needle 0-1', 'd0/f10.txt:2:needle 0-10']);
  });
});
