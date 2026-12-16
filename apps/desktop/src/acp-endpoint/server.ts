import { chmodSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { ACP_MAX_MESSAGE_BYTES, AcpLinkUpFrameSchema, CONTRACT_SCHEMA_VERSION, type AcpLinkDownFrame, type AcpLinkHello, type AcpLinkRequestFrame } from '@rotaris/contracts';
import { createLineFramer, type Millis, type TimerHandle, type Timers } from '@rotaris/kernel';
import { tokensEqual } from '@rotaris/platform';

/**
 * THE ACP ENDPOINT'S SOCKET (PD-MCP-006 clause 3; ADR-0069 points 3, 5 and 14). The endpoint utility process listens on
 * the owner-private address main chose — a Unix domain socket, made `0600`, in a directory only the user can enter, or a
 * named pipe — and on nothing else. A connection's first frame MUST be the hello carrying this exposure's token, within
 * `helloMs`; anything else, a stale token, or a hello of another link version is answered with one refusal line and the
 * connection is closed, and main never hears of it. After the hello every frame is held to the link's schema and the
 * frame bound: a frame that breaks either closes the connection. Frames down are written as main sends them; a bridge
 * that stops reading is closed once its unread output passes `MAX_UNREAD_BYTES`, so a stuck client cannot grow this
 * process without end. The server holds no session and decides nothing a session does.
 */

/** A bridge that leaves this much unread is closed rather than buffered for. */
const MAX_UNREAD_BYTES = 32 * 1024 * 1024;

export interface AcpEndpointServerDeps {
  readonly timers: Timers;
  readonly helloMs: Millis;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
  /** A connection presented the token; main decides whether to welcome it. */
  readonly onOpen: (connection: string, hello: AcpLinkHello) => void;
  readonly onFrame: (connection: string, frame: AcpLinkRequestFrame) => void;
  /** An opened connection ended. Never called for one that never presented the token. */
  readonly onClose: (connection: string, reason: string) => void;
}

export interface AcpEndpointServer {
  bind(address: string, token: string): Promise<void>;
  unbind(): Promise<void>;
  deliver(connection: string, frame: AcpLinkDownFrame): void;
  drop(connection: string, reason: string): void;
  state(): { readonly listening: boolean; readonly connections: number };
}

interface Conn {
  readonly id: string;
  readonly socket: Socket;
  opened: boolean;
  closing: string | null;
  hello: TimerHandle | null;
}

export function createAcpEndpointServer(deps: AcpEndpointServerDeps): AcpEndpointServer {
  let server: Server | null = null;
  let token: string | null = null;
  let next = 1;
  const conns = new Map<string, Conn>();

  const refuse = (c: Conn, message: string): void => {
    c.closing = 'refused';
    c.socket.end(`${JSON.stringify({ kind: 'refused', code: 'unavailable', message })}\n`);
  };

  const close = (c: Conn, reason: string): void => {
    if (c.closing !== null) return;
    c.closing = reason;
    c.socket.end();
  };

  const accept = (socket: Socket): void => {
    const c: Conn = { id: `c${next}`, socket, opened: false, closing: null, hello: null };
    next += 1;
    conns.set(c.id, c);
    c.hello = deps.timers.after(deps.helloMs, () => { if (!c.opened) { deps.log(`acp endpoint: connection ${c.id} sent no hello in time`, 'warn'); close(c, 'no hello'); } });
    const line = (text: string): void => {
      if (c.closing !== null) return;
      let raw: unknown;
      try { raw = JSON.parse(text) as unknown; } catch { raw = undefined; }
      const frame = AcpLinkUpFrameSchema.safeParse(raw);
      if (!c.opened) {
        if (!frame.success || frame.data.kind !== 'hello') { deps.log(`acp endpoint: connection ${c.id} did not begin with a hello`, 'warn'); close(c, 'no hello'); return; }
        c.hello?.cancel();
        if (frame.data.v !== CONTRACT_SCHEMA_VERSION) {
          refuse(c, `This Rotaris speaks link version ${CONTRACT_SCHEMA_VERSION} and the bridge speaks ${frame.data.v}: start the bridge from the same installation as the running Rotaris`);
          return;
        }
        if (token === null || !tokensEqual(frame.data.token, token)) {
          deps.log(`acp endpoint: connection ${c.id} presented a token that is not in force`, 'warn');
          refuse(c, 'The ACP token is not the one in force: ACP was switched off or on again, or the bridge read another installation\'s record');
          return;
        }
        c.opened = true;
        deps.onOpen(c.id, frame.data);
        return;
      }
      if (!frame.success || frame.data.kind !== 'request') { deps.log(`acp endpoint: connection ${c.id} broke the link protocol`, 'warn'); close(c, 'a frame broke the link protocol'); return; }
      deps.onFrame(c.id, frame.data);
    };
    const framer = createLineFramer({ maxBytes: ACP_MAX_MESSAGE_BYTES, onLine: line, onOversize: () => { deps.log(`acp endpoint: connection ${c.id} sent a frame longer than the bound`, 'warn'); close(c, 'a frame was longer than the bound'); } });
    socket.on('data', (chunk: Buffer) => { if (c.closing === null) framer.push(chunk); });
    socket.on('error', (cause) => { if (c.closing === null) c.closing = `socket error: ${cause.message}`; });
    socket.on('close', () => {
      c.hello?.cancel();
      conns.delete(c.id);
      if (c.opened) deps.onClose(c.id, c.closing ?? 'the bridge went away');
    });
  };

  return {
    async bind(address: string, tokenInForce: string): Promise<void> {
      if (server !== null) throw new Error('the ACP endpoint is already bound');
      const s = createServer({ allowHalfOpen: false }, accept);
      await new Promise<void>((resolve, reject) => {
        s.once('error', reject);
        s.listen(address, () => { s.off('error', reject); resolve(); });
      });
      if (!address.startsWith('\\\\.\\pipe\\')) {
        try { chmodSync(address, 0o600); } catch (cause) { s.close(); throw new Error(`the ACP socket could not be made owner-only: ${String(cause)}`); }
      }
      s.on('error', (cause) => deps.log(`acp endpoint: the listener failed: ${cause.message}`, 'warn'));
      server = s;
      token = tokenInForce;
    },
    async unbind(): Promise<void> {
      token = null;
      const s = server;
      server = null;
      for (const c of conns.values()) close(c, 'ACP was switched off');
      if (s !== null) await new Promise<void>((resolve) => { s.close(() => resolve()); });
      // `close` waits for every connection to end; an ended socket is destroyed if its peer lingers.
      for (const c of conns.values()) c.socket.destroy();
    },
    deliver(connection: string, frame: AcpLinkDownFrame): void {
      const c = conns.get(connection);
      if (c === undefined || c.closing !== null) return;
      if (c.socket.writableLength > MAX_UNREAD_BYTES) { deps.log(`acp endpoint: connection ${connection} stopped reading; it is closed`, 'warn'); close(c, 'the bridge stopped reading'); return; }
      c.socket.write(`${JSON.stringify(frame)}\n`);
    },
    drop(connection: string, reason: string): void {
      const c = conns.get(connection);
      if (c !== undefined) close(c, reason);
    },
    state() {
      return { listening: server !== null, connections: [...conns.values()].filter((c) => c.opened).length };
    },
  };
}
