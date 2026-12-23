import { describe, expect, it } from 'vitest';
import { NextRunOverrides } from './next-run.js';

describe('PD-CONFIG-020 clause 1 — the choices a session holds for its next run', () => {
  it('last until the run they were made for has finished', () => {
    const held = new NextRunOverrides();
    held.choose('S', { model: 'a' });
    held.choose('S', { strategy: 'single' });
    expect(held.of('S')).toEqual({ model: 'a', strategy: 'single' });
    expect(held.of('T')).toBeUndefined();
    held.started('S');
    // Paused or failed, the work goes on under them: a continue or a retry never changes the model unsaid.
    for (const status of ['paused', 'paused_message_limit', 'failed', 'interrupted']) {
      held.ended('S', status);
      expect(held.of('S')).toEqual({ model: 'a', strategy: 'single' });
      held.started('S');
    }
    held.ended('S', 'completed');
    expect(held.of('S')).toBeUndefined();
  });

  it('a choice made while a run is live is for the run after it, without the live run\'s own', () => {
    const held = new NextRunOverrides();
    held.choose('S', { model: 'a', reasoning: 'high' });
    held.started('S');
    held.choose('S', { strategy: 'lead' });
    held.ended('S', 'completed');
    expect(held.of('S')).toEqual({ strategy: 'lead' });
    held.started('S');
    held.ended('S', 'stopped');
    expect(held.of('S')).toBeUndefined();
  });
});
