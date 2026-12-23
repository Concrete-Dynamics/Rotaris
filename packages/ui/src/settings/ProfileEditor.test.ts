import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { useProfileEditor, type ProfileDraft } from './ProfileEditor.js';
import { ModelsSettings, PersonasSettings, type ConfigSettingsProps } from './ConfigSettings.js';
import { pendingFrom } from './config-state.js';
import { configSnapshot } from './config-snapshot.test-support.js';

it('PD-CONFIG-021 offers named targets and import without rendering the portable content', () => {
  const runProfiles: ConfigSnapshot['runProfiles'] = {
    global: null, activeDefault: null, stamp: 'test', names: ['Planning'],
    entries: [{ name: 'Planning', revision: 3, portable: 'private instructions', stamp: 'one' }],
  };
  const props: ConfigSettingsProps = {
    snapshot: { runProfiles } as ConfigSnapshot, pending: null, dirty: false, loading: false, serviceAvailable: true,
    error: null, onChange: () => {}, onDiscard: () => {}, onSave: async () => ({ ok: true }),
    onSetField: async () => ({ ok: true }), saveProfile: async () => null,
  };
  function Panel() { return useProfileEditor(props, 'Slots edit this profile only.').panel; }
  const html = renderToStaticMarkup(createElement(Panel));
  expect(html).toContain('Standard settings');
  expect(html).toContain('Planning · revision 3');
  expect(html).toContain('New profile');
  expect(html).toContain('Import profile');
  expect(html).not.toContain('private instructions');
});

/** The editor over a draft this test holds: each step draws it again from the draft as it then stands, as the screen does. */
function editing(agents: Record<string, unknown>) {
  let draft: ProfileDraft | null = { original: 'Planning', stamp: 'one', text: JSON.stringify({ version: 1, name: 'Planning', agents }) };
  const base = configSnapshot();
  const snapshot = configSnapshot({
    // `gpt-4o` offers the inherited strength; a profile that keeps the model may still want the provider's default.
    slots: [{ slot: 'large_model', value: 'gpt-4o', origin: 'workspace', thinking: 'high', thinkingOrigin: 'workspace', follows: null, afterRemoval: { value: 'gpt-4o', origin: 'default', follows: null, thinking: 'high', thinkingOrigin: 'workspace' } }], roles: [{ ...base.roles[0]!, rawThinking: 'high', thinkingOrigin: 'workspace' }],
    runProfiles: { global: null, activeDefault: null, stamp: 'all', names: ['Planning'], entries: [{ name: 'Planning', revision: 1, portable: '', stamp: 'one' }] },
  });
  const props = (): ConfigSettingsProps => ({
    snapshot, pending: pendingFrom(snapshot), dirty: true, loading: false, serviceAvailable: true, error: null, onChange: () => { throw new Error('the workspace was edited'); },
    onDiscard: () => {}, onSave: async () => ({ ok: true }), onSetField: async () => ({ ok: true }), saveProfile: async () => null, profileDraft: [draft, (next) => { draft = next; }],
  });
  const editor = () => {
    let held: ReturnType<typeof useProfileEditor> | undefined;
    function Probe() { held = useProfileEditor(props(), 'Slots edit this profile only.'); return null; }
    renderToStaticMarkup(createElement(Probe));
    return held!;
  };
  return {
    editor, agents: () => (JSON.parse(draft!.text) as { agents: Record<string, unknown> }).agents,
    models: () => renderToStaticMarkup(createElement(ModelsSettings, props())), personas: () => renderToStaticMarkup(createElement(PersonasSettings, props())),
  };
}
const selected = (html: string, label: string): string => {
  const at = html.indexOf(`aria-label="${label}"`);
  return /<option[^>]*selected=""[^>]*>([^<]*)</.exec(html.slice(at, html.indexOf('</select>', at)))?.[1] ?? '';
};

it('PD-CONFIG-021 an inherited reasoning can be set to the default and given back, for a slot and a persona', () => {
  const e = editing({});
  expect(selected(e.models(), 'Reasoning strength for large_model')).toBe('As configured (High)');
  expect(selected(e.personas(), 'Reasoning for tester')).toBe('As configured (High)');
  e.editor().change({ kind: 'slotThinking', slot: 'large_model', value: null });
  e.editor().change({ kind: 'role', role: 'tester', scope: 'workspace', thinking: 'default' });
  expect(e.agents()).toEqual({ large_model_thinking: null, personas: { tester: { thinking: 'default' } } });
  expect(selected(e.models(), 'Reasoning strength for large_model')).toBe('Provider default');
  expect(selected(e.personas(), 'Reasoning for tester')).toBe('Default (inherit)');
  e.editor().inherit('large_model_thinking');
  e.editor().inherit('thinking', 'tester');
  expect(e.agents()).toEqual({ personas: {} });
});

it('PD-CONFIG-021 a slot the profile states carries the profile\'s mark, and the page says what it does not edit', () => {
  const row = (html: string): string => /<tr data-slot="large_model"[\s\S]*?<\/tr>/.exec(html)?.[0] ?? '';
  const stated = editing({ large_model: 'gpt-4o-mini' }).models();
  expect(row(stated)).toContain('data-origin="profile"');
  expect(row(stated)).not.toContain('data-origin="workspace"');
  expect(row(editing({}).models())).toContain('data-origin="workspace"');
  expect(stated).toContain('providers and dictation on this page are shared by every profile');
});
