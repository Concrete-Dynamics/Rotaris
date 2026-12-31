import { t } from '@rotaris/i18n';
import type { AcknowledgementKind, AuthRecoveryMethod, AuthRecoveryModel, AuthRecoveryPayload, AuthRecoveryResult, ProcessReply } from '@rotaris/contracts';

/**
 * REQ-NOTIFY-069/072..077, REQ-NOTIFY-079/080, REQ-MONITOR-147 (the 401 note's parts C and D) — main's half of the
 * authentication recovery. Main classifies a failed run (`failure-class.ts`, REQ-NOTIFY-060/067); for an authentication failure it asks the
 * run host for the facts (`session.authRecovery`) and opens the 560 px modal recovery dialog over them, or answers that it
 * cannot, so the caller takes the generic failure path (REQ-NOTIFY-069: a run channel, a configuration service and a
 * recorded last prompt must all exist).
 *
 * Pure of Electron: the window is `present`/`close`, the run host is `request`, so a test drives it with plain objects.
 *
 * The automatic first-failure fallback restart (REQ-NOTIFY-070/071, the note's parts A and B, `auth-fallback.ts`) goes ahead
 * of this in `onAuthenticationFailure`'s caller (`RunFailurePublisher`), so this dialog keeps REQ-NOTIFY-072's two cases: a
 * second authentication failure of the session, or a first one with no usable fallback. ~~Every authentication failure the
 * preconditions admit opens this dialog, a first one with a usable fallback included~~ — the reading this build proceeded
 * under from parts C and D (2026-10-02) until parts A and B were merged beside them the same day.
 */
export interface AuthRecoveryDeps {
  /** The run host's request path (`session.authRecovery`, `session.authRestart`). */
  readonly request: (req: { kind: 'session.authRecovery'; sessionId: string } | { kind: 'session.authRestart'; sessionId: string; modelKey: string | null }) => Promise<ProcessReply>;
  /** The provider's display name, where the provider store knows one; else the id itself. */
  readonly providerName: (id: string) => string;
  /** Opens the dialog over the window following the session, closing any recovery dialog already open (REQ-NOTIFY-079). */
  readonly present: (payload: AuthRecoveryPayload) => void;
  /** Closes the session's recovery dialog, if one is open. */
  readonly close: (sessionId: string) => void;
  readonly log: (message: string) => void;
  /** REQ-NOTIFY-076: how the provider can be re-authenticated here (`ProviderService.reauthentication`). */
  readonly reauthentication: (providerId: string) => { readonly method: AuthRecoveryMethod; readonly message: string };
  /**
   * REQ-NOTIFY-076/077 / REQ-NOTIFY-202: the provider key store's path — the key validated, then stored, the stage that refused
   * named (`ProviderService.reauthenticateWithKey`); on success the caller has also refreshed what depends on the provider.
   */
  readonly reauthenticate: (providerId: string, apiKey: string) => Promise<{ readonly ok: true; readonly message: string } | { readonly ok: false; readonly stage: 'method' | 'key' | 'validation' | 'storage' | 'catalog'; readonly message: string }>;
  /** REQ-NOTIFY-076: whether the provider holds a usable authentication now — what the confirming control is checked against. */
  readonly authenticated: (providerId: string) => Promise<boolean>;
  /** REQ-NOTIFY-077's two error acknowledgements, on the transient stack (REQ-NOTIFY-003). */
  readonly acknowledge: (kind: AcknowledgementKind, title: string, body?: string) => void;
  /**
   * REQ-NOTIFY-058/029: a restart is a run of the session starting, so the session's standing notice is cleared where it is
   * unscoped or scoped to that session (`NoticeStore.clearForRunStart`), as the fallback restart's is.
   */
  readonly clearForRunStart: (sessionId: string) => void;
}

/** REQ-NOTIFY-077's two titles. */
export const KEY_NOT_STORED = () => t('main.authRecovery.theKeyCouldNotBeStored');
export const RESTART_AFTER_REAUTH_FAILED = () => t('main.authRecovery.theRunCouldNotBeRestarted3');

/**
 * Why the dialog was not opened, for the caller's log line; the caller then raises the generic notice — unless `stale`: a
 * run of the session is active again, so the failure the dialog was for has been superseded and nothing is raised.
 */
export type AuthRecoveryOpened = { readonly opened: true } | { readonly opened: false; readonly reason: string; readonly stale?: boolean };

const pairOf = (m: { readonly provider: string; readonly model: string }): string => `${m.provider}|${m.model}`;

export class AuthRecovery {
  /**
   * REQ-NOTIFY-068 — by session, every provider/model pair that has failed authentication since its provider's credentials
   * last changed in this process. Such a pair is never offered by the dialog nor accepted by a retry: calling it again would
   * be the same provider with the same credentials. A pair leaves the set when its provider's credentials change
   * (`credentialsChanged`: a re-authentication in the dialog, or under Settings a sign-in that signed in, a key that was
   * stored, a sign-out that removed the stored key or a removal that succeeded — `commands/providers.ts`). The credential
   * store is main's, so main is where "the same credentials" is known. Held in memory: an application restart forgets it,
   * and the next failure's dialog leaves out only the pair that failed then.
   */
  private readonly refused = new Map<string, Set<string>>();

  constructor(private readonly deps: AuthRecoveryDeps) {}

  /** REQ-NOTIFY-068: `providerId`'s credentials changed, so its pairs may be offered and retried again in every session. */
  credentialsChanged(providerId: string): void {
    for (const [sessionId, pairs] of this.refused) {
      for (const pair of [...pairs]) if (pair.startsWith(`${providerId}|`)) pairs.delete(pair);
      if (pairs.size === 0) this.refused.delete(sessionId);
    }
  }

  /** REQ-NOTIFY-068: whether the pair failed authentication in the session with the credentials its provider still has. */
  refusedPair(sessionId: string, model: { readonly provider: string; readonly model: string }): boolean {
    return this.refused.get(sessionId)?.has(pairOf(model)) ?? false;
  }

  /**
   * REQ-NOTIFY-068: the pair failed authentication in the session with the credentials its provider holds — the model this
   * dialog opens for, and the primary the automatic fallback restarted away from (`auth-fallback.ts`), so a dialog opened
   * after the fallback failed too offers neither.
   */
  refuse(sessionId: string, model: { readonly provider: string; readonly model: string }): void {
    const pairs = this.refused.get(sessionId) ?? new Set<string>();
    pairs.add(pairOf(model));
    this.refused.set(sessionId, pairs);
  }

  /**
   * REQ-NOTIFY-072: an authentication failure of `sessionId`'s run, its failure text `error`. Opens the recovery dialog, or
   * answers why it did not (REQ-NOTIFY-069's preconditions, or a run host that could not answer).
   */
  async onAuthenticationFailure(sessionId: string, error: string): Promise<AuthRecoveryOpened> {
    let reply: ProcessReply;
    try {
      reply = await this.deps.request({ kind: 'session.authRecovery', sessionId });
    } catch (cause) {
      return { opened: false, reason: `the run host did not answer: ${cause instanceof Error ? cause.message : String(cause)}` };
    }
    if (reply.kind === 'refused') return { opened: false, reason: [reply.headline, reply.detail].filter(Boolean).join(': '), ...(reply.code === 'session.run-active' ? { stale: true } : {}) };
    if (reply.kind !== 'session.authRecovery') return { opened: false, reason: `the run host answered ${reply.kind}` };
    if (!reply.lastPrompt) return { opened: false, reason: 'no prompt is recorded for the session (REQ-NOTIFY-069)' };
    const named = <T extends { readonly key: string | null; readonly provider: string; readonly model: string }>(m: T): T & AuthRecoveryModel => ({ ...m, providerName: this.deps.providerName(m.provider) });
    const subject = reply.failed ?? reply.active;
    // REQ-NOTIFY-068: the pair that failed joins the session's refused pairs — the run host takes an unrecorded failed model
    // to be the active one, as the dialog's title does (REQ-NOTIFY-072).
    if (subject !== null) this.refuse(sessionId, subject);
    const provider = subject?.provider ?? '';
    const how = provider === '' ? { method: 'configuration' as const, message: t('main.authRecovery.theProviderThatFailedIsNot') } : this.deps.reauthentication(provider);
    const payload: AuthRecoveryPayload = {
      sessionId,
      failed: reply.failed === null ? null : named(reply.failed),
      active: reply.active === null ? null : named(reply.active),
      // REQ-NOTIFY-074 with REQ-NOTIFY-068: every configured model but the pairs that failed authentication with the
      // credentials their providers still hold — the one that failed now, and any that failed earlier in the session.
      models: reply.models.filter((m) => !this.refusedPair(sessionId, m)).map(named),
      error,
      reauth: { provider, providerName: provider === '' ? 'the provider' : this.deps.providerName(provider), method: how.method, message: how.message },
    };
    this.deps.present(payload);
    this.deps.log(`authentication recovery: the dialog is open for session ${sessionId} (${payload.failed === null ? 'the failed model unknown' : `${payload.failed.provider}/${payload.failed.model} failed`}; ${payload.models.length} model(s) configured)`);
    return { opened: true };
  }

  /**
   * REQ-NOTIFY-074: the model chosen in the dialog is pinned and the run restarts. On success the dialog closes; a refusal is
   * answered as the sentence the dialog shows, and the dialog stays.
   */
  async retry(payload: AuthRecoveryPayload, modelKey: string): Promise<AuthRecoveryResult> {
    // REQ-NOTIFY-074: only a model the dialog listed is pinned; REQ-NOTIFY-068: never a pair that failed authentication with
    // the credentials its provider still has (the list leaves those out; this holds where a payload is older than a failure).
    const chosen = payload.models.find((m) => m.key === modelKey);
    if (chosen === undefined) return { ok: false, message: t('main.authRecovery.isNotAmongTheModelsThis', { modelKey }) };
    if (this.refusedPair(payload.sessionId, chosen)) return { ok: false, message: t('main.authRecovery.alreadyFailedAuthenticationWithTheCredential', { modelKey, providerName: chosen.providerName }) };
    let reply: ProcessReply;
    try {
      reply = await this.deps.request({ kind: 'session.authRestart', sessionId: payload.sessionId, modelKey });
    } catch (cause) {
      return { ok: false, message: t('main.authRecovery.theRunCouldNotBeRestarted', { value: cause instanceof Error ? cause.message : String(cause) }) };
    }
    if (reply.kind === 'refused') return { ok: false, message: [reply.headline, reply.detail].filter(Boolean).join(': ') };
    if (reply.kind !== 'session.authRestarted') return { ok: false, message: t('main.authRecovery.theRunCouldNotBeRestartedThe', { kind: reply.kind }) };
    this.deps.clearForRunStart(payload.sessionId);
    this.deps.close(payload.sessionId);
    this.deps.log(`authentication recovery: session ${payload.sessionId} restarted on ${reply.pinned === null ? 'the same model' : `${reply.pinned.to.key} (${reply.pinned.to.provider}/${reply.pinned.to.model})`}`);
    return { ok: true };
  }

  /**
   * REQ-NOTIFY-076/077: the dialog's second path for a key-based provider — the key stored through the provider key store,
   * then the run restarted with the same prompt on the same model (`session.authRestart` with no key). A key that cannot be
   * stored, and a run that cannot be restarted after the key was stored, each raise their own error acknowledgement; every
   * refusal is also the sentence the dialog shows, and the dialog stays. The key is never logged.
   */
  async reauthenticate(payload: AuthRecoveryPayload, apiKey: string): Promise<AuthRecoveryResult> {
    const { provider, providerName, method, message } = payload.reauth;
    if (method !== 'api-key') return { ok: false, message };
    if (apiKey.trim() === '') return { ok: false, message: t('main.authRecovery.enterTheNewAPIKeyFor', { providerName }) };
    const stored = await this.deps.reauthenticate(provider, apiKey);
    // `catalog`: the key IS stored and only the discovered models could not be recorded — the credentials changed, so the
    // run restarts with them as on success; the shortfall is logged, and is not REQ-NOTIFY-077's "could not be stored".
    if (!stored.ok && stored.stage === 'catalog') this.deps.log(`authentication recovery: ${stored.message}`);
    else if (!stored.ok) {
      if (stored.stage !== 'storage') return { ok: false, message: stored.message };
      this.deps.acknowledge('fail', KEY_NOT_STORED(), `${providerName}: ${stored.message}`);
      this.deps.log(`authentication recovery: the key for ${provider} could not be stored (${stored.message})`);
      return { ok: false, message: `${KEY_NOT_STORED()}: ${stored.message}` };
    }
    if (stored.ok) this.deps.log(`authentication recovery: ${provider} re-authenticated (${stored.message})`);
    return this.restartAfterReauthentication(payload, 'its key is saved');
  }

  /**
   * REQ-NOTIFY-076: the control confirming that a provider signed in to by its own flow has been re-authenticated — in
   * the dialog, where the flow was started in place, or anywhere else. Nothing is taken on the user's word: the provider
   * must hold a usable authentication now, and then the run restarts with the same prompt on the same model.
   */
  async confirm(payload: AuthRecoveryPayload): Promise<AuthRecoveryResult> {
    const { provider, providerName, method, message } = payload.reauth;
    if (method !== 'interactive') return { ok: false, message };
    if (!(await this.deps.authenticated(provider).catch(() => false))) return { ok: false, message: t('main.authRecovery.isNotSignedInYetStart', { providerName }) };
    this.deps.log(`authentication recovery: ${provider} confirmed re-authenticated by its own sign-in`);
    return this.restartAfterReauthentication(payload, 'it is signed in');
  }

  /** The shared end of both re-authentication paths: the provider's refused pairs released, the run restarted on the same model. */
  private async restartAfterReauthentication(payload: AuthRecoveryPayload, kept: string): Promise<AuthRecoveryResult> {
    const { provider, providerName } = payload.reauth;
    // REQ-NOTIFY-068: the credentials changed, so the provider's pairs are no longer refused.
    this.credentialsChanged(provider);
    let reply: ProcessReply;
    try {
      reply = await this.deps.request({ kind: 'session.authRestart', sessionId: payload.sessionId, modelKey: null });
    } catch (cause) {
      reply = { kind: 'refused', code: 'session.unanswered', headline: t('main.authRecovery.theRunHostDidNotAnswer'), detail: cause instanceof Error ? cause.message : String(cause) };
    }
    if (reply.kind !== 'session.authRestarted') {
      const why = reply.kind === 'refused' ? [reply.headline, reply.detail].filter(Boolean).join(': ') : `the run host answered ${reply.kind}`;
      this.deps.acknowledge('fail', RESTART_AFTER_REAUTH_FAILED(), t('main.authRecovery.wasReAuthenticatedAnd', { providerName, kept, why }));
      return { ok: false, message: t('main.authRecovery.wasReAuthenticatedButTheRun', { providerName, why }) };
    }
    this.deps.clearForRunStart(payload.sessionId);
    this.deps.close(payload.sessionId);
    this.deps.log(`authentication recovery: session ${payload.sessionId} restarted after re-authenticating ${provider}`);
    return { ok: true };
  }

  /** REQ-NOTIFY-080: Cancel closes the dialog and does nothing else; the run stays failed and its notice stays on screen. */
  cancel(payload: AuthRecoveryPayload): void {
    this.deps.close(payload.sessionId);
    this.deps.log(`authentication recovery: the dialog for session ${payload.sessionId} was cancelled`);
  }
}
