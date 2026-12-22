import { describe, expect, it } from 'vitest';
import { MONEY_LIMIT_MAX, RunLimitsChangeSchema, RunLimitsChoiceSchema } from './run-limits.js';

describe('PD-ORCH-027: the limits chosen for one run', () => {
  it('takes a decimal above zero and a whole number of tokens, either alone', () => {
    for (const ok of [{ money: '5' }, { money: '0.25' }, { tokenUsage: 1 }, { money: '5.00', tokenUsage: 200_000 }, {}]) expect(RunLimitsChoiceSchema.safeParse(ok).success, JSON.stringify(ok)).toBe(true);
  });

  it('refuses what is no limit: zero, a negative, a word, a number for money, a fraction of a token, an unknown key', () => {
    for (const bad of [{ money: '0' }, { money: '-1' }, { money: 'five' }, { money: 5 }, { tokenUsage: 0 }, { tokenUsage: 1.5 }, { tokenUsage: '5' }, { month: '5' }, { money: `1${'0'.repeat(MONEY_LIMIT_MAX)}` }]) {
      expect(RunLimitsChoiceSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('a change returns a limit to the setting with null, and names at least one', () => {
    expect(RunLimitsChangeSchema.parse({ money: null })).toEqual({ money: null });
    expect(RunLimitsChangeSchema.safeParse({}).success).toBe(false);
    expect(RunLimitsChangeSchema.safeParse({ money: null, provider: 80 }).success).toBe(false);
  });
});
