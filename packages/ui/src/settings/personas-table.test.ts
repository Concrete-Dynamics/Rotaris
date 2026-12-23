import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ConfigSnapshot, RoleView } from '@rotaris/contracts';
import { PersonasSettings, type ConfigSettingsProps } from './ConfigSettings.js';
import { applyChange, isDirty, pendingFrom, roleFieldChange, savePayload, scopeCellOf, type PendingSettings } from './config-state.js';
import { modelsSnapshot, ROLES } from './models-page.test-support.js';
import { personaGroups, personaModelPicker, personaOriginLine, personaPendingLines, personaReasoning } from './personas-table.js';

/**
 * PD-CONFIG-011 revision 2 §2: Settings › Personas groups the personas under Large, Medium, Small and Own model, names each
 * by its display name with its identifier beneath, says under each value where it comes from, offers Remove override at the
 * edit scope, and lets Intent Classifier state the slots it uses without a control (REQ-ORCH-009).
 *
 * The fixture (`models-page.test-support.ts`): Large `opus` (workspace), Medium `env-model` (global), Small `ds41`;
 * orchestrator and planner follow Large, tester Medium; architect (`opus`, workspace), librarian (`tiny`, workspace) and
 * coding-agent (`gpt-g`, global) name a model of their own; intent-classifier states `tiny` at the workspace.
 */
const outcome = async () => ({ ok: true as const });
function renderPersonas(snapshot: ConfigSnapshot = modelsSnapshot(), pending: PendingSettings = pendingFrom(snapshot)): string {
  const props: ConfigSettingsProps & { onOpenModels: () => void } = { snapshot, pending, dirty: false, loading: false, error: null, serviceAvailable: true, onChange: () => undefined, onSave: outcome, onDiscard: () => undefined, onSetField: outcome, onOpenModels: () => undefined };
  return renderToStaticMarkup(createElement(PersonasSettings, props));
}
const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
function groupsOf(html: string): readonly { readonly head: string; readonly rows: readonly string[] }[] {
  return [...html.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map((m) => ({
    head: text(/<th scope="rowgroup"[^>]*>([\s\S]*?)<\/th>/.exec(m[1]!)?.[1] ?? ''),
    rows: [...m[1]!.matchAll(/<tr data-persona="([^"]+)"/g)].map((r) => r[1]!),
  }));
}
const personaRow = (html: string, id: string): string => new RegExp(`<tr data-persona="${id}"[\\s\\S]*?</tr>`).exec(html)?.[0] ?? '';
const role = (id: string): RoleView => ROLES.find((r) => r.role === id)!;

describe('the personas grouped by what they follow (PD-CONFIG-011 revision 2 §2)', () => {
  it('rows group by rawModel ?? builtInDefault', () => {
    // A stated tier wins over the built-in one: verifier is built in under Medium and states Large.
    const verifier: RoleView = { ...role('tester'), role: 'verifier', rawModel: 'large_model', modelOrigin: 'workspace', inherited: false };
    const html = renderPersonas(modelsSnapshot({ roles: [...ROLES, verifier] }));
    expect(groupsOf(html)).toEqual([
      { head: 'Large opus 3 personas', rows: ['orchestrator', 'planner', 'verifier'] },
      { head: 'Medium env-model 1 persona', rows: ['tester'] },
      { head: 'Small ds41 1 persona', rows: ['intent-classifier'] },
      { head: 'Own model 3 personas', rows: ['architect', 'librarian', 'coding-agent'] },
    ]);
  });

  it('intent-classifier stands under Small with no control even when its model is set', () => {
    const row = personaRow(renderPersonas(), 'intent-classifier');
    expect(row).toContain('Intent Classifier');
    expect(row).toContain('Small, then Fallback, then Summaries');
    expect(row).toContain('No level requested');
    expect(row).toContain('aria-label="Open the model slots on Models"');
    expect(row).not.toContain('aria-label="Model for intent-classifier"');
    expect(row).not.toContain('<select');
    expect(row).not.toContain('Remove override');
  });

  it('a heading counts and filters', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    // By display name as well as by identifier.
    const byName = personaGroups(snapshot, saved, 'Coding');
    expect(byName.groups.map((g) => [g.name, g.count, g.rows.map((r) => r.role)])).toEqual([['Own model', '1 of 3 personas', ['coding-agent']]]);
    expect(byName.status).toBe('1 of 7 personas');
    expect(personaGroups(snapshot, saved, 'coding-agent').groups.map((g) => g.rows.map((r) => r.role))).toEqual([['coding-agent']]);
    expect(personaGroups(snapshot, saved, 'plan').groups.map((g) => [g.name, g.count])).toEqual([['Large', '1 of 2 personas']]);
    const none = personaGroups(snapshot, saved, 'zzz');
    expect(none.groups).toEqual([]);
    expect(none.status).toBe('No matching personas.');
    expect(personaGroups(snapshot, saved, '').status).toBe('');
  });

  it('the tool line only for a stated list', () => {
    const tester: RoleView = { ...role('tester'), tools: ['read_file', 'run_terminal'] };
    const html = renderPersonas(modelsSnapshot({ roles: [...ROLES.filter((r) => r.role !== 'tester'), tester] }));
    expect(personaRow(html, 'tester')).toContain('Tools: read_file, run_terminal');
    expect(personaRow(html, 'planner')).not.toContain('Tools:');
    // The name stands first, the identifier beside it in the mono face.
    expect(personaRow(html, 'tester')).toMatch(/<th scope="row"[^>]*>[\s\S]*>Tester<[\s\S]*class="mono[^"]*"[^>]*>tester</);
  });

  it('tier headings are rowgroup headers', () => {
    const html = renderPersonas();
    const table = /<table[^>]*id="persona-roles"[^>]*>[\s\S]*?<\/table>/.exec(html)?.[0] ?? '';
    expect(table).toMatch(/aria-label="Personas"/);
    expect([...table.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map((m) => m[1])).toEqual(['Persona', 'Model', 'Reasoning']);
    const bodies = [...table.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)];
    expect(bodies).toHaveLength(4);
    for (const body of bodies) expect(body[1]).toMatch(/^<tr[^>]*><th scope="rowgroup" colSpan="3"/i);
  });
});

describe('where a value comes from, and Remove override (PD-CONFIG-011 revision 2 §2)', () => {
  it('Remove override only at the edit scope', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    const html = renderPersonas(snapshot, saved);
    // Workspace is the edit scope: the workspace's own value offers it, a Global one does not.
    expect(personaRow(html, 'architect')).toContain('aria-label="Remove override: model of architect"');
    expect(text(personaRow(html, 'coding-agent'))).toContain('Global override');
    expect(personaRow(html, 'coding-agent')).not.toContain('Remove override');
    expect(personaRow(html, 'planner')).not.toContain('data-origin-line');
    expect(scopeCellOf(role('coding-agent'), saved, 'global').model.offerRemove).toBe(true);
    expect(scopeCellOf(role('architect'), saved, 'global').model.offerRemove).toBe(false);
    // The reasoning has its own, named by its field.
    const thinking: RoleView = { ...role('planner'), rawThinking: 'high', thinkingOrigin: 'workspace' };
    expect(renderPersonas(modelsSnapshot({ roles: [thinking] }))).toContain('aria-label="Remove override: reasoning of planner"');
    // Pressed, the removal is pending: the line keeps the origin it removes and offers no second removal.
    const removing = applyChange(saved, roleFieldChange(role('architect'), saved, 'workspace', 'model', null)!);
    const cell = scopeCellOf(role('architect'), removing, 'workspace').model;
    expect(cell).toMatchObject({ origin: 'workspace', offerRemove: false, atScope: null });
    const row = personaRow(renderPersonas(snapshot, removing), 'architect');
    expect(row).toMatch(/data-origin-line="model"[^>]*>[\s\S]*?Workspace override/);
    expect(row).not.toContain('aria-label="Remove override: model of architect"');
    expect(text(row)).toContain('Not saved · Workspace: unset · Fallback not previewed');
    expect(savePayload(saved, removing).roles).toEqual({ architect: { workspace: { unsetModel: true } } });
  });

  it('a Global-origin unset previews the built-in tier', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    const coding = role('coding-agent');
    expect(personaModelPicker(coding, snapshot, saved, 'global').options[0]).toMatchObject({ value: '', label: 'Unset (Large tier)' });
    const unset = applyChange(saved, roleFieldChange(coding, saved, 'global', 'model', null)!);
    expect(personaPendingLines(coding, 'model', unset, 'global').map((l) => l.text)).toEqual(['Not saved · Global: unset · falls back to Large tier']);
    // At the workspace's own origin a Global value may stand beneath: not previewed.
    expect(personaModelPicker(role('librarian'), snapshot, saved, 'workspace').options[0]).toMatchObject({ value: '', label: 'Unset (fallback not previewed)' });
  });

  it('Moves to Large after Save stays in the saved group', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    const moved = applyChange(saved, roleFieldChange(role('tester'), saved, 'workspace', 'model', 'large_model')!);
    expect(personaPendingLines(role('tester'), 'model', moved, 'workspace')).toEqual([{ scope: 'workspace', text: 'Not saved · Workspace · Moves to Large after Save', undo: 'Undo the Workspace change of tester’s model' }]);
    const html = renderPersonas(snapshot, moved);
    expect(groupsOf(html).find((g) => g.rows.includes('tester'))?.head).toMatch(/^Medium/);
    expect(personaRow(html, 'tester')).toContain('aria-label="Undo the Workspace change of tester’s model"');
    expect(personaRow(html, 'tester')).toMatch(/aria-label="Model for tester"[^>]*>[\s\S]*?>Large tier</);
    // Seen from the other scope, the line names the value.
    expect(personaPendingLines(role('tester'), 'model', moved, 'global').map((l) => l.text)).toEqual(['Not saved · Workspace: Large tier · Moves to Large after Save']);
  });

  it('the money-slider foot follows the pending outcome', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    expect(personaModelPicker(role('tester'), snapshot, saved, 'workspace').foot).toBe('Choosing a tier or a model here stops the money slider changing this persona’s model.');
    expect(personaModelPicker(role('architect'), snapshot, saved, 'workspace').foot).toBe('Set here, so the money slider leaves this model alone.');
    const unset = applyChange(saved, roleFieldChange(role('architect'), saved, 'workspace', 'model', null)!);
    expect(personaModelPicker(role('architect'), snapshot, unset, 'workspace').foot).toBeNull();
    const picked = applyChange(saved, roleFieldChange(role('tester'), saved, 'workspace', 'model', 'large_model')!);
    expect(personaModelPicker(role('tester'), snapshot, picked, 'workspace').foot).toBe('Set here, so the money slider leaves this model alone.');
  });

  it('the picker offers Inherited with its tier, then the three tiers with their models, then the specific models', () => {
    const snapshot = modelsSnapshot();
    const picker = personaModelPicker(role('tester'), snapshot, pendingFrom(snapshot), 'workspace');
    expect(picker.value).toBe('');
    expect(picker.options.slice(0, 4)).toEqual([
      { value: '', label: 'Inherited (Medium tier)', group: 'Tiers', hint: 'env-model' },
      { value: 'large_model', label: 'Large tier', group: 'Tiers', hint: 'opus' },
      { value: 'medium_model', label: 'Medium tier', group: 'Tiers', hint: 'env-model' },
      { value: 'small_model', label: 'Small tier', group: 'Tiers', hint: 'ds41' },
    ]);
    expect(picker.options.slice(4).map((o) => [o.value, o.group])).toEqual(snapshot.models.map((m) => [m, 'Specific model']));
  });

  it('the closed trigger reads Inherited or Unset, the entry keeping its words in the list and the tooltip', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    expect(personaModelPicker(role('tester'), snapshot, saved, 'workspace').closed).toBe('Inherited');
    const row = personaRow(renderPersonas(snapshot, saved), 'tester');
    expect(row).toMatch(/<button[^>]*aria-label="Model for tester"[^>]*title="Inherited \(Medium tier\)"[^>]*>[\s\S]*?<span class="chip-menu__value">Inherited<\/span>/);
    // A pending unset at the value's own scope reads Unset.
    const unset = applyChange(saved, roleFieldChange(role('architect'), saved, 'workspace', 'model', null)!);
    expect(personaModelPicker(role('architect'), snapshot, unset, 'workspace').closed).toBe('Unset');
    expect(personaRow(renderPersonas(snapshot, unset), 'architect')).toMatch(/title="Unset \(fallback not previewed\)"[\s\S]*?<span class="chip-menu__value">Unset<\/span>/);
    // A value another scope states, a tier and a model keep their own words.
    expect(personaModelPicker(role('coding-agent'), snapshot, saved, 'workspace').closed).toBeNull();
    expect(personaModelPicker(role('architect'), snapshot, saved, 'workspace').closed).toBeNull();
  });

  it('the identifier stands beside the name only where it differs from it', () => {
    const captain: RoleView = { ...role('tester'), role: 'release-captain' };
    const html = renderPersonas(modelsSnapshot({ roles: [...ROLES, captain] }));
    expect(personaRow(html, 'release-captain')).not.toContain('settings__slot-key');
    expect(personaRow(html, 'release-captain')).toContain('<span class="settings__slot-label">release-captain</span>');
    expect(personaRow(html, 'tester')).toContain('<span class="mono settings__slot-key">tester</span>');
  });

  it('the reasoning lists the levels of the tier’s model as Save would leave it', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    // Medium is env-model; an unsaved pick on Models moves it to opus, whose levels the tester's reasoning then lists.
    const levels = (pending: PendingSettings) => personaReasoning(role('tester'), snapshot, pending, 'workspace').options.map((o) => o.value);
    const moved = applyChange(saved, { kind: 'slot', slot: 'medium_model', value: 'opus' });
    expect(levels(moved)).toEqual(['default', 'provider_default', ...(snapshot.modelReasoning['opus'] ?? [])]);
    expect(levels(saved)).toEqual(['default', 'provider_default', ...(snapshot.modelReasoning['env-model'] ?? [])]);
  });
});

describe('the controls read the edit scope, and an edit undone leaves no trace (PD-CONFIG-011 revision 2 §2)', () => {
  it('the controls read the value of the scope being edited', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    // At its own scope the stored value; at the other, what that scope states — named, never shown as this scope's.
    expect(personaModelPicker(role('architect'), snapshot, saved, 'workspace').value).toBe('opus');
    const fromWorkspace = personaModelPicker(role('architect'), snapshot, saved, 'global');
    expect(fromWorkspace.value).toBe('');
    expect(fromWorkspace.options[0]).toMatchObject({ value: '', label: 'From Workspace: opus' });
    const fromGlobal = personaModelPicker(role('coding-agent'), snapshot, saved, 'workspace');
    expect(fromGlobal.value).toBe('');
    expect(fromGlobal.options[0]).toMatchObject({ value: '', label: 'From Global: gpt-g' });
    const thinking: RoleView = { ...role('planner'), rawThinking: 'high', thinkingOrigin: 'global' };
    expect(personaReasoning(thinking, snapshot, saved, 'global').value).toBe('high');
    const reasoning = personaReasoning(thinking, snapshot, saved, 'workspace');
    expect(reasoning.value).toBe('');
    expect(reasoning.options[0]).toEqual({ value: '', label: 'From Global: High' });
  });

  it('undoing the only pending field leaves the form clean', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    const tester = role('tester');
    let pending = applyChange(saved, roleFieldChange(tester, saved, 'workspace', 'model', 'large_model')!);
    pending = applyChange(pending, roleFieldChange(tester, pending, 'workspace', 'thinking', 'high')!);
    // One field undone: the other stays.
    const one = applyChange(pending, { kind: 'role', role: 'tester', scope: 'workspace', undo: 'model' });
    expect(savePayload(saved, one).roles).toEqual({ tester: { workspace: { thinking: 'high' } } });
    const both = applyChange(one, { kind: 'role', role: 'tester', scope: 'workspace', undo: 'thinking' });
    expect(both.roles).toEqual({});
    expect(isDirty(saved, both)).toBe(false);
    // Choosing the stored value again is the same undo.
    const architect = role('architect');
    const moved = applyChange(saved, roleFieldChange(architect, saved, 'workspace', 'model', 'large_model')!);
    expect(roleFieldChange(architect, moved, 'workspace', 'model', 'opus')).toEqual({ kind: 'role', role: 'architect', scope: 'workspace', undo: 'model' });
  });

  it('choosing Inherited where nothing is stored records nothing', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    const tester = role('tester');
    expect(roleFieldChange(tester, saved, 'workspace', 'model', undefined)).toBeNull();
    const picked = applyChange(saved, roleFieldChange(tester, saved, 'workspace', 'model', 'small_model')!);
    const back = applyChange(picked, roleFieldChange(tester, picked, 'workspace', 'model', undefined)!);
    expect(isDirty(saved, back)).toBe(false);
    // Default (inherit) where no layer states a level is the same.
    const high = applyChange(saved, roleFieldChange(tester, saved, 'workspace', 'thinking', 'high')!);
    expect(isDirty(saved, applyChange(high, roleFieldChange(tester, high, 'workspace', 'thinking', 'default')!))).toBe(false);
    // A Global value stays where it is when the workspace goes back to it.
    expect(personaOriginLine(role('coding-agent'), 'model', snapshot, saved, 'workspace')).toEqual({ origin: 'global', words: 'Global override', remove: null });
  });

  it('a concrete value that is a tier’s model says so while nothing is pending', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    expect(personaOriginLine(role('architect'), 'model', snapshot, saved, 'workspace')?.words).toBe('Workspace override · same model as Large today');
    const thinking = applyChange(saved, roleFieldChange(role('architect'), saved, 'workspace', 'thinking', 'high')!);
    expect(personaOriginLine(role('architect'), 'model', snapshot, thinking, 'workspace')?.words).toBe('Workspace override');
  });
});
