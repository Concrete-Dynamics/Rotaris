import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { WorktreeBinding } from '@rotaris/contracts';
import { err, millis, ok, type Clocks, type Result } from '@rotaris/kernel';
import { checkpointFailureText } from './checkpoints.js';
import { invokeGit } from './invoke.js';
import { excludedPath } from './paths.js';
import { parseNumstat } from './view.js';

export interface UnlandedDeps {
  readonly clocks: Clocks;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly executable?: string;
  /** Aborted as the process closes: the Git call under way is ended and no other is started. */
  readonly signal?: AbortSignal;
}

/** The whole count, every Git call of it together: below the 60 s main waits for the answer (`runHost.onAsk`). */
export const UNLANDED_COUNT_LIMIT = millis(45_000);

type Read = (args: readonly string[], refused?: number) => Promise<Result<string | null, string>>;

/** The commit the base branch stands at now; null where the branch is gone, or the binding names none (a detached folder). */
async function baseTip(binding: Pick<WorktreeBinding, 'base_branch'>, read: Read): Promise<Result<string | null, string>> {
  const r = await read(['rev-parse', '--verify', '--quiet', `refs/heads/${binding.base_branch}^{commit}`], 1);
  return r.ok ? ok(r.value?.trim() || null) : r;
}

/**
 * What the session's changes are measured FROM: where its tree and the base branch last met, so neither the base's own
 * later commits nor a merge of them into the tree count as the session's, and else the revision the binding records.
 * PD-GIT-007's start snapshot belongs in front of both, here and nowhere else: it also leaves out edits copied from the user.
 */
async function baselineOf(binding: Pick<WorktreeBinding, 'base_revision'>, tip: string | null, read: Read): Promise<Result<string, string>> {
  if (tip !== null) {
    const met = await read(['merge-base', 'HEAD', tip], 1);
    if (!met.ok) return met;
    const commit = met.value?.trim();
    if (commit) return ok(commit);
  }
  if (!/^[0-9a-f]{40,64}$/i.test(binding.base_revision)) return err(`the worktree's base revision is not recorded (${JSON.stringify(binding.base_revision)})`);
  return ok(binding.base_revision);
}

/**
 * PD-SESSION-007 clause 1: how many files the session's own tree holds changed and not landed. Changed is the working tree,
 * commits and uncommitted work alike, against `baselineOf`, with the untracked files Git does not ignore. Landed is a file
 * the base branch's tip holds as the tree does, whichever way it came there: a merge, a fast-forward or a squash.
 *
 * A read (REQ-GIT-004): `diff-index` and `ls-files` write no index, where the porcelain `diff` would (`view.ts`). A tree
 * that is gone holds nothing to review, which is a count of 0; a directory that is no longer a working tree would answer
 * for the repository around it, so it is refused.
 */
export async function countUnlandedFiles(binding: Pick<WorktreeBinding, 'worktree_path' | 'base_branch' | 'base_revision'>, deps: UnlandedDeps): Promise<Result<number, string>> {
  const treeRoot = binding.worktree_path;
  if (!existsSync(treeRoot)) return ok(0);
  if (!existsSync(join(treeRoot, '.git'))) return err(`${treeRoot} is not a Git working tree`);
  const end = Number(deps.clocks.monotonic.now()) + Number(UNLANDED_COUNT_LIMIT);
  // `refused`: the exit status that is an answer of "none" and no failure.
  const read: Read = async (args, refused) => {
    const left = Math.max(1, end - Number(deps.clocks.monotonic.now()));
    const r = await invokeGit({ args, workspaceRoot: treeRoot, timeoutMs: millis(left), timers: deps.clocks.timers, clock: deps.clocks.monotonic, signal: deps.signal, ...(deps.env ? { env: deps.env } : {}), ...(deps.executable ? { executable: deps.executable } : {}) });
    if (r.outcome === 'exited' && r.status === 0) return ok(r.stdout);
    if (r.outcome === 'exited' && r.status === refused) return ok(null);
    return err(checkpointFailureText(r, args, Number(UNLANDED_COUNT_LIMIT)));
  };
  const changedFrom = async (commit: string): Promise<Result<readonly string[], string>> => {
    const r = await read(['diff-index', '--numstat', '--no-renames', '-z', commit, '--']);
    return r.ok ? ok(parseNumstat(r.value ?? '').paths) : r;
  };
  const tip = await baseTip(binding, read);
  if (!tip.ok) return tip;
  const baseline = await baselineOf(binding, tip.value, read);
  if (!baseline.ok) return baseline;
  const changed = await changedFrom(baseline.value);
  if (!changed.ok) return changed;
  const files = new Set(changed.value);
  if (files.size > 0 && tip.value !== null && tip.value !== baseline.value) {
    const open = await changedFrom(tip.value);
    if (!open.ok) return open;
    const apart = new Set(open.value);
    for (const file of files) if (!apart.has(file)) files.delete(file);
  }
  const untracked = await read(['ls-files', '-z', '--others', '--exclude-standard']);
  if (!untracked.ok) return untracked;
  for (const file of (untracked.value ?? '').split('\0')) if (file !== '' && !excludedPath(file)) files.add(file);
  return ok(files.size);
}
