import { afterEach, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import type { Socket } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACP_ROTARIS_ERROR, CONTRACT_SCHEMA_VERSION, type AcpLinkDownFrame } from '@rotaris/contracts';
import { millis } from '@rotaris/kernel';
import { mintAcpToken, nodeClocks, posixProtector, writeAcpEndpointRecord } from '@rotaris/platform';
import { createBridgeConnect } from './bridge-link.js';
import { BridgeProtocol } from './bridge-protocol.js';

type Json = Record<string, unknown>;
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const posixOnly = process.platform === 'win32' ? it.skip : it;

/** A socket the test drives: what the bridge writes is recorded, and the instance's side is played by `down`. */
class FakeSocket extends EventEmitter {
  readonly written: Json[] = [];
  write(text: string): boolean {
    for (const line of text.split('\n')) if (line !== '') this.written.push(JSON.parse(line) as Json);
    return true;
  }
  end(): void { queueMicrotask(() => this.emit('close', false)); }
  destroy(): void { queueMicrotask(() => this.emit('close', false)); }
  down(frame: AcpLinkDownFrame | Json): void { this.emit('data', Buffer.from(`${JSON.stringify(frame)}\n`)); }
  /** A socket error as Node reports one: `error`, then `close`. */
  fail(code: string): void {
    const cause = Object.assign(new Error(`read ${code}`), { code });
    this.emit('error', cause);
    this.emit('close', true);
  }
}

async function link(onClosed?: (reason: string) => void) {
  const dataDir = mkdtempSync(join(tmpdir(), 'acp-link-'));
  dirs.push(dataDir);
  await writeAcpEndpointRecord(dataDir, { v: 1, address: join(dataDir, 'acp.sock'), token: mintAcpToken(), pid: process.pid, startedAt: '2026-12-16T00:00:00.000Z' }, posixProtector());
  const socket = new FakeSocket();
  const closed: string[] = [];
  const connect = createBridgeConnect({
    dataDir, timers: nodeClocks().timers, welcomeMs: millis(2_000), requestMs: millis(5_000), log: () => undefined,
    onClosed: (reason) => { closed.push(reason); onClosed?.(reason); },
    connectSocket: () => socket as unknown as Socket,
  });
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  return { socket, closed, connect, settle };
}

/** PD-MCP-006 clause 3 / ADR-0069 points 2 and 14: the bridge's link reports its end once, however it ends. */
describe('the bridge link — its end after the welcome', () => {
  posixOnly('reports a socket error after the welcome once, with its reason, and settles a request still waiting', async () => {
    const { socket, closed, connect, settle } = await link();
    const opening = connect({ client: null, elicitation: false }, () => undefined);
    socket.emit('connect');
    socket.down({ kind: 'welcome', v: CONTRACT_SCHEMA_VERSION, connection: 'c1', maxSessions: 4 });
    const opened = await opening;
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const waiting = opened.link.request({ kind: 'session.list', cwd: null });
    await settle();
    socket.fail('ECONNRESET');
    expect(await waiting).toMatchObject({ kind: 'refused', code: 'unavailable', message: expect.stringContaining('ECONNRESET') });
    await settle();
    expect(closed).toEqual([expect.stringContaining('ECONNRESET')]);
  });

  posixOnly('reports an orderly close after the welcome once, as before', async () => {
    const { socket, closed, connect, settle } = await link();
    const opening = connect({ client: null, elicitation: false }, () => undefined);
    socket.emit('connect');
    socket.down({ kind: 'welcome', v: CONTRACT_SCHEMA_VERSION, connection: 'c1', maxSessions: 4 });
    expect((await opening).ok).toBe(true);
    socket.emit('close', false);
    socket.emit('close', false);
    await settle();
    expect(closed).toEqual(['the running Rotaris closed the ACP connection']);
  });

  posixOnly('reports nothing for an error before the welcome: the initialize is refused and may be tried again', async () => {
    const { socket, closed, connect, settle } = await link();
    const opening = connect({ client: null, elicitation: false }, () => undefined);
    socket.fail('ECONNREFUSED');
    expect(await opening).toMatchObject({ ok: false, code: 'unavailable', message: expect.stringContaining('ECONNREFUSED') });
    await settle();
    expect(closed).toEqual([]);
  });

  posixOnly('ends the open prompt with an error and lets go of every held session when the socket fails mid-turn', async () => {
    const written: Json[] = [];
    let protocol: BridgeProtocol | null = null;
    // As `bridge-runtime.ts` wires it: the link's end is the protocol's.
    const { socket, connect, settle } = await link((reason) => protocol?.onLinkClosed(reason));
    protocol = new BridgeProtocol({ write: (line) => written.push(JSON.parse(line) as Json), agentVersion: '0.0.0-test', log: () => undefined, connect });
    const p = protocol;
    const send = (m: Json): void => p.onLine(JSON.stringify({ jsonrpc: '2.0', ...m }));
    const reply = (id: number): Json | undefined => written.find((w) => w['id'] === id && ('result' in w || 'error' in w));
    // The instance's side answers each request as main would.
    const answer = async (kind: string, frame: (id: number) => AcpLinkDownFrame): Promise<void> => {
      for (let i = 0; i < 50 && !socket.written.some((w) => w['kind'] === 'request' && (w['request'] as Json)['kind'] === kind); i += 1) await settle();
      const req = socket.written.find((w) => w['kind'] === 'request' && (w['request'] as Json)['kind'] === kind)!;
      socket.down(frame(req['id'] as number));
    };
    send({ id: 0, method: 'initialize', params: { protocolVersion: 1 } });
    await settle();
    socket.emit('connect');
    socket.down({ kind: 'welcome', v: CONTRACT_SCHEMA_VERSION, connection: 'c1', maxSessions: 4 });
    await settle();
    expect(reply(0)).toHaveProperty('result');
    send({ id: 1, method: 'session/new', params: { cwd: '/w/t1', mcpServers: [] } });
    await answer('session.new', (id) => ({ kind: 'reply', id, reply: { kind: 'session.ready', session: { sessionId: 's1', cwd: '/w/t1', workspaceRoot: '/w', title: null, mode: { current: 'ask', available: ['restricted', 'ask'] }, model: { current: null, available: [] }, knownRows: 0 } } }));
    await settle();
    expect(reply(1)).toHaveProperty('result');
    send({ id: 2, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'go' }] } });
    await answer('session.prompt', (id) => ({ kind: 'reply', id, reply: { kind: 'turn.started', sessionId: 's1' } }));
    await settle();
    expect(reply(2)).toBeUndefined();

    socket.fail('ECONNRESET');
    await settle();
    expect(reply(2)).toMatchObject({ error: { code: ACP_ROTARIS_ERROR.unavailable, message: expect.stringContaining('ECONNRESET') } });
    // The session is no longer held: a prompt for it is answered as a link that is down answers.
    send({ id: 3, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'again' }] } });
    await settle();
    expect(reply(3)).toMatchObject({ error: { code: ACP_ROTARIS_ERROR.unavailable } });
  });
});
