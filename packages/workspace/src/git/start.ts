import { existsSync } from 'node:fs';
import { lstat, mkdir, rm, rmdir, unlink } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { err, ok, type Millis, type Result } from '@rotaris/kernel';
import { START_TREE_LIMIT_MS } from '@rotaris/contracts';
import { bytePath, CHECKPOINT_TREE_TIMEOUT, checkpointFailureText, GitSession, rawEntries, refCheck, startSnapshotOf, startSnapshotRef, type CheckpointDeps } from './checkpoints.js';
import { checkAttach, createWorktree, type WorktreeDeps } from './worktrees.js';
import { excludedPath, resolvedPath } from './paths.js';

/**
 * PD-GIT-007 — THE TREE A NEW SESSION STARTS IN. A session of a Git project gets a worktree of its own that holds the
 * user's uncommitted edits, and what that tree holds before the agent's first act is recorded as its start snapshot.
 *
 * The user's work is only ever READ here. The project folder's files are hashed into the repository's object store
 * through a private index (`GitSession.stageWorkingTree`, the checkpoints' own reading); no command below names the
 * folder's index, its HEAD or its branch, and every file written lies in the tree this start made. The order keeps a
 * failure cheap: the edits are read BEFORE anything is created, and whatever fails after that is undone (clause 5) by
 * `discardStart`, which removes only what this start made — a branch that has moved, or that another tree has checked
 * out, stays.
 *
 * Its commands have a checkpoint's two limits, the checkout among those that write a tree (clause 8), and the start as a
 * whole has `START_TREE_LIMIT_MS`, from which main's and the run host's waits are derived. The undoing is outside it.
 */
export interface StartDeps extends CheckpointDeps, Pick<WorktreeDeps, 'platform' | 'timeoutMs'> {
  /** The start as a whole, its undoing aside; `START_TREE_LIMIT_MS` by default. */
  readonly totalMs?: Millis;
}

/** Why a new session works in the project folder (clause 2), as the log says it. */
export type FolderReason = 'no Git repository' | 'not the root of its worktree' | 'a detached HEAD' | 'no commit yet';

export type StartTree =
  | { readonly placement: 'worktree'; readonly path: string; readonly branch: string; readonly baseBranch: string; readonly baseRevision: string; readonly createdBySession: boolean; readonly snapshot: string; readonly edits: number;
    /** The repositories inside the project folder with work that is not here: Git keeps none of it in the outer one (clause 3). */
    readonly notCopied: readonly string[] }
  /** `snapshot` is null exactly where there is no repository to hold one. */
  | { readonly placement: 'folder'; readonly why: FolderReason; readonly snapshot: string | null };

export interface PrepareStartInput {
  readonly root: string;
  readonly sessionId: string;
  readonly tree:
    /**
     * A new worktree on `branch` at `path`. `required`: the start asked for one, or another run shares the project folder
     * (PD-GIT-001), so clause 2's cases refuse the start with REQ-GIT-006's text instead of staying in the folder.
     */
    | { readonly kind: 'new'; readonly branch: string; readonly path: string; readonly required: boolean }
    /** An existing worktree of the repository (REQ-GIT-011): nothing is copied into it, and its content is recorded. */
    | { readonly kind: 'attach'; readonly path: string };
}

const GITLINK = '160000';
type Step<T = undefined> = Result<T, string>;
type Edits = ReturnType<typeof rawEntries>;
/** A path in Git's bytes, as a person reads it. */
const shown = (path: string): string => Buffer.from(path, 'latin1').toString('utf8');

/** A snapshot on record is never replaced: the id has started a session before (REQ-GIT-046). */
async function unrecorded(s: GitSession, sessionId: string): Promise<Step> {
  const ref = startSnapshotRef(sessionId);
  const there = await s.git(['rev-parse', '--verify', '--quiet', ref], 'ref');
  if (there.result.outcome === 'exited' && there.result.status === 0) return err(`Session ${sessionId} already has a start snapshot`);
  if (there.result.outcome !== 'exited' || there.result.status !== 1) return err(checkpointFailureText(there.result, there.args, there.limitMs));
  return ok(undefined);
}

/** Clause 4: `tree`, written as a commit under the session's start ref; HEAD is its parent when there is one. */
async function record(s: GitSession, sessionId: string, head: string | null, tree: string): Promise<Step<string>> {
  const ref = startSnapshotRef(sessionId);
  const commit = await s.text(['commit-tree', tree, ...(head === null ? [] : ['-p', head]), '-m', `rotaris start snapshot for session ${sessionId}`], 'tree', { identity: true });
  if (!commit.ok) return err(commit.detail);
  const made = commit.text.trim();
  const created = await s.text(['update-ref', ref, made, ''], 'ref');
  // The empty old value refuses a ref that has come to be since it was asked for.
  if (created.ok) return ok(made);
  // Abandoned at its bound, the update may have gone through all the same; it is taken back then.
  await s.text(['update-ref', '-d', ref, made], 'ref');
  return err(created.detail);
}

/** Clause 4 for a tree nothing is copied into: what it holds, recorded. */
async function recordStanding(s: GitSession, sessionId: string, head: string | null): Promise<Step<string>> {
  const free = await unrecorded(s, sessionId);
  if (!free.ok) return free;
  const staged = await s.stageWorkingTree(true, head);
  return staged.ok ? record(s, sessionId, head, staged.tree) : err(staged.detail);
}

/** What two trees hold differently, the product's own directory aside (REQ-GIT-003), and whatever a submodule's `ignore` silences. */
async function differences(s: GitSession, from: string, to: string): Promise<Step<Edits>> {
  const r = await s.text(['diff-tree', '-r', '--raw', '-z', '--no-renames', '--ignore-submodules=none', from, to], 'tree', { bytes: true });
  return r.ok ? ok(rawEntries(r.text.split('\0')).filter((e) => !excludedPath(e.path))) : err(r.detail);
}

const code = (cause: unknown): string | undefined => (cause as NodeJS.ErrnoException).code;

/** The deleted paths taken out of the new tree, each folder that empties with them; deletions first, so a file can take a folder's place. */
async function removePaths(treeRoot: string, paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    const target = bytePath(treeRoot, path);
    try {
      // The entry itself, never what a link points at; a submodule's folder is empty in a new tree.
      if ((await lstat(target)).isDirectory()) await rmdir(target); else await unlink(target);
    } catch (cause) { if (code(cause) !== 'ENOENT' && code(cause) !== 'ENOTDIR') throw cause; }
    for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) {
      try { await rmdir(bytePath(treeRoot, path.slice(0, at))); } catch { break; }
    }
  }
}

/** The files of `paths` written into the tree as `tree` holds them, through a private index. */
async function writeFiles(s: GitSession, tree: string, paths: readonly string[]): Promise<Step> {
  if (paths.length === 0) return ok(undefined);
  const index = s.privateIndex();
  const read = await s.text(['read-tree', tree], 'tree', { index });
  if (!read.ok) return err(read.detail);
  // The attributes first: they decide the line endings and the filters every other file is written with.
  const attributes = paths.filter((p) => p === '.gitattributes' || p.endsWith('/.gitattributes'));
  for (const batch of [attributes, paths.filter((p) => !attributes.includes(p))]) {
    if (batch.length === 0) continue;
    const out = await s.text(['checkout-index', '-f', '-z', '--stdin'], 'tree', { index, stdin: Buffer.from(`${batch.join('\0')}\0`, 'latin1') });
    if (!out.ok) return err(out.detail);
  }
  return ok(undefined);
}
const isFile = (e: Edits[number]): boolean => e.status !== 'D' && e.mode !== GITLINK;

/**
 * Clause 3: the edits — how the project folder's tree differs from the commit the worktree was cut from — put into the new
 * worktree. Files only: the new tree's index stays at that commit, so its `git status` reads the edits as unstaged and
 * untracked. A submodule's commit has no file of its own; it alone is set in the new tree's index, which is where a
 * submodule that is not checked out keeps it.
 */
async function applyEdits(s: GitSession, treeRoot: string, tree: string, edits: Edits): Promise<Step> {
  // A path whose kind changes to or from a submodule cannot be written over; it goes first.
  await removePaths(treeRoot, edits.filter((e) => e.status === 'D' || (e.status === 'T' && (e.mode === GITLINK || e.oldMode === GITLINK))).map((e) => e.path));
  const links = edits.filter((e) => e.mode === GITLINK);
  const linked = await s.indexInfo(undefined, '', links.map((e) => ({ path: e.path, entry: `${e.mode} ${e.sha}` })));
  if (!linked.ok) return err(linked.detail);
  for (const e of links) await mkdir(bytePath(treeRoot, e.path), { recursive: true });
  return writeFiles(s, tree, edits.filter(isFile).map((e) => e.path));
}

/**
 * The new tree read back, which is what its snapshot holds: every edit must be in it with its kind, its mode and its
 * content, or there is no start. Answers the tree read.
 *
 * Two things are put right on the way. What the new tree cannot tell by itself — a file its rules ignore but the user added
 * with force, an executable bit where Git does not trust the file system — stands in the user's index alone, so it is set in
 * the new tree's index too; left out, the next checkpoint would show the agent deleting that file. And a file whose content
 * reads back differently is written once more: read the same way again, that is the user's own filter, which does not give
 * back what it took, and `git status` in the folder would say the same; read a third way, something else is writing there.
 */
async function arrivedTree(s: GitSession, base: string, tree: string, edits: Edits): Promise<Step<string>> {
  let before = new Map<string, Edits[number]>();
  for (let turn = 1; ; turn += 1) {
    const read = await s.stageWorkingTree(true, base);
    if (!read.ok) return err(read.detail);
    const there = await differences(s, base, read.tree);
    if (!there.ok) return there;
    const now = new Map(there.value.map((e) => [e.path, e]));
    const amiss = edits.filter((e) => { const at = now.get(e.path); return at?.mode !== e.mode || (at.sha !== e.sha && at.sha !== before.get(e.path)?.sha); });
    if (amiss.length === 0) return ok(read.tree);
    if (turn === 3) return err(`An uncommitted change did not reach the new worktree: ${shown(amiss[0]!.path)}`);
    const set = await s.indexInfo(undefined, '', amiss.filter((e) => isFile(e) && now.get(e.path)?.mode !== e.mode).map((e) => ({ path: e.path, entry: `${e.mode} ${e.sha}` })));
    if (!set.ok) return err(set.detail);
    const written = await writeFiles(s, tree, amiss.filter(isFile).map((e) => e.path));
    if (!written.ok) return written;
    before = now;
  }
}

/**
 * Clause 9: the repositories inside the project folder whose work stays there — each one Git does not track, and each
 * submodule with changes that are not committed in it. Asked without Git's optional locks: `status` would otherwise write
 * the folder's index. Without an answer every submodule is named, since nothing inside one was copied.
 */
async function notCopied(s: GitSession, repositories: readonly string[]): Promise<Step<readonly string[]>> {
  const listed = await s.text(['ls-files', '-s', '-z'], 'tree', { bytes: true });
  if (!listed.ok) return err(listed.detail);
  const links = listed.text.split('\0').filter((l) => l.startsWith(`${GITLINK} `)).map((l) => shown(l.slice(l.indexOf('\t') + 1)));
  let inside: readonly string[] = [];
  if (links.length > 0) {
    const status = await s.text(['--no-optional-locks', '--literal-pathspecs', 'status', '--porcelain=v2', '-z', '--no-renames', '--ignore-submodules=none', '--untracked-files=normal', '--', ...links], 'ref');
    // `1 <XY> S<commit><modified><untracked> <5 more fields> <path>`: a moved commit comes along and is not named.
    inside = status.ok ? status.text.split('\0').flatMap((l) => { const f = l.split(' '); return /^S.(M.|.U)$/.test(f[2] ?? '') ? [f.slice(f[0] === 'u' ? 10 : 8).join(' ')] : []; }) : links;
  }
  return ok([...repositories.map(shown), ...inside].sort());
}

/** Clause 2, asked of Git: null when the folder can host a worktree. A repository with no commit has nothing to cut one from. */
async function folderReason(s: GitSession, root: string, head: string | null, platform: NodeJS.Platform): Promise<Step<FolderReason | null>> {
  const top = await s.text(['rev-parse', '--show-toplevel'], 'ref');
  if (!top.ok) return err(top.detail);
  if (resolvedPath(top.text.trim(), platform) !== resolvedPath(root, platform)) return ok('not the root of its worktree');
  if (head === null) return ok('no commit yet');
  const branch = await s.git(['symbolic-ref', '--quiet', 'HEAD'], 'ref');
  if (branch.result.outcome === 'exited' && branch.result.status === 0) return ok(null);
  // `--quiet` answers a detached HEAD with exactly 1; anything else is a failure, and a failure is no reason to use the folder.
  if (branch.result.outcome === 'exited' && branch.result.status === 1) return ok('a detached HEAD');
  return err(checkpointFailureText(branch.result, branch.args, branch.limitMs));
}

/** The starts and undoings under way, by session: two at once would each take the other's worktree for what it made itself. */
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(root: string, sessionId: string, work: () => Promise<T>): Promise<T> {
  const key = `${resolve(root)}\0${sessionId}`;
  const mine = (turns.get(key) ?? Promise.resolve()).then(work, work);
  const over = mine.then(() => undefined, () => undefined).then(() => { if (turns.get(key) === over) turns.delete(key); });
  turns.set(key, over);
  return mine;
}

/** Clauses 1 to 5: the tree a new session works in, holding the user's edits, with its start snapshot recorded — or nothing at all. */
export function prepareStart(input: PrepareStartInput, deps: StartDeps): Promise<Result<StartTree, string>> {
  return inTurn(input.root, input.sessionId, () => prepare(input, deps, { ...deps, deadline: Number(deps.clocks.monotonic.now()) + (deps.totalMs ?? START_TREE_LIMIT_MS) }));
}

/** `unbounded` is for the undoing, which a start past its limit needs most. */
async function prepare(input: PrepareStartInput, unbounded: StartDeps, deps: StartDeps): Promise<Result<StartTree, string>> {
  const { root, sessionId, tree } = input;
  const bad = refCheck(sessionId);
  if (bad) return err(bad);
  const s = new GitSession(root, sessionId, deps);
  let undo: DiscardStartInput['worktree'] = null;
  /** True once this start owns the ref, so a failure never takes away another's. */
  let refOwned = false;
  const failed = async (detail: string): Promise<Result<StartTree, string>> => {
    const { left } = undo !== null || refOwned ? await undoStart({ root, sessionId: refOwned ? sessionId : null, worktree: undo }, unbounded) : { left: [] };
    return err(left.length === 0 ? detail : `${detail}; left behind: ${left.join('; ')}`);
  };
  try {
    if (tree.kind === 'attach') {
      const attach = await checkAttach({ root, path: tree.path }, deps);
      if (!attach.ok) return attach;
      const at = new GitSession(attach.value.path, sessionId, deps);
      try {
        const head = await at.head();
        if (head === false) return err('HEAD could not be read');
        const recorded = await recordStanding(at, sessionId, head);
        return recorded.ok ? ok({ placement: 'worktree', ...attach.value, createdBySession: false, snapshot: recorded.value, edits: 0, notCopied: [] }) : err(recorded.error);
      } finally { at.dispose(); }
    }
    const make = (baseRevision: string | undefined, onAttempt?: (branch: string) => void) => createWorktree({ root, branch: tree.branch, path: tree.path, collisionSafe: true, route: 'session', baseRevision, onAttempt, addTimeoutMs: deps.treeTimeoutMs ?? CHECKPOINT_TREE_TIMEOUT }, deps);
    const probe = await s.git(['rev-parse', '--is-inside-work-tree'], 'ref');
    // REQ-GIT-103: whether this is a repository is Git's to say. 128 is its "no"; without Git there is none to use either.
    const unanswered = probe.result.outcome === 'timed-out' || (probe.result.outcome === 'exited' && probe.result.status !== 0 && probe.result.status !== 128);
    if (unanswered) return err(checkpointFailureText(probe.result, probe.args, probe.limitMs));
    const repository = probe.result.outcome === 'exited' && probe.result.status === 0 && probe.result.stdout.trim() === 'true';
    const head = repository ? await s.head() : null;
    if (head === false) return err('HEAD could not be read');
    const why = repository ? await folderReason(s, root, head, deps.platform ?? process.platform) : ok('no Git repository' as const);
    if (!why.ok) return why;
    if (why.value !== null) {
      // The creation's own checks name the reason a worktree cannot be had (REQ-GIT-006), in the words they always had.
      if (tree.required) { const refused = await make(undefined); return refused.ok ? failed('The worktree was not expected here') : err(refused.error); }
      if (!repository) return ok({ placement: 'folder', why: why.value, snapshot: null });
      const recorded = await recordStanding(s, sessionId, head);
      return recorded.ok ? ok({ placement: 'folder', why: why.value, snapshot: recorded.value }) : err(recorded.error);
    }
    const base = head!;
    if (existsSync(tree.path)) return err(`Worktree path already exists: ${tree.path}`);
    const free = await unrecorded(s, sessionId);
    if (!free.ok) return free;
    // The edits are read first: a folder that cannot be read leaves nothing behind.
    const folder = await s.stageWorkingTree(true, base);
    if (!folder.ok) return err(folder.detail);
    const edits = await differences(s, base, folder.tree);
    if (!edits.ok) return edits;
    const staying = await notCopied(s, folder.repositories);
    if (!staying.ok) return staying;

    const existing = await s.text(['for-each-ref', '--format=%(refname)', 'refs/heads/'], 'ref');
    if (!existing.ok) return err(existing.detail);
    const before = new Set(existing.text.split(/\r?\n/));
    const made = await make(base, (branch) => { undo = { path: tree.path, branch: before.has(`refs/heads/${branch}`) ? null : branch, baseRevision: base }; });
    if (!made.ok) return await failed(made.error);
    undo = { path: made.value.path, branch: made.value.branch, baseRevision: base };

    const inTree = new GitSession(made.value.path, sessionId, deps);
    try {
      if ((await inTree.head()) !== base) return await failed('The new worktree is not at the commit it was cut from');
      const applied = await applyEdits(inTree, made.value.path, folder.tree, edits.value);
      if (!applied.ok) return await failed(applied.error);
      const arrived = await arrivedTree(inTree, base, folder.tree, edits.value);
      if (!arrived.ok) return await failed(arrived.error);
      const recorded = await record(inTree, sessionId, base, arrived.value);
      if (!recorded.ok) return await failed(recorded.error);
      refOwned = true;
      return ok({ placement: 'worktree', path: made.value.path, branch: made.value.branch, baseBranch: made.value.baseBranch, baseRevision: base, createdBySession: true, snapshot: recorded.value, edits: edits.value.length, notCopied: staying.value });
    } finally { inTree.dispose(); }
  } catch (cause) {
    return await failed(cause instanceof Error ? cause.message : String(cause));
  } finally { s.dispose(); }
}

export interface DiscardStartInput {
  readonly root: string;
  /** The session whose start snapshot goes; null where none was recorded. */
  readonly sessionId: string | null;
  /** The worktree this start made; `branch` null where the branch was there before. Null: the tree was not this start's. */
  readonly worktree: { readonly path: string; readonly branch: string | null; readonly baseRevision: string } | null;
}

/**
 * Clause 5: a start that came to nothing leaves nothing — the worktree, its branch and the snapshot it made are removed.
 * Forced, since what the tree holds is a copy and no agent worked in it; and bounded: only a tree inside `.rotaris/`, only
 * a branch that still stands at the commit it was made at and is checked out nowhere. What could not be removed is named.
 */
export function discardStart(input: DiscardStartInput, deps: StartDeps): Promise<{ readonly left: readonly string[] }> {
  return input.sessionId === null ? undoStart(input, deps) : inTurn(input.root, input.sessionId, () => undoStart(input, deps));
}
async function undoStart(input: DiscardStartInput, deps: StartDeps): Promise<{ readonly left: readonly string[] }> {
  const left: string[] = [];
  const s = new GitSession(input.root, input.sessionId ?? 'discard', deps);
  const tree = input.worktree;
  if (tree !== null) {
    const inside = relative(resolve(input.root, '.rotaris'), resolve(tree.path));
    if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) return { left: [`${tree.path} is not a session's worktree`] };
    // The folder first, with retries: a Git abandoned at its bound may still have a child writing into it.
    try { await rm(tree.path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (cause) { left.push(`${tree.path}: ${cause instanceof Error ? cause.message : String(cause)}`); }
    // Then the registration. Twice forced: a creation cut short leaves its registration locked. Git may have undone it itself.
    await s.text(['worktree', 'remove', '--force', '--force', tree.path], 'ref');
    if (tree.branch !== null) {
      const ref = `refs/heads/${tree.branch}`;
      const at = await s.text(['for-each-ref', '--format=%(objectname) %(worktreepath)', ref], 'ref');
      const here = at.ok ? at.text.trim() : '';
      if (!at.ok) left.push(`${tree.branch}: ${at.detail}`);
      else if (here === tree.baseRevision) {
        const gone = await s.text(['update-ref', '-d', ref, tree.baseRevision], 'ref');
        if (!gone.ok) left.push(`${tree.branch}: ${gone.detail}`);
      } else if (here !== '') left.push(`${tree.branch} has moved or is checked out`);
    }
  }
  if (input.sessionId !== null) {
    const commit = await startSnapshotOf(input.root, input.sessionId, deps);
    if (commit !== null) {
      const gone = await s.text(['update-ref', '-d', startSnapshotRef(input.sessionId), commit], 'ref');
      if (!gone.ok) left.push(`${startSnapshotRef(input.sessionId)}: ${gone.detail}`);
    }
  }
  return { left };
}
