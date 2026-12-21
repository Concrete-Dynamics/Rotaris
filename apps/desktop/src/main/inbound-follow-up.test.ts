import { describe, expect, it } from 'vitest';
import { INBOUND_RUN_ALREADY_ACTIVE, type InboundRunAnswer, type InboundRunAsk } from '@rotaris/contracts';
import { createInboundCoordinator, InboundSurfaceRuns, type ObservedState } from './inbound-runs.js';
import type { SessionStartDeps } from './session-start.js';
import { isDefiniteFollowUpRefusal } from './start-refusal.js';

/**
 * PD-MCP-005: a follow-up into the caller's own run (clause 1), stopping it (clause 2) and its closing answer on the
 * status (clause 3), measured on main's coordinator with a stand-in run host. The slot's rule is the one every case
 * here defends: a follow-up, a stop and a late delivery never put two externally started runs side by side
 * (REQ-MCP-126).
 */

interface Host {
  readonly runs: InboundSurfaceRuns;
  open: { workspaceId: string; workspace: string } | null;
  /** Every request the run host was sent, in order. */
  readonly sent: { kind: string; sessionId?: string; request?: { op: string; sessionId: string } }[];
  /** What the host answers `session.prompt` with; a case replaces it. */
  prompt: (req: { sessionId?: string }) => Promise<unknown>;
  resume: () => Promise<unknown>;
  control: () => Promise<unknown>;
  continuation?: (sessionId?: string) => Promise<unknown>;
  row?: { executionStatus: string; awaitingInput: boolean; stale: boolean };
  /** The late-reply sink of the last `session.prompt`. */
  latePrompt: ((reply: unknown) => void) | null;
  cleared: string[];
  /** What the shared fence's re-read answers, where a case makes it differ from the admission's read. */
  fence?: { workspaceId: string; workspace: string } | null;
}

function host(over: Partial<Host> = {}): Host {
  return { runs: new InboundSurfaceRuns(), open: { workspaceId: 'ws-1', workspace: '/work' }, sent: [], prompt: async () => ({ kind: 'ack' }), resume: async () => ({ kind: 'session.resumed', sessionId: 'S' }), control: async () => ({ kind: 'control.result', result: { ok: true } }), latePrompt: null, cleared: [], ...over };
}

function coordinator(h: Host): { readonly ask: (a: InboundRunAsk) => Promise<InboundRunAnswer>; readonly observe: (sessionId: string, state: ObservedState) => void } {
  let n = 0;
  const start = {
    log: () => undefined,
    runHost: {
      request: async (req: { kind: string; sessionId?: string; request?: { op: string; sessionId: string } }, _bound?: number, late?: (r: unknown) => void) => {
        h.sent.push(req);
        if (req.kind === 'runs.active') return { kind: 'runs.count', workspaceId: 'ws-1', count: 0 };
        if (req.kind === 'session.start') return { kind: 'session.started', sessionId: req.sessionId };
        if (req.kind === 'session.prompt') { h.latePrompt = late ?? null; return h.prompt(req); }
        if (req.kind === 'session.resume') return h.resume();
        if (req.kind === 'session.continue') return h.continuation?.(req.sessionId);
        if (req.kind === 'session.control') return h.control();
        throw new Error(`unexpected request ${req.kind}`);
      },
    },
    services: new Map(), mainWindows: { takeMintedSession: () => null, beginStart: () => undefined, endStart: () => undefined },
    notices: { report: async () => ({ id: 1, shown: true }), clearForRunStart: async (id: string) => { h.cleared.push(id); } },
    raiseNotice: () => undefined, recoveryFor: () => [],
    openWorkspaceRead: async () => (h.fence === undefined ? h.open : h.fence),
    confinementNotice: (r: { headline: string }) => ({ severity: 'error' as const, title: r.headline, message: r.headline, detail: r.headline, persistent: true as const, action: { label: 'Open Workspace', action: { kind: 'open-view' as const, view: 'workspace' } } }),
  } as unknown as SessionStartDeps;
  const c = createInboundCoordinator({
    start, runs: h.runs, openWorkspaceNow: () => h.open,
    readStatus: async () => h.row ? { kind: 'row', ...h.row } : { kind: 'absent' },
    mintHandle: () => `inr_${(n += 1).toString(16).padStart(32, '0')}`,
  });
  return { ask: c.ask, observe: c.observeSnapshot };
}

const settle = async (): Promise<void> => { for (let i = 0; i < 16; i += 1) await Promise.resolve(); };
const H = (n: number): string => `inr_${n.toString(16).padStart(32, '0')}`;

/** Start a run and bring it to a completed end by its terminal result, carrying `answer`. */
async function endedRun(h: Host, c: ReturnType<typeof coordinator>, answer: string | null = 'The first answer.'): Promise<{ run: string; sessionId: string }> {
  const started = await c.ask({ kind: 'inbound.startRun', prompt: 'first' });
  if (started.kind !== 'inbound.runStarted') throw new Error(`the start was ${started.kind}`);
  await settle();
  c.observe(started.sessionId, { executionStatus: 'running', stopReason: null });
  h.runs.ended(started.sessionId, 'completed', 'completed', answer);
  expect(h.runs.holder).toBeNull();
  return { run: started.run, sessionId: started.sessionId };
}

describe('PD-MCP-005 clause 3: the closing answer rides the status of an ended run', () => {
  it('a run that ended by its result answers the answer it carried', async () => {
    const h = host();
    const c = coordinator(h);
    const first = await endedRun(h, c, 'Three tests pass.');
    const status = await c.ask({ kind: 'inbound.runStatus', run: first.run });
    expect(status).toMatchObject({ kind: 'inbound.runStatus', status: { state: 'completed', stopReason: 'completed', result: 'Three tests pass.' } });
  });

  it('a live run answers no result, and a run that gave no answer answers none', async () => {
    const h = host();
    const c = coordinator(h);
    const started = await c.ask({ kind: 'inbound.startRun', prompt: 'first' });
    if (started.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    c.observe(started.sessionId, { executionStatus: 'running', stopReason: null });
    const live = await c.ask({ kind: 'inbound.runStatus', run: started.run });
    expect(live.kind === 'inbound.runStatus' && 'result' in live.status).toBe(false);
    h.runs.ended(started.sessionId, 'user_cancelled', 'stopped', null);
    const ended = await c.ask({ kind: 'inbound.runStatus', run: started.run });
    expect(ended.kind === 'inbound.runStatus' && 'result' in ended.status).toBe(false);
  });

  it('an end frozen on the terminal snapshot takes the answer from the NEXT result, and from no later one', async () => {
    const h = host();
    const c = coordinator(h);
    const started = await c.ask({ kind: 'inbound.startRun', prompt: 'first' });
    if (started.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    c.observe(started.sessionId, { executionStatus: 'running', stopReason: null });
    // The terminal status is published before the result: the end is frozen, the answer has not arrived.
    c.observe(started.sessionId, { executionStatus: 'completed', stopReason: 'completed' });
    expect(h.runs.holder).toBeNull();
    h.runs.ended(started.sessionId, 'completed', 'completed', 'The run’s own answer.');
    // A desktop follow-up in the same session then ends with the same status: its answer is never this handle's.
    h.runs.ended(started.sessionId, 'completed', 'completed', 'A desktop run’s answer.');
    const status = await c.ask({ kind: 'inbound.runStatus', run: started.run });
    expect(status.kind === 'inbound.runStatus' && status.status.result).toBe('The run’s own answer.');
  });

  it('a pending result that carries no answer still closes the wait, so a later run’s answer is not read', async () => {
    const h = host();
    const c = coordinator(h);
    const started = await c.ask({ kind: 'inbound.startRun', prompt: 'first' });
    if (started.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    c.observe(started.sessionId, { executionStatus: 'stopped', stopReason: 'user_cancelled' });
    h.runs.ended(started.sessionId, 'user_cancelled', 'stopped', null);
    h.runs.ended(started.sessionId, 'user_cancelled', 'stopped', 'Another run’s answer.');
    const status = await c.ask({ kind: 'inbound.runStatus', run: started.run });
    expect(status.kind === 'inbound.runStatus' && 'result' in status.status).toBe(false);
  });
});

describe('PD-MCP-005 clause 1: a follow-up continues the caller’s own ended run', () => {
  it('sends the desktop’s `session.prompt` to the run’s session, answers a new handle and takes the one slot', async () => {
    const h = host();
    const c = coordinator(h);
    const first = await endedRun(h, c);
    const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'and now the docs', run: first.run });
    expect(follow).toEqual({ kind: 'inbound.runStarted', run: H(2), sessionId: first.sessionId });
    expect(h.runs.holder).toBe(H(2));
    await settle();
    expect(h.sent.filter((r) => r.kind === 'session.prompt')).toEqual([{ kind: 'session.prompt', sessionId: first.sessionId, prompt: 'and now the docs' }]);
    expect(h.sent.filter((r) => r.kind === 'session.start')).toHaveLength(1);
    expect(h.cleared.filter((id) => id === first.sessionId)).toHaveLength(2);
    expect(h.runs.byHandle(H(2))).toMatchObject({ confirmed: true, awaitsLaunch: false, continues: first.run });
  });

  it('the follow-up’s own end and answer reach the NEW handle, and the first handle keeps its own', async () => {
    const h = host();
    const c = coordinator(h);
    const first = await endedRun(h, c, 'The first answer.');
    const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'more', run: first.run });
    if (follow.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    c.observe(first.sessionId, { executionStatus: 'running', stopReason: null });
    h.runs.ended(first.sessionId, 'completed', 'completed', 'The second answer.');
    expect(h.runs.holder).toBeNull();
    const a = await c.ask({ kind: 'inbound.runStatus', run: first.run });
    const b = await c.ask({ kind: 'inbound.runStatus', run: follow.run });
    expect(a.kind === 'inbound.runStatus' && a.status.result).toBe('The first answer.');
    expect(b.kind === 'inbound.runStatus' && b.status.result).toBe('The second answer.');
  });

  it('REQ-MCP-126: the predecessor’s terminal snapshot and late result do NOT end a follow-up that awaits its launch', async () => {
    const h = host();
    let answerPrompt!: (v: unknown) => void;
    h.prompt = () => new Promise((resolve) => { answerPrompt = resolve; });
    const c = coordinator(h);
    const started = await c.ask({ kind: 'inbound.startRun', prompt: 'first' });
    if (started.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    // The first run ends on its terminal snapshot; its `run.result` is still in flight.
    c.observe(started.sessionId, { executionStatus: 'completed', stopReason: 'completed' });
    const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'more', run: started.run });
    if (follow.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    // Both describe the PREDECESSOR, and both are matched by the session id alone.
    c.observe(started.sessionId, { executionStatus: 'completed', stopReason: 'completed' });
    h.runs.ended(started.sessionId, 'completed', 'completed', 'The first answer.');
    expect(h.runs.holder).toBe(follow.run);
    expect(h.runs.byHandle(follow.run)).toMatchObject({ endState: null, awaitsLaunch: true, answer: null });
    // A second external start is still refused while the follow-up is being launched.
    expect(await c.ask({ kind: 'inbound.startRun', prompt: 'third' })).toMatchObject({ kind: 'refused', code: 'inbound.run-active', detail: INBOUND_RUN_ALREADY_ACTIVE });
    answerPrompt({ kind: 'ack' });
    await settle();
    expect(h.runs.byHandle(follow.run)).toMatchObject({ confirmed: true, awaitsLaunch: false });
    // Now a terminal result is the follow-up's own.
    h.runs.ended(started.sessionId, 'completed', 'completed', 'The second answer.');
    expect(h.runs.holder).toBeNull();
    expect(h.runs.byHandle(follow.run)?.answer).toBe('The second answer.');
  });

  it('a lost `ack` holds the slot; a live state for the session then confirms the launch', async () => {
    const h = host({ prompt: async () => { throw new Error('no reply to session.prompt'); } });
    const c = coordinator(h);
    const first = await endedRun(h, c);
    const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'more', run: first.run });
    if (follow.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    expect(h.runs.holder).toBe(follow.run);
    expect(h.runs.byHandle(follow.run)).toMatchObject({ confirmed: false, awaitsLaunch: true, refusal: null });
    expect(await c.ask({ kind: 'inbound.runStatus', run: follow.run })).toMatchObject({ kind: 'inbound.runStatus', status: { state: 'starting' } });
    c.observe(first.sessionId, { executionStatus: 'running', stopReason: null });
    expect(h.runs.byHandle(follow.run)).toMatchObject({ confirmed: true, awaitsLaunch: false });
  });

  it('a late `ack` after the bound confirms it, and a late definite refusal releases it', async () => {
    for (const late of [{ kind: 'ack' }, { kind: 'refused', code: 'session.run-active', headline: 'A run is already active.' }]) {
      const h = host({ prompt: async () => { throw new Error('no reply to session.prompt'); } });
      const c = coordinator(h);
      const first = await endedRun(h, c);
      const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'more', run: first.run });
      if (follow.kind !== 'inbound.runStarted') throw new Error('not started');
      await settle();
      h.latePrompt?.(late);
      if (late.kind === 'ack') expect(h.runs.byHandle(follow.run)).toMatchObject({ confirmed: true, awaitsLaunch: false });
      else {
        expect(h.runs.holder).toBeNull();
        expect(await c.ask({ kind: 'inbound.runStatus', run: follow.run })).toMatchObject({ kind: 'refused', code: 'session.run-active' });
      }
    }
  });

  it('a definite refusal releases the slot, is stated on the status, and hands the session back to the first handle', async () => {
    const h = host({ prompt: async () => ({ kind: 'refused', code: 'session.run-active', headline: 'A run is already active.', detail: 'A run is already active.' }) });
    const c = coordinator(h);
    const first = await endedRun(h, c);
    const clearedByTheStart = h.cleared.length;
    const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'more', run: first.run });
    if (follow.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    expect(h.runs.holder).toBeNull();
    expect(await c.ask({ kind: 'inbound.runStatus', run: follow.run })).toMatchObject({ kind: 'refused', code: 'session.run-active' });
    expect(h.runs.followable(first.run)).toBe('ok');
    // No run was launched, so the session's standing notice is not cleared.
    expect(h.cleared).toHaveLength(clearedByTheStart);
  });

  it('a session the host no longer holds is loaded first, by the desktop’s own `session.resume`', async () => {
    let asked = 0;
    const h = host();
    h.prompt = async () => ((asked += 1) === 1 ? { kind: 'refused', code: 'session.not-live', headline: 'The prompt could not be recorded' } : { kind: 'ack' });
    const c = coordinator(h);
    const first = await endedRun(h, c);
    const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'more', run: first.run });
    await settle();
    expect(h.sent.map((r) => r.kind).filter((k) => k !== 'runs.active' && k !== 'session.start')).toEqual(['session.prompt', 'session.resume', 'session.prompt']);
    expect(follow.kind === 'inbound.runStarted' && h.runs.byHandle(follow.run)?.confirmed).toBe(true);
  });

  it('a session that cannot be loaded is a definite refusal: loading launches nothing', async () => {
    const h = host({ prompt: async () => ({ kind: 'refused', code: 'session.not-live', headline: 'x' }), resume: async () => ({ kind: 'refused', code: 'session.no-session', headline: 'The session could not be loaded', detail: 'No session exists under id S.' }) });
    const c = coordinator(h);
    const first = await endedRun(h, c);
    const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'more', run: first.run });
    await settle();
    expect(h.runs.holder).toBeNull();
    expect(follow.kind === 'inbound.runStarted' && (await c.ask({ kind: 'inbound.runStatus', run: follow.run }))).toMatchObject({ kind: 'refused', code: 'session.no-session' });
  });

  it('refuses, with nothing reserved and nothing sent: an unknown handle, a run that has not ended, a refused start, a goal, another workspace, a second follow-up', async () => {
    const h = host();
    const c = coordinator(h);
    expect(await c.ask({ kind: 'inbound.startRun', prompt: 'p', run: H(99) })).toMatchObject({ kind: 'refused', code: 'inbound.unknown-run' });
    const live = await c.ask({ kind: 'inbound.startRun', prompt: 'first' });
    if (live.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    expect(await c.ask({ kind: 'inbound.startRun', prompt: 'p', run: live.run })).toMatchObject({ kind: 'refused', code: 'inbound.run-active' });
    // A PARKED run has not ended either (REWORK 9): it is not followed up.
    c.observe(live.sessionId, { executionStatus: 'paused', stopReason: 'user_cancelled' });
    expect(await c.ask({ kind: 'inbound.startRun', prompt: 'p', run: live.run })).toMatchObject({ kind: 'refused', code: 'inbound.run-active' });
    h.runs.ended(live.sessionId, 'completed', 'completed', 'done');
    expect(await c.ask({ kind: 'inbound.startRun', prompt: 'p', run: live.run, goal: 'all green' })).toMatchObject({ kind: 'refused', code: 'inbound.follow-up-goal' });
    h.open = { workspaceId: 'ws-2', workspace: '/other' };
    expect(await c.ask({ kind: 'inbound.startRun', prompt: 'p', run: live.run })).toMatchObject({ kind: 'refused', code: 'inbound.other-workspace' });
    h.open = null;
    expect(await c.ask({ kind: 'inbound.startRun', prompt: 'p', run: live.run })).toMatchObject({ kind: 'refused', code: 'inbound.no-workspace' });
    expect(h.runs.holder).toBeNull();
    expect(h.sent.some((r) => r.kind === 'session.prompt')).toBe(false);
    h.open = { workspaceId: 'ws-1', workspace: '/work' };
    const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'p', run: live.run });
    if (follow.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    c.observe(live.sessionId, { executionStatus: 'running', stopReason: null });
    h.runs.ended(live.sessionId, 'completed', 'completed', 'again');
    expect(await c.ask({ kind: 'inbound.startRun', prompt: 'p', run: live.run })).toMatchObject({ kind: 'refused', code: 'inbound.run-superseded' });
  });

  it('the workspace changing between the admission and the launch is refused before the host is asked', async () => {
    const h = host();
    const c = coordinator(h);
    const first = await endedRun(h, c);
    h.fence = { workspaceId: 'ws-2', workspace: '/other' };
    const follow = await c.ask({ kind: 'inbound.startRun', prompt: 'more', run: first.run });
    await settle();
    expect(h.sent.some((r) => r.kind === 'session.prompt')).toBe(false);
    expect(h.runs.holder).toBeNull();
    expect(follow.kind === 'inbound.runStarted' && (await c.ask({ kind: 'inbound.runStatus', run: follow.run }))).toMatchObject({ kind: 'refused', code: 'session.workspace-changed' });
  });

  it('only what the host’s own dispatch answered is a definite follow-up refusal', () => {
    for (const code of ['run-host.unreachable', 'reply.unexpected', 'request.failed', 'runHost.gone']) expect(isDefiniteFollowUpRefusal(code), code).toBe(false);
    for (const code of ['session.run-active', 'session.not-live', 'session.store-failed', 'session.no-model', 'session.confinement', 'session.lock-held', 'session.attachment-invalid']) expect(isDefiniteFollowUpRefusal(code), code).toBe(true);
  });
});

describe('PD-MCP-005 clause 2: stopping the caller’s own run', () => {
  it('delivers the desktop’s `cancel` control to the run’s session, and releases nothing by itself', async () => {
    const h = host();
    const c = coordinator(h);
    const started = await c.ask({ kind: 'inbound.startRun', prompt: 'first' });
    if (started.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    expect(await c.ask({ kind: 'inbound.stopRun', run: started.run })).toEqual({ kind: 'inbound.runStopping', run: started.run, sessionId: started.sessionId });
    expect(h.sent.at(-1)).toEqual({ kind: 'session.control', request: { op: 'cancel', sessionId: started.sessionId, args: {} } });
    // The stop is a request: the slot is held until the run's own terminal proof.
    expect(h.runs.holder).toBe(started.run);
    expect(await c.ask({ kind: 'inbound.startRun', prompt: 'second' })).toMatchObject({ kind: 'refused', code: 'inbound.run-active' });
    h.runs.ended(started.sessionId, 'user_cancelled', 'stopped', null);
    expect(h.runs.holder).toBeNull();
    expect(await c.ask({ kind: 'inbound.runStatus', run: started.run })).toMatchObject({ kind: 'inbound.runStatus', status: { state: 'stopped', stopReason: 'user_cancelled' } });
  });

  it('refuses a handle that is unknown, ended or refused, and sends the host nothing', async () => {
    const h = host();
    const c = coordinator(h);
    expect(await c.ask({ kind: 'inbound.stopRun', run: H(99) })).toMatchObject({ kind: 'refused', code: 'inbound.unknown-run' });
    const first = await endedRun(h, c);
    expect(await c.ask({ kind: 'inbound.stopRun', run: first.run })).toMatchObject({ kind: 'refused', code: 'inbound.run-not-active' });
    expect(h.sent.some((r) => r.kind === 'session.control')).toBe(false);
  });

  it('says so when the run does not accept the stop or the host does not answer, and still releases nothing', async () => {
    const h = host({ control: async () => ({ kind: 'control.result', result: { ok: false } }) });
    const c = coordinator(h);
    const started = await c.ask({ kind: 'inbound.startRun', prompt: 'first' });
    if (started.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    expect(await c.ask({ kind: 'inbound.stopRun', run: started.run })).toMatchObject({ kind: 'refused', code: 'inbound.stop-not-accepted' });
    h.control = async () => { throw new Error('no reply'); };
    expect(await c.ask({ kind: 'inbound.stopRun', run: started.run })).toMatchObject({ kind: 'refused', code: 'run-host.unreachable' });
    expect(h.runs.holder).toBe(started.run);
  });
});

describe('PD-MCP-007: active handle controls', () => {
  async function running() {
    const row = { executionStatus: 'running', awaitingInput: false, stale: false };
    const h = host({ row, continuation: async (sessionId) => ({ kind: 'session.continued', sessionId, resumed: true, messageLimit: 10 }) });
    const c = coordinator(h);
    const started = await c.ask({ kind: 'inbound.startRun', prompt: 'first' });
    if (started.kind !== 'inbound.runStarted') throw new Error('not started');
    await settle();
    const { run, sessionId } = started;
    const status = () => c.ask({ kind: 'inbound.runStatus', run });
    const control = (action: 'pause' | 'steer' | 'continue' | 'double') => c.ask({ kind: 'inbound.controlRun', run, action, ...(action === 'steer' ? { text: 'focus' } : {}) });
    h.sent.length = 0;
    return { h, c, row, run, sessionId, status, control };
  }

  it('does not replace a waiting snapshot received during the listing with the older clear row', async () => {
    const { h, c, run, sessionId, control } = await running();
    const pending = control('pause');
    c.observe(sessionId, { executionStatus: 'running', awaitingInput: true, stopReason: null });
    expect(await pending).toMatchObject({ kind: 'refused', code: 'inbound.control-unavailable' });
    expect(h.sent).toEqual([]);
    expect(h.runs.byHandle(run)?.phase?.awaitingInput).toBe(true);
    expect(h.runs.holder).toBe(run);
  });

  it.each([
    ['pause', 'running', 'running', true],
    ['steer', 'running', 'running', true],
    ['steer', 'running', 'pausing', false],
    ['continue', 'paused', 'awaiting_plan_decision', false],
    ['double', 'paused_message_limit', 'paused', false],
  ] as const)('rechecks %s after the listing (%s → %s, waiting %s) before sending anything', async (action, listed, executionStatus, awaitingInput) => {
    const { h, c, row, run, sessionId, control } = await running();
    row.executionStatus = listed;
    const pending = control(action);
    // readStatus has settled; runStatus composes its answer before this turn, controlRun resumes after it.
    await Promise.resolve();
    expect(h.runs.byHandle(run)?.phase).toMatchObject({ executionStatus: listed, awaitingInput: false });
    c.observe(sessionId, { executionStatus, awaitingInput, stopReason: null });
    expect(await pending).toMatchObject({ kind: 'refused', code: 'inbound.control-unavailable' });
    expect(h.sent).toEqual([]);
    expect(h.runs.holder).toBe(run);
  });

  it.each(['pause', 'steer'] as const)('keeps the slot when the host refuses %s after dispatch', async (action) => {
    const { h, run, control, status } = await running();
    h.control = async () => ({ kind: 'control.result', result: { ok: false } });
    expect(await control(action)).toMatchObject({ kind: 'refused', code: 'inbound.control-rejected' });
    expect(h.runs.holder).toBe(run);
    expect(await status()).toMatchObject({ status: { actions: ['pause', 'steer'] } });
  });

  it('steers, pauses and resumes the same run without a new prompt or slot', async () => {
    const { h, row, run, sessionId, status, control } = await running();
    expect(await status()).toMatchObject({ status: { actions: ['pause', 'steer'] } });
    expect(await control('steer')).toMatchObject({ kind: 'inbound.runControlled', run });
    expect(await control('pause')).toMatchObject({ kind: 'inbound.runControlled', run });
    row.executionStatus = 'paused';
    expect(await status()).toMatchObject({ status: { pauseReason: 'pause', actions: ['continue'] } });
    expect(await control('double')).toMatchObject({ kind: 'refused' });
    expect(await control('continue')).toMatchObject({ kind: 'inbound.runControlled', run });
    expect(h.sent).toEqual([
      { kind: 'session.control', inbound: true, request: { op: 'submitSteeringPrompt', sessionId, args: { agentId: 'run', text: 'focus' } } },
      { kind: 'session.control', inbound: true, request: { op: 'pause', sessionId, args: {} } },
      { kind: 'session.continue', inbound: true, sessionId, action: 'continue' },
    ]);
    expect(h.cleared).toContain(sessionId);
    expect(h.runs.holder).toBe(run);
  });

  it('distinguishes message limits and only doubles explicitly, once across overlapping calls', async () => {
    const { h, row, sessionId, status, control } = await running();
    row.executionStatus = 'paused_message_limit';
    expect(await status()).toMatchObject({ status: { pauseReason: 'message_limit', actions: ['continue', 'double'] } });
    const replies = await Promise.all([control('double'), control('double')]);
    expect(replies.map((r) => r.kind)).toEqual(['inbound.runControlled', 'refused']);
    expect(h.sent).toEqual([{ kind: 'session.continue', inbound: true, sessionId, action: 'double' }]);
    h.continuation = async () => ({ kind: 'session.continued', sessionId, resumed: false, messageLimit: null });
    expect(await control('continue')).toMatchObject({ kind: 'refused', code: 'inbound.not-resumed' });
  });

  it('leaves decisions, stale readings, changed workspaces and foreign or ended handles alone', async () => {
    const { h, c, row, sessionId, status, control } = await running();
    row.executionStatus = 'awaiting_plan_decision';
    expect(await status()).toMatchObject({ status: { pauseReason: 'plan_decision', actions: [] } });
    expect(await control('continue')).toMatchObject({ kind: 'refused' });
    row.executionStatus = 'paused';
    row.awaitingInput = true;
    expect(await control('continue')).toMatchObject({ kind: 'refused' });
    row.awaitingInput = false;
    row.stale = true;
    expect(await control('continue')).toMatchObject({ kind: 'refused' });
    row.stale = false;
    h.open = null;
    expect(await control('continue')).toMatchObject({ kind: 'refused' });
    h.open = { workspaceId: 'ws-1', workspace: '/work' };
    expect(await c.ask({ kind: 'inbound.controlRun', run: H(99), action: 'continue' })).toMatchObject({ code: 'inbound.unknown-run' });
    const request = control('continue');
    h.runs.ended(sessionId, 'completed', 'completed', null);
    expect(await request).toMatchObject({ kind: 'refused' });
    expect(h.sent).toEqual([]);
  });
});
