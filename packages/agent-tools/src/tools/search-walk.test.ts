import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type * as FsPromises from 'node:fs/promises';
import type { FenceConfig } from './fence.js';

/**
 * How `grep` and `glob` walk the workspace (REQ-TOOLS-138..141). The run host runs every session's tools on one event loop,
 * so a walk that reads synchronously holds every other session, and main's requests, for its whole length: on 2026-12-09 a
 * `grep` with no `paths` over a Windows checkout held it for 49.5 s and a session switch failed with "no reply to
 * session.resume within 10000 ms" (docs/archive/defects/a-whole-workspace-grep-blocks-the-run-hosts-event-loop.md).
 * The reads are counted through a wrapped `node:fs/promises`, so the bound is measured in reads, not milliseconds.
 */
const reads = vi.hoisted(() => ({ inFlight: 0, maxInFlight: 0 }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  const counted = <F extends (...args: never[]) => Promise<unknown>>(f: F): F => (async (...args: Parameters<F>) => {
    reads.inFlight += 1;
    reads.maxInFlight = Math.max(reads.maxInFlight, reads.inFlight);
    try { return await f(...args); } finally { reads.inFlight -= 1; }
  }) as F;
  const readFile = counted(actual.readFile);
  const stat = counted(actual.stat);
  return { ...actual, readFile, stat, default: { ...actual, readFile, stat } };
});

const { SEARCH_READ_BATCH, globTool, grepTool } = await import('./search.js');

const FILES = 600;
let root: string;
let fence: FenceConfig;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'rotaris-search-walk-'));
  for (const dir of ['a', 'b', 'c']) {
    mkdirSync(join(root, dir));
    for (let i = 0; i < FILES / 3; i += 1) writeFileSync(join(root, dir, `f${String(i).padStart(3, '0')}.txt`), i % 50 === 0 ? `needle ${dir}${i}\n` : 'hay\n');
  }
  mkdirSync(join(root, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(root, 'node_modules', 'x', 'needle.txt'), 'needle\n');
  mkdirSync(join(root, 'ignored'));
  writeFileSync(join(root, 'ignored', 'needle.txt'), 'needle\n');
  writeFileSync(join(root, '.gitignore'), 'ignored/\n');
  fence = { workspaceRoot: root, allowOutsideWorkspace: false, additionalReadOnlyRoots: [] };
  Object.assign(reads, { inFlight: 0, maxInFlight: 0 });
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

/** Counts the event loop's turns while `work` runs: a synchronous walk lets none through before it returns. */
async function turnsDuring(work: () => Promise<unknown>): Promise<number> {
  let turns = 0;
  let ticking = true;
  const tick = (): void => { turns += 1; if (ticking) setImmediate(tick); };
  setImmediate(tick);
  await work();
  ticking = false;
  return turns;
}

describe('grep and glob walk the workspace without holding the run host', () => {
  it('a whole-workspace grep yields to the event loop while it reads, and answers what the walk always answered', async () => {
    let text = '';
    const turns = await turnsDuring(async () => { text = (await grepTool(fence).execute({ pattern: 'needle', max_matches: 100 }, {} as never)).text; });
    expect(turns).toBeGreaterThanOrEqual(Math.ceil(FILES / SEARCH_READ_BATCH) - 1);
    // Directory order, each directory's files in name order; node_modules and the gitignored directory are never read.
    expect(text.split('\n')).toEqual(['a', 'b', 'c'].flatMap((d) => [0, 50, 100, 150].map((i) => `${d}/f${String(i).padStart(3, '0')}.txt:1:needle ${d}${i}`)));
    expect(reads.maxInFlight).toBeLessThanOrEqual(SEARCH_READ_BATCH);
  });

  it('a grep stops at max_matches in directory order', async () => {
    const r = await grepTool(fence).execute({ pattern: 'needle', max_matches: 5 }, {} as never);
    expect(r.text.split('\n')).toEqual(['a/f000.txt:1:needle a0', 'a/f050.txt:1:needle a50', 'a/f100.txt:1:needle a100', 'a/f150.txt:1:needle a150', 'b/f000.txt:1:needle b0']);
  });

  it('a whole-workspace glob yields to the event loop while it walks, and lists what it always listed', async () => {
    let text = '';
    const turns = await turnsDuring(async () => { text = (await globTool(fence).execute({ pattern: '**/needle.txt' }, {} as never)).text; });
    expect(turns).toBeGreaterThan(0);
    expect(text).toBe('No files found');
    const all = await globTool(fence).execute({ pattern: '**/*.txt' }, {} as never);
    expect(all.text.split('\n')).toHaveLength(FILES);
    expect(reads.maxInFlight).toBeLessThanOrEqual(SEARCH_READ_BATCH);
  });
});
