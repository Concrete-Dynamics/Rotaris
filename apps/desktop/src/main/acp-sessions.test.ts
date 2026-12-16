import { describe, expect, it } from 'vitest';
import type { AcpLinkDownFrame, AcpLinkEvent, AcpLinkReply, AcpLinkRequest, ApprovalPayload, CommandOutcome, ProcessEvent, ProcessReply, RunHostRequest } from '@rotaris/contracts';
import { AcpSessions, type AcpStartInput } from './acp-sessions.js';

const ROOT = '/w/repo';
const TREES = ['/w/trees/t1', '/w/trees/t2', '/w/trees/t3', '/w/trees/t4', '/w/trees/t5'];

interface World {
  readonly acp: AcpSessions;
  readonly frames: { connection: string; frame: AcpLinkDownFrame }[];
  readonly dropped: { connection: string; reason: string }[];
  readonly starts: AcpStartInput[];
  readonly host: RunHostRequest[];
  readonly logs: string[];
  readonly timeline: string[];
  hostReply: (r: RunHostRequest) => ProcessReply;
  startOutcome: (i: AcpStartInput) => CommandOutcome | Promise<CommandOutcome>;
  choice: { models: string[]; model: string | null; permissionMode: 'restricted' | 'ask' | 'autonomous' } | null;
  attachGate: Promise<void> | null;
  open: { workspaceId: string; root: string; wcId: number }[];
  /** Sends one request and answers the reply main delivered for it. */
  ask(connection: string, request: AcpLinkRequest): Promise<AcpLinkReply>;
  events(connection: string): AcpLinkEvent[];
}

function world(options: { clientAnswersQuestions?: boolean } = {}): World {
  const frames: World['frames'] = [];
  let nextSession = 1;
  let nextId = 1;
  const w: World = {
    frames, dropped: [], starts: [], host: [], logs: [], timeline: [],
    hostReply: (r) => (r.kind === 'session.prompt' ? { kind: 'ack' } : r.kind === 'session.attach' ? { kind: 'ack' } : r.kind === 'session.resume' ? { kind: 'session.resumed', sessionId: r.sessionId } : r.kind === 'session.control' ? { kind: 'control.result', result: { ok: true } } : { kind: 'ack' }),
    startOutcome: (i) => ({ ok: true, value: { sessionId: i.sessionId } }),
    open: [{ workspaceId: 'ws-1', root: ROOT, wcId: 7 }],
    choice: { models: ['medium', 'small'], model: 'medium', permissionMode: 'ask' },
    attachGate: null,
    acp: null as unknown as AcpSessions,
    ask: async (connection, request) => {
      const id = nextId;
      nextId += 1;
      await w.acp.frame(connection, id, request);
      const reply = frames.find((f) => f.connection === connection && f.frame.kind === 'reply' && f.frame.id === id);
      if (reply === undefined || reply.frame.kind !== 'reply') throw new Error(`no reply to ${request.kind}`);
      return reply.frame.reply;
    },
    events: (connection) => frames.filter((f) => f.connection === connection && f.frame.kind === 'event').map((f) => (f.frame as Extract<AcpLinkDownFrame, { kind: 'event' }>).event),
  };
  (w as { acp: AcpSessions }).acp = new AcpSessions({
    log: (m) => w.logs.push(m),
    deliver: (connection, frame) => frames.push({ connection, frame }),
    drop: (connection, reason) => w.dropped.push({ connection, reason }),
    openWorkspaces: () => w.open,
    checkAttach: async (root, path) => { if (w.attachGate) await w.attachGate; return root === ROOT && TREES.includes(path) ? { ok: true, path } : { ok: false, message: `${path} is not a worktree of ${root}` }; },
    choices: async () => (w.choice === null ? null : { ...w.choice }),
    start: async (input) => { w.starts.push(input); return w.startOutcome(input); },
    runHost: async (r) => { w.host.push(r); return w.hostReply(r); },
    audit: (_ws, sessionId, message) => { w.timeline.push(`${sessionId}: ${message}`); },
    mintSessionId: () => { const id = `s${nextSession}`; nextSession += 1; return id; },
    canonical: (p) => p.replace(/\/+$/, ''),
    ...(options.clientAnswersQuestions === undefined ? {} : { clientAnswersQuestions: options.clientAnswersQuestions }),
  });
  return w;
}

const client = (name: string) => ({ name, title: null, version: '1.0' });
const ready = (r: AcpLinkReply) => { if (r.kind !== 'session.ready') throw new Error(`expected session.ready, got ${JSON.stringify(r)}`); return r.session; };
const result = (sessionId: string, stop: string, status = 'completed', execution = 'completed'): ProcessEvent => ({ kind: 'run.result', sessionId, result: { status, session_id: sessionId, stop_reason: stop, summary: '', iterations_completed: 1, tokens: { input: 1, output: 1, total: 2 }, cost: { total: '0' }, error: status === 'failed' ? 'the provider refused the key' : null, execution_status: execution, severity: 'information' } });

async function opened(w: World, connection = 'c1', name = 'host'): Promise<void> {
  w.acp.opened(connection, client(name), false);
  await Promise.resolve();
}

/** PD-MCP-006 / ADR-0069 points 5 to 9 and 13: the coordinator that holds every rule of the ACP surface. */
describe('AcpSessions — directories and the four sessions', () => {
  it('welcomes a connection with the session cap', async () => {
    const w = world();
    await opened(w);
    expect(w.frames[0]).toEqual({ connection: 'c1', frame: { kind: 'welcome', v: 1, connection: 'c1', maxSessions: 4 } });
  });

  it('opens a session in an open workspace\'s root or in a worktree of it, and refuses any other directory', async () => {
    const w = world();
    await opened(w);
    const atRoot = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    expect(atRoot).toMatchObject({ cwd: ROOT, workspaceRoot: ROOT, mode: { current: 'ask', available: ['restricted', 'ask'] }, model: { current: 'medium', available: ['medium', 'small'] }, knownRows: 0 });
    const inTree = ready(await w.ask('c1', { kind: 'session.new', cwd: TREES[0]!, goal: null }));
    expect(inTree.cwd).toBe(TREES[0]);
    const elsewhere = await w.ask('c1', { kind: 'session.new', cwd: '/home/u/elsewhere', goal: null });
    expect(elsewhere).toMatchObject({ kind: 'refused', code: 'refused' });
    expect((elsewhere as { message: string }).message).toMatch(/open in Rotaris/);
  });

  it('holds four sessions across connections and refuses the fifth, never queuing it', async () => {
    const w = world();
    await opened(w, 'c1');
    await opened(w, 'c2');
    for (const tree of TREES.slice(0, 3)) ready(await w.ask('c1', { kind: 'session.new', cwd: tree, goal: null }));
    ready(await w.ask('c2', { kind: 'session.new', cwd: TREES[3]!, goal: null }));
    const fifth = await w.ask('c2', { kind: 'session.new', cwd: TREES[4]!, goal: null });
    expect(fifth).toMatchObject({ kind: 'refused', code: 'limit' });
    expect((fifth as { message: string }).message).toMatch(/Four ACP sessions/);
    expect(w.acp.status()).toEqual({ enabled: true, connections: 2, active: 4, max: 4 });
    expect(w.starts).toEqual([]);
  });

  it('counts a reservation made while a directory is being checked, so two concurrent requests cannot both take the fourth slot', async () => {
    const w = world();
    await opened(w);
    for (const tree of TREES.slice(0, 3)) ready(await w.ask('c1', { kind: 'session.new', cwd: tree, goal: null }));
    const [a, b] = await Promise.all([w.ask('c1', { kind: 'session.new', cwd: TREES[3]!, goal: null }), w.ask('c1', { kind: 'session.new', cwd: TREES[4]!, goal: null })]);
    expect([a.kind, b.kind].sort()).toEqual(['refused', 'session.ready']);
  });
});

describe('AcpSessions — prompts and turns', () => {
  it('starts the first prompt through the desktop\'s start, in the session\'s worktree, with its goal and its reserved id', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: TREES[0]!, goal: 'Keep the diff small.' }));
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'fix the failing unit test' })).toEqual({ kind: 'turn.started', sessionId: s.sessionId });
    expect(w.starts).toEqual([{ workspaceId: 'ws-1', workspaceRoot: ROOT, wcId: 7, sessionId: s.sessionId, prompt: 'fix the failing unit test', attach: { path: TREES[0] }, goal: 'Keep the diff small.', permissionMode: null, entryModel: null, lateRefusal: expect.any(Function) }]);
    expect(w.timeline).toEqual([`${s.sessionId}: Started over ACP by host 1.0`]);
  });

  it('ends the turn on the run\'s result, and sends later prompts as the desktop\'s follow-up', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' });
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' })).toMatchObject({ kind: 'refused', code: 'busy' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    expect(w.events('c1').at(-1)).toEqual({ kind: 'turn.ended', sessionId: s.sessionId, end: 'completed', stopReason: 'tasks_complete', message: null });
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' })).toEqual({ kind: 'turn.started', sessionId: s.sessionId });
    expect(w.host.filter((r) => r.kind === 'session.prompt')).toEqual([{ kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' }]);
  });

  it('resumes a session the run host no longer holds live before following up', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    let refusedOnce = false;
    w.hostReply = (r) => {
      if (r.kind === 'session.prompt' && !refusedOnce) { refusedOnce = true; return { kind: 'refused', code: 'session.not-live', headline: 'not live' }; }
      if (r.kind === 'session.resume') return { kind: 'session.resumed', sessionId: r.sessionId };
      return { kind: 'ack' };
    };
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' })).toEqual({ kind: 'turn.started', sessionId: s.sessionId });
    expect(w.host.map((r) => r.kind)).toEqual(['session.prompt', 'session.resume', 'session.prompt']);
  });

  it('classifies a turn\'s end: a limit, a cancel and a failure', async () => {
    const w = world();
    await opened(w);
    const ids: string[] = [];
    for (const tree of TREES.slice(0, 3)) {
      const s = ready(await w.ask('c1', { kind: 'session.new', cwd: tree, goal: null }));
      await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
      ids.push(s.sessionId);
    }
    w.acp.observe(result(ids[0]!, 'iteration_limit_reached', 'max_iterations', 'stopped'));
    w.acp.observe(result(ids[1]!, 'user_cancelled', 'interrupted', 'paused'));
    w.acp.observe(result(ids[2]!, 'agent_session_aborted', 'failed', 'failed'));
    const ends = w.events('c1').filter((e) => e.kind === 'turn.ended').map((e) => (e as { end: string }).end);
    expect(ends).toEqual(['limit', 'cancelled', 'failed']);
    expect(w.events('c1').filter((e) => e.kind === 'turn.ended').at(-1)).toMatchObject({ message: 'the provider refused the key' });
  });

  it('answers a refused start with the refusal and frees the slot only when the refusal is definite', async () => {
    const w = world();
    await opened(w);
    w.startOutcome = () => ({ ok: false, code: 'session.no-model', headline: 'The session could not be started', detail: 'No model is configured' });
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' })).toMatchObject({ kind: 'refused', code: 'refused', message: 'The session could not be started: No model is configured' });
    await w.ask('c1', { kind: 'session.close', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(0);

    w.startOutcome = () => ({ ok: false, code: 'run-host.unreachable', headline: 'The session could not be started', detail: 'The run host did not answer' });
    const t = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: t.sessionId, prompt: 'go' })).toMatchObject({ kind: 'refused', code: 'unavailable' });
    await w.ask('c1', { kind: 'session.close', sessionId: t.sessionId });
    expect(w.acp.status().active).toBe(1);
    w.acp.observe(result(t.sessionId, 'tasks_complete'));
    expect(w.acp.status().active).toBe(0);
  });

  it('holds a result that arrives while its launch is still being confirmed, and applies it after', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.startOutcome = (i) => { w.acp.observe(result(i.sessionId, 'tasks_complete')); return { ok: true, value: { sessionId: i.sessionId } }; };
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' })).toEqual({ kind: 'turn.started', sessionId: s.sessionId });
    const order = w.frames.filter((f) => f.connection === 'c1').map((f) => (f.frame.kind === 'reply' ? f.frame.reply.kind : f.frame.kind === 'event' ? f.frame.event.kind : f.frame.kind));
    expect(order.slice(-2)).toEqual(['turn.started', 'turn.ended']);
  });

  it('cancels as the desktop\'s Stop, and a park as its own control', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    expect(await w.ask('c1', { kind: 'session.cancel', sessionId: s.sessionId })).toEqual({ kind: 'ok' });
    expect(w.host.at(-1)).toEqual({ kind: 'session.control', request: { op: 'cancel', sessionId: s.sessionId, args: {} } });
    w.acp.observe({ kind: 'publish.snapshot', payload: { v: 1, sessionId: s.sessionId, seq: 2, session: { executionStatus: 'paused_message_limit', pendingQuestions: [] } } } as unknown as ProcessEvent);
    w.hostReply = (r) => (r.kind === 'session.continue' ? { kind: 'session.continued', sessionId: s.sessionId, resumed: false, messageLimit: 20 } : { kind: 'ack' });
    expect(await w.ask('c1', { kind: 'session.cancel', sessionId: s.sessionId })).toEqual({ kind: 'ok' });
    expect(w.host.at(-1)).toEqual({ kind: 'session.continue', sessionId: s.sessionId, action: 'cancel' });
    expect(w.events('c1').at(-1)).toMatchObject({ kind: 'turn.ended', end: 'cancelled' });
  });
});

describe('AcpSessions — isolation', () => {
  it('lets no connection reach a session another holds, and answers a desktop session as unknown', async () => {
    const w = world();
    await opened(w, 'a');
    await opened(w, 'b');
    const s = ready(await w.ask('a', { kind: 'session.new', cwd: ROOT, goal: null }));
    for (const request of [
      { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'x' },
      { kind: 'session.cancel', sessionId: s.sessionId },
      { kind: 'session.close', sessionId: s.sessionId },
      { kind: 'session.setMode', sessionId: s.sessionId, mode: 'restricted' },
      { kind: 'permission.answer', sessionId: s.sessionId, requestId: 'r', option: 'once' },
      { kind: 'session.attach', sessionId: s.sessionId, cwd: ROOT, replay: false },
      { kind: 'session.attach', sessionId: 'desktop-session', cwd: ROOT, replay: true },
    ] as AcpLinkRequest[]) {
      expect(await w.ask('b', request)).toMatchObject({ kind: 'refused', code: 'not-found' });
    }
    expect(w.host).toEqual([]);
    expect((await w.ask('b', { kind: 'session.list', cwd: null }))).toEqual({ kind: 'session.list', sessions: [] });
  });

  it('sends a session\'s events to the connection that holds it and to no other', async () => {
    const w = world();
    await opened(w, 'a');
    await opened(w, 'b');
    const s = ready(await w.ask('a', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('a', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe({ kind: 'publish.increment', payload: { v: 1, sessionId: s.sessionId, seq: 3, earliestChanged: 0, rows: [{ index: 0, kind: 'agent', settled: false, body: 'hi', at: 'x', ts: 'y' }], diffs: [], personas: [] } } as unknown as ProcessEvent);
    w.acp.observe({ kind: 'publish.increment', payload: { v: 1, sessionId: 'desktop-session', seq: 3, earliestChanged: 0, rows: [{ index: 0, kind: 'agent', settled: false, body: 'secret', at: 'x', ts: 'y' }], diffs: [], personas: [] } } as unknown as ProcessEvent);
    expect(w.events('a').filter((e) => e.kind === 'transcript')).toHaveLength(1);
    expect(w.events('b')).toEqual([]);
  });
});

describe('AcpSessions — approvals', () => {
  const approval = (sessionId: string, request_id = 'r1'): ApprovalPayload => ({ request_id, session_id: sessionId, agent_id: 'run', persona: 'orchestrator', tool_name: 'terminal', command: 'npm test', argument_summary: 'npm test', rule_id: 'ask', reason: 'commands ask', sequence: 1 });

  it('forwards an approval of a held session and passes the client\'s answer on as the desktop\'s', async () => {
    const w = world();
    await opened(w, 'a', 'zed');
    const s = ready(await w.ask('a', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.acp.observe({ kind: 'approval.present', payload: approval(s.sessionId) });
    expect(w.events('a').at(-1)).toEqual({ kind: 'permission.request', sessionId: s.sessionId, approval: approval(s.sessionId) });
    expect(await w.ask('a', { kind: 'permission.answer', sessionId: s.sessionId, requestId: 'r1', option: 'once' })).toEqual({ kind: 'ok' });
    expect(w.host.at(-1)).toEqual({ kind: 'session.control', request: { op: 'answerApproval', sessionId: s.sessionId, args: { requestId: 'r1', option: 'once' } } });
    expect(w.logs.some((l) => l.includes('answered approval r1') && l.includes('zed'))).toBe(true);
    expect(w.timeline.at(-1)).toBe(`${s.sessionId}: Approval answered over ACP by zed 1.0: once (terminal)`);
  });

  it('refuses an answer the desktop already gave, and one for an approval never forwarded', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.acp.observe({ kind: 'approval.present', payload: approval(s.sessionId) });
    w.hostReply = () => ({ kind: 'control.result', result: { ok: false } });
    expect(await w.ask('c1', { kind: 'permission.answer', sessionId: s.sessionId, requestId: 'r1', option: 'deny' })).toMatchObject({ kind: 'refused', code: 'refused' });
    expect(await w.ask('c1', { kind: 'permission.answer', sessionId: s.sessionId, requestId: 'never', option: 'once' })).toMatchObject({ kind: 'refused', code: 'not-found' });
  });

  it('withdraws a forwarded approval the desktop answered, and forwards none after the connection went', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.acp.observe({ kind: 'approval.present', payload: approval(s.sessionId) });
    w.acp.observe({ kind: 'approval.close', requestId: 'r1' });
    expect(w.events('c1').at(-1)).toEqual({ kind: 'permission.withdrawn', sessionId: s.sessionId, requestId: 'r1' });
    w.acp.closed('c1', 'the bridge went away');
    const before = w.frames.length;
    w.acp.observe({ kind: 'approval.present', payload: approval(s.sessionId, 'r2') });
    expect(w.frames.length).toBe(before);
  });
});

describe('AcpSessions — disconnect, resume and load', () => {
  it('keeps a disconnected session\'s slot until its run is proved ended, then frees it', async () => {
    const w = world();
    await opened(w, 'a');
    const ids: string[] = [];
    for (const tree of TREES.slice(0, 4)) {
      const s = ready(await w.ask('a', { kind: 'session.new', cwd: tree, goal: null }));
      ids.push(s.sessionId);
    }
    await w.ask('a', { kind: 'session.prompt', sessionId: ids[0]!, prompt: 'go' });
    w.acp.closed('a', 'the bridge went away');
    expect(w.acp.status()).toEqual({ enabled: true, connections: 0, active: 1, max: 4 });
    await opened(w, 'b');
    for (const tree of TREES.slice(1, 4)) ready(await w.ask('b', { kind: 'session.new', cwd: tree, goal: null }));
    expect(await w.ask('b', { kind: 'session.new', cwd: TREES[4]!, goal: null })).toMatchObject({ kind: 'refused', code: 'limit' });
    w.acp.observe(result(ids[0]!, 'tasks_complete'));
    ready(await w.ask('b', { kind: 'session.new', cwd: TREES[4]!, goal: null }));
  });

  it('lets a later connection resume a session no one holds, telling it the rows it must not replay', async () => {
    const w = world();
    await opened(w, 'a');
    const s = ready(await w.ask('a', { kind: 'session.new', cwd: TREES[0]!, goal: null }));
    await w.ask('a', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe({ kind: 'publish.increment', payload: { v: 1, sessionId: s.sessionId, seq: 3, earliestChanged: 0, rows: [0, 1, 2].map((index) => ({ index, kind: 'agent', settled: true, body: 'x', at: 'x', ts: 'y' })), diffs: [], personas: [] } } as unknown as ProcessEvent);
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    w.acp.closed('a', 'the bridge went away');
    await opened(w, 'b', 'other-host');
    expect(await w.ask('b', { kind: 'session.attach', sessionId: s.sessionId, cwd: ROOT, replay: false })).toMatchObject({ kind: 'refused', code: 'invalid' });
    const resumed = ready(await w.ask('b', { kind: 'session.attach', sessionId: s.sessionId, cwd: TREES[0]!, replay: false }));
    expect(resumed.knownRows).toBe(3);
    expect(w.timeline.at(-1)).toBe(`${s.sessionId}: Resumed over ACP by other-host 1.0`);
  });

  it('replays a loaded session\'s rows to its new holder before answering', async () => {
    const w = world();
    await opened(w, 'a');
    const s = ready(await w.ask('a', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('a', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    w.acp.closed('a', 'gone');
    await opened(w, 'b');
    w.hostReply = (r) => {
      if (r.kind === 'session.attach') w.acp.observe({ kind: 'publish.increment', payload: { v: 1, sessionId: r.sessionId, seq: 9, earliestChanged: 0, rows: [{ index: 0, kind: 'user', settled: true, body: 'go', at: 'x', ts: 'y' }], diffs: [], personas: [] } } as unknown as ProcessEvent);
      return r.kind === 'session.resume' ? { kind: 'refused', code: 'session.run-active', headline: 'already live' } : { kind: 'ack' };
    };
    const loaded = ready(await w.ask('b', { kind: 'session.attach', sessionId: s.sessionId, cwd: ROOT, replay: true }));
    expect(loaded.knownRows).toBe(0);
    expect(w.events('b')).toEqual([{ kind: 'transcript', sessionId: s.sessionId, earliestChanged: 0, replay: true, rows: [{ index: 0, kind: 'user', settled: true, body: 'go', at: 'x', ts: 'y' }] }]);
    expect(w.host.slice(-2).map((r) => r.kind)).toEqual(['session.resume', 'session.attach']);
  });

  it('ends every turn with the reason when the run host exits, and frees the slots', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.runHostExited();
    expect(w.events('c1').at(-1)).toMatchObject({ kind: 'session.lost', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(0);
  });

  it('closes every connection when ACP is switched off', async () => {
    const w = world();
    await opened(w, 'a');
    await opened(w, 'b');
    w.acp.switchedOff();
    expect(w.dropped.map((d) => d.connection).sort()).toEqual(['a', 'b']);
    expect(w.acp.status().enabled).toBe(false);
  });
});

describe('AcpSessions — mode and model', () => {
  it('admits a mode no more permissive than the workspace\'s, and a model the workspace configures', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    expect(await w.ask('c1', { kind: 'session.setMode', sessionId: s.sessionId, mode: 'autonomous' })).toMatchObject({ kind: 'refused', code: 'invalid' });
    expect(ready(await w.ask('c1', { kind: 'session.setMode', sessionId: s.sessionId, mode: 'restricted' })).mode.current).toBe('restricted');
    expect(await w.ask('c1', { kind: 'session.setModel', sessionId: s.sessionId, model: 'gpt-x' })).toMatchObject({ kind: 'refused', code: 'invalid' });
    expect(ready(await w.ask('c1', { kind: 'session.setModel', sessionId: s.sessionId, model: 'small' })).model.current).toBe('small');
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    expect(w.starts.at(-1)).toMatchObject({ permissionMode: 'restricted', entryModel: 'small' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'again' });
    expect(w.host.at(-1)).toEqual({ kind: 'session.prompt', sessionId: s.sessionId, prompt: 'again', permissionMode: 'restricted', entryModel: 'small' });
  });

  it('never logs the client\'s secrets or a token', async () => {
    const w = world();
    await opened(w);
    ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    expect(w.logs.join('\n')).not.toMatch(/token/i);
  });
});

describe('AcpSessions — parks and stale readings', () => {
  const snapshot = (sessionId: string, executionStatus: string): ProcessEvent => ({ kind: 'publish.snapshot', payload: { v: 1, sessionId, seq: 5, session: { executionStatus, pendingQuestions: [], updatedAt: '2026-12-16T10:00:00Z' } } } as unknown as ProcessEvent);

  it('does not end a turn on a snapshot\'s ended status: only the run\'s result ends it', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe(snapshot(s.sessionId, 'completed'));
    expect(w.events('c1').filter((e) => e.kind === 'turn.ended')).toEqual([]);
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    expect(w.events('c1').filter((e) => e.kind === 'turn.ended')).toHaveLength(1);
  });

  it('tells the client once that the run waits at the desktop, and ends the turn when the desktop cancels the park', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe(snapshot(s.sessionId, 'awaiting_plan_decision'));
    w.acp.observe(snapshot(s.sessionId, 'awaiting_plan_decision'));
    expect(w.events('c1').filter((e) => e.kind === 'notice')).toHaveLength(1);
    w.acp.observe(snapshot(s.sessionId, 'running'));
    w.acp.observe(snapshot(s.sessionId, 'awaiting_plan_decision'));
    w.acp.observe(snapshot(s.sessionId, 'paused'));
    expect(w.events('c1').at(-1)).toMatchObject({ kind: 'turn.ended', end: 'cancelled' });
    expect(w.acp.status().active).toBe(1);
  });

  it('ends a turn whose plan the client cancelled at the gate, when nothing was relaunched', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe(snapshot(s.sessionId, 'awaiting_plan_decision'));
    w.hostReply = (r) => (r.kind === 'session.planDecision' ? { kind: 'session.planResolved', sessionId: s.sessionId, cycle: 1, relaunched: false } : { kind: 'ack' });
    await w.ask('c1', { kind: 'session.cancel', sessionId: s.sessionId });
    expect(w.host.at(-1)).toEqual({ kind: 'session.planDecision', sessionId: s.sessionId, decision: 'cancel' });
    expect(w.events('c1').at(-1)).toMatchObject({ kind: 'turn.ended', end: 'cancelled' });
  });
});

describe('AcpSessions — questions (OQ-562)', () => {
  const question = (sessionId: string) => ({ request_id: 'q1', session_id: sessionId, conversation_id: 'c', agent_id: 'run', persona: 'orchestrator', steps: [{ id: 'a', title: 'Which?', description: '', options: [{ label: 'x', description: '' }], allow_freeform: false }] });
  const asking = (sessionId: string): ProcessEvent => ({ kind: 'publish.snapshot', payload: { v: 1, sessionId, seq: 4, session: { executionStatus: 'running', pendingQuestions: [question(sessionId)], updatedAt: 'x' } } } as unknown as ProcessEvent);

  it('keeps a run\'s question at the desktop until the owner rules otherwise: the client is told, and its answer refused', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.acp.observe(asking(s.sessionId));
    w.acp.observe(asking(s.sessionId));
    expect(w.events('c1').filter((e) => e.kind === 'notice')).toEqual([{ kind: 'notice', sessionId: s.sessionId, text: 'The run asks a question; answer it at the Rotaris desktop.' }]);
    expect(w.events('c1').some((e) => e.kind === 'state')).toBe(false);
    expect(await w.ask('c1', { kind: 'question.answer', sessionId: s.sessionId, requestId: 'q1', selected: { a: 'x' }, freeform: {} })).toMatchObject({ kind: 'refused', code: 'refused' });
    expect(w.host).toEqual([]);
  });

  it('forwards the question and passes the answer on when the wiring lets the client answer', async () => {
    const w = world({ clientAnswersQuestions: true });
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.acp.observe(asking(s.sessionId));
    expect(w.events('c1').at(-1)).toMatchObject({ kind: 'state', pendingQuestions: [{ request_id: 'q1' }] });
    expect(await w.ask('c1', { kind: 'question.answer', sessionId: s.sessionId, requestId: 'q1', selected: { a: 'x' }, freeform: {} })).toEqual({ kind: 'ok' });
    expect(w.host.at(-1)).toEqual({ kind: 'session.control', request: { op: 'answerQuestion', sessionId: s.sessionId, args: { requestId: 'q1', selected: { a: 'x' }, freeform: {} } } });
  });
});

describe('AcpSessions — the review\'s regressions', () => {
  const snapshot = (sessionId: string, executionStatus: string): ProcessEvent => ({ kind: 'publish.snapshot', payload: { v: 1, sessionId, seq: 5, session: { executionStatus, pendingQuestions: [], updatedAt: 'x' } } } as unknown as ProcessEvent);

  it('holds the turn and its slot when the desktop approves a parked plan: idle proves nothing, the relaunched run\'s result ends it', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe(snapshot(s.sessionId, 'awaiting_plan_decision'));
    w.acp.observe(snapshot(s.sessionId, 'idle'));
    expect(w.events('c1').filter((e) => e.kind === 'turn.ended')).toEqual([]);
    await w.ask('c1', { kind: 'session.close', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(1);
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    expect(w.acp.status().active).toBe(0);
  });

  it('registers no session for a connection that went while its directory was being checked', async () => {
    const w = world();
    await opened(w);
    let release: () => void = () => undefined;
    w.attachGate = new Promise((r) => { release = r; });
    const pending = w.acp.frame('c1', 99, { kind: 'session.new', cwd: TREES[0]!, goal: null });
    w.acp.closed('c1', 'the bridge went away');
    release();
    await pending;
    expect(w.acp.status().active).toBe(0);
  });

  it('sends a cancel asked for during the launch once the launch is confirmed', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    let release: (o: CommandOutcome) => void = () => undefined;
    w.startOutcome = () => new Promise<CommandOutcome>((r) => { release = r; });
    const prompting = w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    await new Promise((r) => setTimeout(r, 0));
    expect(await w.ask('c1', { kind: 'session.cancel', sessionId: s.sessionId })).toEqual({ kind: 'ok' });
    expect(w.host.some((r) => r.kind === 'session.control')).toBe(false);
    release({ ok: true, value: { sessionId: s.sessionId } });
    await prompting;
    expect(w.host.at(-1)).toEqual({ kind: 'session.control', request: { op: 'cancel', sessionId: s.sessionId, args: {} } });
  });

  it('does not leave a turn stuck when the start throws, and frees the slot on the run\'s own end', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.startOutcome = () => { throw new Error('post-work failed'); };
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' })).toMatchObject({ kind: 'refused', code: 'unavailable' });
    await w.ask('c1', { kind: 'session.close', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(1);
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    expect(w.acp.status().active).toBe(0);
  });

  it('refuses a follow-up in a workspace the desktop no longer has open', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    w.open = [];
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'again' })).toMatchObject({ kind: 'refused', code: 'refused' });
    expect(w.host.filter((r) => r.kind === 'session.prompt')).toEqual([]);
  });

  it('never exceeds a ceiling the workspace lowered after the session opened', async () => {
    const w = world();
    w.choice = { models: ['medium', 'small'], model: 'medium', permissionMode: 'autonomous' };
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    ready(await w.ask('c1', { kind: 'session.setMode', sessionId: s.sessionId, mode: 'ask' }));
    w.choice = { models: ['medium'], model: 'medium', permissionMode: 'restricted' };
    ready(await w.ask('c1', { kind: 'session.setModel', sessionId: s.sessionId, model: 'small' }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    expect(w.starts.at(-1)).toMatchObject({ permissionMode: null, entryModel: null });
  });
});

describe('AcpSessions — the second review\'s regressions', () => {
  it('asks for no mode or model when the workspace cannot be read: the run takes the workspace\'s own', async () => {
    const w = world();
    w.choice = { models: ['medium', 'small'], model: 'medium', permissionMode: 'autonomous' };
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    ready(await w.ask('c1', { kind: 'session.setMode', sessionId: s.sessionId, mode: 'ask' }));
    ready(await w.ask('c1', { kind: 'session.setModel', sessionId: s.sessionId, model: 'small' }));
    w.choice = null;
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    expect(w.starts.at(-1)).toMatchObject({ permissionMode: null, entryModel: null });
  });

  it('keeps the slot of an earlier unconfirmed launch when a later prompt is refused because that run is active', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.startOutcome = () => ({ ok: false, code: 'run-host.unreachable', headline: 'no reply' });
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' });
    w.hostReply = () => ({ kind: 'refused', code: 'session.run-active', headline: 'A run is already active.' });
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' })).toMatchObject({ kind: 'refused', code: 'busy' });
    await w.ask('c1', { kind: 'session.close', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(1);
  });

  it('frees the slot when the run host refuses a start definitely after its bound', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.startOutcome = () => ({ ok: false, code: 'run-host.unreachable', headline: 'no reply' });
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    await w.ask('c1', { kind: 'session.close', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(1);
    w.starts.at(-1)!.lateRefusal();
    expect(w.acp.status().active).toBe(0);
  });

  it('does not launch a prompt cancelled while the workspace was read', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    // The prompt is held at its first await (the workspace's choices) when the cancel arrives.
    const prompting = w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    expect(await w.ask('c1', { kind: 'session.cancel', sessionId: s.sessionId })).toEqual({ kind: 'ok' });
    expect(await prompting).toMatchObject({ kind: 'refused', code: 'refused' });
    expect(w.starts).toEqual([]);
    expect(w.acp.status().active).toBe(1);
  });
});
