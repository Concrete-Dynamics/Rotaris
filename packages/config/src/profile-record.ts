// PD-CONFIG-020 clause 2: what a session holds of the profile it was started with, so a later run restores it whatever became
// of the catalog and the files. The launch audit states the same facts for a reader, masked; this is the run's own copy.
import { createHash } from 'node:crypto';
import { MODEL_SLOTS, thinkingKeyOf } from './keys.js';
import { isPlainMap, type PlainMap } from './merge.js';
import type { LoadedConfiguration } from './load.js';
import type { ProfileBase, SavedRunProfile } from './profile-layer.js';
import { PROFILE_FILE } from './run-profiles.js';
import { PERSONA_ENTRY_KEYS } from './sections/personas.js';

const RECORD_VERSION = 1;
/** Resolved into `system_prompt` at the launch, so a resume reads no prompt file. */
const RESOLVED_AT_LAUNCH: ReadonlySet<string> = new Set(['system_prompt', 'system_prompt_file', 'model_family_variants']);

/** Which model a key named: a change behind the same key is another model, and an endpoint can carry a credential, so a digest. */
export function modelIdentity(entry: { readonly provider: string; readonly model_id: string; readonly base_url?: string | null | undefined; readonly auth_provider?: string | null | undefined }): string {
  return createHash('sha256').update(JSON.stringify([entry.provider, entry.model_id, entry.base_url ?? null, entry.auth_provider ?? null])).digest('hex');
}

/** The sources that are no file; every other one is named for what it is, so neither the record nor the audit carries a path. */
const SOURCE_LABELS: ReadonlySet<string> = new Set([PROFILE_FILE, 'built-in defaults', 'live settings', 'run override', 'Global', 'Workspace', 'Discovery']);
export function profileOriginLabels(cfg: LoadedConfiguration): Record<string, string> {
  const { global, workspace } = cfg.files;
  const label = (source: string): string => source === global.agents || source === global.models ? 'Global'
    : source === workspace.agents || source === workspace.models ? 'Workspace'
      : SOURCE_LABELS.has(source) ? source : 'Discovery';
  return Object.fromEntries(Object.entries(cfg.profileOrigins ?? {}).map(([field, source]) => [field, label(source)]));
}

/** The record of a profiled launch, null on Standard. `cfg` is the configuration before the money slider, which is no profile's. */
export function runProfileRecord(cfg: LoadedConfiguration, systemPrompts: Readonly<Record<string, string>>, instructions: string): { readonly name: string; readonly record: string } | null {
  if (!cfg.profile) return null;
  const roles = isPlainMap(cfg.merged['personas']) ? cfg.merged['personas'] : {};
  const agents: PlainMap = {
    default_persona: cfg.defaultPersona,
    runtime: { permission_mode: cfg.runtime.permission_mode },
    rotaris: { delegation_strategy: cfg.delegationStrategy },
    // The slots as stated, not the reserved names the loader makes of a slot with a reasoning strength.
    ...Object.fromEntries(MODEL_SLOTS.flatMap((slot) => [slot, thinkingKeyOf(slot)]).map((key) => [key, cfg.merged[key] ?? null])),
    // A field left out and an empty list mean different things, so only what is stated is recorded.
    personas: Object.fromEntries(Object.keys(cfg.personas).map((role) => {
      const entry = isPlainMap(roles[role]) ? roles[role] : {};
      const stated = PERSONA_ENTRY_KEYS.filter((key) => !RESOLVED_AT_LAUNCH.has(key) && Object.hasOwn(entry, key));
      return [role, { ...Object.fromEntries(stated.map((key) => [key, entry[key]])), system_prompt: systemPrompts[role] ?? '' }];
    })),
  };
  const saved: SavedRunProfile = {
    profile: { ...cfg.profile, agents }, base: cfg.profileBase ?? {}, origins: profileOriginLabels(cfg),
    models: Object.fromEntries(Object.entries(cfg.models).map(([key, entry]) => [key, modelIdentity(entry)])), instructions,
  };
  return { name: cfg.profile.name, record: JSON.stringify({ version: RECORD_VERSION, ...saved }) };
}

const isStrings = (value: unknown): value is Record<string, string> => isPlainMap(value) && Object.values(value).every((v) => typeof v === 'string');

/** Reads a record back; anything but a whole one throws, since a partial profile would run on something nobody chose. */
export function parseRunProfileRecord(text: string): SavedRunProfile {
  const value: unknown = JSON.parse(text);
  if (!isPlainMap(value) || value['version'] !== RECORD_VERSION) throw new Error('Unknown run profile record');
  const { profile, base, origins, models, instructions } = value;
  if (!isPlainMap(profile) || !isPlainMap(profile['agents']) || !isPlainMap(profile['agents']['personas']) || !isPlainMap(base)
    || !Object.values(base).every(isPlainMap) || !isStrings(origins) || !isStrings(models) || typeof instructions !== 'string') throw new Error('Incomplete run profile record');
  const { id, revision, name, agents } = profile;
  if (typeof id !== 'string' || typeof revision !== 'number' || typeof name !== 'string') throw new Error('Incomplete run profile record');
  const own = profile['instructions'];
  return { profile: { id, revision, name, agents, ...(typeof own === 'string' ? { instructions: own } : {}) }, base: base as ProfileBase, origins, models, instructions };
}
