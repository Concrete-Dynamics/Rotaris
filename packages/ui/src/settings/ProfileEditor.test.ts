import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { useProfileEditor } from './ProfileEditor.js';
import type { ConfigSettingsProps } from './ConfigSettings.js';

it('PD-CONFIG-020 offers named targets and import without rendering the portable content', () => {
  const runProfiles: ConfigSnapshot['runProfiles'] = {
    global: null, activeDefault: null, stamp: 'test', names: ['Planning'],
    entries: [{ name: 'Planning', revision: 3, portable: 'private instructions' }],
  };
  const props: ConfigSettingsProps = {
    snapshot: { runProfiles } as ConfigSnapshot, pending: null, dirty: false, loading: false, serviceAvailable: true,
    error: null, onChange: () => {}, onDiscard: () => {}, onSave: async () => ({ ok: true }),
    onSetField: async () => ({ ok: true }), saveProfile: async () => null,
  };
  function Panel() { return useProfileEditor(props).panel; }
  const html = renderToStaticMarkup(createElement(Panel));
  expect(html).toContain('Standard settings');
  expect(html).toContain('Planning · revision 3');
  expect(html).toContain('New profile');
  expect(html).toContain('Import profile');
  expect(html).not.toContain('private instructions');
});
