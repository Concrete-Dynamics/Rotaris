import { afterEach, describe, expect, it } from 'vitest';
import { PassThrough } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONTRACT_SCHEMA_VERSION, type AcpLinkDownFrame } from '@rotaris/contracts';
import { millis } from '@rotaris/kernel';
import { nodeClocks, posixProtector, writeAcpEndpointRecord, mintAcpToken } from '@rotaris/platform';
import { createAcpEndpointServer, type AcpEndpointServer } from '../../acp-endpoint/server.js';
import { ACP_SWITCHED_OFF } from './bridge-link.js';
import { runAcpBridge } from './bridge-runtime.js';

const dirs: string[] = [];
const servers: AcpEndpointServer[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.unbind();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const posixOnly = process.platform === 'win32' ? it.skip : it;

type Json = Record<string, unknown>;

/** A bridge on in-memory standard streams. */
function bridge(dataDir: string) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const out: Json[] = [];
  const raw: string[] = [];
  let buffer = '';
  stdout.setEncoding('utf8');
  stdout.on('data', (d: string) => { buffer += d; let i = buffer.indexOf('\n'); while (i !== -1) { const line = buffer.slice(0, i); raw.push(line); out.push(JSON.parse(line) as Json); buffer = buffer.slice(i + 1); i = buffer.indexOf('\n'); } });
  const exit = runAcpBridge({ stdin, stdout, stderr, dataDir, timers: nodeClocks().timers, agentVersion: '0.0.0-test' });
  const send = (m: Json): void => { stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`); };
  const until = async (cond: () => boolean): Promise<void> => { for (let i = 0; i < 300 && !cond(); i += 1) await new Promise((r) => setTimeout(r, 10)); };
  return { stdin, out, raw, exit, send, until };
}

/** PD-MCP-006 clauses 1-3 / ADR-0069 points 1-3: a bridge on its standard streams, through the record, to a real endpoint. */
describe('the bridge runtime', () => {
  it('answers initialize with the switched-off reason when no endpoint record exists, and exits 0 when stdin ends', async () => {
    const data = mkdtempSync(join(tmpdir(), 'acp-rt-'));
    dirs.push(data);
    const b = bridge(data);
    b.send({ id: 1, method: 'initialize', params: { protocolVersion: 1 } });
    await b.until(() => b.out.length === 1);
    expect(b.out[0]).toMatchObject({ id: 1, error: { message: ACP_SWITCHED_OFF } });
    b.stdin.end();
    expect(await b.exit).toBe(0);
  });

  posixOnly('reaches a real endpoint through the owner-only record, and nothing but JSON-RPC reaches stdout', async () => {
    const data = mkdtempSync(join(tmpdir(), 'acp-rt-'));
    dirs.push(data);
    const address = join(data, 'acp.sock');
    const token = mintAcpToken();
    let deliver: (frame: AcpLinkDownFrame) => void = () => undefined;
    const seen: string[] = [];
    const server = createAcpEndpointServer({
      timers: nodeClocks().timers, helloMs: millis(2_000), log: () => undefined,
      onOpen: (connection, hello) => { seen.push(`open ${hello.client?.name ?? '-'}`); deliver = (f) => server.deliver(connection, f); deliver({ kind: 'welcome', v: CONTRACT_SCHEMA_VERSION, connection, maxSessions: 4 }); },
      onFrame: (_c, frame) => {
        seen.push(frame.request.kind);
        if (frame.request.kind === 'session.new') deliver({ kind: 'reply', id: frame.id, reply: { kind: 'refused', code: 'limit', message: 'Four ACP sessions are active; close one first.' } });
      },
      onClose: (_c, reason) => { seen.push(`closed ${reason}`); },
    });
    servers.push(server);
    await server.bind(address, token);
    expect((await writeAcpEndpointRecord(data, { v: 1, address, token, pid: process.pid, startedAt: '2026-12-16T00:00:00.000Z' }, posixProtector())).ok).toBe(true);

    const b = bridge(data);
    b.send({ id: 1, method: 'initialize', params: { protocolVersion: 1, clientInfo: { name: 'four-worktree-host', version: '1' } } });
    await b.until(() => b.out.length === 1);
    expect((b.out[0]!['result'] as Json)['protocolVersion']).toBe(1);
    b.send({ id: 2, method: 'session/new', params: { cwd: '/w/tree-5', mcpServers: [] } });
    await b.until(() => b.out.length === 2);
    expect(b.out[1]).toMatchObject({ id: 2, error: { code: -31001, message: 'Four ACP sessions are active; close one first.' } });
    b.stdin.end();
    expect(await b.exit).toBe(0);
    await b.until(() => seen.length === 3);
    expect(seen).toEqual(['open four-worktree-host', 'session.new', 'closed the bridge went away']);
    for (const line of b.raw) expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
  });

  posixOnly('is refused, in words, when the record holds a token no longer in force', async () => {
    const data = mkdtempSync(join(tmpdir(), 'acp-rt-'));
    dirs.push(data);
    const address = join(data, 'acp.sock');
    const server = createAcpEndpointServer({ timers: nodeClocks().timers, helloMs: millis(2_000), log: () => undefined, onOpen: () => undefined, onFrame: () => undefined, onClose: () => undefined });
    servers.push(server);
    await server.bind(address, mintAcpToken());
    await writeAcpEndpointRecord(data, { v: 1, address, token: mintAcpToken(), pid: process.pid, startedAt: 's' }, posixProtector());
    const b = bridge(data);
    b.send({ id: 1, method: 'initialize', params: { protocolVersion: 1 } });
    await b.until(() => b.out.length === 1);
    expect((b.out[0]!['error'] as Json)['message']).toMatch(/token is not the one in force/);
    // The refused initialize left the bridge able to try again, and says the same thing again.
    b.send({ id: 2, method: 'initialize', params: { protocolVersion: 1 } });
    await b.until(() => b.out.length === 2);
    expect((b.out[1]!['error'] as Json)['message']).toMatch(/token is not the one in force/);
    b.stdin.end();
    await b.exit;
  });

  posixOnly('says Rotaris is not running when the record names an endpoint nobody listens on', async () => {
    const data = mkdtempSync(join(tmpdir(), 'acp-rt-'));
    dirs.push(data);
    await writeAcpEndpointRecord(data, { v: 1, address: join(data, 'gone.sock'), token: mintAcpToken(), pid: 1, startedAt: 's' }, posixProtector());
    const b = bridge(data);
    b.send({ id: 1, method: 'initialize', params: { protocolVersion: 1 } });
    await b.until(() => b.out.length === 1);
    expect((b.out[0]!['error'] as Json)['message']).toMatch(/Rotaris is not running/);
    b.stdin.end();
    await b.exit;
  });
});
