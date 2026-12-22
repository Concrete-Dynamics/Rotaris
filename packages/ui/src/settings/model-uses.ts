import { EDITABLE_SLOTS, type ConfigSnapshot, type EditableSlotName, type ProviderRow, type RoleView } from '@rotaris/contracts';
import { effectiveSlot, type PendingSettings } from './config-state.js';
import { roleDisplayName } from './persona-names.js';

/** PD-CONFIG-020 clause 1: each editable slot named by its job; the key stays beside it in the mono face. */
export const SLOT_LABELS: Readonly<Record<EditableSlotName, string>> = {
  large_model: 'Large', medium_model: 'Medium', small_model: 'Small', fallback_model: 'Fallback', default_summary_model: 'Summaries',
  improvement_collector_model: 'Improvement analysis', retrospective_model: 'Retrospective', advisor_model: 'Advisor',
};

const TIERS: readonly string[] = ['large_model', 'medium_model', 'small_model'] satisfies readonly EditableSlotName[];

/** REQ-ORCH-009: Intent Classifier sorts tasks on Small, then Fallback, then Summaries; its own model is never read. */
const INTENT_CLASSIFIER = 'intent-classifier';

const isEditableSlot = (name: string | null): name is EditableSlotName => name !== null && (EDITABLE_SLOTS as readonly string[]).includes(name);

/** The tier a persona follows — its stated model, else its built-in one — or null for a model of its own (the money slider's rule). */
function tierOf(role: RoleView): EditableSlotName | null {
  const stated = role.rawModel ?? role.builtInDefault;
  return stated !== null && TIERS.includes(stated) && isEditableSlot(stated) ? stated : null;
}

/** PD-CONFIG-020 clause 1: the personas that follow a tier, Intent Classifier excluded, in the configuration's order. */
export function tierPersonas(snapshot: ConfigSnapshot, tier: EditableSlotName): readonly RoleView[] {
  return snapshot.roles.filter((r) => r.role !== INTENT_CLASSIFIER && tierOf(r) === tier);
}

const personaCount = (n: number): string => (n === 0 ? 'no persona' : n === 1 ? '1 persona' : `${n} personas`);

/** PD-CONFIG-020 clause 1: what a slot is for, from the settings that decide when a background slot runs. */
export function slotPurpose(slot: EditableSlotName, snapshot: ConfigSnapshot): string {
  switch (slot) {
    case 'large_model':
    case 'medium_model': return `Used by ${personaCount(tierPersonas(snapshot, slot).length)}`;
    case 'small_model': return `Classifies tasks · used by ${personaCount(tierPersonas(snapshot, slot).length)}`;
    case 'fallback_model': return 'When a model fails';
    case 'default_summary_model': return 'Helper agents’ reports';
    case 'improvement_collector_model': return snapshot.runtime.improvement_collector_enabled ? 'After each run' : 'Off · switch on under Review';
    case 'retrospective_model': return 'Learns from past sessions';
    case 'advisor_model': return snapshot.advisor.enabled && snapshot.advisor.max_uses > 0 ? `On request, up to ${snapshot.advisor.max_uses} per agent` : 'Off · switch on under Runs';
  }
}

/** The sentence a background slot's explanation carries, each checked against the pass that reads the slot. */
export const SLOT_DETAILS: Readonly<Partial<Record<EditableSlotName, string>>> = {
  small_model: 'Intent classification tries Small first, then Fallback, then Summaries.',
  fallback_model: 'Takes over when a model fails or stops answering.',
  default_summary_model: 'Writes the report a helper agent hands back.',
  improvement_collector_model: 'Looks for improvements after a run ends.',
  retrospective_model: 'Reads past sessions and proposes what to teach Rotaris.',
  advisor_model: 'Answers an agent that asks for a second opinion.',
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
