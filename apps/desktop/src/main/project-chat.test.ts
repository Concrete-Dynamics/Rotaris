import { describe, expect, it } from 'vitest';
import { PROJECT_CHAT_MAX_PARALLEL, type CommandOutcome, type ProcessReply, type ProjectChatEntry, type ProjectChatState, type RunHostRequest } from '@rotaris/contracts';
import { createProjectChat } from './project-chat.js';
import { createInboundProjectChat, inboundAskRouter } from './inbound-project-chat.js';
import { projectChatCommands } from './commands/project-chat.js';

/**
 * PD-ORCH-024, main's half, against a stand-in run host that keeps the ledger as the real one does (rising seqs, one
 * settle per queued spawn) and routes an ask into one spawn per line. No process, no window, no model.
 */
function harness(over: { readonly startOutcome?: (n: number) => CommandOutcome; readonly settleFails?: boolean; readonly listingFails?: boolean; readonly routeRefuses?: boolean } = {}) {
  const entries: ProjectChatEntry[] = [];
  const busy = new Set<string>();
  const starts: { workspaceId: string; prompt: string; sessionId: string }[] = [];
  const log: string[] = [];
  let seq = 0, changed = 0, minted = 0, hasWindow = true;
  const state = (extra: object = {}): ProcessReply => ({ kind: 'projectChat.state', state: { entries: entries.map((e) => ({ ...e })) }, ...extra });
  const push = (e: Omit<ProjectChatEntry, 'seq' | 'at'>): number => { seq += 1; entries.push({ ...e, seq, at: 't' }); return seq; };
  const request = async (req: RunHostRequest): Promise<ProcessReply> => {
    if (req.kind === 'projectChat.read') return state();
    if (req.kind === 'projectChat.append') return state({ appended: req.entries.map(push) });
    if (req.kind === 'projectChat.route') {
      if (over.routeRefuses) return { kind: 'refused', code: 'x', headline: 'No store' };
      for (const line of req.text.split('\n')) push({ kind: 'spawn', text: line, askSeq: req.askSeq, sessionId: null, title: line, spawnState: 'queued', status: null, stopReason: null, cost: null });
      return state({ routed: { model: null, fallback: null } });
    }
    if (req.kind === 'projectChat.settle') {
      if (over.settleFails) return { kind: 'refused', code: 'store', headline: 'The store refused' };
      const e = entries.find((x) => x.seq === req.seq && x.kind === 'spawn' && x.spawnState === 'queued');
      if (!e) return { kind: 'projectChat.unsettled', seq: req.seq };
      e.spawnState = req.spawnState; e.sessionId = req.sessionId ?? null;
      return state();
    }
    if (req.kind === 'session.list') return over.listingFails ? ({ kind: 'refused', code: 'x', headline: 'no' }) : ({ kind: 'session.list', sessions: [...busy].map((sessionId) => ({ sessionId, busy: true })) } as unknown as ProcessReply);
    throw new Error(`unexpected ${req.kind}`);
  };
  const chat = createProjectChat({
    runHost: { request }, rootOf: (id) => (id === 'W' ? '/ws' : undefined), mintSessionId: () => `S${(minted += 1)}`, changed: () => { changed += 1; }, log: (m) => log.push(m),
    start: (input) => {
      if (!hasWindow) return undefined;
      starts.push(input);
      const outcome = over.startOutcome?.(starts.length) ?? { ok: true as const, value: {} };
      if (outcome.ok) busy.add(input.sessionId);
      return Promise.resolve(outcome);
    },
  });
  const end = (sessionId: string, status = 'completed') => { busy.delete(sessionId); return chat.runEnded(sessionId, { execution_status: status, stop_reason: 'tasks_complete', summary: ' All done. ', cost: { total: '$0.10' } }); };
  const spawns = () => entries.filter((e) => e.kind === 'spawn').map((e) => [e.title, e.spawnState, e.sessionId]);
  return { chat, entries, starts, log, end, spawns, changed: () => changed, closeWindow: () => { hasWindow = false; }, openWindow: () => { hasWindow = true; } };
}
const stateOf = (o: CommandOutcome): ProjectChatState => (o as { value: { state: ProjectChatState } }).value.state;

describe('PD-ORCH-024 clauses 3 and 4: main starts what the ledger queued, under the parallel bound', () => {
  it('records the ask, answers the routed ledger, then starts each session in the background with a session id it minted', async () => {
    const h = harness();
    const posted = await h.chat.post('W', '  add dark mode  ');
    expect(stateOf(posted).entries.map((e) => [e.kind, e.text])).toEqual([['ask', 'add dark mode'], ['spawn', 'add dark mode']]);
    await h.chat.settled();
    expect(h.starts).toEqual([{ workspaceId: 'W', prompt: 'add dark mode', sessionId: 'S1' }]);
    expect(h.spawns()).toEqual([['add dark mode', 'started', 'S1']]);
    expect(h.chat.linked()).toEqual(['S1']);
    expect(h.changed()).toBeGreaterThanOrEqual(2);
  });

  it('refuses blank text and a workspace no window holds, and records nothing', async () => {
    const h = harness();
    expect(await h.chat.post('W', '  ')).toMatchObject({ ok: false, code: 'project-chat.empty' });
    expect(await h.chat.post('other', 'x')).toMatchObject({ ok: false, code: 'workspace.none' });
    expect(h.entries).toEqual([]);
  });

  it('starts at most the bound at once; the rest wait queued and start as places free, oldest first', async () => {
    const h = harness();
    await h.chat.post('W', 'a\nb\nc\nd');
    await h.chat.post('W', 'e');
    await h.chat.settled();
    expect(h.starts.map((s) => s.prompt)).toEqual(['a', 'b', 'c']);
    expect(h.starts).toHaveLength(PROJECT_CHAT_MAX_PARALLEL);
    expect(h.spawns().map((s) => s[1])).toEqual(['started', 'started', 'started', 'queued', 'queued']);
    await h.end('S2');
    await h.chat.settled();
    expect(h.starts.map((s) => s.prompt)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('a definite refusal settles the spawn refused with a notice; an unconfirmed start is kept as the chat\'s own', async () => {
    const refused = harness({ startOutcome: () => ({ ok: false, code: 'workspace.busy', headline: 'A run is active' }) });
    await refused.chat.post('W', 'a');
    await refused.chat.settled();
    expect(refused.spawns()).toEqual([['a', 'refused', null]]);
    expect(refused.entries.at(-1)).toMatchObject({ kind: 'notice', text: '"a" could not be started: A run is active' });
    const unsure = harness({ startOutcome: () => ({ ok: false, code: 'run-host.unreachable', headline: 'The run host did not answer' }) });
    await unsure.chat.post('W', 'a');
    await unsure.chat.settled();
    expect(unsure.spawns()).toEqual([['a', 'started', 'S1']]);
    expect(unsure.entries.at(-1)!.text).toContain('was not confirmed');
  });

  it('holds in doubt: an unreadable listing, a workspace that changed, and a window that is gone each leave the spawn queued', async () => {
    const blind = harness({ listingFails: true });
    await blind.chat.post('W', 'a');
    await blind.chat.settled();
    expect(blind.starts).toEqual([]);
    const moved = harness({ startOutcome: () => ({ ok: false, code: 'session.workspace-changed', headline: 'changed' }) });
    await moved.chat.post('W', 'a');
    await moved.chat.settled();
    expect(moved.spawns()).toEqual([['a', 'queued', null]]);
    const gone = harness();
    gone.closeWindow();
    await gone.chat.post('W', 'a');
    await gone.chat.settled();
    expect(gone.spawns()).toEqual([['a', 'queued', null]]);
    gone.openWindow();
    await gone.chat.opened('W');
    expect(gone.spawns()).toEqual([['a', 'started', 'S2']]);
  });

  it('the named gap: a start whose settle fails twice stops further starts in that workspace', async () => {
    const h = harness({ settleFails: true });
    await h.chat.post('W', 'a\nb');
    await h.chat.settled();
    expect(h.starts).toHaveLength(1);
    await h.chat.post('W', 'c');
    await h.chat.settled();
    expect(h.starts).toHaveLength(1);
    expect(h.log.some((l) => l.includes('nothing more is started there'))).toBe(true);
  });

  it('an ask that cannot be routed stays in the ledger with a notice under it', async () => {
    const h = harness({ routeRefuses: true });
    expect(await h.chat.post('W', 'a')).toMatchObject({ ok: false, headline: 'The ask could not be routed' });
    expect(h.entries.map((e) => e.kind)).toEqual(['ask', 'notice']);
  });
});

describe('PD-ORCH-024 clause 5: a session the chat started is reported when its run ends', () => {
  it('appends one report with the status, the stop reason, the cut summary and the cost; another session\'s end is ignored', async () => {
    const h = harness();
    await h.chat.post('W', 'a');
    await h.chat.settled();
    await h.end('not-ours');
    expect(h.entries.some((e) => e.kind === 'report')).toBe(false);
    await h.end('S1', 'failed');
    expect(h.entries.at(-1)).toMatchObject({ kind: 'report', sessionId: 'S1', title: 'a', text: 'All done.', status: 'failed', stopReason: 'tasks_complete', cost: '$0.10' });
  });

  it('after a restart the ledger alone says which sessions are the chat\'s: reading it is enough to report them', async () => {
    const h = harness();
    h.entries.push({ seq: 1, at: 't', kind: 'spawn', text: 'p', askSeq: null, sessionId: 'OLD', title: 'Earlier work', spawnState: 'started', status: null, stopReason: null, cost: null });
    await h.chat.opened('W');
    expect(h.chat.linked()).toEqual(['OLD']);
  });
});

describe('the two doors to the same coordinator', () => {
  it('the renderer\'s commands answer for the asking window\'s workspace, and refuse a window with none', async () => {
    const h = harness();
    const handlers = projectChatCommands(h.chat);
    const ctx = (workspaceId: string) => ({ w: { workspaceId }, awaitWorkspace: async () => undefined }) as never;
    expect(await handlers['projectChat.post']({ kind: 'projectChat.post', text: 'a' }, ctx(''))).toMatchObject({ ok: false, code: 'workspace.none' });
    expect((await handlers['projectChat.post']({ kind: 'projectChat.post', text: 'a' }, ctx('W'))).ok).toBe(true);
    expect(stateOf(await handlers['projectChat.read']({ kind: 'projectChat.read' }, ctx('W'))).entries[0]).toMatchObject({ kind: 'ask', text: 'a' });
  });

  it('clause 7: the external surface\'s asks reach the same chat for the open workspace, and are refused with none open', async () => {
    const h = harness();
    let open: { workspaceId: string; workspace: string } | null = null;
    const router = inboundAskRouter(async () => ({ kind: 'refused', code: 'runs', headline: 'the run coordinator' }), createInboundProjectChat({ openWorkspaceNow: () => open, chat: h.chat }));
    expect(await router({ kind: 'inbound.chatRead' })).toMatchObject({ kind: 'refused', code: 'inbound.no-workspace' });
    open = { workspaceId: 'W', workspace: '/ws' };
    const posted = await router({ kind: 'inbound.chatPost', text: 'add export' });
    expect(posted.kind).toBe('inbound.projectChat');
    await h.chat.settled();
    const read = await router({ kind: 'inbound.chatRead' });
    expect(read.kind === 'inbound.projectChat' && read.state.entries.map((e) => [e.kind, e.spawnState])).toEqual([['ask', null], ['spawn', 'started']]);
    expect(await router({ kind: 'inbound.startRun', prompt: 'x' })).toMatchObject({ headline: 'the run coordinator' });
  });
});
