import { t } from '@rotaris/i18n';
import { declaredToolsOf, EDITABLE_SLOTS, MODEL_SLOT_NAMES, type ConfigSnapshot, type EditableSlotName, type ModelSlotName, type RoleView } from '@rotaris/contracts';
import type { SearchableOption } from '../design-system/searchable-select.js';
import { effectiveSlot, offeredForModel, pendingFrom, personaGroupOf, reasoningModelKey, roleReasoningOptions, scopeCellOf, type PendingSettings } from './config-state.js';
import { providerUses, type ProviderUse } from './model-uses.js';
import { afterSave, groupName, LEVEL_LABELS, modelWords, personaModelPicker, SET_FOOT, UNSET_FOOT } from './personas-table.js';
import { roleDisplayName } from './persona-names.js';

/**
 * PD-CONFIG-021 clauses 2 and 3: Settings' own reading of a run profile. Models and Personas draw one configuration snapshot;
 * with a profile as the editing target they draw the snapshot a run under it would read, so what a slot follows, the tier a
 * persona stands under and the provider someone has to sign in to are the profile's by the same rules as Standard's.
 */
export type Fields = Record<string, unknown>;
export function fields(value: unknown): Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {};
}
/** Portable JSON as the editor holds it, or null while it is no profile. */
export function parseProfile(text: string): Fields | null {
  try {
    const value = fields(JSON.parse(text));
    return value['version'] === 1 && typeof value['name'] === 'string' && value['agents'] === fields(value['agents']) ? value : null;
  } catch { return null; }
}

/** The reasoning option that takes a field out of the profile again, so the configured value shows through. */
export const AS_CONFIGURED = 'as-configured';
/** It names what that is now, and nothing beyond that where no file states one: the closed control is a narrow one. */
export const asConfigured = (inherited: string | null): string => (inherited === null || inherited === '' || inherited === 'default' || inherited === 'provider_default' ? t('settings.profileView.asConfigured') : t('settings.profileView.asConfigured2', { levelLabels: LEVEL_LABELS[inherited] ?? inherited }));

export interface TargetView { readonly snapshot: ConfigSnapshot; readonly pending: PendingSettings }

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const isSlot = (name: string): name is ModelSlotName => (MODEL_SLOT_NAMES as readonly string[]).includes(name);

/** The configuration with a profile's agents over it, unsaved edits of the page beneath the profile included. */
export function underProfile(snapshot: ConfigSnapshot, pending: PendingSettings, agents: Fields): TargetView {
  // A slot may name another one (REQ-CONFIG-064); a chain that comes back to itself names no model.
  const followed = (name: string, seen: readonly string[] = []): string | null => {
    if (!isSlot(name)) return name;
    if (seen.includes(name)) return null;
    const stated = text(agents[name]);
    if (stated !== null) return followed(stated, [...seen, name]);
    const base = effectiveSlot(name as EditableSlotName, snapshot, pending);
    return base.follows !== null ? followed(base.follows, [...seen, name]) : base.model;
  };
  const slots = snapshot.slots.map((view): ConfigSnapshot['slots'][number] => {
    const base = effectiveSlot(view.slot as EditableSlotName, snapshot, pending);
    const own = text(agents[view.slot]) !== null;
    const key = `${view.slot}_thinking`;
    const level = agents[key];
    return {
      slot: view.slot, value: followed(view.slot), origin: own ? 'profile' : base.origin, follows: own ? null : base.follows, afterRemoval: null,
      ...(level === undefined ? { thinking: pending.slotThinking[view.slot] ?? null, thinkingOrigin: view.thinkingOrigin } : { thinking: text(level), thinkingOrigin: 'profile' as const }),
    };
  });
  const personas = fields(agents['personas']);
  const known = snapshot.roles.map((row): RoleView => {
    const stated = fields(personas[row.role]);
    const cell = scopeCellOf(row, pending, 'workspace');
    const model = afterSave(row, cell.model);
    const level = afterSave(row, cell.reasoning);
    const tools = Array.isArray(stated['tools']) ? stated['tools'].filter((t): t is string => typeof t === 'string') : row.tools;
    const own = text(stated['model']);
    const ownLevel = text(stated['thinking']);
    return {
      ...row, tools, declaredTools: [...declaredToolsOf(row.role, tools)],
      ...(own === null
        ? { rawModel: model.value, modelOrigin: model.from, inherited: model.value === null, effectiveModel: model.value ?? (Object.keys(cell.model.pending).length === 0 ? row.effectiveModel : row.builtInDefault ?? row.effectiveModel) }
        : { rawModel: own, modelOrigin: 'profile' as const, inherited: false, effectiveModel: own }),
      ...(ownLevel === null ? { rawThinking: level.value, thinkingOrigin: level.from } : { rawThinking: ownLevel, thinkingOrigin: 'profile' as const }),
    };
  });
  // A persona only the profile defines runs under it as any other does.
  const added = Object.entries(personas).flatMap(([role, value]): RoleView[] => {
    const own = text(fields(value)['model']);
    if (own === null || snapshot.roles.some((r) => r.role === role)) return [];
    const tools = Array.isArray(fields(value)['tools']) ? (fields(value)['tools'] as unknown[]).filter((t): t is string => typeof t === 'string') : [];
    const level = text(fields(value)['thinking']);
    return [{
      role, rawModel: own, modelOrigin: 'profile', effectiveModel: own, inherited: false, builtInDefault: null, rawThinking: level, thinkingOrigin: level === null ? 'default' : 'profile', tier: null, tools, declaredTools: [...declaredToolsOf(role, tools)],
      permissionMode: null, permissionModeOrigin: 'default', permissionModeFallback: null, readOnly: false, readOnlyOrigin: 'default', canPublishArtifacts: false, canPublishArtifactsOrigin: 'default', toolRestrictions: null, toolRestrictionsOrigin: 'default',
      purpose: null, delegatesTo: [], coordinatorOnly: false, systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null,
    }];
  });
  const view: ConfigSnapshot = { ...snapshot, defaultPersona: text(agents['default_persona']) ?? snapshot.defaultPersona, slots, roles: [...known, ...added] };
  return { snapshot: view, pending: pendingFrom(view) };
}

/**
 * PD-CONFIG-002 revision 2 beside run profiles: what each provider is used for by the editing target, and, for a provider the
 * target does not use, the other targets that do, so a provider only a profile needs never stands under "No model uses these".
 */
export function usesOfTargets(snapshot: ConfigSnapshot, pending: PendingSettings, target: { readonly name: string | null; readonly view: TargetView } | null): Readonly<Record<string, ProviderUse>> {
  const out: Record<string, ProviderUse> = { ...(target === null ? providerUses(snapshot, pending) : providerUses(target.view.snapshot, target.view.pending)) };
  const own = new Set(Object.keys(out));
  const also = (name: string, uses: Readonly<Record<string, ProviderUse>>): void => {
    for (const id of Object.keys(uses)) if (!own.has(id)) out[id] = { entry: null, slots: [], personas: [], others: [...(out[id]?.others ?? []), name] };
  };
  if (target !== null) also(t('settings.profileView.standardSettings'), providerUses(snapshot, pending));
  for (const entry of snapshot.runProfiles?.entries ?? []) {
    const parsed = entry.name === target?.name ? null : parseProfile(entry.portable);
    if (parsed === null) continue;
    const view = underProfile(snapshot, pending, fields(parsed['agents']));
    also(t('settings.profileView.runProfile', { name: entry.name }), providerUses(view.snapshot, view.pending));
  }
  return out;
}

export interface ProfileCells {
  readonly model: { readonly value: string; readonly options: readonly SearchableOption[]; readonly closed: string | undefined; readonly foot: string };
  readonly reasoning: { readonly value: string; readonly options: readonly { readonly value: string; readonly label: string }[] };
  /** Where the persona stands once the profile is saved, said while the draft moves it; null while it does not. */
  readonly moves: string | null;
}

/** One persona's two controls with a profile as the target: `configured` is the row without the profile, `saved` the one its saved profile gives. */
export function profilePersonaCells(row: RoleView, configured: RoleView | undefined, saved: RoleView | undefined, view: TargetView): ProfileCells {
  const own = row.modelOrigin === 'profile' ? row.rawModel : null;
  const inherited = configured === undefined ? null : configured.rawModel ?? configured.builtInDefault ?? configured.effectiveModel;
  const words = inherited === null ? t('common.noModel') : modelWords(inherited);
  const rest = personaModelPicker(row, view.snapshot, view.pending, 'workspace').options.slice(1);
  const tier = personaGroupOf(row);
  const key = tier === null ? reasoningModelKey(view.snapshot, row.effectiveModel) : effectiveSlot(tier, view.snapshot, view.pending).model;
  const level = row.thinkingOrigin === 'profile' ? row.rawThinking : null;
  const before = saved === undefined ? tier : personaGroupOf(saved);
  return {
    model: {
      value: own ?? '', closed: own === null ? words : undefined, foot: own === null ? UNSET_FOOT() : SET_FOOT(),
      options: [{ value: '', label: t('settings.profileView.asConfigured3', { words }), group: t('settings.profileView.tiers') }, ...rest, ...(own === null || rest.some((o) => o.value === own) ? [] : [{ value: own, label: own, group: t('settings.profileView.specificModel') }])],
    },
    reasoning: {
      value: level ?? AS_CONFIGURED,
      options: [{ value: AS_CONFIGURED, label: asConfigured(configured?.rawThinking ?? null) }, ...roleReasoningOptions(offeredForModel(view.snapshot, key), level ?? 'default').map((l) => ({ value: l, label: LEVEL_LABELS[l] ?? l }))],
    },
    moves: before === tier ? null : t('settings.profileView.notSavedMovesToAfterSave', { groupName: groupName(tier) }),
  };
}

/** The Settings pages whose values a profile can state besides Models and Personas, which draw it as a target of their own. */
export type ProfiledPage = 'instructions' | 'permissions' | 'delegation' | 'tools' | 'mcp';
const PERSONA_FIELDS: Readonly<Record<ProfiledPage, { readonly of: string; readonly keys: readonly string[] }>> = {
  instructions: { get of() { return t('settings.profileView.theRolePrompt'); }, keys: ['system_prompt'] },
  permissions: { get of() { return t('settings.profileView.thePermissions'); }, keys: ['permission_mode', 'read_only', 'can_publish_artifacts'] },
  delegation: { get of() { return t('settings.profileView.theDelegationTargets'); }, keys: ['delegates_to', 'tool_restrictions'] },
  tools: { get of() { return t('settings.profileView.theTools'); }, keys: ['tools', 'custom_tools'] },
  mcp: { get of() { return t('settings.profileView.theMCPServers'); }, keys: ['mcp_servers', 'mcp_tools'] },
};

/**
 * PD-CONFIG-021 clause 2: what the profile this workspace's runs start on states of a page's values, in words; empty where it
 * states none, or where runs start on Standard. The page goes on showing and editing the settings every profile stands on.
 */
export function profileStates(snapshot: ConfigSnapshot | null, page: ProfiledPage): { readonly name: string; readonly states: readonly string[] } | null {
  const active = snapshot?.runProfiles?.entries.find((e) => e.name === snapshot.runProfiles?.activeDefault);
  const parsed = active === undefined ? null : parseProfile(active.portable);
  if (active === undefined || parsed === null) return null;
  const agents = fields(parsed['agents']);
  const { of, keys } = PERSONA_FIELDS[page];
  const roles = Object.entries(fields(agents['personas'])).filter(([, value]) => keys.some((key) => Object.hasOwn(fields(value), key))).map(([role]) => roleDisplayName(role));
  const states = [
    ...(page === 'instructions' && text(parsed['instructions']) !== null ? [t('settings.profileView.sharedInstructionsGivenAfterTheInstruction')] : []),
    ...(page === 'permissions' && text(fields(agents['runtime'])['permission_mode']) !== null ? [t('settings.profileView.thePermissionMode', { text: text(fields(agents['runtime'])['permission_mode']) })] : []),
    ...(page === 'delegation' && text(fields(agents['rotaris'])['delegation_strategy']) !== null ? [t('settings.profileView.theDelegationStrategy', { text: text(fields(agents['rotaris'])['delegation_strategy']) })] : []),
    ...(roles.length > 0 ? [t('settings.profileView.of', { of, roles: roles.join(', ') })] : []),
  ];
  return states.length === 0 ? null : { name: active.name, states };
}

/** PD-CONFIG-021: one thing a profile leaves to the configuration, with the model a run under it would use. */
export interface UnsetRunSetting { readonly id: string; readonly name: string; readonly model: string | null }
/** PD-CONFIG-021: what a profile does not set — roles, model slots and the circuit-breaker models — each with its effective model. */
export interface UnsetInProfile { readonly roles: readonly UnsetRunSetting[]; readonly slots: readonly UnsetRunSetting[]; readonly breaker: readonly UnsetRunSetting[] }

const SLOT_WORDS: Readonly<Record<string, string>> = {
  get large_model() { return t('settings.profileView.large'); }, get medium_model() { return t('common.medium'); }, get small_model() { return t('settings.profileView.small'); }, get fallback_model() { return t('settings.profileView.fallback'); },
  get default_summary_model() { return t('settings.profileView.summaries'); }, get improvement_collector_model() { return t('settings.profileView.improvementAnalysis'); },
  get retrospective_model() { return t('settings.profileView.retrospective'); }, get advisor_model() { return t('settings.profileView.advisor'); }, get gatekeeper_model() { return t('settings.profileView.gatekeeper'); },
};
const slotWord = (slot: string): string => SLOT_WORDS[slot] ?? slot;
const isEditableSlotName = (name: string): name is EditableSlotName => (EDITABLE_SLOTS as readonly string[]).includes(name);
const isModelSlotName = (name: string): name is ModelSlotName => (MODEL_SLOT_NAMES as readonly string[]).includes(name);

/** The concrete model a value names: a slot resolves through the existing resolver, anything else stands as it is. */
function resolvedModel(value: string | null, view: TargetView): string | null {
  if (value === null || value === '') return null;
  if (isEditableSlotName(value)) return effectiveSlot(value, view.snapshot, view.pending).model;
  if (isModelSlotName(value)) return view.snapshot.slots.find((s) => s.slot === value)?.value ?? null;
  return value;
}

/**
 * PD-CONFIG-021: what a run profile leaves to the configuration and what a run under it would actually take there. The
 * resolution is the one a run reads (`underProfile`, `effectiveSlot`, `SLOT_STAND_INS`), never a list of its own.
 */
export function unsetInProfile(snapshot: ConfigSnapshot, pending: PendingSettings, agents: Fields): UnsetInProfile {
  const view = underProfile(snapshot, pending, agents);
  const personas = fields(agents['personas']);
  const statedModel = (role: string): boolean => text(fields(personas[role])['model']) !== null;
  const roles = view.snapshot.roles
    .filter((row) => !statedModel(row.role))
    .map((row): UnsetRunSetting => ({ id: row.role, name: row.role.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), model: resolvedModel(row.rawModel ?? row.effectiveModel, view) }));
  const slots = MODEL_SLOT_NAMES
    .filter((slot) => view.snapshot.slots.some((s) => s.slot === slot))
    .filter((slot) => !(typeof agents[slot] === 'string' && agents[slot].trim() !== ''))
    .map((slot): UnsetRunSetting => ({ id: slot, name: slotWord(slot), model: resolvedModel(slot, view) }));
  const breaker: UnsetRunSetting[] = [
    { id: 'circuit_breaker_model', name: t('settings.profileView.circuitBreaker'), model: resolvedModel(snapshot.circuitBreakerReview.model, view) },
    ...(snapshot.compressorModel === undefined ? [] : [{ id: 'compressor_model', name: t('settings.profileView.compressor'), model: resolvedModel(snapshot.compressorModel, view) }]),
  ];
  return { roles, slots, breaker };
}
