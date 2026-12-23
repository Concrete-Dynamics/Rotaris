import { slotStandInOf, type CONFIG_ORIGINS, type RUN_ORIGINS, type EditableSlotName, type PermissionPreset } from '@rotaris/contracts';
import { canonicaliseRoles, isPlainMap, type PlainMap } from './merge.js';
import { MODEL_SLOTS, PERSONA_SYNTHETIC_PREFIX, STARTUP_SLOT_PREFIX, thinkingKeyOf, type ModelSlot } from './keys.js';
import type { LoadedConfiguration } from './load.js';
import { BUILT_IN_ROLE_TIERS, builtInDefaults } from './defaults.js';
import { syntheticOriginOf } from './slots.js';
import { PROFILE_FILE } from './run-profiles.js';
import { permissionModeFallbackOf } from './sections/personas.js';

/**
 * What an editor reads back (REQ-CONFIG-253..255): a slot from the RAW file first — a raw string naming
 * another slot followed recursively with cycle detection, a concrete name returned as-is, anything else
 * from the resolved configuration with synthetic names unwrapped — and a role's preference record with
 * its origin, so a surface can show "inherited" and offer "back to default".
 *
 * REQ-CONFIG-341: the origin is one of exactly `workspace`, `global`, `discovered` and `default` — the contract's
 * vocabulary, so the read-back cannot name a member the Scope column does not have. `default` marks a built-in value.
 * Until 2026-10-02 the fourth member was `built-in`
 * (`docs/archive/defects/the-scope-column-names-the-built-in-origin-built-in-not-default.md`).
 */
export type Origin = (typeof CONFIG_ORIGINS)[number];
/** PD-CONFIG-021 clause 2: the same under a run profile, which may state the value itself. */
export type RunOrigin = (typeof RUN_ORIGINS)[number];

export interface SlotPreference {
  readonly slot: ModelSlot;
  /** The value an editor shows: raw when the file states one, resolved (unwrapped) otherwise; null when nothing resolves. */
  readonly value: string | null;
  readonly origin: RunOrigin;
  /** REQ-CONFIG-254: the raw reasoning level, `auto` kept apart from unset. */
  readonly thinking: string | null;
  /** PD-CONFIG-020: the layer that states `thinking`. */
  readonly thinkingOrigin: RunOrigin;
  /** PD-CONFIG-020 clause 2: the stand-in the slot takes its model from, where no layer states the slot. */
  readonly follows: EditableSlotName | null;
  /** PD-CONFIG-020 clause 3: the slot once Save deletes its workspace key; null unless the workspace states it. */
  readonly afterRemoval: SlotAfterRemoval | null;
}

export interface SlotAfterRemoval {
  readonly value: string | null;
  readonly origin: Origin;
  readonly follows: EditableSlotName | null;
  readonly thinking: string | null;
  readonly thinkingOrigin: Origin;
}

/**
 * A written null overrides nothing (REQ-CONFIG-041) and is read here as unstated, so the editor shows the value the
 * lower layer supplies rather than an empty field — the starter file's twelve nulls (REQ-CONFIG-025) made every slot
 * read as the workspace's with no value on the slice's first execution. A non-string, non-null value stays null.
 */
function rawSlot(raw: PlainMap | null, slot: string): string | null | undefined {
  if (!raw) return undefined;
  const v = raw[slot];
  return v === undefined || v === null ? undefined : typeof v === 'string' ? v : null;
}

/** REQ-CONFIG-253: follow slot names through the raw file; a cycle yields no value. */
export function followRawSlot(raw: PlainMap | null, slot: string): string | null | undefined {
  const seen = new Set<string>();
  let current: string | null | undefined = rawSlot(raw, slot);
  while (typeof current === 'string' && (MODEL_SLOTS as readonly string[]).includes(current)) {
    if (seen.has(current)) return null;
    seen.add(current);
    current = rawSlot(raw, current);
  }
  return current;
}

export function slotPreferences(config: LoadedConfiguration): readonly SlotPreference[] {
  const ws = config.raw.workspace.agents;
  const g = config.raw.global.agents;
  const statedText = (raw: PlainMap | null, key: string): string | undefined => (raw && typeof raw[key] === 'string' ? raw[key] : undefined);
  const read = MODEL_SLOTS.map((slot): Omit<SlotPreference, 'origin' | 'thinkingOrigin' | 'follows' | 'afterRemoval'> & { readonly origin: Origin; readonly thinkingOrigin: Origin; readonly gThinking: string | undefined } => {
    const fromWorkspace = followRawSlot(ws, slot);
    const fromGlobal = fromWorkspace === undefined ? followRawSlot(g, slot) : undefined;
    const thinkingKey = thinkingKeyOf(slot);
    const wsThinking = statedText(ws, thinkingKey);
    const gThinking = statedText(g, thinkingKey);
    const thinking = { thinking: wsThinking ?? gThinking ?? null, thinkingOrigin: (wsThinking !== undefined ? 'workspace' : gThinking !== undefined ? 'global' : 'default') as Origin, gThinking };
    // A raw value the file states — a concrete name, or null because the chain is a cycle or written null — is the file's.
    if (fromWorkspace !== undefined) return { slot, value: fromWorkspace, origin: 'workspace', ...thinking };
    if (fromGlobal !== undefined) return { slot, value: fromGlobal, origin: 'global', ...thinking };
    const resolved = config.slots[slot];
    // REQ-CONFIG-253: a synthetic copy unwraps to the `models:` key the loader recorded it was copied from — never to another
    // key that happens to name the same provider model (REQ-CONFIG-094: two keys are two entries).
    const value = resolved === null ? null : syntheticOriginOf(resolved, config.syntheticOrigins);
    // REQ-CONFIG-341: a value the snapshot layer supplied is `discovered`. The comparison is made against the unwrapped
    // value: a reasoning level a file states wraps the snapshot's key in the loader's synthetic copy (REQ-CONFIG-076),
    // and that copy still carries the value the snapshot contributed.
    const origin: Origin = value !== null && config.discoveredSlots[slot] === value ? 'discovered' : 'default';
    return { slot, value, origin, ...thinking };
  });
  if (config.profile) return read.map(({ gThinking: _global, ...p }) => profiledSlot(config, p));
  const valueOf = (slot: string): string | null => read.find((p) => p.slot === slot)?.value ?? null;
  const builtIn = builtInDefaults();
  return read.map(({ gThinking, ...p }): SlotPreference => {
    const standIn = slotStandInOf(p.slot);
    // PD-CONFIG-020 clause 2: a slot no layer states takes its stand-in's model.
    const follows = p.origin === 'default' ? standIn?.from ?? null : null;
    if (p.origin !== 'workspace') return { ...p, follows, afterRemoval: null };
    // PD-CONFIG-020 clause 3: the layers beneath the workspace, in REQ-CONFIG-031's order.
    const fromGlobal = followRawSlot(g, p.slot);
    const discovered = config.discoveredSlots[p.slot];
    const builtInValue = builtIn[p.slot];
    const below: Pick<SlotAfterRemoval, 'value' | 'origin' | 'follows'> = fromGlobal !== undefined ? { value: fromGlobal, origin: 'global', follows: null }
      : discovered !== undefined ? { value: discovered, origin: 'discovered', follows: null }
      : { value: typeof builtInValue !== 'string' ? null : (MODEL_SLOTS as readonly string[]).includes(builtInValue) ? valueOf(builtInValue) : builtInValue, origin: 'default', follows: standIn?.from ?? null };
    // The reasoning key goes too where the stand-in's level then applies in its place (`SLOT_STAND_INS`, `reasoning`).
    const takesThinking = standIn?.reasoning === true && below.follows !== null && p.thinkingOrigin === 'workspace';
    const thinking = takesThinking ? { thinking: gThinking ?? null, thinkingOrigin: (gThinking !== undefined ? 'global' : 'default') as Origin } : { thinking: p.thinking, thinkingOrigin: p.thinkingOrigin };
    return { ...p, follows, afterRemoval: { ...below, ...thinking } };
  });
}

/** Whether the run profile in force states the field at this path (PD-CONFIG-021 clause 2). */
const statedByProfile = (config: LoadedConfiguration, ...path: string[]): boolean => config.profileOrigins?.[JSON.stringify(path)] === PROFILE_FILE;

/**
 * PD-CONFIG-021 clause 2: a slot of a run under a profile, which the scope files alone do not know. Its model is the resolved
 * one, so a slot that follows a stand-in the profile states shows the profile's model; a slot the profile states follows none.
 * Nothing is removed from a file here, so there is no `afterRemoval`.
 */
function profiledSlot(config: LoadedConfiguration, read: Omit<SlotPreference, 'follows' | 'afterRemoval'>): SlotPreference {
  const { slot } = read;
  const key = thinkingKeyOf(slot);
  const resolved = config.slots[slot];
  const origin: RunOrigin = statedByProfile(config, slot) ? 'profile' : read.origin;
  const level = config.merged[key];
  return {
    slot, value: resolved === null ? null : syntheticOriginOf(resolved, config.syntheticOrigins), origin,
    thinking: typeof level === 'string' ? level : null, thinkingOrigin: statedByProfile(config, key) ? 'profile' : read.thinkingOrigin,
    follows: origin === 'default' ? slotStandInOf(slot)?.from ?? null : null, afterRemoval: null,
  };
}

export interface RolePreference {
  readonly role: string;
  /** Absent when the role is not overridden in either file. */
  readonly rawModel: string | null;
  readonly modelOrigin: RunOrigin;
  /** REQ-CONFIG-255: a role-level synthetic unwrapped, a slot-level synthetic left wrapped. */
  readonly effectiveModel: string;
  readonly inherited: boolean;
  /** The built-in default (a tier) so a surface can offer "back to default"; null for a role the files defined. */
  readonly builtInDefault: string | null;
  readonly rawThinking: string | null;
  readonly thinkingOrigin: RunOrigin;
  /** REQ-CONFIG-071: the tier the role referenced before substitution, if any. */
  readonly tier: string | null;
  readonly tools: readonly string[];
  /** PD-CONFIG-015: per-role permission posture and origins for Settings › Permissions. */
  readonly permissionMode: PermissionPreset | null;
  readonly permissionModeOrigin: Origin;
  readonly permissionModeFallback: string | null;
  readonly readOnly: boolean;
  readonly readOnlyOrigin: Origin;
  readonly canPublishArtifacts: boolean;
  readonly canPublishArtifactsOrigin: Origin;
  /** PD-CONFIG-015/PD-CONFIG-016 (REQ-CONFIG-103): the per-child narrowing, null when neither file states one. */
  readonly toolRestrictions: Readonly<Record<string, readonly string[]>> | null;
  readonly toolRestrictionsOrigin: Origin;
  readonly purpose: string | null;
  /** PD-CONFIG-016: the role's `delegates_to` as the files state it; empty narrows nothing (OQ-229). */
  readonly delegatesTo: readonly string[];
  /** PD-CONFIG-016 (REQ-CONFIG-104/106/109): the posture stated beside the role, for the Delegation matrix's inspector. */
  readonly coordinatorOnly: boolean;
  /** PD-CONFIG-017 (REQ-CONFIG-100): the role's inline `system_prompt` as the files resolve it, null when none states one. */
  readonly systemPrompt: string | null;
  /** PD-CONFIG-017 (REQ-CONFIG-100): the role's `system_prompt_file` as a PATH VALUE, null when no file states one. */
  readonly systemPromptFile: string | null;
  /** PD-CONFIG-017 (REQ-CONFIG-100): the role's `model_family_variants` map, null when no file states one. */
  readonly modelFamilyVariants: Readonly<Record<string, string>> | null;

}

function rawRoleField(raw: PlainMap | null, role: string, field: string): string | null | undefined {
  const personas = raw?.['personas'];
  if (!isPlainMap(personas)) return undefined;
  const entry = personas[role];
  if (!isPlainMap(entry) || !Object.prototype.hasOwnProperty.call(entry, field)) return undefined;
  const v = entry[field];
  return typeof v === 'string' ? v : null;
}

function hasRoleField(raw: PlainMap | null, role: string, field: string): boolean {
  const personas = raw?.['personas'];
  if (!isPlainMap(personas)) return false;
  const entry = personas[role];
  return isPlainMap(entry) && Object.prototype.hasOwnProperty.call(entry, field);
}

function originOfRoleField(ws: PlainMap | null, g: PlainMap | null, role: string, field: string): Origin {
  return hasRoleField(ws, role, field) ? 'workspace' : hasRoleField(g, role, field) ? 'global' : 'default';
}

export function rolePreferences(config: LoadedConfiguration): readonly RolePreference[] {
  const ws = config.raw.workspace.agents ? canonicaliseRoles(config.raw.workspace.agents) : null;
  const g = config.raw.global.agents ? canonicaliseRoles(config.raw.global.agents) : null;
  const mergedPersonas = isPlainMap(config.merged['personas']) ? config.merged['personas'] : null;
  return Object.entries(config.personas).map(([role, persona]) => {
    const wsModel = rawRoleField(ws, role, 'model');
    const gModel = wsModel === undefined ? rawRoleField(g, role, 'model') : undefined;
    const wsThinking = rawRoleField(ws, role, 'thinking');
    const gThinking = wsThinking === undefined ? rawRoleField(g, role, 'thinking') : undefined;
    // REQ-CONFIG-255: the role-level synthetic unwrapped to the key it was copied from, as the slot read-back does.
    const effective = persona.model.startsWith(PERSONA_SYNTHETIC_PREFIX) ? syntheticOriginOf(persona.model, config.syntheticOrigins) : persona.model;
    const builtIn = (BUILT_IN_ROLE_TIERS as Readonly<Record<string, string>>)[role] ?? null;
    const mergedEntry = mergedPersonas && isPlainMap(mergedPersonas[role]) ? mergedPersonas[role] : null;
    // PD-CONFIG-021: under a run profile what is stated is the merged document's; the files alone do not know the profile.
    const stated = (field: string): string | null => (typeof mergedEntry?.[field] === 'string' ? mergedEntry[field] : null);
    return {
      role,
      rawModel: config.profile ? stated('model') : wsModel !== undefined ? wsModel : gModel !== undefined ? gModel : null,
      modelOrigin: statedByProfile(config, 'personas', role, 'model') ? 'profile' : wsModel !== undefined ? 'workspace' : gModel !== undefined ? 'global' : 'default',
      effectiveModel: effective.startsWith(STARTUP_SLOT_PREFIX) ? effective : effective,
      inherited: wsModel === undefined && gModel === undefined,
      builtInDefault: builtIn,
      rawThinking: config.profile ? stated('thinking') : wsThinking !== undefined ? wsThinking : gThinking !== undefined ? gThinking : null,
      thinkingOrigin: statedByProfile(config, 'personas', role, 'thinking') ? 'profile' : wsThinking !== undefined ? 'workspace' : gThinking !== undefined ? 'global' : 'default',
      tier: config.resolvedPersonaModelTiers[role] ?? null,
      tools: persona.tools,
      permissionMode: persona.permission_mode,
      permissionModeOrigin: originOfRoleField(ws, g, role, 'permission_mode'),
      permissionModeFallback: permissionModeFallbackOf(mergedEntry?.['permission_mode']),
      readOnly: persona.read_only,
      readOnlyOrigin: originOfRoleField(ws, g, role, 'read_only'),
      canPublishArtifacts: persona.can_publish_artifacts,
      canPublishArtifactsOrigin: originOfRoleField(ws, g, role, 'can_publish_artifacts'),
      toolRestrictions: persona.tool_restrictions,
      toolRestrictionsOrigin: originOfRoleField(ws, g, role, 'tool_restrictions'),
      purpose: persona.purpose,
      delegatesTo: persona.delegates_to,
      coordinatorOnly: persona.coordinator_only,
      systemPrompt: persona.system_prompt,
      systemPromptFile: persona.system_prompt_file,
      modelFamilyVariants: persona.model_family_variants,

    };
  });
}
