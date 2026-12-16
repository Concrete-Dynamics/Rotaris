import {
  ACP_MAX_SESSIONS, CONTRACT_SCHEMA_VERSION, isBusy, PERMISSION_PRESETS, presetRank,
  type AcpClientIdentity, type AcpLinkDownFrame, type AcpLinkEvent, type AcpLinkReply, type AcpLinkRequest, type AcpRefusalCode, type AcpSessionView,
  type AcpTurnEnd, type CommandOutcome, type PermissionPreset, type ProcessEvent, type ProcessReply, type QuestionPrompt, type RunHostRequest, type TranscriptRow,
} from '@rotaris/contracts';
import { isDefiniteFollowUpRefusal, isDefiniteStartRefusal } from './start-refusal.js';

/**
 * THE ACP COORDINATOR (PD-MCP-006; ADR-0069 points 5 to 13). Every rule of the ACP surface is held here, in main, and
 * nowhere else: the bridge translates and the endpoint relays, and neither decides anything a session does.
 *
 * 1. **The directory is one the user opened** (clause 4). A session's `cwd` is the root of a workspace open in a desktop
 *    window, or an existing worktree of its repository (`REQ-GIT-021`'s attach check); anything else is refused.
 * 2. **Four sessions, refused rather than queued, released only on proof** (clause 5). A session takes a slot when it is
 *    created or attached, synchronously, before any await, and keeps it while a connection holds it OR a run it launched
 *    has not been proved ended. The proofs are the run's own `run.result`, a definite refusal of the launch, a park
 *    cancelled with nothing relaunched, and the run host's exit — never a clock, never an empty reading
 *    (`inbound-runs.ts` records why, ten rounds deep).
 * 3. **Own sessions only** (clause 6). A connection reaches the sessions it holds. A session this surface created and no
 *    connection holds may be loaded or resumed; a session started anywhere else answers as an unknown one does.
 * 4. **The desktop's paths** (clause 4). A first prompt goes through `startSessionRun`, the one start coordinator the
 *    composer and the MCP surface share, as a background start for the window that holds the workspace (the project
 *    chat's terms, `PD-ORCH-024`); a later prompt is the desktop's `session.prompt`; a cancel is the desktop's Stop.
 * 5. **Approvals: the desktop still presents; the holder may answer first** (clause 7). The existing presentation in
 *    `index.ts` is untouched; an approval of a held session is also forwarded to its holder, and the holder's answer is
 *    the desktop's own `answerApproval`, which the run host settles first-answer-wins. A connection that goes takes its
 *    forwarded copies with it, and the desktop's dialog, timeout and teardown govern as before.
 * 6. **Audit** (clause 9): every connection and every act is logged with the client's self-declared name, and a session's
 *    start, its attachment and an approval its client answered are written to the session's timeline as a `notice` whose
 *    actor is `acp` — the vocabulary the product already writes; no token ever reaches either.
 */

export interface AcpOpenWorkspace {
  readonly workspaceId: string;
  /** Canonical. */
  readonly root: string;
  /** The main window holding it: a start for it is fenced against that window's workspace. */
  readonly wcId: number;
}

export interface AcpWorkspaceChoices {
  /** The model keys the workspace configures. */
  readonly models: readonly string[];
  /** The entry role's effective model, or null. */
  readonly model: string | null;
  /** The workspace's configured permission mode, the ceiling of every mode a client may choose. */
  readonly permissionMode: PermissionPreset;
}

/** What one prompt hands the start coordinator. `permissionMode` and `entryModel` are null unless the client chose them. */
export interface AcpStartInput {
  readonly workspaceId: string;
  readonly workspaceRoot: string;
  readonly wcId: number;
  readonly sessionId: string;
  readonly prompt: string;
  readonly attach: { readonly path: string } | null;
  readonly goal: string | null;
  readonly permissionMode: PermissionPreset | null;
  readonly entryModel: string | null;
  /** The run host refused this start after its bound, definitely: no run exists, and the session's slot is freed. */
  readonly lateRefusal: () => void;
}

export interface AcpSessionsDeps {
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
  readonly deliver: (connection: string, frame: AcpLinkDownFrame) => void;
  readonly drop: (connection: string, reason: string) => void;
  readonly openWorkspaces: () => readonly AcpOpenWorkspace[];
  readonly checkAttach: (root: string, path: string) => Promise<{ readonly ok: true; readonly path: string } | { readonly ok: false; readonly message: string }>;
  readonly choices: (root: string) => Promise<AcpWorkspaceChoices | null>;
  readonly start: (input: AcpStartInput) => Promise<CommandOutcome>;
  /** One run-host request, bounded by the caller. */
  readonly runHost: (request: RunHostRequest) => Promise<ProcessReply>;
  /** One act written to the session's timeline as a `notice` whose actor is `acp` (clause 9). */
  readonly audit: (workspaceId: string, sessionId: string, message: string, metadata: Record<string, unknown>) => void;
  readonly mintSessionId: () => string;
  readonly canonical: (path: string) => string;
  /**
   * OQ-562: whether a held session's questions (`ask_questions`) reach its client as an elicitation. The owner's ruling of
   * 2026-12-16 lets the client answer TOOL APPROVALS; a question is REQ-MCP-125's other half and stays the desktop's until
   * the question is ruled. Off unless the wiring passes true; the bridge's elicitation path is built and tested either way.
   */
  readonly clientAnswersQuestions?: boolean | undefined;
}

interface Connection {
  readonly id: string;
  readonly client: AcpClientIdentity;
  readonly elicitation: boolean;
  readonly sessions: Set<string>;
}

interface Turn {
  phase: 'launching' | 'running';
  cancelRequested: boolean;
  /** A result that arrived before the launch was confirmed: applied once it is (the run host posts events before its reply). */
  pending: { readonly end: AcpTurnEnd; readonly stopReason: string | null; readonly message: string | null } | null;
  /** The park the run waits in at the desktop (`awaiting_plan_decision`, `paused_message_limit`), or null. */
  parked: string | null;
}

interface AcpSession {
  readonly sessionId: string;
  readonly workspaceId: string;
  readonly workspaceRoot: string;
  readonly wcId: number;
  readonly cwd: string;
  readonly attach: { readonly path: string } | null;
  readonly goal: string | null;
  holder: string | null;
  /** Whether the run host has (or may have) the session: its first prompt was handed to the start coordinator. */
  born: boolean;
  /** A run this surface launched has not been proved ended (point 2). */
  runActive: boolean;
  turn: Turn | null;
  replaying: boolean;
  ceiling: PermissionPreset;
  mode: PermissionPreset;
  /** Whether the client chose the mode or the model; an unchosen one follows the workspace's at every run. */
  modeChosen: boolean;
  modelChosen: boolean;
  configuredModel: string | null;
  model: string | null;
  models: readonly string[];
  title: string | null;
  updatedAt: string | null;
  executionStatus: string;
  lastRow: number;
  /** Approval request id → the tool it asks about, for every approval forwarded to the holder. */
  readonly approvals: Map<string, string>;
  questions: readonly QuestionPrompt[];
}

const FRAME_BUDGET = 2 * 1024 * 1024;
const ROW_TEXT_MAX = 256 * 1024;
const LIMIT_REASONS = new Set(['message_limit_reached', 'iteration_limit_reached', 'time_limit_reached', 'repetition_detected']);
const COMPLETED_REASONS = new Set(['tasks_complete', 'no_pending_tasks']);

/** The client's choices for a run, said on the timeline beside the act that launched it (clause 9). */
const chosen = (mode: string | null, model: string | null): string => {
  const parts = [...(mode === null ? [] : [`mode ${mode}`]), ...(model === null ? [] : [`model ${model}`])];
  return parts.length === 0 ? '' : `, with ${parts.join(' and ')} chosen for this run`;
};

const who = (c: AcpClientIdentity): string => (c === null ? 'an unnamed ACP client' : `${c.title ?? c.name} ${c.version}`);

/** A refusal the coordinator states: thrown inside a handler, answered as the request's `refused` reply. */
class Refusal extends Error {
  constructor(readonly code: AcpRefusalCode, message: string) {
    super(message);
  }
}

export class AcpSessions {
  readonly #deps: AcpSessionsDeps;
  readonly #connections = new Map<string, Connection>();
  readonly #sessions = new Map<string, AcpSession>();
  /** Slots taken by a `session.new` whose directory is still being checked. */
  #reserving = 0;
  #enabled = true;

  constructor(deps: AcpSessionsDeps) {
    this.#deps = deps;
  }

  /** The sessions holding a slot (point 2), and the connections open. */
  status(): { readonly enabled: boolean; readonly connections: number; readonly active: number; readonly max: number } {
    return { enabled: this.#enabled, connections: this.#connections.size, active: this.#active(), max: ACP_MAX_SESSIONS };
  }

  /** ACP is switched on again after a switch-off: connections are welcomed once more. */
  switchedOn(): void {
    this.#enabled = true;
  }

  #active(): number {
    let n = this.#reserving;
    for (const s of this.#sessions.values()) if (s.holder !== null || s.runActive) n += 1;
    return n;
  }

  opened(connection: string, client: AcpClientIdentity, elicitation: boolean): void {
    if (!this.#enabled) { this.#deps.drop(connection, 'ACP is switched off'); return; }
    this.#connections.set(connection, { id: connection, client, elicitation, sessions: new Set() });
    this.#deps.log(`acp: connection ${connection} opened by ${who(client)} (PD-MCP-006)`);
    this.#deps.deliver(connection, { kind: 'welcome', v: CONTRACT_SCHEMA_VERSION, connection, maxSessions: ACP_MAX_SESSIONS });
  }

  /** The connection ended: its sessions are released to the desktop's policy; a run in flight keeps its slot (point 2). */
  closed(connection: string, reason: string): void {
    const c = this.#connections.get(connection);
    if (c === undefined) return;
    this.#connections.delete(connection);
    for (const id of c.sessions) {
      const s = this.#sessions.get(id);
      if (s === undefined || s.holder !== connection) continue;
      s.holder = null;
      s.replaying = false;
      s.approvals.clear();
      if (s.turn !== null && s.turn.phase === 'running') this.#deps.log(`acp: session ${id} is left running under the desktop's policy (its ACP client went: ${reason})`);
    }
    this.#deps.log(`acp: connection ${connection} of ${who(c.client)} closed (${reason})`);
  }

  /** ACP was switched off: every connection is closed; the sessions stay this surface's. */
  switchedOff(): void {
    this.#enabled = false;
    for (const id of [...this.#connections.keys()]) {
      this.#deps.drop(id, 'ACP was switched off');
      this.closed(id, 'ACP was switched off');
    }
  }

  async frame(connection: string, id: number, request: AcpLinkRequest): Promise<void> {
    const c = this.#connections.get(connection);
    if (c === undefined) return;
    let reply: AcpLinkReply;
    const after: (() => void)[] = [];
    try {
      reply = await this.#handle(c, request, after);
    } catch (cause) {
      if (cause instanceof Refusal) reply = { kind: 'refused', code: cause.code, message: cause.message };
      else {
        this.#deps.log(`acp: ${request.kind} failed: ${cause instanceof Error ? cause.message : String(cause)}`, 'error');
        reply = { kind: 'refused', code: 'unavailable', message: 'Rotaris could not complete the request' };
      }
    }
    if (reply.kind === 'refused') this.#deps.log(`acp: ${request.kind} of ${who(c.client)} refused (${reply.code}): ${reply.message}`);
    this.#deps.deliver(connection, { kind: 'reply', id, reply });
    // What must follow the reply (a turn's end that arrived before its launch was confirmed) follows it.
    for (const fn of after) fn();
  }

  async #handle(c: Connection, r: AcpLinkRequest, after: (() => void)[]): Promise<AcpLinkReply> {
    switch (r.kind) {
      case 'session.new': return this.#new(c, r.cwd, r.goal);
      case 'session.attach': return this.#attach(c, r.sessionId, r.cwd, r.replay);
      case 'session.prompt': return this.#prompt(c, this.#held(c, r.sessionId), r.prompt, after);
      case 'session.cancel': return this.#cancel(c, this.#held(c, r.sessionId));
      case 'session.close': {
        const s = this.#held(c, r.sessionId);
        if (s.turn !== null && !s.turn.cancelRequested) await this.#cancel(c, s).catch(() => undefined);
        s.holder = null;
        s.approvals.clear();
        c.sessions.delete(s.sessionId);
        this.#deps.log(`acp: session ${s.sessionId} closed by ${who(c.client)}`);
        return { kind: 'ok' };
      }
      case 'session.list': {
        const cwd = r.cwd === null ? null : this.#deps.canonical(r.cwd);
        const sessions = [...this.#sessions.values()]
          .filter((s) => (s.holder === null || s.holder === c.id) && s.born && (cwd === null || s.cwd === cwd))
          .map((s) => ({ sessionId: s.sessionId, cwd: s.cwd, title: s.title, updatedAt: s.updatedAt }))
          .slice(-1024);
        return { kind: 'session.list', sessions };
      }
      case 'session.setMode': {
        const s = this.#held(c, r.sessionId);
        if (presetRank(r.mode) > presetRank(s.ceiling)) throw new Refusal('invalid', `The mode ${r.mode} is more permissive than this workspace's configured mode (${s.ceiling})`);
        // ADR-0069 point 12: the choice applies to the session's next run; a run in flight keeps the mode it started with.
        s.mode = r.mode;
        s.modeChosen = true;
        this.#deps.log(`acp: session ${s.sessionId} set to mode ${r.mode} by ${who(c.client)}`);
        return { kind: 'session.ready', session: this.#view(s, 0) };
      }
      case 'session.setModel': {
        const s = this.#held(c, r.sessionId);
        if (!s.models.includes(r.model)) throw new Refusal('invalid', `The model ${r.model} is not one this workspace configures`);
        s.model = r.model;
        s.modelChosen = true;
        this.#deps.log(`acp: session ${s.sessionId} set to model ${r.model} by ${who(c.client)}`);
        return { kind: 'session.ready', session: this.#view(s, 0) };
      }
      case 'permission.answer': {
        const s = this.#held(c, r.sessionId);
        if (!s.approvals.has(r.requestId)) throw new Refusal('not-found', `No approval ${r.requestId} waits in this session for this connection`);
        const toolName = s.approvals.get(r.requestId) ?? 'a tool';
        const done = await this.#control(s, 'answerApproval', { requestId: r.requestId, option: r.option });
        s.approvals.delete(r.requestId);
        if (!done) throw new Refusal('refused', `The approval ${r.requestId} was already answered, withdrawn or timed out`);
        this.#deps.log(`acp: ${who(c.client)} answered approval ${r.requestId} of session ${s.sessionId}: ${r.option}`);
        this.#deps.audit(s.workspaceId, s.sessionId, `Approval answered over ACP by ${who(c.client)}: ${r.option} (${toolName})`, { actor: 'acp', client: c.client, requestId: r.requestId, option: r.option });
        return { kind: 'ok' };
      }
      case 'question.answer':
      case 'question.cancel': {
        const s = this.#held(c, r.sessionId);
        if (this.#deps.clientAnswersQuestions !== true) throw new Refusal('refused', 'A run\'s questions are answered at the Rotaris desktop');
        if (!s.questions.some((q) => q.request_id === r.requestId)) throw new Refusal('not-found', `No question ${r.requestId} waits in this session`);
        const done = r.kind === 'question.answer'
          ? await this.#control(s, 'answerQuestion', { requestId: r.requestId, selected: r.selected, freeform: r.freeform })
          : await this.#control(s, 'cancelQuestions', { requestId: r.requestId });
        if (!done) throw new Refusal('refused', `The question ${r.requestId} was already answered or withdrawn`);
        this.#deps.log(`acp: ${who(c.client)} ${r.kind === 'question.answer' ? 'answered' : 'declined'} question ${r.requestId} of session ${s.sessionId}`);
        return { kind: 'ok' };
      }
    }
  }

  #held(c: Connection, sessionId: string): AcpSession {
    const s = this.#sessions.get(sessionId);
    if (s === undefined || s.holder !== c.id) throw new Refusal('not-found', `No session ${sessionId} is held by this connection`);
    return s;
  }

  #view(s: AcpSession, knownRows: number): AcpSessionView {
    return {
      sessionId: s.sessionId, cwd: s.cwd, workspaceRoot: s.workspaceRoot, title: s.title,
      mode: { current: s.mode, available: PERMISSION_PRESETS.filter((p) => presetRank(p) <= presetRank(s.ceiling)) },
      model: { current: s.model, available: [...s.models] },
      knownRows,
    };
  }

  /** Point 1: the open workspace whose root is `cwd`, or of whose repository `cwd` is a worktree. */
  async #place(cwd: string): Promise<{ readonly workspace: AcpOpenWorkspace; readonly attach: { readonly path: string } | null }> {
    const open = this.#deps.openWorkspaces();
    const root = open.find((w) => w.root === cwd);
    if (root !== undefined) return { workspace: root, attach: null };
    // Asked of every open workspace at once, so the answer is bounded by one check, not by their number.
    const checks = await Promise.all(open.map(async (w) => ({ w, checked: await this.#deps.checkAttach(w.root, cwd).catch(() => ({ ok: false as const, message: 'unreadable' })) })));
    const found = checks.find((x) => x.checked.ok);
    if (found !== undefined && found.checked.ok) return { workspace: found.w, attach: { path: found.checked.path } };
    throw new Refusal('refused', `${cwd} is neither the root of a workspace open in Rotaris nor a worktree of one: open it in Rotaris first`);
  }

  async #new(c: Connection, rawCwd: string, goal: string | null): Promise<AcpLinkReply> {
    // Point 2: the slot is taken synchronously, before the first await, so two requests cannot both take the last one.
    if (this.#active() >= ACP_MAX_SESSIONS) throw new Refusal('limit', `Four ACP sessions are active; close one, or wait for one to end, before opening another (PD-MCP-006)`);
    this.#reserving += 1;
    try {
      const cwd = this.#deps.canonical(rawCwd);
      const { workspace, attach } = await this.#place(cwd);
      const choices = await this.#deps.choices(workspace.root);
      if (choices === null) throw new Refusal('refused', `The configuration of ${workspace.root} could not be read`);
      // The connection may have gone, or ACP been switched off, while the directory was checked: then nothing is registered.
      if (this.#connections.get(c.id) !== c || !this.#enabled) throw new Refusal('unavailable', 'The connection ended while the session was being opened');
      const sessionId = this.#deps.mintSessionId();
      const s: AcpSession = {
        sessionId, workspaceId: workspace.workspaceId, workspaceRoot: workspace.root, wcId: workspace.wcId, cwd, attach, goal,
        holder: c.id, born: false, runActive: false, turn: null, replaying: false,
        ceiling: choices.permissionMode, mode: choices.permissionMode, modeChosen: false, modelChosen: false, configuredModel: choices.model, model: choices.model, models: choices.models,
        title: null, updatedAt: null, executionStatus: 'idle', lastRow: -1, approvals: new Map(), questions: [],
      };
      this.#sessions.set(sessionId, s);
      c.sessions.add(sessionId);
      this.#deps.log(`acp: session ${sessionId} opened in ${cwd}${attach === null ? '' : ` (a worktree of ${workspace.root})`} by ${who(c.client)}`);
      return { kind: 'session.ready', session: this.#view(s, 0) };
    } finally {
      this.#reserving -= 1;
    }
  }

  async #attach(c: Connection, sessionId: string, rawCwd: string, replay: boolean): Promise<AcpLinkReply> {
    const s = this.#sessions.get(sessionId);
    if (s === undefined || (s.holder !== null && s.holder !== c.id)) throw new Refusal('not-found', `No ACP session ${sessionId} can be reached from this connection`);
    if (s.holder === c.id) throw new Refusal('invalid', `Session ${sessionId} is already held by this connection`);
    if (this.#deps.canonical(rawCwd) !== s.cwd) throw new Refusal('invalid', `Session ${sessionId} works in ${s.cwd}`);
    if (!s.runActive && this.#active() >= ACP_MAX_SESSIONS) throw new Refusal('limit', 'Four ACP sessions are active; close one, or wait for one to end, before taking another (PD-MCP-006)');
    if (!this.#deps.openWorkspaces().some((w) => w.workspaceId === s.workspaceId)) throw new Refusal('refused', `The workspace ${s.workspaceRoot} is no longer open in Rotaris`);
    s.holder = c.id;
    c.sessions.add(sessionId);
    let knownRows = s.lastRow + 1;
    if (replay && s.born) {
      // `session.load`: the rows are republished as events ahead of the run host's reply, on one ordered port; while
      // `replaying` they reach this holder marked as a replay.
      s.replaying = true;
      try {
        const live = await this.#deps.runHost({ kind: 'session.resume', workspaceId: s.workspaceId, sessionId });
        if (live.kind === 'refused' && live.code !== 'session.run-active') throw new Refusal('refused', `The session could not be loaded: ${live.headline}`);
        const attached = await this.#deps.runHost({ kind: 'session.attach', sessionId });
        if (attached.kind === 'refused') throw new Refusal('refused', `The session could not be loaded: ${attached.headline}`);
      } catch (cause) {
        if (s.holder === c.id) s.holder = null;
        c.sessions.delete(sessionId);
        throw cause;
      } finally {
        s.replaying = false;
      }
      knownRows = 0;
      // The connection may have gone during the replay; its close released the session, which stays released.
      if (this.#connections.get(c.id) !== c || s.holder !== c.id) throw new Refusal('unavailable', 'The connection ended while the session was being loaded');
    }
    this.#deps.log(`acp: session ${sessionId} ${replay ? 'loaded' : 'resumed'} by ${who(c.client)}`);
    if (s.born) this.#deps.audit(s.workspaceId, sessionId, `${replay ? 'Loaded' : 'Resumed'} over ACP by ${who(c.client)}`, { actor: 'acp', client: c.client, connection: c.id });
    return { kind: 'session.ready', session: this.#view(s, knownRows) };
  }

  async #prompt(c: Connection, s: AcpSession, prompt: string, after: (() => void)[]): Promise<AcpLinkReply> {
    if (s.turn !== null) throw new Refusal('busy', 'A prompt turn is already running in this session');
    // Clause 4: every prompt, not only the first, needs the workspace still open at the desktop.
    if (!this.#deps.openWorkspaces().some((w) => w.workspaceId === s.workspaceId)) throw new Refusal('refused', `The workspace ${s.workspaceRoot} is no longer open in Rotaris`);
    const turn: Turn = { phase: 'launching', cancelRequested: false, pending: null, parked: null };
    // A run of an earlier launch whose start was never confirmed may still be running: a refusal of this one frees nothing.
    const wasActive = s.runActive;
    s.turn = turn;
    s.runActive = true;
    s.title ??= prompt.slice(0, 80);
    // Clause 8: the ceiling and the configured models are read again for every run, so a workspace whose mode was
    // lowered since the session opened is never exceeded, and a model it no longer configures is not asked for. When
    // the workspace cannot be read, nothing is asked for: the run takes the workspace's own mode and model.
    const fresh = await this.#deps.choices(s.workspaceRoot).catch(() => null);
    if (fresh !== null) {
      s.ceiling = fresh.permissionMode;
      s.configuredModel = fresh.model;
      s.models = fresh.models;
      if (!s.modeChosen || presetRank(s.mode) > presetRank(s.ceiling)) s.mode = s.ceiling;
      if (!s.modelChosen || (s.model !== null && !s.models.includes(s.model))) s.model = s.configuredModel;
    }
    const permissionMode = fresh === null || s.mode === s.ceiling ? null : s.mode;
    const entryModel = fresh === null || s.model === s.configuredModel ? null : s.model;
    // The read was a wait: the connection, the switch, the hold or the client's mind may have changed during it.
    const restore = (): void => { s.runActive = wasActive; };
    if (this.#connections.get(c.id) !== c || !this.#enabled || s.holder !== c.id || turn.cancelRequested) {
      return this.#launchFailed(s, turn, true, turn.cancelRequested ? 'The prompt was cancelled before its run started' : 'The connection ended before the run started', restore, turn.cancelRequested ? 'refused' : 'unavailable');
    }
    if (!s.born) {
      s.born = true;
      let outcome: CommandOutcome;
      try {
        outcome = await this.#deps.start({
          workspaceId: s.workspaceId, workspaceRoot: s.workspaceRoot, wcId: s.wcId, sessionId: s.sessionId, prompt, attach: s.attach, goal: s.goal, permissionMode, entryModel,
          lateRefusal: () => { if (s.turn === null && s.runActive) { s.runActive = false; s.born = false; this.#deps.log(`acp: session ${s.sessionId}'s start was refused after its bound; its slot is free`); } },
        });
      } catch (cause) {
        // A throw may come after the run started (`session-start.ts`): not a proof that no run exists.
        outcome = { ok: false, code: 'request.failed', headline: 'The session could not be started', detail: cause instanceof Error ? cause.message : String(cause) };
      }
      if (!outcome.ok) {
        const definite = isDefiniteStartRefusal(outcome.code);
        if (!definite && turn.pending !== null) return this.#launched(s, turn, after);
        return this.#launchFailed(s, turn, definite, `${outcome.headline}${outcome.detail === undefined ? '' : `: ${outcome.detail}`}`, () => { s.born = false; restore(); });
      }
      this.#deps.audit(s.workspaceId, s.sessionId, `Started over ACP by ${who(c.client)}${chosen(permissionMode, entryModel)}`, { actor: 'acp', client: c.client, connection: c.id, cwd: s.cwd, permissionMode, entryModel });
      this.#deps.log(`acp: session ${s.sessionId} started by ${who(c.client)}`);
      return this.#launched(s, turn, after);
    }
    const followUp: RunHostRequest = { kind: 'session.prompt', sessionId: s.sessionId, prompt, ...(permissionMode === null ? {} : { permissionMode }), ...(entryModel === null ? {} : { entryModel }) };
    let r = await this.#deps.runHost(followUp);
    if (r.kind === 'refused' && r.code === 'session.not-live') {
      const resumed = await this.#deps.runHost({ kind: 'session.resume', workspaceId: s.workspaceId, sessionId: s.sessionId });
      if (resumed.kind === 'session.resumed' || (resumed.kind === 'refused' && resumed.code === 'session.run-active')) r = await this.#deps.runHost(followUp);
    }
    if (r.kind === 'refused') {
      if (r.code === 'session.run-active') return this.#launchFailed(s, turn, true, 'A run is already active in this session (started at the desktop)', restore, 'busy');
      const definite = isDefiniteFollowUpRefusal(r.code);
      // A result already received is the proof the run ran — unless an earlier unconfirmed launch could have sent it.
      if (!definite && turn.pending !== null && !wasActive) return this.#launched(s, turn, after);
      return this.#launchFailed(s, turn, definite, `${r.headline}${r.detail === undefined ? '' : `: ${r.detail}`}`, restore);
    }
    if (r.kind !== 'ack') return turn.pending !== null && !wasActive ? this.#launched(s, turn, after) : this.#launchFailed(s, turn, false, `unexpected reply ${r.kind}`, restore);
    this.#deps.log(`acp: session ${s.sessionId} prompted by ${who(c.client)}`);
    if (permissionMode !== null || entryModel !== null) this.#deps.audit(s.workspaceId, s.sessionId, `Prompted over ACP by ${who(c.client)}${chosen(permissionMode, entryModel)}`, { actor: 'acp', client: c.client, connection: c.id, permissionMode, entryModel });
    return this.#launched(s, turn, after);
  }

  #launched(s: AcpSession, turn: Turn, after: (() => void)[]): AcpLinkReply {
    if (s.turn === turn) turn.phase = 'running';
    // A park seen while the launch was being confirmed is this run's: a desktop cancel of it must still end the turn.
    if (s.executionStatus === 'awaiting_plan_decision' || s.executionStatus === 'paused_message_limit') turn.parked = s.executionStatus;
    // A result that came before the launch's confirmation is applied after the reply: the bridge reads the start first.
    after.push(() => {
      const pending = turn.pending;
      if (pending !== null) { this.#end(s, turn, pending.end, pending.stopReason, pending.message); return; }
      // A cancel asked for while the run was being launched reached no run: it is sent now that one exists.
      if (turn.cancelRequested && s.turn === turn) void this.#stopRun(s, turn);
    });
    return { kind: 'turn.started', sessionId: s.sessionId };
  }

  #launchFailed(s: AcpSession, turn: Turn, definite: boolean, message: string, undo: () => void, code: AcpRefusalCode = 'refused'): never {
    if (s.turn === turn) s.turn = null;
    // `undo` puts back what the attempt changed, an earlier launch's unproven run among it.
    if (definite) { s.runActive = false; undo(); }
    // A no-reply is not a proof that no run exists: the slot is held until the run's own end says so (point 2).
    throw new Refusal(definite ? code : 'unavailable', definite ? message : `${message} (the run may still start; its end frees the session)`);
  }

  async #cancel(c: Connection, s: AcpSession): Promise<AcpLinkReply> {
    const turn = s.turn;
    if (turn === null) return { kind: 'ok' };
    turn.cancelRequested = true;
    this.#deps.log(`acp: session ${s.sessionId} cancelled by ${who(c.client)}`);
    // While the launch is being confirmed there is no run to stop yet: `#launched` sends the stop once there is.
    if (turn.phase === 'launching') return { kind: 'ok' };
    await this.#stopRun(s, turn);
    return { kind: 'ok' };
  }

  /** The desktop's way of stopping the run in the state it is in: its park's own cancel, else its Stop. */
  async #stopRun(s: AcpSession, turn: Turn): Promise<void> {
    if (s.executionStatus === 'paused_message_limit') {
      const r = await this.#deps.runHost({ kind: 'session.continue', sessionId: s.sessionId, action: 'cancel' });
      // The desktop's own cancel at the message limit launches nothing and writes no result: that IS the proof of the end.
      if (r.kind === 'session.continued' && !r.resumed) this.#end(s, turn, 'cancelled', 'user_cancelled', null);
      return;
    }
    if (s.executionStatus === 'awaiting_plan_decision') {
      const r = await this.#deps.runHost({ kind: 'session.planDecision', sessionId: s.sessionId, decision: 'cancel' });
      // A plan cancelled at its gate relaunches nothing and writes no result: that is the proof of the end.
      if (r.kind === 'session.planResolved' && !r.relaunched) this.#end(s, turn, 'cancelled', 'user_cancelled', null);
      return;
    }
    const done = await this.#control(s, 'cancel', {});
    if (!done) this.#deps.log(`acp: the cancel of session ${s.sessionId} was not accepted; the run's end answers the prompt`, 'warn');
  }

  async #control(s: AcpSession, op: string, args: Record<string, unknown>): Promise<boolean> {
    const r = await this.#deps.runHost({ kind: 'session.control', request: { op, sessionId: s.sessionId, args } } as RunHostRequest);
    return r.kind === 'control.result' && r.result.ok;
  }

  /** The run host's events: every session this surface created is followed, held or not. */
  observe(e: ProcessEvent): void {
    if (e.kind === 'publish.increment') {
        const s = this.#sessions.get(e.payload.sessionId);
        if (s === undefined) return;
        for (const row of e.payload.rows) if (row.index > s.lastRow) s.lastRow = row.index;
        if (s.holder !== null) this.#transcript(s, e.payload.earliestChanged, e.payload.rows);
        return;
    }
    if (e.kind === 'publish.snapshot') {
        const s = this.#sessions.get(e.payload.sessionId);
        if (s === undefined) return;
        const record = e.payload.session;
        s.executionStatus = record.executionStatus;
        s.updatedAt = typeof record.updatedAt === 'string' ? record.updatedAt : s.updatedAt;
        const before = s.questions.map((q) => q.request_id).join(',');
        const asked = s.questions.map((q) => q.request_id);
        s.questions = record.pendingQuestions ?? [];
        if (s.holder !== null && before !== s.questions.map((q) => q.request_id).join(',')) {
          if (this.#deps.clientAnswersQuestions === true) this.#event(s, { kind: 'state', sessionId: s.sessionId, executionStatus: s.executionStatus, title: s.title, pendingQuestions: [...s.questions] });
          else for (const q of s.questions) if (!asked.includes(q.request_id)) this.#event(s, { kind: 'notice', sessionId: s.sessionId, text: 'The run asks a question; answer it at the Rotaris desktop.' });
        }
        const turn = s.turn;
        if (turn === null || turn.phase !== 'running') return;
        /*
         * A turn ends on its run's own `run.result` — teardown always writes one — and NOT on a snapshot's ended status:
         * the terminal write publishes the status first, and a result arriving after the next prompt's launch would end
         * the wrong turn. The one exception is a PARK the desktop resolved without relaunching (a plan-gate or message-limit
         * cancel at the desktop): a park has no result in flight, so its leaving for a resting status is the end.
         */
        const status = record.executionStatus;
        const park = status === 'awaiting_plan_decision' ? 'The run waits at the Rotaris desktop for a decision on its plan.' : status === 'paused_message_limit' ? 'The run paused at its message limit; continue or stop it at the Rotaris desktop, or cancel it here.' : null;
        if (park !== null) {
          if (turn.parked !== status) { turn.parked = status; this.#event(s, { kind: 'notice', sessionId: s.sessionId, text: park }); }
          return;
        }
        if (isBusy(status)) { turn.parked = null; return; }
        // A park the desktop CANCELLED rests at `paused` with nothing relaunched — the end. An approval or a continue
        // at the desktop writes `idle` first and relaunches, so `idle` proves nothing: the relaunched run's result ends it.
        if (turn.parked !== null && status === 'paused') this.#end(s, turn, 'cancelled', 'user_cancelled', null);
        return;
    }
    if (e.kind === 'run.result') {
        const s = this.#sessions.get(e.sessionId);
        if (s === undefined) return;
        const turn = s.turn;
        const { status, stop_reason: stopReason } = e.result;
        const end: AcpTurnEnd = stopReason === 'user_cancelled' || turn?.cancelRequested === true ? 'cancelled'
          : LIMIT_REASONS.has(stopReason) ? 'limit'
          : status === 'completed' && COMPLETED_REASONS.has(stopReason) ? 'completed'
          : status === 'completed' ? 'completed'
          : 'failed';
        const message = end === 'failed' ? (stopReason === 'application_shutdown' ? 'Rotaris is quitting; the session can be continued later' : e.result.error ?? (e.result.summary || `The run ended: ${stopReason}`)) : null;
        if (turn === null) { s.runActive = false; return; }
        if (turn.phase === 'launching') { turn.pending = { end, stopReason, message }; return; }
        this.#end(s, turn, end, stopReason, message);
        return;
    }
    if (e.kind === 'approval.present') {
        const s = this.#sessions.get(e.payload.session_id);
        if (s === undefined || s.holder === null) return;
        s.approvals.set(e.payload.request_id, e.payload.tool_name);
        this.#deps.log(`acp: approval ${e.payload.request_id} of session ${s.sessionId} (${e.payload.tool_name}) forwarded to its ACP client; the desktop presents it too`);
        this.#event(s, { kind: 'permission.request', sessionId: s.sessionId, approval: e.payload });
        return;
    }
    if (e.kind === 'approval.close') {
        for (const s of this.#sessions.values()) {
          if (!s.approvals.delete(e.requestId)) continue;
          if (s.holder !== null) this.#event(s, { kind: 'permission.withdrawn', sessionId: s.sessionId, requestId: e.requestId });
        }
    }
  }

  /** The run host ended (it is never forked again, ADR-0002): nothing it ran can still run, and every turn is lost. */
  runHostExited(): void {
    for (const s of this.#sessions.values()) {
      s.runActive = false;
      s.approvals.clear();
      s.turn = null;
      if (s.holder === null) continue;
      this.#event(s, { kind: 'session.lost', sessionId: s.sessionId, reason: 'The Rotaris run host ended; restart Rotaris to continue this session' });
      this.#connections.get(s.holder)?.sessions.delete(s.sessionId);
      s.holder = null;
    }
  }

  #end(s: AcpSession, turn: Turn, end: AcpTurnEnd, stopReason: string | null, message: string | null): void {
    if (s.turn !== turn) return;
    s.turn = null;
    s.runActive = false;
    const final = turn.cancelRequested ? 'cancelled' : end;
    this.#deps.log(`acp: session ${s.sessionId}'s turn ended: ${final}${stopReason === null ? '' : ` (${stopReason})`}`);
    if (s.holder !== null) this.#event(s, { kind: 'turn.ended', sessionId: s.sessionId, end: final, stopReason, message: final === 'failed' ? message : null });
  }

  #event(s: AcpSession, event: AcpLinkEvent): void {
    if (s.holder !== null) this.#deps.deliver(s.holder, { kind: 'event', event });
  }

  /** Rows to the holder, in frames under the budget; a row too long for one is cut, and says so. */
  #transcript(s: AcpSession, earliestChanged: number, rows: readonly TranscriptRow[]): void {
    let batch: TranscriptRow[] = [];
    let size = 0;
    const flush = (): void => {
      if (batch.length === 0) return;
      this.#event(s, { kind: 'transcript', sessionId: s.sessionId, earliestChanged: Math.min(earliestChanged, batch[0]!.index), replay: s.replaying, rows: batch });
      batch = [];
      size = 0;
    };
    for (const row of rows) {
      const bounded = boundRow(row);
      const n = JSON.stringify(bounded).length;
      if (size + n > FRAME_BUDGET) flush();
      batch.push(bounded);
      size += n;
    }
    flush();
  }
}

function cut(text: string | undefined): string | undefined {
  if (text === undefined || text.length <= ROW_TEXT_MAX) return text;
  return `${text.slice(0, ROW_TEXT_MAX)}\n[${text.length - ROW_TEXT_MAX} characters omitted]`;
}

function boundRow(row: TranscriptRow): TranscriptRow {
  if (row.body.length <= ROW_TEXT_MAX && (row.output?.length ?? 0) <= ROW_TEXT_MAX && (row.input?.length ?? 0) <= ROW_TEXT_MAX && (row.diff?.length ?? 0) <= ROW_TEXT_MAX) return row;
  const out: TranscriptRow = { ...row, body: cut(row.body)! };
  const output = cut(row.output);
  const input = cut(row.input);
  const diff = cut(row.diff);
  if (output !== undefined) out.output = output;
  if (input !== undefined) out.input = input;
  if (diff !== undefined) out.diff = diff;
  return out;
}
