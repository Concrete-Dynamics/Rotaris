import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTEXT_CAPACITY, type AgentRecord, type RepositoryState, type SessionListItemPayload, type SessionRecord } from '@rotaris/contracts';
import { clampRight, costLabelParts, OVERVIEW_DIVIDER_WIDTH, OVERVIEW_EMPTY_HINT, OVERVIEW_LOADING_LABEL, OVERVIEW_NO_PROVIDER_HINT, OVERVIEW_NO_TOKEN_HISTORY, OVERVIEW_OPEN_SETTINGS, OVERVIEW_NO_SESSION_CAPTION, OVERVIEW_PROPOSALS_HINT, OVERVIEW_SESSIONS_FAILED, OverviewView, type OverviewProps } from './OverviewView.js';
import { NEXT_RUN_STRATEGY_PREFIX, OPEN_RUNTIME_SETTINGS, type DelegationProps } from './DelegationCards.js';
import { AGENT_TABLE_COLUMNS } from './AgentTable.js';

/**
 * The Overview audit of 2026-11-02 (`docs/design/briefs/overview.md`), executed 2026-11-03: each case pins one item's or one
 * predicted row's repair in the rendered markup or in `shell.css`, so the number the brief says must move cannot move back.
 * Structure stays the specification's (REQ-MONITOR-164..174); only the drawing changed.
 */
const session = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: 's1', executionStatus: 'completed', workspaceRoot: 'C:\\ws', createdAt: 'x', updatedAt: '2026-11-03T10:00:57.000Z', historyOpen: true, truncation: { truncated: false, droppedCount: 0, cap: null, lastTrimAt: null }, agents: [], pendingApprovals: [], pendingQuestions: [],
  tokenUsage: { input: 200, output: 136 }, cost: '0.0028', stopReason: null, runType: 'task_run', improvementArtifactIds: [], runStartedAt: '2026-11-03T10:00:00.000Z', iterationsCompleted: 1, summary: null, permissionMode: 'autonomous', sandboxed: false, sandboxBackend: '', backgroundSessions: 0, intent: null, queuedPrompts: [], todo: null, childTodos: {}, messageLimit: null, pausedAtCount: null, planGate: null, planReleased: false, resumable: null,
  usageHistory: [['2026-11-03T10:00:07.000Z', 100], ['2026-11-03T10:00:14.000Z', 336]], costLabel: { text: '0.0028 at configured rates', qualifier: 'configured' }, toolCalls: { total: 2, agents: 1, byTool: [{ tool: 'read_file', count: 2 }] }, worktreeBranch: null, wait: null, modelOverrides: [], excludedModels: [], compression: null, entryContext: { used: 0, limit: DEFAULT_CONTEXT_CAPACITY }, entryTools: { resolved: [], called: [], active: [] }, artifacts: [], entryRoots: [], entryPersona: null, entryModelKey: null, entryStalledSeconds: null, entryToolCalls: null, compressions: 0,
  ...over,
});
const agent = (over: Partial<AgentRecord> = {}): AgentRecord => ({
  id: 'bg_00000001', name: 'helper', givenName: 'Helper', persona: 'coding-agent', state: 'succeeded', presentationState: 'done', parentId: 'root:1', dependencies: [], activity: 'do the thing', model: 'scripted/alpha',
  depth: 1, background: true, category: 'quick', spawnedAt: '2026-11-03T10:00:05.000Z', completedAt: '2026-11-03T10:00:55.000Z', toolCalls: 1, delegationTask: 'do the thing', reasoning: 'medium', contextUsed: 1000, contextLimit: DEFAULT_CONTEXT_CAPACITY,
  grantedTools: ['read_file'], calledTools: ['read_file'], activeTools: [], delegationSessionId: null, inheritedContext: '', live: false, grantRecorded: true, grantedMcp: {}, mcpServers: [], compressions: 0, interruption: null, stalledSeconds: null, timedOut: null, ...over,
});
const row = (over: Partial<SessionListItemPayload> = {}): SessionListItemPayload => ({ sessionId: 's1', label: 'Exercise the overview.', status: 'completed', branch: 'main', relativeTime: 'now', detail: 'C:\\ws', awaitingInput: false, stale: false, tokens: 336, durationLabel: '0:57', busy: false, requirementId: null, worktree: null, checkpointCount: 0, unreadable: null, name: null, title: null, pinned: false, archivedAt: null, unlandedFiles: null, ...over });
const repository: RepositoryState = { gitAvailable: true, isRepository: true, branch: 'main', base: null, ahead: 0, behind: 0, touched: 1, uncommitted: 0, failed: [], readMs: 12 };
const ok = async () => ({ ok: true as const });
const delegation = (over: Partial<DelegationProps> = {}): DelegationProps => ({
  session: null, runLevel: null, resting: false, recovery: false, selectedAgentId: null, onSelect: () => undefined, nowIso: null, strategy: 'orchestrator', onOpenRuntimeSettings: () => undefined,
  onPause: ok, onCancelAgent: ok, onCancelRun: ok, onOpen: () => undefined, onPopOut: () => undefined, refresh: null, ...over,
});
const baseProps = (): Omit<OverviewProps, 'delegation'> => ({
  session: null, sessions: [], sessionsState: 'idle', sessionsError: null, repository, caps: { depth: 3, fanOut: 4 }, layout: undefined, onLayout: () => undefined, nowIso: '2026-11-03T10:01:00.000Z',
  onListSessions: () => undefined, onNewSession: ok, onRefresh: () => undefined, onOpenSession: () => undefined, onContinueSession: () => undefined, onGoTo: () => undefined, providerAuthenticated: true, onOpenSettings: () => undefined,
  improvements: [], onOpenProposal: () => undefined, onReviewProposal: ok, reducedMotion: false,
});
const render = (over: Partial<OverviewProps> = {}) => renderToStaticMarkup(createElement(OverviewView, {
  ...baseProps(), delegation: delegation({ session: over.session ?? null }),
  ...over,
}));
const count = (html: string, needle: string) => html.split(needle).length - 1;
const css = readFileSync(new URL('./shell.css', import.meta.url), 'utf8');
const rule = (selector: string) => css.split('\n').find((line) => line.startsWith(`${selector} {`)) ?? '';

describe('the Overview header (REQ-MONITOR-164)', () => {
  it('spells the status as the lower-case REQ-NOTIFY-048 member, as the sessions card does — item 15', () => {
    const html = render({ session: session(), sessions: [row()] });
    expect(html).toContain('session Exercise the overview. · completed · ');
    expect(html).not.toContain('· Completed ·');
    expect(html).toContain('class="visually-hidden">completed<');
  });
  it('puts the title and the session label in one baseline group, before the two controls — item 14', () => {
    const html = render();
    expect(html).toMatch(/<div class="overview__heading"><h1 class="display overview__title">Overview<\/h1><span class="page-header-sub overview__session mono" data-testid="overview-session">No session is active<\/span><\/div><span class="overview__spacer">/);
    expect(rule('.overview__heading')).toContain('align-items: baseline');
    expect(rule('.overview__heading')).toContain('gap: var(--rt-space-3)');
  });
});

describe('the body with nothing listed and no session (REQ-MONITOR-165; audit P1, P3, items 3 and 12)', () => {
  it('draws the onboarding empty state once a read settled on zero sessions, its one control secondary and in the action slot', () => {
    const html = render({ sessionsState: 'idle' });
    expect(html).toContain('data-testid="overview-empty"');
    expect(html).toContain('class="empty-state-title">Nothing to show yet<');
    expect(html).toMatch(/<div class="empty-state-action"><button type="button" class="btn btn-secondary"[^>]*>Open Workspace<\/button><\/div>/);
    // §1.7, item 3: "New session" is the view's one filled control in every state.
    expect(count(html, 'btn btn-primary')).toBe(1);
    expect(html).not.toContain('data-testid="overview-loading"');
    expect(rule('.empty-state-action')).toContain('margin-top: var(--rt-space-2)');
  });
  it('draws one spinner named for its wait while the first read is pending — never the empty state, never a zero grid (P3)', () => {
    const html = render({ sessionsState: 'loading' });
    expect(html).toContain('data-testid="overview-loading"');
    expect(html).toContain(`aria-label="${OVERVIEW_LOADING_LABEL}"`);
    expect(html).toContain('data-ui-component="Spinner"');
    expect(html).not.toContain('data-testid="overview-empty"');
    expect(html).not.toContain('data-testid="overview-tokens"');
  });
  it('draws a refused read as the sessions card\'s own cell, not as an empty store (P1)', () => {
    const html = render({ sessionsState: 'error', sessionsError: 'The session store for this workspace is not where it is kept' });
    expect(html).not.toContain('data-testid="overview-empty"');
    expect(html).toContain('data-testid="overview-sessions-failed"');
    expect(html).toContain(`<p class="card-body">${OVERVIEW_SESSIONS_FAILED}</p>`);
    expect(html).toContain('data-testid="overview-sessions-failed-detail">The session store for this workspace is not where it is kept<');
    expect(html).toMatch(/<button type="button" class="btn btn-secondary btn-compact"[^>]*>Read again<\/button>/);
    expect(count(html, 'btn btn-primary')).toBe(1);
  });
});

describe('the three session-scoped cards with sessions listed and none focused (REQ-MONITOR-166/167/169; audit P4)', () => {
  it('draws a dash in every figure and one sentence as the caption, and keeps the Repository card\'s workspace figures', () => {
    const html = render({ sessions: [row()] });
    expect(html).toContain('data-testid="overview-tokens">—<');
    expect(html).toContain('data-testid="overview-tool-calls">—<');
    expect(html).toContain('data-testid="overview-agent-count">—<');
    expect(html).toContain('data-testid="overview-agent-caps"><span><span class="ov-caption__unit">depth — / no limit</span> · <span class="ov-caption__unit">fan-out — / 4</span></span></div>');
    expect(count(html, OVERVIEW_NO_SESSION_CAPTION)).toBe(3);
    expect(html).not.toContain('across 0 agents');
    expect(html).not.toContain('running 0 · waiting 0');
    expect(html).toContain('data-testid="overview-repo-touched"><span><span class="ov-caption__unit"><span class="mono">1</span> file touched</span> · <span class="ov-caption__unit"><span class="mono">0</span> uncommitted</span></span></div>');
    // The sentence is prose: no figure in it is set in the data face (the audit's taste note on prose in mono).
    expect(html).toContain(`<div class="card-meta" data-testid="overview-tool-agents"><span>${OVERVIEW_NO_SESSION_CAPTION}</span></div>`);
  });
});

describe('the populated cards (REQ-MONITOR-166..169; audit items 4, 5, 6, 13, 16)', () => {
  const html = render({ session: session({ agents: [agent()] }), sessions: [row()] });
  it('sets every figure a caption carries in the mono face, the prose in the body face, each figure one unit with its word — item 5, UIR-201', () => {
    expect(html).toContain('<div class="card-meta"><span data-testid="overview-cost" data-qualifier="configured"><span class="ov-caption__unit"><span class="mono">0.0028</span> at configured rates</span></span></div>');
    expect(html).toContain('<div class="card-meta" data-testid="overview-tool-agents"><span>across <span class="mono">1</span> agent</span></div>');
    expect(html).toContain('<div class="card-meta" data-testid="overview-repo-touched"><span><span class="ov-caption__unit"><span class="mono">1</span> file touched</span> · <span class="ov-caption__unit"><span class="mono">0</span> uncommitted</span></span></div>');
    expect(html).toContain('<span class="card-meta"><span><span class="mono">1</span> listed</span></span>');
    expect(html).toContain('<div class="card-meta mono" data-testid="overview-agent-caps"><span><span class="ov-caption__unit">depth 1 / no limit</span> · <span class="ov-caption__unit">fan-out 0 / 4</span></span></div>');
    expect(rule('.ov-caption__unit')).toContain('white-space: nowrap');
    expect(costLabelParts('< 0.0001 at configured rates')).toEqual({ figure: '< 0.0001', rest: ' at configured rates' });
    expect(costLabelParts('price not established')).toEqual({ figure: '', rest: 'price not established' });
  });
  it('draws REQ-MONITOR-168\'s markers as Phosphor arrows beside the numerals, the words carrying the direction — item 6', () => {
    expect(html).toContain('<span class="ov-kpi__count"><i class="ph ph-arrow-up ov-kpi__marker" aria-hidden="true"></i><span class="kpi-value">0</span><span class="kpi-unit">ahead</span></span><span class="ov-kpi__count"><i class="ph ph-arrow-down ov-kpi__marker" aria-hidden="true"></i><span class="kpi-value">0</span><span class="kpi-unit">behind</span></span>');
    expect(html).not.toContain('↑');
    expect(html).not.toContain('↓');
    expect(rule('.ov-kpi__marker')).toContain('font-size: var(--rt-icon-size)');
  });
  it('draws the tree row\'s dot with the design StatusDot in the done state, and publishes the kicker keyline on the graph card\'s first dot, the run row\'s — items 4 and 13, PD-MONITOR-009', () => {
    expect(html).toContain('<span class="card-kicker" data-ui="overview-agents-kicker" data-ui-contract="[]">Delegation graph</span>');
    expect(html).toMatch(/data-testid="mission-run-row"[^>]*><span class="status-dot" data-state="[a-z]+" aria-hidden="true" data-ui-component="StatusDot" data-ui="overview-agents-first-dot" data-ui-contract="\[\{&quot;kind&quot;:&quot;align-x&quot;,&quot;target&quot;:&quot;overview-agents-kicker&quot;,&quot;edge&quot;:&quot;left&quot;,&quot;tolerance&quot;:1\}\]">/);
    expect(html).toContain('<span class="status-dot" data-state="done" aria-hidden="true" data-ui-component="StatusDot">');
    expect(html).not.toContain('agent-row__dot');
    expect(css).not.toMatch(/^\.agent-row__dot/m);
    expect(rule('.mission__graph .agent-row')).toContain('column-gap: 0');
    expect(rule('.mission__graph .agent-row__prefix:empty + .status-dot')).toContain('margin-inline-start: 0');
    expect(rule('.mission__run-row')).toContain('margin-inline-start: calc(-1 * (var(--agent-row-rule) + var(--agent-row-pad)))');
    expect(rule('.mission__graph')).toContain('--agent-row-rule: 3px; --agent-row-pad: 6px;');
  });
  it('publishes one card-to-card gap on both columns, --rt-space-4 — item 16', () => {
    const contract = 'data-ui-contract="[{&quot;kind&quot;:&quot;spacing-token&quot;,&quot;property&quot;:&quot;gap&quot;,&quot;token&quot;:&quot;--rt-space-4&quot;}]"';
    expect(html).toContain(`<div class="overview__left" data-ui="overview-left" ${contract}>`);
    expect(html).toContain(`data-ui="overview-right" ${contract}>`);
    expect(rule('.overview__right')).toContain('gap: var(--rt-space-4)');
    expect(rule('.overview__left')).toContain('gap: var(--rt-space-4');
    expect(rule('.overview__metrics')).toContain('gap: var(--rt-space-3');
  });
  it('draws the empty proposals as the card\'s own body, without a second frame or the grid motif — item 10', () => {
    const card = html.slice(html.indexOf('aria-label="Improvement proposals"'));
    expect(card).toContain('<div class="ov-card__empty" data-testid="overview-proposals-empty"><span class="empty-state-title">No proposals</span>');
    expect(card).toContain(`<p class="card-body ov-card__empty-hint" data-testid="overview-proposals-hint">${OVERVIEW_PROPOSALS_HINT.replaceAll("'", '&#x27;')}</p>`);
    expect(card).not.toContain('rt-dot-grid-bg');
    expect(card).not.toContain('data-ui-component="EmptyState"');
    expect(rule('.ov-card__empty-hint')).toContain('max-width: var(--rt-prose-measure)');
  });
});

describe('the seam between the columns (REQ-MONITOR-165; audit item 9)', () => {
  it('is the --rt-space-4 track in the template and the stylesheet, and the clamp knows its width', () => {
    const html = render({ sessions: [row()] });
    expect(html).toContain('grid-template-columns:minmax(320px, 1fr) var(--rt-space-4) 340px');
    expect(rule('.overview__divider')).toContain('width: var(--rt-space-4)');
    expect(rule('.overview__body')).toContain('var(--rt-space-4) 340px');
    expect(OVERVIEW_DIVIDER_WIDTH).toBe(16);
    expect(clampRight(560, 880)).toBe(880 - 320 - OVERVIEW_DIVIDER_WIDTH);
  });
});

describe('the onboarding empty state under the provider precondition (OQ-537; audit item 2)', () => {
  it('with no provider authenticated keeps the title, states REQ-WORKSPACE-152 (3)\'s two facts and offers Open Settings at models', () => {
    let opened: string | null = null;
    const html = render({ providerAuthenticated: false, onOpenSettings: (category) => { opened = category; } });
    expect(html).toContain('data-precondition="provider"');
    expect(html).toContain('class="empty-state-title">Nothing to show yet<');
    expect(html).toContain(OVERVIEW_NO_PROVIDER_HINT);
    expect(html).not.toContain(OVERVIEW_EMPTY_HINT);
    // Controls leading to a step REQ-WORKSPACE-137 refuses: 1 → 0. The one control is secondary, so "New session" stays the one filled.
    expect(html).not.toContain('>Open Workspace<');
    expect(html).toMatch(new RegExp(`<div class="empty-state-action"><button type="button" class="btn btn-secondary"[^>]*data-testid="overview-open-settings"[^>]*>${OVERVIEW_OPEN_SETTINGS}</button></div>`));
    expect(count(html, 'btn btn-primary')).toBe(1);
    expect(opened).toBeNull();
  });
  it('keeps today\'s first-use copy and Open Workspace once a provider is authenticated', () => {
    const html = render({ providerAuthenticated: true });
    expect(html).toContain(OVERVIEW_EMPTY_HINT);
    expect(html).toContain('>Open Workspace<');
    expect(html).not.toContain('data-precondition');
    expect(html).not.toContain(OVERVIEW_OPEN_SETTINGS);
  });
  it('waits on the provider read as on the list, so the empty state is never drawn in one copy and then the other', () => {
    const html = render({ providerAuthenticated: null });
    expect(html).toContain('data-testid="overview-loading"');
    expect(html).not.toContain('data-testid="overview-empty"');
    // With sessions listed the precondition decides nothing: the grid draws.
    expect(render({ providerAuthenticated: null, sessions: [row()] })).toContain('data-testid="overview-tokens"');
  });
});

describe('the metric cards composed from the inventory (OQ-539, OQ-540; audit item 11)', () => {
  const populated = render({ session: session(), sessions: [row()] });
  it('draws the three session-scoped metric cards as the design KpiCard, unaccented, and every card through the design Card', () => {
    expect(count(populated, 'data-ui-component="KpiCard"')).toBe(3);
    expect(populated).not.toContain('card-accented');
    expect(populated).not.toContain('<section');
    // Local copies 3 → 0: no card without a component name, no `.ov-kpi` row, no hand-drawn sparkline path.
    expect(count(populated, 'class="card ')).toBe(count(populated, 'data-ui-component="Card"') + count(populated, 'data-ui-component="KpiCard"'));
    expect(populated).not.toContain('ov-kpi"');
    expect(populated).not.toContain('class="ov-kpi ');
    expect(populated).not.toMatch(/<path d="M0\.0/);
    expect(css).not.toMatch(/^\.ov-kpi \{/m);
    expect(css).not.toMatch(/^\.ov-spark/m);
  });
  it('draws the trend with the design Sparkline, stroked by the component in --rt-viz-1, the proof\'s probes kept', () => {
    expect(count(populated, 'data-ui-component="Sparkline"')).toBe(1);
    expect(populated).toMatch(/<svg class="sparkline ov-spark" viewBox="0 0 160 22" preserveAspectRatio="none" role="img" data-ui-component="Sparkline" aria-label="token history, 2 samples" data-samples="2"><polyline class="sparkline__series" points="[^"]+"><\/polyline><\/svg>/);
    expect(populated).not.toContain('stroke=');
    expect(rule('.sparkline__series')).toContain('stroke: var(--rt-viz-1)');
    expect(rule('.sparkline__series')).toContain('fill: none');
  });
  it('draws the explicit empty form below two samples, in the same box, and says so in the caption', () => {
    const one = render({ session: session({ usageHistory: [['2026-11-03T10:00:07.000Z', 100]] }), sessions: [row()] });
    expect(one).toContain(`<svg class="sparkline sparkline--empty ov-spark" viewBox="0 0 160 22" preserveAspectRatio="none" role="img" data-ui-component="Sparkline" aria-label="${OVERVIEW_NO_TOKEN_HISTORY}" data-empty="true" data-samples="1">`);
    expect(one).not.toContain('sparkline__series');
    // The caption is the cost label alone in both forms, so the card keeps its height when the second sample arrives.
    expect(one).toContain('<span data-testid="overview-cost" data-qualifier="configured"><span class="ov-caption__unit"><span class="mono">0.0028</span> at configured rates</span></span>');
    expect(one).not.toContain('no history yet');
    const none = render({ sessions: [row()] });
    expect(none).toContain('data-samples="0"');
    expect(none).toContain(`aria-label="${OVERVIEW_NO_TOKEN_HISTORY}"`);
    expect(rule('.sparkline__axes')).toContain('stroke: var(--rt-viz-grid)');
  });
});

describe('the view title (UIR-003; audit item 8)', () => {
  it('asks for --rt-h4 with the display face\'s tracking and leading, and names no token the theme does not declare', () => {
    const display = rule('.display');
    expect(display).toContain('font-size: var(--rt-h4)');
    expect(display).toContain('letter-spacing: var(--rt-tracking-tight)');
    expect(display).toContain('line-height: var(--rt-leading-tight)');
    expect(display).not.toContain('--rt-text-lg');
    expect(display).not.toMatch(/\d+px/);
  });
  it('leaves the adopted sheet as the one definition of the status pulse (the archived agent-row note)', () => {
    expect(css).not.toContain('@keyframes rt-pulse');
  });
});

describe('PD-MONITOR-009 — the Overview is the one monitoring view', () => {
  const run = session({ agents: [agent()] });
  const html = render({ session: run, sessions: [row()] });
  const order = (...needles: string[]) => needles.map((needle) => html.indexOf(needle));
  it('clause 2: the delegation graph card leads the right column, above the credit tile, and carries no link to another view', () => {
    const [aside, graph, credit, limits, proposals] = order('class="overview__right"', 'data-testid="mission-graph"', 'aria-label="Cloud credit"', 'aria-label="Subscription limits"', 'aria-label="Improvement proposals"');
    expect(aside).toBeGreaterThan(-1);
    expect([aside, graph, credit, limits, proposals]).toEqual([aside, graph, credit, limits, proposals].slice().sort((a, b) => a! - b!));
    expect(html).not.toContain('Open Mission');
  });
  it('clause 2: the card holds the run row, the tree, Pause with its explanation and "Cancel selection"', () => {
    for (const testId of ['mission-run-row', 'mission-pause', 'mission-pause-reason', 'mission-cancel']) expect(html).toContain(`data-testid="${testId}"`);
    expect(html).toMatch(/data-testid="mission-graph"[\s\S]*class="agent-tree/);
    expect(html).toMatch(/<button[^>]*btn-danger[^>]*data-testid="mission-cancel"/);
  });
  it('clause 3: the agent activity table stands in the left column, under the metric cards and above the sessions card', () => {
    const [left, metrics, table, sessions, divider] = order('class="overview__left"', 'class="overview__metrics"', 'data-testid="mission-table"', 'aria-label="Sessions"', 'data-testid="overview-divider"');
    expect([left, metrics, table, sessions, divider]).toEqual([left, metrics, table, sessions, divider].slice().sort((a, b) => a! - b!));
    expect(left).toBeGreaterThan(-1);
  });
  it('clause 3: a row keeps every value where it takes more lines — table roles in the markup, and the three figures named by their columns', () => {
    expect(html).toMatch(/<table class="table agent-table"[^>]*role="table"/);
    expect(html.match(/role="columnheader"/g)).toHaveLength(AGENT_TABLE_COLUMNS.length);
    expect(html).toMatch(/<tr role="row" class="agent-table__row"/);
    for (const label of ['tool calls', 'context', 'compressions']) expect(html).toContain(`data-label="${label}"`);
    expect(css).toContain('.mission__table { container-type: inline-size; }');
    const compact = css.slice(css.indexOf('@container (max-width: 40rem) {'));
    expect(compact).toContain("grid-template-areas: 'state name elapsed actions' 'persona activity activity activity' 'calls context context compressions'");
    // No value is dropped in that form: nothing inside the rule hides a cell.
    expect(compact.slice(0, compact.indexOf('\n}\n'))).not.toMatch(/agent-table__(state|name|persona|activity|calls|elapsed|context|compressions|actions)[^{]*\{[^}]*display: none/);
  });
  it('clause 4: the graph and the table mark the one shared selection', () => {
    const selected = renderToStaticMarkup(createElement(OverviewView, { ...baseProps(), session: run, sessions: [row()], delegation: delegation({ session: run, selectedAgentId: 'bg_00000001' }) }));
    expect(selected).toMatch(/class="agent-table__row is-selected" data-agent-id="bg_00000001"/);
    expect(selected).toMatch(/data-testid="mission-graph" data-selected="bg_00000001"/);
    expect(selected).toMatch(/class="agent-row[^"]* is-selected"/);
  });
  it('clause 6: the strategy is read on the card and edited nowhere on it — no selector, no depth control, one control to Runtime', () => {
    expect(html).toContain(`${NEXT_RUN_STRATEGY_PREFIX} <span class="mono" data-testid="mission-strategy">orchestrator</span>`);
    expect(html).toContain(`data-testid="mission-open-runtime">${OPEN_RUNTIME_SETTINGS}</button>`);
    expect(html).not.toMatch(/<select[^>]*mission/);
    expect(html).not.toContain('mission-depth');
    expect(html).not.toContain('Stored as');
  });
  it('the table card draws no verification figure and no second agent count, and groups its figures as the Tokens card does (UIR-301, UIR-302)', () => {
    const refreshed = renderToStaticMarkup(createElement(OverviewView, { ...baseProps(), session: run, sessions: [row()], delegation: delegation({ session: run, refresh: { ms: 30.9, agents: 1 } }) }));
    expect(refreshed).toContain('data-testid="mission-table" data-refresh-ms="30.9" data-refresh-agents="1"');
    expect(refreshed).not.toContain('last refresh');
    expect(refreshed).not.toContain('mission-refresh');
    expect(refreshed).toMatch(/data-label="context" title="1,000 of [\d,]+ tokens">1,000\//);
  });
  it('with no session focused the two cards say so, and Pause carries its reason', () => {
    const idle = render({ sessions: [row()] });
    expect(idle).toContain('data-testid="agent-table-empty"');
    expect(idle).toMatch(/data-testid="mission-run-row"[\s\S]*?no session/);
    expect(idle).toMatch(/data-testid="mission-pause"[^>]*|data-enabled="0"/);
  });
});

describe('PD-ORCH-024 clause 6: the project chat on the Overview', () => {
  const projectChat = { entries: [], state: 'idle' as const, onPost: ok, onRefresh: () => undefined };
  it('leads the left column in the grid, before the metric cards', () => {
    const html = render({ sessions: [row()], projectChat });
    expect(html.indexOf('data-testid="project-chat"')).toBeGreaterThan(html.indexOf('overview__left'));
    expect(html.indexOf('data-testid="project-chat"')).toBeLessThan(html.indexOf('overview__metrics'));
  });
  it('stands above the onboarding empty state, and is withheld while no provider is authenticated', () => {
    const html = render({ projectChat });
    expect(html.indexOf('data-testid="project-chat"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-testid="project-chat"')).toBeLessThan(html.indexOf('data-testid="overview-empty"'));
    expect(render({ projectChat, providerAuthenticated: false })).not.toContain('data-testid="project-chat"');
  });
  it('is absent where the Overview is given none', () => {
    expect(render({ sessions: [row()] })).not.toContain('data-testid="project-chat"');
  });
});
