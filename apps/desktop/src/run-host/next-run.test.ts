import { describe, expect, it } from 'vitest';
import { asSessionId } from '@rotaris/kernel';
import type { StoreDal } from '@rotaris/store';
import { heldRunProfile, lapsedChoice, NextRunOverrides } from './next-run.js';

describe('PD-CONFIG-021 clause 1 — the choices a session holds for its next run', () => {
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

describe('PD-CONFIG-021 clause 1 — a persona, and the open iteration that goes on as its own', () => {
  it('one chosen while the run was live is let go with what was chosen for it, and the strategy beside it stands', () => {
    const held = new NextRunOverrides();
    held.choose('S', { model: 'a' });
    held.started('S');
    held.choose('S', { strategy: 'lead' });
    held.choose('S', { persona: 'second' });
    held.choose('S', { model: 'b', reasoning: 'high' });
    const lapsed = held.ended('S', 'paused', 'first');
    expect(lapsed).toEqual({ persona: 'second', model: 'b', reasoning: 'high' });
    expect(lapsedChoice(lapsed!, 'first').detail).toContain('goes on as “first”, so “second” with model “b” and reasoning “high” was not taken');
    expect(held.of('S')).toEqual({ model: 'a', strategy: 'lead' });
    // Told once: the store's word and the run's own result both settle the same rest.
    expect(held.ended('S', 'paused', 'first')).toBeNull();
  });

  it('with no iteration open it is the next run\'s, and the persona that goes on may be chosen again at no cost', () => {
    const held = new NextRunOverrides();
    held.started('S');
    held.choose('S', { persona: 'second', model: 'b' });
    expect(held.ended('S', 'failed')).toBeNull();
    expect(held.of('S')).toEqual({ persona: 'second', model: 'b' });
    held.choose('T', { model: 'a' });
    held.started('T');
    held.choose('T', { persona: 'first' });
    expect(held.ended('T', 'paused', 'first')).toBeNull();
    held.choose('T', { persona: 'first' }, 'first');
    expect(held.of('T')).toEqual({ model: 'a' });
    held.choose('U', { persona: 'first' }, 'first');
    expect(held.of('U')).toBeUndefined();
  });

  it('L2 — choosing the persona the next run is already shown as changes nothing, its model least of all', () => {
    const held = new NextRunOverrides();
    held.choose('S', { persona: 'second', model: 'standard' });
    held.started('S');
    held.choose('S', { persona: 'second' }, 'second');
    expect(held.of('S')).toEqual({ persona: 'second', model: 'standard' });
    held.ended('S', 'completed');
    expect(held.of('S')).toBeUndefined();
  });

  it('S1 — a run that never started ends nothing', () => {
    const held = new NextRunOverrides();
    held.choose('S', { model: 'a' });
    expect(held.ended('S', 'completed')).toBeNull();
    held.choose('S', { reasoning: 'high' });
    expect(held.of('S')).toEqual({ model: 'a', reasoning: 'high' });
  });
});

describe('PD-CONFIG-021 clause 2 — what is known of a session\'s profile', () => {
  it('a session nobody can look up is not one on Standard', () => {
    const [known, other] = [asSessionId('S'), asSessionId('T')];
    const store = { getSession: (id: string) => (id === 'S' ? {} : undefined), getRunProfile: () => null } as unknown as StoreDal;
    expect(heldRunProfile(store, known)).toBeNull();
    expect(heldRunProfile(store, other)).toBe('unreadable');
    expect(heldRunProfile(undefined, known)).toBe('unreadable');
    expect(heldRunProfile(null, known)).toBe('unreadable');
  });
});
