import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WorktreeBinding } from '@rotaris/contracts';
import { nodeClocks } from '@rotaris/platform';
import { unlandedCounts } from './unlanded.js';

/** PD-SESSION-007 clause 1: the service's counts, which a shutdown ends instead of waiting for. */
describe.skipIf(process.platform === 'win32')('the counts of changed files at a shutdown (PD-SESSION-007)', () => {
  let dir = '';
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'rotaris-counts-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('a count under way ends at once, and none is started after', async () => {
    const tree = join(dir, 'tree');
    mkdirSync(tree);
    writeFileSync(join(tree, '.git'), 'gitdir: elsewhere\n');
    const started = join(dir, 'started');
    const executable = join(dir, 'slow-git');
    writeFileSync(executable, `#!/bin/sh\necho x >> '${started}'\nexec sleep 60\n`);
    chmodSync(executable, 0o755);
    const binding: WorktreeBinding = { worktree_path: tree, branch: 'rotaris/a', base_branch: 'main', base_revision: 'b'.repeat(40), created_by_session: true, merge_status: 'ready', integration_session_id: null };
    const counts = unlandedCounts({ clocks: nodeClocks(), executable });
    const answer = counts.answer(binding);
    while (!existsSync(started)) await new Promise((next) => { setTimeout(next, 10); });
    counts.stop();
    expect(await answer).toMatchObject({ kind: 'worktree.unlandedCounted', files: null });
    rmSync(started);
    expect(await counts.answer(binding)).toMatchObject({ kind: 'worktree.unlandedCounted', files: null });
    expect(existsSync(started)).toBe(false);
  });
});
