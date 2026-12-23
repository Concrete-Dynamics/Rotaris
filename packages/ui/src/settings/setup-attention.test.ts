import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EMPTY_INITIALIZATION_VIEW, EMPTY_RUN_REPORT, type InitializationStateView, type InitializationView } from '@rotaris/contracts';
import { SettingsView } from '../SettingsView.js';
import { projectInitCard } from './project-init.js';
import { setupAttention } from './Setup.js';

/**
 * PD-WORKSPACE-013 revision 2: the Initialization verdict, the navigation's warning glyph and its accessible description come
 * from one function, `projectInitCard`'s `attention`, so the three can never disagree about a state.
 */
const LABELS = { a: 'Task A', b: 'Task B' };
const state = (over: Partial<InitializationView>): InitializationStateView => ({
  view: { ...EMPTY_INITIALIZATION_VIEW, ...over }, labels: LABELS, descriptions: {}, report: EMPTY_RUN_REPORT, resolutionFailed: false, backgroundRun: false,
});
const projectInit = (s: InitializationStateView) => ({
  state: s,
  onInitialize: async () => ({ ok: true as const }),
  onRefresh: async () => ({ ok: true as const }),
  onCheckAgain: async () => ({ ok: true as const }),
  setup: null,
});
const initEntry = (s: InitializationStateView): string => {
  const html = renderToStaticMarkup(createElement(SettingsView, {
    session: null, workspace: null, onBackup: async () => ({ ok: true as const }), onRestore: async () => ({ ok: true as const }), projectInit: projectInit(s),
  }));
  return html.match(/<button[^>]*data-settings-page="initialization"[^>]*>.*?<\/button>/)?.[0] ?? '';
};

describe('the nav glyph and description come from card.attention', () => {
  const VIEWS: readonly Partial<InitializationView>[] = [
    { lastError: 'Indexing failed.', pending: ['a'] },
    { pending: ['a'] },
    { running: true, pending: ['a'] },
    { skipped: ['b'] },
    { completed: ['a'], lastRun: '2026-12-20T10:00:00.000+00:00' },
    {},
  ];

  it('Setup lists the card\'s attention, and only where the card sets one', () => {
    for (const over of VIEWS) {
      const s = state(over);
      const attention = projectInitCard(s.view, s.labels).attention;
      const item = setupAttention({ projectInit: projectInit(s), storeHeld: null, providerSignedIn: null }).find((a) => a.id === 'init');
      expect(item?.title ?? null).toBe(attention);
      if (item !== undefined) expect(item.page).toBe('initialization');
    }
  });

  it('the Initialization entry draws the glyph and says the attention in words, or neither', () => {
    for (const over of VIEWS) {
      const s = state(over);
      const attention = projectInitCard(s.view, s.labels).attention;
      const entry = initEntry(s);
      expect(entry).not.toBe('');
      if (attention === null) {
        expect(entry).not.toContain('settings__attention');
        expect(entry).not.toContain('Needs attention');
      } else {
        expect(entry).toContain('ph-warning settings__attention');
        expect(entry).toContain(`Needs attention: ${attention}.`);
      }
    }
  });
});
