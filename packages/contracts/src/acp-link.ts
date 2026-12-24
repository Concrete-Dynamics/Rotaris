import { z } from 'zod';
import { FREE_TEXT_MAX, NAME_MAX, PATH_MAX } from './limits.js';
import { SessionGoalSchema } from './goal.js';
import { TranscriptRowSchema } from './channels.js';
import { APPROVAL_OPTIONS, ApprovalPayloadSchema, PERMISSION_PRESETS, QuestionPromptSchema } from './tools.js';

/**
 * THE ACP LINK (PD-MCP-006; ADR-0069 points 2, 3 and 5): the product's own protocol between a bridge (`rotaris --acp`),
 * the endpoint utility process that serves it, and main. ACP itself ends at the bridge; what crosses the owner-private
 * endpoint is this, newline-delimited JSON, one frame a line, bounded by `ACP_MAX_MESSAGE_BYTES`, parsed and validated by
 * the endpoint before main sees it. The bridge is not trusted: a process that speaks this link directly gets exactly
 * what a bridge gets, and every rule is main's.
 */

/** The endpoint's process kind, as the run host's and the inbound listener's are named. */
export const ACP_ENDPOINT_KIND = 'acp-endpoint' as const;

/** The `serviceName` the endpoint's utility process is forked under. */
export const ACP_ENDPOINT_SERVICE_NAME = 'rotaris-acp-endpoint' as const;

const SessionId = z.string().min(1).max(NAME_MAX);
const RequestId = z.string().min(1).max(NAME_MAX);
const ConnectionId = z.string().min(1).max(64);
const Path = z.string().min(1).max(PATH_MAX);

/** What a client says it is (`clientInfo`), carried for the audit and never trusted (ADR-0069 point 13). */
export const AcpClientIdentitySchema = z.object({ name: z.string().max(NAME_MAX), title: z.string().max(NAME_MAX).nullable(), version: z.string().max(NAME_MAX) }).nullable();
export type AcpClientIdentity = z.infer<typeof AcpClientIdentitySchema>;

/** The requests a bridge sends, one per ACP method the coordinator acts on. */
export const AcpLinkRequestSchema = z.discriminatedUnion('kind', [
  /** `session/new`: reserve a slot for a session in `cwd`; the session is born at its first prompt. */
  z.object({ kind: z.literal('session.new'), profileName: z.string().min(1).max(100).nullable().optional(), cwd: Path, goal: SessionGoalSchema.nullable() }),
  /** `session/load` (`replay: true`) and `session/resume` (`replay: false`): take an ACP session no connection holds. */
  z.object({ kind: z.literal('session.attach'), sessionId: SessionId, cwd: Path, replay: z.boolean() }),
  /** `session/prompt`, its blocks already reduced to the run's text by the bridge. */
  z.object({ kind: z.literal('session.prompt'), sessionId: SessionId, prompt: z.string().min(1).max(FREE_TEXT_MAX) }),
  /** `session/cancel`: the desktop's Stop. */
  z.object({ kind: z.literal('session.cancel'), sessionId: SessionId }),
  /** `session/close`: give the session up; a run in flight is cancelled first, as the protocol requires. */
  z.object({ kind: z.literal('session.close'), sessionId: SessionId }),
  /** `session/list`: the ACP sessions this surface created, optionally those of one directory. */
  z.object({ kind: z.literal('session.list'), cwd: Path.nullable() }),
  /** `session/set_mode`: a permission preset no more permissive than the workspace's (ADR-0069 point 12). */
  z.object({ kind: z.literal('session.setMode'), sessionId: SessionId, mode: z.enum(PERMISSION_PRESETS) }),
  /** `session/set_config_option` for `model`: a model key the workspace configures. */
  z.object({ kind: z.literal('session.setModel'), sessionId: SessionId, model: z.string().min(1).max(NAME_MAX) }),
  /** The client's answer to a forwarded approval: exactly the desktop's three answers (ADR-0069 point 9). */
  z.object({ kind: z.literal('permission.answer'), sessionId: SessionId, requestId: RequestId, option: z.enum(APPROVAL_OPTIONS) }),
  /** The client's accepted elicitation, as the desktop's question answer (ADR-0069 point 10). */
  z.object({ kind: z.literal('question.answer'), sessionId: SessionId, requestId: RequestId, selected: z.record(z.string().max(NAME_MAX), z.string().max(FREE_TEXT_MAX)), freeform: z.record(z.string().max(NAME_MAX), z.string().max(FREE_TEXT_MAX)) }),
  /** The client's declined elicitation, as the desktop's question cancel. */
  z.object({ kind: z.literal('question.cancel'), sessionId: SessionId, requestId: RequestId }),
]);
export type AcpLinkRequest = z.infer<typeof AcpLinkRequestSchema>;

/**
 * A refusal's class, which the bridge turns into its JSON-RPC code: `not-found` (an unknown session, or one this
 * connection does not hold — the two answer alike), `invalid` (parameters the coordinator cannot act on), `limit` (four
 * sessions are active), `refused` (the product refused the act, with its reason), `unavailable` (the instance cannot do
 * it now), `busy` (a turn is already open).
 */
export const ACP_REFUSAL_CODES = ['not-found', 'invalid', 'limit', 'refused', 'unavailable', 'busy'] as const;
export type AcpRefusalCode = (typeof ACP_REFUSAL_CODES)[number];

/**
 * The most model choices a session view carries. The configuration sets no bound of its own (`ConfigSnapshotSchema.models`),
 * so main keeps the view inside this one (`acp-sessions.ts`): PD-MCP-006's session opens however many models a provider lists.
 */
export const ACP_MODEL_CHOICES_MAX = 4_096;

/** What a held session looks like to its client: where it is, and the choices the workspace's configuration leaves open. */
export const AcpSessionViewSchema = z.object({
  /** PD-CONFIG-021: the session's run profile (null: Standard), and the names a new session could ask for. */
  profileName: z.string().min(1).max(100).nullable().optional(),
  availableProfiles: z.array(z.string().max(100)).optional(),
  sessionId: SessionId,
  cwd: Path,
  workspaceRoot: Path,
  title: z.string().max(NAME_MAX).nullable(),
  mode: z.object({ current: z.enum(PERMISSION_PRESETS), available: z.array(z.enum(PERMISSION_PRESETS)) }),
  model: z.object({ current: z.string().max(NAME_MAX).nullable(), available: z.array(z.string().max(NAME_MAX)).max(ACP_MODEL_CHOICES_MAX) }),
  /**
   * The rows the session already holds that its client is NOT to be told about: a resumed session's history, which
   * `session/resume` must not replay. Zero for a new session, and for a loaded one, whose history was just replayed.
   */
  knownRows: z.number().int().nonnegative(),
});
export type AcpSessionView = z.infer<typeof AcpSessionViewSchema>;

export const AcpSessionListItemSchema = z.object({ sessionId: SessionId, cwd: Path, title: z.string().max(NAME_MAX).nullable(), updatedAt: z.string().max(64).nullable() });
export type AcpSessionListItem = z.infer<typeof AcpSessionListItemSchema>;

export const AcpLinkReplySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('session.ready'), session: AcpSessionViewSchema }),
  z.object({ kind: z.literal('session.list'), sessions: z.array(AcpSessionListItemSchema).max(1024) }),
  /** The prompt's run was launched; its end arrives as a `turn.ended` event. */
  z.object({ kind: z.literal('turn.started'), sessionId: SessionId }),
  z.object({ kind: z.literal('ok') }),
  z.object({ kind: z.literal('refused'), code: z.enum(ACP_REFUSAL_CODES), message: z.string().max(FREE_TEXT_MAX) }),
]);
export type AcpLinkReply = z.infer<typeof AcpLinkReplySchema>;

/** How a turn ended, in the four classes the bridge maps to a stop reason or an error (ADR-0069 point 11). */
export const ACP_TURN_ENDS = ['completed', 'limit', 'cancelled', 'failed'] as const;
export type AcpTurnEnd = (typeof ACP_TURN_ENDS)[number];

/** What main tells a bridge about a session it holds, unasked. */
export const AcpLinkEventSchema = z.discriminatedUnion('kind', [
  /** The run host's own rows, from `earliestChanged` on (a `publish.increment` reduced to its rows). */
  z.object({ kind: z.literal('transcript'), sessionId: SessionId, earliestChanged: z.number().int().nonnegative(), replay: z.boolean(), rows: z.array(TranscriptRowSchema).max(5000) }),
  /** The session's execution state and the questions it waits on (a `publish.snapshot` reduced). */
  z.object({ kind: z.literal('state'), sessionId: SessionId, executionStatus: z.string().max(64), title: z.string().max(NAME_MAX).nullable(), pendingQuestions: z.array(QuestionPromptSchema).max(16) }),
  z.object({ kind: z.literal('permission.request'), sessionId: SessionId, approval: ApprovalPayloadSchema }),
  z.object({ kind: z.literal('permission.withdrawn'), sessionId: SessionId, requestId: RequestId }),
  z.object({ kind: z.literal('turn.ended'), sessionId: SessionId, end: z.enum(ACP_TURN_ENDS), stopReason: z.string().max(NAME_MAX).nullable(), message: z.string().max(FREE_TEXT_MAX).nullable() }),
  /** The session can no longer be driven (the run host ended); the bridge answers its open prompt with an error. */
  z.object({ kind: z.literal('session.lost'), sessionId: SessionId, reason: z.string().max(FREE_TEXT_MAX) }),
  /** A line the run's client should read that is no row of the run (a park waiting at the desktop). */
  z.object({ kind: z.literal('notice'), sessionId: SessionId, text: z.string().max(FREE_TEXT_MAX) }),
]);
export type AcpLinkEvent = z.infer<typeof AcpLinkEventSchema>;

/**
 * Bridge → endpoint. The first frame MUST be the hello, carrying the exposure's token; the endpoint closes a connection
 * whose first frame is anything else. `v` is read as a number so a hello of another build is refused in words.
 */
export const AcpLinkHelloSchema = z.object({
  kind: z.literal('hello'),
  v: z.number().int(),
  token: z.string().min(16).max(256),
  client: AcpClientIdentitySchema,
  /** Whether the client declared `elicitation.form` (ADR-0069 point 10). */
  elicitation: z.boolean(),
});
export type AcpLinkHello = z.infer<typeof AcpLinkHelloSchema>;

export const AcpLinkRequestFrameSchema = z.object({ kind: z.literal('request'), id: z.number().int().positive(), request: AcpLinkRequestSchema });
export type AcpLinkRequestFrame = z.infer<typeof AcpLinkRequestFrameSchema>;

export const AcpLinkUpFrameSchema = z.discriminatedUnion('kind', [AcpLinkHelloSchema, AcpLinkRequestFrameSchema]);
export type AcpLinkUpFrame = z.infer<typeof AcpLinkUpFrameSchema>;

/** Endpoint → bridge. */
export const AcpLinkDownFrameSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('welcome'), v: z.number().int(), connection: ConnectionId, maxSessions: z.number().int().positive() }),
  z.object({ kind: z.literal('refused'), code: z.enum(ACP_REFUSAL_CODES), message: z.string().max(FREE_TEXT_MAX) }),
  z.object({ kind: z.literal('reply'), id: z.number().int().positive(), reply: AcpLinkReplySchema }),
  z.object({ kind: z.literal('event'), event: AcpLinkEventSchema }),
]);
export type AcpLinkDownFrame = z.infer<typeof AcpLinkDownFrameSchema>;

/** Main → endpoint process: its own three requests. */
export const AcpEndpointRequestSchema = z.discriminatedUnion('kind', [
  /** Bind the owner-private address and compare every hello against this exposure's token. */
  z.object({ kind: z.literal('acp.bind'), token: z.string().min(16).max(256), address: Path }),
  /** End the exposure: close every connection, unbind, forget the token. */
  z.object({ kind: z.literal('acp.unbind') }),
  z.object({ kind: z.literal('acp.state') }),
]);
export type AcpEndpointRequest = z.infer<typeof AcpEndpointRequestSchema>;

export const AcpEndpointReplySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('acp.state'), listening: z.boolean(), connections: z.number().int().nonnegative() }),
  z.object({ kind: z.literal('refused'), code: z.string().max(NAME_MAX), headline: z.string().max(FREE_TEXT_MAX), detail: z.string().max(FREE_TEXT_MAX).optional() }),
]);
export type AcpEndpointReply = z.infer<typeof AcpEndpointReplySchema>;

const V = z.number().int();

export const AcpMainToEndpointSchema = z.union([
  z.object({ v: V, id: z.number().int().positive(), request: AcpEndpointRequestSchema }),
  /** One frame for one connection's bridge. */
  z.object({ v: V, deliver: z.object({ connection: ConnectionId, frame: AcpLinkDownFrameSchema }) }),
  /** Close one connection, after delivering what was queued before this. */
  z.object({ v: V, drop: z.object({ connection: ConnectionId, reason: z.string().max(NAME_MAX) }) }),
]);
export type AcpMainToEndpoint = z.infer<typeof AcpMainToEndpointSchema>;

export const AcpEndpointEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ready'), process: z.literal(ACP_ENDPOINT_KIND), pid: z.number().int() }),
  z.object({ kind: z.literal('log'), level: z.enum(['debug', 'info', 'warn', 'error']), message: z.string().max(FREE_TEXT_MAX) }),
]);

export const AcpEndpointToMainSchema = z.union([
  z.object({ v: V, id: z.number().int().positive(), reply: AcpEndpointReplySchema }),
  /** A connection presented the exposure's token: it is open, and main decides whether to welcome it. */
  z.object({ v: V, opened: z.object({ connection: ConnectionId, client: AcpClientIdentitySchema, elicitation: z.boolean() }) }),
  /** One validated request of an open connection. */
  z.object({ v: V, frame: z.object({ connection: ConnectionId, id: z.number().int().positive(), request: AcpLinkRequestSchema }) }),
  /** A connection ended — its bridge went away, or the endpoint closed it. */
  z.object({ v: V, closed: z.object({ connection: ConnectionId, reason: z.string().max(NAME_MAX) }) }),
  z.object({ v: V, event: AcpEndpointEventSchema }),
]);
export type AcpEndpointToMain = z.infer<typeof AcpEndpointToMainSchema>;
