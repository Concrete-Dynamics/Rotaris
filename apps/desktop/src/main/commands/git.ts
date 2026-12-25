import { t } from '@rotaris/i18n';
import { canonicalPath } from '@rotaris/platform';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { millis } from '@rotaris/kernel';
import { refusal, type CommandContext, type CommandHandlers } from './context.js';

/** REQ-GIT-104's notice, by which its end is found again. */
const WITHOUT_GIT = () => t('main.commands.git.workingWithoutGit');

/**
 * GIT AND WORKTREES — the repository a window is looking at, and the worktrees a session may be started in
 * (REQ-GIT-137/140/141, ADR-0040). Git itself runs in the workspace service; main addresses the service for
 * the window's own workspace and never shells out.
 */
export function gitCommands(
  ctx: Pick<CommandContext, 'log' | 'notices' | 'services'>,
): Pick<CommandHandlers, 'git.read' | 'worktree.create' | 'worktree.remove' | 'worktree.probePath'> {
  const { log, notices, services } = ctx;
  return {
    'git.read': async (_req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.git.openAWorkspaceBeforeReadingIts') };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      // REQ-GIT-102: 15 s per read is the bound; a refresh of a repository with many worktrees is many reads.
      const r = await svc.link.request({ kind: 'git.view', workspaceRoot: canonicalPath(w.workspace) }, millis(600_000));
      if (r.kind !== 'git.state') return refusal(r, t('main.commands.git.theRepositoryCouldNotBeRead'));
      const st = r.state;
      // PD-MONITOR-002, live-run finding a71-9: "git view: N reads in M ms (…)" is the workspace service's line, which
      // performed the reads; main relays the answer and does not write the same fact a second time.
      // REQ-GIT-104 / ADR-0038 c.1: a fixed identity, so refreshes replace rather than stack it; a non-repository raises nothing.
      // A lasting condition of the machine, not of one project (PD-NOTIFY-002 clause 7): the first read that finds Git ends it.
      if (st.gitAvailable) void notices.resolve((e) => e.title === WITHOUT_GIT());
      else {
        void notices.report({
          severity: 'info', title: WITHOUT_GIT(), key: 'git.missing', project: null, condition: true,
          detail: t('main.commands.git.gitIsNotInstalledOrNot'),
        }).then((r) => { if (r.shown) log(`notice: ${WITHOUT_GIT()}`); });
      }
      return { ok: true, value: st };
    },
    'worktree.create': async (req, { w }) => {
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.git.openAWorkspaceBeforeCreatingA') };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      // REQ-GIT-110/115: the user's own path, not collision-safe — a typed name is created exactly or refused with Git's wording.
      const r = await svc.link.request({ kind: 'worktree.create', workspaceRoot: canonicalPath(w.workspace), branch: req.branch, collisionSafe: false, target: { kind: 'path', path: req.path } }, millis(120_000));
      if (r.kind !== 'worktree.created') { log(`worktree create refused: ${r.kind === 'refused' ? r.headline : r.kind}`); return r.kind === 'refused' ? { ok: false, code: r.code, headline: r.headline, ...(r.detail === undefined ? {} : { detail: r.detail }) } : refusal(r, t('main.commands.git.theWorktreeCouldNotBeCreated')); }
      log(`worktree created by the user: ${r.branch} at ${r.path}`);
      return { ok: true, value: { path: r.path, branch: r.branch } };
    },
    'worktree.remove': async (req, { w }) => {
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.git.openAWorkspaceBeforeDeletingA') };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      const r = await svc.link.request({ kind: 'worktree.remove', workspaceRoot: canonicalPath(w.workspace), path: req.path, force: req.force }, millis(120_000));
      if (r.kind !== 'worktree.removed') {
        // REQ-GIT-117: the one refusal force would cure is named by its code; everything else is Git's wording.
        if (r.kind === 'refused') { log(`worktree remove refused${r.needsForce ? ' (needs force)' : ''}: ${r.headline}`); return { ok: false, code: r.needsForce ? 'worktree.needs-force' : r.code, headline: r.headline }; }
        return refusal(r, t('main.commands.git.theWorktreeCouldNotBeDeleted'));
      }
      log(`worktree deleted by the user: ${r.path}${req.force ? ' (forced)' : ''}`);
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
