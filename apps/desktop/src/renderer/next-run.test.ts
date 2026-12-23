import { describe, expect, it } from 'vitest';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { nextEntryOf, previewRequest } from './next-run.js';

describe('PD-CONFIG-020 clause 2 — what the composer reads the next run from', () => {
  const planned = { activeDefault: 'Planning' };

  it('on Standard the snapshot says it already: nothing is asked', () => {
    expect(previewRequest(undefined, null, undefined, {})).toBeNull();
    expect(previewRequest({ activeDefault: null }, null, undefined, {})).toBeNull();
    // An explicit Standard over a named default, and a session that started on Standard whatever the default is now.
    expect(previewRequest(planned, null, null, {})).toBeNull();
    expect(previewRequest(planned, { id: 'S1' }, 'Planning', { model: 'm' })).toBeNull();
  });

  it('a new session asks for the profile it would start with and the choices over it', () => {
    expect(previewRequest(planned, null, undefined, {})).toEqual({ kind: 'config.preview', profileName: 'Planning' });
    expect(previewRequest(planned, null, 'Local', { model: 'm' })).toEqual({ kind: 'config.preview', profileName: 'Local', runOverrides: { model: 'm' } });
  });

  it('a session that holds a profile asks for its own, and never for the catalog\'s', () => {
    expect(previewRequest({ activeDefault: null }, { id: 'S1', profileName: 'Gone' }, undefined, { model: 'm' })).toEqual({ kind: 'config.preview', sessionId: 'S1' });
  });

  it('the next entry role is the one that would start, on the model a session override puts in force', () => {
    const snapshot = { defaultPersona: 'planner', roles: [{ role: 'planner', effectiveModel: 'a', rawThinking: 'high', declaredTools: ['read_file'] }] } as unknown as ConfigSnapshot;
    expect(nextEntryOf(snapshot, null)).toEqual({ persona: 'planner', model: 'a', reasoning: 'high', rawReasoning: 'high', tools: ['read_file'] });
    expect(nextEntryOf(snapshot, { modelOverrides: [{ from: 'a', to: 'b' }] })).toMatchObject({ model: 'b' });
  });
});
