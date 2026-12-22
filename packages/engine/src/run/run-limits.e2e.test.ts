import { describe, expect, it, vi } from 'vitest';
import { type SessionId } from '@rotaris/kernel';
import { answer, modelError, toolCalls, type ModelRequest, type ScriptedCall, type Usage } from '@rotaris/model';
import { openStore, StoreDal } from '@rotaris/store';
import { join } from 'node:path';
import { children, dal, dir, MODEL, sessionsWith, setDal, useIterationStore } from '../children/children.test-support.js';
import type { RunNotice } from '../hooks-port.js';
import { toSessionRecord, type RuntimePosture, type Sessions, type SessionsDeps, type StartOptions } from '../sessions.js';
import { Run } from './run.js';
import { SUPERVISOR_DEFAULTS as SUPERVISED } from './supervisor.js';

/**
 * PD-ORCH-027 through a whole run: what counts, the 80 percent notice, the pause at 100 percent on the user's pause's own
 * path (PD-ORCH-018 clause 7), and the count and the limits of one run across its pauses, its continues and a restart.
 */
const usd = (cost: string, tokens = 0): Usage => ({ input: tokens, output: 0, cost, currency: 'USD' });
const eur = (cost: string): Usage => ({ input: 0, output: 0, cost, currency: 'EUR' });
const used = (input: number, output = 0): Usage => ({ input, output });
/** One step of a root that goes on working: a tool call the port answers at once. */
const work = (usage: Usage): ScriptedCall => toolCalls([{ callId: `w${Math.random()}`, name: 'background_output', args: { task_id: 'none' } }], 'working', usage);
const delegate = (names: readonly string[], usage: Usage): ScriptedCall => toolCalls(names.map((n) => ({ callId: `d-${n}`, name: 'delegate', args: { persona: 'coding-agent', task_name: n, task: `TASK: ${n}` } })), '', usage);
const gate = () => { let open!: () => void; const hold = new Promise<void>((r) => { open = r; }); return { hold, open: () => { open(); } }; };
const tick = () => new Promise<void>((r) => { setImmediate(r); });
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 2_000 && !done(); i += 1) await tick();
  expect(done()).toBe(true);
}
const textOf = (r: ModelRequest): string => r.messages.flatMap((m) => m.content.map((c) => (c.kind === 'text' ? c.text : ''))).join('\n');

type Limits = NonNullable<RuntimePosture['runLimits']>;
const money = (limit: string): Limits => ({ money: limit, tokens: null });
const tokens = (limit: number): Limits => ({ money: null, tokens: limit });

describe('PD-ORCH-027: a run\'s limits', () => {
  useIterationStore();

  function harness(script: (persona: string, turn: number, req: ModelRequest) => ScriptedCall, limits?: Limits, over: { runtime?: Partial<RuntimePosture>; deps?: Partial<SessionsDeps> } = {}) {
    const notices: RunNotice[] = [];
    const h = sessionsWith(script, {
      runtime: { ...(limits === undefined ? {} : { runLimits: limits }), ...over.runtime },
      deps: { notice: (n) => { notices.push(n); }, ...over.deps },
    });
    return { ...h, notices };
  }
  /** A root's steps in order; the last one is repeated. */
  const steps = (calls: readonly ScriptedCall[]) => (_p: string, turn: number): ScriptedCall => calls[Math.min(turn, calls.length) - 1]!;
  const start = (sessions: Sessions, opts: StartOptions = {}): SessionId => {
    const r = sessions.start(dal, 'C:/ws', 'do the work', opts);
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value;
  };
  const recorded = (sid: SessionId) => toSessionRecord(dal.getSession(sid)!).runLimits;
  const rows = (sid: SessionId) => dal.residentRows(sid).filter((r) => r.kind === 'system').map((r) => r.body);
  const limitRows = (sid: SessionId) => rows(sid).filter((b) => b.includes('limit of'));
  const reachedEntries = (sid: SessionId) => dal.timelineOf(sid).filter((t) => t.name === 'run_limit_reached');
  const headlines = (notices: readonly RunNotice[]) => notices.map((n) => n.headline);
  const setLimits = (sessions: Sessions, sid: SessionId, args: Record<string, string | number | null>) => sessions.control({ op: 'setRunLimits', sessionId: sid, args });

  it('clause 1: with no limit set a run spends what it spends, and nothing is said', async () => {
    const { sessions, notices } = harness(steps([work(usd('1000', 5_000_000)), answer('done', usd('1000'))]));
    const sid = start(sessions);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(notices).toEqual([]);
    expect(limitRows(sid)).toEqual([]);
  });

  it('clauses 5 and 6: one notice at 80 percent, then the pause at 100 with one notice, one row and no further request', async () => {
    const { sessions, client, notices } = harness(steps([work(usd('3')), work(usd('1')), work(usd('0.5')), work(usd('0.75')), answer('never')]), money('5'));
    const sid = start(sessions);
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    expect(client.requests).toHaveLength(4);
    expect(headlines(notices)).toEqual(['Run reached 80% of its money limit', 'Run paused at its money limit']);
    expect(notices[0]!.detail).toBe('The run spent 4.00 USD of its money limit of 5.00 USD. It pauses when the limit is reached.');
    expect(notices[1]).toEqual({ severity: 'warning', headline: 'Run paused at its money limit', detail: 'The run spent 5.25 USD of its money limit of 5.00 USD. It can continue once the limit is raised.', sessionId: sid });
    expect(limitRows(sid)).toEqual(['Run paused: it spent 5.25 USD of its money limit of 5.00 USD. It can continue once the limit is raised.']);
    expect(reachedEntries(sid)).toHaveLength(1);
    // The rest is a user's pause's: the status, the reason and the open iteration a continue resumes.
    expect(dal.getSession(sid)).toMatchObject({ execution_status: 'paused', stop_reason: 'user_cancelled' });
    expect(dal.iterationsOf(sid)).toMatchObject([{ iteration: 1, state: 'open' }]);
  });

  it('clauses 5 and 6: one request that passes 80 and 100 percent is told as the pause alone', async () => {
    const { sessions, notices } = harness(steps([work(used(150_000, 60_000)), answer('never')]), tokens(200_000));
    const sid = start(sessions);
    await sessions.running(sid)!;
    expect(headlines(notices)).toEqual(['Run paused at its token limit']);
    expect(limitRows(sid)).toEqual(['Run paused: it used 210,000 of its limit of 200,000 tokens. It can continue once the limit is raised.']);
  });

  it('clause 3: requests with no figure count toward the tokens and never toward the money', async () => {
    const script = steps([work(used(400, 100)), work({ input: 100, output: 0, cost: '0.4' }), work(used(400, 0)), answer('done', used(1))]);
    const mixed = harness(script, money('1'));
    const a = start(mixed.sessions);
    expect((await mixed.sessions.running(a)!).status).toBe('completed');
    expect(mixed.notices).toEqual([]);
    const counted = harness(script, tokens(1_000), { deps: { mintSessionId: () => 'S-tokens' } });
    const b = start(counted.sessions);
    expect((await counted.sessions.running(b)!).status).toBe('interrupted');
    expect(limitRows(b)).toEqual(['Run paused: it used 1,000 of its limit of 1,000 tokens. It can continue once the limit is raised.']);
  });

  it('clause 4: two currencies are held to the one number apart', async () => {
    const { sessions, client, notices } = harness(steps([work(usd('3')), work(eur('3')), work(usd('0.5')), work(eur('2')), answer('never')]), money('5'));
    const sid = start(sessions);
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    expect(client.requests).toHaveLength(4);
    expect(headlines(notices)).toEqual(['Run paused at its money limit']);
    expect(limitRows(sid)[0]).toContain('it spent 5.00 EUR of its money limit of 5.00 EUR.');
  });

  it('clauses 2 and 6: children count and are paused with the run; the ones in flight finish, and it is one pause, one notice and one row with the sum they left', async () => {
    const both = gate();
    const { sessions, notices, client } = harness((persona, turn, req) => {
      if (persona === 'orchestrator') return turn === 1 ? delegate(['alpha', 'beta', 'gamma'], usd('0.5')) : answer('all three are in', usd('0.1'));
      if (persona === 'summariser') return answer('{}', used(0));
      const step = work(usd('2'));
      // Each child's first request is answered only once all three are in flight.
      return req.messages.some((m) => m.role === 'tool') ? answer('child done', usd('0.1')) : { parts: [{ hold: both.hold }, ...step.parts] };
    }, money('4'));
    const sid = start(sessions);
    await until(() => client.requests.length >= 5);
    const asked = client.requests.length;
    both.open();
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    // Two of the three reached 4.5; the third was in flight and finished. No agent took another step.
    expect(client.requests).toHaveLength(asked);
    expect(limitRows(sid)).toHaveLength(1);
    expect(limitRows(sid)[0]).toMatch(/^Run paused: it spent 6\.\d0 USD of its money limit of 4\.00 USD\./);
    expect(headlines(notices)).toEqual(['Run paused at its money limit']);
    expect(notices[0]!.detail).toContain(/spent (6\.\d0) USD/.exec(limitRows(sid)[0]!)![0]);
    expect(reachedEntries(sid)).toHaveLength(1);
    expect(children(sid).map((c) => c.state)).toEqual(['paused', 'paused', 'paused']);

    // Clause 7: raised for this run alone and continued, the same children finish and the count goes on from where it stood.
    expect(setLimits(sessions, sid, { money: '20' })).toEqual({ ok: true });
    expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(children(sid).map((c) => c.state)).toEqual(['succeeded', 'succeeded', 'succeeded']);
    expect(headlines(notices)).toEqual(['Run paused at its money limit']);
    expect(JSON.parse(dal.getSession(sid)!.run_limits!)).toMatchObject({ over: true, chosen: { money: '20' } });
  });

  it('clause 2: a continue with the limit still reached asks no model anything and says why, each time', async () => {
    const { sessions, client, notices } = harness(steps([work(usd('6')), answer('done', usd('1'))]), money('5'));
    const sid = start(sessions);
    await sessions.running(sid)!;
    expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    expect(sessions.prompt(sid, 'go on, please').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    expect(client.requests).toHaveLength(1);
    expect(limitRows(sid)).toHaveLength(3);
    expect(headlines(notices)).toEqual(Array.from({ length: 3 }, () => 'Run paused at its money limit'));
    // The message sent meanwhile is the resumed root's once the limit is raised, and the work is done once.
    expect(setLimits(sessions, sid, { money: '10' })).toEqual({ ok: true });
    expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(client.requests).toHaveLength(2);
    expect(textOf(client.requests[1]!)).toContain('go on, please');
  });

  it('clauses 2 and 7: the run after an ended one starts at zero, on the settings\' limit again', async () => {
    const { sessions, notices } = harness(steps([work(usd('4.5')), answer('done', usd('0.1')), work(usd('3')), answer('done again', usd('0.1')), work(usd('5')), answer('never')]), money('5'));
    const sid = start(sessions, { runLimits: { money: '50' } });
    expect(recorded(sid)).toEqual({ money: '50', tokenUsage: null });
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(recorded(sid)).toBeNull();
    expect(sessions.prompt(sid, 'a second run').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(notices).toEqual([]);
    // The third is held to the setting: the 50 was the first run's alone.
    expect(sessions.prompt(sid, 'a third run').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    expect(limitRows(sid)).toEqual(['Run paused: it spent 5.00 USD of its money limit of 5.00 USD. It can continue once the limit is raised.']);
  });

  it('clause 1: a limit chosen at rest after a run ended is the next run\'s', async () => {
    const { sessions } = harness(steps([answer('done', usd('9')), work(usd('2')), answer('never')]));
    const sid = start(sessions);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(setLimits(sessions, sid, { money: '2' })).toEqual({ ok: true });
    expect(recorded(sid)).toEqual({ money: '2', tokenUsage: null });
    expect(sessions.prompt(sid, 'again').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    expect(limitRows(sid)[0]).toContain('spent 2.00 USD of its money limit of 2.00 USD');
  });

  it('clause 7: a limit set on the live run below what it has used pauses it at once; one that is no limit is refused', async () => {
    const step = gate();
    const { sessions, client, notices } = harness((_p, turn) => (turn === 1 ? work(used(900)) : { parts: [{ hold: step.hold }, ...work(used(50)).parts] }));
    const sid = start(sessions);
    await until(() => client.requests.length === 2);
    for (const args of [{}, { money: '0' }, { money: 'five' }, { tokenUsage: 0 }, { tokenUsage: 1.5 }, { tokens: 5 }, { month: '5' }]) expect(setLimits(sessions, sid, args as never), JSON.stringify(args)).toEqual({ ok: false });
    expect(setLimits(sessions, sid, { tokenUsage: 800 })).toEqual({ ok: true });
    expect(dal.getSession(sid)!.execution_status).toBe('pausing');
    step.open();
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    expect(client.requests).toHaveLength(2);
    expect(limitRows(sid)).toEqual(['Run paused: it used 950 of its limit of 800 tokens. It can continue once the limit is raised.']);
    expect(headlines(notices)).toEqual(['Run paused at its token limit']);
  });

  it('clause 2: the count, the raise and the 80 percent already told survive the process', async () => {
    const script = steps([work(usd('4')), work(usd('1.5')), answer('done', usd('0.1'))]);
    const first = harness(script, money('5'));
    const sid = start(first.sessions);
    await first.sessions.running(sid)!;
    expect(headlines(first.notices)).toEqual(['Run reached 80% of its money limit', 'Run paused at its money limit']);
    // The application is closed and opened: another process's sessions over the same store file.
    dal.db.close();
    setDal(new StoreDal(openStore(join(dir, 'workspace.db'))));
    let turn = 0;
    const second = harness(() => { turn += 1; return turn === 1 ? work(usd('0.5')) : answer('done', usd('0.1')); }, money('5'));
    expect(second.sessions.resume(dal, 'C:/ws', sid).ok).toBe(true);
    expect(second.sessions.continueSession(sid, 'continue').ok).toBe(true);
    expect((await second.sessions.running(sid)!).status).toBe('interrupted');
    expect(second.client.requests).toHaveLength(0);
    expect(limitRows(sid).at(-1)).toContain('spent 5.50 USD of its money limit of 5.00 USD');
    // 5.5 + 0.5 + 0.1 passes 80 percent of 7.5, which this run was told of before.
    expect(setLimits(second.sessions, sid, { money: '7.5' })).toEqual({ ok: true });
    expect(second.sessions.continueSession(sid, 'continue').ok).toBe(true);
    expect((await second.sessions.running(sid)!).status).toBe('completed');
    expect(headlines(second.notices)).toEqual(['Run paused at its money limit']);
  });

  it('clause 6: a limit reached while the user\'s own pause or stop is under way is not lost: the continue rests on it', async () => {
    for (const op of ['pause', 'cancel'] as const) {
      const step = gate();
      const { sessions, client, notices } = harness(() => ({ parts: [...work(used(500)).parts.slice(0, 1), { hold: step.hold }, ...work(used(500)).parts.slice(1)] }), tokens(400), { deps: { mintSessionId: () => `S-${op}` } });
      const sid = start(sessions);
      await until(() => client.requests.length === 1);
      expect(sessions.control({ op, sessionId: sid, args: {} })).toEqual({ ok: true });
      step.open();
      expect((await sessions.running(sid)!).status).toBe('interrupted');
      expect(notices, op).toEqual([]);
      if (op === 'cancel') continue; // The stop cut the request, so it reported no figure and there is nothing to rest on.
      expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
      await sessions.running(sid)!;
      expect(client.requests).toHaveLength(1);
      expect(headlines(notices)).toEqual(['Run paused at its token limit']);
    }
  });

  it('clause 6: a limit reached by the answer that finishes the work pauses nothing; the run completes and says so once', async () => {
    const { sessions, notices } = harness(steps([work(usd('2')), answer('It is done.', usd('4')), answer('And this too.', usd('1'))]), money('5'));
    const sid = start(sessions);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(dal.iterationsOf(sid)).toMatchObject([{ state: 'closed', outcome: 'succeeded' }]);
    expect(headlines(notices)).toEqual(['Run finished at its money limit']);
    expect(limitRows(sid)).toEqual(['The run spent 6.00 USD of its money limit of 5.00 USD. Its work was already finished, so nothing was paused.']);
    expect(sessions.prompt(sid, 'one more thing').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(notices).toHaveLength(1);
  });

  it('clause 6: with a queued prompt still waiting the same answer pauses the run; the continue does the prompt and not the finished work', async () => {
    const step = gate();
    const { sessions, client } = harness((_p, turn) => (turn === 1 ? { parts: [{ hold: step.hold }, ...answer('It is done.', usd('6')).parts] } : answer('The changelog is written.', usd('1'))), money('5'));
    const sid = start(sessions);
    await until(() => client.requests.length === 1);
    expect(sessions.control({ op: 'createQueuedPrompt', sessionId: sid, args: { text: 'write the changelog' } }).ok).toBe(true);
    step.open();
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    expect(limitRows(sid)).toHaveLength(1);
    expect(dal.iterationsOf(sid)).toMatchObject([{ state: 'closed', outcome: 'succeeded' }]);
    setLimits(sessions, sid, { money: '50' });
    expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('completed');
    // One request, for the prompt's own iteration: the finished work is asked for no second time.
    expect(client.requests).toHaveLength(2);
    expect(client.requests[1]!.messages.at(-1)!.content.map((c) => (c.kind === 'text' ? c.text : '')).join('\n')).toContain('write the changelog');
    expect(dal.iterationsOf(sid)).toMatchObject([{ task: 'do the work', outcome: 'succeeded' }, { task: 'write the changelog', outcome: 'succeeded' }]);
  });

  it('clause 6: continued without the agents a limit paused while it is still reached, the choice holds: they are cancelled, and stay so once it is raised', async () => {
    const { sessions, client } = harness((persona, turn) => {
      if (persona === 'orchestrator') return turn === 1 ? delegate(['alpha'], usd('1')) : answer('It is done.', usd('0.1'));
      if (persona === 'summariser') return answer('{}', used(0));
      return work(usd('6'));
    }, money('5'));
    const sid = start(sessions);
    await sessions.running(sid)!;
    expect(children(sid).map((c) => c.state)).toEqual(['paused']);
    const asked = client.requests.length;
    expect(sessions.continueSession(sid, 'continue', { withoutPaused: true }).ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('interrupted');
    expect(children(sid).map((c) => c.state)).toEqual(['cancelled']);
    expect(dal.iterationsOf(sid)).toMatchObject([{ state: 'closed', outcome: 'cancelled' }]);
    expect(client.requests).toHaveLength(asked);
    setLimits(sessions, sid, { money: '50' });
    expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(children(sid).map((c) => c.state)).toEqual(['cancelled']);
    expect(client.requests).toHaveLength(asked + 1);
  });

  it('clause 2: a pause at the message limit keeps the count for the continue; cancelled there, the next run starts at zero', async () => {
    for (const action of ['continue', 'cancel'] as const) {
      const { sessions } = harness(steps([answer('one', usd('3')), answer('two', usd('3')), answer('three', usd('3'))]), money('5'), { runtime: { messageLimit: 1 }, deps: { mintSessionId: () => `S-${action}` } });
      const sid = start(sessions);
      expect((await sessions.running(sid)!).status).toBe('interrupted');
      expect(dal.getSession(sid)!.execution_status).toBe('paused_message_limit');
      expect(sessions.continueSession(sid, action).ok).toBe(true);
      await sessions.running(sid);
      if (action === 'cancel') { expect(sessions.prompt(sid, 'something else').ok).toBe(true); await sessions.running(sid); }
      expect(JSON.parse(dal.getSession(sid)!.run_limits!), action).toMatchObject({ money: { USD: action === 'cancel' ? '3' : expect.stringMatching(/^[36]$/) as unknown as string } });
    }
  });

  it('clause 2: every attempt a retry makes counts', async () => {
    const { sessions } = harness((_p, turn) => (turn === 1 ? { parts: [{ part: { kind: 'usage', usage: used(40) } }, { part: { kind: 'finish', reason: 'stop' } }] } : answer('done', used(2))), tokens(1_000));
    const sid = start(sessions);
    await sessions.running(sid)!;
    const row = dal.getSession(sid)!;
    expect(JSON.parse(row.run_limits!)).toMatchObject({ tokens: row.tokens_input + row.tokens_output });
    expect(row.tokens_input).toBeGreaterThanOrEqual(42);
  });

  describe('clause 2: every helper call of the run counts', () => {
    const NO_ANSWER = 'this test has no classifier';
    type Counting = { countUsage?: ((usage: Usage, model: typeof MODEL) => void) | undefined };
    const spend = (ctx: Counting) => { ctx.countUsage!(used(1_000), MODEL); };

    it('the strategy choice, before the pre-flight and the root ask anything', async () => {
      let preflights = 0;
      const { sessions, client } = harness(() => answer('never'), tokens(900), {
        runtime: { chooseStrategy: true },
        deps: { chooseStrategy: async (ctx) => { spend(ctx); return { strategy: 'orchestrator', reason: 'r', fallback: false }; }, preflight: async () => { preflights += 1; throw new Error(NO_ANSWER); } },
      });
      const sid = start(sessions);
      expect((await sessions.running(sid)!).status).toBe('interrupted');
      expect([preflights, client.requests.length]).toEqual([0, 0]);
      expect(limitRows(sid)).toHaveLength(1);
      expect(dal.getSession(sid)!.execution_status).toBe('paused');
    });

    it('the intent classifier: under the plan gate too, where a user\'s pause is refused, the run rests before it plans', async () => {
      for (const runStartMode of ['auto', 'plan'] as const) {
        const { sessions, client, notices } = harness(() => answer('never'), tokens(900), {
          runtime: { runStartMode },
          deps: { mintSessionId: () => `S-${runStartMode}`, planWithholds: () => false, preflight: async (ctx) => { spend(ctx); throw new Error(NO_ANSWER); } },
        });
        const sid = start(sessions);
        expect((await sessions.running(sid)!).status, runStartMode).toBe('interrupted');
        expect(client.requests).toHaveLength(0);
        expect(dal.getSession(sid)!.execution_status).toBe('paused');
        expect(headlines(notices)).toEqual(['Run paused at its token limit']);
      }
    });

    it('the goal check: its verdict arrives, and the root is not sent back past the limit', async () => {
      const { sessions, client } = harness(() => answer('I did half of it.', used(10)), tokens(900), {
        deps: { judgeGoal: async (ctx) => { spend(ctx); return { kind: 'unmet', reason: 'half is missing' }; } },
      });
      const sid = start(sessions, { goal: 'All of it is done.' });
      expect((await sessions.running(sid)!).status).toBe('interrupted');
      expect(client.requests).toHaveLength(1);
      // The goal is unmet, so the answer did not finish the work: the task waits for the continue.
      expect(dal.iterationsOf(sid)).toMatchObject([{ state: 'closed', outcome: 'cancelled' }]);
    });

    it('the goal check: a verdict that lets the answer stand finishes the run, and nothing is asked again', async () => {
      for (const kind of ['met', 'undecided'] as const) {
        const { sessions, client, notices } = harness(() => answer('All of it is done.', used(10)), tokens(900), {
          deps: { mintSessionId: () => `S-${kind}`, judgeGoal: async (ctx) => { spend(ctx); return { kind, reason: 'r' }; } },
        });
        const sid = start(sessions, { goal: 'All of it is done.' });
        expect((await sessions.running(sid)!).status, kind).toBe('completed');
        expect(client.requests).toHaveLength(1);
        expect(dal.iterationsOf(sid)).toMatchObject([{ state: 'closed', outcome: 'succeeded' }]);
        expect(dal.timelineOf(sid).filter((t) => t.name === 'goal_checked').map((t) => (JSON.parse(t.metadata) as { verdict: string }).verdict)).toEqual([kind]);
        expect(headlines(notices)).toEqual(['Run finished at its token limit']);
      }
    });

    it('the pre-flight is not asked past a limit the strategy choice reached under the user\'s own pause', async () => {
      const held = gate();
      let preflights = 0;
      const { sessions, client, notices } = harness(() => answer('never'), tokens(900), {
        runtime: { chooseStrategy: true },
        deps: { chooseStrategy: async (ctx) => { await held.hold; spend(ctx); return { strategy: 'orchestrator', reason: 'r', fallback: false }; }, preflight: async () => { preflights += 1; throw new Error(NO_ANSWER); } },
      });
      const sid = start(sessions);
      expect(sessions.control({ op: 'pause', sessionId: sid, args: {} })).toEqual({ ok: true });
      held.open();
      expect((await sessions.running(sid)!).status).toBe('interrupted');
      expect([preflights, client.requests.length]).toEqual([0, 0]);
      expect(headlines(notices)).toEqual([]);
      // No intent was read, so none is recorded for the continue to carry.
      expect(dal.timelineOf(sid).map((t) => t.name)).not.toContain('run_continuation_intent');
    });

    it('under the plan gate the user\'s pending pause is refused, and a limit reached beneath it is still read before the cycle spends', async () => {
      const held = gate();
      const { sessions, client, notices } = harness(() => answer('1. Do it.', used(10)), tokens(900), {
        runtime: { runStartMode: 'plan' },
        deps: { planWithholds: () => false, preflight: async (ctx) => { await held.hold; spend(ctx); throw new Error(NO_ANSWER); } },
      });
      const sid = start(sessions);
      expect(sessions.control({ op: 'pause', sessionId: sid, args: {} })).toEqual({ ok: true });
      held.open();
      expect((await sessions.running(sid)!).status).toBe('interrupted');
      expect(client.requests).toHaveLength(0);
      expect(dal.getSession(sid)).toMatchObject({ execution_status: 'paused', plan_cycle: null });
      expect(headlines(notices)).toEqual(['Run paused at its token limit']);
      expect(dal.timelineOf(sid).map((t) => t.name)).not.toContain('run_pause_refused');
    });

    it('the loop supervisor\'s classifier', async () => {
      const { sessions, client } = harness(() => work(used(1)), tokens(900), {
        deps: { supervisor: (_root, _sid, countUsage) => ({ config: { ...SUPERVISED, messageThreshold: 2 }, classifier: { classify: async () => { spend({ countUsage }); return { loop_detected: false, reason: 'progressing', corrective_message: '' }; } } }) },
      });
      const sid = start(sessions);
      expect((await sessions.running(sid)!).status).toBe('interrupted');
      expect(client.requests.length).toBeLessThan(5);
      expect(limitRows(sid)[0]).toMatch(/used 1,00\d of its limit of 900 tokens/);
    });

    it('a child\'s report summariser', async () => {
      const { sessions } = harness((persona, turn) => {
        if (persona === 'orchestrator') return turn === 1 ? delegate(['alpha'], used(1)) : answer('done', used(1));
        if (persona === 'summariser') return answer('{}', used(1_000));
        return answer('child done', used(1));
      }, tokens(900));
      const sid = start(sessions);
      await sessions.running(sid)!;
      expect(limitRows(sid)[0]).toMatch(/used 1,00\d of its limit of 900 tokens/);
    });
  });

  describe('clause 6 at the plan gate (PD-ORCH-005 clause 11 refuses a pause there)', () => {
    const planned = { runtime: { runStartMode: 'plan' as const }, deps: { planWithholds: () => false } };

    it('a limit reached before the plan is written stops the cycle at its step; raised, the continue plans', async () => {
      const { sessions, client, notices } = harness(steps([work(usd('6')), answer('1. Do it.', usd('1'))]), money('5'), planned);
      const sid = start(sessions);
      expect((await sessions.running(sid)!).status).toBe('interrupted');
      expect(client.requests).toHaveLength(1);
      expect(dal.getSession(sid)).toMatchObject({ execution_status: 'paused', plan_cycle: null });
      expect(headlines(notices)).toEqual(['Run paused at its money limit']);
      expect(limitRows(sid)).toHaveLength(1);
      setLimits(sessions, sid, { money: '50' });
      expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
      await sessions.running(sid)!;
      expect(dal.getSession(sid)!.execution_status).toBe('awaiting_plan_decision');
    });

    it('a child of the plan cycle that reaches the limit stops before its next step, and the root before its own', async () => {
      const { sessions, client, notices } = harness((persona, turn) => {
        if (persona === 'orchestrator') return turn === 1 ? delegate(['alpha'], usd('1')) : answer('1. Do it.', usd('1'));
        if (persona === 'summariser') return answer('{}', used(0));
        return work(usd('6'));
      }, money('5'), planned);
      const sid = start(sessions);
      expect((await sessions.running(sid)!).status).toBe('interrupted');
      // The root had asked for its next step before the child's figure arrived; nothing was asked after it, a report's summary included.
      expect(client.requests).toHaveLength(3);
      expect(children(sid).map((c) => c.state)).toEqual(['cancelled']);
      expect(dal.getSession(sid)).toMatchObject({ execution_status: 'paused', plan_cycle: null });
      expect(headlines(notices)).toEqual(['Run paused at its money limit']);
      expect(limitRows(sid)).toHaveLength(1);
      setLimits(sessions, sid, { money: '500' });
      expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
    });

    it('clause 2: a run cancelled at its plan is over, so the next one starts at zero', async () => {
      const { sessions } = harness(steps([answer('1. Do it.', usd('4')), answer('1. Do that.', usd('4'))]), money('5'), planned);
      const sid = start(sessions);
      await sessions.running(sid)!;
      expect(sessions.planDecision(sid, 'cancel').ok).toBe(true);
      expect(sessions.prompt(sid, 'something else').ok).toBe(true);
      await sessions.running(sid)!;
      expect(limitRows(sid)).toEqual([]);
      expect(JSON.parse(dal.getSession(sid)!.run_limits!)).toMatchObject({ money: { USD: '4' } });
    });

    it('a cycle whose request reaches the limit and fails, or whose turn raises, pauses as it does outside the gate; raised, the continue plans', async () => {
      const failed = (): ScriptedCall => ({ parts: [{ part: { kind: 'usage', usage: usd('6') } }, { error: modelError({ code: 'http', headline: '503 overloaded', transient: false }) }] });
      for (const how of ['fails', 'raises'] as const) {
        let turns = 0;
        const { sessions, notices } = harness(() => { turns += 1; return turns === 1 ? how === 'fails' ? failed() : work(usd('6')) : answer('1. Do it.', usd('1')); }, money('5'), { runtime: planned.runtime, deps: { ...planned.deps, mintSessionId: () => `S-${how}` } });
        const inner = Run.prototype as unknown as { turn: (...a: unknown[]) => Promise<unknown> };
        const turn = inner.turn;
        const raising = how === 'raises' ? vi.spyOn(inner, 'turn').mockImplementationOnce(async function (this: unknown, ...a) { await turn.apply(this, a); throw new Error('the turn raised'); }) : null;
        const sid = start(sessions);
        expect((await sessions.running(sid)!).status, how).toBe('interrupted');
        raising?.mockRestore();
        expect(dal.getSession(sid), how).toMatchObject({ execution_status: 'paused', plan_cycle: null });
        expect(headlines(notices)).toEqual(['Run paused at its money limit']);
        expect(rows(sid).filter((b) => b.startsWith('Run failed'))).toEqual([]);
        setLimits(sessions, sid, { money: '50' });
        expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
        await sessions.running(sid)!;
        expect(dal.getSession(sid)!.execution_status).toBe('awaiting_plan_decision');
        expect(JSON.parse(dal.getSession(sid)!.run_limits!)).toMatchObject({ money: { USD: '7' }, over: false });
      }
    });

    it('a plan finished as the limit is reached is kept and waits: approve and revise are refused with the edit kept, until the limit is raised', async () => {
      for (const decision of ['approve', 'revise'] as const) {
        const { sessions, client, notices } = harness(steps([answer('1. Do it.', usd('6')), answer('done', usd('1'))]), money('5'), { runtime: planned.runtime, deps: { ...planned.deps, mintSessionId: () => `S-${decision}` } });
        const sid = start(sessions);
        await sessions.running(sid)!;
        expect(headlines(notices)).toEqual(['Run reached its money limit']);
        expect(sessions.planEdit(sid, '1. Do it as I say.').ok).toBe(true);
        expect(sessions.planDecision(sid, decision, 'and test it')).toEqual({ ok: false, error: { code: 'run-limit-reached', reason: 'The run spent 6.00 USD of its money limit of 5.00 USD. Its plan can be approved or revised once the limit is raised.' } });
        expect(dal.getSession(sid)!.execution_status).toBe('awaiting_plan_decision');
        expect(client.requests).toHaveLength(1);
        setLimits(sessions, sid, { money: '50' });
        expect(sessions.planDecision(sid, decision, 'and test it').ok).toBe(true);
        await sessions.running(sid)!;
        expect(textOf(client.requests[1]!)).toContain('1. Do it as I say.');
        expect(textOf(client.requests[1]!).includes('and test it')).toBe(decision === 'revise');
        expect(headlines(notices)).toHaveLength(1);
      }
    });

    it('cancelling the run at its gate is never refused for the limit', async () => {
      const { sessions } = harness(steps([answer('1. Do it.', usd('6'))]), money('5'), planned);
      const sid = start(sessions);
      await sessions.running(sid)!;
      expect(sessions.planDecision(sid, 'cancel').ok).toBe(true);
    });

    it('REQ-ORCH-154: a decision whose run reaches the limit before it is carried out goes on with the continue', async () => {
      const cases = [['approve', 'continue'], ['approve', 'message'], ['revise', 'continue'], ['revise', 'cut']] as const;
      for (const [decision, how] of cases) {
        const at = `${decision}, ${how}`;
        let preflights = 0;
        // The decision's own classification reaches the limit; in the last case the further cycle's first step does.
        const preflight: NonNullable<SessionsDeps['preflight']> = async (ctx) => { preflights += 1; if (preflights === 2 && how !== 'cut') ctx.countUsage!(usd('6'), MODEL); throw new Error('none'); };
        const { sessions, client } = harness(steps([answer('1. Do it.', usd('1')), ...(how === 'cut' ? [work(usd('6'))] : []), answer('2. Done.', usd('1'))]), money('5'), { runtime: planned.runtime, deps: { ...planned.deps, preflight, mintSessionId: () => `S-${decision}-${how}` } });
        const sid = start(sessions);
        await sessions.running(sid)!;
        expect(sessions.planEdit(sid, '1. Do it as I say.').ok).toBe(true);
        expect(sessions.planDecision(sid, decision, 'and test it').ok, at).toBe(true);
        expect((await sessions.running(sid)!).status, at).toBe('interrupted');
        expect(limitRows(sid), at).toHaveLength(1);
        // Continued without a raise first: the decision outlives a second rest.
        expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
        await sessions.running(sid)!;
        const asked = client.requests.length;
        setLimits(sessions, sid, { money: '50' });
        if (how === 'message') expect(sessions.prompt(sid, 'go on, please').ok).toBe(true);
        else expect(sessions.continueSession(sid, 'continue').ok).toBe(true);
        await sessions.running(sid)!;
        const sent = textOf(client.requests[asked]!);
        expect(sent, at).toContain('1. Do it as I say.');
        expect(sent.includes('and test it'), at).toBe(decision === 'revise');
        expect(sent.includes('go on, please'), at).toBe(how === 'message');
        if (decision === 'revise') expect(dal.planCyclesOf(sid).map((c) => [c.cycle, c.decision, c.changes]), at).toEqual([[1, 'revise', ''], [2, null, 'and test it']]);
        else expect(dal.getSession(sid)!.execution_status, at).toBe('completed');
        // Carried out, it is handed on no further.
        if (how === 'continue' && decision === 'approve') {
          expect(sessions.prompt(sid, 'something else').ok).toBe(true);
          await sessions.running(sid)!;
          expect(textOf(client.requests.at(-1)!)).not.toContain('the user approved this plan in the product');
        }
      }
    });

    it('REQ-ORCH-154: that decision, the edit and the count survive the process', async () => {
      let preflights = 0;
      const first = harness(steps([answer('1. Do it.', usd('1'))]), money('5'), { runtime: planned.runtime, deps: { ...planned.deps, preflight: async (ctx) => { preflights += 1; if (preflights === 2) ctx.countUsage!(usd('6'), MODEL); throw new Error('none'); } } });
      const sid = start(first.sessions);
      await first.sessions.running(sid)!;
      first.sessions.planEdit(sid, '1. Do it as I say.');
      expect(first.sessions.planDecision(sid, 'approve').ok).toBe(true);
      await first.sessions.running(sid)!;
      dal.db.close();
      setDal(new StoreDal(openStore(join(dir, 'workspace.db'))));
      const second = harness(() => answer('done', usd('1')), money('50'), planned);
      expect(second.sessions.resume(dal, 'C:/ws', sid).ok).toBe(true);
      expect(second.sessions.continueSession(sid, 'continue').ok).toBe(true);
      expect((await second.sessions.running(sid)!).status).toBe('completed');
      expect(second.client.requests).toHaveLength(1);
      expect(textOf(second.client.requests[0]!)).toContain('1. Do it as I say.');
    });
  });
});
