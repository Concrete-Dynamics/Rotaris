import { describe, expect, it } from 'vitest';
import { cacheHitPercent } from '@rotaris/contracts';
import { Aggregates, parseUsageMetrics, sessionUsageOf } from './aggregates.js';

/** PD-MONITOR-014 clause 3: latest-run vs session cache/token figures, persisted and rehydrated. */
describe('PD-MONITOR-014 — usage and cache aggregates', () => {
  const row = { tokens_input: 100, tokens_output: 20, cost: '0', cost_qualifier: 'unknown' as const, tool_calls: 0, compressions: 0 };
  const priced = (input: number, output: number, cacheRead?: number) => ({ input, output, ...(cacheRead === undefined ? {} : { cacheRead }), pricing: 'unpriced' as const });

  it('keeps a run with no cached-input report unknown while a reported zero is zero; the denominator counts only reporting requests', () => {
    const a = Aggregates.rehydrate({ ...row, usage_metrics: '{}' });
    a.beginRun();
    expect(a.usage.latestRun).toEqual({ input: 0, output: 0, cacheRead: 0, cacheInput: 0 });
    expect(cacheHitPercent(a.usage.cacheRead, a.usage.cacheInput)).toBeNull();
    a.addRequest(priced(100, 5)); // provider reported no cached-input detail
    expect(a.usage.latestRun).toEqual({ input: 100, output: 5, cacheRead: 0, cacheInput: 0 });
    expect(a.usage.cacheInput).toBe(0);
    a.addRequest(priced(100, 5, 0)); // provider reported zero cached tokens
    expect(cacheHitPercent(a.usage.cacheRead, a.usage.cacheInput)).toBe(0);
    a.addRequest(priced(300, 5, 150));
    expect(a.usage.cacheRead).toBe(150);
    expect(a.usage.cacheInput).toBe(400);
    expect(cacheHitPercent(a.usage.cacheRead, a.usage.cacheInput)).toBe(38);
    expect(a.usage.latestRun).toEqual({ input: 500, output: 15, cacheRead: 150, cacheInput: 400 });
    expect(a.usagePayload().tokens).toEqual({ input: 600, output: 35, total: 635 });
  });

  it('restarts latest-run figures with a new run while session cache totals continue, and round-trips through usage_metrics', () => {
    const first = Aggregates.rehydrate({ ...row, usage_metrics: JSON.stringify({ v: 1, cacheRead: 120, cacheInput: 400, latestRun: { input: 999, output: 99, cacheRead: 7, cacheInput: 7 } }) });
    expect(sessionUsageOf(JSON.stringify({ v: 1, cacheRead: 120, cacheInput: 400, latestRun: null }))).toEqual({ latestRun: null, cacheRead: 120, cacheInput: 400 });
    first.beginRun();
    expect(first.usage.latestRun).toEqual({ input: 0, output: 0, cacheRead: 0, cacheInput: 0 });
    first.addRequest(priced(50, 2, 10));
    expect(first.usage.latestRun).toEqual({ input: 50, output: 2, cacheRead: 10, cacheInput: 50 });
    expect(first.usage.cacheRead).toBe(130);
    expect(first.usage.cacheInput).toBe(450);
    const patch = first.patch();
    expect(sessionUsageOf(patch.usage_metrics)).toEqual({ latestRun: { input: 50, output: 2, cacheRead: 10, cacheInput: 50 }, cacheRead: 130, cacheInput: 450 });
  });

  it('reads malformed or absent stored usage as no recorded cache and no run', () => {
    expect(parseUsageMetrics(undefined)).toEqual({ v: 1, cacheRead: 0, cacheInput: 0, latestRun: null });
    expect(parseUsageMetrics('not json')).toEqual({ v: 1, cacheRead: 0, cacheInput: 0, latestRun: null });
    expect(parseUsageMetrics(JSON.stringify({ cacheRead: 'x', latestRun: { input: -1 } }))).toEqual({ v: 1, cacheRead: 0, cacheInput: 0, latestRun: { input: 0, output: 0, cacheRead: 0, cacheInput: 0 } });
  });
});
