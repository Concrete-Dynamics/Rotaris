import { describe, expect, it } from 'vitest';
import { priceRequest } from './pricing.js';
import { limitAtEndWords, limitAtGateWords, limitPauseWords, nearLimitWords, NO_RUN_LIMITS, RunLimitsCount, type RunLimits } from './run-limits.js';

const reported = (cost: string, currency?: string, tokens = 0) => priceRequest({ input: tokens, output: 0, cost, ...(currency === undefined ? {} : { currency }) }, null);
const unpriced = (input: number, output: number) => priceRequest({ input, output }, null);
const money = (limit: string): RunLimits => ({ money: limit, tokens: null });
const tokens = (limit: number): RunLimits => ({ money: null, tokens: limit });

describe('PD-ORCH-027: what a run has used', () => {
  it('clause 2: input and output tokens both count, and the figures of priced requests add up exactly', () => {
    const c = RunLimitsCount.from(null);
    c.add(priceRequest({ input: 600, output: 200 }, { input: '0.0001', output: '0.0002' }));
    c.add(reported('0.1', undefined, 200));
    expect(c.reaching({ money: '0.2', tokens: 1_000 }, 100)).toEqual([{ kind: 'money', sum: '0.2000', limit: '0.2', currency: '' }, { kind: 'tokens', sum: 1_000, limit: 1_000 }]);
    expect(c.reaching({ money: '0.2001', tokens: 1_001 }, 100)).toEqual([]);
  });

  it('clause 3: a request with no figure counts its tokens and no money, and none is invented for it', () => {
    const c = RunLimitsCount.from(null);
    c.add(unpriced(900_000, 100_000));
    expect(c.reaching(money('0.000001'), 80)).toEqual([]);
    expect(c.reaching(tokens(1_000_000), 100)).toHaveLength(1);
    c.add(reported('1'));
    expect(c.reaching(money('1'), 100)).toEqual([{ kind: 'money', sum: '1', limit: '1', currency: '' }]);
  });

  it('clause 4: each currency has its own sum against the one number; two that together pass it have not', () => {
    const c = RunLimitsCount.from(null);
    c.add(reported('3', 'USD'));
    c.add(reported('3', 'eur'));
    c.add(reported('3'));
    expect(c.reaching(money('5'), 100)).toEqual([]);
    c.add(reported('2.5', 'usd '));
    expect(c.reaching(money('5'), 100)).toEqual([{ kind: 'money', sum: '5.5', limit: '5', currency: 'USD' }]);
  });

  it('a figure the product priced itself names no currency, whatever the usage carried beside its tokens', () => {
    const c = RunLimitsCount.from(null);
    c.add(priceRequest({ input: 10, output: 0, currency: 'USD' }, { input: '1', output: '1' }));
    expect(c.reaching(money('10'), 100)).toMatchObject([{ currency: '' }]);
  });

  it('counts nothing for an attempt the provider counted nothing for', () => {
    expect(RunLimitsCount.from(null).add(unpriced(0, 0))).toBe(false);
    expect(RunLimitsCount.from(null).add(unpriced(0, 1))).toBe(true);
  });

  it('clause 5: 80 percent is told once per limit, and not for a limit already reached', () => {
    const c = RunLimitsCount.from(null);
    const limits = { money: '10', tokens: 100 };
    c.add(reported('7.99', undefined, 79));
    expect(c.takeNear(limits)).toEqual([]);
    c.add(reported('0.01', undefined, 21));
    // The tokens passed 80 and 100 in one request: their pause says so, and no notice of 80 percent does.
    expect(c.takeNear(limits)).toEqual([[{ kind: 'money', sum: '8.00', limit: '10', currency: '' }]]);
    expect(c.takeNear(limits)).toEqual([]);
    expect(RunLimitsCount.from(c.encode()).takeNear(limits)).toEqual([]);
  });

  it('clauses 1 and 7: a limit chosen for the run stands over the setting, one at a time, and null returns it', () => {
    const c = RunLimitsCount.from(null);
    const settings = { money: '5', tokens: 100 };
    expect(c.under(settings)).toEqual(settings);
    c.choose({ money: '9' });
    expect(c.under(settings)).toEqual({ money: '9', tokens: 100 });
    c.choose({ tokenUsage: 400 });
    c.choose({ money: null });
    expect(c.under(settings)).toEqual({ money: '5', tokens: 400 });
    expect(c.under(NO_RUN_LIMITS)).toEqual({ money: null, tokens: 400 });
  });

  it('clause 2: a run at rest is read back whole; the run after an ended one starts at zero with nothing chosen', () => {
    const c = RunLimitsCount.from(null);
    c.choose({ money: '9' });
    c.add(reported('4', 'USD', 50));
    const again = RunLimitsCount.from(c.encode()).begin();
    expect(again.reaching({ money: '4', tokens: 50 }, 100)).toHaveLength(2);
    expect(again.choice).toEqual({ money: '9', tokenUsage: null });
    again.end();
    expect(again.choice).toBeNull();
    const next = RunLimitsCount.from(again.encode()).begin();
    expect(next.reaching({ money: '0.0001', tokens: 1 }, 80)).toEqual([]);
    expect(next.under(NO_RUN_LIMITS)).toEqual(NO_RUN_LIMITS);
    // A limit chosen between two runs is the next one's.
    again.choose({ tokenUsage: 7 });
    expect(RunLimitsCount.from(again.encode()).begin().choice).toEqual({ money: null, tokenUsage: 7 });
  });

  it('a column no build wrote reads as a run that counted nothing', () => {
    for (const text of ['', '{', '[]', 'null', '7', '{"tokens":-4,"money":{"USD":"free"},"chosen":{"money":"0","tokens":0},"told":"money"}']) {
      const c = RunLimitsCount.from(text);
      expect(c.reaching({ money: '0.0001', tokens: 1 }, 1), text).toEqual([]);
      expect(c.choice, text).toBeNull();
    }
  });
});

describe('PD-ORCH-027 clauses 5 and 6: the words name the limit and the sum', () => {
  const spent = { kind: 'money', sum: '5.0231', limit: '5', currency: '' } as const;
  const used = { kind: 'tokens', sum: 203_112, limit: 200_000 } as const;
  it('the pause: one wording for the notice and the row', () => {
    expect(limitPauseWords([spent])).toEqual({
      headline: 'Run paused at its money limit',
      detail: 'The run spent 5.02 of its money limit of 5.00. It can continue once the limit is raised.',
      row: 'Run paused: it spent 5.02 of its money limit of 5.00. It can continue once the limit is raised.',
    });
    expect(limitPauseWords([{ ...spent, currency: 'USD' }, used]).detail).toBe('The run spent 5.02 USD of its money limit of 5.00 USD and used 203,112 of its limit of 200,000 tokens. It can continue once the limits are raised.');
    expect(limitPauseWords([{ ...spent, currency: 'USD' }, { ...spent, currency: 'EUR' }]).headline).toBe('Run paused at its money limit');
  });
  it('a limit finer than two places is shown as it was stated, never rounded into another number', () => {
    expect(limitPauseWords([{ ...spent, sum: '2.505', limit: '2.505' }]).row).toContain('of its money limit of 2.505.');
    expect(limitPauseWords([{ ...spent, sum: '0.00002', limit: '0.00001' }]).row).toContain('spent < 0.0001 of its money limit of 0.00001.');
  });
  it('80 percent, a run that was finished and one that waits at its plan', () => {
    expect(nearLimitWords([used])).toEqual({ headline: 'Run reached 80% of its token limit', detail: 'The run used 203,112 of its limit of 200,000 tokens. It pauses when the limit is reached.' });
    expect(limitAtEndWords([used]).row).toBe('The run used 203,112 of its limit of 200,000 tokens. Its work was already finished, so nothing was paused.');
    expect(limitAtGateWords([used]).row).toContain('Its plan is ready for your decision');
  });
});
