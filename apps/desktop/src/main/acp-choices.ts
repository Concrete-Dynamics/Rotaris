import type { ProfileChoice } from '@rotaris/config';
import { PERMISSION_PRESETS, resolvePreset, type ConfigSnapshot, type PermissionPreset, type ProcessReply } from '@rotaris/contracts';
import type { AcpChoicesAt, AcpWorkspaceChoices } from './acp-sessions.js';

/**
 * PD-MCP-006 clause 8 with PD-CONFIG-021 clause 5: what an ACP session may choose from, and what it starts on when it chooses
 * nothing: the run host's reading of the run itself, so the mode and the model named are the ones a start takes. It is asked by the
 * profile's name, null for Standard, until the first prompt starts the session, and by what a session of a profile holds from then on.
 * Until 2026-12-23 Standard was read from the saved files alone, beside a run that took the open Settings page's values (PD-CONFIG-022).
 */
export interface AcpChoicesDeps {
  /** The run host's `config.preview`. */
  readonly preview: (root: string, at: { readonly profileName: string | null } | { readonly sessionId: string }) => Promise<ProcessReply>;
  readonly choose: (root: string, requested?: string | null) => ProfileChoice;
}

function choicesOf(snap: ConfigSnapshot): Pick<AcpWorkspaceChoices, 'models' | 'model' | 'permissionMode'> {
  const configured = PERMISSION_PRESETS.find((preset): preset is PermissionPreset => preset === snap.runtime.permission_mode) ?? 'restricted';
  const entry = snap.roles.find((role) => role.role === snap.defaultPersona);
  // PD-CONFIG-022 clause 4: the entry role's own pin is the mode its agents get, so it is the one reported and the ceiling.
  const mode = entry?.permissionMode ? resolvePreset(entry.permissionMode).preset : configured;
  return { models: snap.models, model: entry?.effectiveModel ?? null, permissionMode: mode };
}

export async function acpChoices(deps: AcpChoicesDeps, root: string, at: AcpChoicesAt): Promise<AcpWorkspaceChoices | { readonly refused: string } | null> {
  if ('sessionId' in at) {
    const held = await deps.preview(root, { sessionId: at.sessionId });
    return held.kind === 'config.snapshot' ? choicesOf(held.snapshot) : held.kind === 'refused' ? { refused: held.detail ?? held.headline } : null;
  }
  const chosen = deps.choose(root, at.profileName);
  if (!chosen.ok) return { refused: chosen.reason };
  const profile = { profileName: chosen.name, profiles: chosen.available };
  const preview = await deps.preview(root, { profileName: chosen.name });
  return preview.kind === 'config.snapshot' ? { ...choicesOf(preview.snapshot), ...profile } : preview.kind === 'refused' ? { refused: preview.detail ?? preview.headline } : null;
}
