import { t } from '@rotaris/i18n';
import type { CommandRequest, ConfigSnapshot, RunOverrides, SessionRecord } from '@rotaris/contracts';
import { entryRole, type EntryRole, type PendingOverrides } from '@rotaris/ui';

/**
 * PD-CONFIG-021 clause 2: what the next run starts with, as the composer names it. On Standard that is the workspace's snapshot.
 * Under a profile it is the run host's own reading of the profile and the choices over it, because the snapshot knows neither.
 */
export type PreviewRequest = Extract<CommandRequest, { kind: 'config.preview' }>;

/** What a `session.start` states of the run profile: the name the composer shows, and the choices made over that one. */
export type NextStart = Pick<Extract<CommandRequest, { kind: 'session.start' }>, 'profileName' | 'runOverrides'>;

/**
 * The one resolution of a new session's run profile. The chips are drawn from it and the prompt is sent with it, so the run host
 * is never left to resolve a default of its own that the person did not see. A choice counts under the profile it was made for
 * alone. Empty where no default can be read: the run host then answers with the reason.
 */
export function nextStart(profiles: Pick<NonNullable<ConfigSnapshot['runProfiles']>, 'activeDefault'> | undefined, chosen: string | null | undefined, pending: PendingOverrides | null): NextStart {
  const profileName = chosen === undefined ? profiles?.activeDefault : chosen;
  if (profileName === undefined) return {};
  return { profileName, ...(pending === null || pending.profile !== profileName || Object.keys(pending.choices).length === 0 ? {} : { runOverrides: pending.choices }) };
}

/** Why the choices held no longer count, for the person who made them; null while they do, or while no profile is known. */
export function expiredChoices(pending: PendingOverrides | null, start: NextStart): string | null {
  if (pending === null || start.profileName === undefined || pending.profile === start.profileName) return null;
  return t('renderer.nextRun.theyWereMadeForTheRun', { profile: pending.profile, profileName: String(start.profileName === null), profileName2: start.profileName });
}

/** The preview to ask for, or null where the next run is on Standard and the snapshot already says it. */
export function previewRequest(session: Pick<SessionRecord, 'id' | 'profileName'> | null, start: NextStart): PreviewRequest | null {
  if (session) return session.profileName === undefined ? null : { kind: 'config.preview', sessionId: session.id };
  return start.profileName == null ? null : { kind: 'config.preview', ...start, profileName: start.profileName };
}

type Outcome = { ok: true } | { ok: false; reason: string };

/** A chip's choice, or `/model`'s: that run's alone where the next run is under a profile, else the configuration's (REQ-CHAT-006). */
export async function chooseForNextRun(
  next: { readonly underProfile: boolean; readonly start: NextStart; readonly refresh: () => void; readonly snapshot?: Pick<ConfigSnapshot, 'defaultPersona'> | null }, choice: RunOverrides,
  to: { readonly override: (choice: RunOverrides, profileName: string | null | undefined) => Promise<Outcome>; readonly write: () => Promise<Outcome> },
): Promise<Outcome> {
  if (!next.underProfile) return to.write();
  // The persona a new session is shown to start as, chosen again: held, it would take the model chosen for it away unsaid.
  if (choice.persona !== undefined && next.start.profileName != null && choice.persona === next.snapshot?.defaultPersona) return { ok: true };
  const r = await to.override(choice, next.start.profileName);
  next.refresh();
  return r;
}

/** One answered preview: `scope` is the session or profile it is of, `key` the exact request. */
export interface PreviewAnswer { readonly scope: string | null; readonly key: string; readonly snapshot: ConfigSnapshot | null; readonly reason: string | null }

export const READING_PROFILE = () => t('renderer.nextRun.readingTheRunProfile');
export const scopeOf = (request: PreviewRequest | null): string | null => request?.sessionId ?? request?.profileName ?? null;

/**
 * What the chips show. While one more choice is read they keep the last values of the same session or profile, disabled; they
 * never show Standard's in a profile's place. `refusal` is the reason once it is an answer: the start would be refused with it.
 */
export function shownNextRun(snapshot: ConfigSnapshot | null, request: PreviewRequest | null, answer: PreviewAnswer | null, unresolved: boolean): { readonly snapshot: ConfigSnapshot | null; readonly underProfile: boolean; readonly reason: string | null; readonly refusal: string | null } {
  if (request === null) {
    const refusal = unresolved ? snapshot?.profileError ?? null : null;
    return { snapshot: refusal === null ? snapshot : null, underProfile: false, reason: refusal, refusal };
  }
  if (answer?.key !== JSON.stringify(request)) return { snapshot: answer?.scope === scopeOf(request) ? answer.snapshot : null, underProfile: true, reason: READING_PROFILE(), refusal: null };
  return { snapshot: answer.snapshot, underProfile: true, reason: answer.reason, refusal: answer.snapshot === null ? answer.reason : null };
}

/** The entry role a snapshot starts the next run as; the transcript's earlier roots are another run's. */
export function nextEntryOf(snapshot: ConfigSnapshot, session: Pick<SessionRecord, 'modelOverrides'> | null): EntryRole {
  return entryRole(snapshot.roles, [], [], [], null, session?.modelOverrides ?? [], snapshot.defaultPersona);
}

/** A window's focus target as the status strip's refresh needs it, so the wiring is testable without a DOM. */
export interface FocusTarget { addEventListener(type: 'focus', listener: () => void): void; removeEventListener(type: 'focus', listener: () => void): void }

/**
 * REQ-CONFIG-014 / REQ-CONFIG-420: configuration is a file outside the application. When the window regains focus, the
 * saved configuration is read again, so a mode or slot edited outside Rotaris reaches the status strip and composer.
 */
export function watchConfigOnFocus(target: FocusTarget, read: () => Promise<ConfigSnapshot | null>, apply: (snapshot: ConfigSnapshot) => void): () => void {
  const onFocus = (): void => { void read().then((snapshot) => { if (snapshot !== null) apply(snapshot); }, () => undefined); };
  target.addEventListener('focus', onFocus);
  return () => target.removeEventListener('focus', onFocus);
}
