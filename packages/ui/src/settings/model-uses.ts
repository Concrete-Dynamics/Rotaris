import { t } from '@rotaris/i18n';
import { EDITABLE_SLOTS, type ConfigSnapshot, type EditableSlotName, type ProviderRow, type RoleView } from '@rotaris/contracts';
import { effectiveSlot, INTENT_CLASSIFIER, personaGroupOf as tierOf, type PendingSettings } from './config-state.js';
import { roleDisplayName } from './persona-names.js';

/** PD-CONFIG-020 clause 1: each editable slot named by its job; the key stays beside it in the mono face. */
export const SLOT_LABELS: Readonly<Record<EditableSlotName, string>> = {
  get large_model() { return t('settings.modelUses.large'); }, get medium_model() { return t('common.medium'); }, get small_model() { return t('settings.modelUses.small'); }, get fallback_model() { return t('settings.modelUses.fallback'); }, get default_summary_model() { return t('settings.modelUses.summaries'); },
  get improvement_collector_model() { return t('settings.modelUses.improvementAnalysis'); }, get retrospective_model() { return t('settings.modelUses.retrospective'); }, get advisor_model() { return t('settings.modelUses.advisor'); },
};

const isEditableSlot = (name: string | null): name is EditableSlotName => name !== null && (EDITABLE_SLOTS as readonly string[]).includes(name);

/** PD-CONFIG-020 clause 1: the personas that follow a tier, Intent Classifier excluded, in the configuration's order. */
export function tierPersonas(snapshot: ConfigSnapshot, tier: EditableSlotName): readonly RoleView[] {
  return snapshot.roles.filter((r) => r.role !== INTENT_CLASSIFIER && tierOf(r) === tier);
}

const personaCount = (n: number): string => (n === 0 ? t('settings.modelUses.noPersona') : n === 1 ? t('settings.modelUses.m1Persona') : t('settings.modelUses.personas', { n }));

/** PD-CONFIG-020 clause 1: what a slot is for, from the settings that decide when a background slot runs. */
export function slotPurpose(slot: EditableSlotName, snapshot: ConfigSnapshot): string {
  switch (slot) {
    case 'large_model':
    case 'medium_model': return t('settings.modelUses.usedBy', { personaCount: personaCount(tierPersonas(snapshot, slot).length) });
    case 'small_model': return t('settings.modelUses.classifiesTasksUsedBy', { personaCount: personaCount(tierPersonas(snapshot, slot).length) });
    case 'fallback_model': return t('settings.modelUses.whenAModelDoesNotAnswer');
    case 'default_summary_model': return t('settings.modelUses.helperAgentsReports');
    case 'improvement_collector_model': return snapshot.runtime.improvement_collector_enabled ? t('settings.modelUses.afterEachRun') : t('settings.modelUses.offSwitchOnUnderReview');
    case 'retrospective_model': return t('settings.modelUses.learnsFromPastSessions');
    case 'advisor_model': return snapshot.advisor.enabled && snapshot.advisor.max_uses > 0 ? t('settings.modelUses.onRequestUpToPerAgent', { max_uses: snapshot.advisor.max_uses }) : t('settings.modelUses.offSwitchOnUnderRuns');
  }
}

/** The sentence a background slot's explanation carries, each checked against the pass that reads the slot. */
export const SLOT_DETAILS: Readonly<Partial<Record<EditableSlotName, string>>> = {
  get small_model() { return t('settings.modelUses.intentClassificationTriesSmallFirstThen'); },
  // The engine's fallback: a model silent past its response timeout (`run/ladder.ts`), a helper agent's hard timeout
  // (`children/orchestration.ts`), a session's first sign-in failure. Other failures retry, condense, wait or switch.
  get fallback_model() { return t('settings.modelUses.alsoWhenAHelperAgentTimes'); },
  get default_summary_model() { return t('settings.modelUses.writesTheReportAHelperAgent'); },
  get improvement_collector_model() { return t('settings.modelUses.looksForImprovementsAfterARun'); },
  get retrospective_model() { return t('settings.modelUses.readsPastSessionsAndProposesWhat'); },
  get advisor_model() { return t('settings.modelUses.answersAnAgentThatAsksFor'); },
};

/** A persona's model as Save would leave it: a tier or another slot through `effectiveSlot`, else the model it names. */
function modelOfRole(role: RoleView, snapshot: ConfigSnapshot, pending: PendingSettings): string | null {
  const stated = role.rawModel ?? role.builtInDefault ?? role.effectiveModel;
  return isEditableSlot(stated) ? effectiveSlot(stated, snapshot, pending).model : stated;
}

export interface PersonaName { readonly id: string; readonly name: string }
/** PD-CONFIG-002 revision 2: what one provider is used for — the entry role it is required for, the slots, the personas of their own model. */
export interface ProviderUse {
  readonly entry: PersonaName | null;
  readonly slots: readonly string[];
  readonly personas: readonly PersonaName[];
  /** PD-CONFIG-021: the run profiles, or the Standard settings, that use a provider the page's editing target does not. */
  readonly others?: readonly string[] | undefined;
}

/**
 * PD-CONFIG-002 revision 2: each provider a configured model names as its sign-in provider (`modelProviders`), and what
 * uses it — the default persona's model (the launch check's `entryAuthProvider`), the slots in table order, then the
 * personas with a model of their own by id. A model that signs in with an environment key names no provider.
 */
export function providerUses(snapshot: ConfigSnapshot, pending: PendingSettings): Readonly<Record<string, ProviderUse>> {
  const out: Record<string, { entry: PersonaName | null; slots: string[]; personas: PersonaName[] }> = {};
  const of = (model: string | null) => {
    const provider = model === null ? null : snapshot.modelProviders[model] ?? null;
    if (provider === null) return null;
    return (out[provider] ??= { entry: null, slots: [], personas: [] });
  };
  const entry = snapshot.roles.find((r) => r.role === snapshot.defaultPersona);
  const entryUse = entry === undefined ? null : of(modelOfRole(entry, snapshot, pending));
  if (entry !== undefined && entryUse !== null) entryUse.entry = { id: entry.role, name: roleDisplayName(entry.role) };
  for (const slot of EDITABLE_SLOTS) of(effectiveSlot(slot, snapshot, pending).model)?.slots.push(SLOT_LABELS[slot]);
  const own = snapshot.roles.filter((r) => r.role !== INTENT_CLASSIFIER && r.role !== snapshot.defaultPersona && tierOf(r) === null);
  for (const r of [...own].sort((a, b) => byId(a.role, b.role))) of(modelOfRole(r, snapshot, pending))?.personas.push({ id: r.role, name: roleDisplayName(r.role) });
  return out;
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** PD-CONFIG-002 revision 2: the used providers, the entry role's first, then by the number of slots and personas, then by id. */
export function providerOrder(uses: Readonly<Record<string, ProviderUse>>): readonly string[] {
  const count = (id: string) => uses[id]!.slots.length + uses[id]!.personas.length;
  return Object.keys(uses).sort((a, b) => Number(uses[b]!.entry !== null) - Number(uses[a]!.entry !== null) || count(b) - count(a) || byId(a, b));
}

export type SlotRepair =
  | { readonly kind: 'no-provider' }
  | { readonly kind: 'unauthenticated' | 'error' | 'checking'; readonly row: ProviderRow };

/**
 * PD-CONFIG-020 clause 4: the repair under a slot's model, from its provider row's health. A model no configured entry
 * names, or one naming a provider the list does not hold, has no provider; a model naming none (an environment key), a
 * row not checked, a healthy one, and a list not yet read draw nothing.
 */
export function slotRepair(model: string | null, snapshot: ConfigSnapshot, rows: readonly ProviderRow[] | null): SlotRepair | null {
  if (model === null) return null;
  if (!Object.hasOwn(snapshot.modelProviders, model)) return { kind: 'no-provider' };
  const provider = snapshot.modelProviders[model] ?? null;
  if (provider === null || rows === null) return null;
  const row = rows.find((r) => r.id === provider);
  if (row === undefined) return { kind: 'no-provider' };
  const state = row.health?.state;
  return state === 'unauthenticated' || state === 'error' || state === 'checking' ? { kind: state, row } : null;
}
