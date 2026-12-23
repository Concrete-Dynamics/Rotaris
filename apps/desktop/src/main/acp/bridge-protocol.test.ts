import { describe, expect, it } from 'vitest';
import type { AcpLinkEvent, AcpLinkReply, AcpLinkRequest, AcpSessionView, ApprovalPayload, QuestionPrompt, TranscriptRow } from '@rotaris/contracts';
import { FREE_TEXT_MAX, ACP_ERROR, ACP_ROTARIS_ERROR } from '@rotaris/contracts';
import { BridgeProtocol, type BridgeConnect } from './bridge-protocol.js';
import { acpSchemaProblems } from './acp-schema.test-support.js';

type Json = Record<string, unknown>;

const view = (sessionId: string, extra: Partial<AcpSessionView> = {}): AcpSessionView => ({
  sessionId, cwd: '/w/t1', workspaceRoot: '/w', title: null, mode: { current: 'ask', available: ['restricted', 'ask'] }, model: { current: 'medium', available: ['medium', 'small'] }, knownRows: 0, ...extra,
});

/** A link that answers from a script and records what it was asked. */
function harness(options: { rules?: string; connect?: BridgeConnect; replies?: (r: AcpLinkRequest) => AcpLinkReply | Promise<AcpLinkReply> } = {}) {
  const written: Json[] = [];
  const asked: AcpLinkRequest[] = [];
  const hellos: unknown[] = [];
  let events: ((e: AcpLinkEvent) => void) | null = null;
  const replies = options.replies ?? ((r: AcpLinkRequest): AcpLinkReply => {
    if (r.kind === 'session.new') return { kind: 'session.ready', session: view('s1') };
    if (r.kind === 'session.attach') return { kind: 'session.ready', session: view(r.sessionId) };
    if (r.kind === 'session.prompt') return { kind: 'turn.started', sessionId: r.sessionId };
    if (r.kind === 'session.list') return { kind: 'session.list', sessions: [{ sessionId: 's1', cwd: '/w/t1', title: 'fix', updatedAt: null }] };
    if (r.kind === 'session.setMode') return { kind: 'session.ready', session: view(r.sessionId, { mode: { current: r.mode, available: ['restricted', 'ask'] } }) };
    if (r.kind === 'session.setModel') return { kind: 'session.ready', session: view(r.sessionId, { model: { current: r.model, available: ['medium', 'small'] } }) };
    return { kind: 'ok' };
  });
  const connect: BridgeConnect = options.connect ?? (async (hello, onEvent) => {
    hellos.push(hello);
    events = onEvent;
    return { ok: true, maxSessions: 4, link: { request: async (r) => { asked.push(r); return replies(r); }, close: () => undefined } };
  });
  const p = new BridgeProtocol({ rules: options.rules, write: (line) => written.push(JSON.parse(line) as Json), connect, agentVersion: '0.1.0rc14', log: () => undefined });
  const send = (m: Json): void => p.onLine(JSON.stringify({ jsonrpc: '2.0', ...m }));
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  const reply = (id: number | string): Json | undefined => written.find((w) => w['id'] === id && ('result' in w || 'error' in w));
  const updates = (): Json[] => written.filter((w) => w['method'] === 'session/update').map((w) => (w['params'] as Json)['update'] as Json);
  const emit = (e: AcpLinkEvent): void => { events?.(e); };
  return { p, send, settle, reply, updates, written, asked, hellos, emit };
}

async function initialized(h: ReturnType<typeof harness>, params: Json = { protocolVersion: 1, clientInfo: { name: 'host', version: '2' } }): Promise<void> {
  h.send({ id: 0, method: 'initialize', params });
  await h.settle();
}

async function withSession(h: ReturnType<typeof harness>): Promise<void> {
  await initialized(h);
  h.send({ id: 1, method: 'session/new', params: { cwd: '/w/t1', mcpServers: [] } });
  await h.settle();
}

const row = (index: number, kind: string, body: string, extra: Partial<TranscriptRow> = {}): TranscriptRow => ({ index, kind, settled: false, body, at: '2026-12-16T10:00:00Z', ts: '10:00:00', ...extra });

/** PD-MCP-006 / ADR-0069 points 2, 9, 10, 11 and 14: the ACP v1 protocol as the bridge speaks it. */
describe('BridgeProtocol — initialize and errors', () => {
  it('closes a connection that completes after EOF (PD-MCP-006 revision 2)', async () => {
    let closed = false;
    const h = harness({ connect: async () => ({ ok: true, maxSessions: 4, link: { close: () => { closed = true; }, request: async () => ({ kind: 'ok' }) } }) });
    h.send({ id: 1, method: 'initialize', params: { protocolVersion: 1 } });
    h.p.end();
    await h.settle();
    expect(closed).toBe(true);
  });

  it('PD-CONFIG-021 passes a run profile on and answers with it and the names, whatever way the client leaves it out', async () => {
    const h = harness({ replies: () => ({ kind: 'session.ready', session: view('s1', { profileName: 'Planning', availableProfiles: ['Planning', 'Local'] }) }) });
    await initialized(h);
    const metas = [{ _meta: { rotaris: { profileName: 'Planning' } } }, { _meta: { rotaris: { profileName: null } } }, { _meta: null }, { _meta: { rotaris: null } }, {}];
    for (const [n, meta] of metas.entries()) { h.send({ id: n + 1, method: 'session/new', params: { cwd: '/w/t1', mcpServers: [], ...meta } }); await h.settle(); }
    expect(h.asked).toEqual([{ profileName: 'Planning' }, { profileName: null }, {}, {}, {}].map((named) => ({ kind: 'session.new', cwd: '/w/t1', goal: null, ...named })));
    expect(h.reply(3)).toMatchObject({ result: { _meta: { rotaris: { profileName: 'Planning', availableProfiles: ['Planning', 'Local'] } } } });
  });

  it.each(['new', 'load', 'resume'])('prepends host rules on %s and bounds the combined prompt', async (method) => {
    const h = harness({ rules: 'Run tests.' });
    await initialized(h);
    h.send({ id: 1, method: `session/${method}`, params: { sessionId: 's1', cwd: '/w/t1' } });
    await h.settle();
    const prompt = (id: number, text: string) => h.send({ id, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text }] } });
    prompt(2, 'x'.repeat(FREE_TEXT_MAX));
    prompt(3, ' ');
    prompt(4, 'Fix it.');
    await h.settle();
    for (const id of [2, 3]) expect(h.reply(id)?.['error']).toMatchObject({ code: ACP_ERROR.invalidParams });
    expect(h.asked.filter((r) => r.kind === 'session.prompt')).toEqual([{ kind: 'session.prompt', sessionId: 's1', prompt: 'Host instructions:\nRun tests.\n\nTask:\nFix it.' }]);
  });

  it('routes config mode through the same coordinator as set_mode', async () => {
    const h = harness();
    await withSession(h);
    h.send({ id: 2, method: 'session/set_config_option', params: { sessionId: 's1', configId: 'mode', value: 'restricted' } });
    await h.settle();
    expect(h.asked.at(-1)).toEqual({ kind: 'session.setMode', sessionId: 's1', mode: 'restricted' });
    expect(h.reply(2)?.['result']).toMatchObject({ configOptions: [{ id: 'model' }, { id: 'mode', currentValue: 'restricted' }] });
    expect(h.updates().at(-1)).toEqual({ sessionUpdate: 'current_mode_update', currentModeId: 'restricted' });
  });

  it('answers version 1 with its capabilities and states who it is', async () => {
    const h = harness();
    await initialized(h);
    const r = h.reply(0)!['result'] as Json;
    expect(r['protocolVersion']).toBe(1);
    expect(r['agentInfo']).toEqual({ name: 'rotaris', title: 'Rotaris', version: '0.1.0rc14' });
    expect(r['agentCapabilities']).toEqual({
      loadSession: true,
      promptCapabilities: { image: false, audio: false, embeddedContext: false },
      mcpCapabilities: { http: false, sse: false },
      sessionCapabilities: { list: {}, resume: {}, close: {}, systemPrompt: {} },
    });
    expect(acpSchemaProblems('InitializeResponse', r)).toEqual([]);
    expect(h.hellos).toEqual([{ client: { name: 'host', title: null, version: '2' }, elicitation: false }]);
  });

  it('answers a newer client with version 1, as the v1 negotiation requires', async () => {
    const h = harness();
    await initialized(h, { protocolVersion: 3 });
    expect((h.reply(0)!['result'] as Json)['protocolVersion']).toBe(1);
  });

  it('answers an older client with version 1 as well, and leaves the decision to it (v1: the agent MUST answer its latest)', async () => {
    const h = harness();
    await initialized(h, { protocolVersion: 0 });
    expect(h.reply(0)!['error']).toBeUndefined();
    expect((h.reply(0)!['result'] as Json)['protocolVersion']).toBe(1);
  });

  it('refuses a protocol version that is not a version at all as invalid params', async () => {
    const h = harness();
    await initialized(h, { protocolVersion: '1.0' });
    expect((h.reply(0)!['error'] as Json)['code']).toBe(ACP_ERROR.invalidParams);
    expect(h.hellos).toEqual([]);
  });

  it('refuses a request before initialize, an unknown method, bad params and unparsable JSON', async () => {
    const h = harness();
    h.send({ id: 1, method: 'session/new', params: { cwd: '/w', mcpServers: [] } });
    await h.settle();
    expect((h.reply(1)!['error'] as Json)['code']).toBe(ACP_ERROR.invalidRequest);
    await initialized(h);
    h.send({ id: 2, method: 'session/fork', params: {} });
    h.send({ id: 3, method: 'session/new', params: { cwd: 'relative', mcpServers: [] } });
    h.p.onLine('{not json');
    h.p.onLine('[1,2]');
    h.send({ method: '_unknown/notification', params: {} });
    await h.settle();
    expect((h.reply(2)!['error'] as Json)['code']).toBe(ACP_ERROR.methodNotFound);
    expect((h.reply(3)!['error'] as Json)['code']).toBe(ACP_ERROR.invalidParams);
    const parse = h.written.filter((w) => w['id'] === null).map((w) => (w['error'] as Json)['code']);
    expect(parse).toEqual([ACP_ERROR.parse, ACP_ERROR.invalidRequest]);
  });

  it('answers an oversize message with invalid request and keeps serving', async () => {
    const h = harness();
    h.p.onOversize(5_000_000);
    await initialized(h);
    expect(h.written[0]).toMatchObject({ id: null, error: { code: ACP_ERROR.invalidRequest } });
    expect(h.reply(0)!['result']).toBeDefined();
  });

  it('refuses initialize with the reason when the running instance cannot be reached', async () => {
    const h = harness({ connect: async () => ({ ok: false, code: 'unavailable', message: 'Rotaris is not running, or ACP is switched off in Settings › MCP servers' }) });
    await initialized(h);
    const e = h.reply(0)!['error'] as Json;
    expect(e['code']).toBe(ACP_ROTARIS_ERROR.unavailable);
    expect(e['message']).toContain('switched off');
  });

  it('refuses a second initialize', async () => {
    const h = harness();
    await initialized(h);
    h.send({ id: 9, method: 'initialize', params: { protocolVersion: 1 } });
    await h.settle();
    expect((h.reply(9)!['error'] as Json)['code']).toBe(ACP_ERROR.invalidRequest);
  });
});

describe('BridgeProtocol — sessions', () => {
  it('creates a session with its modes and its model choice, and passes an appended system prompt as the goal', async () => {
    const h = harness();
    await initialized(h);
    h.send({ id: 1, method: 'session/new', params: { cwd: '/w/t1', mcpServers: [], systemPrompt: { mode: 'append', content: [{ type: 'text', text: 'Keep the diff small.' }] } } });
    await h.settle();
    expect(h.asked[0]).toEqual({ kind: 'session.new', cwd: '/w/t1', goal: 'Keep the diff small.' });
    const r = h.reply(1)!['result'] as Json;
    expect(r['sessionId']).toBe('s1');
    expect(r['modes']).toEqual({ currentModeId: 'ask', availableModes: [{ id: 'restricted', name: 'Restricted' }, { id: 'ask', name: 'Ask' }] });
    expect(r['configOptions']).toEqual([{ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'medium', options: [{ value: 'medium', name: 'medium' }, { value: 'small', name: 'small' }] },
      { id: 'mode', name: 'Permission mode', category: 'mode', type: 'select', currentValue: 'ask', options: [{ value: 'restricted', name: 'Restricted' }, { value: 'ask', name: 'Ask' }] }]);
    expect(acpSchemaProblems('NewSessionResponse', r)).toEqual([]);
  });

  it('refuses a system prompt in a mode other than append, and additional directories', async () => {
    const h = harness();
    await initialized(h);
    h.send({ id: 1, method: 'session/new', params: { cwd: '/w', mcpServers: [], systemPrompt: { mode: 'override', content: [{ type: 'text', text: 'x' }] } } });
    h.send({ id: 2, method: 'session/new', params: { cwd: '/w', mcpServers: [], additionalDirectories: ['/other'] } });
    await h.settle();
    expect((h.reply(1)!['error'] as Json)['code']).toBe(ACP_ERROR.invalidParams);
    expect((h.reply(2)!['error'] as Json)['code']).toBe(ACP_ERROR.invalidParams);
    expect(h.asked).toEqual([]);
  });

  it('turns the coordinator\'s refusals into their codes, the fifth session\'s limit among them', async () => {
    const h = harness({ replies: (r) => r.kind === 'session.new' ? { kind: 'refused', code: 'limit', message: 'Four ACP sessions are active; close one first.' } : { kind: 'refused', code: 'not-found', message: 'No such session' } });
    await initialized(h);
    h.send({ id: 1, method: 'session/new', params: { cwd: '/w', mcpServers: [] } });
    h.send({ id: 2, method: 'session/resume', params: { sessionId: 'desk-1', cwd: '/w', mcpServers: [] } });
    await h.settle();
    expect(h.reply(1)!['error']).toMatchObject({ code: ACP_ROTARIS_ERROR.limit, message: 'Four ACP sessions are active; close one first.' });
    expect(h.reply(2)!['error']).toMatchObject({ code: ACP_ERROR.resourceNotFound, data: { sessionId: 'desk-1' } });
  });

  it('loads a session by replaying its history before answering, and resumes one without', async () => {
    const h = harness({
      replies: (r) => {
        if (r.kind === 'session.attach' && r.replay) {
          h.emit({ kind: 'transcript', sessionId: r.sessionId, earliestChanged: 0, replay: true, rows: [row(0, 'user', 'fix it', { settled: true }), row(1, 'agent', 'fixed', { settled: true })] });
        }
        return { kind: 'session.ready', session: view(r.kind === 'session.attach' ? r.sessionId : 'x', { knownRows: r.kind === 'session.attach' && !r.replay ? 2 : 0 }) };
      },
    });
    await initialized(h);
    h.send({ id: 1, method: 'session/load', params: { sessionId: 'old', cwd: '/w/t1', mcpServers: [] } });
    await h.settle();
    const ids = h.written.map((w) => w['id'] ?? w['method']);
    expect(ids.indexOf('session/update')).toBeLessThan(ids.indexOf(1));
    expect(h.updates().map((u) => u['sessionUpdate'])).toEqual(['user_message_chunk', 'agent_message_chunk']);
    expect(acpSchemaProblems('LoadSessionResponse', h.reply(1)!['result'])).toEqual([]);
    h.send({ id: 2, method: 'session/resume', params: { sessionId: 'old2', cwd: '/w/t1' } });
    await h.settle();
    h.emit({ kind: 'transcript', sessionId: 'old2', earliestChanged: 0, replay: false, rows: [row(0, 'user', 'old', { settled: true }), row(1, 'agent', 'old answer', { settled: true }), row(2, 'agent', 'new')] });
    expect(h.updates().slice(2).map((u) => (u['content'] as Json)['text'])).toEqual(['new']);
  });

  it('PD-MCP-006: rejects a ready reply delivered after close and reload without dropping the new tracker', async () => {
    const late = Promise.withResolvers<AcpLinkReply>();
    let first = true;
    const h = harness({ replies: (r) => {
      if (r.kind === 'session.close') return { kind: 'ok' };
      if (first) { first = false; return late.promise; }
      return { kind: 'session.ready', session: view('old') };
    } });
    await initialized(h);
    const params = { sessionId: 'old', cwd: '/w/t1', mcpServers: [] };
    h.send({ id: 1, method: 'session/load', params });
    h.send({ id: 2, method: 'session/close', params: { sessionId: 'old' } });
    h.send({ id: 3, method: 'session/load', params });
    await h.settle();
    expect(h.reply(3)).toHaveProperty('result');
    late.resolve({ kind: 'session.ready', session: view('old') });
    await h.settle();
    expect(h.reply(1)).toMatchObject({ error: { code: ACP_ROTARIS_ERROR.unavailable } });
    h.emit({ kind: 'transcript', sessionId: 'old', earliestChanged: 0, replay: true, rows: [row(0, 'user', 'reload')] });
    expect(h.updates()).toContainEqual(expect.objectContaining({ sessionUpdate: 'user_message_chunk' }));
  });

  it('lists the surface\'s sessions, closes one, and sets a mode and a model', async () => {
    const h = harness();
    await withSession(h);
    h.send({ id: 2, method: 'session/list', params: {} });
    h.send({ id: 3, method: 'session/set_mode', params: { sessionId: 's1', modeId: 'restricted' } });
    h.send({ id: 4, method: 'session/set_config_option', params: { sessionId: 's1', configId: 'model', value: 'small' } });
    h.send({ id: 5, method: 'session/set_config_option', params: { sessionId: 's1', configId: 'speed', value: 'fast' } });
    h.send({ id: 6, method: 'session/set_mode', params: { sessionId: 's1', modeId: 'yolo' } });
    h.send({ id: 7, method: 'session/close', params: { sessionId: 's1' } });
    await h.settle();
    expect(h.reply(2)!['result']).toEqual({ sessions: [{ sessionId: 's1', cwd: '/w/t1', title: 'fix', updatedAt: null }] });
    expect(acpSchemaProblems('ListSessionsResponse', h.reply(2)!['result'])).toEqual([]);
    expect(h.reply(3)!['result']).toEqual({});
    expect(h.updates().find((u) => u['sessionUpdate'] === 'current_mode_update')).toEqual({ sessionUpdate: 'current_mode_update', currentModeId: 'restricted' });
    expect(acpSchemaProblems('SetSessionConfigOptionResponse', h.reply(4)!['result'])).toEqual([]);
    expect((h.reply(5)!['error'] as Json)['code']).toBe(ACP_ERROR.invalidParams);
    expect((h.reply(6)!['error'] as Json)['code']).toBe(ACP_ERROR.invalidParams);
    expect(h.reply(7)!['result']).toEqual({});
    expect(h.asked.map((a) => a.kind)).toEqual(['session.new', 'session.list', 'session.setMode', 'session.setModel', 'session.close']);
  });

  it('refuses a session this connection does not hold as not found, without asking the instance', async () => {
    const h = harness();
    await withSession(h);
    h.send({ id: 2, method: 'session/prompt', params: { sessionId: 'someone-else', prompt: [{ type: 'text', text: 'hi' }] } });
    h.send({ method: 'session/cancel', params: { sessionId: 'someone-else' } });
    await h.settle();
    expect(h.reply(2)!['error']).toMatchObject({ code: ACP_ERROR.resourceNotFound, data: { sessionId: 'someone-else' } });
    expect(h.asked.map((a) => a.kind)).toEqual(['session.new']);
  });
});

describe('BridgeProtocol — a prompt turn', () => {
  it('streams the run and answers the prompt with end_turn when the run completes', async () => {
    const h = harness();
    await withSession(h);
    h.send({ id: 2, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'fix the failing test' }] } });
    await h.settle();
    expect(h.asked[1]).toEqual({ kind: 'session.prompt', sessionId: 's1', prompt: 'fix the failing test' });
    h.emit({ kind: 'transcript', sessionId: 's1', earliestChanged: 0, replay: false, rows: [row(0, 'user', 'fix the failing test', { settled: true }), row(1, 'agent', 'Looking')] });
    h.emit({ kind: 'transcript', sessionId: 's1', earliestChanged: 1, replay: false, rows: [row(1, 'agent', 'Looking at it.', { settled: true }), row(2, 'tool', 'terminal', { toolName: 'terminal', toolStatus: 'running', callKey: 'c1', input: '{"command":"npm test"}' })] });
    expect(h.reply(2)).toBeUndefined();
    h.emit({ kind: 'turn.ended', sessionId: 's1', end: 'completed', stopReason: 'tasks_complete', message: null });
    expect(h.reply(2)!['result']).toEqual({ stopReason: 'end_turn' });
    expect(h.updates().map((u) => u['sessionUpdate'])).toEqual(['agent_message_chunk', 'agent_message_chunk', 'tool_call']);
    for (const w of h.written.filter((x) => x['method'] === 'session/update')) expect(acpSchemaProblems('SessionNotification', w['params'])).toEqual([]);
  });

  it('refuses a second prompt while one is open, and an empty or image prompt', async () => {
    const h = harness();
    await withSession(h);
    h.send({ id: 2, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'a' }] } });
    h.send({ id: 3, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'b' }] } });
    h.send({ id: 4, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'image', data: 'x', mimeType: 'image/png' }] } });
    await h.settle();
    expect((h.reply(3)!['error'] as Json)['code']).toBe(ACP_ROTARIS_ERROR.busy);
    expect((h.reply(4)!['error'] as Json)['code']).toBe(ACP_ERROR.invalidParams);
  });

  it('answers a failed run with an error carrying its reason, and a refused launch with the refusal', async () => {
    const h = harness({ replies: (r) => r.kind === 'session.new' ? { kind: 'session.ready', session: view('s1') } : { kind: 'refused', code: 'refused', message: 'No model is configured' } });
    await withSession(h);
    h.send({ id: 2, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'a' }] } });
    await h.settle();
    expect(h.reply(2)!['error']).toMatchObject({ code: ACP_ROTARIS_ERROR.refused, message: 'No model is configured' });
    const g = harness();
    await withSession(g);
    g.send({ id: 2, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'a' }] } });
    await g.settle();
    g.emit({ kind: 'turn.ended', sessionId: 's1', end: 'failed', stopReason: 'agent_session_aborted', message: 'The provider refused the key' });
    expect(g.reply(2)!['error']).toMatchObject({ code: ACP_ERROR.internal, message: 'The provider refused the key' });
  });

  it('cancels: the desktop Stop is asked for, and the prompt is answered cancelled whatever the end', async () => {
    const h = harness();
    await withSession(h);
    h.send({ id: 2, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'a' }] } });
    await h.settle();
    h.send({ method: 'session/cancel', params: { sessionId: 's1' } });
    await h.settle();
    expect(h.asked.at(-1)).toEqual({ kind: 'session.cancel', sessionId: 's1' });
    h.emit({ kind: 'turn.ended', sessionId: 's1', end: 'failed', stopReason: 'user_cancelled', message: 'aborted' });
    expect(h.reply(2)!['result']).toEqual({ stopReason: 'cancelled' });
    h.send({ id: 3, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'again' }] } });
    await h.settle();
    expect(h.asked.at(-1)).toEqual({ kind: 'session.prompt', sessionId: 's1', prompt: 'again' });
  });

  it('answers every open prompt with an error when the instance goes away', async () => {
    const h = harness();
    await withSession(h);
    h.send({ id: 2, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'a' }] } });
    await h.settle();
    h.p.onLinkClosed('the running Rotaris quit');
    expect(h.reply(2)!['error']).toMatchObject({ code: ACP_ROTARIS_ERROR.unavailable });
    h.send({ id: 3, method: 'session/list', params: {} });
    await h.settle();
    expect((h.reply(3)!['error'] as Json)['code']).toBe(ACP_ROTARIS_ERROR.unavailable);
  });
});

describe('BridgeProtocol — approvals and questions', () => {
  const approval: ApprovalPayload = { request_id: 'r1', session_id: 's1', agent_id: 'run', persona: 'orchestrator', tool_name: 'terminal', command: 'npm test', argument_summary: 'npm test', rule_id: 'ask', reason: 'commands ask', sequence: 1 };

  it('asks the client and passes its answer on as the desktop\'s', async () => {
    const h = harness();
    await withSession(h);
    h.emit({ kind: 'transcript', sessionId: 's1', earliestChanged: 0, replay: false, rows: [row(0, 'tool', 'terminal', { toolName: 'terminal', toolStatus: 'running', callKey: 'c1', input: '{"command":"npm test"}' })] });
    h.emit({ kind: 'permission.request', sessionId: 's1', approval });
    const req = h.written.find((w) => w['method'] === 'session/request_permission')!;
    expect((req['params'] as Json)['toolCall']).toMatchObject({ toolCallId: 'c1' });
    expect(acpSchemaProblems('RequestPermissionRequest', req['params'])).toEqual([]);
    h.send({ id: req['id'], result: { outcome: { outcome: 'selected', optionId: 'once' } } });
    await h.settle();
    expect(h.asked.at(-1)).toEqual({ kind: 'permission.answer', sessionId: 's1', requestId: 'r1', option: 'once' });
  });

  it('withdraws a request the desktop answered first, and ignores the client\'s late answer', async () => {
    const h = harness();
    await withSession(h);
    h.emit({ kind: 'permission.request', sessionId: 's1', approval });
    const req = h.written.find((w) => w['method'] === 'session/request_permission')!;
    h.emit({ kind: 'permission.withdrawn', sessionId: 's1', requestId: 'r1' });
    expect(h.written.at(-1)).toEqual({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: req['id'] } });
    h.send({ id: req['id'], result: { outcome: { outcome: 'selected', optionId: 'deny' } } });
    await h.settle();
    expect(h.asked.map((a) => a.kind)).toEqual(['session.new']);
  });

  it('leaves a cancelled outcome to the desktop and passes an unknown option on as nothing', async () => {
    const h = harness();
    await withSession(h);
    h.emit({ kind: 'permission.request', sessionId: 's1', approval });
    const req = h.written.find((w) => w['method'] === 'session/request_permission')!;
    h.send({ id: req['id'], result: { outcome: { outcome: 'cancelled' } } });
    await h.settle();
    expect(h.asked.map((a) => a.kind)).toEqual(['session.new']);
  });

  const question: QuestionPrompt = { request_id: 'q1', session_id: 's1', conversation_id: 'c', agent_id: 'run', persona: 'orchestrator', steps: [{ id: 'lib', title: 'Which library?', description: '', options: [{ label: 'zod', description: '' }], allow_freeform: false }] };

  // PD-MCP-006 §7: cancelling a form leaves that question to the desktop for this connection.
  async function formClient(method = 'session/new') {
    const h = harness();
    await initialized(h, { protocolVersion: 1, clientCapabilities: { elicitation: { form: {} } } });
    h.send({ id: 1, method, params: { sessionId: 's1', cwd: '/w/t1' } });
    await h.settle();
    const snapshot = (...pendingQuestions: QuestionPrompt[]) => h.emit({ kind: 'state', sessionId: 's1', executionStatus: 'running', title: null, pendingQuestions });
    const forms = () => h.written.filter((w) => w['method'] === 'elicitation/create');
    return { ...h, snapshot, forms };
  }

  it('does not reoffer a cancelled form when a second question arrives', async () => {
    const h = await formClient();
    h.snapshot(question);
    const id = h.forms()[0]!['id'];
    h.send({ id, result: { action: 'cancel' } });
    const other = { ...question, request_id: 'q2' };
    h.snapshot(question, other);
    h.snapshot(other, question);
    expect(h.forms()).toHaveLength(2);
    h.send({ id, result: { action: 'decline' } });
    h.send({ id: h.forms()[1]!['id'], result: { action: 'accept', content: { lib: 'zod' } } });
    expect(h.asked.slice(1)).toEqual([{ kind: 'question.answer', sessionId: 's1', requestId: 'q2', selected: { lib: 'zod' }, freeform: {} }]);
  });

  it('forgets a cancelled question only once it disappears from the snapshot', async () => {
    const h = await formClient();
    h.snapshot(question);
    const id = h.forms()[0]!['id'];
    h.send({ id, result: { action: 'cancel' } });
    h.snapshot(question);
    h.snapshot();
    expect(h.forms()).toHaveLength(1);
    expect(h.written.some((w) => w['method'] === '$/cancel_request')).toBe(false);
    h.snapshot(question);
    expect(h.forms()).toHaveLength(2);
    expect(h.forms()[1]!['id']).not.toBe(id);
  });

  it('offers the still pending question to a new connection after cancellation', async () => {
    const h = await formClient();
    h.snapshot(question);
    h.send({ id: h.forms()[0]!['id'], result: { action: 'cancel' } });
    h.p.onLinkClosed('disconnected');
    const next = await formClient('session/resume');
    next.snapshot(question);
    expect(next.forms()).toHaveLength(1);
  });

  it('does not reoffer a form while its accept is being delivered, and offers it again only once the question left the snapshot', async () => {
    const h = await formClient();
    h.snapshot(question);
    const id = h.forms()[0]!['id'];
    h.send({ id, result: { action: 'accept', content: { lib: 'zod' } } });
    const other = { ...question, request_id: 'q2' };
    h.snapshot(question, other);
    h.snapshot(other, question);
    expect(h.forms()).toHaveLength(2);
    h.snapshot();
    h.snapshot(question);
    expect(h.forms()).toHaveLength(3);
    await h.settle();
    expect(h.asked.filter((a) => a.kind === 'question.answer')).toHaveLength(1);
  });

  it('forwards a cancel from a resumed connection that holds no prompt of its own', async () => {
    const h = await formClient('session/resume');
    h.snapshot(question);
    h.send({ method: 'session/cancel', params: { sessionId: 's1' } });
    await h.settle();
    expect(h.asked.at(-1)).toEqual({ kind: 'session.cancel', sessionId: 's1' });
  });

  it('sends a question as an elicitation only to a client that can take one, and passes the answer on', async () => {
    const h = harness();
    await initialized(h, { protocolVersion: 1, clientCapabilities: { elicitation: { form: {} } } });
    h.send({ id: 1, method: 'session/new', params: { cwd: '/w/t1', mcpServers: [] } });
    await h.settle();
    h.emit({ kind: 'state', sessionId: 's1', executionStatus: 'running', title: null, pendingQuestions: [question] });
    h.emit({ kind: 'state', sessionId: 's1', executionStatus: 'running', title: null, pendingQuestions: [question] });
    const reqs = h.written.filter((w) => w['method'] === 'elicitation/create');
    expect(reqs).toHaveLength(1);
    h.send({ id: reqs[0]!['id'], result: { action: 'accept', content: { lib: 'zod' } } });
    await h.settle();
    expect(h.asked.at(-1)).toEqual({ kind: 'question.answer', sessionId: 's1', requestId: 'q1', selected: { lib: 'zod' }, freeform: {} });

    const plain = harness();
    await withSession(plain);
    plain.emit({ kind: 'state', sessionId: 's1', executionStatus: 'running', title: null, pendingQuestions: [question] });
    expect(plain.written.filter((w) => w['method'] === 'elicitation/create')).toHaveLength(0);
  });

  it.each(['turn end', 'link loss'])('withdraws unanswered forms on %s and discards late answers', async (event) => {
    const h = harness();
    await initialized(h, { protocolVersion: 1, clientCapabilities: { elicitation: { form: {} } } });
    h.send({ id: 1, method: 'session/new', params: { cwd: '/w/t1' } });
    await h.settle();
    h.emit({ kind: 'state', sessionId: 's1', executionStatus: 'running', title: null, pendingQuestions: [question] });
    const id = h.written.at(-1)!['id'];
    if (event === 'link loss') h.p.onLinkClosed('host exited');
    else h.emit({ kind: 'turn.ended', sessionId: 's1', end: 'completed', stopReason: null, message: null });
    expect(h.written.at(-1)).toMatchObject({ method: '$/cancel_request', params: { requestId: id } });
    h.send({ id, result: { action: 'decline' } });
    await h.settle();
    expect(h.asked.map((r) => r.kind)).toEqual(['session.new']);
  });

  it('withdraws an elicitation answered at the desktop, and turns a decline into the desktop\'s cancel', async () => {
    const h = harness();
    await initialized(h, { protocolVersion: 1, clientCapabilities: { elicitation: { form: {} } } });
    h.send({ id: 1, method: 'session/new', params: { cwd: '/w/t1', mcpServers: [] } });
    await h.settle();
    h.emit({ kind: 'state', sessionId: 's1', executionStatus: 'running', title: null, pendingQuestions: [question] });
    const first = h.written.find((w) => w['method'] === 'elicitation/create')!;
    h.emit({ kind: 'state', sessionId: 's1', executionStatus: 'running', title: null, pendingQuestions: [] });
    expect(h.written.at(-1)).toEqual({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: first['id'] } });
    h.emit({ kind: 'state', sessionId: 's1', executionStatus: 'running', title: null, pendingQuestions: [{ ...question, request_id: 'q2' }] });
    const second = h.written.filter((w) => w['method'] === 'elicitation/create').at(-1)!;
    h.send({ id: second['id'], result: { action: 'decline' } });
    await h.settle();
    expect(h.asked.at(-1)).toEqual({ kind: 'question.cancel', sessionId: 's1', requestId: 'q2' });
  });
});
