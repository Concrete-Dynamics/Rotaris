import { t } from '@rotaris/i18n';
import { PROJECT_CHAT_MAX_PARALLEL, projectChatLinkedSessions, projectChatStartable, projectChatSummaryOf, type CommandOutcome, type ProcessReply, type ProjectChatEntry, type ProjectChatEntryInput, type ProjectChatState, type RunHostRequest } from '@rotaris/contracts';
import { millis, type Millis } from '@rotaris/kernel';
import { isDefiniteStartRefusal } from './start-refusal.js';

/**
 * PD-ORCH-024 (R-137) — MAIN'S HALF OF THE PROJECT CHAT. The run host holds the ledger and the coordinator's routing;
 * this coordinator does the three things only main can:
 *
 * 1. **It starts what the ledger queued** (clauses 3 and 4), through the one start coordinator (`startSessionRun`,
 *    handed in as `start`), so a session the chat started meets the workspace fence, the run-host admission and the
 *    forced isolation every other start meets, and is an ordinary session in every way. At most
 *    `PROJECT_CHAT_MAX_PARALLEL` of the sessions the chat started run at once; the rest wait `queued` in the ledger.
 * 2. **It records each of those sessions' ends** (clause 5), from the run host's own terminal `run.result` — the
 *    product's word that a run ended, never an observation of a listing — as a `report` entry, and then starts what
 *    the freed place allows.
 * 3. **It tells the windows the ledger moved** (`changed`), after the write and never before it.
 *
 * Everything is keyed by the WORKSPACE the ask was made in, never by the focused window: a session the chat started in
 * one workspace ends, is reported and frees a place there, whichever window is active when it does (the lesson of
 * `a-board-run-is-settled-against-the-focused-windows-workspace-not-its-own.md`).
 *
 * What survives a restart is the ledger alone. `opened` reads it when a workspace opens, so the sessions it names are
 * known to this process again and what was left `queued` starts without anyone asking.
 *
 * THE ONE NAMED GAP. A start the run host confirmed and whose `settle` then failed (the store refused the write) leaves
 * the entry `queued` with a session running for it; the next drain would start it a second time. The settle is
 * therefore retried once, and where it still fails the drain of that workspace STOPS for this process rather than start
 * anything on a ledger it cannot write — held, never doubled.
 */
export interface ProjectChatDeps {
  readonly runHost: { request(req: RunHostRequest, bound: Millis): Promise<ProcessReply> };
  /** The canonical root of the workspace `workspaceId` names, where a window of this process holds it open; undefined otherwise. */
  readonly rootOf: (workspaceId: string) => string | undefined;
  /**
   * Starts one session for `workspaceId` through the one start coordinator, as a background start (clause 3). `undefined`
   * where no window holds the workspace any more: nothing was asked, and the entry stays queued.
   */
  readonly start: (input: { readonly workspaceId: string; readonly prompt: string; readonly sessionId: string }) => Promise<CommandOutcome> | undefined;
  readonly mintSessionId: () => string;
  /** Channel 18: the ledger moved. Called after the write. */
  readonly changed: () => void;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

export interface ProjectChat {
  /** `projectChat.read`: the ledger of `workspaceId`. */
  read(workspaceId: string): Promise<CommandOutcome>;
  /** `projectChat.post` (and the external surface's post): records the ask, routes it, answers the ledger; the sessions it queued start after the answer. */
  post(workspaceId: string, text: string): Promise<CommandOutcome>;
  /** A workspace opened: its ledger's sessions are known again and what was left queued starts. */
  opened(workspaceId: string): Promise<void>;
  /** The run host's terminal `run.result` for any session; one the chat did not start is ignored. */
  runEnded(sessionId: string, result: { readonly execution_status: string; readonly stop_reason: string; readonly summary: string; readonly cost: { readonly total: string } }): Promise<void>;
  /** The sessions this process knows the chat started (verification and tests). */
  linked(): readonly string[];
  /** Everything accepted so far has been carried out (tests). */
  settled(): Promise<void>;
}

const BOUND_STORE = millis(10_000);
/**
 * The routing's own bound (20 s) after a credential lease the run host may spend 45 s on. With the append before it
 * (`BOUND_STORE`) a post stays under `INBOUND_LISTENER_ASK_BOUND_MS`, so the external surface's post (clause 7) is
 * answered by main before the listener's own bound.
 */
const BOUND_ROUTE = millis(70_000);
const BOUND_LIST = millis(5_000);

const blank = { askSeq: null, sessionId: null, title: null, spawnState: null, status: null, stopReason: null, cost: null } as const;
const said = (r: ProcessReply): string => (r.kind === 'refused' ? [r.headline, r.detail].filter(Boolean).join(': ') : `unexpected reply ${r.kind}`);
const refusal = (r: ProcessReply, headline: string): CommandOutcome => ({ ok: false, code: r.kind === 'refused' ? r.code : 'reply.unexpected', headline, detail: said(r) });

export function createProjectChat(deps: ProjectChatDeps): ProjectChat {
  /** The sessions the chat started, by session id, with the workspace each belongs to: what a `run.result` is matched against. */
  const linked = new Map<string, { readonly workspaceId: string; readonly title: string }>();
  /** One drain in flight per workspace; a kick that meets one asks for another pass after it rather than running beside it. */
  const draining = new Map<string, { promise: Promise<void>; again: boolean }>();
  /** Workspaces whose ledger refused a settle twice (the named gap): nothing more is started there by this process. */
  const held = new Set<string>();
  const inFlight = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => { inFlight.add(p); void p.finally(() => inFlight.delete(p)).catch(() => undefined); return p; };

  const ask = (req: RunHostRequest, bound: Millis): Promise<ProcessReply> =>
    deps.runHost.request(req, bound).catch((cause: Error) => ({ kind: 'refused' as const, code: 'run-host.unreachable', headline: t('main.authRecovery.theRunHostDidNotAnswer'), detail: cause.message }));

  const learn = (workspaceId: string, entries: readonly ProjectChatEntry[]): void => {
    for (const [sessionId, entry] of projectChatLinkedSessions(entries)) linked.set(sessionId, { workspaceId, title: entry.title ?? t('main.projectChat.untitledSession') });
  };

  const readState = async (workspaceId: string): Promise<ProjectChatState | ProcessReply> => {
    const r = await ask({ kind: 'projectChat.read', workspaceId }, BOUND_STORE);
    if (r.kind !== 'projectChat.state') return r;
    learn(workspaceId, r.state.entries);
    return r.state;
  };

  const append = async (workspaceId: string, entries: readonly ProjectChatEntryInput[]): Promise<ProcessReply> => {
    const r = await ask({ kind: 'projectChat.append', workspaceId, entries: [...entries] }, BOUND_STORE);
    if (r.kind === 'projectChat.state') deps.changed();
    else deps.log(`project chat: an entry could not be recorded for workspace ${workspaceId}: ${said(r)}`, 'warn');
    return r;
  };

  /** Clause 4's count: the sessions the chat started in this workspace that are busy now, or null where the listing cannot be read. */
  const busyLinked = async (workspaceId: string): Promise<number | null> => {
    const r = await ask({ kind: 'session.list', workspaceId }, BOUND_LIST);
    if (r.kind !== 'session.list') return null;
    return r.sessions.filter((row) => row.busy && linked.get(row.sessionId)?.workspaceId === workspaceId).length;
  };

  const settle = async (workspaceId: string, seq: number, spawnState: 'started' | 'refused', sessionId?: string): Promise<'settled' | 'gone' | 'failed'> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const r = await ask({ kind: 'projectChat.settle', workspaceId, seq, spawnState, ...(sessionId === undefined ? {} : { sessionId }) }, BOUND_STORE);
      if (r.kind === 'projectChat.state') return 'settled';
      if (r.kind === 'projectChat.unsettled') return 'gone';
      deps.log(`project chat: spawn ${seq} could not be settled ${spawnState} (attempt ${attempt + 1}): ${said(r)}`, 'warn');
    }
    return 'failed';
  };

  const drainOnce = async (workspaceId: string): Promise<void> => {
    if (held.has(workspaceId)) return;
    const state = await readState(workspaceId);
    if ('kind' in state) return;
    if (!state.entries.some((e) => e.kind === 'spawn' && e.spawnState === 'queued')) return;
    // In doubt, hold: a listing that cannot be read says nothing of how many run, and starting on it could pass the bound.
    const busy = await busyLinked(workspaceId);
    if (busy === null) { deps.log(`project chat: the session listing of workspace ${workspaceId} could not be read; the queued sessions wait`, 'warn'); return; }
    let started = 0;
    for (const entry of projectChatStartable(state.entries, busy, PROJECT_CHAT_MAX_PARALLEL)) {
      const sessionId = deps.mintSessionId();
      const pending = deps.start({ workspaceId, prompt: entry.text, sessionId });
      if (pending === undefined) { deps.log(`project chat: no window holds workspace ${workspaceId}; its queued sessions wait for it to be opened`); break; }
      const outcome = await pending.catch((cause: Error): CommandOutcome => ({ ok: false, code: 'request.failed', headline: t('main.projectChat.theSessionCouldNotBeStarted'), detail: cause.message }));
      if (outcome.ok || !isDefiniteStartRefusal(outcome.code)) {
        // A confirmed start, or an answer that does not prove no run exists (`start-refusal.ts`): the session id was minted
        // here, so the entry names it either way and a run born late is still the chat's own, reported when it ends.
        linked.set(sessionId, { workspaceId, title: entry.title ?? t('main.projectChat.untitledSession') });
        const settled = await settle(workspaceId, entry.seq, 'started', sessionId);
        if (!outcome.ok) await append(workspaceId, [{ ...blank, kind: 'notice', askSeq: entry.askSeq, text: t('main.projectChat.theStartOfWasNotConfirmed', { title: entry.title ?? t('main.projectChat.aSession'), value: [outcome.headline, outcome.detail].filter(Boolean).join(': ') }) }]);
        deps.log(`project chat: spawn ${entry.seq} started as session ${sessionId}${outcome.ok ? '' : ' (unconfirmed)'}`);
        if (settled === 'failed') { held.add(workspaceId); deps.log(`project chat: the ledger of workspace ${workspaceId} cannot record a start; nothing more is started there until the application restarts`, 'warn'); break; }
        started += 1;
        continue;
      }
      // The fence's refusal is about the moment and not about the entry: the workspace changed under the start. It waits.
      if (outcome.code === 'session.workspace-changed') { deps.log(`project chat: workspace ${workspaceId} changed before spawn ${entry.seq} could start; it waits`); break; }
      const why = [outcome.headline, outcome.detail].filter(Boolean).join(': ');
      await settle(workspaceId, entry.seq, 'refused');
      await append(workspaceId, [{ ...blank, kind: 'notice', askSeq: entry.askSeq, text: `"${entry.title ?? 'A session'}" could not be started: ${why}` }]);
      deps.log(`project chat: spawn ${entry.seq} refused: ${why}`, 'warn');
    }
    if (started > 0) deps.changed();
  };

  const drain = (workspaceId: string): Promise<void> => {
    const running = draining.get(workspaceId);
    if (running) { running.again = true; return running.promise; }
    const slot = { promise: Promise.resolve(), again: false };
    slot.promise = track((async () => {
      try {
        do { slot.again = false; await drainOnce(workspaceId); } while (slot.again);
      } catch (cause) {
        deps.log(`project chat: the drain of workspace ${workspaceId} failed: ${cause instanceof Error ? cause.message : String(cause)}`, 'warn');
      } finally {
        draining.delete(workspaceId);
      }
    })());
    draining.set(workspaceId, slot);
    return slot.promise;
  };

  return {
    async read(workspaceId) {
      const state = await readState(workspaceId);
      if ('kind' in state) return refusal(state, t('main.projectChat.theProjectChatCouldNotBe'));
      return { ok: true, value: { state } };
    },
    async post(workspaceId, text) {
      const ask_ = text.trim();
      if (ask_ === '') return { ok: false, code: 'project-chat.empty', headline: t('main.projectChat.anAskNeedsText') };
      const root = deps.rootOf(workspaceId);
      if (root === undefined) return { ok: false, code: 'workspace.none', headline: t('main.projectChat.openAWorkspaceBeforeUsingIts') };
      const recorded = await append(workspaceId, [{ ...blank, kind: 'ask', text: ask_ }]);
      if (recorded.kind !== 'projectChat.state') return refusal(recorded, t('main.projectChat.theAskCouldNotBeRecorded'));
      const askSeq = recorded.appended?.[0];
      if (askSeq === undefined) return { ok: false, code: 'project-chat.store', headline: t('main.projectChat.theAskCouldNotBeRecorded') };
      const routed = await track(ask({ kind: 'projectChat.route', workspaceId, workspaceRoot: root, askSeq, text: ask_ }, BOUND_ROUTE));
      if (routed.kind !== 'projectChat.state') {
        // The ask stands in the ledger with nothing under it; say so there, where the person is looking.
        await append(workspaceId, [{ ...blank, kind: 'notice', askSeq, text: t('main.projectChat.thisAskCouldNotBeRouted', { said: said(routed) }) }]);
        return refusal(routed, t('main.projectChat.theAskCouldNotBeRouted'));
      }
      deps.changed();
      void drain(workspaceId);
      return { ok: true, value: { state: routed.state } };
    },
    async opened(workspaceId) {
      const state = await readState(workspaceId);
      if ('kind' in state) return;
      if (state.entries.some((e) => e.kind === 'spawn' && e.spawnState === 'queued')) await drain(workspaceId);
    },
    async runEnded(sessionId, result) {
      const link = linked.get(sessionId);
      if (link === undefined) return;
      await track(append(link.workspaceId, [{ ...blank, kind: 'report', sessionId, title: link.title, text: projectChatSummaryOf(result.summary), status: result.execution_status, stopReason: result.stop_reason, cost: result.cost.total }]));
      deps.log(`project chat: session ${sessionId} reported ${result.execution_status} (${result.stop_reason})`);
      await drain(link.workspaceId);
    },
    linked: () => [...linked.keys()],
    async settled() {
      while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
    },
  };
}
