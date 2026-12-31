import { t } from '@rotaris/i18n';
import { millis } from '@rotaris/kernel';
import { resolveHooksReview } from '../hooks-review-notice.js';
import { refusal, type CommandContext, type CommandHandlers } from './context.js';

/**
 * HOOKS — the summary a workspace's hooks present, the trust review main opens for them, and the toggles
 * (REQ-HOOKS-*, ADR-0025). The decision is the user's and is stored by the run host; this file opens the
 * review, relays the answer, and closes the window once the run host has acknowledged it.
 */
export function hooksCommands(
  ctx: Pick<CommandContext, 'clocks' | 'log' | 'notices' | 'openHookReview' | 'reviewPayloads' | 'runHost'>,
): Pick<CommandHandlers, 'hooks.summary' | 'hooks.review' | 'playbooks.catalogue' | 'hooks.reviewPayload' | 'hooks.reviewDecide' | 'hooks.clearDecision' | 'hooks.setToggle'> {
  const { clocks, log, notices, openHookReview, reviewPayloads, runHost } = ctx;
  return {
    'hooks.summary': async (req, { w }) => {
      if (!w.workspaceId) return { ok: false, code: 'workspace.none', headline: t('main.commands.hooks.openAWorkspaceToSeeIts') };
      const r = await runHost.request({ kind: 'hooks.summary', workspaceId: w.workspaceId, ...(req.sessionId === undefined ? {} : { sessionId: req.sessionId }) }, millis(10_000));
      return r.kind === 'hooks.summary' ? { ok: true, value: r.summary } : refusal(r, t('main.commands.hooks.theHooksCouldNotBeRead'));
    },
    /**
     * REQ-HOOKS-106: the review for the asking window's workspace (the Hooks tab's control), or — ESC-34, REQ-NOTIFY-044 —
     * for the workspace a notice action names, whichever window it was activated in (`openHookReview` reaches it first).
     */
    'hooks.review': (req, { w }) => {
      return openHookReview(w, req.workspace);
    },
    'playbooks.catalogue': async () => {
      const r = await runHost.request({ kind: 'playbooks.catalogue' }, millis(10_000));
      return r.kind === 'playbooks.catalogue' ? { ok: true, value: r.catalogue } : refusal(r, t('main.commands.hooks.thePlaybookCatalogueCouldNotBe'));
    },
    'hooks.reviewPayload': (_req, { senderId }) => {
      const p = reviewPayloads.get(senderId);
      return p ? { ok: true, value: { workspace: p.workspace, entries: p.entries } } : { ok: false, code: 'hooks.review.none', headline: t('main.commands.hooks.thisWindowWasNotOpenedForA') };
    },
    'hooks.reviewDecide': async (req, { senderId }) => {
      const p = reviewPayloads.get(senderId);
      if (!p || p.decided) return { ok: false, code: 'hooks.review.none', headline: t('main.commands.hooks.noReviewIsOpenForThis') };
      // The decision belongs to the workspace the dialog was opened for, not to whichever main window is active when it is
      // taken (a dialog's command resolves to the active window), which ESC-34's cross-workspace review makes differ.
      const r = await runHost.request({ kind: 'hooks.decide', workspaceId: p.workspaceId, trusted: req.trusted }, millis(10_000));
      if (r.kind !== 'ack') return refusal(r, t('main.commands.hooks.theDecisionCouldNotBeSaved'));
      p.decided = true;
      await resolveHooksReview(notices, p.workspace);
      log(`hook review → ${req.trusted ? 'allowed' : 'refused'} for ${p.workspace}`);
      clocks.timers.after(millis(50), () => { if (!p.win.isDestroyed()) p.win.close(); });
      return { ok: true };
    },
    'hooks.clearDecision': async (_req, { w }) => {
      if (!w.workspaceId) return { ok: false, code: 'workspace.none', headline: t('main.commands.hooks.openAWorkspaceFirst') };
      const r = await runHost.request({ kind: 'hooks.clearDecision', workspaceId: w.workspaceId }, millis(10_000));
      return r.kind === 'ack' ? { ok: true } : refusal(r, t('main.commands.hooks.theStoredDecisionCouldNotBe'));
    },
    'hooks.setToggle': async (req) => {
      const r = await runHost.request({ kind: 'hooks.setToggle', agent: req.agent, hookId: req.hookId, on: req.on }, millis(10_000));
      return r.kind === 'ack' ? { ok: true } : refusal(r, t('main.commands.hooks.theHookPolicyCouldNotBe'));
    },
  };
}
