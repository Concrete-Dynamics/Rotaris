import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesktopSavePayload } from '@rotaris/contracts';
import type * as DesignSystem from '../design-system/index.js';
import type { PendingChange, PendingSettings } from './config-state.js';
import type { ProfileDraft } from './ProfileEditor.js';

/**
 * PD-CONFIG-021 clause 3: with a profile as the target, no control of Models or Personas edits the configuration beneath it.
 * PD-CONFIG-020 clause 3 gave the desktop save two words a profile's slot must never say: a null slot deletes the workspace's
 * key, and "Leave as configured" reverts the workspace's pick. A static render reaches no event, so the design system's
 * controls are recorded with the props the page hands them, and the page's own handlers are called.
 */
type Handler = (event: unknown) => void;
const pickers = new Map<string, Record<string, unknown>>();
const selects = new Map<string, Record<string, unknown>>();
const buttons = new Map<string, Record<string, unknown>>();
vi.mock('../design-system/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof DesignSystem>();
  return {
    ...actual,
    SearchableSelect: (props: Record<string, unknown>) => { pickers.set(String(props['ariaLabel']), props); return null; },
    Select: (props: Record<string, unknown>) => { selects.set(String(props['aria-label'] ?? props['id']), props); return null; },
    Button: (props: Record<string, unknown>) => { buttons.set(String(props['aria-label'] ?? props['children']), props); return null; },
  };
});
const { ModelsSettings, PersonasSettings } = await import('./ConfigSettings.js');
const { applyChange, isDirty, pendingFrom, savePayload } = await import('./config-state.js');
const { modelsSnapshot } = await import('./models-page.test-support.js');

beforeEach(() => { pickers.clear(); selects.clear(); buttons.clear(); });
const press = { currentTarget: { closest: () => null } };

/** The page over a workspace that states Large and Retrospective, and the profile Night as `agents` has it; `null` draws Standard. */
function page(view: typeof ModelsSettings | typeof PersonasSettings, agents: Record<string, unknown> | null) {
  const portable = JSON.stringify({ version: 1, name: 'Night', agents: agents ?? {} });
  const snapshot = modelsSnapshot({ runProfiles: { entries: [{ name: 'Night', revision: 1, portable, stamp: 's' }], names: ['Night'], stamp: 'all', activeDefault: null, global: null } });
  let draft: ProfileDraft | null = agents === null ? null : { original: 'Night', stamp: 's', text: portable };
  let pending: PendingSettings = pendingFrom(snapshot);
  const sent: PendingChange[] = [];
  const saves: NonNullable<DesktopSavePayload['profileChange']>[] = [];
  const draw = () => {
    pickers.clear(); selects.clear(); buttons.clear();
    renderToStaticMarkup(createElement(view, {
      snapshot, pending, dirty: false, loading: false, error: null, serviceAvailable: true, onChange: (c: PendingChange) => { sent.push(c); pending = applyChange(pending, c); },
      onSave: async () => ({ ok: true as const }), onDiscard: () => undefined, onSetField: async () => ({ ok: true as const }),
      saveProfile: async (change: NonNullable<DesktopSavePayload['profileChange']>) => { saves.push(change); return null; },
      profileDraft: [draft, (next: ProfileDraft | null) => { draft = next; }],
    }));
  };
  draw();
  return {
    sent, saves, agents: () => (JSON.parse(draft!.text) as { agents: Record<string, unknown> }).agents,
    pick: (label: string, value: string) => { (pickers.get(label)!['onChange'] as (v: string) => void)(value); draw(); },
    choose: (label: string, value: string) => { (selects.get(label)!['onChange'] as Handler)({ currentTarget: { value } }); draw(); },
    press: (label: string) => { (buttons.get(label)!['onClick'] as Handler)(press); draw(); },
    /** What Save would write of the configuration beneath the profile. */
    payload: () => ({ dirty: isDirty(pendingFrom(snapshot), pending), save: savePayload(pendingFrom(snapshot), pending) }),
  };
}
const UNTOUCHED = { dirty: false, save: {} };

describe('a profile\'s slot never edits the workspace\'s (PD-CONFIG-021 clause 3, PD-CONFIG-020 clause 3)', () => {
  it('the first entry takes the slot out of the profile and sends neither a null slot nor a revert', () => {
    const p = page(ModelsSettings, { large_model: 'local', fallback_model: 'tiny' });
    // Large is stated by the workspace too, Fallback by no file: neither key of the workspace may move.
    p.pick('Model for large_model', '');
    p.pick('Model for fallback_model', '');
    expect(p.agents()).toEqual({});
    expect(p.sent).toEqual([]);
    expect(p.payload()).toEqual(UNTOUCHED);
  });

  it('Remove from profile does the same, and Remove override is not offered', () => {
    const p = page(ModelsSettings, { large_model: 'local', retrospective_model: 'tiny' });
    expect([...buttons.keys()].filter((label) => label.startsWith('Remove override'))).toEqual([]);
    p.press('Remove from profile: large_model');
    p.press('Remove from profile: retrospective_model');
    expect(p.agents()).toEqual({});
    expect(p.sent).toEqual([]);
    expect(p.payload()).toEqual(UNTOUCHED);
  });

  it('a pick, the inherited model among them, and a level are stated by the profile alone', () => {
    const p = page(ModelsSettings, {});
    p.pick('Model for large_model', 'opus');
    p.choose('Reasoning strength for large_model', 'high');
    p.choose('Reasoning strength for small_model', '');
    expect(p.agents()).toEqual({ large_model: 'opus', large_model_thinking: 'high', small_model_thinking: null });
    p.choose('Reasoning strength for large_model', 'as-configured');
    expect(p.agents()).toEqual({ large_model: 'opus', small_model_thinking: null });
    expect(p.sent).toEqual([]);
    expect(p.payload()).toEqual(UNTOUCHED);
  });

  it('a persona\'s controls edit the profile alone as well', () => {
    const p = page(PersonasSettings, { personas: { architect: { model: 'local' } } });
    p.pick('Model for tester', 'large_model');
    p.choose('Reasoning for tester', 'high');
    p.press('Remove from profile: model of architect');
    expect(p.agents()).toEqual({ personas: { tester: { model: 'large_model', thinking: 'high' } } });
    p.pick('Model for tester', '');
    p.choose('Reasoning for tester', 'as-configured');
    expect(p.agents()).toEqual({ personas: {} });
    expect(p.sent).toEqual([]);
    expect(p.payload()).toEqual(UNTOUCHED);
  });

  it('As configured on a model takes its stated strength out as well, leaving no null behind', () => {
    const p = page(ModelsSettings, { large_model: 'local', large_model_thinking: null, fallback_model: 'tiny', fallback_model_thinking: 'high' });
    p.pick('Model for large_model', '');
    p.press('Remove from profile: fallback_model');
    expect(p.agents()).toEqual({});
    expect(JSON.stringify(p.agents())).not.toContain('null');
  });

  it('can pin a slot to the very model it inherits, so a later change beneath does not move it', () => {
    const p = page(ModelsSettings, {});
    p.pick('Model for large_model', 'opus');
    expect(p.agents()).toEqual({ large_model: 'opus' });
  });

  it('Save profile sends the profile and no slot of the workspace', () => {
    const p = page(ModelsSettings, { large_model: 'local' });
    p.press('Remove from profile: large_model');
    p.press('Save profile');
    expect(p.saves).toEqual([{ stamp: 's', operation: { kind: 'put', original: 'Night', portable: expect.any(String) } }]);
    expect(JSON.parse((p.saves[0]!.operation as { portable: string }).portable)).toEqual({ version: 1, name: 'Night', agents: {} });
    expect(p.payload()).toEqual(UNTOUCHED);
  });

  it('on Standard the same page still removes and reverts, with a catalog present', () => {
    const p = page(ModelsSettings, null);
    p.press('Remove override: large_model');
    expect(p.payload().save).toEqual({ slots: { large_model: null } });
    p.pick('Model for large_model', '');
    expect(p.payload()).toEqual(UNTOUCHED);
    expect(p.sent.map((c) => c.kind)).toEqual(['slotRemoval', 'slotRevert']);
  });
});
