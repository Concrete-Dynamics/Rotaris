import type { CommandRequest, ConfigSnapshot, RunOverrides, SessionRecord } from '@rotaris/contracts';
import { entryRole, type EntryRole } from '@rotaris/ui';

/**
 * PD-CONFIG-020 clause 2: what the next run starts with, as the composer names it. On Standard that is the workspace's snapshot.
 * Under a profile it is the run host's own reading of the profile and the choices over it, because the snapshot knows neither.
 */
export type PreviewRequest = Extract<CommandRequest, { kind: 'config.preview' }>;

/** The preview to ask for, or null where the next run is on Standard and the snapshot already says it. */
export function previewRequest(
  profiles: Pick<NonNullable<ConfigSnapshot['runProfiles']>, 'activeDefault'> | undefined,
  session: Pick<SessionRecord, 'id' | 'profileName'> | null,
  chosen: string | null | undefined, overrides: RunOverrides,
): PreviewRequest | null {
  if (session) return session.profileName === undefined ? null : { kind: 'config.preview', sessionId: session.id };
  const profileName = chosen === undefined ? profiles?.activeDefault ?? null : chosen;
  return profileName === null ? null : { kind: 'config.preview', profileName, ...(Object.keys(overrides).length === 0 ? {} : { runOverrides: overrides }) };
}

/** The entry role a snapshot starts the next run as; the transcript's earlier roots are another run's. */
export function nextEntryOf(snapshot: ConfigSnapshot, session: Pick<SessionRecord, 'modelOverrides'> | null): EntryRole {
  return entryRole(snapshot.roles, [], [], [], null, session?.modelOverrides ?? [], snapshot.defaultPersona);
}
