import { describe, expect, it } from 'vitest';
import { BUILT_IN_ROLE_NAMES } from '@rotaris/contracts';
import { ROLE_LABELS, roleDescription, roleDisplayName } from './persona-names.js';

/** PD-CONFIG-011 revision 2: a persona is named by its display name with its identifier beside it, on every Settings page. */
describe('persona display names (PD-CONFIG-011 revision 2)', () => {
  const personas = [...BUILT_IN_ROLE_NAMES, 'intent-classifier'];

  it('names the fourteen personas Rotaris ships, Intent Classifier among them', () => {
    expect(personas).toHaveLength(14);
    expect(Object.keys(ROLE_LABELS).sort()).toEqual([...personas].sort());
    for (const id of personas) expect(roleDisplayName(id), id).not.toBe(id);
    expect(roleDisplayName('intent-classifier')).toBe('Intent Classifier');
    expect(roleDisplayName('coding-agent')).toBe('Coding Agent');
  });

  it('returns an unknown identifier as it is', () => {
    expect(roleDisplayName('release-captain')).toBe('release-captain');
  });

  it('describes a persona by its own purpose first, then the built-in sentence, then its identifier', () => {
    expect(roleDescription({ role: 'tester', purpose: 'Runs the suite.' })).toBe('Runs the suite.');
    expect(roleDescription({ role: 'tester', purpose: null })).toBe('Writes and runs tests using file editing and terminal access.');
    expect(roleDescription({ role: 'release-captain', purpose: null })).toBe('Configured role release-captain.');
  });
});
