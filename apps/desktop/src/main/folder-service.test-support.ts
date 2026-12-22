import type { WorkspaceServiceRequest } from '@rotaris/contracts';
import { canonicalPath } from '@rotaris/platform';

/**
 * The workspace services of a main process whose one project is `root`, a folder that is no Git repository: every new
 * session works in the project folder (PD-GIT-007 clause 2), so a test about a start's admission meets no worktree.
 */
export function folderServices(root: string): ReadonlyMap<string, unknown> {
  const request = async (req: WorkspaceServiceRequest) => {
    if (req.kind === 'config.read') return { kind: 'config.snapshot', snapshot: { loadOk: true, fatal: null, worktreeStorageSubpath: 'worktrees' } };
    if (req.kind === 'worktree.prepareStart') return { kind: 'worktree.startPrepared', tree: { placement: 'folder', why: 'no Git repository', snapshot: null } };
    return { kind: 'ack' };
  };
  return new Map([[canonicalPath(root), { link: { request } }]]);
}
