import { connect as netConnect, type Socket } from 'node:net';
import {
  ACP_MAX_MESSAGE_BYTES, AcpLinkDownFrameSchema, CONTRACT_SCHEMA_VERSION, type AcpClientIdentity, type AcpLinkEvent, type AcpLinkReply, type AcpLinkRequest,
} from '@rotaris/contracts';
import { createLineFramer, type Millis, type Timers } from '@rotaris/kernel';
import { readAcpEndpointRecord } from '@rotaris/platform';
import type { BridgeConnect, BridgeLinkHandle } from './bridge-protocol.js';

/**
 * THE BRIDGE'S END OF THE LINK (PD-MCP-006; ADR-0069 point 3): read the endpoint record the running instance wrote
 * owner-only, connect to the owner-private address it names, present the token as the first frame, and wait for the
 * welcome. Every refusal on the way is said in words the client shows: ACP switched off, Rotaris not running, a token no
 * longer in force, a link version of another build. After the welcome, replies resolve their requests by id and events
 * go to the protocol engine; when the link ends, every request still waiting is answered `unavailable`.
 */

export const ACP_SWITCHED_OFF = 'ACP is not switched on in a running Rotaris: start Rotaris and switch on Settings › MCP servers › Agent Client Protocol (ACP)';

export interface BridgeLinkDeps {
  readonly dataDir: string;
  readonly timers: Timers;
  readonly welcomeMs: Millis;
  /** The longest a request waits for its reply (a start waits on the run host's credential lease, so minutes, not seconds). */
  readonly requestMs: Millis;
  readonly log: (message: string) => void;
  /** Called once when the link ends for any reason after the welcome. */
  readonly onClosed: (reason: string) => void;
  /** For tests: the socket factory. */
  readonly connectSocket?: (address: string) => Socket;
}

export function createBridgeConnect(deps: BridgeLinkDeps): BridgeConnect {
  return async (hello: { readonly client: AcpClientIdentity; readonly elicitation: boolean }, onEvent: (event: AcpLinkEvent) => void) => {
    const read = readAcpEndpointRecord(deps.dataDir);
    if (read.state === 'absent') return { ok: false, code: 'unavailable', message: ACP_SWITCHED_OFF };
    if (read.state === 'unreadable') return { ok: false, code: 'unavailable', message: `The ACP endpoint record of the running Rotaris could not be read: ${read.reason}` };
    const record = read.record;
    const socket = (deps.connectSocket ?? netConnect)(record.address);

    const pending = new Map<number, (reply: AcpLinkReply) => void>();
    let nextId = 1;
    let closed = false;
    /** Whether the welcome came: only a link that was open can be reported closed, so a refused initialize can be retried. */
    let welcomed = false;
    /** Whether the end of a welcomed link was reported: once, whether an error, a close or both ended it. */
    let reported = false;
    type Welcome = { ok: true; maxSessions: number } | { ok: false; message: string; code: 'unavailable' | 'limit' | 'refused' | 'not-found' | 'invalid' | 'busy' };
    let settleWelcome: ((w: Welcome) => void) | null = null;
    const welcome = new Promise<Welcome>((resolve) => { settleWelcome = resolve; });
    const timer = deps.timers.after(deps.welcomeMs, () => settleWelcome?.({ ok: false, code: 'unavailable', message: 'The running Rotaris did not answer the ACP bridge in time' }));

    const end = (reason: string): void => {
      if (closed) return;
      closed = true;
      timer.cancel();
      settleWelcome?.({ ok: false, code: 'unavailable', message: `Rotaris is not running, or its ACP endpoint cannot be reached (${reason}); start Rotaris with ACP switched on` });
      settleWelcome = null;
      for (const resolve of pending.values()) resolve({ kind: 'refused', code: 'unavailable', message: `The connection to the running Rotaris ended: ${reason}` });
      pending.clear();
    };

    const framer = createLineFramer({
      maxBytes: 4 * ACP_MAX_MESSAGE_BYTES,
      onOversize: () => { deps.log('acp bridge: the instance sent a frame longer than the bound; the link is closed'); socket.destroy(); },
      onLine: (line) => {
        let raw: unknown;
        try { raw = JSON.parse(line) as unknown; } catch { raw = undefined; }
        const frame = AcpLinkDownFrameSchema.safeParse(raw);
        if (!frame.success) { deps.log('acp bridge: a frame from the instance broke the link protocol and was dropped'); return; }
        const f = frame.data;
        if (f.kind === 'welcome') {
          if (f.v !== CONTRACT_SCHEMA_VERSION) { settleWelcome?.({ ok: false, code: 'unavailable', message: `The running Rotaris speaks link version ${f.v} and this bridge ${CONTRACT_SCHEMA_VERSION}: start the bridge from the same installation` }); socket.destroy(); return; }
          welcomed = true;
          settleWelcome?.({ ok: true, maxSessions: f.maxSessions });
          settleWelcome = null;
          return;
        }
        if (f.kind === 'refused') { settleWelcome?.({ ok: false, code: f.code, message: f.message }); settleWelcome = null; return; }
        if (f.kind === 'reply') { pending.get(f.id)?.(f.reply); pending.delete(f.id); return; }
        onEvent(f.event);
      },
    });

    socket.on('data', (chunk: Buffer) => framer.push(chunk));
    // A welcomed link's end is reported once. A socket error comes before its `close`, and `end` runs at the error, so the
    // report cannot hang on `closed` still being false at the close (it stayed silent, and an open prompt never settled).
    const report = (reason: string): void => {
      if (!welcomed || reported) return;
      reported = true;
      deps.onClosed(reason);
    };
    socket.on('error', (cause: NodeJS.ErrnoException) => {
      const reason = cause.code ?? cause.message;
      end(reason);
      report(`the ACP connection to the running Rotaris failed (${reason})`);
    });
    socket.on('close', () => {
      end('the connection closed');
      report('the running Rotaris closed the ACP connection');
    });
    socket.once('connect', () => {
      socket.write(`${JSON.stringify({ kind: 'hello', v: CONTRACT_SCHEMA_VERSION, token: record.token, client: hello.client, elicitation: hello.elicitation })}\n`);
    });

    const w = await welcome;
    timer.cancel();
    if (!w.ok) { socket.destroy(); return { ok: false, code: w.code, message: w.message }; }
    const link: BridgeLinkHandle = {
      request: (request: AcpLinkRequest) => {
        if (closed) return Promise.resolve<AcpLinkReply>({ kind: 'refused', code: 'unavailable', message: 'The connection to the running Rotaris has ended' });
        const id = nextId;
        nextId += 1;
        return new Promise<AcpLinkReply>((resolve) => {
          // Bounded: a reply the instance never sends (one dropped for breaking the link schema) answers `unavailable`.
          const timer = deps.timers.after(deps.requestMs, () => { pending.delete(id); resolve({ kind: 'refused', code: 'unavailable', message: `The running Rotaris did not answer ${request.kind} in time` }); });
          pending.set(id, (reply) => { timer.cancel(); resolve(reply); });
          socket.write(`${JSON.stringify({ kind: 'request', id, request })}\n`);
        });
      },
      close: () => { socket.end(); },
    };
    return { ok: true, maxSessions: w.maxSessions, link };
  };
}
