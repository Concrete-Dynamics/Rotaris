import { describe, expect, it } from 'vitest';
import { client, methods, ndJsonStream } from '@agentclientprotocol/sdk';
import { ACP_MAX_MESSAGE_BYTES, type AcpLinkEvent, type AcpLinkRequest } from '@rotaris/contracts';
import { createLineFramer } from '@rotaris/kernel';
import { BridgeProtocol } from './bridge-protocol.js';

/**
 * PD-MCP-006 / ADR-0069 point 2: the bridge's protocol engine, driven by the OFFICIAL ACP TypeScript client
 * (`@agentclientprotocol/sdk` 2.13.2, the client half of the SDK) over in-memory streams — the same newline-delimited
 * JSON-RPC a spawned bridge speaks on its standard streams. The instance behind the link is scripted.
 */
describe('the bridge engine against the official ACP client', () => {
  it('initializes, creates a session, streams a turn, answers a permission request and ends the turn', async () => {
    const encoder = new TextEncoder();
    const toAgent = new TransformStream<Uint8Array, Uint8Array>();
    const toClient = new TransformStream<Uint8Array, Uint8Array>();
    const writer = toClient.writable.getWriter();
    const asked: AcpLinkRequest[] = [];
    let emit: (e: AcpLinkEvent) => void = () => undefined;

    const bridge = new BridgeProtocol({
      write: (line) => { void writer.write(encoder.encode(`${line}\n`)); },
      agentVersion: '0.1.0rc14',
      log: () => undefined,
      connect: async (_hello, onEvent) => {
        emit = onEvent;
        return {
          ok: true, maxSessions: 4, link: {
            close: () => undefined,
            request: async (r) => {
              asked.push(r);
              if (r.kind === 'session.new') return { kind: 'session.ready', session: { sessionId: 'sess-1', cwd: r.cwd, workspaceRoot: '/w', title: null, mode: { current: 'ask', available: ['restricted', 'ask'] }, model: { current: 'medium', available: ['medium'] }, knownRows: 0 } };
              if (r.kind === 'session.prompt') {
                setTimeout(() => {
                  emit({ kind: 'transcript', sessionId: r.sessionId, earliestChanged: 0, replay: false, rows: [
                    { index: 0, kind: 'user', settled: true, body: r.prompt, at: '2026-12-16T10:00:00Z', ts: '10:00:00' },
                    { index: 1, kind: 'agent', settled: true, body: 'Running the tests.', at: '2026-12-16T10:00:01Z', ts: '10:00:01' },
                    { index: 2, kind: 'tool', settled: false, body: 'terminal', at: '2026-12-16T10:00:02Z', ts: '10:00:02', toolName: 'terminal', toolStatus: 'running', callKey: 'call-1', input: '{"command":"npm test"}' },
                  ] });
                  emit({ kind: 'permission.request', sessionId: r.sessionId, approval: { request_id: 'appr-1', session_id: r.sessionId, agent_id: 'run', persona: 'orchestrator', tool_name: 'terminal', command: 'npm test', argument_summary: 'npm test', rule_id: 'ask', reason: 'commands ask', sequence: 1 } });
                }, 0);
                return { kind: 'turn.started', sessionId: r.sessionId };
              }
              if (r.kind === 'permission.answer') {
                setTimeout(() => {
                  emit({ kind: 'transcript', sessionId: r.sessionId, earliestChanged: 2, replay: false, rows: [
                    { index: 2, kind: 'tool', settled: true, body: 'Ran npm test', at: '2026-12-16T10:00:03Z', ts: '10:00:03', toolName: 'terminal', toolStatus: 'ok', callKey: 'call-1', input: '{"command":"npm test"}', output: '1 passing' },
                  ] });
                  emit({ kind: 'turn.ended', sessionId: r.sessionId, end: 'completed', stopReason: 'tasks_complete', message: null });
                }, 0);
                return { kind: 'ok' };
              }
              return { kind: 'ok' };
            },
          },
        };
      },
    });

    // The bridge's standard input: the client's bytes, framed and bounded as the runtime frames them.
    const framer = createLineFramer({ maxBytes: ACP_MAX_MESSAGE_BYTES, onLine: (l) => bridge.onLine(l), onOversize: (n) => bridge.onOversize(n) });
    void (async () => {
      const reader = toAgent.readable.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) { framer.end(); bridge.end(); return; }
        framer.push(value);
      }
    })();

    const updates: string[] = [];
    const permissionAsks: string[] = [];
    const app = client({ name: 'conformance-host' })
      .onNotification(methods.client.session.update, (ctx) => { updates.push((ctx.params.update as { sessionUpdate: string }).sessionUpdate); })
      .onRequest(methods.client.session.requestPermission, (ctx) => {
        permissionAsks.push(ctx.params.options.map((o) => o.kind).join(','));
        return { outcome: { outcome: 'selected', optionId: 'once' } };
      });

    const outcome = await app.connectWith(ndJsonStream(toAgent.writable, toClient.readable), async (ctx) => {
      const init = await ctx.request(methods.agent.initialize, { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'conformance-host', version: '1.0.0' } });
      const created = await ctx.request(methods.agent.session.new, { cwd: '/w/tree-1', mcpServers: [] });
      const turn = await ctx.request(methods.agent.session.prompt, { sessionId: created.sessionId, prompt: [{ type: 'text', text: 'fix the failing unit test' }] });
      return { init, created, turn };
    });

    expect(outcome.init.protocolVersion).toBe(1);
    expect(outcome.init.agentCapabilities?.loadSession).toBe(true);
    expect(outcome.created.sessionId).toBe('sess-1');
    expect(outcome.created.modes?.currentModeId).toBe('ask');
    expect(outcome.turn.stopReason).toBe('end_turn');
    expect(permissionAsks).toEqual(['allow_once,allow_always,reject_once']);
    expect(updates).toEqual(['agent_message_chunk', 'tool_call', 'tool_call_update']);
    expect(asked.map((r) => r.kind)).toEqual(['session.new', 'session.prompt', 'permission.answer']);
    expect(asked[2]).toEqual({ kind: 'permission.answer', sessionId: 'sess-1', requestId: 'appr-1', option: 'once' });
  });
});
