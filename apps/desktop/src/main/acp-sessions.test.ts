import { describe, expect, it } from 'vitest';
import { ACP_MODEL_CHOICES_MAX, AcpLinkReplySchema, type AcpLinkDownFrame, type AcpLinkEvent, type AcpLinkReply, type AcpLinkRequest, type ApprovalPayload, type CommandOutcome, type ProcessEvent, type ProcessReply, type RunHostRequest } from '@rotaris/contracts';
import { BridgeProtocol } from './acp/bridge-protocol.js';
import { AcpSessions, type AcpChoicesAt, type AcpStartInput } from './acp-sessions.js';

const ROOT = '/w/repo';
const TREES = ['/w/trees/t1', '/w/trees/t2', '/w/trees/t3', '/w/trees/t4', '/w/trees/t5'];

interface World {
  readonly acp: AcpSessions;
  readonly frames: { connection: string; frame: AcpLinkDownFrame }[];
  readonly dropped: { connection: string; reason: string }[];
  readonly starts: AcpStartInput[];
  readonly host: RunHostRequest[];
  /** The late-reply hook each run-host request was given, by index into `host`. */
  readonly lates: (((reply: ProcessReply) => void) | null)[];
  readonly logs: string[];
  readonly timeline: string[];
  hostReply: (r: RunHostRequest) => ProcessReply | Promise<ProcessReply>;
  onEvent?: (connection: string, event: AcpLinkEvent) => void;
  startOutcome: (i: AcpStartInput) => CommandOutcome | Promise<CommandOutcome>;
  choice: { refused: string } | { profileName?: string | null; profiles?: string[]; models: string[]; model: string | null; permissionMode: 'restricted' | 'ask' | 'autonomous' } | null;
  choicesAt: AcpChoicesAt[];
  attachGate: Promise<void> | null;
  /** Runs inside the workspace read, the first await of a prompt. */
  duringChoices: (() => void) | null;
  open: { workspaceId: string; root: string; wcId: number }[];
  /** Sends one request and answers the reply main delivered for it. */
  ask(connection: string, request: AcpLinkRequest): Promise<AcpLinkReply>;
  events(connection: string): AcpLinkEvent[];
}

function world(): World {
  const frames: World['frames'] = [];
  let nextSession = 1;
  let nextId = 1;
  const w: World = {
    frames, choicesAt: [], dropped: [], starts: [], host: [], lates: [], logs: [], timeline: [],
    hostReply: (r) => (r.kind === 'session.prompt' ? { kind: 'ack' } : r.kind === 'session.attach' ? { kind: 'ack' } : r.kind === 'session.resume' ? { kind: 'session.resumed', sessionId: r.sessionId } : r.kind === 'session.control' ? { kind: 'control.result', result: { ok: true } } : { kind: 'ack' }),
    startOutcome: (i) => ({ ok: true, value: { sessionId: i.sessionId } }),
    open: [{ workspaceId: 'ws-1', root: ROOT, wcId: 7 }],
    choice: { models: ['medium', 'small'], model: 'medium', permissionMode: 'ask' },
    attachGate: null,
    duringChoices: null,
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
    deliver: (connection, frame) => {
      frames.push({ connection, frame });
      if (frame.kind === 'event') w.onEvent?.(connection, frame.event);
    },
    drop: (connection, reason) => w.dropped.push({ connection, reason }),
    openWorkspaces: () => w.open,
    checkAttach: async (root, path) => { if (w.attachGate) await w.attachGate; return root === ROOT && TREES.includes(path) ? { ok: true, path } : { ok: false, message: `${path} is not a worktree of ${root}` }; },
    choices: async (_root, at) => { w.choicesAt.push(at); w.duringChoices?.(); return w.choice === null ? null : { ...w.choice }; },
    start: async (input) => { w.starts.push(input); return w.startOutcome(input); },
    runHost: async (r, late) => { w.host.push(r); w.lates.push(late ?? null); return w.hostReply(r); },
    audit: (_ws, sessionId, message) => { w.timeline.push(`${sessionId}: ${message}`); },
    mintSessionId: () => { const id = `s${nextSession}`; nextSession += 1; return id; },
    canonical: (p) => p.replace(/\/+$/, ''),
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
  it('PD-CONFIG-021 refuses an unusable profile in its own words, and answers one it takes with the names there are', async () => {
    const w = world();
    await opened(w);
    w.choice = { refused: 'Unknown run profile “Missing”. Available: Planning.' };
    expect(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null, profileName: 'Missing' })).toMatchObject({ kind: 'refused', message: 'Unknown run profile “Missing”. Available: Planning.' });
    w.choice = { models: ['medium', 'small'], model: 'medium', permissionMode: 'ask', profileName: 'Planning', profiles: ['Planning'] };
    const view = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null, profileName: 'Planning' }));
    expect(view).toMatchObject({ profileName: 'Planning', availableProfiles: ['Planning'] });
    await w.ask('c1', { kind: 'session.prompt', sessionId: view.sessionId, prompt: 'plan' });
    expect(w.starts[0]?.profileName).toBe('Planning');
    // Until it started, the session is asked about by the profile's name; from then on by what it holds.
    w.acp.observe(result(view.sessionId, 'tasks_complete'));
    await Promise.resolve();
    w.choice = { models: ['medium', 'small'], model: 'small', permissionMode: 'restricted' };
    await w.ask('c1', { kind: 'session.prompt', sessionId: view.sessionId, prompt: 'more' });
    expect(w.choicesAt).toEqual([{ profileName: 'Missing' }, { profileName: 'Planning' }, { profileName: 'Planning' }, { sessionId: view.sessionId }]);
  });

  it('PD-CONFIG-021 an explicit Standard is carried as one, and a session that named nothing asks for the default', async () => {
    const w = world();
    await opened(w);
    w.choice = { models: ['medium'], model: 'medium', permissionMode: 'ask', profileName: null, profiles: ['Planning'] };
    for (const named of [{ profileName: null }, {}]) {
      const view = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null, ...named }));
      expect(view).toMatchObject({ profileName: null, availableProfiles: ['Planning'] });
      expect(w.choicesAt.at(-1)).toEqual(named);
      await w.ask('c1', { kind: 'session.prompt', sessionId: view.sessionId, prompt: 'go' });
      expect(w.starts.at(-1)).toMatchObject({ sessionId: view.sessionId, profileName: null });
    }
  });

  it('welcomes a connection with the session cap', async () => {
    const w = world();
    await opened(w);
    expect(w.frames[0]).toEqual({ connection: 'c1', frame: { kind: 'welcome', v: 1, connection: 'c1', maxSessions: 4 } });
  });

  it('answers a new session within the link\'s contract however many models the workspace configures', async () => {
    for (const [configured, offered] of [[551, 551], [ACP_MODEL_CHOICES_MAX + 7, ACP_MODEL_CHOICES_MAX]] as const) {
      const w = world();
      const models = Array.from({ length: configured }, (_, i) => `provider/model-${i}`);
      w.choice = { models, model: models.at(-1)!, permissionMode: 'ask' };
      await opened(w);
      const reply = await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null });
      expect(AcpLinkReplySchema.safeParse(reply).error).toBeUndefined();
      const { model } = ready(reply);
      expect(model.available).toHaveLength(offered);
      expect(model.available).toContain(model.current);
    }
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
    expect(w.starts).toEqual([{ workspaceId: 'ws-1', workspaceRoot: ROOT, wcId: 7, sessionId: s.sessionId, prompt: 'fix the failing unit test', attach: { path: TREES[0] }, goal: 'Keep the diff small.', permissionMode: null, entryModel: null, late: expect.any(Function) }]);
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
    // The run parks at its message limit instead of stopping: the cancel already asked for is sent as the park's own.
    w.hostReply = (r) => (r.kind === 'session.continue' ? { kind: 'session.continued', sessionId: s.sessionId, resumed: false, messageLimit: 20 } : { kind: 'ack' });
    w.acp.observe({ kind: 'publish.snapshot', payload: { v: 1, sessionId: s.sessionId, seq: 2, session: { executionStatus: 'paused_message_limit', pendingQuestions: [] } } } as unknown as ProcessEvent);
    await new Promise((r) => setTimeout(r, 0));
    expect(w.host.at(-1)).toEqual({ kind: 'session.continue', sessionId: s.sessionId, action: 'cancel' });
    expect(w.events('c1').at(-1)).toMatchObject({ kind: 'turn.ended', end: 'cancelled' });
    expect(w.host.filter((r) => r.kind === 'session.continue')).toHaveLength(1);
  });

  it('cancels a run parked at its message limit through the park\'s own control', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe({ kind: 'publish.snapshot', payload: { v: 1, sessionId: s.sessionId, seq: 2, session: { executionStatus: 'paused_message_limit', pendingQuestions: [] } } } as unknown as ProcessEvent);
    w.hostReply = (r) => (r.kind === 'session.continue' ? { kind: 'session.continued', sessionId: s.sessionId, resumed: false, messageLimit: 20 } : { kind: 'ack' });
    expect(await w.ask('c1', { kind: 'session.cancel', sessionId: s.sessionId })).toEqual({ kind: 'ok' });
    expect(w.host.filter((r) => r.kind === 'session.control')).toEqual([]);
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

  it('keeps a run\'s question at the desktop for clients without forms: the client is told, and its answer refused', async () => {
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

  it('sends an outstanding question on resume and leaves a desktop winner in place', async () => {
    const w = world();
    await opened(w);
    const { sessionId } = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.acp.observe(asking(sessionId));
    w.acp.closed('c1', 'gone');
    w.acp.opened('c2', client('forms'), true);
    ready(await w.ask('c2', { kind: 'session.attach', sessionId, cwd: ROOT, replay: false }));
    expect(w.events('c2').at(-1)).toMatchObject({ kind: 'state', pendingQuestions: [{ request_id: 'q1' }] });
    w.hostReply = () => ({ kind: 'refused', code: 'gone', headline: 'Already answered' });
    expect(await w.ask('c2', { kind: 'question.cancel', sessionId, requestId: 'q1' })).toMatchObject({ kind: 'refused' });
    expect(w.timeline.join(' ')).not.toContain('declined');
  });

  it('forwards the question and passes the answer on only for a form-capable holder (PD-MCP-006 revision 2)', async () => {
    const w = world();
    w.acp.opened('c1', client('forms'), true);
    w.acp.opened('c2', client('other'), true);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.acp.observe(asking(s.sessionId));
    expect(w.events('c1').at(-1)).toMatchObject({ kind: 'state', pendingQuestions: [{ request_id: 'q1' }] });
    const answer = { kind: 'question.answer', sessionId: s.sessionId, requestId: 'q1', selected: { a: 'x' }, freeform: {} } as const;
    expect(await w.ask('c2', answer)).toMatchObject({ kind: 'refused', code: 'not-found' });
    expect(await w.ask('c1', answer)).toEqual({ kind: 'ok' });
    expect(w.timeline.at(-1)).toContain('Question answered over ACP by forms');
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
    // The run did start: the run host says so when it is asked after the launch that answered without proof.
    w.hostReply = (r) => (r.kind === 'session.resume' ? { kind: 'refused', code: 'session.run-active', headline: 'active' } : { kind: 'ack' });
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
  it('sends the client\'s own mode when the workspace cannot be read, and no model: the engine holds the mode under the configured one', async () => {
    const w = world();
    w.choice = { models: ['medium', 'small'], model: 'medium', permissionMode: 'autonomous' };
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    ready(await w.ask('c1', { kind: 'session.setMode', sessionId: s.sessionId, mode: 'ask' }));
    ready(await w.ask('c1', { kind: 'session.setModel', sessionId: s.sessionId, model: 'small' }));
    w.choice = null;
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    expect(w.starts.at(-1)).toMatchObject({ permissionMode: 'ask', entryModel: null });
  });

  it('refuses a new prompt while an earlier launch is unconfirmed, sends nothing, and keeps the slot', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.startOutcome = () => ({ ok: false, code: 'run-host.unreachable', headline: 'no reply' });
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' })).toMatchObject({ kind: 'refused', code: 'unavailable' });
    const two = await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' });
    expect(two).toMatchObject({ kind: 'refused', code: 'busy' });
    expect((two as { message: string }).message).toMatch(/not confirmed to have ended/);
    expect(w.host.filter((r) => r.kind === 'session.prompt' || r.kind === 'session.resume')).toEqual([]);
    await w.ask('c1', { kind: 'session.close', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(1);
  });

  it('frees the slot on a definite refusal of the start after its bound, and starts afresh on the next prompt', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.startOutcome = () => ({ ok: false, code: 'run-host.unreachable', headline: 'no reply' });
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.starts.at(-1)!.late({ kind: 'refused', code: 'session.no-model', headline: 'No model is configured' });
    expect(w.events('c1').at(-1)).toEqual({ kind: 'notice', sessionId: s.sessionId, text: 'The run of the earlier prompt ended (failed); this session takes a new prompt.' });
    w.startOutcome = (i) => ({ ok: true, value: { sessionId: i.sessionId } });
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'again' })).toEqual({ kind: 'turn.started', sessionId: s.sessionId });
    expect(w.starts).toHaveLength(2);
    expect(w.host.filter((r) => r.kind === 'session.prompt')).toEqual([]);
  });

  it('does not launch a prompt cancelled while the workspace was read, and frees its slot once the session is closed', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    // The prompt is held at its first await (the workspace's choices) when the cancel arrives.
    const prompting = w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    expect(await w.ask('c1', { kind: 'session.cancel', sessionId: s.sessionId })).toEqual({ kind: 'ok' });
    expect(await prompting).toMatchObject({ kind: 'refused', code: 'refused' });
    expect(w.starts).toEqual([]);
    await w.ask('c1', { kind: 'session.close', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(0);
  });
});

describe('AcpSessions — the third review\'s regressions', () => {
  const snapshot = (sessionId: string, executionStatus: string): ProcessEvent => ({ kind: 'publish.snapshot', payload: { v: 1, sessionId, seq: 5, session: { executionStatus, pendingQuestions: [], updatedAt: 'x' } } } as unknown as ProcessEvent);
  const turnEnds = (w: World) => w.events('c1').filter((e) => e.kind === 'turn.ended');

  it('gives back the client\'s mode, never more, when a lowered ceiling is raised again', async () => {
    const w = world();
    w.choice = { models: ['medium'], model: 'medium', permissionMode: 'autonomous' };
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    ready(await w.ask('c1', { kind: 'session.setMode', sessionId: s.sessionId, mode: 'ask' }));
    w.choice = { models: ['medium'], model: 'medium', permissionMode: 'restricted' };
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' });
    expect(w.starts.at(-1)).toMatchObject({ permissionMode: null });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    w.choice = { models: ['medium'], model: 'medium', permissionMode: 'autonomous' };
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' });
    expect(w.host.filter((r) => r.kind === 'session.prompt').at(-1)).toMatchObject({ permissionMode: 'ask' });
    // Only the run the client's choice governed is audited as chosen.
    expect(w.timeline).toEqual([`${s.sessionId}: Started over ACP by host 1.0`, `${s.sessionId}: Prompted over ACP by host 1.0, with mode ask chosen for this run`]);
  });

  it('takes no result published before this launch was sent as this turn\'s', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    // A desktop run of the same session ends while the next prompt reads the workspace.
    w.duringChoices = () => { w.acp.observe(result(s.sessionId, 'tasks_complete')); w.acp.observe(snapshot(s.sessionId, 'paused')); };
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' })).toEqual({ kind: 'turn.started', sessionId: s.sessionId });
    expect(turnEnds(w)).toHaveLength(1);
    await w.ask('c1', { kind: 'session.close', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(1);
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    expect(w.acp.status().active).toBe(0);
  });

  it('closes a follow-up\'s detached turn on the run\'s own result, and on a late definite refusal', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    w.hostReply = () => ({ kind: 'refused', code: 'run-host.unreachable', headline: 'The run host did not answer' });
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' })).toMatchObject({ kind: 'refused', code: 'unavailable' });
    // The run did start: it streams, and its result closes the detached turn without a second answer to the prompt.
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    expect(turnEnds(w)).toHaveLength(1);
    expect(w.events('c1').at(-1)).toMatchObject({ kind: 'notice', text: /ended \(completed\)/ });
    expect(w.acp.status().active).toBe(1);

    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'three' })).toMatchObject({ kind: 'refused', code: 'unavailable' });
    const late = w.lates.at(-1)!;
    late({ kind: 'ack' });
    expect(w.acp.status().active).toBe(1);
    w.hostReply = (r) => (r.kind === 'session.resume' ? { kind: 'refused', code: 'session.run-active', headline: 'active' } : { kind: 'ack' });
    // Settled by the late ack, the turn is asked after: the run host says the run is active, so the prompt waits.
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'four' })).toMatchObject({ kind: 'refused', code: 'busy' });

    const t = ready(await w.ask('c1', { kind: 'session.new', cwd: TREES[0]!, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: t.sessionId, prompt: 'one' });
    w.acp.observe(result(t.sessionId, 'tasks_complete'));
    w.hostReply = () => ({ kind: 'refused', code: 'run-host.unreachable', headline: 'The run host did not answer' });
    await w.ask('c1', { kind: 'session.prompt', sessionId: t.sessionId, prompt: 'two' });
    w.lates.at(-1)!({ kind: 'refused', code: 'session.no-model', headline: 'No model is configured' });
    expect(w.events('c1').at(-1)).toMatchObject({ kind: 'notice', sessionId: t.sessionId, text: /ended \(failed\)/ });
    await w.ask('c1', { kind: 'session.close', sessionId: t.sessionId });
    expect(w.acp.status().active).toBe(1);
  });

  const runActive = (r: RunHostRequest): ProcessReply => (r.kind === 'session.resume' ? { kind: 'refused', code: 'session.run-active', headline: 'active' } : { kind: 'ack' });
  const resumed = (r: RunHostRequest): ProcessReply => (r.kind === 'session.resume' ? { kind: 'session.resumed', sessionId: r.sessionId } : { kind: 'ack' });
  const flush = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0)); };

  it('asks the run host as soon as a detached launch has answered, and takes the next prompt once it proves no run', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.startOutcome = () => ({ ok: false, code: 'session.lock-held', headline: 'The session could not be started' });
    w.hostReply = runActive;
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' })).toMatchObject({ kind: 'refused', code: 'unavailable' });
    await flush();
    // Asked at once: the run host says a run is active, so the turn stays.
    expect(w.host.map((r) => r.kind)).toEqual(['session.resume']);
    w.hostReply = resumed;
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' })).toEqual({ kind: 'turn.started', sessionId: s.sessionId });
    expect(w.host.map((r) => r.kind)).toEqual(['session.resume', 'session.resume', 'session.prompt']);
    expect(w.events('c1').some((e) => e.kind === 'notice' && /holds no run of the earlier prompt/.test(e.text))).toBe(true);
  });

  it('starts afresh a session the run host never recorded', async () => {
    const w = world();
    await opened(w);
    const t = ready(await w.ask('c1', { kind: 'session.new', cwd: TREES[0]!, goal: null }));
    w.startOutcome = () => ({ ok: false, code: 'session.history-failed', headline: 'The session could not be started' });
    w.hostReply = (r) => (r.kind === 'session.resume' ? { kind: 'refused', code: 'session.no-session', headline: 'none' } : { kind: 'ack' });
    await w.ask('c1', { kind: 'session.prompt', sessionId: t.sessionId, prompt: 'one' });
    await flush();
    w.startOutcome = (i) => ({ ok: true, value: { sessionId: i.sessionId } });
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: t.sessionId, prompt: 'two' })).toEqual({ kind: 'turn.started', sessionId: t.sessionId });
    expect(w.starts.filter((i) => i.sessionId === t.sessionId)).toHaveLength(2);
    expect(w.host.filter((r) => r.kind === 'session.prompt')).toEqual([]);
  });

  it('proves nothing from a resume once a park was seen: the prompt waits', async () => {
    const w = world();
    await opened(w);
    const u = ready(await w.ask('c1', { kind: 'session.new', cwd: TREES[1]!, goal: null }));
    w.startOutcome = () => ({ ok: false, code: 'session.lock-held', headline: 'The session could not be started' });
    w.hostReply = runActive;
    await w.ask('c1', { kind: 'session.prompt', sessionId: u.sessionId, prompt: 'one' });
    await flush();
    w.acp.observe(snapshot(u.sessionId, 'awaiting_plan_decision'));
    w.hostReply = resumed;
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: u.sessionId, prompt: 'two' })).toMatchObject({ kind: 'refused', code: 'busy' });
  });

  it('frees a detached turn with no run once its session is closed, its connection ends, or a request meets the cap', async () => {
    const w = world();
    await opened(w, 'c1');
    await opened(w, 'c2');
    w.startOutcome = () => ({ ok: false, code: 'session.history-failed', headline: 'The session could not be started' });
    w.hostReply = runActive;
    const ids: string[] = [];
    for (const tree of TREES.slice(0, 3)) {
      const x = ready(await w.ask('c1', { kind: 'session.new', cwd: tree, goal: null }));
      await w.ask('c1', { kind: 'session.prompt', sessionId: x.sessionId, prompt: 'go' });
      ids.push(x.sessionId);
    }
    const held = ready(await w.ask('c2', { kind: 'session.new', cwd: TREES[3]!, goal: null }));
    await flush();
    await w.ask('c1', { kind: 'session.close', sessionId: ids[0]! });
    expect(w.acp.status().active).toBe(4);
    // The run host now has no run of any of them: a close asks after the session it closes, and frees it.
    w.hostReply = resumed;
    await w.ask('c1', { kind: 'session.close', sessionId: ids[1]! });
    await flush();
    expect(w.acp.status().active).toBe(3);
    // The connection's end asks after the session it still held; the first waits for the next chance.
    w.acp.closed('c1', 'the bridge went away');
    await flush();
    expect(w.acp.status().active).toBe(2);
    expect(held.sessionId).toBeDefined();

    // At the cap, a detached turn the run host proves empty gives its slot back to the request that meets it.
    const v = world();
    await opened(v);
    v.startOutcome = () => ({ ok: false, code: 'session.history-failed', headline: 'The session could not be started' });
    v.hostReply = runActive;
    for (const tree of TREES.slice(0, 4)) {
      const x = ready(await v.ask('c1', { kind: 'session.new', cwd: tree, goal: null }));
      if (tree === TREES[0]) { await v.ask('c1', { kind: 'session.prompt', sessionId: x.sessionId, prompt: 'go' }); await flush(); await v.ask('c1', { kind: 'session.close', sessionId: x.sessionId }); await flush(); }
    }
    expect(v.acp.status().active).toBe(4);
    v.hostReply = resumed;
    expect(ready(await v.ask('c1', { kind: 'session.new', cwd: TREES[4]!, goal: null })).cwd).toBe(TREES[4]);
    expect(v.acp.status().active).toBe(4);
  });

  it('settles and asks after a detached start whose late answer proves nothing, and audits a start confirmed late', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.startOutcome = () => ({ ok: false, code: 'run-host.unreachable', headline: 'no reply' });
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    expect(w.host).toEqual([]);
    w.hostReply = resumed;
    w.starts.at(-1)!.late({ kind: 'refused', code: 'session.lock-held', headline: 'locked' });
    await flush();
    expect(w.host.map((r) => r.kind)).toEqual(['session.resume']);
    await w.ask('c1', { kind: 'session.close', sessionId: s.sessionId });
    expect(w.acp.status().active).toBe(0);

    const t = ready(await w.ask('c1', { kind: 'session.new', cwd: TREES[0]!, goal: null }));
    w.hostReply = runActive;
    await w.ask('c1', { kind: 'session.prompt', sessionId: t.sessionId, prompt: 'go' });
    w.starts.at(-1)!.late({ kind: 'session.started', sessionId: t.sessionId });
    await flush();
    expect(w.timeline.at(-1)).toBe(`${t.sessionId}: Started over ACP by host 1.0, confirmed after its bound`);
    w.acp.observe(result(t.sessionId, 'tasks_complete'));
    await w.ask('c1', { kind: 'session.close', sessionId: t.sessionId });
    expect(w.acp.status().active).toBe(0);
  });

  it('launches nothing when ACP is switched off while a session is resumed for its follow-up', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    w.hostReply = (r) => {
      if (r.kind === 'session.prompt') return { kind: 'refused', code: 'session.not-live', headline: 'not live' };
      if (r.kind === 'session.resume') { w.acp.switchedOff(); return { kind: 'session.resumed', sessionId: r.sessionId }; }
      return { kind: 'ack' };
    };
    await w.acp.frame('c1', 77, { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' });
    expect(w.host.map((r) => r.kind)).toEqual(['session.prompt', 'session.resume']);
    expect(w.acp.status()).toMatchObject({ enabled: false, connections: 0, active: 0 });
  });

  it('forgets what was seen during a not-live answer: the resent prompt\'s turn is not ended by it', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    let first = true;
    w.hostReply = (r) => {
      if (r.kind === 'session.prompt' && first) { first = false; w.acp.observe(result(s.sessionId, 'tasks_complete')); w.acp.observe(snapshot(s.sessionId, 'awaiting_plan_decision')); return { kind: 'refused', code: 'session.not-live', headline: 'not live' }; }
      if (r.kind === 'session.resume') return { kind: 'session.resumed', sessionId: r.sessionId };
      return { kind: 'ack' };
    };
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' })).toEqual({ kind: 'turn.started', sessionId: s.sessionId });
    expect(turnEnds(w)).toHaveLength(1);
    expect(w.events('c1').filter((e) => e.kind === 'notice')).toEqual([]);
  });

  it('stops a run that shows after its cancelled launch went unconfirmed, once', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    let release: (o: CommandOutcome) => void = () => undefined;
    w.startOutcome = () => new Promise<CommandOutcome>((r) => { release = r; });
    const prompting = w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    await new Promise((r) => setTimeout(r, 0));
    await w.ask('c1', { kind: 'session.cancel', sessionId: s.sessionId });
    release({ ok: false, code: 'run-host.unreachable', headline: 'no reply' });
    expect(await prompting).toMatchObject({ kind: 'refused', code: 'unavailable' });
    expect(w.host.filter((r) => r.kind === 'session.control')).toEqual([]);
    w.acp.observe(snapshot(s.sessionId, 'running'));
    w.acp.observe(snapshot(s.sessionId, 'running'));
    await new Promise((r) => setTimeout(r, 0));
    expect(w.host.filter((r) => r.kind === 'session.control')).toEqual([{ kind: 'session.control', request: { op: 'cancel', sessionId: s.sessionId, args: {} } }]);
  });

  it('says a park met during the launch once the turn has started, and ends the turn when the desktop cancelled it meanwhile', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.startOutcome = (i) => { w.acp.observe(snapshot(i.sessionId, 'awaiting_plan_decision')); return { ok: true, value: { sessionId: i.sessionId } }; };
    await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    const kinds = w.events('c1').map((e) => e.kind);
    expect(kinds.at(-1)).toBe('notice');
    expect(w.events('c1').at(-1)).toMatchObject({ text: /decision on its plan/ });
    expect(turnEnds(w)).toEqual([]);

    const t = ready(await w.ask('c1', { kind: 'session.new', cwd: TREES[0]!, goal: null }));
    w.startOutcome = (i) => { w.acp.observe(snapshot(i.sessionId, 'awaiting_plan_decision')); w.acp.observe(snapshot(i.sessionId, 'paused')); return { ok: true, value: { sessionId: i.sessionId } }; };
    await w.ask('c1', { kind: 'session.prompt', sessionId: t.sessionId, prompt: 'go' });
    expect(turnEnds(w)).toEqual([{ kind: 'turn.ended', sessionId: t.sessionId, end: 'cancelled', stopReason: 'user_cancelled', message: null }]);
  });

  it('does not bring back a slot the run host\'s exit freed while a prompt read the workspace', async () => {
    const w = world();
    await opened(w);
    const s = ready(await w.ask('c1', { kind: 'session.new', cwd: ROOT, goal: null }));
    w.duringChoices = () => { w.acp.runHostExited(); };
    expect(await w.ask('c1', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' })).toMatchObject({ kind: 'refused' });
    expect(w.starts).toEqual([]);
    expect(w.acp.status().active).toBe(0);
  });
});

describe('AcpSessions — the fourth review\'s regressions', () => {
  it('leaves untouched a hold another connection took while a close waited on its cancel', async () => {
    const w = world();
    await opened(w, 'a');
    await opened(w, 'b');
    const s = ready(await w.ask('a', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('a', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    let release: () => void = () => undefined;
    w.hostReply = (r) => (r.kind === 'session.control'
      ? new Promise<ProcessReply>((done) => { release = () => done({ kind: 'control.result', result: { ok: true } }); })
      : { kind: 'ack' });
    const closing = w.ask('a', { kind: 'session.close', sessionId: s.sessionId });
    await new Promise((r) => setTimeout(r, 0));
    // During the cancel's wait, A goes and B resumes the session.
    w.acp.closed('a', 'the bridge went away');
    expect(ready(await w.ask('b', { kind: 'session.attach', sessionId: s.sessionId, cwd: ROOT, replay: false })).sessionId).toBe(s.sessionId);
    release();
    expect(await closing).toEqual({ kind: 'ok' });
    // B still holds it: B may choose its mode, and the run's end reaches B.
    expect(ready(await w.ask('b', { kind: 'session.setMode', sessionId: s.sessionId, mode: 'restricted' })).mode.current).toBe('restricted');
    w.acp.observe(result(s.sessionId, 'user_cancelled', 'interrupted', 'paused'));
    expect(w.events('b').at(-1)).toMatchObject({ kind: 'turn.ended', end: 'cancelled' });
  });

  it('sends a deferred cancel for the turn it was asked of, and not for the next holder\'s turn', async () => {
    const w = world();
    await opened(w, 'a');
    await opened(w, 'b');
    const s = ready(await w.ask('a', { kind: 'session.new', cwd: ROOT, goal: null }));
    let release: (o: CommandOutcome) => void = () => undefined;
    w.startOutcome = () => new Promise<CommandOutcome>((r) => { release = r; });
    const prompting = w.ask('a', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    await new Promise((r) => setTimeout(r, 0));
    await w.ask('a', { kind: 'session.cancel', sessionId: s.sessionId });
    w.acp.closed('a', 'the bridge went away');
    ready(await w.ask('b', { kind: 'session.attach', sessionId: s.sessionId, cwd: ROOT, replay: false }));
    release({ ok: true, value: { sessionId: s.sessionId } });
    await prompting.catch(() => undefined);
    const cancels = () => w.host.filter((r) => r.kind === 'session.control').length;
    expect(cancels()).toBe(1);
    w.acp.observe(result(s.sessionId, 'user_cancelled', 'interrupted', 'paused'));
    expect(await w.ask('b', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'next' })).toEqual({ kind: 'turn.started', sessionId: s.sessionId });
    w.acp.observe({ kind: 'publish.snapshot', payload: { v: 1, sessionId: s.sessionId, seq: 9, session: { executionStatus: 'running', pendingQuestions: [], updatedAt: 'x' } } } as unknown as ProcessEvent);
    await new Promise((r) => setTimeout(r, 0));
    expect(cancels()).toBe(1);
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    expect(w.events('b').filter((e) => e.kind === 'turn.ended').at(-1)).toMatchObject({ end: 'completed' });
  });
});

describe('AcpSessions — nothing is held after a wait for a connection that went (independent review of #208)', () => {
  const flush = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0)); };
  const row = (sessionId: string, index: number): ProcessEvent => ({ kind: 'publish.increment', payload: { v: 1, sessionId, seq: 9 + index, earliestChanged: index, rows: [{ index, kind: 'user', settled: true, body: `row ${index}`, at: 'x', ts: 'y' }], diffs: [], personas: [] } } as unknown as ProcessEvent);

  /**
   * Four slots taken — three held sessions and one detached turn whose run the run host says is active — and a released
   * session to take. From `defer()` on, the run host's answer to the next probe waits until `release` is called.
   */
  async function atCap() {
    const w = world();
    await opened(w, 'a');
    const target = ready(await w.ask('a', { kind: 'session.new', cwd: TREES[0]!, goal: null }));
    await w.ask('a', { kind: 'session.close', sessionId: target.sessionId });
    let deferred = false;
    let release: (r: ProcessReply) => void = () => undefined;
    w.hostReply = (r) => {
      if (r.kind !== 'session.resume') return { kind: 'ack' };
      if (!deferred) return { kind: 'refused', code: 'session.run-active', headline: 'active' };
      return new Promise<ProcessReply>((done) => { release = done; });
    };
    w.startOutcome = () => ({ ok: false, code: 'session.history-failed', headline: 'The session could not be started' });
    const detached = ready(await w.ask('a', { kind: 'session.new', cwd: TREES[1]!, goal: null }));
    await w.ask('a', { kind: 'session.prompt', sessionId: detached.sessionId, prompt: 'go' });
    await w.ask('a', { kind: 'session.close', sessionId: detached.sessionId });
    await flush();
    for (const tree of TREES.slice(2, 5)) ready(await w.ask('a', { kind: 'session.new', cwd: tree, goal: null }));
    expect(w.acp.status().active).toBe(4);
    deferred = true;
    return { w, target: target.sessionId, release: (r: ProcessReply) => release(r) };
  }

  /** Drive the real bridge and coordinator together; only the ordered link is in memory. */
  async function bridge(w: World) {
    type Reply = { id: number; result?: unknown; error?: { code: number } };
    const pending = new Map<number, (reply: Reply) => void>();
    const updates: unknown[] = [];
    const protocol = new BridgeProtocol({
      agentVersion: '1', log: () => undefined,
      connect: async (hello, onEvent) => {
        w.onEvent = (connection, event) => { if (connection === 'b') onEvent(event); };
        w.acp.opened('b', hello.client, hello.elicitation);
        return { ok: true, maxSessions: 4, link: { request: (r) => w.ask('b', r), close: () => w.acp.closed('b', 'gone') } };
      },
      write: (line) => {
        const message = JSON.parse(line) as Reply & { method?: string; params?: unknown };
        if (message.method === 'session/update') updates.push(message.params);
        else pending.get(message.id)?.(message);
      },
    });
    let next = 0;
    const call = (method: string, params: unknown) => new Promise<Reply>((resolve) => {
      const id = ++next;
      pending.set(id, resolve);
      protocol.onLine(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
    expect((await call('initialize', { protocolVersion: 1 })).result).toBeDefined();
    return { call, updates };
  }

  it.each(['session/load', 'session/resume'])('PD-MCP-006: close cancels %s waiting for capacity before it holds anything', async (method) => {
    const { w, target, release } = await atCap();
    const { call } = await bridge(w);
    const params = { sessionId: target, cwd: TREES[0], mcpServers: [] };
    const probes = w.host.length;
    const taking = call(method, params);
    expect(w.host[probes]?.kind).toBe('session.resume');
    expect((await call('session/close', { sessionId: target })).result).toEqual({});
    release({ kind: 'session.resumed', sessionId: 'x' });
    expect((await taking).error).toMatchObject({ code: -31003 });
    expect(w.acp.status().active).toBe(3);
    expect((await call('session/new', { cwd: ROOT, mcpServers: [] })).result).toBeDefined();
    expect(w.acp.status().active).toBe(4);
  });

  it.each([['load', true], ['resume', false]] as const)('PD-MCP-006: logs once, by the client\'s name, a close that cancels a pending %s, and its late probe takes no hold', async (_label, replay) => {
    const { w, target, release } = await atCap();
    await opened(w, 'b', 'zed');
    const taking = w.ask('b', { kind: 'session.attach', sessionId: target, cwd: TREES[0]!, replay });
    await flush();
    const cancelled = () => w.logs.filter((line) => line.includes('pending attach'));
    // Another connection's close reaches nothing of b's: it is refused, cancels nothing and logs no cancel.
    expect(await w.ask('a', { kind: 'session.close', sessionId: target })).toMatchObject({ kind: 'refused', code: 'not-found' });
    expect(cancelled()).toEqual([]);
    expect(await w.ask('b', { kind: 'session.close', sessionId: target })).toEqual({ kind: 'ok' });
    // A second close finds nothing pending or held, and logs no second cancel.
    expect(await w.ask('b', { kind: 'session.close', sessionId: target })).toMatchObject({ kind: 'refused', code: 'not-found' });
    release({ kind: 'session.resumed', sessionId: 'x' });
    expect(await taking).toMatchObject({ kind: 'refused', code: 'unavailable' });
    await flush();
    expect(cancelled()).toEqual([`acp: the pending attach of session ${target} was closed by zed 1.0`]);
    expect(w.logs.join('\n')).not.toMatch(/token/i);
    expect(w.logs.filter((line) => line.includes(`session ${target} loaded`) || line.includes(`session ${target} resumed`))).toEqual([]);
    expect(w.timeline.filter((line) => line.startsWith(`${target}:`))).toEqual([]);
    expect(w.host.filter((r) => r.kind === 'session.attach')).toEqual([]);
    expect(await w.ask('b', { kind: 'session.setMode', sessionId: target, mode: 'ask' })).toMatchObject({ kind: 'refused', code: 'not-found' });
    expect(w.acp.status().active).toBe(3);
    await opened(w, 'c');
    expect(ready(await w.ask('c', { kind: 'session.attach', sessionId: target, cwd: TREES[0]!, replay: false })).sessionId).toBe(target);
  });

  it('PD-MCP-006: only the replacement owns a probe shared by close and reload', async () => {
    const { w, target, release } = await atCap();
    const { call } = await bridge(w);
    const params = { sessionId: target, cwd: TREES[0], mcpServers: [] };
    const load = call('session/load', params);
    await call('session/close', { sessionId: target });
    const reload = call('session/load', params);
    release({ kind: 'session.resumed', sessionId: 'x' });
    expect((await load).error).toMatchObject({ code: -31003 });
    expect((await reload).result).toBeDefined();
    expect((await call('session/set_mode', { sessionId: target, modeId: 'ask' })).result).toEqual({});
    expect(w.acp.status().active).toBe(4);
    await call('session/close', { sessionId: target });
    expect(w.acp.status().active).toBe(3);
  });

  it.each([
    ['session.resume', 'success'], ['session.resume', 'failure'],
    ['session.attach', 'success'], ['session.attach', 'failure'],
  ])('PD-MCP-006: a late %s %s cannot steal a reload on the same connection', async (stage, outcome) => {
    const w = world();
    await opened(w, 'a');
    const { sessionId } = ready(await w.ask('a', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('a', { kind: 'session.prompt', sessionId, prompt: 'go' });
    w.acp.observe(result(sessionId, 'tasks_complete'));
    w.acp.closed('a', 'gone');
    const { call, updates } = await bridge(w);
    const params = { sessionId, cwd: ROOT, mcpServers: [] };
    const gate = () => ({ entered: Promise.withResolvers<void>(), reply: Promise.withResolvers<ProcessReply>() });
    const first = gate();
    const second = gate();
    const waiting = [first, second];
    const normal = w.hostReply;
    w.hostReply = (r) => {
      if (r.kind !== stage) return normal(r);
      const next = waiting.shift()!;
      next.entered.resolve();
      return next.reply.promise;
    };
    const load = call('session/load', params);
    await first.entered.promise;
    expect((await call('session/close', { sessionId })).result).toEqual({});
    const reload = call('session/load', params);
    await second.entered.promise;
    const ok: ProcessReply = stage === 'session.resume' ? { kind: 'session.resumed', sessionId } : { kind: 'ack' };
    first.reply.resolve(outcome === 'success' ? ok : { kind: 'refused', code: 'session.no-session', headline: 'gone' });
    expect((await load).error).toBeDefined();
    expect(w.acp.status().active).toBe(1);
    expect(w.host.filter((r) => r.kind === 'session.attach')).toHaveLength(stage === 'session.resume' ? 0 : 2);
    w.acp.observe(row(sessionId, 0));
    expect(w.events('b').at(-1)).toMatchObject({ kind: 'transcript', replay: true });
    expect(updates).toContainEqual(expect.objectContaining({ sessionId, update: expect.objectContaining({ sessionUpdate: 'user_message_chunk' }) }));
    second.reply.resolve(ok);
    expect((await reload).result).toBeDefined();
    expect(w.timeline.filter((line) => line.includes('Loaded over ACP'))).toHaveLength(1);
    w.acp.observe(row(sessionId, 1));
    expect(w.events('b').at(-1)).toMatchObject({ kind: 'transcript', replay: false });
    expect((await call('session/set_mode', { sessionId, modeId: 'ask' })).result).toEqual({});
    w.acp.closed('b', 'gone');
    expect(w.acp.status().active).toBe(0);
  });

  it('takes nothing for a connection that went while an attach at the cap waited on the probe, so another may take it', async () => {
    const { w, target, release } = await atCap();
    await opened(w, 'b');
    const taking = w.ask('b', { kind: 'session.attach', sessionId: target, cwd: TREES[0]!, replay: false });
    await flush();
    expect(w.host.filter((r) => r.kind === 'session.resume').length).toBeGreaterThan(0);
    w.acp.closed('b', 'the bridge went away');
    // The probe now proves the detached turn ran nothing: a slot frees while the attach still waits.
    release({ kind: 'session.resumed', sessionId: 'x' });
    expect(await taking).toMatchObject({ kind: 'refused', code: 'unavailable' });
    expect(w.acp.status().active).toBe(3);
    await opened(w, 'c');
    expect(ready(await w.ask('c', { kind: 'session.attach', sessionId: target, cwd: TREES[0]!, replay: false })).sessionId).toBe(target);
  });

  it('takes nothing when ACP was switched off while an attach waited on the probe', async () => {
    const { w, target, release } = await atCap();
    await opened(w, 'b');
    const taking = w.ask('b', { kind: 'session.attach', sessionId: target, cwd: TREES[0]!, replay: false });
    await flush();
    w.acp.switchedOff();
    release({ kind: 'session.resumed', sessionId: 'x' });
    expect(await taking).toMatchObject({ kind: 'refused', code: 'unavailable' });
    w.acp.switchedOn();
    await opened(w, 'c');
    expect(ready(await w.ask('c', { kind: 'session.attach', sessionId: target, cwd: TREES[0]!, replay: false })).sessionId).toBe(target);
  });

  it('opens nothing for a connection that went while a new session at the cap waited on the probe', async () => {
    const { w, release } = await atCap();
    await opened(w, 'b');
    const opening = w.ask('b', { kind: 'session.new', cwd: ROOT, goal: null });
    await flush();
    w.acp.closed('b', 'the bridge went away');
    release({ kind: 'session.resumed', sessionId: 'x' });
    expect(await opening).toMatchObject({ kind: 'refused', code: 'unavailable' });
    expect(w.acp.status().active).toBe(3);
  });

  it('leaves a later holder\'s replay marked when an earlier, cut-off load finishes during it', async () => {
    const w = world();
    await opened(w, 'a');
    const s = ready(await w.ask('a', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('a', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'go' });
    w.acp.observe(result(s.sessionId, 'tasks_complete'));
    w.acp.closed('a', 'gone');
    const resumes: ((r: ProcessReply) => void)[] = [];
    w.hostReply = (r) => (r.kind === 'session.resume' ? new Promise<ProcessReply>((done) => { resumes.push(done); }) : { kind: 'ack' });
    await opened(w, 'b');
    const bLoading = w.ask('b', { kind: 'session.attach', sessionId: s.sessionId, cwd: ROOT, replay: true });
    await flush();
    w.acp.closed('b', 'gone');
    await opened(w, 'c');
    const cLoading = w.ask('c', { kind: 'session.attach', sessionId: s.sessionId, cwd: ROOT, replay: true });
    await flush();
    expect(resumes).toHaveLength(2);
    // B's load ends while C's replay is still in flight.
    resumes[0]!({ kind: 'session.resumed', sessionId: s.sessionId });
    expect(await bLoading).toMatchObject({ kind: 'refused', code: 'unavailable' });
    w.acp.observe(row(s.sessionId, 0));
    expect(w.events('c').at(-1)).toMatchObject({ kind: 'transcript', replay: true });
    resumes[1]!({ kind: 'session.resumed', sessionId: s.sessionId });
    expect(ready(await cLoading).knownRows).toBe(0);
    // After C's load, rows are live again.
    w.acp.observe(row(s.sessionId, 1));
    expect(w.events('c').at(-1)).toMatchObject({ kind: 'transcript', replay: false });
    expect(w.events('b')).toEqual([]);
  });

  it('launches nothing for a prompt whose connection went while it waited on the probe', async () => {
    const w = world();
    await opened(w, 'a');
    let deferred = false;
    let release: (r: ProcessReply) => void = () => undefined;
    w.hostReply = (r) => {
      if (r.kind !== 'session.resume') return { kind: 'ack' };
      if (!deferred) return { kind: 'refused', code: 'session.run-active', headline: 'active' };
      return new Promise<ProcessReply>((done) => { release = done; });
    };
    w.startOutcome = () => ({ ok: false, code: 'session.history-failed', headline: 'The session could not be started' });
    const s = ready(await w.ask('a', { kind: 'session.new', cwd: ROOT, goal: null }));
    await w.ask('a', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'one' });
    await flush();
    deferred = true;
    const prompting = w.ask('a', { kind: 'session.prompt', sessionId: s.sessionId, prompt: 'two' });
    await flush();
    w.acp.closed('a', 'gone');
    release({ kind: 'session.resumed', sessionId: s.sessionId });
    expect(await prompting).toMatchObject({ kind: 'refused', code: 'unavailable' });
    expect(w.starts).toHaveLength(1);
    expect(w.host.filter((r) => r.kind === 'session.prompt')).toEqual([]);
    expect(w.acp.status().active).toBe(0);
  });
});
