import { describe, expect, it } from 'vitest';
import {
  ACP_ERROR, ACP_MAX_MESSAGE_BYTES, ACP_MAX_SESSIONS, ACP_PROTOCOL_VERSION, AcpCancelParamsSchema, AcpCloseSessionParamsSchema,
  AcpElicitationResponseSchema, AcpInitializeParamsSchema, AcpJsonRpcMessageSchema, AcpListSessionsParamsSchema, AcpLoadSessionParamsSchema,
  AcpNewSessionParamsSchema, AcpPermissionResponseSchema, AcpPromptParamsSchema, AcpSetConfigOptionParamsSchema, AcpSetModeParamsSchema,
  isAbsoluteAcpPath, promptText,
} from './acp.js';
import { RunHostRequestSchema } from './process-protocol.js';

/** PD-MCP-006 / ADR-0069 point 14: the ACP v1 subset the bridge reads, as the protocol states it (plan §1). */
describe('the ACP v1 wire the bridge reads', () => {
  it('pins protocol version 1, the four-session cap and a 4 MiB message bound', () => {
    expect(ACP_PROTOCOL_VERSION).toBe(1);
    expect(ACP_MAX_SESSIONS).toBe(4);
    expect(ACP_MAX_MESSAGE_BYTES).toBe(4 * 1024 * 1024);
  });

  it('PD-CONFIG-020 clause 5: takes a session that names no run profile in any of the ways ACP lets a field be left out', () => {
    for (const meta of [{}, { _meta: null }, { _meta: {} }, { _meta: { other: 1 } }, { _meta: { rotaris: null } }, { _meta: { rotaris: {} } }]) {
      const parsed = AcpNewSessionParamsSchema.safeParse({ cwd: '/w', ...meta });
      expect(parsed.success, JSON.stringify(meta)).toBe(true);
      expect(parsed.data?._meta?.rotaris?.profileName).toBeUndefined();
    }
    expect(AcpNewSessionParamsSchema.parse({ cwd: '/w', _meta: { rotaris: { profileName: null } } })._meta?.rotaris?.profileName).toBeNull();
    expect(AcpNewSessionParamsSchema.parse({ cwd: '/w', _meta: { rotaris: { profileName: 'Planning' } } })._meta?.rotaris?.profileName).toBe('Planning');
    expect(AcpNewSessionParamsSchema.safeParse({ cwd: '/w', _meta: { rotaris: { profileName: 7 } } }).success).toBe(false);
  });

  it('names the eight error codes of the v1 error page', () => {
    expect(ACP_ERROR).toEqual({ parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603, requestCancelled: -32800, authRequired: -32000, resourceNotFound: -32002 });
  });

  it('reads JSON-RPC requests, notifications and responses, and refuses a message that is none of them', () => {
    expect(AcpJsonRpcMessageSchema.safeParse({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } }).success).toBe(true);
    expect(AcpJsonRpcMessageSchema.safeParse({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: 's' } }).success).toBe(true);
    expect(AcpJsonRpcMessageSchema.safeParse({ jsonrpc: '2.0', id: 'a', result: { outcome: { outcome: 'cancelled' } } }).success).toBe(true);
    expect(AcpJsonRpcMessageSchema.safeParse({ jsonrpc: '2.0', id: 3, error: { code: -32601, message: 'no' } }).success).toBe(true);
    expect(AcpJsonRpcMessageSchema.safeParse({ jsonrpc: '1.0', id: 1, method: 'x' }).success).toBe(false);
    expect(AcpJsonRpcMessageSchema.safeParse({ jsonrpc: '2.0' }).success).toBe(false);
    expect(AcpJsonRpcMessageSchema.safeParse([1, 2]).success).toBe(false);
  });

  it('reads initialize with or without client information and keeps the elicitation capability', () => {
    const full = AcpInitializeParamsSchema.parse({ protocolVersion: 1, clientCapabilities: { fs: { readTextFile: true }, elicitation: { form: {} } }, clientInfo: { name: 'zed', title: 'Zed', version: '1.0.0' }, _meta: { x: 1 } });
    expect(full.clientInfo?.name).toBe('zed');
    expect(full.clientCapabilities?.elicitation?.form).toEqual({});
    expect(AcpInitializeParamsSchema.parse({ protocolVersion: 7 }).protocolVersion).toBe(7);
    expect(AcpInitializeParamsSchema.safeParse({}).success).toBe(false);
    expect(AcpInitializeParamsSchema.safeParse({ protocolVersion: 1.5 }).success).toBe(false);
    expect(AcpInitializeParamsSchema.safeParse({ protocolVersion: -1 }).success).toBe(false);
  });

  it('requires an absolute cwd on every session lifecycle request', () => {
    expect(AcpNewSessionParamsSchema.safeParse({ cwd: '/work/tree', mcpServers: [] }).success).toBe(true);
    expect(AcpNewSessionParamsSchema.safeParse({ cwd: 'C:\\work\\tree', mcpServers: [] }).success).toBe(true);
    expect(AcpNewSessionParamsSchema.safeParse({ cwd: 'work/tree', mcpServers: [] }).success).toBe(false);
    expect(AcpNewSessionParamsSchema.parse({ cwd: '/w' }).mcpServers).toEqual([]);
    expect(AcpLoadSessionParamsSchema.safeParse({ sessionId: 's', cwd: '/w', mcpServers: [] }).success).toBe(true);
    expect(AcpLoadSessionParamsSchema.safeParse({ sessionId: '', cwd: '/w', mcpServers: [] }).success).toBe(false);
    expect(isAbsoluteAcpPath('/a')).toBe(true);
    expect(isAbsoluteAcpPath('\\\\server\\share')).toBe(true);
    expect(isAbsoluteAcpPath('./a')).toBe(false);
  });

  it('reads a system prompt in any mode and leaves the refusal of an unsupported mode to the bridge', () => {
    const p = AcpNewSessionParamsSchema.parse({ cwd: '/w', mcpServers: [], systemPrompt: { mode: 'override', content: [{ type: 'text', text: 'x' }] } });
    expect(p.systemPrompt?.mode).toBe('override');
  });

  it('reads the remaining requests and notifications', () => {
    expect(AcpPromptParamsSchema.safeParse({ sessionId: 's', prompt: [{ type: 'text', text: 'fix it' }] }).success).toBe(true);
    expect(AcpPromptParamsSchema.safeParse({ sessionId: 's', prompt: 'fix it' }).success).toBe(false);
    expect(AcpCancelParamsSchema.safeParse({ sessionId: 's' }).success).toBe(true);
    expect(AcpCloseSessionParamsSchema.safeParse({ sessionId: 's' }).success).toBe(true);
    expect(AcpListSessionsParamsSchema.safeParse({}).success).toBe(true);
    expect(AcpListSessionsParamsSchema.safeParse({ cwd: null, cursor: null }).success).toBe(true);
    expect(AcpSetModeParamsSchema.safeParse({ sessionId: 's', modeId: 'restricted' }).success).toBe(true);
    expect(AcpSetConfigOptionParamsSchema.safeParse({ sessionId: 's', configId: 'model', value: 'small' }).success).toBe(true);
  });

  it('reads the client\'s answers to a permission request and to an elicitation', () => {
    expect(AcpPermissionResponseSchema.parse({ outcome: { outcome: 'selected', optionId: 'once' } }).outcome).toEqual({ outcome: 'selected', optionId: 'once' });
    expect(AcpPermissionResponseSchema.parse({ outcome: { outcome: 'cancelled' } }).outcome.outcome).toBe('cancelled');
    expect(AcpPermissionResponseSchema.safeParse({ outcome: { outcome: 'selected' } }).success).toBe(false);
    expect(AcpElicitationResponseSchema.parse({ action: 'accept', content: { a: 'x' } }).action).toBe('accept');
    expect(AcpElicitationResponseSchema.parse({ action: 'decline' }).action).toBe('decline');
  });

  it('turns a prompt into text: text blocks verbatim, a resource link as a reference, anything else refused', () => {
    expect(promptText([{ type: 'text', text: 'one' }, { type: 'text', text: 'two' }])).toEqual({ ok: true, text: 'one\n\ntwo' });
    expect(promptText([{ type: 'resource_link', uri: 'file:///w/a.ts', name: 'a.ts' }])).toEqual({ ok: true, text: 'Referenced: a.ts <file:///w/a.ts>' });
    expect(promptText([{ type: 'image', data: 'xx', mimeType: 'image/png' }])).toEqual({ ok: false, reason: 'content of type image is not accepted by this agent' });
    expect(promptText([])).toEqual({ ok: false, reason: 'the prompt is empty' });
  });
});

/** PD-MCP-006 clause 8: the run host's requests carry a client's choices only as the presets and a model key. */
describe('the run host\'s start and follow-up carry a chosen mode and model', () => {
  it('admits a preset and a model key on both, and refuses a mode that is not a preset', () => {
    for (const kind of ['session.start', 'session.prompt'] as const) {
      const base = kind === 'session.start' ? { kind, workspaceId: 'ws-1', prompt: 'p' } : { kind, sessionId: 'S1', prompt: 'p' };
      expect(RunHostRequestSchema.safeParse({ ...base, permissionMode: 'restricted', entryModel: 'small' }).success).toBe(true);
      expect(RunHostRequestSchema.safeParse({ ...base, permissionMode: 'everything' }).success).toBe(false);
      expect(RunHostRequestSchema.safeParse({ ...base, entryModel: '' }).success).toBe(false);
    }
  });
});
