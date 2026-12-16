import { describe, expect, it } from 'vitest';
import { CONTRACT_SCHEMA_VERSION, type AcpLinkDownFrame } from '@rotaris/contracts';
import { createAcpEndpointHost } from './host.js';
import type { AcpEndpointServer } from './server.js';

function fakeServer(failBind = false) {
  const calls: string[] = [];
  const delivered: { connection: string; frame: AcpLinkDownFrame }[] = [];
  let listening = false;
  const server: AcpEndpointServer = {
    bind: async (address, token) => { calls.push(`bind ${address} ${token.length}`); if (failBind) throw new Error('EADDRINUSE'); listening = true; },
    unbind: async () => { calls.push('unbind'); listening = false; },
    deliver: (connection, frame) => { delivered.push({ connection, frame }); },
    drop: (connection, reason) => { calls.push(`drop ${connection} ${reason}`); },
    state: () => ({ listening, connections: 0 }),
  };
  return { server, calls, delivered };
}

/** PD-MCP-006 / ADR-0069 point 5: main's requests to the endpoint process, and what it answers. */
describe('the ACP endpoint host', () => {
  it('binds, answers its state, delivers, drops and unbinds as main asks', async () => {
    const { server, calls, delivered } = fakeServer();
    const posted: unknown[] = [];
    const host = createAcpEndpointHost({ server, post: (m) => posted.push(m), log: () => undefined });
    await host.apply({ v: CONTRACT_SCHEMA_VERSION, id: 1, request: { kind: 'acp.bind', token: 't'.repeat(43), address: '/run/x.sock' } });
    await host.apply({ v: CONTRACT_SCHEMA_VERSION, deliver: { connection: 'c1', frame: { kind: 'reply', id: 1, reply: { kind: 'ok' } } } });
    await host.apply({ v: CONTRACT_SCHEMA_VERSION, drop: { connection: 'c1', reason: 'limit' } });
    await host.apply({ v: CONTRACT_SCHEMA_VERSION, id: 2, request: { kind: 'acp.unbind' } });
    expect(calls).toEqual(['bind /run/x.sock 43', 'drop c1 limit', 'unbind']);
    expect(delivered).toHaveLength(1);
    expect(posted).toEqual([
      { v: CONTRACT_SCHEMA_VERSION, id: 1, reply: { kind: 'acp.state', listening: true, connections: 0 } },
      { v: CONTRACT_SCHEMA_VERSION, id: 2, reply: { kind: 'acp.state', listening: false, connections: 0 } },
    ]);
  });

  it('answers a failed bind with a refusal naming the cause', async () => {
    const { server } = fakeServer(true);
    const posted: unknown[] = [];
    const host = createAcpEndpointHost({ server, post: (m) => posted.push(m), log: () => undefined });
    await host.apply({ v: CONTRACT_SCHEMA_VERSION, id: 1, request: { kind: 'acp.bind', token: 't'.repeat(43), address: '/run/x.sock' } });
    expect(posted[0]).toMatchObject({ id: 1, reply: { kind: 'refused', code: 'acp.bind-failed', detail: 'EADDRINUSE' } });
  });

  it('drops a message that is not one of main\'s, with one log line', async () => {
    const { server, calls } = fakeServer();
    const logged: string[] = [];
    const host = createAcpEndpointHost({ server, post: () => undefined, log: (m) => logged.push(m) });
    expect(await host.apply({ v: CONTRACT_SCHEMA_VERSION, request: { kind: 'acp.bind' } })).toBe(false);
    expect(calls).toEqual([]);
    expect(logged).toHaveLength(1);
  });
});
