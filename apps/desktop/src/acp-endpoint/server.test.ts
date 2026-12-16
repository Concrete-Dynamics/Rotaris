import { afterEach, describe, expect, it } from 'vitest';
import { connect, type Socket } from 'node:net';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONTRACT_SCHEMA_VERSION, type AcpLinkHello, type AcpLinkRequestFrame } from '@rotaris/contracts';
import { millis } from '@rotaris/kernel';
import { nodeClocks } from '@rotaris/platform';
import { createAcpEndpointServer, type AcpEndpointServer } from './server.js';

const TOKEN = 'a'.repeat(43);
const dirs: string[] = [];
const servers: AcpEndpointServer[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.unbind();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const posixOnly = process.platform === 'win32' ? it.skip : it;

function setup(helloMs = 2_000) {
  const dir = mkdtempSync(join(tmpdir(), 'acp-server-'));
  dirs.push(dir);
  const address = join(dir, 'acp.sock');
  const opened: { connection: string; hello: AcpLinkHello }[] = [];
  const frames: { connection: string; frame: AcpLinkRequestFrame }[] = [];
  const closed: { connection: string; reason: string }[] = [];
  const server = createAcpEndpointServer({
    timers: nodeClocks().timers,
    helloMs: millis(helloMs),
    log: () => undefined,
    onOpen: (connection, hello) => opened.push({ connection, hello }),
    onFrame: (connection, frame) => frames.push({ connection, frame }),
    onClose: (connection, reason) => closed.push({ connection, reason }),
  });
  servers.push(server);
  return { server, address, opened, frames, closed };
}

interface Peer { readonly socket: Socket; readonly lines: string[]; readonly ended: Promise<void> }

async function peer(address: string): Promise<Peer> {
  const socket = connect(address);
  const lines: string[] = [];
  let buffer = '';
  socket.setEncoding('utf8');
  socket.on('data', (d: string) => { buffer += d; let i = buffer.indexOf('\n'); while (i !== -1) { lines.push(buffer.slice(0, i)); buffer = buffer.slice(i + 1); i = buffer.indexOf('\n'); } });
  const ended = new Promise<void>((resolve) => { socket.on('close', () => resolve()); });
  await new Promise<void>((resolve, reject) => { socket.once('connect', () => resolve()); socket.once('error', reject); });
  return { socket, lines, ended };
}

const send = (p: Peer, value: unknown): void => { p.socket.write(`${JSON.stringify(value)}\n`); };
const hello = (token = TOKEN, v: number = CONTRACT_SCHEMA_VERSION): unknown => ({ kind: 'hello', v, token, client: { name: 'host', title: null, version: '1' }, elicitation: false });
const until = async (cond: () => boolean): Promise<void> => { for (let i = 0; i < 200 && !cond(); i += 1) await new Promise((r) => setTimeout(r, 10)); };

/** PD-MCP-006 clause 3 / ADR-0069 points 3, 5 and 14: the owner-private endpoint, its hello, its token and its bounds. */
describe('the ACP endpoint server', () => {
  posixOnly('binds an owner-only socket and opens a connection that presents the token', async () => {
    const { server, address, opened } = setup();
    await server.bind(address, TOKEN);
    expect(statSync(address).mode & 0o777).toBe(0o600);
    expect(server.state()).toEqual({ listening: true, connections: 0 });
    const p = await peer(address);
    send(p, hello());
    await until(() => opened.length === 1);
    expect(opened[0]!.hello.client?.name).toBe('host');
    expect(server.state().connections).toBe(1);
  });

  posixOnly('closes a connection with the wrong token, telling it why, and reports nothing to main', async () => {
    const { server, address, opened, closed } = setup();
    await server.bind(address, TOKEN);
    const p = await peer(address);
    send(p, hello('b'.repeat(43)));
    await p.ended;
    expect(JSON.parse(p.lines[0]!)).toMatchObject({ kind: 'refused', code: 'unavailable' });
    expect(opened).toEqual([]);
    expect(closed).toEqual([]);
  });

  posixOnly('refuses a hello of another link version in words', async () => {
    const { server, address } = setup();
    await server.bind(address, TOKEN);
    const p = await peer(address);
    send(p, hello(TOKEN, 99));
    await p.ended;
    expect((JSON.parse(p.lines[0]!) as { message: string }).message).toMatch(/version/);
  });

  posixOnly('closes a connection whose first frame is not a hello, and one that sends no hello in time', async () => {
    const { server, address, opened } = setup(150);
    await server.bind(address, TOKEN);
    const a = await peer(address);
    send(a, { kind: 'request', id: 1, request: { kind: 'session.list', cwd: null } });
    await a.ended;
    const b = await peer(address);
    await b.ended;
    expect(opened).toEqual([]);
  });

  posixOnly('relays validated requests, delivers frames down, and closes a connection that breaks the schema', async () => {
    const { server, address, opened, frames, closed } = setup();
    await server.bind(address, TOKEN);
    const p = await peer(address);
    send(p, hello());
    await until(() => opened.length === 1);
    const id = opened[0]!.connection;
    server.deliver(id, { kind: 'welcome', v: CONTRACT_SCHEMA_VERSION, connection: id, maxSessions: 4 });
    send(p, { kind: 'request', id: 1, request: { kind: 'session.list', cwd: null } });
    await until(() => frames.length === 1 && p.lines.length === 1);
    expect(frames[0]).toEqual({ connection: id, frame: { kind: 'request', id: 1, request: { kind: 'session.list', cwd: null } } });
    expect(JSON.parse(p.lines[0]!)).toMatchObject({ kind: 'welcome', connection: id });
    send(p, { kind: 'request', id: 2, request: { kind: 'session.delete', sessionId: 'x' } });
    await p.ended;
    await until(() => closed.length === 1);
    expect(closed).toEqual([{ connection: id, reason: 'a frame broke the link protocol' }]);
  });

  posixOnly('closes a connection that sends a frame longer than the bound', async () => {
    const { server, address, opened, closed } = setup();
    await server.bind(address, TOKEN);
    const p = await peer(address);
    send(p, hello());
    await until(() => opened.length === 1);
    p.socket.write('x'.repeat(5 * 1024 * 1024));
    await p.ended;
    await until(() => closed.length === 1);
    expect(closed[0]?.reason).toBe('a frame was longer than the bound');
  });

  posixOnly('gives two connections two ids, drops one on request, and closes all of them on unbind', async () => {
    const { server, address, opened, closed } = setup();
    await server.bind(address, TOKEN);
    const a = await peer(address);
    const b = await peer(address);
    send(a, hello());
    send(b, hello());
    await until(() => opened.length === 2);
    expect(new Set(opened.map((o) => o.connection)).size).toBe(2);
    server.drop(opened[0]!.connection, 'limit');
    await a.ended;
    await server.unbind();
    await b.ended;
    await until(() => closed.length === 2);
    expect(closed.map((c) => c.reason).sort()).toEqual(['ACP was switched off', 'limit']);
    expect(server.state()).toEqual({ listening: false, connections: 0 });
  });

  posixOnly('unbinds at once even when a bridge never closes its end', async () => {
    const { server, address, opened } = setup();
    await server.bind(address, TOKEN);
    const socket = connect({ path: address, allowHalfOpen: true });
    await new Promise<void>((resolve) => { socket.once('connect', () => resolve()); });
    socket.write(`${JSON.stringify(hello())}\n`);
    await until(() => opened.length === 1);
    const started = Date.now();
    await server.unbind();
    expect(Date.now() - started).toBeLessThan(2_000);
    socket.destroy();
  });
});
