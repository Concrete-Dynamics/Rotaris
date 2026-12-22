import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cost, measured, shardOf, type ShardFile } from './vitest-shards.js';

const root = join(import.meta.dirname, '..');
const files: ShardFile[] = [
  ...measured().map((path) => ({ path, project: /terminal|worktree|\/git\/|mcp\.test/.test(path) ? 'real-process' : 'shared' })),
  ...Array.from({ length: 600 }, (_, i) => ({ path: `packages/x/src/new-${i}.test.ts`, project: i % 5 === 0 ? 'parallel' : 'shared' })),
];
const shards = (from: readonly ShardFile[], count = 4): string[][] => Array.from({ length: count }, (_, i) => shardOf(from, i + 1, count).map((f) => f.path));

describe('the Windows shards (tools/vitest-shards.ts)', () => {
  it('runs every file on exactly one runner, one with no figure included', () => {
    expect(shards(files).flat().sort()).toEqual(files.map((f) => f.path).sort());
    expect(shards(files, 1)).toEqual([expect.arrayContaining(files.map((f) => f.path))]);
  });

  it('splits the same way on every runner, whatever order the files were collected in', () => {
    expect(shards([...files].reverse())).toEqual(shards(files));
  });

  it('gives the runners about the same work, which a split by name did not', () => {
    const loads = [1, 2, 3, 4].map((i) => shardOf(files, i, 4).reduce((sum, f) => sum + cost(f), 0));
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThan(2);
  });

  it('refuses a shard that is not one of the count', () => {
    for (const [index, count] of [[0, 4], [5, 4], [1.5, 4]] as const) expect(() => shardOf(files, index, count)).toThrow(/no shard/);
  });

  it('holds a figure only for a file that exists, so a renamed file loses its figure here and not in silence', () => {
    expect(measured().filter((path) => !existsSync(join(root, path)))).toEqual([]);
  });
});
