import type { ProfileChoice } from '@rotaris/config';
import { PERMISSION_PRESETS, type ConfigSnapshot, type PermissionPreset, type ProcessReply } from '@rotaris/contracts';
import type { AcpChoicesAt, AcpWorkspaceChoices } from './acp-sessions.js';

/**
 * PD-MCP-006 clause 8 with PD-CONFIG-021 clause 5: what an ACP session may choose from, and what it starts on when it chooses
 * nothing. On Standard that is the workspace's saved configuration. Under a run profile it is the run host's reading of the run
 * itself: by the profile's name until the first prompt starts the session, and from then on by what the session holds.
 */
export interface AcpChoicesDeps {
  /** The workspace's saved configuration, null where it cannot be read. */
  readonly read: (root: string) => Promise<ConfigSnapshot | null>;
  /** The run host's `config.preview`. */
  readonly preview: (root: string, at: { readonly profileName: string } | { readonly sessionId: string }) => Promise<ProcessReply>;
  readonly choose: (root: string, requested?: string | null) => ProfileChoice;
}

function choicesOf(snap: ConfigSnapshot): Pick<AcpWorkspaceChoices, 'models' | 'model' | 'permissionMode'> {
  const mode = PERMISSION_PRESETS.find((preset): preset is PermissionPreset => preset === snap.runtime.permission_mode) ?? 'restricted';
  return { models: snap.models, model: snap.roles.find((role) => role.role === snap.defaultPersona)?.effectiveModel ?? null, permissionMode: mode };
}

export async function acpChoices(deps: AcpChoicesDeps, root: string, at: AcpChoicesAt): Promise<AcpWorkspaceChoices | { readonly refused: string } | null> {
  if ('sessionId' in at) {
    const held = await deps.preview(root, { sessionId: at.sessionId });
    return held.kind === 'config.snapshot' ? choicesOf(held.snapshot) : held.kind === 'refused' ? { refused: held.detail ?? held.headline } : null;
  }
  const chosen = deps.choose(root, at.profileName);
  if (!chosen.ok) return { refused: chosen.reason };
  const profile = { profileName: chosen.name, profiles: chosen.available };
  if (chosen.name === null) {
    const saved = await deps.read(root);
    return saved === null ? null : { ...choicesOf(saved), ...profile };
  }
  const preview = await deps.preview(root, { profileName: chosen.name });
  return preview.kind === 'config.snapshot' ? { ...choicesOf(preview.snapshot), ...profile } : preview.kind === 'refused' ? { refused: preview.detail ?? preview.headline } : null;
}
