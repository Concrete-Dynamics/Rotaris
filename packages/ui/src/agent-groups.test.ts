import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTEXT_CAPACITY, RUN_AGENT_ID, type AgentRecord, type SessionRecord } from '@rotaris/contracts';
import { agentGroups } from './agent-tree-rows.js';
import { AgentTree } from './AgentTree.js';
import { agentTitle, entryInForce, instanceOptions, instancesOf, involvedPersonas, tableOrder } from './agents.js';
import { liveReasoningChoices } from './composer.js';
import { Inspector, type InspectorProps } from './Inspector.js';
import { RunSwitches } from './RunHeader.js';

/** PD-MONITOR-013 (the agents in groups, active first) and PD-SHELL-017 revision 3 (the switches and the inspector's selector). */
const agent = (id: string, over: Partial<AgentRecord> = {}): AgentRecord => ({
  id, name: `${id}-slug`, givenName: `Task ${id}`, persona: 'coding-agent', state: 'succeeded', presentationState: 'done', parentId: 'root:1', dependencies: [], activity: '', model: 'alpha',
  depth: 1, background: true, category: '', spawnedAt: '2026-12-22T10:00:00.000Z', completedAt: '2026-12-22T10:01:00.000Z', toolCalls: 0, delegationTask: '', reasoning: 'medium', contextUsed: 0, contextLimit: DEFAULT_CONTEXT_CAPACITY,
  grantedTools: [], grantRecorded: false, calledTools: [], activeTools: [], delegationSessionId: null, inheritedContext: '', live: false, grantedMcp: {}, mcpServers: [], compressions: 0, interruption: null, stalledSeconds: null, timedOut: null, ...over,
});
const active = (id: string, presentationState: AgentRecord['presentationState'], over: Partial<AgentRecord> = {}) => agent(id, { presentationState, state: presentationState === 'running' ? 'running' : 'queued', completedAt: null, live: presentationState === 'running', ...over });
const session = (agents: AgentRecord[], over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: 's1', executionStatus: 'running', workspaceRoot: '/ws', createdAt: 'x', updatedAt: '2026-12-22T10:05:00.000Z', historyOpen: true, truncation: { truncated: false, droppedCount: 0, cap: null, lastTrimAt: null }, agents, pendingApprovals: [], pendingQuestions: [],
  tokenUsage: { input: 0, output: 0 }, cost: '0', stopReason: null, runType: 'task_run', improvementArtifactIds: [], runStartedAt: '2026-12-22T10:00:00.000Z', iterationsCompleted: 0, summary: null, permissionMode: 'ask', sandboxed: false, sandboxBackend: '', backgroundSessions: 0, intent: null, queuedPrompts: [], todo: null, childTodos: {}, messageLimit: null, pausedAtCount: null, planGate: null, planReleased: false, resumable: null,
  usageHistory: [], costLabel: { text: '', qualifier: 'unknown' }, toolCalls: { total: 0, agents: 0, byTool: [] }, worktreeBranch: null, wait: null, modelOverrides: [], excludedModels: [], compression: null, entryContext: { used: 0, limit: DEFAULT_CONTEXT_CAPACITY }, entryTools: { resolved: [], called: [], active: [] }, artifacts: [], entryRoots: [], entryPersona: null, entryModelKey: 'alpha', entryStalledSeconds: null, entryToolCalls: null, compressions: 0, ...over,
});
const shape = (agents: AgentRecord[]) => agentGroups(agents).map((g) => [g.key, g.count, g.rows.map((r) => r.agent.id)]);
const ok = async () => ({ ok: true as const });

describe('PD-MONITOR-013: the delegation tree in groups', () => {
  it('draws the active agents first, then the failed, then the finished with the latest to end leading', () => {
    expect(shape([
      agent('early'), agent('late', { completedAt: '2026-12-22T10:04:00.000Z' }), agent('broken', { presentationState: 'failed' }),
      active('queued', 'queued'), agent('stopped', { presentationState: 'cancelled', completedAt: '2026-12-22T10:02:00.000Z' }), active('running', 'running'), active('paused', 'paused'),
    ])).toEqual([['active', 3, ['running', 'queued', 'paused']], ['failed', 1, ['broken']], ['finished', 3, ['late', 'stopped', 'early']]]);
  });

  it('keeps a subtree whole: an ended parent with a running descendant is active, and its active child leads its siblings', () => {
    const agents = [agent('other'), agent('parent'), agent('kid', { parentId: 'parent' }), agent('mid', { parentId: 'parent' }), active('deep', 'running', { parentId: 'mid' })];
    expect(shape(agents)).toEqual([['active', 4, ['parent', 'mid', 'deep', 'kid']], ['finished', 1, ['other']]]);
    expect(agentGroups(agents)[0]!.rows.map((r) => r.prefix)).toEqual(['', '   ├─ ', '   │  └─ ', '   └─ ']);
    expect(tableOrder(agents).map((a) => a.id)).toEqual(['parent', 'mid', 'deep', 'kid', 'other']);
  });

  it('counts a collapsed row\'s descendants, and mutates nothing it was handed', () => {
    const agents = Object.freeze([agent('a'), active('b', 'running'), agent('c', { parentId: 'b' })]) as AgentRecord[];
    const [first] = agentGroups(agents, new Set(['b']));
    expect([first!.count, first!.rows.map((r) => r.agent.id)]).toEqual([2, ['b']]);
    expect(agents.map((a) => a.id)).toEqual(['a', 'b', 'c']);
  });

  it('is one tree with a named group a heading', () => {
    const html = renderToStaticMarkup(createElement(AgentTree, { agents: [agent('a'), active('b', 'running')], selected: null, onSelect: () => undefined }));
    expect(html.match(/role="tree"/g)).toHaveLength(1);
    expect([...html.matchAll(/role="group"[^>]*aria-label="([^"]*)"/g)].map((m) => m[1])).toEqual(['Active, 1 agent', 'Finished, 1 agent']);
  });

  it('leaves a persona window\'s tabs where they were: instancesOf keeps the order recorded', () => {
    expect(instancesOf('coding-agent', [agent('a'), active('b', 'running')], null).map((a) => a.id)).toEqual(['a', 'b']);
  });
});

describe('PD-SHELL-017 revision 3: the inspector names agents by title, in one selector', () => {
  const state = (a: AgentRecord) => a.presentationState;
  it('offers active agents first, the run-level agent before them, and tells two of one title apart', () => {
    const twin = agent('twin', { givenName: 'Task a' });
    const run = active(RUN_AGENT_ID, 'running', { name: 'coding-agent', givenName: 'coding-agent' });
    expect(instanceOptions([run, agent('a'), twin, active('b', 'running')], state, 'b')).toEqual([
      { value: RUN_AGENT_ID, label: 'coding-agent', hint: 'running' }, { value: 'b', label: 'Task b', hint: 'running', rechoosable: true },
      { value: 'a', label: 'Task a (a-slug)', hint: 'done' }, { value: 'twin', label: 'Task a (twin-slug)', hint: 'done' },
    ]);
    expect(agentTitle({ name: 'slug', givenName: ' ' })).toBe('slug');
  });

  it('draws no button an instance', () => {
    const html = renderToStaticMarkup(createElement(Inspector, {
      session: session([agent('a'), active('b', 'running')]), rows: [], personas: [], runLevel: null, selectedAgentId: 'b', onSelect: () => undefined, models: [], compressionThresholdPercent: 60, runActive: true, resting: false, nowIso: null,
      onSteer: () => undefined, onCancel: () => undefined, onPopOut: () => undefined,
    }));
    expect(html).toMatch(/data-value="b"[^>]*data-testid="inspector-instance"|data-testid="inspector-instance"[^>]*data-value="b"/);
    expect(html).toMatch(/data-testid="inspector-name" title="b-slug">Task b</);
    expect(html).not.toContain('Task a');
  });
});

describe('PD-SHELL-017 revision 4: the inspector says who took part, and what can be set where', () => {
  const run = active(RUN_AGENT_ID, 'running', { name: 'orchestrator', givenName: 'orchestrator', persona: 'orchestrator' });
  const crew = [agent('a'), active('b', 'running'), agent('c', { persona: 'tester' })];
  const row = { index: 0, kind: 'agent', settled: true, body: 'x', at: 'x', ts: '10:00:00', persona: 'orchestrator', name: 'orchestrator' } as const;
  const draw = (over: Partial<InspectorProps> = {}) => renderToStaticMarkup(createElement(Inspector, {
    session: session(crew), rows: [row], personas: ['orchestrator', 'coding-agent', 'tester', 'reviewer'].map((role) => ({ role, tools: [], thinking: null, effectiveModel: 'alpha' })), runLevel: run, selectedAgentId: null, onSelect: () => undefined,
    models: ['alpha', 'beta'], modelReasoning: { alpha: ['low', 'medium'] }, compressionThresholdPercent: 60, runActive: true, resting: false, nowIso: null, onSteer: () => undefined, onCancel: () => undefined, onPopOut: () => undefined, onOpenPersonaSettings: () => undefined, ...over,
  }));
  const element = (html: string, testId: string) => new RegExp(`<(\\w+)[^>]*data-testid="${testId}"[^>]*>`).exec(html);

  it('groups the run\'s agents by persona, the run-level agent first, a running agent leading its persona', () => {
    expect(involvedPersonas(crew, run).map((p) => [p.persona, p.agents.length, p.lead.id])).toEqual([['orchestrator', 1, RUN_AGENT_ID], ['coding-agent', 2, 'b'], ['tester', 1, 'c']]);
    expect(involvedPersonas([], null)).toEqual([]);
  });

  it('names every persona that took part and none that did not, the shown one pressed', () => {
    const html = draw();
    expect(html).toContain('data-testid="inspector-involved" data-count="4"');
    expect([...html.matchAll(/aria-pressed="(true|false)"[^>]*data-persona="([^"]*)"/g)].map((m) => [m[2], m[1]])).toEqual([['orchestrator', 'true'], ['coding-agent', 'false'], ['tester', 'false']]);
    // One agent of the shown persona leaves nothing to choose; two leave a selector.
    expect(element(html, 'inspector-instance')).toBeNull();
    expect(element(draw({ selectedAgentId: 'b' }), 'inspector-instance')).not.toBeNull();
  });

  it('states the mode in a short tag, explained by its tooltip', () => {
    expect(draw()).toMatch(/data-testid="inspector-tag" title="Shows whichever agent wrote last[^"]*">Following latest</);
    expect(draw({ selectedAgentId: 'b' })).toMatch(/data-testid="inspector-tag" title="[^"]+">Pinned</);
  });

  it('reads a delegated agent\'s model and level, names the persona that sets them and leads to its settings', () => {
    const html = draw({ selectedAgentId: 'b' });
    expect(element(html, 'inspector-model')?.[1]).toBe('dd');
    expect(html).toMatch(/data-testid="inspector-reasoning" data-value="medium">medium</);
    expect(html).toContain('Set by the persona coding-agent, not for a single agent.');
    expect(element(html, 'inspector-persona-settings')).not.toBeNull();
  });

  it('keeps the live run\'s two controls, and once it ended points to the next run\'s', () => {
    const live = draw();
    expect(element(live, 'inspector-model')?.[1]).toBe('button');
    expect(live).toContain('A change takes effect from the next iteration, for the rest of this run');
    // An accepted switch shows at once, beside what the run is still on; one entry alone is no choice and is read.
    const switched = draw({ session: session(crew, { entrySettings: { model: 'beta', reasoning: 'medium' } }) });
    expect(switched).toMatch(/data-value="beta"[^>]*data-testid="inspector-model"|data-testid="inspector-model"[^>]*data-value="beta"/);
    expect(switched).toContain('From the next iteration; now on alpha.');
    expect(live).not.toContain('inspector-model-pending');
    const single = draw({ models: ['alpha'], modelReasoning: {} });
    expect([element(single, 'inspector-model')?.[1], element(single, 'inspector-reasoning')?.[1]]).toEqual(['dd', 'dd']);
    expect(element(live, 'inspector-persona-settings')).toBeNull();
    const ended = draw({ runActive: false, runLevel: { ...run, presentationState: 'done', live: false } });
    expect(element(ended, 'inspector-model')?.[1]).toBe('dd');
    expect(ended).toContain('For the next run, choose them below the message box.');
    expect(element(ended, 'inspector-persona-settings')).toBeNull();
  });
});

describe('PD-SHELL-017 revision 3: the live switches show what is in force', () => {
  const entry = { model: 'alpha', rawReasoning: 'low' };
  const switches = (s: SessionRecord) => renderToStaticMarkup(createElement(RunSwitches, { runState: 'running', session: s, runActive: true, models: ['alpha', 'beta'], ...entryInForce(s, entry, true), modelReasoning: { alpha: ['low'], beta: ['low', 'high'] }, onSetModel: ok, onSetReasoning: ok, onError: () => undefined }));
  const shown = (html: string) => [...html.matchAll(/<span class="chip-menu__value">([^<]*)</g)].map((m) => m[1]);

  it('names the model and level of the run, never a verb', () => {
    const html = switches(session([], { entrySettings: { model: 'alpha', reasoning: 'low' } }));
    expect(shown(html)).toEqual(['alpha', 'low']);
    expect(html).not.toMatch(/Switch (model|reasoning)…/);
    expect(html).not.toContain('run-model-pending');
  });

  it('shows an accepted switch at once, and says what the run is still on', () => {
    const html = switches(session([], { entrySettings: { model: 'beta', reasoning: 'high' } }));
    expect(shown(html)).toEqual(['beta', 'high']);
    expect(html).toContain('From the next iteration; now on alpha.');
  });

  it('falls back to the entry role with no live settings, and lists a level the model does not offer', () => {
    expect(entryInForce(session([], { entrySettings: { model: 'beta', reasoning: 'high' } }), entry, false)).toEqual({ model: 'alpha', reasoning: 'low' });
    expect(entryInForce(null, undefined, false)).toEqual({ model: '', reasoning: null });
    expect(liveReasoningChoices(['low'], 'max')).toEqual({ options: [{ value: 'unset', label: 'Provider default' }, { value: 'low', label: 'low' }, { value: 'max', label: 'max' }], value: 'max' });
    expect(liveReasoningChoices(['low'], null).value).toBe('unset');
  });
});
