import type { CommandContext, CommandHandlers } from './context.js';
import { t } from '@rotaris/i18n';

/**
 * REQ-NOTIFY-072..077, REQ-NOTIFY-080 (the 401 note's parts C and D) — the authentication recovery dialog's payload and its
 * answers. A payload is keyed by the SENDER, as a pause or provider window's is: the dialog asking is not a main window, and
 * what it acts on is the session it was opened for, never one it names. Main holds the dialog (`auth-recovery.ts`).
 */
export function authRecoveryCommands(ctx: Pick<CommandContext, 'authRecovery' | 'authRecoveryPayloads'>): Pick<CommandHandlers, 'authRecovery.payload' | 'authRecovery.retry' | 'authRecovery.reauthenticate' | 'authRecovery.confirm' | 'authRecovery.cancel'> {
  const { authRecovery, authRecoveryPayloads } = ctx;
  const none = { ok: false as const, code: 'authRecovery.none', headline: t('main.commands.authRecovery.thisWindowWasNotOpenedForAn') };
  return {
    'authRecovery.payload': (_req, { senderId }) => {
      const p = authRecoveryPayloads.get(senderId);
      return p ? { ok: true, value: p } : none;
    },
    'authRecovery.retry': async (req, { senderId }) => {
      const p = authRecoveryPayloads.get(senderId);
      if (!p) return none;
      // REQ-NOTIFY-074/068: only a model the dialog listed, and no pair that failed authentication with the same
      // credentials, is pinned (`AuthRecovery.retry` refuses anything else as the dialog's sentence).
      return { ok: true, value: await authRecovery.retry(p, req.modelKey) };
    },
    'authRecovery.reauthenticate': async (req, { senderId }) => {
      const p = authRecoveryPayloads.get(senderId);
      if (!p) return none;
      // REQ-NOTIFY-076: the key goes to the provider key store or nowhere; it is never logged (REQ-PROVIDER-131).
      return { ok: true, value: await authRecovery.reauthenticate(p, req.apiKey) };
    },
    'authRecovery.confirm': async (_req, { senderId }) => {
      const p = authRecoveryPayloads.get(senderId);
      if (!p) return none;
      // REQ-NOTIFY-076: the confirming control of a provider signed in to by its own flow; main checks the provider, not the claim.
      return { ok: true, value: await authRecovery.confirm(p) };
    },
    'authRecovery.cancel': (_req, { senderId }) => {
      const p = authRecoveryPayloads.get(senderId);
      if (!p) return none;
      authRecovery.cancel(p);
      return { ok: true };
    },
  };
}
