import { describe, expect, it } from 'vitest';
import { cacheHitPercent, usageTokens } from './usage.js';

/** PD-MONITOR-014 clause 3 with REQ-PROVIDER-127: denominator, clamping, half-up rounding, and unknown vs zero. */
describe('PD-MONITOR-014 — cache percentage and usage totals', () => {
  it('reads unknown when no request reported cached input, and a reported zero as 0%', () => {
    expect(cacheHitPercent(0, 0)).toBeNull();
    expect(cacheHitPercent(5, 0)).toBeNull();
    expect(cacheHitPercent(0, 1000)).toBe(0);
  });

  it('uses the reported input tokens as the denominator and rounds half-up after clamping', () => {
    expect(cacheHitPercent(250, 1000)).toBe(25);
    expect(cacheHitPercent(1, 8)).toBe(13); // 12.5 % rounds half-up
    expect(cacheHitPercent(1500, 1000)).toBe(100);
    expect(cacheHitPercent(-10, 1000)).toBe(0);
  });

  it('sums input and output for a usage figure', () => {
    expect(usageTokens({ input: 1200, output: 34 })).toBe(1234);
  });
});
