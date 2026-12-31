import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { chooseForNextRun, expiredChoices, nextEntryOf, nextStart, previewRequest, READING_PROFILE, shownNextRun, watchConfigOnFocus, type FocusTarget } from './next-run.js';

describe('PD-CONFIG-021 clause 2 — what the composer reads the next run from', () => {
  const planned = { activeDefault: 'Planning' };

  it('on Standard the snapshot says it already: nothing is asked, and the start says Standard', () => {
    expect(nextStart({ activeDefault: null }, undefined, null)).toEqual({ profileName: null });
    // An explicit Standard over a named default, and a session that started on Standard whatever the default is now.
    expect(nextStart(planned, null, null)).toEqual({ profileName: null });
    expect(previewRequest(null, { profileName: null })).toBeNull();
    expect(previewRequest({ id: 'S1' }, { profileName: 'Planning', runOverrides: { model: 'm' } })).toBeNull();
  });

  it('with no catalog read nothing is claimed, and the run host is left to say why', () => {
    expect(nextStart(undefined, undefined, { profile: 'Planning', choices: { model: 'm' } })).toEqual({});
    expect(previewRequest(null, {})).toBeNull();
  });

  it('a new session asks for the profile it would start with and the choices over it, and is started with just those', () => {
    expect(previewRequest(null, nextStart(planned, undefined, null))).toEqual({ kind: 'config.preview', profileName: 'Planning' });
    const start = nextStart(planned, 'Local', { profile: 'Local', choices: { model: 'm' } });
    expect(start).toEqual({ profileName: 'Local', runOverrides: { model: 'm' } });
    expect(previewRequest(null, start)).toEqual({ kind: 'config.preview', ...start });
  });

  it('B1 — a choice counts under the profile it was made for alone, and its end is said', () => {
    const pending = { profile: 'Planning', choices: { model: 'paid' } };
    expect(nextStart(planned, undefined, pending)).toEqual({ profileName: 'Planning', runOverrides: { model: 'paid' } });
    expect(expiredChoices(pending, nextStart(planned, undefined, pending))).toBeNull();
    // The default moved to Standard, was deleted, or moved to another profile; or another one was picked.
    for (const [profiles, chosen, now] of [[{ activeDefault: null }, undefined, 'Standard'], [{ activeDefault: 'Local' }, undefined, '“Local”'], [planned, null, 'Standard'], [planned, 'Local', '“Local”']] as const) {
      const start = nextStart(profiles, chosen, pending);
      expect(start).not.toHaveProperty('runOverrides');
      expect(expiredChoices(pending, start)).toContain('“Planning”');
      expect(expiredChoices(pending, start)).toContain(`starts on ${now}`);
    }
    // Nothing is dropped while nobody knows which profile is next.
    expect(expiredChoices(pending, {})).toBeNull();
    expect(expiredChoices(null, { profileName: null })).toBeNull();
  });

  it('a session that holds a profile asks for its own, and never for the catalog\'s', () => {
    expect(previewRequest({ id: 'S1', profileName: 'Gone' }, {})).toEqual({ kind: 'config.preview', sessionId: 'S1' });
  });

  it('the chips show an answer to the exact question alone, the last values of the same profile while one is read, never Standard\'s', () => {
    const [standard, planning] = [{ defaultPersona: 'a', profileError: 'broken' }, { defaultPersona: 'b' }] as unknown as ConfigSnapshot[] as [ConfigSnapshot, ConfigSnapshot];
    const request = { kind: 'config.preview', profileName: 'Planning', runOverrides: { model: 'm' } } as const;
    const answer = { scope: 'Planning', key: JSON.stringify(request), snapshot: planning, reason: null };
    expect(shownNextRun(standard, null, answer, false)).toEqual({ snapshot: standard, underProfile: false, reason: null, refusal: null });
    // V3: a refusal is an answer; a profile still being read is none yet.
    expect(shownNextRun(standard, null, null, true)).toEqual({ snapshot: null, underProfile: false, reason: 'broken', refusal: 'broken' });
    expect(shownNextRun(standard, request, { ...answer, snapshot: null, reason: 'Sign in' }, true)).toEqual({ snapshot: null, underProfile: true, reason: 'Sign in', refusal: 'Sign in' });
    expect(shownNextRun(standard, request, null, true)).toEqual({ snapshot: null, underProfile: true, reason: READING_PROFILE(), refusal: null });
    expect(shownNextRun(standard, request, answer, true)).toEqual({ snapshot: planning, underProfile: true, reason: null, refusal: null });
    expect(shownNextRun(standard, { kind: 'config.preview', profileName: 'Planning' }, answer, true)).toEqual({ snapshot: planning, underProfile: true, reason: READING_PROFILE(), refusal: null });
    expect(shownNextRun(standard, { kind: 'config.preview', profileName: 'Local' }, answer, true)).toEqual({ snapshot: null, underProfile: true, reason: READING_PROFILE(), refusal: null });
  });

  it('a chip under a profile is that run\'s choice, over the profile shown, and is read again; on Standard it is the configuration\'s', async () => {
    const calls: unknown[] = [];
    const to = { override: async (...args: unknown[]) => { calls.push(['override', ...args]); return { ok: false as const, reason: 'gone' }; }, write: async () => { calls.push('write'); return { ok: true as const }; } };
    const refresh = () => { calls.push('refresh'); };
    expect(await chooseForNextRun({ underProfile: false, start: { profileName: null }, refresh }, { model: 'm' }, to)).toEqual({ ok: true });
    expect(await chooseForNextRun({ underProfile: true, start: { profileName: 'Local' }, refresh }, { model: 'm' }, to)).toEqual({ ok: false, reason: 'gone' });
    expect(calls).toEqual(['write', ['override', { model: 'm' }, 'Local'], 'refresh']);
    // S1: for a new session the persona already shown is no choice, and would take the model chosen for it away.
    const shown = { underProfile: true, start: { profileName: 'Local' }, refresh, snapshot: { defaultPersona: 'planner' } };
    expect(await chooseForNextRun(shown, { persona: 'planner' }, to)).toEqual({ ok: true });
    expect(calls).toHaveLength(3);
    expect(await chooseForNextRun(shown, { persona: 'coder' }, to)).toMatchObject({ ok: false });
  });

  it('the next entry role is the one that would start, on the model a session override puts in force', () => {
    const snapshot = { defaultPersona: 'planner', roles: [{ role: 'planner', effectiveModel: 'a', rawThinking: 'high', declaredTools: ['read_file'] }] } as unknown as ConfigSnapshot;
    expect(nextEntryOf(snapshot, null)).toEqual({ persona: 'planner', model: 'a', reasoning: 'high', rawReasoning: 'high', tools: ['read_file'] });
    expect(nextEntryOf(snapshot, { modelOverrides: [{ from: 'a', to: 'b' }] })).toMatchObject({ model: 'b' });
  });
});

/**
 * The root mounts under Electron alone, so its part is read from its source, as `agent-links-wiring.test.ts` reads its own: the
 * chips, the prompt and the expiry go through the functions above, and none has a path of its own beside them.
 */
describe('PD-CONFIG-021 — main.tsx draws, chooses and sends by the one resolution', () => {
  const source = (file: string): string => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
  const main = source('main.tsx');

  it('sends the start the chips were drawn from', () => {
    expect(main).toContain('onSubmit={(text, attachments) => submitPrompt(text, attachments, nextRun.start)}');
    expect(main).not.toContain('onSubmit={submitPrompt}');
    expect(source('session-view.ts')).toMatch(/const start = useMemo\(\(\) => \(id === null \? nextStart\(snapshot\?\.runProfiles, chosen, pending\) : \{\}\)/);
    expect(source('session-view.ts')).toContain('shownNextRun(snapshot, request, answer,');
    // The actions read no profile of their own: what they are not handed they do not send.
    expect(source('session-actions.ts')).not.toMatch(/getState\(\)\.pending(Profile|Overrides)/);
  });

  it('every one of the four chips asks chooseForNextRun, and only its write names the configuration', () => {
    expect(main).toContain('chooseForNextRun(nextRun, choice, { override: overrideNextRun, write })');
    for (const chip of ['onSetNextPersona', 'onSetNextModel', 'onSetNextReasoning', 'onSetDelegationStrategy']) {
      expect(main, chip).toMatch(new RegExp(`\\n    ${chip}=\\{\\(\\w+\\) => choose\\(\\{ \\w+`));
    }
  });

  it('V3 — hands the composer and the strip the refusal, and no role or model in its place', () => {
    expect(main).toContain('nextRunReason={nextRun.reason} nextRunRefusal={nextRun.refusal}');
    expect(main).toContain('stripModelItem(modelChipLabel(modelsLoaded, models, stripModel || null, stripUnnamed === null), stripUnnamed)');
  });

  it('drops choices whose profile is no longer the next one, and says so', () => {
    expect(main).toContain('expiredChoices(pendingOverrides, nextRun.start)');
    expect(main).toMatch(/dropPendingOverrides\(\);\n    acknowledge\('info', t\('renderer\.main\.yourChoicesForTheNextRun'\), expired\);/);
  });
});


describe('REQ-CONFIG-014 — an externally edited configuration reaches the strip on focus', () => {
  it('reads the saved configuration again when the window regains focus, and unregisters cleanly', async () => {
    const listeners: (() => void)[] = [];
    const target: FocusTarget = { addEventListener: (_type, listener) => { listeners.push(listener); }, removeEventListener: (_type, listener) => { const i = listeners.indexOf(listener); if (i >= 0) listeners.splice(i, 1); } };
    const restricted = { runtime: { permission_mode: 'restricted' } } as unknown as ConfigSnapshot;
    const applied: ConfigSnapshot[] = [];
    const off = watchConfigOnFocus(target, async () => restricted, (s) => applied.push(s));
    expect(listeners).toHaveLength(1);
    listeners[0]!();
    await Promise.resolve();
    expect(applied).toEqual([restricted]);
    off();
    expect(listeners).toHaveLength(0);
  });

  it('a rejected read on focus is swallowed, leaves the shown configuration alone, and raises no unhandled rejection', async () => {
    const listeners: (() => void)[] = [];
    const target: FocusTarget = { addEventListener: (_type, listener) => { listeners.push(listener); }, removeEventListener: (_type, listener) => { const i = listeners.indexOf(listener); if (i >= 0) listeners.splice(i, 1); } };
    const applied: ConfigSnapshot[] = [];
    const off = watchConfigOnFocus(target, () => Promise.reject(new Error('configuration is unreadable')), (s) => applied.push(s));
    listeners[0]!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(applied).toEqual([]);
    off();
  });
});
