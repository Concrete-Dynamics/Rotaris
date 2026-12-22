import {
  AcpEndpointToMainSchema, AcpLinkDownFrameSchema, CONTRACT_SCHEMA_VERSION, type AcpEndpointReply, type AcpEndpointRequest, type AcpLinkDownFrame, type AcpSurfaceState, type CommandOutcome, type ProcessEvent,
} from '@rotaris/contracts';
import { millis, type Timers } from '@rotaris/kernel';
import type { AcpEndpointRecord, AcpPlacement, Protector } from '@rotaris/platform';
import type { MessagePortLike } from '@rotaris/shell';
import { AcpSessions, type AcpSessionsDeps } from './acp-sessions.js';

/**
 * THE ACP SURFACE IN MAIN (PD-MCP-006 clauses 2 and 3; ADR-0069 points 3, 4 and 5): the switch, the endpoint process and
 * the record a bridge reads, around the coordinator (`acp-sessions.ts`) that holds the rules.
 *
 * Switching on: the preference is written (it persists, point 4), an owner-private address is placed, a fresh token is
 * minted, the endpoint process is forked (lazily, once) and asked to bind, and only then is the record written owner-only
 * — a bridge never finds a record whose endpoint is not listening. Switching off: every connection is closed (the
 * desktop's policy governs what they held), the record is deleted FIRST so no bridge finds it, the endpoint unbinds and
 * forgets the token, and the placement is removed. Quitting does the same and leaves the preference on, so the next
 * launch switches the surface on again. The token is never logged; the address is.
 *
 * Switches are applied one at a time, in order, so an off pressed while an on binds cannot interleave with it.
 */

export interface AcpEndpointChild {
  readonly port: MessagePortLike;
  readonly onExit: (fn: (code: number) => void) => void;
  /** Ends a child that never said it was ready, so the next switch-on forks a fresh one. */
  readonly kill: () => void;
}

export interface AcpSurfaceDeps {
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
  readonly timers: Timers;
  readonly pid: number;
  readonly now: () => string;
  /** The persisted switch (`acp/enabled`). */
  readonly preference: { readonly get: () => boolean; readonly set: (on: boolean) => void };
  readonly fork: () => AcpEndpointChild;
  readonly place: () => { readonly ok: true; readonly placement: AcpPlacement } | { readonly ok: false; readonly reason: string };
  readonly release: (placement: AcpPlacement) => void;
  readonly mintToken: () => string;
  readonly writeRecord: (record: AcpEndpointRecord, protector: Protector) => Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }>;
  readonly removeRecord: () => void;
  readonly protector: Protector;
  readonly coordinator: Omit<AcpSessionsDeps, 'deliver' | 'drop' | 'log'>;
}

export interface AcpSurface {
  readonly enable: () => Promise<CommandOutcome>;
  readonly disable: () => Promise<CommandOutcome>;
  /** At launch: switch on again when the preference says so, without writing it. */
  readonly restore: () => Promise<void>;
  /** At quit: switch off without writing the preference. */
  readonly quit: () => Promise<void>;
  readonly state: () => AcpSurfaceState;
  readonly observe: (event: ProcessEvent) => void;
  readonly runHostExited: () => void;
}

const BOUND_MS = 10_000;

export function createAcpSurface(deps: AcpSurfaceDeps): AcpSurface {
  let child: AcpEndpointChild | null = null;
  let ready: Promise<boolean> | null = null;
  let placement: AcpPlacement | null = null;
  let listening = false;
  let problem: string | null = null;
  let nextId = 1;
  const pending = new Map<number, { readonly child: AcpEndpointChild; readonly resolve: (reply: AcpEndpointReply) => void }>();

  /**
   * The endpoint drops a frame outside the link's contract. A dropped reply would leave its client waiting for ever
   * (PD-MCP-006), so it is replaced here by a refusal in words. Events are answers to nobody and are passed as they are.
   */
  const answerable = (frame: AcpLinkDownFrame): AcpLinkDownFrame => {
    if (frame.kind !== 'reply') return frame;
    const issue = AcpLinkDownFrameSchema.safeParse(frame).error?.issues[0];
    if (issue === undefined) return frame;
    deps.log(`acp: the answer to request ${frame.id} is outside the link's contract (${issue.path.join('.')}: ${issue.message}); its client is refused`, 'warn');
    return { kind: 'reply', id: frame.id, reply: { kind: 'refused', code: 'unavailable', message: 'Rotaris could not send its answer over ACP; the application log names the reason' } };
  };

  const sessions = new AcpSessions({
    ...deps.coordinator,
    log: deps.log,
    deliver: (connection: string, frame: AcpLinkDownFrame) => { child?.port.postMessage({ v: CONTRACT_SCHEMA_VERSION, deliver: { connection, frame: answerable(frame) } }); },
    drop: (connection: string, reason: string) => { child?.port.postMessage({ v: CONTRACT_SCHEMA_VERSION, drop: { connection, reason } }); },
  });
  sessions.switchedOff();

  const request = (r: AcpEndpointRequest): Promise<AcpEndpointReply> => {
    const c = child;
    if (c === null) return Promise.resolve({ kind: 'refused', code: 'acp.gone', headline: 'The ACP endpoint is not running' });
    const id = nextId;
    nextId += 1;
    return new Promise<AcpEndpointReply>((resolve) => {
      const timer = deps.timers.after(millis(BOUND_MS), () => { pending.delete(id); resolve({ kind: 'refused', code: 'acp.unreachable', headline: `The ACP endpoint did not answer ${r.kind} within ${BOUND_MS} ms` }); });
      pending.set(id, { child: c, resolve: (reply) => { timer.cancel(); resolve(reply); } });
      c.port.postMessage({ v: CONTRACT_SCHEMA_VERSION, id, request: r });
    });
  };

  const startChild = (): Promise<boolean> => {
    if (child !== null && ready !== null) return ready;
    const c = deps.fork();
    child = c;
    let markReady: (ok: boolean) => void = () => undefined;
    ready = new Promise<boolean>((resolve) => { markReady = resolve; });
    const readyTimer = deps.timers.after(millis(BOUND_MS), () => markReady(false));
    c.port.onMessage((raw) => {
      const m = AcpEndpointToMainSchema.safeParse(raw);
      if (!m.success) { deps.log('acp: a message from the endpoint was not one of its own and was dropped', 'warn'); return; }
      const msg = m.data;
      if ('reply' in msg) { pending.get(msg.id)?.resolve(msg.reply); pending.delete(msg.id); return; }
      if ('opened' in msg) { sessions.opened(msg.opened.connection, msg.opened.client, msg.opened.elicitation); return; }
      if ('frame' in msg) { void sessions.frame(msg.frame.connection, msg.frame.id, msg.frame.request); return; }
      if ('closed' in msg) { sessions.closed(msg.closed.connection, msg.closed.reason); return; }
      if (msg.event.kind === 'ready') { readyTimer.cancel(); markReady(true); return; }
      deps.log(`acp endpoint: ${msg.event.message}`, msg.event.level === 'error' ? 'error' : msg.event.level === 'warn' ? 'warn' : 'info');
    });
    c.onExit((code) => {
      // Only the current child's exit says anything about the surface; a child ended for missing its ready is history.
      for (const [id, p] of pending) if (p.child === c) { p.resolve({ kind: 'refused', code: 'acp.gone', headline: 'The ACP endpoint process ended' }); pending.delete(id); }
      if (child !== c) return;
      deps.log(`acp: the endpoint process exited (${code}); ACP is off until it is switched on again`, code === 0 ? 'info' : 'warn');
      child = null;
      ready = null;
      if (listening) {
        listening = false;
        deps.removeRecord();
        if (placement !== null) { deps.release(placement); placement = null; }
        problem = `The ACP endpoint process ended (${code}); switch ACP off and on again`;
      }
      sessions.switchedOff();
    });
    return ready;
  };

  const on = async (): Promise<CommandOutcome> => {
    if (listening) return { ok: true, value: state() };
    const placed = deps.place();
    if (!placed.ok) { problem = placed.reason; return { ok: false, code: 'acp.place-failed', headline: 'ACP could not be switched on', detail: placed.reason }; }
    if (!(await startChild())) {
      deps.release(placed.placement);
      // A child that never said it was ready is ended and forgotten: the next switch-on forks afresh.
      const stuck = child;
      child = null;
      ready = null;
      stuck?.kill();
      problem = 'The ACP endpoint process did not start';
      return { ok: false, code: 'acp.fork-failed', headline: 'ACP could not be switched on', detail: problem };
    }
    // A bind an earlier switch-on gave up on may still have landed: unbind first, so this bind meets a free endpoint.
    await request({ kind: 'acp.unbind' });
    const token = deps.mintToken();
    const bound = await request({ kind: 'acp.bind', token, address: placed.placement.address });
    if (bound.kind !== 'acp.state' || !bound.listening) {
      deps.release(placed.placement);
      problem = bound.kind === 'refused' ? `${bound.headline}${bound.detail === undefined ? '' : `: ${bound.detail}`}` : 'The ACP endpoint did not bind';
      return { ok: false, code: 'acp.bind-failed', headline: 'ACP could not be switched on', detail: problem };
    }
    const written = await deps.writeRecord({ v: 1, address: placed.placement.address, token, pid: deps.pid, startedAt: deps.now() }, deps.protector);
    if (!written.ok) {
      await request({ kind: 'acp.unbind' });
      deps.release(placed.placement);
      problem = written.reason;
      return { ok: false, code: 'acp.record-failed', headline: 'ACP could not be switched on', detail: written.reason };
    }
    placement = placed.placement;
    listening = true;
    problem = null;
    sessions.switchedOn();
    deps.log(`acp: switched on; the endpoint listens at ${placed.placement.address} (owner-private, no port; PD-MCP-006)`);
    return { ok: true, value: state() };
  };

  const off = async (): Promise<CommandOutcome> => {
    sessions.switchedOff();
    // The record goes first: from here no bridge finds an endpoint to reach.
    deps.removeRecord();
    if (listening) {
      const r = await request({ kind: 'acp.unbind' });
      if (r.kind !== 'acp.state') deps.log(`acp: the endpoint did not confirm the unbind (${r.headline}); the token is gone with the record`, 'warn');
    }
    listening = false;
    if (placement !== null) { deps.release(placement); placement = null; }
    problem = null;
    deps.log('acp: switched off');
    return { ok: true, value: state() };
  };

  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = chain.then(work, work);
    chain = next.then(() => undefined, () => undefined);
    return next;
  };

  const state = (): AcpSurfaceState => {
    const s = sessions.status();
    return { enabled: deps.preference.get(), listening, connections: s.connections, active: s.active, max: s.max, problem };
  };

  return {
    enable: () => serial(async () => { deps.preference.set(true); return on(); }),
    disable: () => serial(async () => { deps.preference.set(false); return off(); }),
    restore: () => serial(async () => {
      // A record left by a launch that ended without its quit names an endpoint nobody listens on: it goes first, always.
      deps.removeRecord();
      if (!deps.preference.get()) return;
      const r = await on();
      if (!r.ok) deps.log(`acp: the switch is on, but ACP could not be started at launch: ${r.detail ?? r.headline}`, 'warn');
    }),
    // At once: every connection closed and the record gone, so nothing new starts while the application stops; the
    // endpoint's unbind follows on the chain and the caller awaits it beside the run host's shutdown.
    quit: () => { sessions.switchedOff(); deps.removeRecord(); return serial(async () => { if (listening) await off(); }); },
    state,
    observe: (event) => sessions.observe(event),
    runHostExited: () => sessions.runHostExited(),
  };
}
