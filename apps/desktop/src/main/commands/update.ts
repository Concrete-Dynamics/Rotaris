import type { CommandContext, CommandHandlers } from './context.js';

/**
 * THE UPDATER's commands (first-release-plan.md §4.6; REQ-STARTUP-116, REQ-STARTUP-120, REQ-STARTUP-121, PD-SHELL-018,
 * PD-SHELL-020) — the targets of the notice actions, the title-bar indicator and Settings › About's Updates region.
 *
 * Each is a plain relay: the updater holds the offer, decides whether an operation is already in flight
 * (REQ-STARTUP-114) and answers with a `CommandOutcome`; the renderer sends no version, no asset name and no URL, so
 * a window cannot install anything main did not itself offer (REQ-STARTUP-108, REQ-STARTUP-111).
 */
export function updateCommands(ctx: Pick<CommandContext, 'updater'>): Pick<CommandHandlers, 'update.install' | 'update.restart' | 'update.cancel' | 'update.state' | 'update.about' | 'update.openReleasePage'> {
  return {
    'update.install': () => ctx.updater.install(),
    'update.restart': () => ctx.updater.restart(),
    /*
     * REQ-STARTUP-170 (PD-STARTUP-008 item 1, UD-2; R-117): the `cancel-update` action, from the download notice, the
     * title-bar indicator or About's Updates region. Not an operation of REQ-STARTUP-114: the updater ends the one
     * download it holds, and answers once the transfer has ended or its 2 s bound has passed.
     */
    'update.cancel': () => ctx.updater.cancel(),
    // PD-SHELL-018 (R-117): channel 17's payload as it stands, for a window that mounts after a download started.
    'update.state': async () => ({ ok: true, value: ctx.updater.updateState() }),
    // PD-SHELL-020 (R-147): the updater's already-held local state for Settings › About's Updates region (zero network work).
    'update.about': async () => ({ ok: true, value: ctx.updater.about() }),
    /*
     * PD-STARTUP-014, PD-SHELL-018 revision 2 (OQ-556; R-117): the link-only offer's `open-release-page`. The updater holds the
     * page with the offer and checks it again here; the window names nothing. A failed opening raises REQ-SHELL-040's
     * transient error from main, so the renderer shows nothing of its own.
     */
    'update.openReleasePage': () => ctx.updater.openReleasePage(),
  };
}
