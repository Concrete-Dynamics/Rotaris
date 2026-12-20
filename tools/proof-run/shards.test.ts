import { expect, it } from 'vitest';
import { assigned, matrix, shards } from './shards.mjs';
import { PROOFS } from '../proof-registry/registry.mjs';

it('assigns every suite once, independent of input order, including unmeasured suites', () => {
  const ids = [...PROOFS.map((p) => p.id), 'new-proof'];
  const groups = shards(ids);
  expect(groups).toHaveLength(8);
  expect(groups).toEqual(shards([...ids].reverse()));
  expect(groups.flat().sort()).toEqual([...ids].sort());
  expect(groups.every((g) => g.length > 0)).toBe(true);
});

it('keeps small plans on one runner, and separates expensive suites', () => {
  expect(shards([])).toEqual([[]]);
  expect(shards(['git-proof', 'driver-proof'])).toEqual([['git-proof', 'driver-proof']]);
  expect(shards(['resilience-proof', 'code-intel-proof', 'git-proof'])).toEqual([
    ['code-intel-proof'], ['resilience-proof', 'git-proof'],
  ]);
});

it('rejects missing workers, repeated indices and invalid assignments', () => {
  const groups = [['git-proof'], ['driver-proof']];
  const env = { PROOF_INDEX: '1', PROOF_MATRIX: matrix(groups), PROOF_COUNT: '2' };
  expect(assigned(groups, env)).toEqual(['driver-proof']);
  for (const change of [{ PROOF_MATRIX: '[1,1]' }, { PROOF_COUNT: '1' }, { PROOF_INDEX: '2' }, { PROOF_INDEX: '' }]) {
    expect(() => assigned(groups, { ...env, ...change })).toThrow(/matrix/);
  }
});
