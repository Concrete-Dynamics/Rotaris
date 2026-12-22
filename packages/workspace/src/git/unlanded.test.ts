import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nodeClocks } from '@rotaris/platform';
import { checkAttach, countUnlandedFiles } from '../index.js';

let gitPresent = true;
try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { gitPresent = false; }

describe.skipIf(!gitPresent)('PD-SESSION-007 clause 1: the files a session\u2019s own worktree holds changed and not landed', () => {
  const deps = { clocks: nodeClocks() };
  let dir: string, repo: string, tree: string, base: string;
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();
  const count = (over: Partial<Parameters<typeof countUnlandedFiles>[0]> = {}, more: Partial<Parameters<typeof countUnlandedFiles>[1]> = {}) => countUnlandedFiles({ worktree_path: tree, base_branch: 'main', base_revision: base, ...over }, { ...deps, ...more });
  const zero = { ok: true, value: 0 };
  /** The session's work: two commits over one changed and one new file. */
  const work = () => {
    writeFileSync(join(tree, 'a.txt'), 'session\n');
    git(tree, 'commit', '-qam', 'one');
    writeFileSync(join(tree, 'mine.txt'), 'mine\n');
    git(tree, 'add', '.');
    git(tree, 'commit', '-qm', 'two');
  };
  /** Twenty files of the base branch's own, committed in the project folder. */
  const baseMovesOn = (name = 'm') => {
    for (let i = 0; i < 20; i += 1) writeFileSync(join(repo, `${name}${i}.txt`), 'x\n');
    git(repo, 'add', `${name}*.txt`);
    git(repo, 'commit', '-qm', 'main moves on');
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rotaris-unlanded-'));
    repo = join(dir, 'repo');
    mkdirSync(repo);
    git(repo, 'init', '-q', '-b', 'main');
    for (const f of ['a.txt', 'b.txt', 'c.txt']) writeFileSync(join(repo, f), `${f}\n`);
    writeFileSync(join(repo, '.gitignore'), 'out/\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', 'base');
    base = git(repo, 'rev-parse', 'HEAD');
    tree = join(repo, '.rotaris', 'worktrees', 'one');
    git(repo, 'worktree', 'add', '-q', '-b', 'rotaris/one', tree);
  });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('is 0 on a fresh tree, and counts committed, uncommitted, deleted and new files once each, never ignored or excluded ones', async () => {
    expect(await count()).toEqual({ ok: true, value: 0 });
    writeFileSync(join(tree, 'a.txt'), 'committed\n');
    git(tree, 'commit', '-qam', 'one');
    writeFileSync(join(tree, 'a.txt'), 'and changed again\n');
    rmSync(join(tree, 'b.txt'));
    writeFileSync(join(tree, 'new file.txt'), 'new\n');
    mkdirSync(join(tree, 'out'));
    writeFileSync(join(tree, 'out', 'x.js'), 'ignored\n');
    mkdirSync(join(tree, '.rotaris'));
    writeFileSync(join(tree, '.rotaris', 'notes.md'), 'excluded\n');
    expect(await count()).toEqual({ ok: true, value: 3 });
  });

  it('writes nothing: the index is byte for byte what it was, over a file touched and not changed', async () => {
    const index = join(repo, '.git', 'worktrees', 'one', 'index');
    writeFileSync(join(tree, 'c.txt'), 'c.txt\n');
    const before = readFileSync(index);
    expect(await count()).toEqual({ ok: true, value: 0 });
    expect(readFileSync(index).equals(before)).toBe(true);
  });

  it('a tree that is gone holds nothing; one that is no working tree, and a base that is none, are refused rather than guessed', async () => {
    expect(await count({ worktree_path: join(dir, 'gone') })).toEqual({ ok: true, value: 0 });
    const plain = join(repo, '.rotaris', 'plain');
    mkdirSync(plain);
    expect((await count({ worktree_path: plain })).ok).toBe(false);
    expect((await count({ base_branch: 'gone', base_revision: '' })).ok).toBe(false);
    expect((await count({ base_branch: 'gone', base_revision: 'e'.repeat(40) })).ok).toBe(false);
  });

  it('a tree the user attached is measured from where it left the base branch, not from the folder\u2019s commit of the day', async () => {
    baseMovesOn();
    const attached = await checkAttach({ root: repo, path: tree }, deps);
    if (!attached.ok) throw new Error(attached.error);
    const binding = { base_branch: attached.value.baseBranch, base_revision: attached.value.baseRevision };
    expect(await count(binding)).toEqual(zero);
    work();
    expect(await count(binding)).toEqual({ ok: true, value: 2 });
  });

  it('the base branch merged into the session\u2019s tree adds none of its files', async () => {
    work();
    baseMovesOn();
    git(tree, 'merge', '-q', '--no-edit', 'main');
    expect(await count()).toEqual({ ok: true, value: 2 });
  });

  it.each([
    ['a merge commit', () => { baseMovesOn(); git(repo, 'merge', '-q', '--no-ff', '--no-edit', 'rotaris/one'); }],
    ['a fast-forward', () => { git(repo, 'merge', '-q', '--ff-only', 'rotaris/one'); }],
    ['a squash', () => { baseMovesOn(); git(repo, 'merge', '-q', '--squash', 'rotaris/one'); git(repo, 'commit', '-qm', 'squashed'); }],
  ])('work the user landed by hand with %s is 0, also once the base moves on, and new work counts again', async (_how, land) => {
    work();
    expect(await count()).toEqual({ ok: true, value: 2 });
    land();
    expect(await count()).toEqual(zero);
    baseMovesOn('later');
    expect(await count()).toEqual(zero);
    writeFileSync(join(tree, 'b.txt'), 'after the landing\n');
    expect(await count()).toEqual({ ok: true, value: 1 });
  });

  it('a file landed alone is no longer counted, and the others are', async () => {
    work();
    git(repo, 'checkout', '-q', 'rotaris/one', '--', 'a.txt');
    git(repo, 'commit', '-qm', 'only this one');
    expect(await count()).toEqual({ ok: true, value: 1 });
  });

  it('falls back to the recorded revision where the base branch is gone', async () => {
    work();
    git(repo, 'branch', '-m', 'main', 'trunk');
    expect(await count()).toEqual({ ok: true, value: 2 });
  });

  it('starts no Git once closing has begun', async () => {
    expect(await count({}, { signal: AbortSignal.abort(), executable: join(dir, 'never-run') })).toMatchObject({ ok: false, error: expect.stringContaining('closing') });
  });

  it.skipIf(process.platform === 'win32')('ends the Git call under way when closing begins, and starts no other', async () => {
    const started = join(dir, 'started');
    const slow = join(dir, 'slow-git');
    writeFileSync(slow, `#!/bin/sh\necho x >> '${started}'\nexec sleep 60\n`);
    chmodSync(slow, 0o755);
    const closing = new AbortController();
    const counted = count({}, { signal: closing.signal, executable: slow });
    while (!existsSync(started)) await new Promise((next) => { setTimeout(next, 10); });
    closing.abort();
    expect(await counted).toMatchObject({ ok: false, error: expect.stringContaining('closing') });
    expect(readFileSync(started, 'utf8')).toBe('x\n');
  });
});
