import { describe, expect, it } from 'vitest';
import { calendarResetLabel, clampPercent, parseCodexUsage, parseCopilotUsage, parseUsageNumber, relativeResetLabel, resetAtMs } from './usage.js';

/** PD-MONITOR-014 / REQ-PROVIDER-123..127: supported provider quota parsing, rounding, reset labels and honest unknowns. */
describe('PD-MONITOR-014 — provider quota parsing', () => {
  const now = Date.UTC(2026, 11, 23, 0, 0, 0);

  it('parses only finite numeric values and rounds percentages half-up within 0–100', () => {
    expect(parseUsageNumber(12)).toBe(12);
    expect(parseUsageNumber(' 1,234.5 ')).toBe(1234.5);
    expect(parseUsageNumber(true)).toBeNull();
    expect(parseUsageNumber(null)).toBeNull();
    expect(parseUsageNumber('')).toBeNull();
    expect(clampPercent(12.5)).toBe(13);
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(150)).toBe(100);
  });

  it('renders the reset labels REQ-PROVIDER-127 names', () => {
    expect(relativeResetLabel(now + 30_000, now)).toBe('in <1m');
    expect(relativeResetLabel(now + 5 * 60_000, now)).toBe('in 5m');
    expect(relativeResetLabel(now + 2 * 3_600_000 + 15 * 60_000, now)).toBe('in 2h 15m');
    expect(relativeResetLabel(now + 3 * 86_400_000 + 4 * 3_600_000, now)).toBe('in 3d 4h');
    expect(relativeResetLabel(now - 1, now)).toBe('now');
    expect(calendarResetLabel(Date.UTC(2026, 1, 3))).toBe('Feb 3');
    expect(resetAtMs(1_700_000_000)).toBe(1_700_000_000_000);
    expect(resetAtMs('2026-12-31T00:00:00Z')).toBe(Date.UTC(2026, 11, 31));
  });

  it('reads Codex primary and secondary windows, skips unusable ones and labels by declared length', () => {
    const quota = parseCodexUsage({
      rate_limit: {
        primary_window: { used_percent: 12.5, limit_window_seconds: 18_000, reset_after_seconds: 3_600 },
        secondary_window: { used_percent: true, limit_window_seconds: 604_800 },
      },
    }, now);
    expect(quota?.windows).toEqual([{ label: 'Codex 5-hour window', percent: 13, detail: '87% remaining · resets in 1h' }]);
    expect(parseCodexUsage({ rate_limit: {} }, now)).toBeNull();
    expect(parseCodexUsage(null, now)).toBeNull();
    const fallback = parseCodexUsage({ rate_limit: { secondary_window: { used_percent: '40', reset_after_seconds: 0 } } }, now);
    expect(fallback?.windows[0]).toMatchObject({ label: 'Codex weekly window', percent: 40 });
  });

  it('reads Copilot premium interactions, unlimited plans, overage and incomplete payloads', () => {
    const normal = parseCopilotUsage({
      quota_snapshots: { premium_interactions: { entitlement: 300, remaining: 270, percent_remaining: '90', overage_count: 2 } },
      quota_reset_date_utc: '2026-12-31T00:00:00Z',
    }, now);
    expect(normal?.windows).toEqual([{ label: 'Copilot premium requests', percent: 10, detail: '90% remaining · resets Dec 31 · 2 overage' }]);
    expect(parseCopilotUsage({ quota_snapshots: { premium_interactions: { unlimited: true } } }, now)?.windows).toEqual([{ label: 'Unlimited', percent: 0, detail: 'No plan allowance cap' }]);
    expect(parseCopilotUsage({ quota_snapshots: { premium_interactions: { entitlement: 300 } } }, now)).toBeNull();
    expect(parseCopilotUsage({}, now)).toBeNull();
  });
});
