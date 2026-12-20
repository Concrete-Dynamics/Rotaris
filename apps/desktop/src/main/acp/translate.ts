import type { AcpPermissionResponse, AcpTurnEnd, ApprovalOption, ApprovalPayload, QuestionPrompt, TranscriptRow } from '@rotaris/contracts';
import { APPROVAL_OPTIONS } from '@rotaris/contracts';

/**
 * THE TRANSLATION (PD-MCP-006; ADR-0069 points 9, 10 and 11): what the run host already publishes, as the ACP v1 updates
 * a client reads. Pure: no I/O, no clock. The run host publishes whole rows from `earliestChanged` on, on a 50 ms growth
 * tick, never token deltas, so the tracker keeps, per row, what it has already said and says only the rest. Every value it
 * builds is held to the official ACP schema by `translate.test.ts`.
 */

/** One `session/update`'s `update` object. */
export type AcpUpdate = Record<string, unknown> & { readonly sessionUpdate: string };

/** ACP's tool kinds for the product's own tool names; anything else is `other`. */
export function toolKindFor(toolName: string): string {
  if (['read_file', 'haet_read', 'git_read', 'artifact_read', 'artifact_list', 'background_output'].includes(toolName)) return 'read';
  if (['write_file', 'haet_edit', 'haet', 'artifact_write'].includes(toolName)) return 'edit';
  if (['grep', 'glob'].includes(toolName)) return 'search';
  if (['terminal', 'git_commit', 'workflow'].includes(toolName)) return 'execute';
  if (toolName === 'fetch') return 'fetch';
  if (toolName === 'todo') return 'think';
  return 'other';
}

/** ACP's tool status for a row's `toolStatus` (REQ-MONITOR-105's four). */
function statusFor(toolStatus: string | undefined): string {
  if (toolStatus === 'ok') return 'completed';
  if (toolStatus === 'failed' || toolStatus === 'blocked') return 'failed';
  return 'in_progress';
}

/** A tool's raw input: the JSON its arguments were, or the string as it stood when it is not JSON. */
function parsedInput(input: string | undefined): unknown {
  if (input === undefined || input === '') return undefined;
  try {
    return JSON.parse(input) as unknown;
  } catch {
    return input;
  }
}

/** A title a person can read: the tool's name and its most telling argument, cut short. */
function titleFor(toolName: string, input: unknown): string {
  if (input !== null && typeof input === 'object' && !Array.isArray(input)) {
    const args = input as Record<string, unknown>;
    for (const key of ['path', 'command', 'pattern', 'url', 'query', 'file']) {
      const v = args[key];
      if (typeof v === 'string' && v !== '') return `${toolName} ${v.length > 120 ? `${v.slice(0, 117)}...` : v}`;
    }
  }
  return toolName;
}

interface TextCursor { readonly kind: 'text'; sent: string; rewritten: boolean; settledSent: boolean }
interface ToolCursor { readonly kind: 'tool'; readonly toolCallId: string; readonly toolName: string; status: string; outputSent: boolean }
type Cursor = TextCursor | ToolCursor;

export interface RowTrackerOptions {
  /** The longest tool output, in characters, carried in one update; the rest is said to be omitted. */
  readonly maxTextChars: number;
}

/** Per-session: what has been said about each row. */
export class RowTracker {
  readonly #cursors = new Map<number, Cursor>();
  readonly #maxTextChars: number;

  constructor(options: RowTrackerOptions) {
    this.#maxTextChars = options.maxTextChars;
  }

  #bounded(text: string): string {
    if (text.length <= this.#maxTextChars) return text;
    return `${text.slice(0, this.#maxTextChars)}\n[${text.length - this.#maxTextChars} characters omitted]`;
  }

  /**
   * The updates one increment's rows owe. `replay` is a `session/load`: the user's own rows are said too, as
   * `user_message_chunk`; in a live stream the client already holds the prompt it sent, so a `user` row is not echoed.
   */
  apply(_earliestChanged: number, rows: readonly TranscriptRow[], replay: boolean): AcpUpdate[] {
    const out: AcpUpdate[] = [];
    for (const r of rows) {
      if (r.kind === 'agent' || r.kind === 'thinking' || (r.kind === 'user' && replay)) out.push(...this.#text(r));
      else if (r.kind === 'tool') out.push(...this.#tool(r));
      else if (r.kind === 'diff') out.push(...this.#diff(r));
    }
    return out;
  }

  #text(r: TranscriptRow): AcpUpdate[] {
    const sessionUpdate = r.kind === 'agent' ? 'agent_message_chunk' : r.kind === 'thinking' ? 'agent_thought_chunk' : 'user_message_chunk';
    const chunk = (text: string, messageId: string): AcpUpdate => ({ sessionUpdate, content: { type: 'text', text }, messageId });
    let c = this.#cursors.get(r.index);
    if (c === undefined || c.kind !== 'text') {
      c = { kind: 'text', sent: '', rewritten: false, settledSent: false };
      this.#cursors.set(r.index, c);
    }
    if (c.settledSent) return [];
    if (!c.rewritten && r.body.startsWith(c.sent)) {
      const delta = r.body.slice(c.sent.length);
      c.sent = r.body;
      if (r.settled) c.settledSent = true;
      return delta === '' ? [] : [chunk(delta, `row-${r.index}`)];
    }
    // The body no longer extends what was said (the run's final text replaced its stream): said once, whole, when settled.
    c.rewritten = true;
    if (!r.settled) return [];
    c.settledSent = true;
    c.sent = r.body;
    return r.body === '' ? [] : [chunk(r.body, `row-${r.index}-final`)];
  }

  #tool(r: TranscriptRow): AcpUpdate[] {
    const toolName = r.toolName ?? r.body;
    const status = statusFor(r.toolStatus);
    const output = r.output ?? (r.blockedReason !== undefined ? r.blockedReason : undefined);
    const content = output === undefined || output === '' ? undefined : [{ type: 'content', content: { type: 'text', text: this.#bounded(output) } }];
    const ended = status === 'completed' || status === 'failed';
    const c = this.#cursors.get(r.index);
    if (c === undefined || c.kind !== 'tool') {
      const toolCallId = r.callKey ?? `row-${r.index}`;
      const input = parsedInput(r.input);
      this.#cursors.set(r.index, { kind: 'tool', toolCallId, toolName, status, outputSent: ended && content !== undefined });
      return [{
        sessionUpdate: 'tool_call', toolCallId, title: titleFor(toolName, input), kind: toolKindFor(toolName), status,
        ...(input === undefined ? {} : { rawInput: input }),
        ...(ended && content !== undefined ? { rawOutput: { output: this.#bounded(output!) }, content } : {}),
      }];
    }
    if (c.status === status && (c.outputSent || !ended)) return [];
    c.status = status;
    const withOutput = ended && content !== undefined && !c.outputSent;
    if (withOutput) c.outputSent = true;
    return [{ sessionUpdate: 'tool_call_update', toolCallId: c.toolCallId, status, ...(withOutput ? { rawOutput: { output: this.#bounded(output!) }, content } : {}) }];
  }

  #diff(r: TranscriptRow): AcpUpdate[] {
    if (this.#cursors.has(r.index) || r.callKey === undefined || r.diff === undefined) return [];
    this.#cursors.set(r.index, { kind: 'text', sent: r.diff, rewritten: false, settledSent: true });
    return [{ sessionUpdate: 'tool_call_update', toolCallId: r.callKey, content: [{ type: 'content', content: { type: 'text', text: this.#bounded(r.diff) } }] }];
  }

  /** The running call an approval of `toolName` is about: the newest unsettled call of that tool, or none. */
  runningCallFor(toolName: string): string | null {
    let found: string | null = null;
    let at = -1;
    for (const [index, c] of this.#cursors) if (c.kind === 'tool' && c.toolName === toolName && c.status === 'in_progress' && index > at) { found = c.toolCallId; at = index; }
    return found;
  }
}

/** The ACP stop reason a turn's end answers with; `null` for a failure, which is answered as an error instead. */
export function stopReasonFor(end: AcpTurnEnd): string | null {
  if (end === 'completed') return 'end_turn';
  if (end === 'limit') return 'max_turn_requests';
  if (end === 'cancelled') return 'cancelled';
  return null;
}

/** The desktop dialog's three answers, and only those (ADR-0069 point 9; ADR-0019). Nothing here writes a rule. */
const PERMISSION_OPTIONS: readonly { readonly optionId: ApprovalOption; readonly name: string; readonly kind: string }[] = [
  { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'session', name: 'Allow for this session', kind: 'allow_always' },
  { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
];

export interface AcpPermissionRequest {
  readonly sessionId: string;
  readonly toolCall: Record<string, unknown> & { readonly toolCallId: string };
  readonly options: readonly { readonly optionId: string; readonly name: string; readonly kind: string }[];
  /** The product's own approval id, so a client's log and the desktop's dialog can be matched (ADR-0069 point 13). */
  readonly _meta: { readonly rotaris: { readonly approvalRequestId: string } };
}

/** `session/request_permission`'s params for an approval; `toolCallId` is the running call it is about, when one is known. */
export function permissionRequestFor(sessionId: string, approval: ApprovalPayload, toolCallId: string | null): AcpPermissionRequest {
  return {
    sessionId,
    toolCall: {
      toolCallId: toolCallId ?? `approval-${approval.request_id}`,
      title: `${approval.tool_name}: ${approval.argument_summary || approval.command}`.slice(0, 200),
      kind: toolKindFor(approval.tool_name),
      status: 'pending',
      rawInput: { command: approval.command, summary: approval.argument_summary, reason: approval.reason, rule: approval.rule_id },
    },
    options: PERMISSION_OPTIONS,
    _meta: { rotaris: { approvalRequestId: approval.request_id } },
  };
}

/** The desktop answer a client's permission response names; `null` for a cancelled outcome or an option never offered. */
export function optionFromPermissionResponse(response: AcpPermissionResponse): ApprovalOption | null {
  if (response.outcome.outcome !== 'selected') return null;
  const id = response.outcome.optionId;
  return (APPROVAL_OPTIONS as readonly string[]).includes(id) ? (id as ApprovalOption) : null;
}

// PD-MCP-006 revision 2: a second step may itself be named e.g. lib__other.
function otherField(prompt: QuestionPrompt, id: string): string {
  let key = `${id}__other`;
  while (prompt.steps.some((step) => step.id === key)) key += '_';
  return key;
}

export interface AcpElicitationRequest {
  readonly sessionId: string;
  readonly mode: 'form';
  readonly message: string;
  readonly requestedSchema: { readonly type: 'object'; readonly title: string; readonly properties: Record<string, Record<string, unknown>>; readonly required: string[] };
}

/**
 * A question prompt as one flat form (ADR-0069 point 10): each step a string field — an enum of its options' labels when
 * it has options, with a second free-text field beside it when the step also allows free text.
 */
export function elicitationFor(sessionId: string, prompt: QuestionPrompt): AcpElicitationRequest {
  const properties: Record<string, Record<string, unknown>> = Object.create(null) as Record<string, Record<string, unknown>>;
  for (const step of prompt.steps) {
    if (step.options.length > 0) {
      properties[step.id] = { type: 'string', title: step.title, ...(step.description === '' ? {} : { description: step.description }), oneOf: step.options.map((o) => ({ const: o.label, title: o.description === '' ? o.label : `${o.label} — ${o.description}` })) };
      if (step.allow_freeform) properties[otherField(prompt, step.id)] = { type: 'string', title: `${step.title} (other, in your own words)` };
    } else {
      properties[step.id] = { type: 'string', title: step.title, ...(step.description === '' ? {} : { description: step.description }) };
    }
  }
  return {
    sessionId,
    mode: 'form',
    message: prompt.steps.length === 1 ? prompt.steps[0]!.title : `The run asks ${prompt.steps.length} questions.`,
    requestedSchema: { type: 'object', title: 'The run asks', properties, required: [] },
  };
}

/** An accepted form, read back as the desktop's question answer: a chosen label, or the step's free text. */
export function answersFromElicitation(prompt: QuestionPrompt, content: Record<string, unknown>): { selected: Record<string, string>; freeform: Record<string, string> } {
  const selected = Object.create(null) as Record<string, string>;
  const freeform = Object.create(null) as Record<string, string>;
  for (const step of prompt.steps) {
    const value = content[step.id];
    const other = step.allow_freeform && step.options.length > 0 ? content[otherField(prompt, step.id)] : undefined;
    if (typeof other === 'string' && other.trim() !== '') freeform[step.id] = other;
    else if (typeof value === 'string' && step.options.some((o) => o.label === value)) selected[step.id] = value;
    else if (typeof value === 'string' && value.trim() !== '' && step.allow_freeform) freeform[step.id] = value;
  }
  return { selected, freeform };
}
