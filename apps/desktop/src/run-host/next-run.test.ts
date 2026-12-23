import { describe, expect, it } from 'vitest';
import { asSessionId } from '@rotaris/kernel';
import type { StoreDal } from '@rotaris/store';
import { heldRunProfile, NextRunOverrides } from './next-run.js';

describe('PD-CONFIG-020 clause 1 — the choices a session holds for its next run', () => {
  it('last until the run they were made for has finished, a stop and a continue included', () => {
    const held = new NextRunOverrides();
    held.choose('S', { model: 'a' });
    held.choose('S', { strategy: 'single' });
    expect(held.of('S')).toEqual({ model: 'a', strategy: 'single' });
    expect(held.of('T')).toBeUndefined();
    held.started('S');
    // `stopped` is a run that met its iteration limit; a person's stop reads `paused`. Either way, or failed, the work goes on under them: a continue or a retry never changes the model unsaid.
    for (const status of ['stopped', 'paused', 'paused_message_limit', 'failed', 'interrupted']) {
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
    held.ended('S', 'completed');
    expect(held.of('S')).toBeUndefined();
  });

  it('a choice made while a run is live that is then stopped goes over that run\'s own, which it continues', () => {
    const held = new NextRunOverrides();
    held.choose('S', { model: 'a', reasoning: 'high' });
    held.started('S');
    held.choose('S', { strategy: 'lead' });
    held.ended('S', 'stopped');
    expect(held.of('S')).toEqual({ model: 'a', reasoning: 'high', strategy: 'lead' });
    // At rest a further choice adds to what is held.
    held.choose('S', { model: 'b' });
    expect(held.of('S')).toEqual({ model: 'b', reasoning: 'high', strategy: 'lead' });
    held.started('S');
    held.ended('S', 'completed');
    expect(held.of('S')).toBeUndefined();
  });
});

describe('PD-CONFIG-020 clause 2 — what is known of a session\'s profile', () => {
  it('a session nobody can look up is not one on Standard', () => {
    const [known, other] = [asSessionId('S'), asSessionId('T')];
    const store = { getSession: (id: string) => (id === 'S' ? {} : undefined), getRunProfile: () => null } as unknown as StoreDal;
    expect(heldRunProfile(store, known)).toBeNull();
    expect(heldRunProfile(store, other)).toBe('unreadable');
    expect(heldRunProfile(undefined, known)).toBe('unreadable');
    expect(heldRunProfile(null, known)).toBe('unreadable');
  });
});
