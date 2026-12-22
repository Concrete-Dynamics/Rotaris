import { canonicalPath } from '@rotaris/platform';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { millis } from '@rotaris/kernel';
import { refusal, type CommandContext, type CommandHandlers } from './context.js';

/**
 * GIT AND WORKTREES — the repository a window is looking at, and the worktrees a session may be started in
 * (REQ-GIT-137/140/141, ADR-0040). Git itself runs in the workspace service; main addresses the service for
 * the window's own workspace and never shells out.
 */
export function gitCommands(
  ctx: Pick<CommandContext, 'log' | 'raiseNoticeKeyed' | 'runHost' | 'services'>,
): Pick<CommandHandlers, 'git.read' | 'worktree.create' | 'worktree.remove' | 'worktree.probePath'> {
  const { log, raiseNoticeKeyed, runHost, services } = ctx;
  return {
    'git.read': async (_req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: 'Open a workspace before reading its repository' };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: 'The workspace service is not running' };
      // REQ-GIT-102: 15 s per read is the bound; a refresh of a repository with many worktrees is many reads.
      const r = await svc.link.request({ kind: 'git.view', workspaceRoot: canonicalPath(w.workspace) }, millis(600_000));
      if (r.kind !== 'git.state') return refusal(r, 'The repository could not be read');
      const st = r.state;
      // PD-MONITOR-002, live-run finding a71-9: "git view: N reads in M ms (…)" is the workspace service's line, which
      // performed the reads; main relays the answer and does not write the same fact a second time.
      // REQ-GIT-104 / ADR-0038 c.1: a fixed identity, so refreshes replace rather than stack it; a non-repository raises nothing.
      if (!st.gitAvailable && raiseNoticeKeyed('git.missing', 'info', 'Working without Git', 'Git is not installed or not on PATH, so this workspace has no history and no worktrees. Everything else works, and Rotaris makes its changes in place instead of in a worktree of its own.')) log('notice: Working without Git');
      return { ok: true, value: st };
    },
    'worktree.create': async (req, { w }) => {
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: 'Open a workspace before creating a worktree' };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: 'The workspace service is not running' };
      // REQ-GIT-110/115: the user's own path, not collision-safe — a typed name is created exactly or refused with Git's wording.
      const r = await svc.link.request({ kind: 'worktree.create', workspaceRoot: canonicalPath(w.workspace), branch: req.branch, collisionSafe: false, target: { kind: 'path', path: req.path } }, millis(120_000));
      if (r.kind !== 'worktree.created') { log(`worktree create refused: ${r.kind === 'refused' ? r.headline : r.kind}`); return r.kind === 'refused' ? { ok: false, code: r.code, headline: r.headline, ...(r.detail === undefined ? {} : { detail: r.detail }) } : refusal(r, 'The worktree could not be created'); }
      log(`worktree created by the user: ${r.branch} at ${r.path}`);
      return { ok: true, value: { path: r.path, branch: r.branch } };
    },
    'worktree.remove': async (req, { w }) => {
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: 'Open a workspace before deleting a worktree' };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: 'The workspace service is not running' };
      // PD-SESSION-007 clause 1: no session has changes to review in a tree that is gone. Which ones it had is asked while it
      // stands: a path compares by what it resolves to. The deletion waits for no more than that answer and stands whatever comes of it.
      const missed = (what: string) => { log(`the sessions of the deleted worktree ${req.path} keep their count of changed files: ${what}`, 'warn'); };
      const holders = await runHost.request({ kind: 'session.treeHolders', workspaceId: w.workspaceId, path: req.path }, millis(5_000)).catch((cause: Error) => cause);
      const r = await svc.link.request({ kind: 'worktree.remove', workspaceRoot: canonicalPath(w.workspace), path: req.path, force: req.force }, millis(120_000));
      if (r.kind !== 'worktree.removed') {
        // REQ-GIT-117: the one refusal force would cure is named by its code; everything else is Git's wording.
        if (r.kind === 'refused') { log(`worktree remove refused${r.needsForce ? ' (needs force)' : ''}: ${r.headline}`); return { ok: false, code: r.needsForce ? 'worktree.needs-force' : r.code, headline: r.headline }; }
        return refusal(r, 'The worktree could not be deleted');
      }
      log(`worktree deleted by the user: ${r.path}${req.force ? ' (forced)' : ''}`);
      if (holders instanceof Error || holders.kind !== 'session.treeHolders') missed(holders instanceof Error ? holders.message : holders.kind === 'refused' ? holders.headline : holders.kind);
      else if (holders.sessionIds.length > 0) {
        const told = await runHost.request({ kind: 'session.treeRemoved', workspaceId: w.workspaceId, sessionIds: holders.sessionIds }, millis(5_000)).catch((cause: Error) => cause);
        if (told instanceof Error || told.kind !== 'ack') missed(told instanceof Error ? told.message : told.kind === 'refused' ? told.headline : told.kind);
      }
      return { ok: true, value: { path: r.path } };
    },
    'worktree.probePath': (req) => {
      try {
        if (!existsSync(req.path)) return { ok: true, value: { exists: false, nonEmpty: false } };
        const st = statSync(req.path);
        return { ok: true, value: { exists: true, nonEmpty: !st.isDirectory() || readdirSync(req.path).length > 0 } };
      } catch { return { ok: true, value: { exists: true, nonEmpty: true } }; }
    },
  };
}
