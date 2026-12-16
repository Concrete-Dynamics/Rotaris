import { describe, expect, it } from 'vitest';
import {
  ACP_ENDPOINT_KIND, ACP_REFUSAL_CODES, AcpEndpointToMainSchema, AcpLinkDownFrameSchema, AcpLinkEventSchema, AcpLinkReplySchema,
  AcpLinkRequestSchema, AcpLinkUpFrameSchema, AcpMainToEndpointSchema,
} from './acp-link.js';
import { CONTRACT_SCHEMA_VERSION } from './version.js';

const TOKEN = 'k'.repeat(43);

/** PD-MCP-006 / ADR-0069 points 2, 3 and 5: the product's own link between a bridge, the endpoint and main. */
describe('the ACP link', () => {
  it('reads a hello first, then requests, and refuses a frame that is neither', () => {
    expect(AcpLinkUpFrameSchema.safeParse({ kind: 'hello', v: CONTRACT_SCHEMA_VERSION, token: TOKEN, client: { name: 'zed', title: null, version: '1' }, elicitation: true }).success).toBe(true);
    expect(AcpLinkUpFrameSchema.safeParse({ kind: 'hello', v: CONTRACT_SCHEMA_VERSION, token: '', client: null, elicitation: false }).success).toBe(false);
    expect(AcpLinkUpFrameSchema.safeParse({ kind: 'request', id: 1, request: { kind: 'session.cancel', sessionId: 's' } }).success).toBe(true);
    expect(AcpLinkUpFrameSchema.safeParse({ kind: 'request', id: 0, request: { kind: 'session.cancel', sessionId: 's' } }).success).toBe(false);
    expect(AcpLinkUpFrameSchema.safeParse({ kind: 'request', id: 1, request: { kind: 'session.delete', sessionId: 's' } }).success).toBe(false);
    expect(AcpLinkUpFrameSchema.safeParse({ kind: 'event', event: {} }).success).toBe(false);
  });

  it('carries a hello of another contract version so the endpoint can refuse it in words', () => {
    const r = AcpLinkUpFrameSchema.safeParse({ kind: 'hello', v: 99, token: TOKEN, client: null, elicitation: false });
    expect(r.success).toBe(true);
  });

  it('holds every request to the fields the coordinator acts on, and to the closed sets it admits', () => {
    expect(AcpLinkRequestSchema.safeParse({ kind: 'session.new', cwd: '/w', goal: null }).success).toBe(true);
    expect(AcpLinkRequestSchema.safeParse({ kind: 'session.new', cwd: '', goal: null }).success).toBe(false);
    expect(AcpLinkRequestSchema.safeParse({ kind: 'session.attach', sessionId: 's', cwd: '/w', replay: true }).success).toBe(true);
    expect(AcpLinkRequestSchema.safeParse({ kind: 'session.prompt', sessionId: 's', prompt: '' }).success).toBe(false);
    expect(AcpLinkRequestSchema.safeParse({ kind: 'session.setMode', sessionId: 's', mode: 'autonomous' }).success).toBe(true);
    expect(AcpLinkRequestSchema.safeParse({ kind: 'session.setMode', sessionId: 's', mode: 'yolo' }).success).toBe(false);
    expect(AcpLinkRequestSchema.safeParse({ kind: 'permission.answer', sessionId: 's', requestId: 'r', option: 'session' }).success).toBe(true);
    expect(AcpLinkRequestSchema.safeParse({ kind: 'permission.answer', sessionId: 's', requestId: 'r', option: 'always' }).success).toBe(false);
    expect(AcpLinkRequestSchema.safeParse({ kind: 'question.answer', sessionId: 's', requestId: 'r', selected: { a: 'x' }, freeform: {} }).success).toBe(true);
  });

  it('answers with a closed set of refusal codes', () => {
    expect(ACP_REFUSAL_CODES).toEqual(['not-found', 'invalid', 'limit', 'refused', 'unavailable', 'busy']);
    expect(AcpLinkReplySchema.safeParse({ kind: 'refused', code: 'limit', message: 'four sessions are active' }).success).toBe(true);
    expect(AcpLinkReplySchema.safeParse({ kind: 'refused', code: 'nope', message: 'x' }).success).toBe(false);
    expect(AcpLinkReplySchema.safeParse({ kind: 'session.ready', session: { sessionId: 's', cwd: '/w', workspaceRoot: '/w', title: null, mode: { current: 'ask', available: ['restricted', 'ask'] }, model: { current: null, available: [] }, knownRows: 0 } }).success).toBe(true);
  });

  it('carries the session events the bridge turns into updates', () => {
    expect(AcpLinkEventSchema.safeParse({ kind: 'transcript', sessionId: 's', earliestChanged: 0, replay: false, rows: [{ index: 0, kind: 'user', settled: true, body: 'hi', at: '2026-12-16T00:00:00Z', ts: '00:00:00' }] }).success).toBe(true);
    expect(AcpLinkEventSchema.safeParse({ kind: 'turn.ended', sessionId: 's', end: 'cancelled', stopReason: 'user_cancelled', message: null }).success).toBe(true);
    expect(AcpLinkEventSchema.safeParse({ kind: 'turn.ended', sessionId: 's', end: 'paused', stopReason: null, message: null }).success).toBe(false);
  });

  it('reads the frames the endpoint sends down', () => {
    expect(AcpLinkDownFrameSchema.safeParse({ kind: 'welcome', v: CONTRACT_SCHEMA_VERSION, connection: 'c1', maxSessions: 4 }).success).toBe(true);
    expect(AcpLinkDownFrameSchema.safeParse({ kind: 'reply', id: 3, reply: { kind: 'ok' } }).success).toBe(true);
    expect(AcpLinkDownFrameSchema.safeParse({ kind: 'refused', code: 'unavailable', message: 'ACP is switched off' }).success).toBe(true);
  });

  it('reads the endpoint process envelopes in both directions', () => {
    expect(ACP_ENDPOINT_KIND).toBe('acp-endpoint');
    expect(AcpMainToEndpointSchema.safeParse({ v: CONTRACT_SCHEMA_VERSION, id: 1, request: { kind: 'acp.bind', token: TOKEN, address: '/run/user/1/rotaris-acp.sock' } }).success).toBe(true);
    expect(AcpMainToEndpointSchema.safeParse({ v: CONTRACT_SCHEMA_VERSION, deliver: { connection: 'c1', frame: { kind: 'reply', id: 1, reply: { kind: 'ok' } } } }).success).toBe(true);
    expect(AcpMainToEndpointSchema.safeParse({ v: CONTRACT_SCHEMA_VERSION, drop: { connection: 'c1', reason: 'switched off' } }).success).toBe(true);
    expect(AcpEndpointToMainSchema.safeParse({ v: CONTRACT_SCHEMA_VERSION, opened: { connection: 'c1', client: null, elicitation: false } }).success).toBe(true);
    expect(AcpEndpointToMainSchema.safeParse({ v: CONTRACT_SCHEMA_VERSION, frame: { connection: 'c1', id: 2, request: { kind: 'session.close', sessionId: 's' } } }).success).toBe(true);
    expect(AcpEndpointToMainSchema.safeParse({ v: CONTRACT_SCHEMA_VERSION, closed: { connection: 'c1', reason: 'end of stream' } }).success).toBe(true);
    expect(AcpEndpointToMainSchema.safeParse({ v: CONTRACT_SCHEMA_VERSION, id: 1, reply: { kind: 'acp.state', listening: true, connections: 2 } }).success).toBe(true);
    expect(AcpEndpointToMainSchema.safeParse({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'ready', process: 'acp-endpoint', pid: 9 } }).success).toBe(true);
  });
});
