import { afterEach, describe, expect, it } from 'vitest';
import { request as httpRequest } from 'node:http';
import { InboundToken } from './guards.js';
import { callInboundTool, createInboundSurface, INBOUND_SERVER_INFO, projectChatText, statusText } from './surface.js';
import { createInboundListener } from './transport.js';
import { GOAL_MAX, type InboundAskHandler } from '@rotaris/contracts';

/**
 * REQ-MCP-119/121/122/123: THE SURFACE, driven through a real loopback socket and through its pure core.
 *
 * The HTTP cases bind the listener on `127.0.0.1` at an EPHEMERAL port (REQ-MCP-119) with a real fetch, so the token
 * refusal (401), the `Origin` refusal (403), the `Host` refusal (403) and the "missing Origin from a native client is
 * allowed" case are measured on the wire, not asserted about a pure function. The tool cases drive `callInboundTool`
 * directly, so the two-tool count and the strict input schema are measured without a server.
 */

/** A stand-in for main: the two asks answered with fixed values, so the surface's own behaviour is what is measured. */
const askHandler = (over: Partial<Record<'start' | 'status' | 'stop' | 'chat', unknown>> = {}): { readonly ask: InboundAskHandler; readonly calls: unknown[] } => {
  const calls: unknown[] = [];
  const ask: InboundAskHandler = async (a) => {
    calls.push(a);
    if (a.kind === 'inbound.startRun') return (over.start ?? { kind: 'inbound.runStarted', run: `inr_${'a'.repeat(32)}`, sessionId: 'S-1' }) as never;
    if (a.kind === 'inbound.controlRun') return { kind: 'inbound.runControlled', run: a.run, sessionId: 'S-1', action: a.action };
    if (a.kind === 'inbound.stopRun') return (over.stop ?? { kind: 'inbound.runStopping', run: a.run, sessionId: 'S-1' }) as never;
    if (a.kind !== 'inbound.runStatus') return (over.chat ?? { kind: 'inbound.projectChat', state: { entries: [] } }) as never;
    return (over.status ?? { kind: 'inbound.runStatus', status: { run: a.run, sessionId: 'S-1', state: 'running', stopReason: null } }) as never;
  };
  return { ask, calls };
};

/** One MCP request over the bound socket. `Host` is set explicitly: a fetch cannot override it (a forbidden header), so it is passed as a header on the Request the listener's conversion reads. */
async function mcpCall(base: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body),
  });
}

/** A raw HTTP request, where the `Host` header can be set — fetch silently drops an overridden one. */
function rawRequest(port: number, hostHeader: string, headers: Record<string, string>, body: unknown): Promise<number> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = httpRequest({ host: '127.0.0.1', port, method: 'POST', path: '/mcp', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Content-Length': Buffer.byteLength(payload), Host: hostHeader, ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode ?? 0)); });
    req.on('error', reject);
    req.end(payload);
  });
}

const open: { readonly close: () => Promise<void> }[] = [];
afterEach(async () => { for (const l of open.splice(0)) await l.close(); });

describe('REQ-MCP-119: the surface binds loopback on an ephemeral port, and only there', () => {
  it('binds 127.0.0.1 and (where the platform supplies it) ::1, and answers the OS-chosen port', async () => {
    const token = new InboundToken();
    token.rotate('tok');
    const { ask } = askHandler();
    const listener = createInboundListener({ token, ask, log: () => undefined });
    const binding = await listener.bind();
    open.push({ close: () => listener.unbind() });
    expect(binding.port).toBeGreaterThan(0);
    expect(binding.addresses).toContain('127.0.0.1');
    // Ephemeral: the OS chose it, so a fixed port is not what was bound.
    expect(binding.port).not.toBe(80);
    // It never binds 0.0.0.0: the bound address is a loopback one, never the wildcard.
    expect(binding.addresses.some((a) => a === '0.0.0.0' || a === '::')).toBe(false);
  });

  it('a second bind is refused rather than silently rebinding', async () => {
    const token = new InboundToken();
    token.rotate('tok');
    const { ask } = askHandler();
    const listener = createInboundListener({ token, ask, log: () => undefined });
    await listener.bind();
    open.push({ close: () => listener.unbind() });
    await expect(listener.bind()).rejects.toThrow(/already bound/);
  });
});

describe('REQ-MCP-121/122: the guards, measured on the wire', () => {
  async function bound(): Promise<{ readonly base: string; readonly port: number; readonly calls: unknown[] }> {
    const token = new InboundToken();
    token.rotate('the-secret-token');
    // ONE ask handler, the one actually wired into the listener: `calls` must come from THIS one, or a refusal assertion
    // is empty (repair, 2026-11-25 — the previous `bound()` built a throwaway handler whose `calls` was never the bound
    // listener's, so "the call never reaches main" could not fail).
    const { ask, calls } = askHandler();
    const listener = createInboundListener({ token, ask, log: () => undefined });
    const binding = await listener.bind();
    open.push({ close: () => listener.unbind() });
    return { base: `http://127.0.0.1:${binding.port}/mcp`, port: binding.port, calls };
  }

  it('a wrong token is refused (401) and the call never reaches main', async () => {
    const { base, calls } = await bound();
    const r = await mcpCall(base, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'rotaris_start_run', arguments: { prompt: 'p' } } }, { Authorization: 'Bearer wrong' });
    expect(r.status).toBe(401);
    // The spy is the BOUND listener's own ask handler: a refusal that reached main would land here.
    expect(calls).toEqual([]);
  });

  it('a missing token is refused (401) and reaches main for nothing', async () => {
    const { base, calls } = await bound();
    const r = await mcpCall(base, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'rotaris_start_run', arguments: { prompt: 'p' } } });
    expect(r.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('a FOREIGN Origin with a valid token is refused (403) and reaches main for nothing', async () => {
    const { base, calls } = await bound();
    const r = await mcpCall(base, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'rotaris_start_run', arguments: { prompt: 'p' } } }, { Authorization: 'Bearer the-secret-token', Origin: 'http://evil.example.com' });
    expect(r.status).toBe(403);
    expect(calls).toEqual([]);
  });

  it('a non-loopback Host is refused (403)', async () => {
    const { port } = await bound();
    const status = await rawRequest(port, 'evil.example.com', { Authorization: 'Bearer the-secret-token' }, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(status).toBe(403);
  });

  it('a missing Origin from a native client is ALLOWED — the request is SERVED, not merely not-refused (repair: 500 is not a pass)', async () => {
    const { base } = await bound();
    const r = await mcpCall(base, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'native', version: '1' } } }, { Authorization: 'Bearer the-secret-token' });
    // The assertion must be the served status, not "not 401 and not 403": the previous form accepted a 500 and so could
    // not tell a served request from an internal failure (repair, 2026-11-25).
    expect(r.status).toBe(200);
  });
});

describe('REQ-MCP-123 under PD-MCP-007: four run tools and two project chat tools', () => {
  it('PD-MCP-007: the HTTP tool call reaches main and returns the same handle', async () => {
    const token = new InboundToken();
    token.rotate('tok');
    const { ask, calls } = askHandler();
    const surface = createInboundSurface({ token, ask, log: () => undefined });
    const run = `inr_${'a'.repeat(32)}`;
    try {
      const response = await surface.fetch(new Request('http://127.0.0.1/mcp', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer tok', Host: '127.0.0.1' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'rotaris_control_run', arguments: { run, action: 'continue' } } }),
      }));
      expect(await response.text()).toContain(JSON.stringify({ run, sessionId: 'S-1', action: 'continue' }));
      expect(calls).toEqual([{ kind: 'inbound.controlRun', run, action: 'continue' }]);
    } finally {
      await surface.close();
    }
  });

  it('advertises exactly the six tools (PD-MCP-007)', async () => {
    const token = new InboundToken();
    token.rotate('tok');
    const { ask } = askHandler();
    const surface = createInboundSurface({ token, ask, log: () => undefined });
    // One initialize, then tools/list, against the SDK's own handler — the count is what the SDK advertises.
    const init = await surface.fetch(new Request('http://127.0.0.1/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer tok', Host: '127.0.0.1' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }),
    }));
    expect(init.status).toBe(200);
    const list = await surface.fetch(new Request('http://127.0.0.1/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer tok', Host: '127.0.0.1' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    }));
    const text = await list.text();
    const parsed = JSON.parse(text.includes('data:') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text) as { result?: { tools?: { name: string }[] } };
    const names = (parsed.result?.tools ?? []).map((t) => t.name).sort();
    expect(names).toEqual(['rotaris_control_run', 'rotaris_project_chat_post', 'rotaris_project_chat_read', 'rotaris_run_status', 'rotaris_start_run', 'rotaris_stop_run']);
    await surface.close();
    expect(INBOUND_SERVER_INFO.name).toBe('rotaris');
  });
});

describe('REQ-MCP-124: the start tool carries a prompt alone — every authority field is refused, not ignored', () => {
  it('PD-CONFIG-021: a start answers with the profiles a new run may name, and an unknown one is refused with them', async () => {
    const run = `inr_${'a'.repeat(32)}`;
    const started = await callInboundTool((async () => ({ kind: 'inbound.runStarted', run, sessionId: 'S-1', availableProfiles: ['Planning'] })) as never, 'rotaris_start_run', { prompt: 'p' });
    expect(started).toMatchObject({ isError: false, structured: { run, sessionId: 'S-1', availableProfiles: ['Planning'] } });
    const refused = await callInboundTool((async () => ({ kind: 'refused', code: 'inbound.profile', headline: 'The run profile cannot be used', detail: 'Unknown run profile “X”. Available: Planning.' })) as never, 'rotaris_start_run', { prompt: 'p', profileName: 'X' });
    expect(refused).toMatchObject({ isError: true, text: expect.stringContaining('Available: Planning.') });
  });

  it('starts on a prompt alone, and reduces the call to the one ask main answers', async () => {
    const { ask, calls } = askHandler();
    const out = await callInboundTool(ask, 'rotaris_start_run', { prompt: 'Do the thing.' });
    expect(out.isError).toBe(false);
    expect(calls).toEqual([{ kind: 'inbound.startRun', prompt: 'Do the thing.' }]);
  });

  it('PD-ORCH-023 clause 8: carries a session goal to main where the call names one, and refuses one that is empty, over the bound or not text', async () => {
    const { ask, calls } = askHandler();
    const out = await callInboundTool(ask, 'rotaris_start_run', { prompt: 'Fix the importer.', goal: 'Every importer test passes.' });
    expect(out.isError).toBe(false);
    expect(calls).toEqual([{ kind: 'inbound.startRun', prompt: 'Fix the importer.', goal: 'Every importer test passes.' }]);
    for (const goal of ['', 'x'.repeat(GOAL_MAX + 1), 42]) {
      const refused = await callInboundTool(ask, 'rotaris_start_run', { prompt: 'p', goal });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain('session goal');
    }
    expect(calls).toHaveLength(1);
  });

  it('refuses each authority field by name rather than ignoring it', async () => {
    const { ask } = askHandler();
    for (const field of ['sandboxMode', 'boardPermissions', 'effectiveRoot', 'worktree', 'runType', 'initialTodo', 'isolation', 'attach', 'workspaceId', 'sessionId']) {
      const out = await callInboundTool(ask, 'rotaris_start_run', { prompt: 'p', [field]: 'anything' });
      expect(out.isError, field).toBe(true);
      expect(out.text, field).toContain(field);
    }
  });

  it('refuses a missing, empty or wrongly-typed prompt', async () => {
    const { ask } = askHandler();
    expect((await callInboundTool(ask, 'rotaris_start_run', {})).isError).toBe(true);
    expect((await callInboundTool(ask, 'rotaris_start_run', { prompt: '' })).isError).toBe(true);
    expect((await callInboundTool(ask, 'rotaris_start_run', { prompt: 42 })).isError).toBe(true);
  });

  it('a refusal from main is reported to the caller in main’s own words', async () => {
    const { ask } = askHandler({ start: { kind: 'refused', code: 'inbound.run-active', headline: 'A run started through the surface is already active', detail: 'wait for the active run to end' } });
    const out = await callInboundTool(ask, 'rotaris_start_run', { prompt: 'p' });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('already active');
    expect(out.text).toContain('wait for the active run to end');
  });
});

describe('REQ-MCP-123/130: the status tool answers a handle, in the product’s own vocabulary', () => {
  it('renders a run’s state and stop reason as the surface’s text (the READING of the reason end to end is in main/inbound-wiring.test.ts)', async () => {
    // This file measures the SURFACE's rendering, with the answer handed in; the stop reason is READ from a run in
    // `apps/desktop/src/main/inbound-wiring.test.ts`, so an injected value here is a rendering fixture, not a proof.
    const { ask, calls } = askHandler({ status: { kind: 'inbound.runStatus', status: { run: `inr_${'a'.repeat(32)}`, sessionId: 'S-1', state: 'completed', stopReason: 'tasks_complete' } } });
    const out = await callInboundTool(ask, 'rotaris_run_status', { run: `inr_${'a'.repeat(32)}` });
    expect(out.isError).toBe(false);
    expect(out.text).toContain('completed');
    expect(out.text).toContain('tasks_complete');
    expect(out.text).not.toContain('the run has not stopped');
    expect(calls).toEqual([{ kind: 'inbound.runStatus', run: `inr_${'a'.repeat(32)}` }]);
  });

  it('REQ-MCP-125: renders that the run waits on a person when the status carries it', async () => {
    const { ask } = askHandler({ status: { kind: 'inbound.runStatus', status: { run: `inr_${'a'.repeat(32)}`, sessionId: 'S-1', state: 'running', stopReason: null, awaitingInput: true } } });
    const out = await callInboundTool(ask, 'rotaris_run_status', { run: `inr_${'a'.repeat(32)}` });
    expect(out.isError).toBe(false);
    expect(out.text).toContain('waiting for a person at the desktop');
    expect(JSON.parse(out.text)).toMatchObject({ awaitingInput: true });
  });

  it('REQ-MCP-123/130 (Minor, 2026-11-25): refuses a value that is not a handle AT THE SURFACE, without asking main', async () => {
    const { ask, calls } = askHandler();
    const out = await callInboundTool(ask, 'rotaris_run_status', { run: 'a-desktop-session-id' });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('requires a run handle');
    // A malformed handle never reaches main: the caller is refused rather than left to wait out an IPC bound.
    expect(calls).toEqual([]);
  });

  it('a well-formed but unknown handle reaches main, whose own refusal is rendered', async () => {
    const { ask, calls } = askHandler({ status: { kind: 'refused', code: 'inbound.unknown-run', headline: 'No run of this surface answers to that handle' } });
    const out = await callInboundTool(ask, 'rotaris_run_status', { run: `inr_${'b'.repeat(32)}` });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('No run of this surface answers to that handle');
    expect(calls).toEqual([{ kind: 'inbound.runStatus', run: `inr_${'b'.repeat(32)}` }]);
  });

  it('refuses a missing handle and an unknown tool name', async () => {
    const { ask } = askHandler();
    expect((await callInboundTool(ask, 'rotaris_run_status', {})).isError).toBe(true);
    expect((await callInboundTool(ask, 'rotaris_list_files', {})).isError).toBe(true);
  });

  it('REQ-MCP-123 (BLOCKER 3, 2026-11-25): an `idle` run does NOT read as stopped — a continuation may follow', () => {
    // idle is published BEFORE a plan-approve or a message-limit continue relaunches the same session, so the surface
    // must say the run has not stopped rather than claim an end that has not come.
    const text = statusText({ run: `inr_${'a'.repeat(32)}`, sessionId: 'S-1', state: 'idle', stopReason: null });
    expect(text).toContain('idle');
    expect(text).toContain('the run has not stopped');
    expect(text).not.toContain('it stopped');
  });

  it('the status text is the product’s own words, and no extra field rides along', () => {
    const text = statusText({ run: `inr_${'a'.repeat(32)}`, sessionId: 'S-1', state: 'paused', stopReason: null });
    expect(text).toContain('paused');
    // A PARK is not a stop: it still waits for its user, so "has not stopped" is right here.
    expect(text).toContain('the run has not stopped');
    expect(text).not.toContain('Bearer');
  });

  it('REQ-MCP-123 (BLOCKER D, 2026-11-25): a TERMINAL run without a published reason does not read as still running', () => {
    const text = statusText({ run: `inr_${'a'.repeat(32)}`, sessionId: 'S-1', state: 'completed', stopReason: null });
    expect(text).toContain('completed');
    expect(text).not.toContain('the run has not stopped');
    expect(text).toContain('it stopped');
    // A run still busy has not stopped, however recently the session last did.
    expect(statusText({ run: `inr_${'a'.repeat(32)}`, sessionId: 'S-1', state: 'running', stopReason: null })).toContain('the run has not stopped');
  });
});

describe('PD-ORCH-024 clause 7: the project chat tools', () => {
  const entry = (over: Record<string, unknown>) => ({ seq: 1, at: '2026-11-29T00:00:00.000Z', kind: 'ask', text: '', askSeq: null, sessionId: null, title: null, spawnState: null, status: null, stopReason: null, cost: null, ...over });
  const state = { entries: [entry({ text: 'add a dark mode' }), entry({ seq: 2, kind: 'spawn', text: 'add a dark mode', askSeq: 1, title: 'Dark mode', spawnState: 'started', sessionId: 'S-9' }), entry({ seq: 3, kind: 'report', text: 'Done.', title: 'Dark mode', sessionId: 'S-9', status: 'completed', stopReason: 'tasks_complete', cost: '$0.10' })] };

  it('posts the text as one ask and answers the ledger, structured and as text', async () => {
    const { ask, calls } = askHandler({ chat: { kind: 'inbound.projectChat', state } });
    const r = await callInboundTool(ask, 'rotaris_project_chat_post', { text: 'add a dark mode' });
    expect(calls).toEqual([{ kind: 'inbound.chatPost', text: 'add a dark mode' }]);
    expect(r.isError).toBe(false);
    expect(r.structured).toEqual({ entries: state.entries });
    expect(r.text).toContain('#2 session "Dark mode" started (S-9)');
    expect(r.text).toContain('#3 report "Dark mode" completed, tasks_complete (S-9): Done.');
  });
  it('refuses a post with no text or with a field a caller may not set, and asks main nothing', async () => {
    const { ask, calls } = askHandler();
    expect((await callInboundTool(ask, 'rotaris_project_chat_post', {})).isError).toBe(true);
    expect((await callInboundTool(ask, 'rotaris_project_chat_post', { text: 'x', workspaceId: 'w' })).isError).toBe(true);
    expect((await callInboundTool(ask, 'rotaris_project_chat_read', { sessionId: 's' })).isError).toBe(true);
    expect(calls).toEqual([]);
  });
  it('reads with no argument, and a refusal is told in main\'s words', async () => {
    const read = askHandler();
    expect((await callInboundTool(read.ask, 'rotaris_project_chat_read', undefined)).text).toBe('The project chat holds no entry yet.');
    expect(read.calls).toEqual([{ kind: 'inbound.chatRead' }]);
    const refused = askHandler({ chat: { kind: 'refused', code: 'inbound.no-workspace', headline: 'No workspace is open', detail: 'Open one.' } });
    expect(await callInboundTool(refused.ask, 'rotaris_project_chat_read', {})).toEqual({ isError: true, text: 'No workspace is open: Open one.' });
  });
  it('keeps the text form to the newest entries and says how many it left to the structured content', () => {
    const many = { entries: Array.from({ length: 45 }, (_, i) => entry({ seq: i + 1, text: `ask ${i + 1}` })) } as never;
    const lines = projectChatText(many).split('\n');
    expect(lines[0]).toBe('(5 older entries are in the structured content)');
    expect(lines).toHaveLength(41);
    expect(lines.at(-1)).toBe('#45 ask: ask 45');
  });
});

describe('PD-MCP-005: a follow-up, a stop and the answer, at the surface', () => {
  const handle = `inr_${'b'.repeat(32)}`;

  it('clause 1: `run` rides the start to main, and a value that is not a handle is refused without asking main', async () => {
    const { ask, calls } = askHandler();
    const ok = await callInboundTool(ask, 'rotaris_start_run', { prompt: 'and now the docs', run: handle });
    expect(ok.isError).toBe(false);
    expect(calls).toEqual([{ kind: 'inbound.startRun', prompt: 'and now the docs', run: handle }]);
    const bad = await callInboundTool(ask, 'rotaris_start_run', { prompt: 'p', run: 'a-desktop-session-id' });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('run handle');
    expect(calls).toHaveLength(1);
  });

  it('clause 2: the stop tool reduces to the one ask, answers that the stop was delivered, and renders main’s refusal', async () => {
    const { ask, calls } = askHandler();
    const stopped = await callInboundTool(ask, 'rotaris_stop_run', { run: handle });
    expect(stopped).toMatchObject({ isError: false, structured: { run: handle, sessionId: 'S-1', stopping: true } });
    expect(calls).toEqual([{ kind: 'inbound.stopRun', run: handle }]);
    const refused = await callInboundTool(askHandler({ stop: { kind: 'refused', code: 'inbound.run-not-active', headline: 'That run is not running', detail: 'Nothing to stop.' } }).ask, 'rotaris_stop_run', { run: handle });
    expect(refused).toMatchObject({ isError: true, text: 'That run is not running: Nothing to stop.' });
  });

  it('clause 2: the stop tool is strict — a value that is not a handle, a missing one and an extra field never reach main', async () => {
    const { ask, calls } = askHandler();
    for (const args of [{ run: 'a-desktop-session-id' }, {}, { run: handle, force: true }, { run: handle, sessionId: 'S-9' }]) {
      expect((await callInboundTool(ask, 'rotaris_stop_run', args)).isError, JSON.stringify(args)).toBe(true);
    }
    expect(calls).toHaveLength(0);
  });

  it('clause 3: an ended run’s answer is in the text and the structured content, and a status without one carries no `result`', async () => {
    const withAnswer = await callInboundTool(askHandler({ status: { kind: 'inbound.runStatus', status: { run: handle, sessionId: 'S-1', state: 'completed', stopReason: 'completed', result: 'Three tests pass.' } } }).ask, 'rotaris_run_status', { run: handle });
    expect(withAnswer.structured).toMatchObject({ state: 'completed', result: 'Three tests pass.' });
    expect(JSON.parse(withAnswer.text)).toMatchObject({ result: 'Three tests pass.' });
    const without = await callInboundTool(askHandler().ask, 'rotaris_run_status', { run: handle });
    expect(without.structured).not.toHaveProperty('result');
    expect(JSON.parse(without.text)).not.toHaveProperty('result');
  });
});

it('PD-MCP-007: controls accept just the active handle, action and steering text', async () => {
  const { ask, calls } = askHandler();
  const run = `inr_${'a'.repeat(32)}`;
  const call = (args: unknown) => callInboundTool(ask, 'rotaris_control_run', args);
  for (const args of [{ run, action: 'approve' }, { run, action: 'continue', text: 'x' }, { run, action: 'steer' },
    { run, action: 'steer', text: '  ' }, { run, action: 'pause', sessionId: 'S' }, { run: 'S', action: 'continue' }]) {
    expect((await call(args)).isError).toBe(true);
  }
  expect(calls).toEqual([]);
  expect(await call({ run, action: 'continue' })).toMatchObject({ isError: false, structured: { run, action: 'continue' } });
  expect(calls).toEqual([{ kind: 'inbound.controlRun', run, action: 'continue' }]);
});
