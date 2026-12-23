import { cacheHitPercent, contextPercent, type AgentRecord, type ContextComposition, type ProviderRow, type SessionRecord } from '@rotaris/contracts';
import { COMPRESS_DESCRIPTION, COMPRESSING_LABEL, type ChatControlsHost } from './slash/host.js';

/**
 * PD-MONITOR-014 — the inspector's context, usage and provider view model. Pure, so every figure and every honest
 * unknown can be pinned without a DOM; a control renders only what these functions return and holds no telemetry
 * of its own, so switching the shown agent or session cannot leave stale figures behind.
 */
export const CONTEXT_CATEGORIES = [
  { key: 'messages', label: 'Messages & other' },
  { key: 'workspaceFiles', label: 'Workspace files' },
  { key: 'toolSchemas', label: 'Tool schemas' },
  { key: 'skillsCatalog', label: 'Skills catalog' },
  { key: 'systemInstructions', label: 'System instructions' },
] as const;
export type ContextCategoryKey = (typeof CONTEXT_CATEGORIES)[number]['key'];
export type ContextBand = 'ok' | 'warn' | 'fail';

export interface ContextCategoryRow {
  readonly key: ContextCategoryKey;
  readonly label: string;
  readonly tokenLabel: string;
  readonly spoken: string;
  readonly estimate: number | null;
}
export interface ContextSegment {
  readonly key: ContextCategoryKey;
  readonly label: string;
  /** Width as a percentage of the whole track (the filled share scaled against the capacity track). */
  readonly width: number;
}

const fmt = (n: number): string => n.toLocaleString();

/** PD-MONITOR-014: a recorded zero is known; an absent flag on a legacy record reads as known only above zero. */
export function contextKnown(agent: Pick<AgentRecord, 'contextUsed' | 'contextKnown'>): boolean {
  return agent.contextKnown ?? agent.contextUsed > 0;
}

/** PD-MONITOR-014 clause 1: `used / capacity · percent`, or em-dashes when no provider reading exists. */
export function contextSummary(agent: Pick<AgentRecord, 'contextUsed' | 'contextLimit' | 'contextKnown'>): string {
  const limit = fmt(agent.contextLimit);
  if (!contextKnown(agent)) return `— / ${limit} · —`;
  return `${fmt(agent.contextUsed)} / ${limit} · ${contextPercent(agent.contextUsed, agent.contextLimit)}%`;
}

/** REQ-MONITOR-087 as PD-MONITOR-014 narrows it: threshold tick and the warning/failure band of the summary ink. */
export function contextBand(agent: Pick<AgentRecord, 'contextUsed' | 'contextLimit' | 'contextKnown'>, thresholdPercent: number): { percent: number; threshold: number; band: ContextBand } {
  const threshold = Math.max(1, Math.min(100, Math.round(thresholdPercent)));
  if (!contextKnown(agent)) return { percent: 0, threshold, band: 'ok' };
  const percent = contextPercent(agent.contextUsed, agent.contextLimit);
  return { percent, threshold, band: percent >= threshold ? 'fail' : percent >= threshold * 0.75 ? 'warn' : 'ok' };
}

/** The five compact rows, in the directive's order; `—` where the composition was never measured. */
export function contextRows(composition: ContextComposition | null | undefined): readonly ContextCategoryRow[] {
  return CONTEXT_CATEGORIES.map(({ key, label }) => {
    const estimate = composition === null || composition === undefined ? null : composition[key];
    return {
      key, label, estimate,
      tokenLabel: estimate === null ? '—' : `~${fmt(estimate)}`,
      spoken: estimate === null ? 'not measured' : `approximately ${fmt(estimate)} tokens`,
    };
  });
}

/**
 * The stacked bar's segments: each category's share of the filled portion, where the filled portion is the real
 * `used / limit` percentage (REQ-MONITOR-045). When no composition or no reading exists the bar stays empty.
 */
export function contextSegments(composition: ContextComposition | null | undefined, used: number, limit: number, known: boolean): readonly ContextSegment[] {
  if (!known || composition === null || composition === undefined) return [];
  const filled = Math.max(0, Math.min(100, contextPercent(used, limit)));
  const total = CONTEXT_CATEGORIES.reduce((n, c) => n + composition[c.key], 0);
  if (!(filled > 0) || !(total > 0)) return [];
  const positive = CONTEXT_CATEGORIES.filter((c) => composition[c.key] > 0);
  let remaining = filled;
  return positive.map(({ key, label }, index) => {
    const share = index === positive.length - 1 ? remaining : Math.min(remaining, (composition[key] / total) * filled);
    remaining = Math.max(0, remaining - share);
    return { key, label, width: Math.round(share * 100) / 100 };
  });
}

export interface UsageRow {
  readonly label: 'Latest run' | 'Session total';
  readonly testId: 'latest' | 'session';
  readonly usage: string;
  readonly cache: string;
  readonly usageKnown: boolean;
  readonly cacheKnown: boolean;
}

/** PD-MONITOR-014 clause 3: latest-run and session-total usage/cache; an absent usage record is unknown, not zero. */
export function usageRows(session: SessionRecord | null): readonly UsageRow[] {
  if (session === null || session.usage === undefined) {
    return [
      { label: 'Latest run', testId: 'latest', usage: '—', cache: '—', usageKnown: false, cacheKnown: false },
      { label: 'Session total', testId: 'session', usage: '—', cache: '—', usageKnown: false, cacheKnown: false },
    ];
  }
  const total = session.tokenUsage.input + session.tokenUsage.output;
  const sessionCache = cacheHitPercent(session.usage.cacheRead, session.usage.cacheInput);
  const latest = session.usage.latestRun;
  const latestCache = latest === null ? null : cacheHitPercent(latest.cacheRead, latest.cacheInput);
  return [
    {
      label: 'Latest run', testId: 'latest',
      usage: latest === null ? '—' : `${fmt(latest.input + latest.output)} tok`, usageKnown: latest !== null,
      cache: latestCache === null ? '—' : `${latestCache}%`, cacheKnown: latestCache !== null,
    },
    {
      label: 'Session total', testId: 'session',
      usage: `${fmt(total)} tok`, usageKnown: true,
      cache: sessionCache === null ? '—' : `${sessionCache}%`, cacheKnown: sessionCache !== null,
    },
  ];
}

export interface ProviderQuotaWindowView {
  readonly label: string;
  readonly percent: number;
  readonly detail: string;
}
export interface ProviderQuotaView {
  readonly state: 'reported' | 'unavailable';
  readonly windows: readonly ProviderQuotaWindowView[];
  readonly detail: string;
}
export interface ProviderTelemetry {
  readonly providerId: string;
  readonly displayName: string;
  readonly descriptor: string;
  readonly plan: string | null;
  readonly quota: ProviderQuotaView;
}

/**
 * PD-MONITOR-014 clause 4: the provider of the shown model from the config snapshot's model-to-provider map, its real
 * provider row, and the quota windows the provider service read from supported provider data. Only derived readings
 * are drawn; when none exists the row says why, and no percentage is invented.
 */
export function providerTelemetry(model: string, modelProviders: Readonly<Record<string, string>>, providers: readonly ProviderRow[]): ProviderTelemetry {
  const prefix = model.includes('/') ? model.slice(0, model.indexOf('/')) : '';
  const mapped = model !== '' && Object.hasOwn(modelProviders, model) ? (modelProviders[model] ?? '') : '';
  const providerId = mapped !== '' ? mapped : prefix;
  const row = providerId === '' ? null : providers.find((p) => p.id === providerId) ?? null;
  if (model === '') {
    return { providerId: '', displayName: '—', descriptor: 'No model reported.', plan: null, quota: { state: 'unavailable', windows: [], detail: 'No model provider is named for this agent.' } };
  }
  if (row === null) {
    const name = providerId === '' ? model : providerId;
    return { providerId, displayName: name, descriptor: 'Provider details unavailable.', plan: null, quota: { state: 'unavailable', windows: [], detail: 'Provider details are unavailable for this model.' } };
  }
  const descriptor = !row.authenticated ? 'Not signed in' : row.local ? 'Local tool' : row.methodLabel;
  const reported = row.authenticated ? (row.quota?.windows ?? []).map((w) => ({ label: w.label, percent: w.percent, detail: w.detail })) : [];
  const quota: ProviderQuotaView = reported.length > 0
    ? { state: 'reported', windows: reported, detail: '' }
    : {
      state: 'unavailable', windows: [],
      detail: !row.authenticated ? `Sign in to ${row.displayName} to read its quota.`
        : row.id === 'claude-code' ? 'Claude Code usage is not read through the local tool.'
          : row.id === 'codex' || row.id === 'copilot' ? `No usage reading is available from ${row.displayName}.`
            : 'No provider usage reading is available.',
    };
  // A plan is a fact of a live sign-in: a signed-out provider's stored plan is not shown.
  return { providerId: row.id, displayName: row.displayName, descriptor, plan: row.authenticated ? row.plan ?? null : null, quota };
}

/**
 * PD-MONITOR-014 clauses 2 and 4: a pending Compact belongs to the session it was asked in; another session shown
 * meanwhile reads it as not pending, so `Compressing…` never follows a switch.
 */
export function compactPending(askedFor: string | null, shownSession: string): boolean {
  return askedFor !== null && askedFor === shownSession;
}

export const COMPACT_LABEL = 'Compact';
export const COMPACT_UNAVAILABLE_REASON = 'Context compression is unavailable in this window.';
export interface CompactState { readonly disabled: boolean; readonly label: string; readonly reason: string; readonly title: string }
/** PD-MONITOR-014 clause 2: the Compact action shares REQ-MONITOR-090's enablement, reason and in-progress wording. */
export function compactState(host: ChatControlsHost | null, pending: boolean): CompactState {
  if (host === null) return { disabled: true, label: COMPACT_LABEL, reason: COMPACT_UNAVAILABLE_REASON, title: COMPACT_UNAVAILABLE_REASON };
  if (host.runState !== 'running') return { disabled: true, label: COMPACT_LABEL, reason: host.noRunReason, title: host.noRunReason };
  if (pending) return { disabled: true, label: COMPRESSING_LABEL, reason: COMPRESSING_LABEL, title: COMPRESS_DESCRIPTION };
  return { disabled: false, label: COMPACT_LABEL, reason: '', title: COMPRESS_DESCRIPTION };
}
