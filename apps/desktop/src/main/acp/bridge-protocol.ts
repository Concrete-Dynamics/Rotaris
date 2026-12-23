import {
  FREE_TEXT_MAX, ACP_ERROR, ACP_PROTOCOL_VERSION, ACP_ROTARIS_ERROR, AcpCancelParamsSchema, AcpCloseSessionParamsSchema, AcpElicitationResponseSchema,
  AcpInitializeParamsSchema, AcpJsonRpcMessageSchema, AcpListSessionsParamsSchema, AcpLoadSessionParamsSchema, AcpNewSessionParamsSchema,
  AcpPermissionResponseSchema, AcpPromptParamsSchema, AcpSetConfigOptionParamsSchema, AcpSetModeParamsSchema, GOAL_MAX, PERMISSION_PRESETS,
  promptText, type AcpClientIdentity, type AcpContentBlock, type AcpJsonRpcId, type AcpLinkEvent, type AcpLinkReply, type AcpLinkRequest,
  type AcpRefusalCode, type AcpSessionView, type PermissionPreset, type QuestionPrompt,
} from '@rotaris/contracts';
import { answersFromElicitation, elicitationFor, optionFromPermissionResponse, permissionRequestFor, RowTracker, stopReasonFor } from './translate.js';

/**
 * THE BRIDGE'S PROTOCOL ENGINE (PD-MCP-006; ADR-0069 points 2, 9, 10, 11 and 14). ACP v1 as the client sees it, over
 * two ports: `write` (one JSON-RPC message, serialized; the runtime adds the newline and owns stdout) and the link to
 * the running instance. It holds the connection's ACP state — whether `initialize` ran, which sessions this connection
 * holds, the one open prompt per session, the requests it sent the client — and decides nothing about a session: every
 * act is a link request main answers. Pure over its ports, so the whole protocol is driven in a test with no process.
 */

export interface BridgeLinkHandle {
  readonly request: (request: AcpLinkRequest) => Promise<AcpLinkReply>;
  readonly close: () => void;
}

export type BridgeConnect = (
  hello: { readonly client: AcpClientIdentity; readonly elicitation: boolean },
  onEvent: (event: AcpLinkEvent) => void,
) => Promise<{ readonly ok: true; readonly maxSessions: number; readonly link: BridgeLinkHandle } | { readonly ok: false; readonly code: AcpRefusalCode; readonly message: string }>;

export interface BridgeProtocolDeps {
  readonly write: (line: string) => void;
  readonly connect: BridgeConnect;
  /** Launch-time instructions from the framework, held only by this bridge. */
  readonly rules?: string | undefined;
  /** The product's version, stated as `agentInfo.version`. */
  readonly agentVersion: string;
  /** Diagnostics: the runtime writes them to stderr, never stdout. */
  readonly log: (message: string) => void;
}

/** The longest tool output, in characters, one update carries. */
const MAX_TOOL_TEXT = 64 * 1024;

const MODE_NAMES: Readonly<Record<PermissionPreset, string>> = { restricted: 'Restricted', ask: 'Ask', autonomous: 'Autonomous' };

interface OpenPrompt { readonly id: AcpJsonRpcId; cancelled: boolean }

interface Held {
  readonly sessionId: string;
  readonly tracker: RowTracker;
  knownRows: number;
  prompt: OpenPrompt | null;
  /** Approval request id → the id of the `session/request_permission` this bridge sent. */
  readonly permissions: Map<string, string>;
  /** Question request id → the open form's id, or null if the client cancelled it (PD-MCP-006 §7). */
  readonly questions: Map<string, string | null>;
  view: AcpSessionView | null;
}

type Outbound =
  | { readonly kind: 'permission'; readonly sessionId: string; readonly requestId: string }
  | { readonly kind: 'question'; readonly sessionId: string; readonly prompt: QuestionPrompt };

/** A JSON-RPC error the bridge answers with: thrown inside a handler, written as the request's error. */
class RpcError extends Error {
  constructor(readonly code: number, message: string, readonly data?: unknown) {
    super(message);
  }
}

function refusalError(code: AcpRefusalCode, message: string, sessionId?: string): RpcError {
  switch (code) {
    case 'not-found': return new RpcError(ACP_ERROR.resourceNotFound, message, sessionId === undefined ? { reason: code } : { reason: code, sessionId });
    case 'invalid': return new RpcError(ACP_ERROR.invalidParams, message, { reason: code });
    case 'limit': return new RpcError(ACP_ROTARIS_ERROR.limit, message, { reason: code });
    case 'refused': return new RpcError(ACP_ROTARIS_ERROR.refused, message, { reason: code });
    case 'unavailable': return new RpcError(ACP_ROTARIS_ERROR.unavailable, message, { reason: code });
    case 'busy': return new RpcError(ACP_ROTARIS_ERROR.busy, message, { reason: code });
  }
}

const notHeld = (sessionId: string): RpcError => new RpcError(ACP_ERROR.resourceNotFound, `No session ${sessionId} is held by this connection`, { reason: 'not-found', sessionId });

export class BridgeProtocol {
  readonly #deps: BridgeProtocolDeps;
  #state: 'fresh' | 'initializing' | 'ready' | 'down' = 'fresh';
  #downReason = 'the running Rotaris cannot be reached';
  #ended = false;
  #elicitation = false;
  #link: BridgeLinkHandle | null = null;
  readonly #held = new Map<string, Held>();
  readonly #outbound = new Map<string, Outbound>();
  #nextOutbound = 1;

  constructor(deps: BridgeProtocolDeps) {
    this.#deps = deps;
  }

  /** One line the client wrote. */
  onLine(line: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(line) as unknown;
    } catch {
      this.#error(null, new RpcError(ACP_ERROR.parse, 'Parse error: the message is not JSON'));
      return;
    }
    const parsed = AcpJsonRpcMessageSchema.safeParse(raw);
    if (!parsed.success) {
      const id = raw !== null && typeof raw === 'object' && !Array.isArray(raw) && 'id' in raw ? (raw).id : null;
      this.#error(typeof id === 'string' || typeof id === 'number' ? id : null, new RpcError(ACP_ERROR.invalidRequest, 'Invalid request: not a JSON-RPC 2.0 message'));
      return;
    }
    const m = parsed.data as Record<string, unknown>;
    if ('method' in m && 'id' in m) void this.#request(m['id'] as AcpJsonRpcId, m['method'] as string, m['params']);
    else if ('method' in m) this.#notification(m['method'] as string, m['params']);
    else this.#response(m['id'] as AcpJsonRpcId, 'result' in m ? { result: m['result'] } : { error: m['error'] });
  }

  /** A line longer than the bound (ADR-0069 point 14): answered as an invalid request, and the connection goes on. */
  onOversize(bytes: number): void {
    this.#error(null, new RpcError(ACP_ERROR.invalidRequest, `Invalid request: the message is longer than the ${Math.floor(bytes / 1024)} KiB this agent reads`));
  }

  /** The instance ended the link: every open prompt is answered with the reason, and every later request is refused. */
  onLinkClosed(reason: string): void {
    if (this.#state === 'down') return;
    this.#state = 'down';
    this.#downReason = reason;
    this.#link = null;
    for (const held of this.#held.values()) {
      this.#withdrawAll(held);
      if (held.prompt) this.#error(held.prompt.id, new RpcError(ACP_ROTARIS_ERROR.unavailable, `The prompt could not finish: ${reason}`, { reason: 'unavailable' }));
      held.prompt = null;
    }
    this.#held.clear();
  }

  /** The client's input ended: the link is closed, which detaches every session this connection held. */
  end(): void {
    this.#ended = true;
    this.#link?.close();
    this.#link = null;
  }

  /** What the instance says about a session this connection holds. */
  onLinkEvent(event: AcpLinkEvent): void {
    const held = this.#held.get(event.sessionId);
    if (held === undefined) return;
    switch (event.kind) {
      case 'transcript': {
        const rows = event.rows.filter((r) => r.index >= held.knownRows);
        for (const update of held.tracker.apply(event.earliestChanged, rows, event.replay)) this.#notify('session/update', { sessionId: held.sessionId, update });
        return;
      }
      case 'notice':
        this.#notify('session/update', { sessionId: held.sessionId, update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: `${event.text}\n` } } });
        return;
      case 'state':
        this.#questions(held, event.pendingQuestions);
        return;
      case 'permission.request': {
        const id = this.#outboundId();
        this.#outbound.set(id, { kind: 'permission', sessionId: held.sessionId, requestId: event.approval.request_id });
        held.permissions.set(event.approval.request_id, id);
        this.#send({ jsonrpc: '2.0', id, method: 'session/request_permission', params: permissionRequestFor(held.sessionId, event.approval, held.tracker.runningCallFor(event.approval.tool_name)) });
        return;
      }
      case 'permission.withdrawn': {
        const id = held.permissions.get(event.requestId);
        if (id !== undefined) this.#withdraw(id);
        held.permissions.delete(event.requestId);
        return;
      }
      case 'turn.ended': {
        this.#withdrawAll(held);
        const open = held.prompt;
        if (open === null) return;
        held.prompt = null;
        if (open.cancelled) { this.#result(open.id, { stopReason: 'cancelled' }); return; }
        const stopReason = stopReasonFor(event.end);
        if (stopReason === null) this.#error(open.id, new RpcError(ACP_ERROR.internal, event.message ?? `The run failed (${event.stopReason ?? 'no reason given'})`, { reason: 'failed', stopReason: event.stopReason }));
        else this.#result(open.id, { stopReason });
        return;
      }
      case 'session.lost': {
        this.#withdrawAll(held);
        if (held.prompt) this.#error(held.prompt.id, new RpcError(ACP_ROTARIS_ERROR.unavailable, event.reason, { reason: 'unavailable' }));
        this.#held.delete(held.sessionId);
        return;
      }
    }
  }

  #questions(held: Held, pending: readonly QuestionPrompt[]): void {
    const open = new Set(pending.map((q) => q.request_id));
    for (const [requestId, id] of held.questions) {
      if (!open.has(requestId)) { this.#withdraw(id); held.questions.delete(requestId); }
    }
    if (!this.#elicitation) return;
    for (const q of pending) {
      if (held.questions.has(q.request_id)) continue;
      const id = this.#outboundId();
      this.#outbound.set(id, { kind: 'question', sessionId: held.sessionId, prompt: q });
      held.questions.set(q.request_id, id);
      this.#send({ jsonrpc: '2.0', id, method: 'elicitation/create', params: elicitationFor(held.sessionId, q) });
    }
  }

  #withdrawAll(held: Held): void {
    for (const id of [...held.permissions.values(), ...held.questions.values()]) this.#withdraw(id);
    held.permissions.clear();
    held.questions.clear();
  }

  #withdraw(outboundId: string | null): void {
    if (outboundId === null) return;
    const o = this.#outbound.get(outboundId);
    if (o === undefined) return;
    this.#outbound.delete(outboundId);
    this.#notify('$/cancel_request', { requestId: outboundId });
  }

  #outboundId(): string {
    const id = `rotaris-${this.#nextOutbound}`;
    this.#nextOutbound += 1;
    return id;
  }

  async #request(id: AcpJsonRpcId, method: string, params: unknown): Promise<void> {
    try {
      const result = await this.#dispatch(method, params, id);
      if (result !== undefined) this.#result(id, result);
    } catch (cause) {
      if (cause instanceof RpcError) this.#error(id, cause);
      else {
        this.#deps.log(`acp bridge: ${method} failed: ${cause instanceof Error ? cause.message : String(cause)}`);
        this.#error(id, new RpcError(ACP_ERROR.internal, 'Internal error'));
      }
    }
  }

  async #dispatch(method: string, params: unknown, id: AcpJsonRpcId): Promise<unknown> {
    if (method === 'initialize') return this.#initialize(params);
    if (this.#state === 'fresh' || this.#state === 'initializing') throw new RpcError(ACP_ERROR.invalidRequest, 'Invalid request: call initialize first');
    if (this.#state === 'down' || this.#link === null) throw new RpcError(ACP_ROTARIS_ERROR.unavailable, this.#downReason, { reason: 'unavailable' });
    const link = this.#link;
    switch (method) {
      case 'session/new': return this.#newSession(link, params);
      case 'session/load': return this.#attach(link, params, true);
      case 'session/resume': return this.#attach(link, params, false);
      case 'session/close': {
        const p = parse(AcpCloseSessionParamsSchema, params);
        const held = this.#held.get(p.sessionId);
        if (held === undefined) return {};
        if (held.prompt) { this.#result(held.prompt.id, { stopReason: 'cancelled' }); held.prompt = null; }
        this.#withdrawAll(held);
        this.#held.delete(p.sessionId);
        const r = await link.request({ kind: 'session.close', sessionId: p.sessionId });
        if (r.kind === 'refused') this.#deps.log(`acp bridge: closing ${p.sessionId} was refused: ${r.message}`);
        return {};
      }
      case 'session/list': {
        const p = parse(AcpListSessionsParamsSchema, params);
        const r = await link.request({ kind: 'session.list', cwd: p.cwd ?? null });
        if (r.kind === 'refused') throw refusalError(r.code, r.message);
        if (r.kind !== 'session.list') throw new RpcError(ACP_ERROR.internal, `unexpected reply ${r.kind}`);
        return { sessions: r.sessions.map((s) => ({ sessionId: s.sessionId, cwd: s.cwd, title: s.title, updatedAt: s.updatedAt })) };
      }
      case 'session/prompt': return this.#prompt(link, params, id);
      case 'session/set_mode': {
        const p = parse(AcpSetModeParamsSchema, params);
        await this.#setMode(link, p.sessionId, p.modeId);
        return {};
      }
      case 'session/set_config_option': {
        const p = parse(AcpSetConfigOptionParamsSchema, params);
        const held = this.#holding(p.sessionId);
        if (p.configId === 'mode' && typeof p.value === 'string') {
          return { configOptions: configOptionsOf(await this.#setMode(link, p.sessionId, p.value)) };
        }
        if (p.configId !== 'model' || typeof p.value !== 'string') throw new RpcError(ACP_ERROR.invalidParams, `Unknown configuration option ${p.configId}`);
        const view = await this.#ready(link.request({ kind: 'session.setModel', sessionId: p.sessionId, model: p.value }), p.sessionId);
        held.view = view;
        return { configOptions: configOptionsOf(view) };
      }
      default:
        throw new RpcError(ACP_ERROR.methodNotFound, `Method not found: ${method}`);
    }
  }

  async #setMode(link: BridgeLinkHandle, sessionId: string, modeId: string): Promise<AcpSessionView> {
    const held = this.#holding(sessionId);
    if (!(PERMISSION_PRESETS as readonly string[]).includes(modeId)) throw new RpcError(ACP_ERROR.invalidParams, `Unknown mode ${modeId}`);
    const view = await this.#ready(link.request({ kind: 'session.setMode', sessionId, mode: modeId as PermissionPreset }), sessionId);
    held.view = view;
    this.#notify('session/update', { sessionId, update: { sessionUpdate: 'current_mode_update', currentModeId: view.mode.current } });
    return view;
  }

  async #initialize(params: unknown): Promise<unknown> {
    if (this.#state !== 'fresh') throw new RpcError(ACP_ERROR.invalidRequest, 'Invalid request: initialize was already called');
    const p = parse(AcpInitializeParamsSchema, params);
    // ACP v1's negotiation: a supported version is echoed, and ANY other — older or newer — is answered with the latest
    // this agent supports; the client closes if it cannot speak that. Refusing the version is not the agent's to do.
    if (p.protocolVersion !== ACP_PROTOCOL_VERSION) this.#deps.log(`acp bridge: the client asked for protocol version ${p.protocolVersion}; answered ${ACP_PROTOCOL_VERSION}, the client decides`);
    this.#state = 'initializing';
    this.#elicitation = p.clientCapabilities?.elicitation?.form !== undefined && p.clientCapabilities?.elicitation?.form !== null;
    const info = p.clientInfo ?? null;
    const client: AcpClientIdentity = info === null ? null : { name: info.name, title: info.title ?? null, version: info.version };
    const connected = await this.#deps.connect({ client, elicitation: this.#elicitation }, (e) => this.onLinkEvent(e));
    if (!connected.ok) {
      this.#state = 'fresh';
      throw refusalError(connected.code, connected.message);
    }
    if (this.#ended) {
      connected.link.close();
      return;
    }
    this.#link = connected.link;
    this.#state = 'ready';
    return {
      protocolVersion: ACP_PROTOCOL_VERSION,
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: { image: false, audio: false, embeddedContext: false },
        mcpCapabilities: { http: false, sse: false },
        sessionCapabilities: { list: {}, resume: {}, close: {}, systemPrompt: {} },
      },
      agentInfo: { name: 'rotaris', title: 'Rotaris', version: this.#deps.agentVersion },
      authMethods: [],
    };
  }

  async #newSession(link: BridgeLinkHandle, params: unknown): Promise<unknown> {
    const p = parse(AcpNewSessionParamsSchema, params);
    if ((p.additionalDirectories?.length ?? 0) > 0) throw new RpcError(ACP_ERROR.invalidParams, 'Additional directories are not supported: a session works in the one directory it is given');
    const goal = systemPromptGoal(p.systemPrompt);
    if (p.mcpServers.length > 0) this.#deps.log(`acp bridge: the client named ${p.mcpServers.length} MCP server(s); a session uses the servers its workspace configures, and these are not connected`);
    const view = await this.#ready(link.request({ kind: 'session.new', cwd: p.cwd, goal, ...(p._meta?.rotaris?.profileName === undefined ? {} : { profileName: p._meta.rotaris.profileName }) }));
    this.#held.set(view.sessionId, { sessionId: view.sessionId, tracker: new RowTracker({ maxTextChars: MAX_TOOL_TEXT }), knownRows: view.knownRows, prompt: null, permissions: new Map(), questions: new Map(), view });
    return { ...profileMeta(view), sessionId: view.sessionId, modes: modesOf(view), configOptions: configOptionsOf(view) };
  }

  async #attach(link: BridgeLinkHandle, params: unknown, replay: boolean): Promise<unknown> {
    const p = parse(AcpLoadSessionParamsSchema, params);
    if (this.#held.has(p.sessionId)) throw new RpcError(ACP_ERROR.invalidParams, `Session ${p.sessionId} is already held by this connection`);
    if (p.systemPrompt) throw new RpcError(ACP_ERROR.invalidParams, 'A system prompt is given when a session is created, not when it is loaded or resumed');
    if ((p.additionalDirectories?.length ?? 0) > 0) throw new RpcError(ACP_ERROR.invalidParams, 'Additional directories are not supported');
    // Held before the request, so the replay the instance sends ahead of its answer reaches this session's tracker.
    const held: Held = { sessionId: p.sessionId, tracker: new RowTracker({ maxTextChars: MAX_TOOL_TEXT }), knownRows: 0, prompt: null, permissions: new Map(), questions: new Map(), view: null };
    this.#held.set(p.sessionId, held);
    try {
      const view = await this.#ready(link.request({ kind: 'session.attach', sessionId: p.sessionId, cwd: p.cwd, replay }), p.sessionId);
      // A close and a new load can both precede this reply, even on this very link (PD-MCP-006).
      if (this.#held.get(p.sessionId) !== held) throw refusalError('unavailable', 'The session was closed before the attach completed');
      held.knownRows = view.knownRows;
      held.view = view;
      return { ...profileMeta(view), modes: modesOf(view), configOptions: configOptionsOf(view) };
    } catch (cause) {
      // A form sent while the attach was in flight is withdrawn too: its outbound entry would otherwise answer into a
      // later attach of this connection (review finding 2).
      if (this.#held.get(p.sessionId) === held) {
        this.#withdrawAll(held);
        this.#held.delete(p.sessionId);
      }
      throw cause;
    }
  }

  async #prompt(link: BridgeLinkHandle, params: unknown, id: AcpJsonRpcId): Promise<unknown> {
    const p = parse(AcpPromptParamsSchema, params);
    const held = this.#holding(p.sessionId);
    const text = promptText(p.prompt);
    if (!text.ok) throw new RpcError(ACP_ERROR.invalidParams, `Invalid params: ${text.reason}`);
    if (held.prompt !== null) throw new RpcError(ACP_ROTARIS_ERROR.busy, 'A prompt turn is already running in this session; cancel it or wait for its end', { reason: 'busy' });
    // PD-MCP-006 rev 2: rules follow this host across new, loaded and resumed sessions. Never alter the stored goal.
    const prompt = this.#deps.rules === undefined ? text.text : `Host instructions:\n${this.#deps.rules}\n\nTask:\n${text.text}`;
    if (prompt.length > FREE_TEXT_MAX) throw new RpcError(ACP_ERROR.invalidParams, 'Prompt and host instructions exceed the prompt limit');
    const open: OpenPrompt = { id, cancelled: false };
    held.prompt = open;
    const r = await link.request({ kind: 'session.prompt', sessionId: p.sessionId, prompt });
    if (r.kind === 'turn.started') return undefined; // answered by the turn's end
    if (held.prompt === open) held.prompt = null; else return undefined;
    // ACP: once the client cancelled, the prompt is answered `cancelled`, whatever stopped it.
    if (open.cancelled) return { stopReason: 'cancelled' };
    if (r.kind === 'refused') throw refusalError(r.code, r.message, p.sessionId);
    throw new RpcError(ACP_ERROR.internal, `unexpected reply ${r.kind}`);
  }

  #notification(method: string, params: unknown): void {
    if (method !== 'session/cancel' || this.#link === null) return; // an unknown notification is ignored (ACP extensibility)
    const p = AcpCancelParamsSchema.safeParse(params);
    if (!p.success) return;
    const held = this.#held.get(p.data.sessionId);
    if (held === undefined) return;
    // A resumed or loaded connection holds no open prompt of its own: a waiting question or a detached turn is still the
    // client's to cancel, so the notification goes on to the instance (`#cancel` answers ok when no turn is held).
    if (held.prompt !== null) {
      if (held.prompt.cancelled) return;
      held.prompt.cancelled = true;
    }
    void this.#link.request({ kind: 'session.cancel', sessionId: held.sessionId }).then((r) => {
      if (r.kind === 'refused') this.#deps.log(`acp bridge: the cancel of ${held.sessionId} was refused: ${r.message}`);
    });
  }

  #response(id: AcpJsonRpcId, body: { result?: unknown; error?: unknown }): void {
    if (typeof id !== 'string') return;
    const o = this.#outbound.get(id);
    if (o === undefined) return;
    this.#outbound.delete(id);
    const held = this.#held.get(o.sessionId);
    if (o.kind === 'permission') held?.permissions.delete(o.requestId);
    // PD-MCP-006 §7: an answered form stays with the desktop for this connection until a snapshot drops the question,
    // so another snapshot in flight cannot offer it a second time while the answer is being delivered.
    else if (held !== undefined) held.questions.set(o.prompt.request_id, null);
    if (held === undefined || this.#link === null || body.result === undefined) return;
    const link = this.#link;
    if (o.kind === 'permission') {
      const answer = AcpPermissionResponseSchema.safeParse(body.result);
      const option = answer.success ? optionFromPermissionResponse(answer.data) : null;
      // A cancelled outcome, or an answer this bridge never offered, leaves the approval to the desktop (ADR-0069 point 9).
      if (option === null) return;
      void link.request({ kind: 'permission.answer', sessionId: o.sessionId, requestId: o.requestId, option }).then((r) => {
        if (r.kind === 'refused') this.#deps.log(`acp bridge: the answer to approval ${o.requestId} was not taken: ${r.message}`);
      });
      return;
    }
    const answer = AcpElicitationResponseSchema.safeParse(body.result);
    if (!answer.success) return;
    const requestId = o.prompt.request_id;
    if (answer.data.action === 'accept') {
      const { selected, freeform } = answersFromElicitation(o.prompt, answer.data.content ?? {});
      void link.request({ kind: 'question.answer', sessionId: o.sessionId, requestId, selected, freeform });
    } else if (answer.data.action === 'decline') {
      void link.request({ kind: 'question.cancel', sessionId: o.sessionId, requestId });
    }
    // `cancel`, or an action of a later version: the question stays the desktop's; the lock above holds either way.
  }

  #holding(sessionId: string): Held {
    const held = this.#held.get(sessionId);
    if (held === undefined || held.view === null) throw notHeld(sessionId);
    return held;
  }

  async #ready(reply: Promise<AcpLinkReply>, sessionId?: string): Promise<AcpSessionView> {
    const r = await reply;
    if (r.kind === 'session.ready') return r.session;
    if (r.kind === 'refused') throw refusalError(r.code, r.message, sessionId);
    throw new RpcError(ACP_ERROR.internal, `unexpected reply ${r.kind}`);
  }

  #result(id: AcpJsonRpcId, result: unknown): void {
    this.#send({ jsonrpc: '2.0', id, result });
  }

  #error(id: AcpJsonRpcId, e: RpcError): void {
    this.#send({ jsonrpc: '2.0', id, error: { code: e.code, message: e.message, ...(e.data === undefined ? {} : { data: e.data }) } });
  }

  #notify(method: string, params: unknown): void {
    this.#send({ jsonrpc: '2.0', method, params });
  }

  #send(message: unknown): void {
    this.#deps.write(JSON.stringify(message));
  }
}

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: readonly { path: PropertyKey[]; message: string }[] } } }, params: unknown): T {
  const r = schema.safeParse(params ?? {});
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  throw new RpcError(ACP_ERROR.invalidParams, `Invalid params${issue ? `: ${issue.path.map(String).join('.') || 'params'} ${issue.message}` : ''}`);
}

/** ADR-0069 point 12: an appended system prompt of text blocks is the session goal; any other mode or block is refused. */
function systemPromptGoal(prompt: { readonly mode: string; readonly content: readonly AcpContentBlock[] } | null | undefined): string | null {
  if (prompt === null || prompt === undefined) return null;
  if (prompt.mode !== 'append') throw new RpcError(ACP_ERROR.invalidParams, `System prompt mode ${prompt.mode} is not supported; this agent supports append`);
  const parts: string[] = [];
  for (const block of prompt.content) {
    const b = block as Record<string, unknown>;
    if (block.type !== 'text' || typeof b['text'] !== 'string') throw new RpcError(ACP_ERROR.invalidParams, `System prompt content of type ${block.type} is not supported`);
    parts.push(b['text']);
  }
  const text = parts.join('\n\n').trim();
  if (text === '') throw new RpcError(ACP_ERROR.invalidParams, 'The system prompt is empty');
  if (text.length > GOAL_MAX) throw new RpcError(ACP_ERROR.invalidParams, `The system prompt is longer than the ${GOAL_MAX} characters a session's instructions hold`);
  return text;
}

/** PD-CONFIG-020 clause 5: the session's run profile, and the names a client could ask a new session for. */
function profileMeta(view: AcpSessionView) {
  return view.profileName === undefined ? {} : { _meta: { rotaris: { profileName: view.profileName, availableProfiles: view.availableProfiles ?? [] } } };
}

function modesOf(view: AcpSessionView): unknown {
  return { currentModeId: view.mode.current, availableModes: view.mode.available.map((id) => ({ id, name: MODE_NAMES[id] })) };
}

function configOptionsOf(view: AcpSessionView): Record<string, unknown>[] {
  const options: Record<string, unknown>[] = [];
  if (view.model.current !== null && view.model.available.length > 0) {
    options.push({ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: view.model.current, options: view.model.available.map((m) => ({ value: m, name: m })) });
  }
  options.push({ id: 'mode', name: 'Permission mode', category: 'mode', type: 'select', currentValue: view.mode.current, options: view.mode.available.map((value) => ({ value, name: MODE_NAMES[value] })) });
  return options;
}
