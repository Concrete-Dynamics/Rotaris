/**
 * PD-MONITOR-014 / REQ-PROVIDER-123..127: the subscription usage windows the provider service reads for the
 * inspector. Only derived display facts leave this module; the authorization stays in the provider service and
 * is never copied into a provider row, a payload returned to the renderer, or a log line.
 *
 * Supported here: Codex (`REQ-PROVIDER-124`) and Copilot (`REQ-PROVIDER-125`), whose sign-in credentials the
 * product itself stores. Claude Code's usage endpoint (`REQ-PROVIDER-126`) is not read: its sign-in belongs to
 * the local tool, and PD-PROVIDER-002 forbids the product reading or storing that credential.
 */

export interface ProviderQuotaWindow {
  readonly label: string;
  readonly percent: number;
  readonly detail: string;
}
export interface ProviderQuota {
  readonly windows: readonly ProviderQuotaWindow[];
}

/** REQ-PROVIDER-127: integers, floats and comma-grouped strings; booleans and non-finite values are rejected. */
export function parseUsageNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/,/g, '');
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/** REQ-PROVIDER-127: clamp to 0–100 and round half-up to a whole number. */
export function clampPercent(value: number): number {
  const clamped = Math.min(100, Math.max(0, value));
  return Math.floor(clamped + 0.5);
}

function formatNumber(value: number): string {
  return (Math.round(value * 100) / 100).toLocaleString('en-US');
}

/** A reset expressed as unix seconds, unix milliseconds, a numeric string or an ISO-8601 timestamp. */
export function resetAtMs(value: unknown): number | null {
  const source = typeof value === 'string' ? value.trim() : value;
  const n = parseUsageNumber(source);
  if (n !== null) return n > 1e12 ? n : n * 1000;
  if (typeof source === 'string' && source !== '') {
    const parsed = Date.parse(source);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** REQ-PROVIDER-127: "in <1m", "in Xd[ Yh]", "in Xh[ Ym]", "in Xm". */
export function relativeResetLabel(resetMs: number, nowMs: number): string {
  const diff = resetMs - nowMs;
  if (!(diff > 0)) return 'now';
  const totalMinutes = Math.floor(diff / 60_000);
  if (totalMinutes < 1) return 'in <1m';
  if (totalMinutes < 60) return `in ${totalMinutes}m`;
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    const minutes = totalMinutes % 60;
    return minutes > 0 ? `in ${totalHours}h ${minutes}m` : `in ${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `in ${days}d ${hours}h` : `in ${days}d`;
}

/** REQ-PROVIDER-127: "<Mon> <day>", read in UTC from the provider's date. */
export function calendarResetLabel(resetMs: number): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const d = new Date(resetMs);
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

function resetClause(reset: unknown, nowMs: number, calendar: boolean): string {
  const ms = resetAtMs(reset);
  if (ms === null) return '';
  return calendar ? ` · resets ${calendarResetLabel(ms)}` : ` · resets ${relativeResetLabel(ms, nowMs)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * REQ-PROVIDER-124: Codex's primary and secondary rate-limit windows, skipped individually when unusable.
 * Payload aliases are read tolerantly because the provider's respelled fields are not part of the product contract;
 * the labels and percentages follow the requirement's window lengths and rounding rule.
 */
export function parseCodexUsage(payload: unknown, nowMs: number): ProviderQuota | null {
  if (!isRecord(payload)) return null;
  const rate = isRecord(payload['rate_limit']) ? payload['rate_limit'] : payload;
  const primary = isRecord(rate['primary_window']) ? rate['primary_window'] : isRecord(rate['primary']) ? rate['primary'] : null;
  const secondary = isRecord(rate['secondary_window']) ? rate['secondary_window'] : isRecord(rate['secondary']) ? rate['secondary'] : null;
  const windows: ProviderQuotaWindow[] = [];
  for (const [window, fallback] of [[primary, 'Codex 5-hour window'], [secondary, 'Codex weekly window']] as const) {
    if (window === null) continue;
    const used = parseUsageNumber(window['used_percent'] ?? window['usedPercent'] ?? window['percent_used']);
    if (used === null) continue;
    const percent = clampPercent(used);
    const seconds = parseUsageNumber(window['limit_window_seconds'] ?? window['window_seconds']);
    const label = seconds === 18_000 ? 'Codex 5-hour window' : seconds === 604_800 ? 'Codex weekly window' : fallback;
    const resetAfter = parseUsageNumber(window['reset_after_seconds']);
    const reset = window['reset_at'] ?? window['resets_at'];
    let clause = resetClause(reset, nowMs, false);
    if (clause === '' && resetAfter !== null && resetAfter >= 0) clause = ` · resets ${relativeResetLabel(nowMs + resetAfter * 1000, nowMs)}`;
    windows.push({ label, percent, detail: `${100 - percent}% remaining${clause}` });
  }
  return windows.length > 0 ? { windows } : null;
}

/**
 * REQ-PROVIDER-125: Copilot's premium-interactions snapshot. One label for the allowance whatever the billing
 * arrangement; unlimited renders one zero-percent window with its stated cap.
 */
export function parseCopilotUsage(payload: unknown, nowMs: number): ProviderQuota | null {
  if (!isRecord(payload)) return null;
  const snapshots = isRecord(payload['quota_snapshots']) ? payload['quota_snapshots'] : null;
  const snap = snapshots !== null && isRecord(snapshots['premium_interactions']) ? snapshots['premium_interactions'] : null;
  if (snap === null) return null;
  if (snap['unlimited'] === true) return { windows: [{ label: 'Unlimited', percent: 0, detail: 'No plan allowance cap' }] };
  const entitlement = parseUsageNumber(snap['entitlement']);
  const remaining = parseUsageNumber(snap['remaining']);
  if (entitlement === null || remaining === null) return null;
  const used = entitlement - remaining;
  const reportedRemaining = parseUsageNumber(snap['percent_remaining']);
  const percent = clampPercent(reportedRemaining !== null ? 100 - reportedRemaining : entitlement > 0 ? (used / entitlement) * 100 : 0);
  const reset = resetClause(payload['quota_reset_date_utc'] ?? payload['quota_reset_date'], nowMs, true);
  const overage = parseUsageNumber(snap['overage_count']);
  const overageClause = overage !== null && overage > 0 ? ` · ${formatNumber(overage)} overage` : '';
  const detail = `${100 - percent}% remaining${reset}${overageClause}`;
  return { windows: [{ label: 'Copilot premium requests', percent, detail }] };
}
