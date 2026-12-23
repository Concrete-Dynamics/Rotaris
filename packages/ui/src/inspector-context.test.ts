import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTEXT_CAPACITY, type AgentRecord, type ProviderRow, type SessionRecord } from '@rotaris/contracts';
import { InspectorContext } from './InspectorContext.js';
import {
  compactPending, compactState, contextBand, contextKnown, contextRows, contextSegments, contextSummary, providerTelemetry, usageRows,
} from './inspector-context.js';
import { bindChatControls, COMPRESS_DESCRIPTION, type ChatControlsHost } from './slash/host.js';

const agent = (over: Partial<AgentRecord> = {}): AgentRecord => ({
  id: 'bg_00000001', name: 'coder-1', givenName: 'Coder', persona: 'coding-agent', state: 'running', presentationState: 'running', parentId: 'run', dependencies: [], activity: 'work', model: 'acme/model-a',
  depth: 1, background: false, category: '', spawnedAt: '2026-12-22T10:00:00.000Z', completedAt: null, toolCalls: 2, delegationTask: 'do it', reasoning: 'medium',
  contextUsed: 5_000, contextLimit: 100_000, contextKnown: true,
  contextComposition: { messages: 2_000, workspaceFiles: 500, toolSchemas: 1_000, skillsCatalog: 250, systemInstructions: 1_250, charRatio: 4 },
  grantedTools: ['read_file'], grantRecorded: true, calledTools: ['read_file'], activeTools: [], delegationSessionId: null, inheritedContext: '', live: true, grantedMcp: {}, mcpServers: [], compressions: 0, interruption: null, stalledSeconds: null, timedOut: null,
  ...over,
});

const session = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: 's1', executionStatus: 'running', workspaceRoot: '/ws', createdAt: 'x', updatedAt: '2026-12-22T10:00:00.000Z', historyOpen: true, truncation: { truncated: false, droppedCount: 0, cap: null, lastTrimAt: null }, agents: [], pendingApprovals: [], pendingQuestions: [],
  tokenUsage: { input: 10_000, output: 2_000 }, cost: '0', stopReason: null, runType: 'task_run', improvementArtifactIds: [], runStartedAt: '2026-12-22T10:00:00.000Z', iterationsCompleted: 0, summary: null, permissionMode: 'ask', sandboxed: false, sandboxBackend: '', backgroundSessions: 0, intent: null, queuedPrompts: [], todo: null, childTodos: {}, messageLimit: null, pausedAtCount: null, planGate: null, planReleased: false, resumable: null,
  usageHistory: [], costLabel: { text: '', qualifier: 'unknown' }, toolCalls: { total: 0, agents: 0, byTool: [] }, worktreeBranch: null, wait: null, modelOverrides: [], excludedModels: [], compression: null, entryContext: { used: 0, limit: DEFAULT_CONTEXT_CAPACITY }, entryTools: { resolved: [], called: [], active: [] }, artifacts: [], entryRoots: [], entryPersona: null, entryModelKey: null, entryStalledSeconds: null, entryToolCalls: null, compressions: 0,
  usage: { latestRun: { input: 2_000, output: 500, cacheRead: 500, cacheInput: 2_000 }, cacheRead: 2_500, cacheInput: 10_000 },
  ...over,
});

const provider = (over: Partial<ProviderRow> = {}): ProviderRow => ({
  id: 'claude-code', displayName: 'Claude Code (subscription)', method: 'api-key', methodLabel: 'Uses Claude Code signed in on this computer', local: true, authenticated: true, status: 'authenticated',
  displayMask: null, plan: 'max', quota: null, baseUrl: null, modelCount: 3, userDefined: false, available: true, lastError: null, health: { state: 'healthy', detail: 'ok', available: true }, ...over,
});

const render = (props: Partial<Parameters<typeof InspectorContext>[0]> = {}) => renderToStaticMarkup(createElement(InspectorContext, {
  agent: agent(), session: session(), providers: [provider()], modelProviders: { 'acme/model-a': 'claude-code' }, compressionThresholdPercent: 60, ...props,
}));

afterEach(() => { bindChatControls(null); });

describe('PD-MONITOR-014 — context telemetry helpers', () => {
  it('separates an unknown reading from a recorded zero', () => {
    expect(contextKnown(agent({ contextUsed: 0, contextKnown: false }))).toBe(false);
    expect(contextSummary(agent({ contextUsed: 0, contextKnown: false, contextLimit: 265_000 }))).toBe(`— / ${(265_000).toLocaleString()} · —`);
    expect(contextKnown(agent({ contextUsed: 0, contextKnown: true }))).toBe(true);
    expect(contextSummary(agent({ contextUsed: 0, contextKnown: true, contextLimit: 265_000 }))).toBe(`0 / ${(265_000).toLocaleString()} · 0%`);
    expect(contextKnown(agent({ contextUsed: 12 }))).toBe(true);
  });

  it('names all five categories in order and distinguishes unmeasured from measured zero', () => {
    expect(contextRows(null).map((r) => [r.label, r.tokenLabel])).toEqual([
      ['Messages & other', '—'], ['Workspace files', '—'], ['Tool schemas', '—'], ['Skills catalog', '—'], ['System instructions', '—'],
    ]);
    const zero = contextRows({ messages: 0, workspaceFiles: 0, toolSchemas: 0, skillsCatalog: 0, systemInstructions: 0, charRatio: 4 });
    expect(zero.map((r) => r.tokenLabel)).toEqual(['~0', '~0', '~0', '~0', '~0']);
  });

  it('scales the stacked segments to the real used percentage and leaves no bar when unknown', () => {
    const c = agent().contextComposition!;
    const segments = contextSegments(c, 5_000, 100_000, true);
    expect(segments.map((s) => s.key)).toEqual(['messages', 'workspaceFiles', 'toolSchemas', 'skillsCatalog', 'systemInstructions']);
    expect(segments.reduce((n, s) => n + s.width, 0)).toBeCloseTo(5, 5); // 5% of capacity filled
    expect(contextSegments(c, 5_000, 100_000, false)).toEqual([]);
    expect(contextSegments(null, 5_000, 100_000, true)).toEqual([]);
    expect(contextSegments({ ...c, messages: 0, workspaceFiles: 0, toolSchemas: 0, skillsCatalog: 0, systemInstructions: 0 }, 5_000, 100_000, true)).toEqual([]);
  });

  it('computes the warning and failure band from 75% of the threshold and the threshold', () => {
    expect(contextBand(agent({ contextUsed: 4_400, contextLimit: 10_000, contextKnown: true }), 60).band).toBe('ok');
    expect(contextBand(agent({ contextUsed: 4_500, contextLimit: 10_000, contextKnown: true }), 60).band).toBe('warn'); // 45% = 75% of 60
    expect(contextBand(agent({ contextUsed: 6_000, contextLimit: 10_000, contextKnown: true }), 60).band).toBe('fail');
  });
});

describe('PD-MONITOR-014 — usage and cache helpers', () => {
  it('shows latest-run and session totals with cache percentages or dashes, including reported zero', () => {
    const rows = usageRows(session());
    expect(rows.map((r) => [r.label, r.usage, r.cache])).toEqual([['Latest run', `${(2_500).toLocaleString()} tok`, '25%'], ['Session total', `${(12_000).toLocaleString()} tok`, '25%']]);
    const zero = usageRows(session({ tokenUsage: { input: 0, output: 0 }, usage: { latestRun: { input: 0, output: 0, cacheRead: 0, cacheInput: 0 }, cacheRead: 0, cacheInput: 0 } }));
    expect(zero.map((r) => [r.usage, r.cache, r.cacheKnown])).toEqual([['0 tok', '—', false], ['0 tok', '—', false]]);
    const reportedZero = usageRows(session({ usage: { latestRun: { input: 100, output: 10, cacheRead: 0, cacheInput: 100 }, cacheRead: 0, cacheInput: 100 } }));
    expect(reportedZero[0]).toMatchObject({ usage: `${(110).toLocaleString()} tok`, cache: '0%', cacheKnown: true });
    const unknown = usageRows(session({ usage: undefined }));
    expect(unknown[0]).toMatchObject({ usage: '—', cache: '—', usageKnown: false, cacheKnown: false });
    expect(unknown[1]).toMatchObject({ usage: '—', cache: '—', usageKnown: false, cacheKnown: false });
    expect(usageRows(null).map((r) => r.usage)).toEqual(['—', '—']);
  });

  it('uses the reporting requests as the cache denominator (not all input tokens)', () => {
    const rows = usageRows(session({ usage: { latestRun: { input: 1_000, output: 100, cacheRead: 200, cacheInput: 500 }, cacheRead: 200, cacheInput: 500 } }));
    expect(rows[0]!.cache).toBe('40%');
    expect(rows[1]!.cache).toBe('40%');
  });
});

describe('PD-MONITOR-014 — provider and compact helpers', () => {
  it('maps the shown model to its provider, connection descriptor and plan, with no invented quota percentage', () => {
    const t = providerTelemetry('acme/model-a', { 'acme/model-a': 'claude-code' }, [provider()]);
    expect(t).toMatchObject({ providerId: 'claude-code', displayName: 'Claude Code (subscription)', descriptor: 'Local tool', plan: 'max' });
    expect(t.quota.state).toBe('unavailable');
    expect(t.quota.detail).toContain('not read through the local tool');
    const unauth = providerTelemetry('claude-code/sonnet', {}, [provider({ authenticated: false, plan: null })]);
    expect(unauth.descriptor).toBe('Not signed in');
    expect(unauth.quota.detail).toContain('Sign in to Claude Code (subscription)');
    const other = providerTelemetry('deepseek/deepseek-chat', {}, [provider({ id: 'deepseek', displayName: 'DeepSeek', local: false, methodLabel: 'Paste an API key', plan: null })]);
    expect(other.quota.detail).toBe('No provider usage reading is available.');
    const reported = providerTelemetry('codex/gpt-5', {}, [provider({ id: 'codex', displayName: 'OpenAI Codex', local: false, methodLabel: 'Sign in on a browser page', plan: null,
      quota: { windows: [{ label: 'Codex 5-hour window', percent: 23, detail: '77% remaining · resets in 2h' }] } })]);
    expect(reported.quota).toEqual({ state: 'reported', detail: '', windows: [{ label: 'Codex 5-hour window', percent: 23, detail: '77% remaining · resets in 2h' }] });
    // A signed-out provider's stored plan and stored quota are not drawn: both are facts of a live sign-in.
    expect(providerTelemetry('acme/model-a', { 'acme/model-a': 'claude-code' }, [provider({ authenticated: false, status: 'unauthenticated', quota: { windows: [{ label: 'x', percent: 5, detail: 'y' }] } })]).plan).toBeNull();
    expect(providerTelemetry('codex/gpt-5', {}, [provider({ id: 'codex', authenticated: false, quota: { windows: [{ label: 'x', percent: 5, detail: 'y' }] } })]).quota.state).toBe('unavailable');
    expect(providerTelemetry('', {}, []).displayName).toBe('—');
    expect(providerTelemetry('acme/model-a', {}, []).quota.detail).toContain('unavailable');
  });

  it('wires Compact to REQ-MONITOR-090 enablement and reasons without a bound host', () => {
    expect(compactState(null, false)).toMatchObject({ disabled: true, label: 'Compact' });
    const host = (runState: ChatControlsHost['runState']): ChatControlsHost => ({ get runState() { return runState; }, rowCount: 1, noRunReason: 'No run is active.', compress: async () => ({ ok: true }), requestClear: () => undefined, acknowledge: () => undefined });
    expect(compactState(host('idle'), false)).toMatchObject({ disabled: true, label: 'Compact', reason: 'No run is active.' });
    expect(compactState(host('running'), false)).toMatchObject({ disabled: false, label: 'Compact', title: COMPRESS_DESCRIPTION });
    expect(compactState(host('running'), true)).toMatchObject({ disabled: true, label: 'Compressing…' });
  });

  it('keeps a pending Compact with the session it was asked in, so a switched-to session never reads Compressing…', () => {
    expect(compactPending(null, 's1')).toBe(false);
    expect(compactPending('s1', 's1')).toBe(true);
    expect(compactPending('s1', 's2')).toBe(false);
    expect(compactPending('s1', '')).toBe(false);
  });
});

describe('PD-MONITOR-014 — rendered context block', () => {
  it('draws the header summary, stacked bar, five compact rows, usage/cache columns and provider block', () => {
    const html = render();
    expect(html).toContain(`data-testid="inspector-context-summary" data-band="ok" data-known="1">${(5_000).toLocaleString()} / ${(100_000).toLocaleString()} · 5%`);
    expect(html.match(/data-segment="/g)).toHaveLength(5);
    expect(html).toContain('data-segment="messages"');
    expect(html).toContain('data-testid="inspector-context-threshold" style="left:60%"');
    expect(html).toContain('data-threshold="60"'); // the mission proof's REQ-MONITOR-065 probe reads it from the meter
    for (const label of ['Messages &amp; other', 'Workspace files', 'Tool schemas', 'Skills catalog', 'System instructions']) expect(html).toContain(label);
    expect(html).toContain(`data-testid="inspector-context-count-messages"><span aria-hidden="true">~${(2_000).toLocaleString()}</span><span class="visually-hidden">approximately ${(2_000).toLocaleString()} tokens</span>`);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('View context');
    expect(html).toContain('Compact');
    expect(html).toContain('aria-label="Usage and cache, session-scoped"');
    expect(html).toContain(`data-testid="inspector-usage-latest" data-known="1">${(2_500).toLocaleString()} tok`);
    expect(html).toContain('data-testid="inspector-cache-latest" data-known="1"');
    expect(html).toContain('>25%</span>');
    expect(html).toContain(`data-testid="inspector-usage-session" data-known="1">${(12_000).toLocaleString()} tok`);
    expect(html).toContain('data-testid="inspector-provider-name">Claude Code (subscription)');
    expect(html).toContain('data-testid="inspector-provider-account">Local tool');
    expect(html).toContain('data-testid="inspector-provider-plan">max');
    expect(html).toContain('<span class="visually-hidden">Plan reported by Claude Code (subscription): </span>');
    expect(html).toContain('<span class="visually-hidden">Usage: </span>');
    expect(html).toContain('<span class="visually-hidden">Cache: </span>');
    expect(html).toContain('Quota unavailable');
    const quota = html.slice(html.indexOf('data-testid="inspector-quota"'), html.indexOf('data-testid="inspector-provider"'));
    expect(quota).not.toContain('%');
    expect(quota).not.toMatch(/\d/); // no invented numeric quota value or reset time
  });

  it('shows honest partial states for an agent with no reading and a provider without a quota reading', () => {
    const html = render({ agent: agent({ contextUsed: 0, contextKnown: false, contextComposition: null, model: 'acme/model-a' }), providers: [], modelProviders: {}, session: session({ usage: undefined }) });
    expect(html).toContain(`data-testid="inspector-context-summary" data-band="ok" data-known="0">— / ${(100_000).toLocaleString()} · —`);
    expect(html).not.toContain('data-segment=');
    expect(html).toContain('data-testid="inspector-context-count-messages"><span aria-hidden="true">—</span>');
    expect(html).toContain('Estimates appear after the first model step.');
    expect(html).toContain(`no reading yet of ${(100_000).toLocaleString()} tokens.`);
    expect(html).toContain('data-testid="inspector-provider-name">acme');
    expect(html).toContain('Provider details unavailable.');
    expect(html).toContain('Quota unavailable');
  });

  it('replaces every session figure on a session switch and keeps nothing of the previous session', () => {
    const first = render();
    expect(first).toContain(`${(12_000).toLocaleString()} tok`);
    const next = render({ session: session({ id: 's2', tokenUsage: { input: 0, output: 0 }, usage: { latestRun: null, cacheRead: 0, cacheInput: 0 } }) });
    expect(next).not.toContain(`${(12_000).toLocaleString()} tok`);
    expect(next).not.toContain('>25%<');
    expect(next).toContain('data-testid="inspector-usage-latest" data-known="0">—');
    expect(next).toContain('data-testid="inspector-usage-session" data-known="1">0 tok');
    expect(next).toContain('data-testid="inspector-cache-session" data-known="0"');
  });

  it('draws reported quota windows from provider data, with their label, percentage and reset detail', () => {
    const html = render({
      agent: agent({ model: 'codex/gpt-5' }),
      providers: [provider({ id: 'codex', displayName: 'OpenAI Codex', local: false, methodLabel: 'Sign in on a browser page', plan: null,
        quota: { windows: [{ label: 'Codex 5-hour window', percent: 23, detail: '77% remaining · resets in 2h' }] } })],
    });
    expect(html).toContain('data-state="reported"');
    expect(html).toContain('data-testid="inspector-quota-window"');
    expect(html).toContain('Codex 5-hour window');
    expect(html).toContain('>23%</span>');
    expect(html).toContain('77% remaining · resets in 2h');
    expect(html).toContain('role="meter" aria-label="Codex 5-hour window"');
    expect(html).toContain('width:23%');
    expect(html).not.toContain('Quota unavailable');
  });

  it('does not retain a previous agent figure when the shown agent has none', () => {
    const measured = render();
    expect(measured).toContain(`~${(2_000).toLocaleString()}`);
    const next = render({ agent: agent({ id: 'bg_00000002', name: 'other-1', model: 'other/model-b', contextUsed: 0, contextKnown: false, contextComposition: null }) });
    expect(next).not.toContain(`~${(2_000).toLocaleString()}`);
    expect(next).not.toContain('data-segment=');
    expect(next).toContain('data-testid="inspector-provider-name">other'); // no map for other/model-b → its provider id, never the first agent's provider
    expect(next).not.toContain('Claude Code (subscription)');
  });

  it('enables Compact with a bound running host and keeps it disabled with a reason otherwise', () => {
    bindChatControls({ get runState() { return 'running' as const; }, rowCount: 1, noRunReason: 'No run is active.', compress: async () => ({ ok: true }), requestClear: () => undefined, acknowledge: () => undefined });
    const running = render();
    expect(running).toMatch(/data-testid="inspector-context-compact"[^>]*data-pending="0"[^>]*title="Manually compress context for all active agents"/);
    expect(running).not.toMatch(/data-testid="inspector-context-compact"[^>]*disabled=""/);
    expect(running).not.toContain('Context compression is unavailable in this window.');
    bindChatControls(null);
    const idle = render();
    expect(idle).toMatch(/data-testid="inspector-context-compact"[^>]*disabled=""/);
    expect(idle).toContain('Context compression is unavailable in this window.');
  });
});
