import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorkspaceView, type WorkspaceViewProps } from './WorkspaceView.js';

const ok = async () => ({ ok: true as const });
const draw = (props: Partial<WorkspaceViewProps>): string => renderToStaticMarkup(createElement(WorkspaceView, {
  session: null, rows: [], onSubmit: ok, onStop: ok, modelsLoaded: true, models: ['local', 'paid'], onSetNextPersona: ok, onSetNextModel: ok, onSetNextReasoning: ok, onSetDelegationStrategy: ok,
  entry: { persona: 'orchestrator', model: 'paid', reasoning: 'medium', tools: [] }, modelReasoning: { local: ['low', 'high'] },
  profile: { names: ['Local'], inherited: 'Local', choice: undefined, choose: () => undefined }, ...props,
}));
/** One chip of the strip, from its test id to the next one's. */
const chip = (html: string, id: string): string => {
  const at = html.indexOf(`data-testid="${id}"`);
  const next = html.indexOf('data-testid="chip-', at + 1);
  return at === -1 ? '' : html.slice(at, next === -1 ? undefined : next);
};

describe('PD-CONFIG-020 clause 2 — the composer under a run profile', () => {
  it('the chips name the role the next run starts as, not the one the last run\'s agents ran as', () => {
    const html = draw({ nextEntry: { persona: 'planner', model: 'local', reasoning: 'high', rawReasoning: 'high', tools: [] } });
    expect(chip(html, 'chip-persona')).toContain('planner');
    expect(chip(html, 'chip-model')).toContain('local');
    expect(chip(html, 'chip-model')).not.toContain('>paid<');
    expect(chip(html, 'chip-reasoning')).toContain('high');
  });

  it('a profile that cannot be read disables them with its reason, and leaves the profile to be chosen', () => {
    const reason = 'Profile Local: check model and provider for absent in Settings';
    const html = draw({ nextRunReason: reason, nextRunRefusal: reason, nextEntry: null });
    for (const id of ['chip-persona', 'chip-model', 'chip-reasoning', 'chip-strategy']) {
      expect(chip(html, id), id).toContain(reason);
      expect(chip(html, id), id).toContain('disabled=""');
    }
    expect(chip(html, 'chip-profile')).toContain('Default · Local');
    expect(chip(html, 'chip-profile')).not.toContain('disabled=""');
    // V3: no role and no model is named in its place, least of all the first of the list.
    expect(chip(html, 'chip-persona')).not.toContain('orchestrator');
    expect(chip(html, 'chip-model')).toContain('—');
    expect(chip(html, 'chip-model')).not.toMatch(/local|paid/);
  });

  it('V3 — the reason stands on the composer before anything is sent, and not while the profile is still being read', () => {
    const reason = 'Profile Local: Sign in to codex in Settings → Models. Its model needs is used by the persona tester.';
    const notice = (html: string) => /<div[^>]*data-testid="next-run-refusal"[^>]*>(.*?)<\/div>/.exec(html)?.[1];
    expect(notice(draw({ nextRunReason: reason, nextRunRefusal: reason, nextEntry: null }))).toBe(reason);
    expect(notice(draw({ nextRunReason: 'Reading the run profile…', nextRunRefusal: null, nextEntry: null }))).toBeUndefined();
    expect(notice(draw({}))).toBeUndefined();
  });
});
