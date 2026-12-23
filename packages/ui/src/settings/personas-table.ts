import type { ConfigSnapshot, RoleView } from '@rotaris/contracts';
import type { SearchableOption } from '../design-system/searchable-select.js';
import { effectiveSlot, offeredForModel, PERSONA_TIERS, personaGroupOf, reasoningModelKey, roleReasoningOptions, scopeCellOf, type PendingSettings, type PersonaTier, type ScopeField } from './config-state.js';
import { SLOT_LABELS } from './model-uses.js';
import { roleDisplayName } from './persona-names.js';

/**
 * PD-CONFIG-011 revision 2 §2: Settings › Personas grouped by what a persona follows — the groups and their headings, the
 * model picker with the tiers first, and the lines under a value that say where it comes from and what a pending change does.
 */
type EditScope = 'workspace' | 'global';
export const SCOPE_WORDS = { workspace: 'Workspace', global: 'Global' } as const;
export const LEVEL_LABELS: Readonly<Record<string, string>> = { auto: 'Auto (stored)', low: 'Low', medium: 'Medium', high: 'High', max: 'Max', default: 'Default (inherit)', provider_default: 'Provider default' };

const isTier = (value: string | null): value is PersonaTier => (PERSONA_TIERS as readonly (string | null)[]).includes(value);
const tierWords = (tier: PersonaTier): string => `${SLOT_LABELS[tier]} tier`;
/** A model value in words: a tier by its name, a model by its identifier. */
export const modelWords = (value: string): string => (isTier(value) ? tierWords(value) : value);
export const groupName = (tier: PersonaTier | null): string => (tier === null ? 'Own model' : SLOT_LABELS[tier]);
const personas = (n: number): string => (n === 1 ? '1 persona' : `${n} personas`);

export interface PersonaGroup {
  readonly tier: PersonaTier | null;
  readonly name: string;
  /** The tier's model as Save would leave it; null for Own model. */
  readonly model: string | null;
  readonly count: string;
  readonly rows: readonly RoleView[];
}

/**
 * The personas under Large, Medium, Small and Own model, grouped by the saved values until Save, filtered by display name or
 * identifier; a group with no row to show is left out. The heading counts its personas, or the shown ones of them.
 */
export function personaGroups(snapshot: ConfigSnapshot, pending: PendingSettings, query: string): { readonly groups: readonly PersonaGroup[]; readonly status: string } {
  const term = query.trim().toLowerCase();
  const matches = (r: RoleView) => term === '' || r.role.toLowerCase().includes(term) || roleDisplayName(r.role).toLowerCase().includes(term);
  let shown = 0;
  const groups = [...PERSONA_TIERS, null].flatMap((tier): PersonaGroup[] => {
    const members = snapshot.roles.filter((r) => personaGroupOf(r) === tier);
    const rows = members.filter(matches);
    if (rows.length === 0) return [];
    shown += rows.length;
    const count = term === '' ? personas(members.length) : `${rows.length} of ${personas(members.length)}`;
    return [{ tier, name: groupName(tier), model: tier === null ? null : effectiveSlot(tier, snapshot, pending).model, count, rows }];
  });
  const status = term === '' ? '' : shown === 0 ? 'No matching personas.' : `${shown} of ${personas(snapshot.roles.length)}`;
  return { groups, status };
}

/** What a row's saved value leaves after Save, given the pending edits at both scopes; `known` false where a removal reveals a layer the snapshot does not report. */
export function afterSave(row: RoleView, cell: ScopeField): { readonly value: string | null; readonly from: ScopeField['origin']; readonly known: boolean } {
  let after: { value: string | null; from: ScopeField['origin']; known: boolean } = { value: cell.saved, from: cell.origin, known: true };
  if (Object.hasOwn(cell.pending, 'workspace')) {
    const ws = cell.pending.workspace ?? null;
    if (ws !== null) after = { value: ws, from: 'workspace', known: true };
    else if (after.from === 'workspace') after = { value: null, from: 'default', known: false };
  }
  if (Object.hasOwn(cell.pending, 'global') && after.from !== 'workspace') {
    const g = cell.pending.global ?? null;
    if (g !== null) after = { value: g, from: 'global', known: true };
    else if (after.from === 'global') after = { value: null, from: 'default', known: isTier(row.builtInDefault) };
  }
  return after;
}

export const SET_FOOT = 'Set here, so the money slider leaves this model alone.';
export const UNSET_FOOT = 'Choosing a tier or a model here stops the money slider changing this persona’s model.';

export interface PersonaPicker {
  readonly value: string;
  readonly options: readonly SearchableOption[];
  /** What the first entry (`''`) does when chosen: removes the override here, or goes back to what this scope stores. */
  readonly first: 'unset' | 'back';
  readonly foot: string | null;
  /** The closed trigger's word where the first entry is shown: Inherited or Unset; null where it shows the entry's own words. */
  readonly closed: string | null;
}

/**
 * The model picker at the edit scope: first Inherited (with its tier) where no layer states the model, Unset at the value's
 * origin, or the value another scope states; then the three tiers, each with its model; then every specific model.
 */
export function personaModelPicker(row: RoleView, snapshot: ConfigSnapshot, pending: PendingSettings, scope: EditScope): PersonaPicker {
  const cell = scopeCellOf(row, pending, scope).model;
  const value = cell.atScope ?? '';
  const builtIn = isTier(row.builtInDefault) ? row.builtInDefault : null;
  const unset = cell.origin === scope || cell.atScope === null;
  const firstLabel = unset
    ? `Unset (${scope === 'global' && cell.origin === 'global' && builtIn !== null ? tierWords(builtIn) : 'fallback not previewed'})`
    : cell.origin === 'workspace' || cell.origin === 'global'
      ? `From ${SCOPE_WORDS[cell.origin]}: ${cell.saved === null ? 'no model' : modelWords(cell.saved)}`
      : builtIn !== null ? `Inherited (${tierWords(builtIn)})` : 'Inherited';
  const firstHint = !unset && cell.origin === 'default' && builtIn !== null ? effectiveSlot(builtIn, snapshot, pending).model : null;
  const models = snapshot.models.filter((m) => !isTier(m));
  const own = value !== '' && !isTier(value) && !models.includes(value) ? [value, ...models] : models;
  const options: SearchableOption[] = [
    { value: '', label: firstLabel, group: 'Tiers', ...(firstHint === null ? {} : { hint: firstHint }) },
    ...PERSONA_TIERS.map((tier) => ({ value: tier, label: tierWords(tier), group: 'Tiers', ...(effectiveSlot(tier, snapshot, pending).model === null ? {} : { hint: effectiveSlot(tier, snapshot, pending).model! }) })),
    ...own.map((m) => ({ value: m, label: m, group: 'Specific model' })),
  ];
  // The money slider moves only the model no layer states (`money-slider.ts`); a pending choice decides what Save leaves.
  const stated = Object.values(cell.pending).some((v) => v !== null) || ((cell.origin === 'workspace' || cell.origin === 'global') && cell.pending[cell.origin] !== null);
  const foot = cell.atScope === null ? null : stated ? SET_FOOT : UNSET_FOOT;
  // PD-CONFIG-011: closed, the trigger says Inherited or Unset; the entry's whole words stay in the list and the tooltip.
  const closed = value !== '' ? null : unset ? 'Unset' : cell.origin === 'workspace' || cell.origin === 'global' ? null : 'Inherited';
  return { value, options, first: unset ? 'unset' : 'back', foot, closed };
}

/** The reasoning select at the edit scope: the value another scope states first where this one states none, then REQ-CONFIG-340's list. */
export function personaReasoning(row: RoleView, snapshot: ConfigSnapshot, pending: PendingSettings, scope: EditScope): { readonly value: string; readonly options: readonly { readonly value: string; readonly label: string }[] } {
  const cell = scopeCellOf(row, pending, scope).reasoning;
  const value = cell.atScope === null ? 'default' : cell.atScope ?? (cell.origin === 'default' ? 'default' : '');
  // REQ-CONFIG-340: the levels of the model the row shows, resolved through the slot map first.
  // A tier reads its model as Save would leave it, so an unsaved pick on Models moves the levels with it.
  const model = personaModelPicker(row, snapshot, pending, scope).value;
  const tier = model === '' ? personaGroupOf(row) : isTier(model) ? model : null;
  const key = tier !== null ? effectiveSlot(tier, snapshot, pending).model : reasoningModelKey(snapshot, model === '' ? row.effectiveModel : model);
  const levels = roleReasoningOptions(offeredForModel(snapshot, key), value === '' ? 'default' : value);
  const from = value === '' && (cell.origin === 'workspace' || cell.origin === 'global') ? [{ value: '', label: `From ${SCOPE_WORDS[cell.origin]}: ${LEVEL_LABELS[cell.saved ?? ''] ?? cell.saved ?? 'none'}` }] : [];
  return { value, options: [...from, ...levels.map((l) => ({ value: l, label: LEVEL_LABELS[l] ?? l }))] };
}

/** The origin line under a value: where it comes from, Remove override at the edit scope, and the tier whose model a concrete value matches. */
export function personaOriginLine(row: RoleView, field: 'model' | 'thinking', snapshot: ConfigSnapshot, pending: PendingSettings, scope: EditScope): { readonly origin: EditScope; readonly words: string; readonly remove: string | null } | null {
  const cell = scopeCellOf(row, pending, scope)[field === 'model' ? 'model' : 'reasoning'];
  if (cell.origin !== 'workspace' && cell.origin !== 'global') return null;
  const same = field === 'model' && cell.saved !== null && !isTier(cell.saved) && pending.roles[row.role] === undefined
    ? PERSONA_TIERS.find((tier) => effectiveSlot(tier, snapshot, pending).model === cell.saved) : undefined;
  return { origin: cell.origin, words: `${SCOPE_WORDS[cell.origin]} override${same === undefined ? '' : ` · same model as ${SLOT_LABELS[same]} today`}`, remove: cell.offerRemove ? cell.removeLabel : null };
}

/** A pending change under a value, one per scope that holds one: where it lands, what it does, and its Undo's name. */
export function personaPendingLines(row: RoleView, field: 'model' | 'thinking', pending: PendingSettings, scope: EditScope): readonly { readonly scope: EditScope; readonly text: string; readonly undo: string }[] {
  const cell = scopeCellOf(row, pending, scope)[field === 'model' ? 'model' : 'reasoning'];
  const after = field === 'model' ? afterSave(row, cell) : null;
  return (['workspace', 'global'] as const).filter((s) => Object.hasOwn(cell.pending, s)).map((s) => {
    const value = cell.pending[s] ?? null;
    let note: string;
    if (value === null) {
      note = field === 'model' && s === 'global' && cell.origin === 'global' && isTier(row.builtInDefault) ? `: unset · falls back to ${tierWords(row.builtInDefault)}` : ': unset · Fallback not previewed';
    } else {
      const moves = after !== null && after.known && after.from === s && personaGroupOf(row, after.value) !== personaGroupOf(row) ? ` · Moves to ${groupName(personaGroupOf(row, after.value))} after Save` : '';
      note = `${s === scope ? '' : `: ${field === 'model' ? modelWords(value) : LEVEL_LABELS[value] ?? value}`}${moves}`;
    }
    return { scope: s, text: `Not saved · ${SCOPE_WORDS[s]}${note}`, undo: `Undo the ${SCOPE_WORDS[s]} change of ${row.role}’s ${field === 'model' ? 'model' : 'reasoning'}` };
  });
}
