import { describe, expect, it } from 'vitest';
import { applyChange, pendingFrom } from './config-state.js';
import { health, modelsSnapshot, PROVIDER_ROWS, providerRow, providersProps, renderModels, slotCells, slotRow } from './models-page.test-support.js';

/**
 * PD-CONFIG-020: Settings › Models names each slot by its job in two groups, shows what a slot no layer states inherits,
 * offers Remove override where the workspace states the slot, and states under the model the repair its provider needs.
 */
describe('the model slots by their job (PD-CONFIG-020 clause 1)', () => {
  it('two rowgroups with th scope=rowgroup', () => {
    const html = renderModels();
    const table = /<table[^>]*aria-label="Model slots"[^>]*>[\s\S]*?<\/table>/.exec(html)?.[0] ?? '';
    expect([...table.matchAll(/<tbody>/g)]).toHaveLength(2);
    expect(table).toMatch(/<tbody><tr[^>]*><th scope="rowgroup" colSpan="3"[^>]*>Persona tiers<\/th><\/tr><tr data-slot="large_model"/i);
    expect(table).toMatch(/<tbody><tr[^>]*><th scope="rowgroup" colSpan="3"[^>]*>Background work<\/th><\/tr><tr data-slot="fallback_model"/i);
    expect([...table.matchAll(/<tr data-slot="([^"]+)"/g)].map((m) => m[1])).toEqual(['large_model', 'medium_model', 'small_model', 'fallback_model', 'default_summary_model', 'improvement_collector_model', 'retrospective_model', 'advisor_model']);
  });

  it('a row shows name, mono key and purpose', () => {
    const html = renderModels();
    const large = slotRow(html, 'large_model');
    expect(large).toMatch(/<th scope="row"[^>]*>[\s\S]*>Large<[\s\S]*class="[^"]*\bmono\b[^"]*"[^>]*>large_model</);
    // Orchestrator and Planner follow Large; Architect and Coding Agent name a model of their own.
    expect(large).toContain('Used by 2 personas');
    expect(large).toMatch(/Orchestrator[\s\S]*>orchestrator<[\s\S]*Planner[\s\S]*>planner</);
    expect(slotRow(html, 'medium_model')).toContain('Used by 1 persona<');
    // Intent Classifier's own model is never read, and it is counted under no tier.
    const small = slotRow(html, 'small_model');
    expect(small).toContain('Classifies tasks · used by no persona');
    expect(small).toContain('Intent classification tries Small first, then Fallback, then Summaries.');
    // The fallback takes over when a model does not answer in time, a helper agent times out, or a sign-in fails
    // (engine `run/ladder.ts`, `children/orchestration.ts`, `sessions.ts` `restartOnFallback`) — not on every failure.
    expect(slotRow(html, 'fallback_model')).toContain('When a model does not answer');
    expect(slotRow(html, 'fallback_model')).toContain('Also when a helper agent times out or a sign-in fails.');
    expect(html).not.toContain('When a model fails');
    expect(slotRow(html, 'default_summary_model')).toContain('Helper agents’ reports');
    expect(slotRow(html, 'improvement_collector_model')).toContain('After each run');
    expect(slotRow(html, 'retrospective_model')).toContain('Learns from past sessions');
    // The accessible names four proofs and tests bind stay the key's.
    expect(large).toContain('aria-label="Model for large_model"');
    expect(large).toContain('aria-label="Reasoning strength for large_model"');
    // The picker cuts a long model short on one line, so its accessible name carries the whole identifier after the label.
    const id = /<button[^>]*\bid="([^"]+)"[^>]*aria-label="Model for large_model"/.exec(large)?.[1] ?? '';
    expect(large).toContain(`aria-labelledby="${id} ${id}-value"`);
    expect(large).toContain(`<span class="chip-menu__value" id="${id}-value">opus</span>`);
  });

  it('the slot cell draws two lines, the name with its key and the purpose; the origin line stands under the picker', () => {
    const html = renderModels();
    for (const key of ['large_model', 'medium_model', 'fallback_model', 'improvement_collector_model', 'retrospective_model', 'advisor_model']) {
      const { slot, model } = slotCells(slotRow(html, key));
      // The explanation stays in the slot cell, drawn only while the page explains (`settings__lede`).
      expect(slot.match(/class="settings__slot-name"/g)).toHaveLength(1);
      expect(slot.match(/class="settings__slot-what"/g)).toHaveLength(1);
      expect(slot).not.toContain('settings__slot-origin');
      expect(slot).not.toContain('<button');
      expect(model.indexOf(`aria-label="Model for ${key}"`)).toBeGreaterThanOrEqual(0);
      expect(model.indexOf('data-origin-line="model"')).toBeGreaterThan(model.indexOf(`aria-label="Model for ${key}"`));
    }
    const large = slotCells(slotRow(html, 'large_model')).model;
    expect(large).toMatch(/data-origin-line="model"[^>]*>[\s\S]*?Workspace override[\s\S]*?<button[^>]*aria-label="Remove override: large_model"/);
    // The repair line follows the origin line, both under the model.
    const retrospective = slotCells(slotRow(html, 'retrospective_model')).model;
    expect(retrospective.indexOf('class="settings__slot-repair"')).toBeGreaterThan(retrospective.indexOf('data-origin-line="model"'));
    // A pending removal stands where the origin line stood.
    const snapshot = modelsSnapshot();
    const removed = applyChange(pendingFrom(snapshot), { kind: 'slotRemoval', slot: 'large_model', removed: true });
    const after = slotCells(slotRow(renderModels(snapshot, removed), 'large_model'));
    expect(after.model).toContain('Workspace override removed. After Save: gpt-g (Global override)');
    expect(after.slot).not.toContain('Workspace override');
  });

  it('advisor purpose follows snapshot.advisor', () => {
    expect(slotRow(renderModels(), 'advisor_model')).toContain('On request, up to 3 per agent');
    expect(slotRow(renderModels(modelsSnapshot({ advisor: { enabled: false, max_uses: 3 } })), 'advisor_model')).toContain('Off · switch on under Runs');
    expect(slotRow(renderModels(modelsSnapshot({ advisor: { enabled: true, max_uses: 0 } })), 'advisor_model')).toContain('Off · switch on under Runs');
    const off = modelsSnapshot();
    expect(slotRow(renderModels({ ...off, runtime: { ...off.runtime, improvement_collector_enabled: false } }), 'improvement_collector_model')).toContain('Off · switch on under Review');
  });
});

describe('what a slot inherits (PD-CONFIG-020 clause 2)', () => {
  it('a following slot says Inherited from Small', () => {
    const html = renderModels();
    expect(slotRow(html, 'fallback_model')).toContain('Inherited from Small');
    // Its reasoning stays its own key's, so the control stays.
    expect(slotRow(html, 'fallback_model')).toContain('aria-label="Reasoning strength for fallback_model"');
    // A background pass whose reasoning follows too reads its stand-in's level, with no control of its own.
    const advisor = slotRow(html, 'advisor_model');
    expect(advisor).toContain('Inherited from Large');
    expect(advisor).not.toContain('<select');
    expect(advisor).toMatch(/Provider default[\s\S]*Inherited from Large/);
    // A discovered value and a built-in default say no "Inherited from".
    expect(slotRow(html, 'default_summary_model')).not.toContain('Inherited from');
    expect(slotRow(html, 'small_model')).not.toContain('Inherited from');
  });

  it('the closed picker of a following slot draws the model it takes alone, and the line beneath names its stand-in', () => {
    const { model } = slotCells(slotRow(renderModels(), 'improvement_collector_model'));
    // The value span carries the id the accessible name reads (`nameWithValue`), so it is matched with its attributes open.
    expect(model).toMatch(/aria-label="Model for improvement_collector_model"[^>]*>[\s\S]*?<span class="chip-menu__value"[^>]*>env-model<\/span>/);
    expect(model).not.toContain('Leave as configured');
    expect(model).toMatch(/<span class="chip-menu__value"[^>]*>env-model<\/span>[\s\S]*data-origin-line="model">Inherited from Medium</);
    // A slot no layer states and no stand-in fills keeps the entry's words.
    const none = modelsSnapshot({ slots: modelsSnapshot().slots.map((s) => (s.slot === 'small_model' ? { ...s, value: null } : s)) });
    expect(slotCells(slotRow(renderModels(none), 'small_model')).model).toMatch(/<span class="chip-menu__value"[^>]*>Leave as configured<\/span>/);
  });

  it('the dependant note when its stand-in\'s model lacks the stored level', () => {
    // Fallback keeps `max` stored; Small's ds41 offers low and high. The level is never cleared by Small's change (REQ-CONFIG-334).
    expect(slotRow(renderModels(), 'fallback_model')).toContain('Stored strength Max is not offered by ds41.');
    const offered = modelsSnapshot({ modelReasoning: { ...modelsSnapshot().modelReasoning, ds41: ['low', 'high', 'max'] } });
    expect(slotRow(renderModels(offered), 'fallback_model')).not.toContain('Stored strength');
    // A pick for Small moves the stand-in, and the note reads the pick.
    const snapshot = modelsSnapshot();
    const picked = applyChange(pendingFrom(snapshot), { kind: 'slot', slot: 'small_model', value: 'opus' });
    expect(slotRow(renderModels(snapshot, picked), 'fallback_model')).not.toContain('Stored strength');
  });
});

describe('Remove override (PD-CONFIG-020 clause 3)', () => {
  it('Remove override shows After Save with the global value; Undo restores', () => {
    const snapshot = modelsSnapshot();
    const saved = pendingFrom(snapshot);
    const before = renderModels(snapshot, saved);
    const large = slotRow(before, 'large_model');
    expect(large).toContain('Workspace override');
    expect(large).toMatch(/<button[^>]*aria-label="Remove override: large_model"[^>]*>Remove override</);
    const removed = applyChange(saved, { kind: 'slotRemoval', slot: 'large_model', removed: true });
    const after = slotRow(renderModels(snapshot, removed), 'large_model');
    expect(after).toContain('Workspace override removed. After Save: gpt-g (Global override)');
    expect(after).not.toContain(', with its reasoning');
    expect(after).toMatch(/<button[^>]*>Undo</);
    expect(after).not.toContain('Remove override:');
    const undone = applyChange(removed, { kind: 'slotRemoval', slot: 'large_model', removed: false });
    expect(renderModels(snapshot, undone)).toBe(before);
  });

  it('a removal whose reasoning then follows its stand-in says it takes the reasoning too', () => {
    const snapshot = modelsSnapshot();
    const removed = applyChange(pendingFrom(snapshot), { kind: 'slotRemoval', slot: 'retrospective_model', removed: true });
    expect(slotRow(renderModels(snapshot, removed), 'retrospective_model')).toContain('Workspace override removed, with its reasoning. After Save: env-model (Inherited from Medium)');
  });

  it('a global override offers no Remove', () => {
    const medium = slotRow(renderModels(), 'medium_model');
    expect(medium).toContain('Global override');
    expect(medium).not.toContain('Remove override');
  });
});

describe('the repair at the slot (PD-CONFIG-020 clause 4)', () => {
  const withHealth = (id: string, state: Parameters<typeof health>[0], over = {}) => PROVIDER_ROWS.map((r) => (r.id === id ? { ...r, health: health(state), ...over } : r));
  const repair = (row: string) => /class="settings__slot-repair"[\s\S]*?<\/div>/.exec(row)?.[0] ?? null;

  it('repair lines per health state; none for unknown, healthy or an env-key model', () => {
    const unauthenticated = slotRow(renderModels(undefined, undefined, providersProps(withHealth('claude-code', 'unauthenticated'))), 'large_model');
    expect(repair(unauthenticated)).toContain('Not authenticated');
    expect(repair(unauthenticated)).toMatch(/<button[^>]*aria-label="Authenticate Claude Code \(subscription\) for Large"[^>]*>Authenticate</);
    // Error names the row's own label: ds41 holds a stored key.
    const error = slotRow(renderModels(undefined, undefined, providersProps(withHealth('openai-compatible--ds41', 'error'))), 'small_model');
    expect(repair(error)).toContain('Error');
    expect(repair(error)).toMatch(/>Re-authenticate</);
    // A slot that follows Small shows Small's repair too.
    expect(repair(slotRow(renderModels(undefined, undefined, providersProps(withHealth('openai-compatible--ds41', 'error'))), 'fallback_model'))).toContain('Error');
    expect(repair(slotRow(renderModels(undefined, undefined, providersProps(withHealth('codex', 'checking'))), 'default_summary_model'))).toContain('Checking…');
    // The retrospective's model names a provider the list does not hold.
    const gone = repair(slotRow(renderModels(), 'retrospective_model'));
    expect(gone).toContain('No provider serves this model');
    expect(gone).toMatch(/>Choose a model</);
    // Not checked, healthy, and a model that signs in with an environment key draw nothing.
    expect(repair(slotRow(renderModels(), 'large_model'))).toBeNull();
    expect(repair(slotRow(renderModels(undefined, undefined, providersProps(withHealth('claude-code', 'unknown'))), 'large_model'))).toBeNull();
    expect(repair(slotRow(renderModels(undefined, undefined, providersProps(withHealth('claude-code', 'healthy'))), 'large_model'))).toBeNull();
    expect(repair(slotRow(renderModels(undefined, undefined, providersProps(withHealth('claude-code', 'unauthenticated'))), 'medium_model'))).toBeNull();
    expect(repair(slotRow(renderModels(undefined, undefined, providersProps(withHealth('claude-code', 'unauthenticated'))), 'improvement_collector_model'))).toBeNull();
  });

  it('a model no configured entry names has no provider, whatever the list says', () => {
    const snapshot = modelsSnapshot();
    const unknown = { ...snapshot, slots: snapshot.slots.map((s) => (s.slot === 'small_model' ? { ...s, value: 'nowhere' } : s)) };
    expect(repair(slotRow(renderModels(unknown, undefined, providersProps([providerRow({ id: 'codex' })])), 'small_model'))).toContain('No provider serves this model');
  });

  it('a list not yet read draws no missing provider', () => {
    expect(repair(slotRow(renderModels(undefined, undefined, providersProps([], { loading: true })), 'retrospective_model'))).toBeNull();
  });
});
