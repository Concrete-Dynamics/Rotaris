import { describe, expect, it, vi } from 'vitest';
import { CONTRACT_SCHEMA_VERSION, NAME_MAX } from '@rotaris/contracts';
import { FakeClock } from '@rotaris/kernel';
import { nodeClocks, posixProtector, type AcpEndpointRecord } from '@rotaris/platform';
import { createAcpSurface, type AcpEndpointChild } from './acp-surface.js';

/** A child that answers as the endpoint process does: ready at fork, a bind it can or cannot take, and connections. */
function fakeEndpoint(options: { bindFails?: boolean; neverReady?: boolean } = {}) {
  const received: unknown[] = [];
  let listener: ((m: unknown) => void) | null = null;
  let exit: ((code: number) => void) | null = null;
  let forks = 0;
  const emit = (m: unknown): void => { listener?.(m); };
  const child: AcpEndpointChild = {
    port: {
      postMessage: (m) => {
        received.push(m);
        const msg = m as { id?: number; request?: { kind: string } };
        if (msg.request !== undefined) {
          const listening = msg.request.kind === 'acp.bind' && !options.bindFails;
          queueMicrotask(() => emit({ v: CONTRACT_SCHEMA_VERSION, id: msg.id, reply: msg.request!.kind === 'acp.bind' && options.bindFails ? { kind: 'refused', code: 'acp.bind-failed', headline: 'no', detail: 'EADDRINUSE' } : { kind: 'acp.state', listening, connections: 0 } }));
        }
      },
      onMessage: (fn) => { listener = fn; return () => { listener = null; }; },
    },
    onExit: (fn) => { exit = fn; },
    kill: () => undefined,
  };
  return {
    fork: () => { forks += 1; if (!options.neverReady) queueMicrotask(() => emit({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'ready', process: 'acp-endpoint', pid: 99 } })); return child; },
    received, emit, forks: () => forks, exit: (code: number) => exit?.(code),
  };
}

/** The surface's own bound on a child that never says it is ready (`BOUND_MS`), passed on a fake clock. */
const READY_BOUND_MS = 10_000;
/** `enable` takes its turn in a queue before it forks: the bound runs from the fork, so wait until its timer is set. */
const boundSet = (clock: FakeClock): Promise<void> => vi.waitFor(() => { expect(clock.pendingCount()).toBe(1); }, { interval: 1 });

function surface(endpoint: ReturnType<typeof fakeEndpoint>, startOn = false, timers = nodeClocks().timers, coordinator: Partial<Parameters<typeof createAcpSurface>[0]['coordinator']> = {}) {
  let pref = startOn;
  const records: (AcpEndpointRecord | null)[] = [];
  const released: string[] = [];
  const logs: string[] = [];
  const s = createAcpSurface({
    log: (m) => logs.push(m), timers, pid: 4242, now: () => '2026-12-16T12:00:00.000Z',
    preference: { get: () => pref, set: (v) => { pref = v; } },
    fork: endpoint.fork,
    place: () => ({ ok: true, placement: { address: '/run/user/1/rotaris-acp-4242-ab.sock', ownDir: null } }),
    release: (p) => released.push(p.address),
    mintToken: () => 'T'.repeat(43),
    writeRecord: async (record) => { records.push(record); return { ok: true }; },
    removeRecord: () => { records.push(null); },
    protector: posixProtector(),
    coordinator: {
      openWorkspaces: () => [], checkAttach: async () => ({ ok: false, message: 'no' }), choices: async () => null,
      start: async () => ({ ok: true }), runHost: async () => ({ kind: 'ack' }), audit: () => undefined, mintSessionId: () => 's', canonical: (p) => p,
      ...coordinator,
    },
  });
  return { s, records, released, logs, pref: () => pref };
}

/** PD-MCP-006 clauses 2 and 3 / ADR-0069 points 3 to 5: the switch, the endpoint and the record. */
describe('the ACP surface in main', () => {
  it('refuses in words a reply the link would drop, so no client waits for an answer that never comes', async () => {
    const e = fakeEndpoint();
    const { s, logs } = surface(e, false, nodeClocks().timers, {
      openWorkspaces: () => [{ workspaceId: 'ws', root: '/w', wcId: 1 }],
      choices: async () => ({ models: ['m'.repeat(NAME_MAX + 1)], model: null, permissionMode: 'ask' }),
    });
    await s.enable();
    e.emit({ v: CONTRACT_SCHEMA_VERSION, opened: { connection: 'c1', client: null, elicitation: false } });
    e.emit({ v: CONTRACT_SCHEMA_VERSION, frame: { connection: 'c1', id: 5, request: { kind: 'session.new', cwd: '/w', goal: null } } });
    await vi.waitFor(() => { expect(e.received).toContainEqual({ v: CONTRACT_SCHEMA_VERSION, deliver: { connection: 'c1', frame: { kind: 'reply', id: 5, reply: { kind: 'refused', code: 'unavailable', message: expect.stringMatching(/log/) } } } }); });
    expect(logs.join('\n')).toMatch(/request 5 .*session\.model\.available/);
  });

  it('switches on: forks once, binds with a fresh token, then writes the record, and persists the switch', async () => {
    const e = fakeEndpoint();
    const { s, records, pref, logs } = surface(e);
    const r = await s.enable();
    expect(r).toMatchObject({ ok: true, value: { enabled: true, listening: true, connections: 0, active: 0, max: 4, problem: null } });
    expect(e.received[1]).toEqual({ v: CONTRACT_SCHEMA_VERSION, id: 2, request: { kind: 'acp.bind', token: 'T'.repeat(43), address: '/run/user/1/rotaris-acp-4242-ab.sock' } });
    expect(records).toEqual([{ v: 1, address: '/run/user/1/rotaris-acp-4242-ab.sock', token: 'T'.repeat(43), pid: 4242, startedAt: '2026-12-16T12:00:00.000Z' }]);
    expect(pref()).toBe(true);
    expect(logs.join('\n')).not.toContain('T'.repeat(43));
    await s.enable();
    expect(e.forks()).toBe(1);
    expect(e.received.filter((m) => (m as { request?: { kind: string } }).request?.kind === 'acp.bind')).toHaveLength(1);
  });

  it('switches off: deletes the record before it unbinds, releases the placement, and persists the switch', async () => {
    const e = fakeEndpoint();
    const { s, records, released, pref } = surface(e);
    await s.enable();
    const r = await s.disable();
    expect(r).toMatchObject({ ok: true, value: { enabled: false, listening: false } });
    expect(records.at(-1)).toBeNull();
    expect((e.received.at(-1) as { request: { kind: string } }).request.kind).toBe('acp.unbind');
    expect(released).toEqual(['/run/user/1/rotaris-acp-4242-ab.sock']);
    expect(pref()).toBe(false);
  });

  it('writes no record when the bind fails, and says why', async () => {
    const e = fakeEndpoint({ bindFails: true });
    const { s, records, released } = surface(e);
    const r = await s.enable();
    expect(r).toMatchObject({ ok: false, code: 'acp.bind-failed', detail: 'no: EADDRINUSE' });
    expect(records).toEqual([]);
    expect(released).toHaveLength(1);
    expect(s.state()).toMatchObject({ listening: false, problem: 'no: EADDRINUSE' });
  });

  it('restores the switch at launch from the preference, and leaves it on at quit', async () => {
    const e = fakeEndpoint();
    const { s, pref } = surface(e, true);
    await s.restore();
    expect(s.state().listening).toBe(true);
    await s.quit();
    expect(s.state().listening).toBe(false);
    expect(pref()).toBe(true);
    const off = surface(fakeEndpoint(), false);
    await off.s.restore();
    expect(off.s.state().listening).toBe(false);
  });

  it('welcomes a connection the endpoint opened, and reports the endpoint\'s exit as the surface going off', async () => {
    const e = fakeEndpoint();
    const { s, records } = surface(e);
    await s.enable();
    e.emit({ v: CONTRACT_SCHEMA_VERSION, opened: { connection: 'c1', client: { name: 'zed', title: null, version: '1' }, elicitation: false } });
    expect(e.received.at(-1)).toEqual({ v: CONTRACT_SCHEMA_VERSION, deliver: { connection: 'c1', frame: { kind: 'welcome', v: CONTRACT_SCHEMA_VERSION, connection: 'c1', maxSessions: 4 } } });
    expect(s.state().connections).toBe(1);
    e.exit(1);
    expect(s.state()).toMatchObject({ listening: false, connections: 0 });
    expect(s.state().problem).toMatch(/switch ACP off and on again/);
    expect(records.at(-1)).toBeNull();
  });

  it('refuses a connection while the surface is off', async () => {
    const e = fakeEndpoint();
    const { s } = surface(e);
    await s.enable();
    await s.disable();
    e.emit({ v: CONTRACT_SCHEMA_VERSION, opened: { connection: 'c2', client: null, elicitation: false } });
    expect(e.received.at(-1)).toEqual({ v: CONTRACT_SCHEMA_VERSION, drop: { connection: 'c2', reason: 'ACP is switched off' } });
  });

  it('gives up when the endpoint process never says it is ready', async () => {
    const e = fakeEndpoint({ neverReady: true });
    const clock = new FakeClock();
    const { s } = surface(e, false, clock.timers);
    let settled = false;
    const enabling = s.enable().finally(() => { settled = true; });
    await boundSet(clock);
    clock.advance(READY_BOUND_MS - 1);
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(settled).toBe(false);
    clock.advance(1);
    expect(await enabling).toMatchObject({ ok: false, code: 'acp.fork-failed' });
  });

  it('ignores the late exit of a child it ended for missing its ready, once a fresh one serves', async () => {
    const exits: ((code: number) => void)[] = [];
    let forks = 0;
    const fork = (): AcpEndpointChild => {
      forks += 1;
      const ready = forks > 1;
      let listener: ((m: unknown) => void) | null = null;
      const emit = (m: unknown): void => { listener?.(m); };
      if (ready) queueMicrotask(() => emit({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'ready', process: 'acp-endpoint', pid: forks } }));
      return {
        port: {
          postMessage: (m) => { const msg = m as { id?: number; request?: { kind: string } }; if (msg.request !== undefined) queueMicrotask(() => emit({ v: CONTRACT_SCHEMA_VERSION, id: msg.id, reply: { kind: 'acp.state', listening: msg.request!.kind === 'acp.bind', connections: 0 } })); },
          onMessage: (fn) => { listener = fn; return () => { listener = null; }; },
        },
        onExit: (fn) => { exits.push(fn); },
        kill: () => undefined,
      };
    };
    let pref = false;
    const clock = new FakeClock();
    const s = createAcpSurface({
      log: () => undefined, timers: clock.timers, pid: 1, now: () => 'now',
      preference: { get: () => pref, set: (v) => { pref = v; } },
      fork, place: () => ({ ok: true, placement: { address: '/run/x.sock', ownDir: null } }), release: () => undefined,
      mintToken: () => 'T'.repeat(43), writeRecord: async () => ({ ok: true }), removeRecord: () => undefined, protector: posixProtector(),
      coordinator: { openWorkspaces: () => [], checkAttach: async () => ({ ok: false, message: 'no' }), choices: async () => null, start: async () => ({ ok: true }), runHost: async () => ({ kind: 'ack' }), audit: () => undefined, mintSessionId: () => 's', canonical: (p) => p },
    });
    const first = s.enable();
    await boundSet(clock);
    clock.advance(READY_BOUND_MS);
    expect((await first).ok).toBe(false);
    expect((await s.enable()).ok).toBe(true);
    exits[0]!(1);
    expect(s.state()).toMatchObject({ listening: true, problem: null });
  });
});
