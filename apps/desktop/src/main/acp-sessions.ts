import {
  ACP_MAX_SESSIONS, ACP_MODEL_CHOICES_MAX, CONTRACT_SCHEMA_VERSION, isBusy, PERMISSION_PRESETS, presetRank,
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
 *    created or attached, synchronously, before any await, and keeps it while a connection holds it OR its turn is open.
 *    A turn is the ONE thing that may follow a run this surface launched, and it closes only on a proof: the run's own
 *    `run.result`, a definite refusal of the launch (in time, or late), a park cancelled with nothing relaunched, and the
 *    run host's exit — never a clock, never an empty reading (`inbound-runs.ts` records why, ten rounds deep). A launch
 *    whose answer proves nothing answers the client's prompt with that, and its turn stays open, DETACHED, until a proof
 *    closes it; the session takes no other prompt meanwhile, so no result can be read as the wrong launch's.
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

/** Which run the choices are for: a new session's, under the profile it names (null: Standard; absent: the default), or a started one's. */
export type AcpChoicesAt = { readonly profileName?: string | null } | { readonly sessionId: string };

export interface AcpWorkspaceChoices {
  /** PD-CONFIG-021: the profile those choices are under, null for Standard, and the names a session may ask for. */
  readonly profileName?: string | null;
  readonly profiles?: readonly string[];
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
  readonly profileName?: string | null;
  readonly permissionMode: PermissionPreset | null;
  readonly entryModel: string | null;
  /** The run host's reply to this start, when it came after the bound (`SessionStartInput.onLateOutcome`). */
  readonly late: (reply: ProcessReply) => void;
}

export interface AcpSessionsDeps {
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
  readonly deliver: (connection: string, frame: AcpLinkDownFrame) => void;
  readonly drop: (connection: string, reason: string) => void;
  readonly openWorkspaces: () => readonly AcpOpenWorkspace[];
  readonly checkAttach: (root: string, path: string) => Promise<{ readonly ok: true; readonly path: string } | { readonly ok: false; readonly message: string }>;
  /** `refused`: the run profile cannot be used, in words for the client. */
  readonly choices: (root: string, at: AcpChoicesAt) => Promise<AcpWorkspaceChoices | { readonly refused: string } | null>;
  readonly start: (input: AcpStartInput) => Promise<CommandOutcome>;
  /** One run-host request, bounded by the caller; `late` receives the reply that came after the bound. */
  readonly runHost: (request: RunHostRequest, late?: (reply: ProcessReply) => void) => Promise<ProcessReply>;
  /** One act written to the session's timeline as a `notice` whose actor is `acp` (clause 9). */
  readonly audit: (workspaceId: string, sessionId: string, message: string, metadata: Record<string, unknown>) => void;
  readonly mintSessionId: () => string;
  readonly canonical: (path: string) => string;
}

interface Connection {
  readonly id: string;
  readonly client: AcpClientIdentity;
  readonly elicitation: boolean;
  readonly sessions: Set<string>;
  /** An attach waiting for capacity owns no slot yet, but session.close must still be able to cancel it. */
  readonly probing: Map<string, symbol>;
}

interface Turn {
  phase: 'launching' | 'running';
  /**
   * The launch (the start, or the follow-up) has been sent. Every earlier turn of the session closed on a proof, so a
   * result or a status main receives before this is not this surface's run (a desktop run of the same session, say).
   * Main's send time is not the host's: a desktop run of the same session whose end is still in flight when the host
   * takes the request cannot be told apart, for no reply or result names its run (ADR-0069 point 7's known limit).
   */
  sent: boolean;
  /**
   * The launch's answer proved nothing, and the client's prompt was answered with that: the turn holds the slot, silently,
   * until a proof closes it (point 2). It ends with a notice rather than `turn.ended`; the prompt was answered already.
   */
  detached: boolean;
  /**
   * The launch's own answer has come, in time or late: nothing more will come from the launch itself. For a detached
   * turn the run host's word that the session has no run, with no result and no park seen, is then a proof (`#probe`).
   */
  settled: boolean;
  /** The probe on its way, which every chance to ask (`#probe`) joins rather than repeats. */
  probing: Promise<void> | null;
  cancelRequested: boolean;
  /**
   * The stop on its way or sent: `cancel` (the desktop's Stop) or the park whose own cancel it was. The same stop is not
   * sent twice; a run that parks after its Stop is cancelled at its park.
   */
  stopSent: string | null;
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
  /** The run profile the session was opened with; its first prompt starts under it and it holds it from then on. */
  readonly profileName?: string | null;
  readonly profiles: readonly string[];
  holder: string | null;
  /** Whether the run host has (or may have) the session: its first prompt was handed to the start coordinator. */
  born: boolean;
  /** The open turn: the client's prompt, or a detached launch not yet proved ended (point 2). */
  turn: Turn | null;
  /** The particular load replaying history, not just its connection: a close and reload can reuse that connection. */
  replaying: symbol | null;
  ceiling: PermissionPreset;
  /**
   * What the client chose, kept as it chose it; null follows the workspace. The mode in force is the choice held under
   * the ceiling read for that run, so a ceiling lowered and raised again gives back the client's choice, never more.
   */
  chosenMode: PermissionPreset | null;
  chosenModel: string | null;
  /** In force for the next run: derived from the choice and the last reading of the workspace. */
  mode: PermissionPreset;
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

/** What the client is told of a park the run waits in at the desktop, or null for a status that is not one. */
const parkNotice = (status: string): string | null => (status === 'awaiting_plan_decision'
  ? 'The run waits at the Rotaris desktop for a decision on its plan.'
  : status === 'paused_message_limit' ? 'The run paused at its message limit; continue or stop it at the Rotaris desktop, or cancel it here.' : null);

const who = (c: AcpClientIdentity): string => (c === null ? 'an unnamed ACP client' : `${c.title ?? c.name} ${c.version}`);

/** A refusal the coordinator states: thrown inside a handler, answered as the request's `refused` reply. */
class Refusal extends Error {
  constructor(readonly code: AcpRefusalCode, message: string) {
    super(message);
  }
}

/** The configured models a client may choose from, inside the link's bound; the session's own model is always among them. */
function modelChoices(models: readonly string[], current: string | null): string[] {
  if (models.length <= ACP_MODEL_CHOICES_MAX) return [...models];
  const kept = models.slice(0, ACP_MODEL_CHOICES_MAX);
  if (current !== null && models.includes(current) && !kept.includes(current)) kept[kept.length - 1] = current;
  return kept;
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
    for (const s of this.#sessions.values()) if (s.holder !== null || s.turn !== null) n += 1;
    return n;
  }

  opened(connection: string, client: AcpClientIdentity, elicitation: boolean): void {
    if (!this.#enabled) { this.#deps.drop(connection, 'ACP is switched off'); return; }
    this.#connections.set(connection, { id: connection, client, elicitation, sessions: new Set(), probing: new Map() });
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
      s.replaying = null;
      s.approvals.clear();
      if (s.turn !== null) void this.#probe(s, s.turn);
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
      case 'session.new': return this.#new(c, r.cwd, r.goal, r.profileName);
      case 'session.attach': return this.#attach(c, r.sessionId, r.cwd, r.replay);
      case 'session.prompt': return this.#prompt(c, this.#held(c, r.sessionId), r.prompt, after);
      case 'session.cancel': return this.#cancel(c, this.#held(c, r.sessionId));
      case 'session.close': {
        // PD-MCP-006 clause 9: cancelling an attach that waits for capacity is an act too. The id is named only once the
        // delete proved it this connection's own pending attach, whose id `#attach` found among this surface's sessions.
        if (c.probing.delete(r.sessionId)) {
          this.#deps.log(`acp: the pending attach of session ${r.sessionId} was closed by ${who(c.client)}`);
          return { kind: 'ok' };
        }
        const s = this.#held(c, r.sessionId);
        // The hold is given up FIRST, before any wait: another connection may load the session during the cancel below,
        // and nothing after that wait may touch its hold. The bridge has answered its own open prompt already.
        s.holder = null;
        s.replaying = null;
        s.approvals.clear();
        c.sessions.delete(s.sessionId);
        this.#deps.log(`acp: session ${s.sessionId} closed by ${who(c.client)}`);
        const turn = s.turn;
        if (turn !== null && !turn.cancelRequested) await this.#cancel(c, s).catch(() => undefined);
        // A detached turn no prompt will ask after again is asked after now (point 2).
        if (turn !== null) void this.#probe(s, turn);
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
        s.chosenMode = r.mode;
        s.mode = r.mode;
        this.#deps.log(`acp: session ${s.sessionId} set to mode ${r.mode} by ${who(c.client)}`);
        return { kind: 'session.ready', session: this.#view(s, 0) };
      }
      case 'session.setModel': {
        const s = this.#held(c, r.sessionId);
        if (!s.models.includes(r.model)) throw new Refusal('invalid', `The model ${r.model} is not one this workspace configures`);
        s.chosenModel = r.model;
        s.model = r.model;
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
        if (!c.elicitation) throw new Refusal('refused', 'A run\'s questions are answered at the Rotaris desktop');
        if (!s.questions.some((q) => q.request_id === r.requestId)) throw new Refusal('not-found', `No question ${r.requestId} waits in this session`);
        const done = r.kind === 'question.answer'
          ? await this.#control(s, 'answerQuestion', { requestId: r.requestId, selected: r.selected, freeform: r.freeform })
          : await this.#control(s, 'cancelQuestions', { requestId: r.requestId });
        if (!done) throw new Refusal('refused', `The question ${r.requestId} was already answered or withdrawn`);
        this.#deps.audit(s.workspaceId, s.sessionId, `Question ${r.kind === 'question.answer' ? 'answered' : 'declined'} over ACP by ${who(c.client)}`, { actor: 'acp', client: c.client, requestId: r.requestId });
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
      ...(s.profileName === undefined ? {} : { profileName: s.profileName, availableProfiles: [...s.profiles] }), sessionId: s.sessionId, cwd: s.cwd, workspaceRoot: s.workspaceRoot, title: s.title,
      mode: { current: s.mode, available: PERMISSION_PRESETS.filter((p) => presetRank(p) <= presetRank(s.ceiling)) },
      model: { current: s.model, available: modelChoices(s.models, s.model) },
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

  async #new(c: Connection, rawCwd: string, goal: string | null, requested?: string | null): Promise<AcpLinkReply> {
    // At the cap, a detached turn the run host can prove ran nothing gives its slot back first (point 2).
    if (this.#active() >= ACP_MAX_SESSIONS) await this.#probeAll();
    // The probe was a wait: a connection that went, or a switch turned off, during it takes nothing.
    if (!this.#current(c)) throw new Refusal('unavailable', 'The connection ended before the session was opened');
    // Point 2: the slot is taken synchronously, after the last await before it, so two requests cannot both take the last one.
    if (this.#active() >= ACP_MAX_SESSIONS) throw new Refusal('limit', `Four ACP sessions are active; close one, or wait for one to end, before opening another (PD-MCP-006)`);
    this.#reserving += 1;
    try {
      const cwd = this.#deps.canonical(rawCwd);
      const { workspace, attach } = await this.#place(cwd);
      const choices = await this.#deps.choices(workspace.root, requested === undefined ? {} : { profileName: requested });
      if (choices !== null && 'refused' in choices) throw new Refusal('refused', choices.refused);
      if (choices === null) throw new Refusal('refused', `The configuration of ${workspace.root} could not be read`);
      // The connection may have gone, or ACP been switched off, while the directory was checked: then nothing is registered.
      if (this.#connections.get(c.id) !== c || !this.#enabled) throw new Refusal('unavailable', 'The connection ended while the session was being opened');
      const sessionId = this.#deps.mintSessionId();
      const s: AcpSession = {
        sessionId, workspaceId: workspace.workspaceId, workspaceRoot: workspace.root, wcId: workspace.wcId, cwd, attach, goal, ...(choices.profileName === undefined ? {} : { profileName: choices.profileName }), profiles: choices.profiles ?? [],
        holder: c.id, born: false, turn: null, replaying: null,
        ceiling: choices.permissionMode, chosenMode: null, chosenModel: null, mode: choices.permissionMode, configuredModel: choices.model, model: choices.model, models: choices.models,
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
    if (s.holder === c.id || c.probing.has(sessionId)) throw new Refusal('invalid', `Session ${sessionId} is already held or being taken by this connection`);
    if (this.#deps.canonical(rawCwd) !== s.cwd) throw new Refusal('invalid', `Session ${sessionId} works in ${s.cwd}`);
    const attempt = Symbol(sessionId);
    if (this.#active() >= ACP_MAX_SESSIONS) {
      // PD-MCP-006: the bridge can close this attempt before there is a hold. Never erase a replacement's claim.
      c.probing.set(sessionId, attempt);
      try {
        await this.#probeAll();
        if (!this.#current(c) || c.probing.get(sessionId) !== attempt) throw new Refusal('unavailable', 'The connection or attach ended before the session was taken');
        if (s.holder !== null) throw new Refusal('not-found', `No ACP session ${sessionId} can be reached from this connection`);
      } finally {
        if (c.probing.get(sessionId) === attempt) c.probing.delete(sessionId);
      }
    }
    if (s.turn === null && this.#active() >= ACP_MAX_SESSIONS) throw new Refusal('limit', 'Four ACP sessions are active; close one, or wait for one to end, before taking another (PD-MCP-006)');
    if (!this.#deps.openWorkspaces().some((w) => w.workspaceId === s.workspaceId)) throw new Refusal('refused', `The workspace ${s.workspaceRoot} is no longer open in Rotaris`);
    s.holder = c.id;
    c.sessions.add(sessionId);
    let knownRows = s.lastRow + 1;
    if (replay && s.born) {
      // `session.load`: the rows are republished as events ahead of the run host's reply, on one ordered port; while
      // `replaying` they reach this holder marked as a replay.
      s.replaying = attempt;
      const checkLoad = (): void => {
        if (!this.#current(c) || s.holder !== c.id || s.replaying !== attempt) throw new Refusal('unavailable', 'The connection or load ended while the session was being loaded');
      };
      try {
        const live = await this.#deps.runHost({ kind: 'session.resume', workspaceId: s.workspaceId, sessionId });
        checkLoad();
        if (live.kind === 'refused' && live.code !== 'session.run-active') throw new Refusal('refused', `The session could not be loaded: ${live.headline}`);
        const attached = await this.#deps.runHost({ kind: 'session.attach', sessionId });
        checkLoad();
        if (attached.kind === 'refused') throw new Refusal('refused', `The session could not be loaded: ${attached.headline}`);
      } catch (cause) {
        if (s.replaying === attempt) {
          s.holder = null;
          s.approvals.clear();
          c.sessions.delete(sessionId);
        }
        throw cause;
      } finally {
        if (s.replaying === attempt) s.replaying = null;
      }
      knownRows = 0;
    }
    if (s.questions.length > 0) this.#sendQuestions(s, []);
    this.#deps.log(`acp: session ${sessionId} ${replay ? 'loaded' : 'resumed'} by ${who(c.client)}`);
    if (s.born) this.#deps.audit(s.workspaceId, sessionId, `${replay ? 'Loaded' : 'Resumed'} over ACP by ${who(c.client)}`, { actor: 'acp', client: c.client, connection: c.id });
    return { kind: 'session.ready', session: this.#view(s, knownRows) };
  }

  async #prompt(c: Connection, s: AcpSession, prompt: string, after: (() => void)[]): Promise<AcpLinkReply> {
    // A detached turn whose launch has answered is asked after once: the run host may prove it never ran.
    if (s.turn !== null && s.turn.detached && s.turn.settled) {
      await this.#probe(s, s.turn);
      // The probe was a wait: the hold, the connection or the switch may have changed during it.
      if (!this.#current(c) || s.holder !== c.id) throw new Refusal('unavailable', 'The connection ended before the prompt was taken');
    }
    if (s.turn !== null) {
      throw new Refusal('busy', s.turn.detached
        ? 'The run of an earlier prompt was not confirmed to have ended; this session takes a prompt once it has (or close the session to stop it)'
        : 'A prompt turn is already running in this session');
    }
    // Clause 4: every prompt, not only the first, needs the workspace still open at the desktop.
    if (!this.#deps.openWorkspaces().some((w) => w.workspaceId === s.workspaceId)) throw new Refusal('refused', `The workspace ${s.workspaceRoot} is no longer open in Rotaris`);
    const turn: Turn = { phase: 'launching', sent: false, detached: false, settled: false, probing: null, cancelRequested: false, stopSent: null, pending: null, parked: null };
    s.turn = turn;
    s.title ??= prompt.slice(0, 80);
    // Clause 8: the ceiling and the configured models are read again for every run, so a workspace whose mode was
    // lowered since the session opened is never exceeded, and a model it no longer configures is not asked for.
    // PD-CONFIG-021 clause 2: a started session is asked about by its id, since it holds its profile whatever the catalog says
    // now. A profile that can no longer be used is refused by the start itself, in its own words.
    const at: AcpChoicesAt = s.born && s.profileName ? { sessionId: s.sessionId } : s.profileName === undefined ? {} : { profileName: s.profileName };
    const read = await this.#deps.choices(s.workspaceRoot, at).catch(() => null);
    const fresh = read === null || 'refused' in read ? null : read;
    if (fresh !== null) {
      s.ceiling = fresh.permissionMode;
      s.configuredModel = fresh.model;
      s.models = fresh.models;
    }
    s.mode = s.chosenMode === null || presetRank(s.chosenMode) > presetRank(s.ceiling) ? s.ceiling : s.chosenMode;
    s.model = s.chosenModel !== null && s.models.includes(s.chosenModel) ? s.chosenModel : s.configuredModel;
    // When the workspace cannot be read, the client's own mode still goes (the engine holds it under the configured
    // mode, so it can only narrow); a model goes only when it is known to be configured.
    const permissionMode = fresh === null ? s.chosenMode : s.mode === s.ceiling ? null : s.mode;
    const entryModel = fresh === null || s.model === s.configuredModel ? null : s.model;
    // The read was a wait: the run host, the connection, the switch, the hold or the client's mind may have changed.
    if (!this.#stillWanted(c, s, turn)) return this.#notWanted(s, turn);
    if (!s.born) {
      s.born = true;
      turn.sent = true;
      let outcome: CommandOutcome;
      try {
        outcome = await this.#deps.start({
          workspaceId: s.workspaceId, workspaceRoot: s.workspaceRoot, wcId: s.wcId, sessionId: s.sessionId, prompt, attach: s.attach, goal: s.goal, ...(s.profileName === undefined ? {} : { profileName: s.profileName }), permissionMode, entryModel,
          late: (reply) => {
            if (reply.kind === 'refused' && isDefiniteStartRefusal(reply.code)) { this.#lateRefusal(s, turn, `The session could not be started: ${reply.headline}`, true); return; }
            if (reply.kind === 'session.started') this.#deps.audit(s.workspaceId, s.sessionId, `Started over ACP by ${who(c.client)}${chosen(permissionMode, entryModel)}, confirmed after its bound`, { actor: 'acp', client: c.client, connection: c.id, cwd: s.cwd, permissionMode, entryModel });
            this.#settle(s, turn);
          },
        });
      } catch (cause) {
        // A throw may come after the run started (`session-start.ts`): not a proof that no run exists.
        outcome = { ok: false, code: 'request.failed', headline: 'The session could not be started', detail: cause instanceof Error ? cause.message : String(cause) };
      }
      if (!outcome.ok) {
        const message = `${outcome.headline}${outcome.detail === undefined ? '' : `: ${outcome.detail}`}`;
        if (isDefiniteStartRefusal(outcome.code)) return this.#launchFailed(s, turn, message, () => { s.born = false; });
        return turn.pending !== null ? this.#launched(s, turn, after) : this.#detach(s, turn, message, outcome.code !== 'run-host.unreachable');
      }
      this.#deps.audit(s.workspaceId, s.sessionId, `Started over ACP by ${who(c.client)}${chosen(permissionMode, entryModel)}`, { actor: 'acp', client: c.client, connection: c.id, cwd: s.cwd, permissionMode, entryModel });
      this.#deps.log(`acp: session ${s.sessionId} started by ${who(c.client)}`);
      return this.#launched(s, turn, after);
    }
    const followUp: RunHostRequest = { kind: 'session.prompt', sessionId: s.sessionId, prompt, ...(permissionMode === null ? {} : { permissionMode }), ...(entryModel === null ? {} : { entryModel }) };
    // A follow-up's answer after its bound is still the proof it is: a definite refusal closes the turn it detached.
    const late = (reply: ProcessReply): void => {
      if (reply.kind === 'refused' && isDefiniteFollowUpRefusal(reply.code)) this.#lateRefusal(s, turn, `The prompt could not be continued: ${reply.headline}`, false);
      else this.#settle(s, turn);
    };
    turn.sent = true;
    let r = await this.#deps.runHost(followUp, late);
    if (r.kind === 'refused' && r.code === 'session.not-live' && s.turn === turn) {
      // `not-live` proves the first send launched nothing, so what was seen since is not this launch's; resuming launches
      // nothing either, and the prompt is sent again only once the session is live.
      turn.sent = false;
      turn.pending = null;
      turn.parked = null;
      const resumed = await this.#deps.runHost({ kind: 'session.resume', workspaceId: s.workspaceId, sessionId: s.sessionId });
      if (s.turn === turn && (resumed.kind === 'session.resumed' || (resumed.kind === 'refused' && resumed.code === 'session.run-active'))) {
        // The resume was a wait too: nothing is launched for a connection, a switch or a mind that changed during it.
        if (!this.#stillWanted(c, s, turn)) return this.#notWanted(s, turn);
        turn.sent = true;
        r = await this.#deps.runHost(followUp, late);
      }
    }
    if (r.kind === 'refused') {
      if (r.code === 'session.run-active') return this.#launchFailed(s, turn, 'A run is already active in this session (started at the desktop)', null, 'busy');
      const message = `${r.headline}${r.detail === undefined ? '' : `: ${r.detail}`}`;
      if (isDefiniteFollowUpRefusal(r.code)) return this.#launchFailed(s, turn, message, null);
      // A result already received is the proof the run ran: no earlier launch of this surface can have sent it.
      return turn.pending !== null ? this.#launched(s, turn, after) : this.#detach(s, turn, message, r.code !== 'run-host.unreachable');
    }
    if (r.kind !== 'ack') return turn.pending !== null ? this.#launched(s, turn, after) : this.#detach(s, turn, `unexpected reply ${r.kind}`, true);
    s.born = true;
    this.#deps.log(`acp: session ${s.sessionId} prompted by ${who(c.client)}`);
    if (permissionMode !== null || entryModel !== null) this.#deps.audit(s.workspaceId, s.sessionId, `Prompted over ACP by ${who(c.client)}${chosen(permissionMode, entryModel)}`, { actor: 'acp', client: c.client, connection: c.id, permissionMode, entryModel });
    return this.#launched(s, turn, after);
  }

  /** Whether the launch is still wanted after a wait: the turn open, the connection there, ACP on, the hold kept, no cancel. */
  #stillWanted(c: Connection, s: AcpSession, turn: Turn): boolean {
    return s.turn === turn && this.#current(c) && s.holder === c.id && !turn.cancelRequested;
  }

  /** Whether the connection is still the one open under its id, with ACP on: asked after every wait before acting for it. */
  #current(c: Connection): boolean {
    return this.#connections.get(c.id) === c && this.#enabled;
  }

  /** Nothing was launched for a launch no longer wanted: a definite end of the attempt. */
  #notWanted(s: AcpSession, turn: Turn): never {
    return this.#launchFailed(s, turn, turn.cancelRequested ? 'The prompt was cancelled before its run started' : 'The connection ended before the run started', null, turn.cancelRequested ? 'refused' : 'unavailable');
  }

  #launched(s: AcpSession, turn: Turn, after: (() => void)[]): AcpLinkReply {
    if (s.turn === turn) turn.phase = 'running';
    // What came before the reply is applied after it: the bridge reads the start first.
    after.push(() => {
      if (s.turn !== turn) return;
      const pending = turn.pending;
      if (pending !== null) { this.#end(s, turn, pending.end, pending.stopReason, pending.message); return; }
      // A park this run took while its launch was being confirmed is said now that the client knows the turn started.
      const park = turn.parked === null ? null : parkNotice(turn.parked);
      if (park !== null) this.#event(s, { kind: 'notice', sessionId: s.sessionId, text: park });
      // A cancel asked for while the run was being launched reached no run: it is sent now that one exists.
      if (turn.cancelRequested) void this.#stopRun(s, turn, true);
    });
    return { kind: 'turn.started', sessionId: s.sessionId };
  }

  /**
   * A DEFINITE refusal of the launch: no run of it exists, so the turn closes and its slot is free. When the turn was
   * closed already (the run host's exit, a late refusal), nothing is undone a second time.
   */
  #launchFailed(s: AcpSession, turn: Turn, message: string, undo: (() => void) | null, code: AcpRefusalCode = 'refused'): never {
    if (s.turn === turn) {
      s.turn = null;
      undo?.();
    }
    throw new Refusal(code, message);
  }

  /**
   * A launch whose answer proves nothing (point 2): the run may exist. The client's prompt is answered with that, and the
   * turn stays open, detached, holding the slot until a proof closes it; a cancel already asked for is sent to the run
   * the moment it shows.
   */
  #detach(s: AcpSession, turn: Turn, message: string, settled: boolean): never {
    if (s.turn === turn) {
      turn.phase = 'running';
      turn.detached = true;
      this.#deps.log(`acp: session ${s.sessionId}'s launch was not confirmed (${message}); its turn holds the slot until the run's end is proved`, 'warn');
      if (settled) this.#settle(s, turn);
    }
    throw new Refusal('unavailable', `${message} (the run may still start; the session takes its next prompt once that run has ended)`);
  }

  /** The run host refused the launch after its bound, definitely: no run of it exists, and the turn it detached closes. */
  #lateRefusal(s: AcpSession, turn: Turn, message: string, start: boolean): void {
    if (s.turn !== turn) return;
    if (start) s.born = false;
    this.#deps.log(`acp: session ${s.sessionId}'s launch was refused after its bound; its slot is free`);
    this.#end(s, turn, 'failed', null, message);
  }

  /** The detached launch has answered, in time or late: nothing more comes from it, so the run host is asked at once. */
  #settle(s: AcpSession, turn: Turn): void {
    if (s.turn !== turn || !turn.detached) return;
    turn.settled = true;
    void this.#probe(s, turn);
  }

  /**
   * A detached turn whose launch has answered: the run host is asked whether the session has a run. `session.resumed`
   * says none is active, and a run that ended posted its `run.result` ahead of this reply on the same ordered port, so a
   * turn still open, with no park seen, never had a run; `session.no-session` says the session was never recorded.
   * Either closes the turn. Anything else proves nothing, and the turn stays until the next chance to ask — its settling,
   * a prompt, a close, its connection's end, or a request that meets the cap. A probe on its way is joined, not repeated.
   */
  #probe(s: AcpSession, turn: Turn): Promise<void> {
    if (s.turn !== turn || !turn.detached || !turn.settled) return Promise.resolve();
    turn.probing ??= this.#ask(s, turn).finally(() => { turn.probing = null; });
    return turn.probing;
  }

  async #ask(s: AcpSession, turn: Turn): Promise<void> {
    const r = await this.#deps.runHost({ kind: 'session.resume', workspaceId: s.workspaceId, sessionId: s.sessionId }).catch(() => null);
    if (r === null || s.turn !== turn || turn.parked !== null) return;
    const never = r.kind === 'refused' && r.code === 'session.no-session';
    if (r.kind !== 'session.resumed' && !never) return;
    if (never) s.born = false;
    s.turn = null;
    this.#deps.log(`acp: session ${s.sessionId}: the run host holds no run of its unconfirmed launch; its slot is free`);
    this.#event(s, { kind: 'notice', sessionId: s.sessionId, text: 'Rotaris holds no run of the earlier prompt; this session takes a new prompt.' });
  }

  /** Every detached turn that may be asked after, asked at once. */
  async #probeAll(): Promise<void> {
    await Promise.all([...this.#sessions.values()].map((x) => (x.turn === null ? Promise.resolve() : this.#probe(x, x.turn))));
  }

  async #cancel(c: Connection, s: AcpSession): Promise<AcpLinkReply> {
    const turn = s.turn;
    if (turn === null) return { kind: 'ok' };
    turn.cancelRequested = true;
    this.#deps.log(`acp: session ${s.sessionId} cancelled by ${who(c.client)}`);
    // While the launch is being confirmed there is no run to stop yet: `#launched` sends the stop once there is.
    if (turn.phase === 'launching') return { kind: 'ok' };
    // A detached turn's run may not exist yet: a stop that reaches nothing is sent again when the run shows (`observe`).
    await this.#stopRun(s, turn, !turn.detached);
    return { kind: 'ok' };
  }

  /**
   * The desktop's way of stopping the run in the state it is in: its park's own cancel, else its Stop. Sent once; when
   * the run is not `known` to exist and the stop reached nothing, it may be sent again once the run shows.
   */
  async #stopRun(s: AcpSession, turn: Turn, known: boolean): Promise<void> {
    const kind = parkNotice(s.executionStatus) === null ? 'cancel' : s.executionStatus;
    if (turn.stopSent === kind) return;
    turn.stopSent = kind;
    let reached = false;
    try {
      if (s.executionStatus === 'paused_message_limit') {
        const r = await this.#deps.runHost({ kind: 'session.continue', sessionId: s.sessionId, action: 'cancel' });
        reached = r.kind === 'session.continued';
        // The desktop's own cancel at the message limit launches nothing and writes no result: that IS the proof of the end.
        if (r.kind === 'session.continued' && !r.resumed) this.#end(s, turn, 'cancelled', 'user_cancelled', null);
        return;
      }
      if (s.executionStatus === 'awaiting_plan_decision') {
        const r = await this.#deps.runHost({ kind: 'session.planDecision', sessionId: s.sessionId, decision: 'cancel' });
        reached = r.kind === 'session.planResolved';
        // A plan cancelled at its gate relaunches nothing and writes no result: that is the proof of the end.
        if (r.kind === 'session.planResolved' && !r.relaunched) this.#end(s, turn, 'cancelled', 'user_cancelled', null);
        return;
      }
      reached = await this.#control(s, 'cancel', {});
      if (!reached) this.#deps.log(`acp: the cancel of session ${s.sessionId} was not accepted; ${known ? 'the run\'s end answers the prompt' : 'it is sent again when the run shows'}`, 'warn');
    } finally {
      if (!reached && !known && turn.stopSent === kind) turn.stopSent = null;
    }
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
        const previous = s.questions;
        s.questions = record.pendingQuestions ?? [];
        if (previous.length !== s.questions.length || previous.some((q, i) => q.request_id !== s.questions[i]?.request_id)) {
          this.#sendQuestions(s, previous);
        }
        const turn = s.turn;
        // Only what the run host published after this turn's launch was sent can be its run's (`Turn.sent`).
        if (turn === null || !turn.sent) return;
        /*
         * A turn ends on its run's own `run.result` — teardown always writes one — and NOT on a snapshot's ended status:
         * the terminal write publishes the status first. The one exception is a PARK the desktop resolved without
         * relaunching (a plan-gate or message-limit cancel at the desktop): a park has no result in flight, so its leaving
         * for a resting status is the end. A park met while the launch is being confirmed is followed the same way, and
         * said, or ended, once the launch is (`#launched`).
         */
        const status = record.executionStatus;
        const running = turn.phase === 'running';
        const park = parkNotice(status);
        if (park !== null) {
          if (turn.parked !== status) { turn.parked = status; if (running) this.#event(s, { kind: 'notice', sessionId: s.sessionId, text: park }); }
          // A cancel that reached no run (a detached launch) is sent the moment the run shows, here as the park's own.
          if (running && turn.cancelRequested) void this.#stopRun(s, turn, true);
          return;
        }
        if (isBusy(status)) {
          turn.parked = null;
          if (running && turn.cancelRequested) void this.#stopRun(s, turn, true);
          return;
        }
        // A park the desktop CANCELLED rests at `paused` with nothing relaunched — the end. An approval or a continue
        // at the desktop writes `idle` first and relaunches, so `idle` proves nothing: the relaunched run's result ends it.
        if (turn.parked !== null && status === 'paused') {
          if (running) this.#end(s, turn, 'cancelled', 'user_cancelled', null);
          else turn.pending ??= { end: 'cancelled', stopReason: 'user_cancelled', message: null };
        }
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
        // Every earlier turn closed on a proof, so a result before this turn's launch was sent is another run's.
        if (turn === null || !turn.sent) return;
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
      s.approvals.clear();
      s.questions = [];
      s.turn = null;
      if (s.holder === null) continue;
      this.#event(s, { kind: 'session.lost', sessionId: s.sessionId, reason: 'The Rotaris run host ended; restart Rotaris to continue this session' });
      this.#connections.get(s.holder)?.sessions.delete(s.sessionId);
      s.holder = null;
      s.replaying = null;
    }
  }

  #end(s: AcpSession, turn: Turn, end: AcpTurnEnd, stopReason: string | null, message: string | null): void {
    if (s.turn !== turn) return;
    s.turn = null;
    if (s.questions.length > 0) {
      const previous = s.questions;
      s.questions = [];
      this.#sendQuestions(s, previous);
    }
    const final = turn.cancelRequested ? 'cancelled' : end;
    this.#deps.log(`acp: session ${s.sessionId}'s ${turn.detached ? 'detached ' : ''}turn ended: ${final}${stopReason === null ? '' : ` (${stopReason})`}`);
    // A detached turn's prompt was answered already: the client is told the session takes a prompt again.
    if (turn.detached) this.#event(s, { kind: 'notice', sessionId: s.sessionId, text: `The run of the earlier prompt ended (${final}); this session takes a new prompt.` });
    else this.#event(s, { kind: 'turn.ended', sessionId: s.sessionId, end: final, stopReason, message: final === 'failed' ? message : null });
  }

  // PD-MCP-006 revision 2: the current holder alone negotiates forms, including after a reconnect.
  #sendQuestions(s: AcpSession, previous: readonly QuestionPrompt[]): void {
    if (s.holder === null) return;
    if (this.#connections.get(s.holder)?.elicitation) {
      this.#event(s, { kind: 'state', sessionId: s.sessionId, executionStatus: s.executionStatus, title: s.title, pendingQuestions: [...s.questions] });
    } else {
      for (const q of s.questions) {
        if (!previous.some((p) => p.request_id === q.request_id)) this.#event(s, { kind: 'notice', sessionId: s.sessionId, text: 'The run asks a question; answer it at the Rotaris desktop.' });
      }
    }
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
      this.#event(s, { kind: 'transcript', sessionId: s.sessionId, earliestChanged: Math.min(earliestChanged, batch[0]!.index), replay: s.replaying !== null, rows: batch });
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
