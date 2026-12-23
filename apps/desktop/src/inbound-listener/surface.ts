import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  GOAL_MAX,
  InboundActionSchema, InboundControlRunInputSchema, InboundRunStatusSchema,
  INBOUND_TOOL_NAMES,
  InboundProjectChatPostInputSchema,
  InboundProjectChatReadInputSchema,
  InboundRunStatusInputSchema,
  InboundStartRunInputSchema,
  InboundStopRunInputSchema,
  isInboundToolName,
  type InboundAskHandler,
  type ProjectChatState,
  type InboundRunStatus,
  type InboundToolName,
} from '@rotaris/contracts';
import { checkInboundRequest, type InboundToken } from './guards.js';

/** REQ-MCP-123: the tools' output shapes, as `tools/call` reports them under `structuredContent`. */
const StartRunOutputSchema = z.object({ run: z.string(), sessionId: z.string(), availableProfiles: z.array(z.string()).optional() });
const ControlOutputSchema = z.object({ run: z.string(), sessionId: z.string(), action: InboundActionSchema });
/** PD-MCP-005 clause 2: what `rotaris_stop_run` reports — the stop was delivered; the end is read by `rotaris_run_status`. */
const StopRunOutputSchema = z.object({ run: z.string(), sessionId: z.string(), stopping: z.literal(true) });
/**
 * PD-ORCH-024 clause 7: the project chat tools' output, the ledger as the Overview reads it. Each entry is what the
 * desktop shows (kind, text, the session a spawn or a report names, a report's status, stop reason and cost).
 */
const ProjectChatOutputSchema = z.object({ entries: z.array(z.object({
  seq: z.number(), at: z.string(), kind: z.string(), text: z.string(), askSeq: z.number().nullable(), sessionId: z.string().nullable(), title: z.string().nullable(),
  spawnState: z.string().nullable(), status: z.string().nullable(), stopReason: z.string().nullable(), cost: z.string().nullable(),
})) });

/**
 * THE INBOUND SURFACE, as a fetch-shaped MCP handler (ADR-0067; REQ-MCP-119/121/122/123). This is the pure core of the
 * listener: it holds no socket, forks nothing and reaches no process — the listener's `utilityProcess` entry wraps it in
 * a loopback HTTP server, and every test drives it by `fetch` with a `Request`.
 *
 * Three things happen in a fixed order, and the order is the requirement:
 *
 * 1. **`Host` and `Origin` against loopback** (REQ-MCP-122) — refused with 403 BEFORE the request is served; a missing
 *    `Origin` from a native client is allowed, a foreign one refused, and a non-loopback `Host` refused.
 * 2. **The bearer token** (REQ-MCP-121) — missing, malformed or wrong, refused with 401 and never reaching the run host.
 * 3. **The MCP exchange** over the SDK's streamable-HTTP handler, whose `tools/list` advertises exactly the six tools of
 *    `INBOUND_TOOL_NAMES` and whose `tools/call` reduces a call to the one ask main answers.
 *
 * The registry is held to `INBOUND_TOOL_NAMES` (REQ-MCP-123 as PD-ORCH-024 clause 7 extends it), so another tool is an
 * edit in `contracts/inbound.ts` and a registration here, and a test holds the two lists equal.
 */

/** The version this surface reports as its own, in the MCP handshake. */
export const INBOUND_SERVER_INFO = { name: 'rotaris', version: '1' } as const;

/** Who served a request was refused, for the listener's log line alone — never a body, never a header value. */
export type InboundRefusalLog = (message: string, level: 'info' | 'warn') => void;

/** What the surface needs: the token in force, the ask that reaches main, and a log sink. */
export interface InboundSurfaceDeps {
  readonly token: InboundToken;
  readonly ask: InboundAskHandler;
  readonly log: InboundRefusalLog;
}

/** The tool names as they are registered, in the order the surface advertises them. */
export function inboundToolNames(): readonly InboundToolName[] {
  return INBOUND_TOOL_NAMES;
}

/** REQ-MCP-122/121: the 403 body, as the SDK's own host/origin helpers shape it (JSON-RPC error, status 403). */
function forbiddenResponse(message: string): Response {
  return Response.json({ jsonrpc: '2.0', error: { code: -32_000, message }, id: null }, { status: 403, headers: { 'Content-Type': 'application/json' } });
}

function unauthorizedResponse(message: string): Response {
  return Response.json({ jsonrpc: '2.0', error: { code: -32_000, message }, id: null }, { status: 401, headers: { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' } });
}

/**
 * REQ-MCP-123: one tool call reduced to the ask main answers, and main's answer rendered as a tool result. Pure over the
 * ask — so a test drives both tools with no server and no HTTP, and the refusal reason a caller sees is main's own words.
 */
export async function callInboundTool(ask: InboundAskHandler, name: string, args: unknown): Promise<{ readonly isError: boolean; readonly text: string; readonly structured?: unknown }> {
  if (!isInboundToolName(name)) return { isError: true, text: `No tool named ${name} is served by this surface.` };
  if (name === 'rotaris_start_run') {
    // REQ-MCP-124: the strict schema refuses an unknown field (an authority field among them) rather than ignoring it.
    const parsed = InboundStartRunInputSchema.safeParse(args);
    if (!parsed.success) return { isError: true, text: startRunInputRefusal(parsed.error.issues) };
    const answer = await ask({ kind: 'inbound.startRun', prompt: parsed.data.prompt, ...(parsed.data.profileName === undefined ? {} : { profileName: parsed.data.profileName }), ...(parsed.data.goal === undefined ? {} : { goal: parsed.data.goal }), ...(parsed.data.run === undefined ? {} : { run: parsed.data.run }) });
    if (answer.kind !== 'inbound.runStarted') return { isError: true, text: answer.kind === 'refused' ? refusedText(answer) : 'The run could not be started.' };
    const started = { run: answer.run, sessionId: answer.sessionId, ...(answer.availableProfiles === undefined ? {} : { availableProfiles: answer.availableProfiles }) };
    return { isError: false, text: JSON.stringify(started), structured: started };
  }
  if (name === 'rotaris_control_run') {
    const parsed = InboundControlRunInputSchema.safeParse(args);
    if (!parsed.success) return { isError: true, text: 'Supply a run handle and action (pause, steer, continue or double). Only steer requires and accepts nonblank text.' };
    const answer = await ask({ kind: 'inbound.controlRun', ...parsed.data });
    if (answer.kind !== 'inbound.runControlled') return { isError: true, text: answer.kind === 'refused' ? refusedText(answer) : 'Control was not confirmed. Read run status.' };
    const structured = { run: answer.run, sessionId: answer.sessionId, action: answer.action };
    return { isError: false, text: JSON.stringify(structured), structured };
  }
  if (name === 'rotaris_stop_run') {
    // PD-MCP-005 clause 2: the handle is held to the surface's own shape here, as the status tool holds it.
    const parsed = InboundStopRunInputSchema.safeParse(args);
    if (!parsed.success) return { isError: true, text: NOT_A_HANDLE };
    const answer = await ask({ kind: 'inbound.stopRun', run: parsed.data.run });
    if (answer.kind !== 'inbound.runStopping') return { isError: true, text: answer.kind === 'refused' ? refusedText(answer) : 'The run could not be stopped.' };
    const stopping = { run: answer.run, sessionId: answer.sessionId, stopping: true as const };
    return { isError: false, text: JSON.stringify({ ...stopping, summary: 'the stop was delivered; read the run’s status for its end' }), structured: stopping };
  }
  if (name === 'rotaris_project_chat_post' || name === 'rotaris_project_chat_read') {
    // PD-ORCH-024 clause 7: both reduce to one ask, and both answer the ledger. Strict, as the start is (REQ-MCP-124).
    const parsed = name === 'rotaris_project_chat_post' ? InboundProjectChatPostInputSchema.safeParse(args) : InboundProjectChatReadInputSchema.safeParse(args ?? {});
    if (!parsed.success) return { isError: true, text: name === 'rotaris_project_chat_post' ? PROJECT_CHAT_POST_REFUSAL : PROJECT_CHAT_READ_REFUSAL };
    const answer = await ask('text' in parsed.data ? { kind: 'inbound.chatPost', text: parsed.data.text } : { kind: 'inbound.chatRead' });
    if (answer.kind !== 'inbound.projectChat') return { isError: true, text: answer.kind === 'refused' ? refusedText(answer) : 'The project chat could not be read.' };
    return { isError: false, text: projectChatText(answer.state), structured: { entries: answer.state.entries } };
  }
  const parsed = InboundRunStatusInputSchema.safeParse(args);
  // REQ-MCP-123/130 (Minor, 2026-11-25): the input schema holds the handle to the surface's own shape, so a value that
  // is not a handle this surface could have minted is refused HERE — a stated refusal, never passed on to wait out an
  // IPC bound on a value the surface can already tell was never its own.
  if (!parsed.success) return { isError: true, text: NOT_A_HANDLE };
  const answer = await ask({ kind: 'inbound.runStatus', run: parsed.data.run });
  if (answer.kind !== 'inbound.runStatus') return { isError: true, text: answer.kind === 'refused' ? refusedText(answer) : 'The run’s state could not be read.' };
  return { isError: false, text: statusText(answer.status), structured: statusStructured(answer.status) };
}

/** REQ-MCP-123/130: what a caller is told when the value it sent as a handle is not one this surface could have minted. */
const NOT_A_HANDLE = 'Refused: this requires a run handle — the value `rotaris_start_run` returned in its `run` field (shape `inr_` followed by 32 hexadecimal characters). An unrelated session id is not one.';
const PROJECT_CHAT_POST_REFUSAL = 'This surface posts an ask to the project chat with its text alone (at most 16,000 characters, not blank). Refused: the call carried no text, text past the bound, or a field the surface does not accept; a caller names no workspace and no session.';
const PROJECT_CHAT_READ_REFUSAL = 'This surface reads the project chat of the open workspace and takes no argument. Refused: the call carried a field it does not accept.';
/** How many of the newest entries the text form carries; the structured content carries the ledger whole. */
export const PROJECT_CHAT_TEXT_ENTRIES = 40;

/** PD-ORCH-024 clause 7: the ledger as text for the caller's transcript, newest entries last, one line each. */
export function projectChatText(state: ProjectChatState): string {
  const line = (e: ProjectChatState['entries'][number]): string => {
    const text = e.text.replace(/\s+/g, ' ').trim();
    if (e.kind === 'spawn') return `#${e.seq} session "${e.title ?? ''}" ${e.spawnState ?? 'queued'}${e.sessionId === null ? '' : ` (${e.sessionId})`}`;
    if (e.kind === 'report') return `#${e.seq} report "${e.title ?? ''}" ${e.status ?? 'ended'}${e.stopReason ? `, ${e.stopReason}` : ''}${e.sessionId === null ? '' : ` (${e.sessionId})`}${text === '' ? '' : `: ${text}`}`;
    return `#${e.seq} ${e.kind}: ${text}`;
  };
  const shown = state.entries.slice(-PROJECT_CHAT_TEXT_ENTRIES);
  const omitted = state.entries.length - shown.length;
  return [...(omitted > 0 ? [`(${omitted} older entries are in the structured content)`] : []), ...shown.map(line)].join('\n') || 'The project chat holds no entry yet.';
}

/** A refusal's own words, joined as every other surface joins them (headline, then detail). */
function refusedText(refusal: { readonly headline: string; readonly detail?: string | undefined }): string {
  return [refusal.headline, refusal.detail].filter((s): s is string => typeof s === 'string' && s !== '').join(': ');
}

/** REQ-MCP-124: what a caller is told when their input carries a field the surface does not accept — the field is named, and so is the reason it is refused. */
function startRunInputRefusal(issues: readonly { readonly code: string; readonly keys?: readonly string[]; readonly path: readonly PropertyKey[]; readonly message: string }[]): string {
  const unrecognized = issues.filter((i) => i.code === 'unrecognized_keys').flatMap((i) => i.keys ?? []);
  if (issues.some((i) => i.path[0] === 'run')) return NOT_A_HANDLE;
  if (unrecognized.length > 0) {
    return `This surface starts a run with a prompt, and optionally a session goal, and never lets a caller set an execution field. Refused: the call carries ${unrecognized.length === 1 ? 'a field' : 'fields'} it does not accept (${unrecognized.join(', ')}); each is a field that would mean a stronger run or a workspace the caller chose, and each is refused rather than ignored.`;
  }
  return `This surface starts a run with a prompt and, optionally, a session goal of at most ${GOAL_MAX} characters; the call carried no prompt, or a prompt or a goal that is not text within its bound.`;
}

/** REQ-MCP-123/125: the status in the product's own vocabulary, as text for the caller's transcript. */
export function statusText(status: InboundRunStatus): string {
  // REQ-MCP-123 (BLOCKER D, 2026-11-25): the text follows the STATE. A busy run has not stopped, and says so. A run in a
  // terminal or resting state HAS stopped — if the product published no reason for it, the text must not read as
  // "not stopped" (the fault the review found: a completed run without a reason still said it had not stopped).
  const busy = !hasStoppedState(status.state);
  const reason = status.stopReason !== null
    ? `it stopped: ${status.stopReason}`
    : busy
      ? 'the run has not stopped'
      : 'it stopped (no reason was published)';
  // REQ-MCP-125: the one thing a caller may observe about a run waiting on a decision — it may never answer one.
  const waiting = status.awaitingInput === true ? '; waiting for a person at the desktop' : '';
  return JSON.stringify({ ...statusStructured(status), summary: `${status.state}; ${reason}${waiting}` });
}

/**
 * REQ-NOTIFY-048 (BLOCKER D, 2026-11-25): the presentation states that are TERMINAL — a run the product has finished with.
 * `paused` is NOT among them: a run parked at the plan gate or the message limit still waits for a person and has not
 * stopped. `idle` is NOT among them either (BLOCKER 3): the plan-approve/revise and message-limit continue paths publish
 * `idle` BEFORE relaunching the same session, so a run reading `idle` may be about to run again — the surface says it has
 * not stopped rather than claiming an end that has not come. Everything else is a run the surface may call still in
 * progress.
 */
function hasStoppedState(state: InboundRunStatus['state']): boolean {
  return state === 'completed' || state === 'failed' || state === 'stopped';
}

function statusStructured(status: InboundRunStatus): InboundRunStatus {
  return { ...(status.profileName === undefined ? {} : { profileName: status.profileName }), ...(status.actions ? { actions: status.actions } : {}), ...(status.pauseReason ? { pauseReason: status.pauseReason } : {}), run: status.run, sessionId: status.sessionId, state: status.state, stopReason: status.stopReason, awaitingInput: status.awaitingInput ?? false, ...(status.result === undefined ? {} : { result: status.result }) };
}

/**
 * The surface: a `fetch`-shaped handler over the SDK's streamable-HTTP entry, with the two guards in front. `close`
 * tears the handler's modern leg down, so an unbind leaves nothing running behind it.
 */
export function createInboundSurface(deps: InboundSurfaceDeps): { readonly fetch: (request: Request) => Promise<Response>; readonly close: () => Promise<void> } {
  const handler = createMcpHandler(() => {
    const server = new McpServer(INBOUND_SERVER_INFO);
    // REQ-MCP-123/124: the run's four tools (PD-MCP-005 adds the stop), all strict, none with an authority field.
    server.registerTool(
      'rotaris_start_run',
      {
        title: 'Start a run',
        description: 'Start a run of the Rotaris workspace the desktop has open, and return its handle. A new run accepts `profileName`, the run profile to start with (null for Standard, absent for the workspace’s default); the answer lists the names available, an unknown one is refused with them, and status reports the run’s own. A caller sets the prompt and, optionally, `goal`: a session goal the run is held to, exactly as `/goal` sets one at the desktop. The agent is given the goal as its condition for finishing, and after it answers a check sends it back to work while the goal is unmet, a bounded number of times. With `run`, the handle of a run this surface started and which has ended, the prompt is a follow-up in that run’s session and begins from its conversation; the call answers a new handle. Nothing else may be set: the workspace, the sandbox mode, the permission model and the run type come from the open desktop session and are never chosen here. At most one externally started run is active at a time; a call while one is active is refused with a stated reason and never queued.',
        inputSchema: InboundStartRunInputSchema,
        outputSchema: StartRunOutputSchema,
      },
      async (args) => toolResult(await callInboundTool(deps.ask, 'rotaris_start_run', args)),
    );
    server.registerTool(
      'rotaris_run_status',
      {
        title: 'Read a run’s status',
        description: 'Read the state and the stop reason of a run this surface started, in the product’s own status vocabulary. Use actions with rotaris_control_run. A plan_decision or awaitingInput needs a person at the desktop. Once the run has ended, `result` carries the answer its agent closed with, where it gave one. Only a handle `rotaris_start_run` returned is answered; another session’s id is not.',
        inputSchema: InboundRunStatusInputSchema,
        outputSchema: InboundRunStatusSchema,
      },
      async (args) => toolResult(await callInboundTool(deps.ask, 'rotaris_run_status', args)),
    );
    // PD-MCP-007
    server.registerTool(
      'rotaris_control_run',
      {
        title: 'Control an active run',
        description: 'Use the same run handle and an action listed by rotaris_run_status. Pause with pause, or steer the running root agent with steer and text. At a pause use continue to resume unfinished work. At a message limit continue keeps the limit, double raises it twofold and resumes. Check status again after acceptance. Decisions and approvals stay at the desktop.',
        inputSchema: InboundControlRunInputSchema,
        outputSchema: ControlOutputSchema,
      },
      async (args) => toolResult(await callInboundTool(deps.ask, 'rotaris_control_run', args)),
    );
    // PD-MCP-005 clause 2: the third tool. It stops the caller's own run and answers nothing else.
    server.registerTool(
      'rotaris_stop_run',
      {
        title: 'Stop a run',
        description: 'Stop a run this surface started, as the Stop control at the desktop stops it. The run comes to rest on its own terms and `rotaris_run_status` then reads its end; a second call while the stop is pending forces it. Only a handle `rotaris_start_run` returned is accepted, and only while its run is running.',
        inputSchema: InboundStopRunInputSchema,
        outputSchema: StopRunOutputSchema,
      },
      async (args) => toolResult(await callInboundTool(deps.ask, 'rotaris_stop_run', args)),
    );
    // PD-ORCH-024 clause 7: the project chat's two. A post is the ask a person would type on the Overview: the coordinator
    // routes it, and every session it becomes is an ordinary one under the chat's own bounds (three at once, twenty waiting).
    server.registerTool(
      'rotaris_project_chat_post',
      {
        title: 'Post an ask to the project chat',
        description: 'Post an ask to the project chat of the workspace the desktop has open, and return the chat ledger. The coordinator routes the ask into sessions of their own (at most four per ask), each an ordinary run under the desktop’s own sandbox and permission model; at most three such sessions run at once and further ones wait in a visible queue. The text is the only thing a caller may set. Approvals and questions are answered by a person at the desktop. Read progress and each session’s closing report with `rotaris_project_chat_read`.',
        inputSchema: InboundProjectChatPostInputSchema,
        outputSchema: ProjectChatOutputSchema,
      },
      async (args) => toolResult(await callInboundTool(deps.ask, 'rotaris_project_chat_post', args)),
    );
    server.registerTool(
      'rotaris_project_chat_read',
      {
        title: 'Read the project chat',
        description: 'Read the project chat ledger of the workspace the desktop has open: the asks, the coordinator’s replies, each session an ask became (queued, started or refused, with its session id once started) and the report recorded when a session’s run ended (status, stop reason, summary, cost).',
        inputSchema: InboundProjectChatReadInputSchema,
        outputSchema: ProjectChatOutputSchema,
      },
      async (args) => toolResult(await callInboundTool(deps.ask, 'rotaris_project_chat_read', args)),
    );
    return server;
  }, { onerror: (error) => deps.log(`inbound surface: ${error.message}`, 'warn') });

  return {
    fetch: async (request: Request): Promise<Response> => {
      // 1. REQ-MCP-122: Origin and Host against loopback, before anything is served.
      const guard = checkInboundRequest({ host: request.headers.get('host'), origin: request.headers.get('origin') });
      if (!guard.ok) {
        deps.log(`inbound surface refused a request: ${guard.detail} (${guard.reason}, REQ-MCP-122)`, 'warn');
        return forbiddenResponse('Forbidden: this surface serves loopback only.');
      }
      // 2. REQ-MCP-121: the bearer token, before the request reaches the run host.
      if (!deps.token.accepts(request.headers.get('authorization'))) {
        deps.log('inbound surface refused a request: no valid bearer token (REQ-MCP-121)', 'warn');
        return unauthorizedResponse('Unauthorized: a current bearer token is required.');
      }
      // 3. The exchange itself.
      return handler.fetch(request);
    },
    close: () => handler.close(),
  };
}

/** One tool result: the text a caller reads, and the structured content when the call produced a shape. */
function toolResult(outcome: { readonly isError: boolean; readonly text: string; readonly structured?: unknown }): { readonly content: { readonly type: 'text'; readonly text: string }[]; readonly isError?: boolean; readonly structuredContent?: Record<string, unknown> } {
  const base = { content: [{ type: 'text' as const, text: outcome.text }] };
  if (outcome.isError) return { ...base, isError: true };
  return outcome.structured === undefined ? base : { ...base, structuredContent: outcome.structured as Record<string, unknown> };
}
