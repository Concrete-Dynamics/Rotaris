import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { millis } from '@rotaris/kernel';
import { nodeClocks } from '@rotaris/platform';
import { capture, deleteNamespace, discardStart, listRefs, prepareStart, sessionWorktreePath, startSnapshotOf, startSnapshotRef, type StartDeps, type StartTree } from '../index.js';

/**
 * PD-GIT-007 on real throwaway repositories. This code reads a user's uncommitted work, so every case compares the
 * project folder before and after — each file's bytes, kind and mode, `git status`, the index byte for byte, HEAD, the
 * branch and its log — whether the start succeeded, failed at any one of its Git calls, or was cut off in the middle.
 */
const clocks = nodeClocks();
let gitPresent = true;
try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { gitPresent = false; }
const posix = process.platform !== 'win32';
const SID = '0b9d2c1e-0000-4000-8000-000000000001';
const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: join(tmpdir(), 'rotaris-no-such-gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'user', GIT_AUTHOR_EMAIL: 'user@x', GIT_COMMITTER_NAME: 'user', GIT_COMMITTER_EMAIL: 'user@x' };
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env, maxBuffer: 1 << 28 }).toString();

/** Every entry under `root` but the repository's and the product's own directories: kind, mode and bytes. */
function files(root: string, dir = Buffer.from(root), at = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir, { encoding: 'buffer' })) {
    const shown = name.toString('latin1');
    if (at === '' && (shown === '.git' || shown === '.rotaris')) continue;
    const path = Buffer.concat([dir, Buffer.from('/'), name]);
    const rel = at === '' ? shown : `${at}/${shown}`;
    const st = lstatSync(path);
    if (st.isDirectory()) { out[rel] = 'dir'; Object.assign(out, files(root, path, rel)); } else if (st.isSymbolicLink()) out[rel] = `link ${readlinkSync(path)}`;
    else out[rel] = `${(st.mode & 0o777).toString(8)} ${readFileSync(path).toString('latin1')}`;
  }
  return out;
}
const without = (all: Record<string, string>, drop: (path: string, value: string) => boolean) => Object.fromEntries(Object.entries(all).filter(([k, v]) => !drop(k, v)));

describe.skipIf(!gitPresent)('PD-GIT-007: a new session starts in a worktree holding the uncommitted edits', () => {
  let root: string;
  let ws: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'rotaris-start-')); ws = join(root, 'ws'); mkdirSync(ws); });
  afterEach(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* held briefly on Windows */ } });
  const deps: StartDeps = { clocks, env };
  const put = (path: string, text: string | Buffer) => { mkdirSync(join(ws, path, '..'), { recursive: true }); writeFileSync(join(ws, path), text); };
  const init = (cwd = ws) => { git(cwd, 'init', '-q', '-b', 'main'); git(cwd, 'config', 'core.autocrlf', 'false'); };
  const commit = (message = 'seed') => { git(ws, 'add', '-A'); git(ws, 'commit', '-q', '-m', message); };
  const seed = () => {
    init();
    put('.gitignore', '.rotaris/\n*.log\nnode_modules/\n.env\n');
    put('a.txt', 'one\n'); put('b.txt', 'two\n'); put('dir/c.txt', 'three\n'); put('dir/d.txt', 'four\n'); put('run.sh', '#!/bin/sh\n');
    commit();
  };
  const treePath = (sid = SID) => { const p = sessionWorktreePath(ws, undefined, sid); if (!p.ok) throw new Error(p.error); return p.value; };
  const start = (over: { required?: boolean; branch?: string; sid?: string } = {}, d: StartDeps = deps) => {
    const sid = over.sid ?? SID;
    return prepareStart({ root: ws, sessionId: sid, tree: { kind: 'new', branch: over.branch ?? `rotaris/session/${sid}`, path: treePath(sid), required: over.required ?? false } }, d);
  };
  const inWorktree = async (d?: StartDeps): Promise<Extract<StartTree, { placement: 'worktree' }>> => {
    const r = await start({}, d);
    if (!r.ok) throw new Error(r.error);
    if (r.value.placement !== 'worktree') throw new Error(r.value.why);
    return r.value;
  };
  const inFolder = async (): Promise<Extract<StartTree, { placement: 'folder' }>> => {
    const r = await start();
    if (!r.ok) throw new Error(r.error);
    if (r.value.placement !== 'folder') throw new Error('a worktree was made');
    return r.value;
  };
  const indexBytes = (cwd: string) => { if (!existsSync(join(cwd, '.git')) && !existsSync(join(cwd, '..', '.git'))) return ''; const p = join(cwd, git(cwd, 'rev-parse', '--git-path', 'index').trim()); return existsSync(p) ? readFileSync(p).toString('hex') : ''; };
  /** The project folder and everything of Git's that is the user's. The index is read first: a `git status` may refresh it. */
  const folder = () => {
    const index = indexBytes(ws);
    const quiet = (...args: string[]) => { try { return git(ws, '--no-optional-locks', ...args); } catch { return 'none'; } };
    return {
      index, files: files(ws), status: quiet('status', '--porcelain', '--untracked-files=all', '--ignored').split('\n').filter((l) => !/^.. (dir\/)?\.rotaris\//.test(l)).join('\n'),
      head: quiet('rev-parse', 'HEAD'), symbolic: quiet('symbolic-ref', '-q', 'HEAD'), log: quiet('reflog', 'show', '--format=%H %gs', 'HEAD'), main: quiet('reflog', 'show', '--format=%H %gs', 'main'), stash: quiet('stash', 'list'), config: existsSync(join(ws, '.git', 'config')) ? readFileSync(join(ws, '.git', 'config'), 'utf8') : '',
    };
  };
  const nothingLeft = (sid = SID) => {
    expect(existsSync(treePath(sid))).toBe(false);
    expect(git(ws, 'for-each-ref', '--format=%(refname)', 'refs/heads/rotaris', 'refs/rotaris').trim()).toBe('');
    expect(git(ws, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
    const scratch = join(ws, '.rotaris', 'checkpoints');
    expect(existsSync(scratch) ? readdirSync(scratch) : []).toEqual([]);
  };

  /** A repository with two commits, and the project folder's submodules made from it. */
  const library = () => {
    const lib = join(root, 'lib'); mkdirSync(lib); init(lib);
    for (const text of ['1', '2']) { writeFileSync(join(lib, 'x'), text); git(lib, 'add', '.'); git(lib, 'commit', '-q', '-m', text); }
    return lib;
  };
  const addSubmodule = (lib: string, name: string) => git(ws, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, name);

  /** One folder holding every kind of uncommitted change this suite knows. */
  const dirty = () => {
    seed();
    put('a.txt', 'one\nunstaged\n');
    put('b.txt', 'two\nstaged\n'); git(ws, 'add', 'b.txt');
    put('dir/c.txt', 'staged\n'); git(ws, 'add', 'dir/c.txt'); put('dir/c.txt', 'staged, then edited\n');
    unlinkSync(join(ws, 'dir/d.txt'));
    put('new/untracked file.txt', 'untracked\n');
    put('staged-new.txt', 'new\n'); git(ws, 'add', 'staged-new.txt');
    put('debug.log', 'ignored\n'); put('.env', 'SECRET=1\n'); put('node_modules/x/index.js', 'ignored\n');
  };

  it('clauses 1, 3 and 4: the worktree holds every edit, no ignored file, on its own branch at HEAD; the snapshot is its tree; the folder is untouched', async () => {
    dirty();
    const before = folder();
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    expect(r).toMatchObject({ path: treePath(), branch: `rotaris/session/${SID}`, baseBranch: 'main', baseRevision: before.head.trim(), createdBySession: true, edits: 6 });
    expect(files(r.path)).toEqual(without(before.files, (p) => p === 'debug.log' || p === '.env' || p.startsWith('node_modules')));
    // The edits are unstaged and untracked in the new tree, and its index is the commit's.
    expect(git(r.path, 'diff', '--cached', '--name-only')).toBe('');
    expect(git(r.path, 'status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean).sort()).toEqual([' D dir/d.txt', ' M a.txt', ' M b.txt', ' M dir/c.txt', '?? "new/untracked file.txt"', '?? staged-new.txt']);
    // The snapshot: a commit on HEAD, reachable from no branch, holding exactly the tree.
    expect(git(ws, 'rev-parse', startSnapshotRef(SID)).trim()).toBe(r.snapshot);
    expect(await startSnapshotOf(r.path, SID, deps)).toBe(r.snapshot);
    expect(git(ws, 'log', '-1', '--format=%P %an', r.snapshot).trim()).toBe(`${r.baseRevision} rotaris`);
    expect(git(ws, 'branch', '-a', '--contains', r.snapshot).trim()).toBe('');
    expect(git(ws, 'show', `${r.snapshot}:dir/c.txt`)).toBe('staged, then edited\n');
    expect(git(ws, 'ls-tree', '-r', '--name-only', r.snapshot).trim().split('\n').sort()).toEqual(['.gitignore', 'a.txt', 'b.txt', 'dir/c.txt', 'new/untracked file.txt', 'run.sh', 'staged-new.txt'].sort());
  });

  it('a clean folder starts at HEAD, and its snapshot is still a commit of its own', async () => {
    seed();
    const before = folder();
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    expect(r.edits).toBe(0);
    expect(r.snapshot).not.toBe(r.baseRevision);
    expect(git(ws, 'rev-parse', `${r.snapshot}^{tree}`)).toBe(git(ws, 'rev-parse', 'HEAD^{tree}'));
    expect(git(r.path, 'status', '--porcelain')).toBe('');
  });

  it('clause 4: a capture of the untouched worktree equals the snapshot, so a review starts empty; an edit is the whole difference', async () => {
    dirty();
    const r = await inWorktree();
    const now = await capture(r.path, { sessionId: SID, sequence: 1, includeUntracked: true, recordClean: true, message: 'now' }, deps);
    if (now.outcome !== 'recorded') throw new Error(now.outcome);
    expect(git(ws, 'diff-tree', '-r', '--name-status', r.snapshot, now.commit)).toBe('');
    writeFileSync(join(r.path, 'a.txt'), 'the agent\n');
    const later = await capture(r.path, { sessionId: SID, sequence: 2, includeUntracked: true, message: 'later' }, deps);
    if (later.outcome !== 'recorded') throw new Error(later.outcome);
    expect(git(ws, 'diff-tree', '-r', '--name-status', r.snapshot, later.commit).trim()).toBe('M\ta.txt');
  });

  it('clause 4: the snapshot is outside the checkpoints\' numbering and is removed with the session, from any tree of the repository', async () => {
    dirty();
    const r = await inWorktree();
    const c = await capture(r.path, { sessionId: SID, sequence: 1, includeUntracked: true, message: 'c' }, deps);
    expect(c.outcome).toBe('recorded');
    const listed = await listRefs(ws, SID, deps);
    expect(listed.ok && listed.entries.map((e) => e.sequence)).toEqual([1]);
    expect(await deleteNamespace(ws, SID, deps)).toEqual({ deleted: 2 });
    expect(git(ws, 'for-each-ref', 'refs/rotaris').trim()).toBe('');
    expect(await deleteNamespace(ws, SID, deps)).toEqual({ deleted: 0 });
  });

  it('kinds that change: a file for a folder, a folder for a file, a rename, a conflict\'s markers, an entry staged and gone', async () => {
    seed();
    git(ws, 'checkout', '-q', '-b', 'other'); put('a.txt', 'theirs\n'); commit('theirs');
    git(ws, 'checkout', '-q', 'main'); put('a.txt', 'ours\n'); commit('ours');
    try { git(ws, 'merge', 'other'); } catch { /* the conflict is the case */ }
    rmSync(join(ws, 'dir'), { recursive: true }); put('dir', 'now a file\n');
    unlinkSync(join(ws, 'b.txt')); put('b.txt/inner.txt', 'now a folder\n');
    renameSync(join(ws, 'run.sh'), join(ws, 'start.sh'));
    put('was-staged.txt', 'x\n'); git(ws, 'add', 'was-staged.txt'); unlinkSync(join(ws, 'was-staged.txt'));
    git(ws, 'rm', '-q', '--cached', '.gitignore');
    const before = folder();
    expect(before.files['a.txt']).toContain('<<<<<<<');
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    expect(files(r.path)).toEqual(before.files);
  });

  it.skipIf(!posix)('links, executable bits and names that are not UTF-8 arrive as they are', async () => {
    seed();
    mkdirSync(join(ws, 'real')); put('real/x.txt', 'x\n'); symlinkSync('real', join(ws, 'to-dir')); symlinkSync('a.txt', join(ws, 'to-file')); commit('links');
    chmodSync(join(ws, 'run.sh'), 0o777 & ~process.umask());
    unlinkSync(join(ws, 'to-file')); symlinkSync('nowhere', join(ws, 'to-file'));
    unlinkSync(join(ws, 'to-dir')); put('to-dir/inner.txt', 'a folder where a link was\n');
    rmSync(join(ws, 'dir'), { recursive: true }); symlinkSync('real', join(ws, 'dir'));
    writeFileSync(Buffer.concat([Buffer.from(`${ws}/caf`), Buffer.from([0xe9]), Buffer.from('.txt')]), 'latin1 name\n');
    put('tab\tand "quote"\n.txt', 'odd\n');
    const before = folder();
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    expect(files(r.path)).toEqual(before.files);
    // The link's target was never written through.
    expect(readFileSync(join(ws, 'real/x.txt'), 'utf8')).toBe('x\n');
  });

  it('CRLF: a file committed with CRLF under text=auto is no edit, an edited one keeps its endings, and safecrlf refuses nothing', async () => {
    init();
    put('.gitignore', '.rotaris/\n'); put('win.txt', 'one\r\ntwo\r\n'); put('edited.txt', 'one\r\ntwo\r\n');
    commit();
    put('.gitattributes', '* text=auto\n'); git(ws, 'add', '.gitattributes'); git(ws, 'commit', '-q', '-m', 'attributes');
    git(ws, 'config', 'core.safecrlf', 'true');
    put('edited.txt', 'one\r\ntwo\r\nthree\r\n');
    const before = folder();
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    expect(r.edits).toBe(1);
    expect(files(r.path)).toEqual(before.files);
  });

  it('a very long path is copied', async () => {
    seed();
    const long = Array.from({ length: posix ? 12 : 2 }, (_, i) => `${String(i)}-${'x'.repeat(posix ? 200 : 20)}`).join('/');
    put(`${long}/deep.txt`, 'deep\n');
    const before = folder();
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    expect(files(r.path)).toEqual(before.files);
  });

  it('a submodule: its moved commit and a new one come along, an untouched one stays, and the session\'s checkpoints work with none checked out', async () => {
    const lib = library();
    seed();
    addSubmodule(lib, 'moved'); addSubmodule(lib, 'still'); addSubmodule(lib, 'silent');
    git(ws, 'config', '-f', '.gitmodules', 'submodule.silent.ignore', 'all'); commit('submodules');
    git(join(ws, 'moved'), 'checkout', '-q', 'HEAD~1'); git(join(ws, 'silent'), 'checkout', '-q', 'HEAD~1');
    addSubmodule(lib, 'fresh');
    const before = folder();
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    const link = (at: string, path: string) => git(ws, 'ls-tree', at, path).split(/\s+/)[2];
    expect(link(r.snapshot, 'moved')).toBe(git(join(ws, 'moved'), 'rev-parse', 'HEAD').trim());
    expect(link(r.snapshot, 'still')).toBe(link('HEAD', 'still'));
    // `ignore = all` silences Git's own reports; the commit the user moved to is an edit all the same.
    expect(link(r.snapshot, 'silent')).toBe(git(join(ws, 'silent'), 'rev-parse', 'HEAD').trim());
    expect(link(r.snapshot, 'fresh')).toBe(git(join(ws, 'fresh'), 'rev-parse', 'HEAD').trim());
    writeFileSync(join(r.path, 'a.txt'), 'the agent\n');
    const c = await capture(r.path, { sessionId: SID, sequence: 1, includeUntracked: true, message: 'c' }, deps);
    if (c.outcome !== 'recorded') throw new Error(JSON.stringify(c));
    expect(git(ws, 'diff-tree', '-r', '--name-only', r.snapshot, c.commit).trim()).toBe('a.txt');
  });

  it('a file Git is told to assume unchanged, or to skip, is compared all the same', async () => {
    seed();
    put('a.txt', 'local tweak\n'); git(ws, 'update-index', '--assume-unchanged', 'a.txt');
    put('b.txt', 'another\n'); git(ws, 'update-index', '--skip-worktree', 'b.txt');
    const before = folder();
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    expect(readFileSync(join(r.path, 'a.txt'), 'utf8')).toBe('local tweak\n');
    expect(readFileSync(join(r.path, 'b.txt'), 'utf8')).toBe('another\n');
  });

  it('a repository of its own inside the folder is left out and named, and the rest comes along', async () => {
    seed();
    mkdirSync(join(ws, 'nested')); init(join(ws, 'nested')); put('nested/n.txt', 'n\n'); put('a.txt', 'edit\n');
    const before = folder();
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    expect(files(r.path)).toEqual(without(before.files, (p) => p.startsWith('nested')));
    expect(r.notCopied).toEqual(['nested/']);
  });

  it('work inside a submodule that is not committed there is named, and a clean submodule is not', async () => {
    const lib = library();
    seed();
    for (const name of ['clean', 'edited', 'grown', 'silent']) addSubmodule(lib, name);
    git(ws, 'config', '-f', '.gitmodules', 'submodule.silent.ignore', 'all'); commit('submodules');
    put('edited/x', 'not committed\n'); put('grown/new.txt', 'untracked\n'); put('silent/x', 'not committed\n');
    const before = folder();
    const r = await inWorktree();
    expect(folder()).toEqual(before);
    expect(r).toMatchObject({ edits: 0, notCopied: ['edited', 'grown', 'silent'] });
  });

  it('nothing is named where everything came along', async () => {
    dirty();
    expect((await inWorktree()).notCopied).toEqual([]);
  });

  describe('edits the new tree cannot derive again are set in its index', () => {
    /** What the snapshot holds at `path`, as mode and content, against what the project folder's own index or file holds. */
    const held = (snapshot: string, path: string) => { const [mode, , sha] = git(ws, 'ls-tree', snapshot, '--', path).split(/\s+/); return sha === undefined ? 'absent' : `${String(mode)} ${git(ws, 'cat-file', 'blob', sha)}`; };
    /** A later checkpoint and the review compare against the snapshot, so an untouched tree must read as no difference. */
    const nothingToReview = async (r: { path: string; snapshot: string }) => {
      const c = await capture(r.path, { sessionId: SID, sequence: 1, includeUntracked: true, recordClean: true, message: 'c' }, deps);
      if (c.outcome !== 'recorded') throw new Error(JSON.stringify(c));
      expect(git(ws, 'diff-tree', '-r', '--name-status', r.snapshot, c.commit)).toBe('');
    };

    it.each([['added with force', ['add', '-f', '.env']], ['announced with force', ['add', '-fN', '.env']]] as const)('an ignored file %s', async (_what, args) => {
      seed(); put('.env', 'X=1\n'); git(ws, ...args);
      const before = folder();
      const r = await inWorktree();
      expect(folder()).toEqual(before);
      expect(readFileSync(join(r.path, '.env'), 'utf8')).toBe('X=1\n');
      expect(held(r.snapshot, '.env')).toBe('100644 X=1\n');
      await nothingToReview(r);
    });

    it('a tracked file moved to a name that is ignored', async () => {
      seed(); put('x.log', 'log\n'); git(ws, 'add', '-f', 'x.log'); git(ws, 'commit', '-q', '-m', 'log'); git(ws, 'mv', 'x.log', 'y.log');
      const before = folder();
      const r = await inWorktree();
      expect(folder()).toEqual(before);
      expect([held(r.snapshot, 'x.log'), held(r.snapshot, 'y.log')]).toEqual(['absent', '100644 log\n']);
      await nothingToReview(r);
    });

    it('an executable bit where Git does not trust the file system: of a tracked file, of one edited since, and of a new one', async () => {
      seed(); put('edited.sh', '#!/bin/sh\n'); commit('edited');
      git(ws, 'config', 'core.fileMode', 'false');
      git(ws, 'update-index', '--chmod=+x', 'run.sh', 'edited.sh'); put('edited.sh', '#!/bin/sh\necho more\n');
      put('new.sh', 'new\n'); git(ws, 'add', '--chmod=+x', 'new.sh');
      const before = folder();
      const r = await inWorktree();
      expect(folder()).toEqual(before);
      expect([held(r.snapshot, 'run.sh'), held(r.snapshot, 'edited.sh'), held(r.snapshot, 'new.sh')]).toEqual(['100755 #!/bin/sh\n', '100755 #!/bin/sh\necho more\n', '100755 new\n']);
      await nothingToReview(r);
    });

    it.skipIf(!posix)('a filter that does not give back what it took refuses nothing: Git reads the file it wrote the same way each time', async () => {
      seed(); git(ws, 'config', 'filter.x.clean', 'sed s/SECRET/CLEAN/'); git(ws, 'config', 'filter.x.smudge', 'sed s/CLEAN/SMUDGED/');
      put('.gitattributes', '*.f filter=x\n'); put('q.f', 'SECRET\n'); put('forced.log', 'SECRET\n'); git(ws, 'add', '-f', 'forced.log');
      const before = folder();
      const r = await inWorktree();
      expect(folder()).toEqual(before);
      expect(readFileSync(join(r.path, 'q.f'), 'utf8')).toBe('SMUDGED\n');
      await nothingToReview(r);
    });
  });

  describe('a path the user\'s checkout leaves out is no deletion', () => {
    const wide = () => { seed(); put('other/o1.txt', '1\n'); put('other/o2.txt', '2\n'); commit('other'); };
    const legacy = () => {
      git(ws, 'config', 'core.sparseCheckout', 'true'); mkdirSync(join(ws, '.git/info'), { recursive: true });
      writeFileSync(join(ws, '.git/info/sparse-checkout'), '/*\n!/other/\n'); git(ws, 'read-tree', '-mu', 'HEAD');
    };
    it.each([
      ['a cone sparse checkout', () => { git(ws, 'sparse-checkout', 'set', '--cone', 'dir'); }],
      ['a sparse checkout by patterns', () => { git(ws, 'sparse-checkout', 'set', '--no-cone', '/*', '!/other/'); }],
      ['a sparse checkout set by hand', legacy],
      ['a sparse index', () => { git(ws, 'sparse-checkout', 'set', '--cone', '--sparse-index', 'dir'); }],
      ['a file skipped without a sparse checkout', () => { git(ws, 'update-index', '--skip-worktree', 'other/o1.txt'); unlinkSync(join(ws, 'other/o1.txt')); }],
    ] as const)('%s', async (_what, narrow) => {
      wide(); narrow();
      put('dir/c.txt', 'edited\n'); unlinkSync(join(ws, 'dir/d.txt'));
      expect(existsSync(join(ws, 'other/o1.txt'))).toBe(false);
      const before = folder();
      const r = await inWorktree();
      expect(folder()).toEqual(before);
      expect(r.edits).toBe(2);
      expect(git(ws, 'diff-tree', '-r', '--name-status', 'HEAD', r.snapshot).trim().split('\n')).toEqual(['M\tdir/c.txt', 'D\tdir/d.txt']);
      // A checkpoint of the session's tree has the same eyes.
      const c = await capture(r.path, { sessionId: SID, sequence: 1, includeUntracked: true, message: 'c' }, deps);
      if (c.outcome !== 'recorded') throw new Error(JSON.stringify(c));
      expect(git(ws, 'diff-tree', '-r', '--name-status', r.snapshot, c.commit)).toBe('');
    });

    it('a staged change of a left-out path, and a file standing outside the cone, come along', async () => {
      wide();
      put('other/o1.txt', 'staged\n'); git(ws, 'add', 'other/o1.txt'); git(ws, 'update-index', '--skip-worktree', 'other/o1.txt'); unlinkSync(join(ws, 'other/o1.txt'));
      const before = folder();
      const r = await inWorktree();
      expect(folder()).toEqual(before);
      expect(git(ws, 'show', `${r.snapshot}:other/o1.txt`)).toBe('staged\n');
      git(ws, 'update-index', '--no-skip-worktree', 'other/o1.txt'); git(ws, 'reset', '-q', '--hard');
      git(ws, 'sparse-checkout', 'set', '--cone', 'dir'); put('other/o2.txt', 'written outside the cone\n');
      const second = await start({ sid: 'second' });
      if (!second.ok || second.value.placement !== 'worktree') throw new Error(JSON.stringify(second));
      expect(git(ws, 'diff-tree', '-r', '--name-status', 'HEAD', second.value.snapshot).trim()).toBe('M\tother/o2.txt');
    });
  });

  describe('clause 2: where the session works in the project folder', () => {
    it('no repository: no snapshot and no error; required, it is refused', async () => {
      put('a.txt', 'x\n');
      const before = folder();
      expect(await inFolder()).toEqual({ placement: 'folder', why: 'no Git repository', snapshot: null });
      expect((await start({ required: true })).ok).toBe(false);
      expect(folder()).toEqual(before);
    });
    it('a detached HEAD: the folder, with its snapshot; required, REQ-GIT-006\'s sentence and nothing made', async () => {
      dirty(); git(ws, 'checkout', '-q', '--detach');
      const before = folder();
      expect(await start({ required: true })).toEqual({ ok: false, error: 'Detached HEAD cannot host an isolated session or integration.' });
      nothingLeft();
      const r = await inFolder();
      expect(r.why).toBe('a detached HEAD');
      expect(git(ws, 'show', `${r.snapshot!}:a.txt`)).toBe('one\nunstaged\n');
      expect(folder()).toEqual(before);
    });
    it('a repository with no commit has nothing to cut a worktree from: the folder, with a parentless snapshot', async () => {
      init(); put('.gitignore', '.rotaris/\n'); put('a.txt', 'x\n'); put('b.txt', 'y\n'); git(ws, 'add', 'b.txt');
      const before = folder();
      const r = await inFolder();
      expect(r.why).toBe('no commit yet');
      expect(git(ws, 'log', '-1', '--format=%P', r.snapshot!).trim()).toBe('');
      expect(git(ws, 'ls-tree', '-r', '--name-only', r.snapshot!).trim().split('\n')).toEqual(['.gitignore', 'a.txt', 'b.txt']);
      expect(folder()).toEqual(before);
      expect(before.head).toBe('none');
    });
    it('a subfolder of a repository: the folder, its snapshot holding that folder and its edits alone', async () => {
      dirty();
      const outer = ws; ws = join(outer, 'dir');
      try {
        const before = folder();
        const r = await inFolder();
        expect(r.why).toBe('not the root of its worktree');
        expect(git(outer, 'ls-tree', '-r', '--name-only', r.snapshot!).trim()).toBe('dir/c.txt');
        expect(git(outer, 'show', `${r.snapshot!}:dir/c.txt`)).toBe('staged, then edited\n');
        expect(folder()).toEqual(before);
        expect(await start({ required: true, sid: 'other' })).toEqual({ ok: false, error: 'Workspace must be the root of its Git worktree.' });
      } finally { ws = outer; }
    });
  });

  it('an attached worktree is recorded as it stands, and nothing is copied into it', async () => {
    dirty();
    const other = join(root, 'other'); git(ws, 'worktree', 'add', '-q', '-b', 'feat', other);
    writeFileSync(join(other, 'a.txt'), 'theirs\n');
    const before = folder(); const there = files(other);
    const r = await prepareStart({ root: ws, sessionId: SID, tree: { kind: 'attach', path: other } }, deps);
    if (!r.ok || r.value.placement !== 'worktree') throw new Error('not attached');
    expect(r.value).toMatchObject({ branch: 'feat', baseBranch: 'main', createdBySession: false });
    expect(git(ws, 'show', `${r.value.snapshot}:a.txt`)).toBe('theirs\n');
    expect(files(other)).toEqual(there);
    expect(folder()).toEqual(before);
  });

  describe('clause 5: a failure leaves the folder as it was and nothing of the start', () => {
    /**
     * A `git` that breaks at its Nth call: refuses it, carries it out and then reports a failure, carries it out and never
     * answers, or `stops`: carries it out and answers nothing from then on, the undoing included — what a killed process leaves.
     */
    const breaking = (n: number, how: 'refuses' | 'fails after' | 'hangs after' | 'stops'): StartDeps => {
      const real = execFileSync('sh', ['-c', 'command -v git'], { env }).toString().trim();
      const count = join(root, 'count'); writeFileSync(count, '0');
      const script = join(root, 'git-shim.sh');
      const run = `"${real}" "$@" >/dev/null 2>&1`;
      const then = { refuses: 'echo broken >&2; exit 9', 'fails after': `${run}; echo broken >&2; exit 9`, 'hangs after': `${run}; exec sleep 30`, stops: `[ $n -eq ${String(n)} ] && ${run}; echo broken >&2; exit 9` }[how];
      writeFileSync(script, `#!/bin/sh\nn=$(($(cat "${count}") + 1)); echo $n > "${count}"\nif [ $n ${how === 'stops' ? '-ge' : '-eq'} ${String(n)} ]; then ${then}; fi\nexec "${real}" "$@"\n`, { mode: 0o755 });
      const bound = how === 'hangs after' ? { refTimeoutMs: millis(400), treeTimeoutMs: millis(400), timeoutMs: millis(400) } : {};
      return { clocks, env, executable: script, ...bound };
    };
    const calls = () => Number(readFileSync(join(root, 'count'), 'utf8'));

    it.skipIf(!posix).each(['refuses', 'fails after'] as const)('at every one of its Git calls (the call %s)', { timeout: 120_000 }, async (how) => {
      dirty();
      const before = folder();
      const total = breaking(0, how);
      expect((await start({}, total)).ok).toBe(true);
      const n = calls();
      expect(await discardStart({ root: ws, sessionId: SID, worktree: { path: treePath(), branch: `rotaris/session/${SID}`, baseRevision: before.head.trim() } }, deps)).toEqual({ left: [] });
      nothingLeft();
      expect(n).toBeGreaterThan(20);
      for (let i = 1; i <= n; i += 1) {
        const r = await start({}, breaking(i, how));
        // Every failure refuses the start: none is read as a reason to work in the folder.
        expect(r.ok, `call ${String(i)}`).toBe(false);
        if (!r.ok) expect(r.error).not.toBe('');
        expect(folder(), `call ${String(i)}`).toEqual(before);
        nothingLeft();
      }
    });

    it.skipIf(!posix)('when Git is abandoned at its bound while it makes the worktree, copies or records', { timeout: 60_000 }, async () => {
      dirty();
      const before = folder();
      expect((await start({}, breaking(0, 'refuses'))).ok).toBe(true);
      const n = calls();
      await discardStart({ root: ws, sessionId: SID, worktree: { path: treePath(), branch: `rotaris/session/${SID}`, baseRevision: before.head.trim() } }, deps);
      for (const i of [Math.floor(n / 3), Math.floor(n / 2), n - 6, n - 2, n - 1]) {
        const r = await start({}, breaking(i, 'hangs after'));
        expect(r.ok, `call ${String(i)}`).toBe(false);
        if (!r.ok) expect(r.error).toMatch(/timed out/);
        expect(folder(), `call ${String(i)}`).toEqual(before);
        nothingLeft();
      }
    });

    it.skipIf(!posix)('cut off after any one of its Git calls, with nothing undone, the folder is still as it was', { timeout: 60_000 }, async () => {
      dirty();
      const before = folder();
      expect((await start({ sid: 'whole' }, breaking(0, 'refuses'))).ok).toBe(true);
      const n = calls();
      for (let i = 1; i < n; i += 1) {
        expect((await start({ sid: `cut-${String(i)}` }, breaking(i, 'stops'))).ok).toBe(false);
        expect(folder(), `call ${String(i)}`).toEqual(before);
      }
    });

    const hook = (name: string, body: string) => { mkdirSync(join(ws, '.git/hooks'), { recursive: true }); writeFileSync(join(ws, '.git/hooks', name), `#!/bin/sh\n${body}\n`, { mode: 0o755 }); };

    it.skipIf(!posix)('the checkout has the limit of a command that writes a tree, not a ref\'s; past it, the text says which', { timeout: 30_000 }, async () => {
      seed(); hook('post-checkout', 'sleep 2');
      const slow = await start({}, { ...deps, timeoutMs: millis(1_000) });
      expect(slow.ok).toBe(true);
      const cut = await start({ sid: 'cut' }, { ...deps, treeTimeoutMs: millis(1_000) });
      expect(cut.ok).toBe(false);
      if (!cut.ok) expect(cut.error).toMatch(/^Git timed out after 1s: worktree add /);
      expect(existsSync(treePath('cut'))).toBe(false);
    });

    it.skipIf(!posix)('a start as a whole ends at its own limit, whatever its commands are allowed one by one', { timeout: 30_000 }, async () => {
      seed(); hook('post-checkout', 'sleep 5');
      const before = folder();
      const r = await start({}, { ...deps, totalMs: millis(1_500) });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/^Git timed out after \ds: /);
      expect(folder()).toEqual(before);
      nothingLeft();
    });

    it.skipIf(!posix)('what the undoing could not remove is part of the reason', async () => {
      seed(); hook('post-checkout', 'git commit -q --allow-empty -m "the hook\'s own"');
      const before = folder();
      const r = await start();
      expect(r).toEqual({ ok: false, error: `The new worktree is not at the commit it was cut from; left behind: rotaris/session/${SID} has moved or is checked out` });
      expect(folder()).toEqual(before);
      expect(existsSync(treePath())).toBe(false);
    });

    it('two starts with one session id at once: one session, whole, and one refusal; and a retry waits for the undoing', async () => {
      dirty();
      for (let i = 0; i < 6; i += 1) {
        const sid = `twice-${String(i)}`;
        const [a, b] = await Promise.all([start({ sid }), new Promise((r) => setTimeout(r, i * 8)).then(() => start({ sid }))]);
        const won = [a, b].filter((x) => x.ok);
        expect(won).toHaveLength(1);
        expect(readFileSync(join(treePath(sid), 'a.txt'), 'utf8')).toBe('one\nunstaged\n');
        const first = won[0]!;
        if (!first.ok || first.value.placement !== 'worktree') throw new Error('no worktree');
        expect(await startSnapshotOf(ws, sid, deps)).toBe(first.value.snapshot);
        const undoing = discardStart({ root: ws, sessionId: sid, worktree: { path: first.value.path, branch: first.value.branch, baseRevision: first.value.baseRevision } }, deps);
        const again = await start({ sid });
        expect(await undoing).toEqual({ left: [] });
        expect(again.ok).toBe(true);
        expect(existsSync(join(treePath(sid), 'a.txt'))).toBe(true);
      }
    });

    it.skipIf(!posix || process.getuid?.() === 0)('a file that cannot be read refuses the start with its name, before anything is made', async () => {
      seed(); put('secret.bin', 'x'); chmodSync(join(ws, 'secret.bin'), 0o000);
      const r = await start();
      chmodSync(join(ws, 'secret.bin'), 0o600);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain('secret.bin');
      nothingLeft();
    });

    it('a session id used before refuses and leaves the first session\'s tree, branch and snapshot alone', async () => {
      dirty();
      const first = await inWorktree();
      const there = files(first.path);
      const again = await start();
      expect(again).toEqual({ ok: false, error: `Worktree path already exists: ${first.path}` });
      expect(files(first.path)).toEqual(there);
      expect(await startSnapshotOf(ws, SID, deps)).toBe(first.snapshot);
      // The same id under another path meets the snapshot's ref, and takes back only what it made itself.
      const elsewhere = await prepareStart({ root: ws, sessionId: SID, tree: { kind: 'new', branch: `rotaris/session/${SID}`, path: treePath('elsewhere'), required: false } }, deps);
      expect(elsewhere.ok).toBe(false);
      expect(await startSnapshotOf(ws, SID, deps)).toBe(first.snapshot);
      expect(git(ws, 'for-each-ref', '--format=%(refname)', 'refs/heads/rotaris').trim()).toBe(`refs/heads/rotaris/session/${SID}`);
      expect(existsSync(treePath('elsewhere'))).toBe(false);
    });

    it('the undoing never removes a branch that was there, that moved, or a folder outside the product\'s directory', async () => {
      seed();
      git(ws, 'branch', 'mine');
      const r = await start({ branch: 'mine' });
      if (!r.ok || r.value.placement !== 'worktree') throw new Error('no worktree');
      expect(r.value.branch).toBe('mine-2');
      writeFileSync(join(r.value.path, 'a.txt'), 'work\n'); git(r.value.path, 'commit', '-q', '-am', 'work');
      const undone = await discardStart({ root: ws, sessionId: SID, worktree: { path: r.value.path, branch: 'mine-2', baseRevision: r.value.baseRevision } }, deps);
      expect(undone.left).toEqual(['mine-2 has moved or is checked out']);
      expect(git(ws, 'branch', '--format=%(refname:short)').trim().split('\n')).toEqual(['main', 'mine', 'mine-2']);
      const outside = await discardStart({ root: ws, sessionId: null, worktree: { path: ws, branch: 'main', baseRevision: r.value.baseRevision } }, deps);
      expect(outside.left).toEqual([`${ws} is not a session's worktree`]);
      expect(existsSync(join(ws, 'a.txt'))).toBe(true);
    });
  });
});
