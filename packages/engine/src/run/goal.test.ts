import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GOAL_CHECK_LIMIT, GOAL_MAX } from '@rotaris/contracts';
import { FakeClock, mintMachineId, type SessionId } from '@rotaris/kernel';
import { migrateStore, openStore, StoreDal, forgetSpelling } from '@rotaris/store';
import { answer, DefaultAgentBackend, ScriptedModelClient, type ModelRequest, type ScriptedCall } from '@rotaris/model';
import { RUN_CONFIG_DEFAULTS, Sessions, type GoalCheckContext, type GoalVerdict, type Publisher, type ToolPort } from '../index.js';
import { GOAL_HEADING, goalLayer, goalLimitRowText, goalMetRowText, goalUnmetRowText, goalUnmetText, sessionGoalOf } from './goal.js';

const HOST = mintMachineId('0000000000000000000000000000000e');
const MODEL = { providerId: 'p', modelId: 'm', dialect: 'chat' as const };
const NONE: Publisher = { increment: () => undefined, snapshot: () => undefined };
const GOAL = 'Every test in the importer package passes.';
const REQUEST = 'Fix the failing importer tests.';

const lastUserText = (req: ModelRequest): string => {
  const user = [...req.messages].reverse().find((m) => m.role === 'user');
  return user ? user.content.map((p) => (p.kind === 'text' ? p.text : '')).join('') : '';
};

const systemText = (req: ModelRequest): string => req.messages.filter((m) => m.role === 'system').map((m) => m.content.map((p) => (p.kind === 'text' ? p.text : '')).join('')).join('\n\n');
/** One id sequence across every `Sessions` a test builds over the same store. */
let minted = 0;

describe('PD-ORCH-023: the goal\'s texts', () => {
  it('clause 4: the layer states the goal as the finishing condition, and is nothing with no goal', () => {
    expect(goalLayer(null)).toBe('');
    const layer = goalLayer(GOAL);
    expect(layer.startsWith(GOAL_HEADING)).toBe(true);
    expect(layer).toContain(`<goal>\n${GOAL}\n</goal>`);
    expect(layer).toContain('your condition for finishing');
  });
  it('clause 6: the message a root is sent back with carries the goal and what is missing; the rows say what happened', () => {
    expect(goalUnmetText(GOAL, 'two tests still fail')).toContain('What is still missing: two tests still fail');
    expect(goalUnmetText(GOAL, 'two tests still fail')).toContain(`<goal>\n${GOAL}\n</goal>`);
    expect(goalUnmetText(GOAL, '')).not.toContain('What is still missing');
    expect(goalUnmetRowText('two tests still fail', 1)).toBe(`Goal not met yet: two tests still fail. The agent keeps working (1 of ${GOAL_CHECK_LIMIT}).`);
    expect(goalUnmetRowText('', 2)).toBe(`Goal not met yet. The agent keeps working (2 of ${GOAL_CHECK_LIMIT}).`);
    expect(goalLimitRowText('Two tests still fail.')).toBe(`Goal not met: Two tests still fail. The agent was sent back ${GOAL_CHECK_LIMIT} times and is not sent back again; send a prompt to continue, or change the goal with /goal.`);
    expect(goalMetRowText('all 14 tests pass')).toBe('Goal met: all 14 tests pass.');
    expect(goalMetRowText('')).toBe('Goal met.');
  });
  it('clause 1: a stored goal reaches a run only in its normal form', () => {
    expect(sessionGoalOf(null)).toBeNull();
    expect(sessionGoalOf(undefined)).toBeNull();
    expect(sessionGoalOf('  ship it \n')).toBe('ship it');
    expect(sessionGoalOf('   ')).toBeNull();
    expect(sessionGoalOf('x'.repeat(GOAL_MAX + 1))).toBeNull();
  });
});

describe('PD-ORCH-023: the session goal in a run', () => {
  let dir: string;
  let dal: StoreDal;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rotaris-goal-'));
    const db = openStore(join(dir, 'workspace.db'));
    migrateStore(db);
    dal = new StoreDal(db);
  });
  afterEach(() => { dal.db.close(); forgetSpelling(dir); rmSync(dir, { recursive: true, force: true }); });

  function sessionsWith(calls: ScriptedCall[], judge?: (ctx: GoalCheckContext, n: number) => GoalVerdict | Promise<GoalVerdict>) {
    const client = new ScriptedModelClient(calls);
    const checks: GoalCheckContext[] = [];
    const port: ToolPort = { specs: () => [], dispatch: async () => ({ text: '', isError: false, status: 'ok', durationMs: 0, label: '', args: {} }), cancelPending: () => 0, setMode: () => ({ requested: 'ask', effective: 'ask', downgraded: false }), close: () => undefined } as unknown as ToolPort;
    const sessions = new Sessions({
      clocks: new FakeClock(), publisher: NONE, pid: 79, host: HOST, retentionCap: 20_000, warn: () => undefined, mintSessionId: () => `G${++minted}`,
      model: { backend: new DefaultAgentBackend(client), config: { ...RUN_CONFIG_DEFAULTS, model: MODEL, credentialFor: () => async () => 'k' } }, sessionFilesDir: (_d, sid) => join(dir, 'sessions', sid),
      tools: () => port, attended: () => true,
      runtime: { permissionMode: 'ask', allowUnsandboxedAutonomous: false, sandbox: { requested: false, available: false, backend: '' }, sessionLogLevel: 'WARNING' },
      ...(judge ? { judgeGoal: async (ctx: GoalCheckContext) => { checks.push(ctx); return judge(ctx, checks.length); } } : {}),
    });
    return { sessions, client, checks };
  }
  const start = (sessions: Sessions, goal?: string) => (sessions.start(dal, 'C:/ws', REQUEST, goal === undefined ? {} : { goal }) as { value: SessionId }).value;
  const systemRows = (sid: SessionId) => dal.residentRows(sid).filter((r) => r.kind === 'system' && r.body.startsWith('Goal')).map((r) => r.body);
  const checked = (sid: SessionId) => dal.timelineOf(sid).filter((t) => t.name === 'goal_checked').map((t) => JSON.parse(t.metadata) as Record<string, unknown>);

  it('clauses 1 and 3: a goal a start brings is the session\'s own, in its normal form, and on its record', async () => {
    const { sessions } = sessionsWith([answer('Done.')]);
    const sid = start(sessions, `  ${GOAL}  `);
    expect(dal.getSession(sid)!.goal).toBe(GOAL);
    await sessions.running(sid)!;
    expect(dal.getSession(sid)!.goal).toBe(GOAL);
  });

  it('clause 4: the goal is the last layer of the entry role\'s instructions; a session with none gains nothing', async () => {
    const withGoal = sessionsWith([answer('Done.')]);
    await withGoal.sessions.running(start(withGoal.sessions, GOAL))!;
    expect(systemText(withGoal.client.requests[0]!).endsWith(goalLayer(GOAL))).toBe(true);
    const without = sessionsWith([answer('Done.')]);
    await without.sessions.running(start(without.sessions))!;
    expect(systemText(without.client.requests[0]!)).not.toContain(GOAL_HEADING);
  });

  it('clauses 5 and 6: an answer the check finds unmet sends the root back in its own conversation; met lets the answer stand', async () => {
    const { sessions, client, checks } = sessionsWith(
      [answer('I fixed one of the three failing tests.'), answer('All importer tests pass now.')],
      (_ctx, n) => (n === 1 ? { kind: 'unmet', reason: 'two tests still fail' } : { kind: 'met', reason: 'the answer reports every test passing' }),
    );
    const sid = start(sessions, GOAL);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(client.requests).toHaveLength(2);
    // The check is handed the goal, the request and the answer the root just wrote.
    expect(checks.map((c) => ({ goal: c.goal, request: c.request, answer: c.answer }))).toEqual([
      { goal: GOAL, request: REQUEST, answer: 'I fixed one of the three failing tests.' },
      { goal: GOAL, request: REQUEST, answer: 'All importer tests pass now.' },
    ]);
    // Sent back in the conversation its answer left: the first answer is in the history the second request carries.
    expect(lastUserText(client.requests[1]!)).toBe(goalUnmetText(GOAL, 'two tests still fail'));
    expect(client.requests[1]!.messages.some((m) => m.role === 'assistant')).toBe(true);
    expect(systemRows(sid)).toEqual([goalUnmetRowText('two tests still fail', 1), goalMetRowText('the answer reports every test passing')]);
    expect(checked(sid)).toMatchObject([{ verdict: 'unmet', continues: true, sent_back: 0 }, { verdict: 'met', continues: false, sent_back: 1 }]);
    // The iteration reports what the root concluded with, not the superseded first answer.
    expect(dal.iterationsOf(sid)).toHaveLength(1);
  });

  it('clause 6: a root is sent back at most the limit, its last answer is judged once more, and the person is told it stands unmet', async () => {
    const calls = Array.from({ length: GOAL_CHECK_LIMIT + 1 }, (_v, i) => answer(`Attempt ${i + 1}: still failing.`));
    const { sessions, client, checks } = sessionsWith(calls, () => ({ kind: 'unmet', reason: 'the tests still fail' }));
    const sid = start(sessions, GOAL);
    expect((await sessions.running(sid)!).status).toBe('completed');
    expect(client.requests).toHaveLength(GOAL_CHECK_LIMIT + 1);
    expect(checks).toHaveLength(GOAL_CHECK_LIMIT + 1);
    const rows = systemRows(sid);
    expect(rows).toHaveLength(GOAL_CHECK_LIMIT + 1);
    expect(rows.at(-1)).toBe(goalLimitRowText('the tests still fail'));
    expect(checked(sid).at(-1)).toMatchObject({ verdict: 'unmet', continues: false, sent_back: GOAL_CHECK_LIMIT });
  });

  it('clause 7: a check that gives no verdict, or raises, never holds the run open — the answer stands and no row is written', async () => {
    const undecided = sessionsWith([answer('Done.')], () => ({ kind: 'undecided', reason: 'no small model is configured' }));
    const a = start(undecided.sessions, GOAL);
    expect((await undecided.sessions.running(a)!).status).toBe('completed');
    expect(undecided.client.requests).toHaveLength(1);
    expect(systemRows(a)).toEqual([]);
    expect(checked(a)).toMatchObject([{ verdict: 'undecided', continues: false }]);
    const raising = sessionsWith([answer('Done.')], () => { throw new Error('boom'); });
    const b = start(raising.sessions, GOAL);
    expect((await raising.sessions.running(b)!).status).toBe('completed');
    expect(checked(b)).toMatchObject([{ verdict: 'undecided', reason: 'the check raised: boom' }]);
  });

  it('clause 5: no goal, or no check to ask, and nothing is checked', async () => {
    const noGoal = sessionsWith([answer('Done.')], () => ({ kind: 'unmet', reason: 'never asked' }));
    const a = start(noGoal.sessions);
    await noGoal.sessions.running(a)!;
    expect(noGoal.checks).toEqual([]);
    expect(noGoal.client.requests).toHaveLength(1);
    const noJudge = sessionsWith([answer('Done.')]);
    const b = start(noJudge.sessions, GOAL);
    await noJudge.sessions.running(b)!;
    expect(noJudge.client.requests).toHaveLength(1);
    expect(checked(b)).toEqual([]);
  });

  it('clause 3: a goal cleared while the check was out is not acted on by the next check, and one set at rest is stored', async () => {
    const { sessions, client, checks } = sessionsWith(
      [answer('Partly done.'), answer('Done as far as I can.'), answer('Unreached.')],
      (ctx) => {
        // The person clears the goal while the root is back at work: the next answer is not checked.
        sessions.control({ op: 'setGoal', sessionId: ctx.sessionId, args: { goal: null } });
        return { kind: 'unmet', reason: 'more to do' };
      },
    );
    const sid = start(sessions, GOAL);
    await sessions.running(sid)!;
    expect(checks).toHaveLength(1);
    expect(client.requests).toHaveLength(2);
    expect(dal.getSession(sid)!.goal).toBeNull();
    // At rest: set, replace, refuse, clear.
    expect(sessions.control({ op: 'setGoal', sessionId: sid, args: { goal: '  Ship the importer.  ' } })).toEqual({ ok: true });
    expect(dal.getSession(sid)!.goal).toBe('Ship the importer.');
    expect(sessions.control({ op: 'setGoal', sessionId: sid, args: { goal: 'x'.repeat(GOAL_MAX + 1) } })).toEqual({ ok: false });
    expect(sessions.control({ op: 'setGoal', sessionId: sid, args: { goal: '   ' } })).toEqual({ ok: false });
    expect(sessions.control({ op: 'setGoal', sessionId: sid, args: { goal: 7 } })).toEqual({ ok: false });
    expect(dal.getSession(sid)!.goal).toBe('Ship the importer.');
    expect(sessions.control({ op: 'setGoal', sessionId: sid, args: { goal: null } })).toEqual({ ok: true });
    expect(dal.getSession(sid)!.goal).toBeNull();
  });
});
