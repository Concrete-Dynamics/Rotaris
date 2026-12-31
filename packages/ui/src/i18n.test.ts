import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as i18n from '@rotaris/i18n';
import { languagesOffered, setLanguage } from '@rotaris/i18n';
import { CHECKPOINTS_NO_WORKSPACE, MONEY_STOP_LABELS } from '@rotaris/contracts';
import { PROPOSALS_NOTE } from './library/ProposalsTab.js';
import { SETTINGS_PAGES } from './settings/pages.js';
import { Msg } from './i18n.js';

const [english, pseudo] = languagesOffered(true);
afterEach(() => { setLanguage(english!); });

describe('the interface in another language (PD-SHELL-024)', () => {
  it('draws a message with an element among its values in the language\'s own order', () => {
    const draw = () => renderToStaticMarkup(createElement(Msg, { id: 'settings.mcpSettings.everyServerTheConfigurationDeclaresWhether', values: { code: createElement('code', null, 'enabled: true') } }));
    const before = draw();
    setLanguage(pseudo!);
    expect(before).toContain('<code>enabled: true</code>');
    expect(draw()).toContain('<code>enabled: true</code>');
    expect(draw()).not.toBe(before);
  });
  it('keeps no text from the language the module was loaded in', () => {
    const words = () => [...SETTINGS_PAGES.map((p) => p.label), PROPOSALS_NOTE(), CHECKPOINTS_NO_WORKSPACE(), ...Object.values(MONEY_STOP_LABELS)];
    const before = words();
    setLanguage(pseudo!);
    expect(words().every((w, i) => /^\[.*\]$/.test(w) && w.length > before[i]!.length)).toBe(true);
    setLanguage(english!);
    expect(words()).toEqual(before);
  });
  it('reads no message while its modules load, before a window knows its language', async () => {
    const read: string[] = [];
    vi.resetModules();
    vi.doMock('@rotaris/i18n', async (original) => {
      const real = await original<typeof i18n>();
      return { ...real, t: (...args: Parameters<typeof real.t>) => { read.push(args[0]); return real.t(...args); } };
    });
    try {
      await import('./index.js');
    } finally {
      vi.doUnmock('@rotaris/i18n');
      vi.resetModules();
    }
    expect(read).toEqual([]);
  });
});
