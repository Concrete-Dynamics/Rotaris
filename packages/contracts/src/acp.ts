import { z } from 'zod';
import { FREE_TEXT_MAX, NAME_MAX, PATH_MAX } from './limits.js';

/**
 * THE ACP WIRE THE BRIDGE READS (PD-MCP-006; ADR-0069 points 2 and 14). The Agent Client Protocol, version 1, as the
 * protocol's own pages state it on 2026-12-16 (`docs/architecture/acp-server-plan.md` §1): newline-delimited JSON-RPC 2.0
 * on the bridge's standard streams. Only the subset this product serves is read here, and every object is read LOOSELY:
 * a newer client's extra fields and `_meta` pass through unread, as the protocol's extensibility rules require, while a
 * field the bridge relies on is held to its stated type. What the bridge WRITES is built by its own functions and held
 * to the official schema by the conformance test, not by these schemas.
 */

/** The protocol version this product speaks (ACP v1, the stable line; v2 is a preview, not frozen). */
export const ACP_PROTOCOL_VERSION = 1 as const;

/** PD-MCP-006 clause 5: the ACP sessions that may be active at once, across every connection. */
export const ACP_MAX_SESSIONS = 4;

/**
 * ADR-0069 point 14: the longest message the bridge reads from its client, and the longest frame the endpoint reads from a
 * bridge. The protocol states no maximum; 4 MiB holds a prompt at `FREE_TEXT_MAX` four times over as JSON.
 */
export const ACP_MAX_MESSAGE_BYTES = 4 * 1024 * 1024;

/** The one argument that makes the shipped executable a bridge (PD-MCP-006 clause 1; REQ-STARTUP-015 narrowed). */
export const ACP_ARGUMENT = '--acp' as const;

/** PD-MCP-006 clause 2: the persisted switch, a preference main owns (ADR-0069 point 4). */
export const ACP_ENABLED_PREFERENCE = 'acp/enabled' as const;

/** The JSON-RPC and ACP error codes of the v1 error page (`-32800` and the `-32000` range are ACP's). */
export const ACP_ERROR = Object.freeze({
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  requestCancelled: -32800,
  authRequired: -32000,
  resourceNotFound: -32002,
});

/**
 * The product's own error codes, outside the ranges JSON-RPC and ACP reserve (ADR-0069 point 14): a refusal the product
 * states in words, carried in `message`, with `data.reason` naming the class.
 */
export const ACP_ROTARIS_ERROR = Object.freeze({
  /** Four ACP sessions are already active (PD-MCP-006 clause 5); the request is refused, never queued. */
  limit: -31001,
  /** The product refused the act and says why (a directory no workspace holds, a start the run host refused). */
  refused: -31002,
  /** The running instance cannot be reached, or ACP is switched off there. */
  unavailable: -31003,
  /** A prompt turn is already open in this session. */
  busy: -31004,
});

/** A JSON-RPC id: a string, an integer, or null. */
export const AcpJsonRpcIdSchema = z.union([z.string().max(NAME_MAX), z.number().int(), z.null()]);
export type AcpJsonRpcId = z.infer<typeof AcpJsonRpcIdSchema>;

const JsonRpcErrorSchema = z.looseObject({ code: z.number().int(), message: z.string(), data: z.unknown().optional() });

/** One JSON-RPC 2.0 message: a request, a notification, a result or an error. Anything else is an invalid request. */
export const AcpJsonRpcMessageSchema = z.union([
  z.looseObject({ jsonrpc: z.literal('2.0'), id: AcpJsonRpcIdSchema, method: z.string().min(1).max(NAME_MAX), params: z.unknown().optional() }),
  z.looseObject({ jsonrpc: z.literal('2.0'), method: z.string().min(1).max(NAME_MAX), params: z.unknown().optional() }),
  z.looseObject({ jsonrpc: z.literal('2.0'), id: AcpJsonRpcIdSchema, result: z.unknown() }),
  z.looseObject({ jsonrpc: z.literal('2.0'), id: AcpJsonRpcIdSchema, error: JsonRpcErrorSchema }),
]);
export type AcpJsonRpcMessage = z.infer<typeof AcpJsonRpcMessageSchema>;

/** Whether a path is absolute on either platform family: `/…`, `C:\…`/`C:/…`, or a UNC `\\server\share`. */
export function isAbsoluteAcpPath(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\');
}

const AbsolutePathSchema = z.string().min(1).max(PATH_MAX).refine(isAbsoluteAcpPath, { message: 'must be an absolute path' });
const SessionIdSchema = z.string().min(1).max(NAME_MAX);

/** `Implementation`: the name and version a client or agent states about itself. */
export const AcpImplementationSchema = z.looseObject({ name: z.string().max(NAME_MAX), title: z.string().max(NAME_MAX).nullable().optional(), version: z.string().max(NAME_MAX) });
export type AcpImplementation = z.infer<typeof AcpImplementationSchema>;

/** `initialize`'s params. `protocolVersion` is a uint16; the client's capabilities are read only where the bridge acts on them. */
export const AcpInitializeParamsSchema = z.looseObject({
  protocolVersion: z.number().int().min(0).max(65_535),
  clientCapabilities: z.looseObject({
    elicitation: z.looseObject({ form: z.looseObject({}).nullable().optional(), url: z.looseObject({}).nullable().optional() }).nullable().optional(),
  }).nullable().optional(),
  clientInfo: AcpImplementationSchema.nullable().optional(),
});
export type AcpInitializeParams = z.infer<typeof AcpInitializeParamsSchema>;

/** A content block as a client sends it in a prompt or a system prompt. Only `type` is read here; `promptText` reads the rest. */
export const AcpContentBlockSchema = z.looseObject({ type: z.string().min(1).max(NAME_MAX) });
export type AcpContentBlock = z.infer<typeof AcpContentBlockSchema>;

/** `SystemPrompt`: client-provided instructions, `append` being the only mode this product supports (ADR-0069 point 12). */
export const AcpSystemPromptSchema = z.looseObject({ mode: z.string().min(1).max(NAME_MAX), content: z.array(AcpContentBlockSchema).max(64) });

const McpServersSchema = z.array(z.unknown()).max(256).nullable().optional().transform((v) => v ?? []);

export const AcpNewSessionParamsSchema = z.looseObject({
  /** PD-CONFIG-020 clause 5: the run profile, null for Standard. Every level may be null, as ACP's own optional fields may. */
  _meta: z.looseObject({ rotaris: z.looseObject({ profileName: z.string().min(1).max(100).nullable().optional() }).nullable().optional() }).nullable().optional(),
  cwd: AbsolutePathSchema,
  mcpServers: McpServersSchema,
  additionalDirectories: z.array(z.string().max(PATH_MAX)).max(64).nullable().optional(),
  systemPrompt: AcpSystemPromptSchema.nullable().optional(),
});
export type AcpNewSessionParams = z.infer<typeof AcpNewSessionParamsSchema>;

/** `session/load` and `session/resume` take the same params; one replays the history and the other does not. */
export const AcpLoadSessionParamsSchema = z.looseObject({
  sessionId: SessionIdSchema,
  cwd: AbsolutePathSchema,
  mcpServers: McpServersSchema,
  additionalDirectories: z.array(z.string().max(PATH_MAX)).max(64).nullable().optional(),
  systemPrompt: AcpSystemPromptSchema.nullable().optional(),
});
export type AcpLoadSessionParams = z.infer<typeof AcpLoadSessionParamsSchema>;

export const AcpCloseSessionParamsSchema = z.looseObject({ sessionId: SessionIdSchema });
export const AcpListSessionsParamsSchema = z.looseObject({ cwd: z.string().max(PATH_MAX).nullable().optional(), cursor: z.string().max(NAME_MAX).nullable().optional() });
export const AcpPromptParamsSchema = z.looseObject({ sessionId: SessionIdSchema, prompt: z.array(AcpContentBlockSchema).max(1024) });
export type AcpPromptParams = z.infer<typeof AcpPromptParamsSchema>;
export const AcpCancelParamsSchema = z.looseObject({ sessionId: SessionIdSchema });
export const AcpSetModeParamsSchema = z.looseObject({ sessionId: SessionIdSchema, modeId: z.string().min(1).max(NAME_MAX) });
export const AcpSetConfigOptionParamsSchema = z.looseObject({ sessionId: SessionIdSchema, configId: z.string().min(1).max(NAME_MAX), value: z.union([z.string().max(NAME_MAX), z.boolean()]) });

/** The client's answer to `session/request_permission`. */
export const AcpPermissionResponseSchema = z.looseObject({
  outcome: z.union([
    z.looseObject({ outcome: z.literal('selected'), optionId: z.string().min(1).max(NAME_MAX) }),
    z.looseObject({ outcome: z.literal('cancelled') }),
  ]),
});
export type AcpPermissionResponse = z.infer<typeof AcpPermissionResponseSchema>;

/** The client's answer to `elicitation/create`: accept (with the form's content), decline, cancel, or a later action. */
export const AcpElicitationResponseSchema = z.looseObject({
  action: z.string().min(1).max(NAME_MAX),
  content: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type AcpElicitationResponse = z.infer<typeof AcpElicitationResponseSchema>;

/**
 * A prompt's blocks as the one text a run takes (ADR-0069 point 11). `text` is the baseline every agent accepts, and a
 * `resource_link` is baseline too: it is given to the run as a reference line, not fetched — the run reads files through
 * its own gated tools. Image, audio and embedded resources are not advertised (`promptCapabilities` all false), so a
 * client that sends one is refused rather than silently shortened.
 */
export function promptText(blocks: readonly AcpContentBlock[]): { readonly ok: true; readonly text: string } | { readonly ok: false; readonly reason: string } {
  const parts: string[] = [];
  for (const block of blocks) {
    const b = block as Record<string, unknown>;
    if (block.type === 'text' && typeof b['text'] === 'string') parts.push(b['text']);
    else if (block.type === 'resource_link' && typeof b['uri'] === 'string') parts.push(`Referenced: ${typeof b['name'] === 'string' ? b['name'] : b['uri']} <${b['uri']}>`);
    else return { ok: false, reason: `content of type ${block.type} is not accepted by this agent` };
  }
  const text = parts.join('\n\n');
  if (text.trim() === '') return { ok: false, reason: 'the prompt is empty' };
  if (text.length > FREE_TEXT_MAX) return { ok: false, reason: `the prompt is longer than ${FREE_TEXT_MAX} characters` };
  return { ok: true, text };
}

/**
 * What Settings shows of the ACP surface (PD-MCP-006 clause 2): whether the switch is on, whether the endpoint listens,
 * the connections open, the sessions holding a slot of the four, and why it could not be switched on, when it could not.
 */
export const AcpSurfaceStateSchema = z.object({
  enabled: z.boolean(),
  listening: z.boolean(),
  connections: z.number().int().nonnegative(),
  active: z.number().int().nonnegative(),
  max: z.number().int().positive(),
  problem: z.string().max(FREE_TEXT_MAX).nullable(),
});
export type AcpSurfaceState = z.infer<typeof AcpSurfaceStateSchema>;
