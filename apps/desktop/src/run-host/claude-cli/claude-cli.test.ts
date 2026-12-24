import { describe, expect, it } from 'vitest';
import { FakeClock } from '@rotaris/kernel';
import type { ChatMessage, ModelRequest, StreamPart, ToolSpec } from '@rotaris/model';
import { ClaudeCliModelClient, credentialConflict, failureOf, openingContent, renderHistory, WAITING_SESSION_IDLE_MS, type CliLaunch, type CliProcess } from './client.js';
import { launchTargetOf } from './launch.js';
import { LoopbackToolBridge, type BridgeSessionHandlers, type ToolBridge } from './tool-bridge.js';

/** A process that says what the test tells it to, and records what it was started with and told. */
class FakeProcess implements CliProcess {
  readonly written: string[] = [];
  killed = false;
  inputEnded = false;
  private line: (l: string) => void = () => undefined;
  private exit: (code: number | null, stderr: string) => void = () => undefined;
  write(l: string): void { this.written.push(l); }
  endInput(): void { this.inputEnded = true; }
  kill(): void { this.killed = true; }
  onLine(fn: (l: string) => void): void { this.line = fn; }
  onExit(fn: (code: number | null, stderr: string) => void): void { this.exit = fn; }
  say(...messages: unknown[]): void { for (const m of messages) this.line(JSON.stringify(m)); }
  end(code: number | null, stderr = ''): void { this.exit(code, stderr); }
}

const se = (event: unknown): unknown => ({ type: 'stream_event', event });
const textTurn = (text: string): unknown[] => [
  se({ type: 'message_start', message: { usage: { input_tokens: 2, cache_read_input_tokens: 100 } } }),
  se({ type: 'content_block_delta', delta: { type: 'text_delta', text } }),
  se({ type: 'message_delta', usage: { input_tokens: 2, cache_read_input_tokens: 100, output_tokens: 7 } }),
  se({ type: 'message_stop' }),
  { type: 'result', subtype: 'success', is_error: false, result: text, stop_reason: 'end_turn' },
];
const toolTurn = (id: string, name: string): unknown[] => [
  se({ type: 'message_start', message: { usage: { input_tokens: 5 } } }),
  se({ type: 'content_block_start', content_block: { type: 'tool_use', id, name: `mcp__rotaris__${name}` } }),
  se({ type: 'message_delta', usage: { input_tokens: 5, output_tokens: 20 } }),
  se({ type: 'message_stop' }),
];

function world(over: { env?: Record<string, string | undefined>; settings?: string | null } = {}) {
  const clock = new FakeClock();
  const launches: (CliLaunch & { process: FakeProcess })[] = [];
  const sessions: BridgeSessionHandlers[] = [];
  const released: number[] = [];
  const files = new Map<string, string>();
  const warns: string[] = [];
  const bridge: ToolBridge = {
    register: async (handlers) => { const i = sessions.push(handlers) - 1; return { config: { mcpServers: { rotaris: { type: 'http', url: `http://127.0.0.1:1/mcp/${i}`, headers: { Authorization: 'Bearer b' } } } }, release: () => { released.push(i); } }; },
    close: async () => undefined,
  };
  const client = new ClaudeCliModelClient({
    timers: clock, bridge, env: over.env ?? { PATH: '/bin', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'x' }, cwd: '/nowhere', readUserSettings: () => over.settings ?? null,
    launch: (l) => { const process = new FakeProcess(); launches.push({ ...l, process }); return process; },
    writeSessionFile: (kind, text) => { const path = `/files/${kind}-${files.size}`; files.set(path, text); return path; }, removeFile: (path) => { files.delete(path); },
    log: () => undefined, warn: (m) => { warns.push(m); },
  });
  return { clock, client, launches, sessions, released, files, warns };
}

const tools: ToolSpec[] = [
  { name: 'read_file', description: 'Reads a file', parameters: { type: 'object', properties: { path: { type: 'string' } } } },
  { name: 'write_file', description: 'Writes a file', parameters: { type: 'object', properties: { path: { type: 'string' } } } },
];
const sys: ChatMessage = { role: 'system', content: [{ kind: 'text', text: 'You are the orchestrator.' }] };
const user = (text: string): ChatMessage => ({ role: 'user', content: [{ kind: 'text', text }] });
const request = (messages: ChatMessage[], over: Partial<ModelRequest> = {}): ModelRequest => ({
  model: { providerId: 'claude-code', modelId: 'haiku', dialect: 'chat' }, messages, thinking: 'unset', signal: new AbortController().signal, timeoutMs: 60_000, retries: 0, resolveCredential: async () => 'claude-code-local-tool', tools, ...over,
});

/** Reads a step to its end, feeding the process between parts through `feed` once the stream has been opened. */
async function step(stream: AsyncIterable<{ ok: true; value: StreamPart } | { ok: false; error: { code: string; status?: number; providerMessage?: string; headline: string } }>, feed: () => void | Promise<void>) {
  const parts: StreamPart[] = [];
  let error: { code: string; status?: number; providerMessage?: string; headline: string } | null = null;
  const it = stream[Symbol.asyncIterator]();
  const first = it.next();
  await new Promise((r) => setImmediate(r));
  await feed();
  for (let r = await first; !r.done; r = await it.next()) { if (r.value.ok) parts.push(r.value.value); else { error = r.value.error; break; } }
  // As a `for await` does when its body leaves early: the stream is told it is done with, and its cleanup runs.
  await it.return?.();
  return { parts, error };
}

describe('the Claude Code client (PD-PROVIDER-002)', () => {
  it('starts the installed tool as a model only: its tools off, its settings unread, the product\'s bridge its one tool server, no credential handed over', async () => {
    const w = world();
    const { parts, error } = await step(w.client.stream(request([sys, user('hi')])), () => w.launches[0]!.process.say(...textTurn('Hello')));
    expect(error).toBeNull();
    const l = w.launches[0]!;
    expect(l.executable).toBe('claude');
    expect(l.cwd).toBe('/nowhere');
    const flag = (name: string): string | undefined => l.args[l.args.indexOf(name) + 1];
    expect(l.args).toEqual(expect.arrayContaining(['-p', '--strict-mcp-config', '--no-session-persistence', '--include-partial-messages']));
    expect(flag('--tools')).toBe('');
    expect(flag('--setting-sources')).toBe('');
    expect(flag('--allowedTools')).toBe('mcp__rotaris');
    expect(flag('--model')).toBe('haiku');
    expect(flag('--input-format')).toBe('stream-json');
    expect(l.args).not.toContain('--effort');
    // The instructions and the tool description went by file, and the files are gone when the turn is over.
    expect(flag('--system-prompt-file')).toMatch(/^\/files\/instructions-/);
    expect(flag('--mcp-config')).toMatch(/^\/files\/tools-/);
    expect(w.files.size).toBe(0);
    // The process authenticates itself: nothing is added that is a credential, and the two nesting markers are withheld.
    expect(l.env['CLAUDECODE']).toBeUndefined();
    expect(l.env['CLAUDE_CODE_ENTRYPOINT']).toBeUndefined();
    expect(Object.keys(l.env).filter((k) => /TOKEN|KEY|SECRET/i.test(k))).toEqual([]);
    expect(JSON.stringify(l.args)).not.toContain('claude-code-local-tool');
    expect(JSON.parse(l.process.written[0]!)).toEqual({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'hi' }] } });
    expect(parts).toEqual([{ kind: 'text', delta: 'Hello' }, { kind: 'usage', usage: { input: 102, output: 7 } }, { kind: 'finish', reason: 'stop' }]);
    expect(l.process.killed).toBe(true);
    expect(w.released).toEqual([0]);
    expect(w.clock.pendingCount()).toBe(0);
  });

  it('hands a tool call to the run loop and answers it with the next step\'s result, on the same process', async () => {
    const w = world();
    const first = await step(w.client.stream(request([sys, user('read it')])), async () => {
      w.launches[0]!.process.say(...toolTurn('toolu_1', 'read_file'));
      // The tool's own request reaches the bridge after the message that asked for it.
      void w.sessions[0]!.call({ callId: 'toolu_1', name: 'read_file', args: { path: 'package.json' } }).then((r) => { answered.push(r); });
    });
    expect(first.error).toBeNull();
    expect(first.parts).toEqual([
      { kind: 'tool-input', callId: 'toolu_1' },
      { kind: 'tool-call', callId: 'toolu_1', name: 'read_file', argsDelta: '{"path":"package.json"}' },
      { kind: 'usage', usage: { input: 5, output: 20 } },
      { kind: 'finish', reason: 'stop' },
    ]);
    expect(w.sessions[0]!.tools().map((t) => t.name)).toEqual(['read_file', 'write_file']);
    // The process waits; nothing was answered and nothing killed.
    expect(w.launches[0]!.process.killed).toBe(false);
    expect(answered).toEqual([]);
    const history: ChatMessage[] = [sys, user('read it'), { role: 'assistant', content: [{ kind: 'tool-call', callId: 'toolu_1', name: 'read_file', args: '{"path":"package.json"}' }] }, { role: 'tool', content: [{ kind: 'tool-result', callId: 'toolu_1', name: 'read_file', result: '{"name":"x"}', isError: false }] }];
    const second = await step(w.client.stream(request(history)), () => w.launches[0]!.process.say(...textTurn('x')));
    expect(answered).toEqual([{ text: '{"name":"x"}', isError: false }]);
    expect(w.launches).toHaveLength(1);
    expect(second.parts.at(0)).toEqual({ kind: 'text', delta: 'x' });
    expect(second.parts.at(-1)).toEqual({ kind: 'finish', reason: 'stop' });
    expect(w.launches[0]!.process.killed).toBe(true);
  });
  const answered: { text: string; isError: boolean }[] = [];

  it('REQ-ORCH-089 / REQ-CHAT-163: the tool is asked for summarized thinking, which reaches the run as reasoning while the model thinks (issue 170)', async () => {
    const w = world();
    const { parts, error } = await step(w.client.stream(request([sys, user('think')])), () => w.launches[0]!.process.say(
      se({ type: 'message_start', message: { usage: { input_tokens: 2 } } }),
      se({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }),
      se({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Weighing ' } }),
      se({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'the options.' } }),
      se({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } }),
      ...textTurn('Done').slice(1),
    ));
    expect(error).toBeNull();
    const l = w.launches[0]!;
    expect(l.args[l.args.indexOf('--thinking-display') + 1]).toBe('summarized');
    expect(parts.filter((p) => p.kind === 'reasoning')).toEqual([{ kind: 'reasoning', delta: 'Weighing ' }, { kind: 'reasoning', delta: 'the options.' }]);
    expect(w.warns).toEqual([]);
  });

  it('a tool that refuses the display argument is started again without it, once, and the turn is answered (issue 170)', async () => {
    const w = world();
    const first = await step(w.client.stream(request([sys, user('hi')])), async () => {
      w.launches[0]!.process.end(1, "error: unknown option '--thinking-display'");
      await new Promise((r) => setImmediate(r));
      w.launches[1]!.process.say(...textTurn('Hello'));
    });
    expect(first.error).toBeNull();
    expect(first.parts.at(0)).toEqual({ kind: 'text', delta: 'Hello' });
    expect(w.launches).toHaveLength(2);
    expect(w.launches[0]!.args).toContain('--thinking-display');
    expect(w.launches[1]!.args).not.toContain('--thinking-display');
    expect(w.launches[0]!.process.killed).toBe(true);
    expect(w.warns).toEqual([expect.stringMatching(/does not accept --thinking-display/)]);
    // Later turns start without it and are not warned about again.
    await step(w.client.stream(request([sys, user('again')])), () => w.launches[2]!.process.say(...textTurn('x')));
    expect(w.launches[2]!.args).not.toContain('--thinking-display');
    expect(w.warns).toHaveLength(1);
    // Any other early end is still the failure it was, never a silent restart.
    const failed = await step(w.client.stream(request([sys, user('once more')])), () => w.launches[3]!.process.end(1, 'Not logged in · Please run /login'));
    expect(failed.error?.status).toBe(401);
    expect(w.launches).toHaveLength(4);
  });

  it('two first turns on a tool that refuses the display argument are both started again without it, with one warning (issue 170)', async () => {
    const w = world();
    const a = step(w.client.stream(request([sys, user('a')])), () => undefined);
    const b = step(w.client.stream(request([sys, user('b')])), () => undefined);
    await new Promise((r) => setImmediate(r));
    expect(w.launches).toHaveLength(2);
    w.launches[0]!.process.end(1, "error: unknown option '--thinking-display'");
    w.launches[1]!.process.end(1, "error: unknown option '--thinking-display'");
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    expect(w.launches).toHaveLength(4);
    w.launches[2]!.process.say(...textTurn('A'));
    w.launches[3]!.process.say(...textTurn('B'));
    const [ra, rb] = await Promise.all([a, b]);
    expect([ra.error, rb.error]).toEqual([null, null]);
    expect(w.launches.slice(2).every((l) => !l.args.includes('--thinking-display'))).toBe(true);
    expect(w.warns).toHaveLength(1);
  });

  it('a retry inside the tool is logged with its status and delay, and yields no part (issue 170)', async () => {
    const w = world();
    const { parts } = await step(w.client.stream(request([sys, user('hi')])), () => w.launches[0]!.process.say(
      { type: 'system', subtype: 'api_retry', attempt: 2, max_retries: 10, retry_delay_ms: 30000, error_status: 429, error: 'rate_limit' },
      ...textTurn('Hello'),
    ));
    expect(parts.at(0)).toEqual({ kind: 'text', delta: 'Hello' });
    expect(w.warns).toEqual(['claude code: the tool is retrying its API call (attempt 2 of 10), status 429, rate_limit, next in 30000 ms; no model event reaches the run meanwhile']);
  });

  it('REQ-ORCH-089 / REQ-NOTIFY-112 / REQ-CHAT-164: each piece of a tool call\'s streamed arguments is a `tool-input` part, so a long call is not silent (issue 170)', async () => {
    const w = world();
    const pieces = ['{"pa', 'th":', '"pack', 'age.json"}'];
    const first = await step(w.client.stream(request([sys, user('read it')])), async () => {
      w.launches[0]!.process.say(
        se({ type: 'message_start', message: { usage: { input_tokens: 5 } } }),
        se({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'mcp__rotaris__read_file', input: {} } }),
        ...pieces.map((partial_json) => se({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json } })),
        se({ type: 'content_block_stop', index: 0 }),
        se({ type: 'message_delta', usage: { input_tokens: 5, output_tokens: 20 } }),
        se({ type: 'message_stop' }),
      );
      void w.sessions[0]!.call({ callId: 'toolu_1', name: 'read_file', args: { path: 'package.json' } });
    });
    expect(first.error).toBeNull();
    // One part when the call starts and one per piece; the call itself still arrives once, whole.
    expect(first.parts).toEqual([
      ...Array.from({ length: 1 + pieces.length }, () => ({ kind: 'tool-input', callId: 'toolu_1' })),
      { kind: 'tool-call', callId: 'toolu_1', name: 'read_file', argsDelta: '{"path":"package.json"}' },
      { kind: 'usage', usage: { input: 5, output: 20 } },
      { kind: 'finish', reason: 'stop' },
    ]);
    w.client.shutdown();
  });

  /**
   * PD-PROVIDER-002 clause 3. Claude Code sends a message's calls to a tool server one after another, the next once the one
   * before it is answered, unless the server declares a tool read-only. Until 2026-12-23 a step ended only when all of a
   * message's calls stood at the bridge, so two calls in one message waited for each other until the idle bound.
   */
  describe('several tool calls in one message, sent one after another', () => {
    const NAMES = ['a.txt', 'b.txt', 'c.txt'];
    const idOf = (name: string): string => `toolu_${name[0]}`;
    /** The message as the tool streams it: each call's block, then the call as the tool read it. */
    const message = (names: readonly string[], stop = 'tool_use'): unknown[] => [
      se({ type: 'message_start', message: { usage: { input_tokens: 5 } } }),
      ...names.flatMap((name, index) => [
        se({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: idOf(name), name: 'mcp__rotaris__read_file', input: {} } }),
        { type: 'assistant', message: { content: [{ type: 'tool_use', id: idOf(name), name: 'mcp__rotaris__read_file', input: { path: name } }] } },
        se({ type: 'content_block_stop', index }),
      ]),
      se({ type: 'message_delta', delta: { stop_reason: stop }, usage: { input_tokens: 5, output_tokens: 20 } }),
      se({ type: 'message_stop' }),
    ];
    type World = ReturnType<typeof world>;
    /** The tool's side: a call, its answer, the next call. */
    const oneByOne = (w: World, names: readonly string[], log: string[]): Promise<void> => (async () => {
      for (const name of names) {
        log.push(`ask ${name}`);
        const r = await w.sessions[0]!.call({ callId: idOf(name), name: 'read_file', args: { path: name } });
        log.push(`${r.isError ? 'error' : 'got'} ${r.text}`);
      }
    })();
    const history = (results: readonly { name: string; text: string; isError?: boolean }[]): ChatMessage[] => [sys, user('read them'),
      { role: 'assistant', content: results.map((r) => ({ kind: 'tool-call', callId: idOf(r.name), name: 'read_file', args: JSON.stringify({ path: r.name }) })) },
      { role: 'tool', content: results.map((r) => ({ kind: 'tool-result', callId: idOf(r.name), name: 'read_file', result: r.text, isError: r.isError ?? false })) }];
    const callsOf = (parts: readonly StreamPart[]): unknown[] => parts.flatMap((p) => (p.kind === 'tool-call' ? [p.argsDelta] : []));

    it('all reach the run loop in the message\'s order, and each is answered with its own result, a refusal among them', async () => {
      const w = world();
      const log: string[] = [];
      let tool: Promise<void> = Promise.resolve();
      const first = await step(w.client.stream(request([sys, user('read them')])), () => { w.launches[0]!.process.say(...message(NAMES)); tool = oneByOne(w, NAMES, log); });
      expect(first.error).toBeNull();
      expect(callsOf(first.parts)).toEqual(NAMES.map((path) => JSON.stringify({ path })));
      expect(first.parts.at(-1)).toEqual({ kind: 'finish', reason: 'stop' });
      // Only the first is at the bridge, and it is not answered before the run loop has decided on it.
      expect(log).toEqual(['ask a.txt']);
      const second = await step(w.client.stream(request(history([{ name: 'a.txt', text: 'A' }, { name: 'b.txt', text: 'denied by the user', isError: true }, { name: 'c.txt', text: 'C' }]))), async () => {
        await tool;
        w.launches[0]!.process.say(...textTurn('done'));
      });
      expect(log).toEqual(['ask a.txt', 'got A', 'ask b.txt', 'error denied by the user', 'ask c.txt', 'got C']);
      expect(second.error).toBeNull();
      expect(second.parts.at(0)).toEqual({ kind: 'text', delta: 'done' });
      expect(w.launches).toHaveLength(1);
      expect(w.clock.pendingCount()).toBe(0);
    });

    it('calls sent together are answered as before, each with its own result', async () => {
      const w = world();
      const answers: Promise<{ text: string }>[] = [];
      const first = await step(w.client.stream(request([sys, user('read them')])), () => {
        w.launches[0]!.process.say(...message(NAMES));
        for (const name of [...NAMES].reverse()) answers.push(w.sessions[0]!.call({ callId: idOf(name), name: 'read_file', args: { path: name } }));
      });
      expect(callsOf(first.parts)).toEqual(NAMES.map((path) => JSON.stringify({ path })));
      await step(w.client.stream(request(history(NAMES.map((name) => ({ name, text: name.toUpperCase() }))))), () => w.launches[0]!.process.say(...textTurn('done')));
      expect((await Promise.all(answers)).map((r) => r.text)).toEqual(['C.TXT', 'B.TXT', 'A.TXT']);
    });

    it('a second message of several calls is not answered from the first one\'s results', async () => {
      const w = world();
      const log: string[] = [];
      let tool: Promise<void> = Promise.resolve();
      await step(w.client.stream(request([sys, user('read them')])), () => { w.launches[0]!.process.say(...message(['a.txt', 'b.txt'])); tool = oneByOne(w, ['a.txt', 'b.txt'], log); });
      const next = await step(w.client.stream(request(history([{ name: 'a.txt', text: 'A' }, { name: 'b.txt', text: 'B' }]))), async () => {
        await tool;
        w.launches[0]!.process.say(...message(['c.txt', 'd.txt']));
        tool = oneByOne(w, ['c.txt', 'd.txt'], log);
      });
      expect(callsOf(next.parts)).toEqual(['{"path":"c.txt"}', '{"path":"d.txt"}']);
      expect(log).toEqual(['ask a.txt', 'got A', 'ask b.txt', 'got B', 'ask c.txt']);
      await step(w.client.stream(request([...history([{ name: 'a.txt', text: 'A' }, { name: 'b.txt', text: 'B' }]), ...history([{ name: 'c.txt', text: 'C' }, { name: 'd.txt', text: 'D' }]).slice(2)])), async () => { await tool; w.launches[0]!.process.say(...textTurn('done')); });
      expect(log.slice(5)).toEqual(['got C', 'ask d.txt', 'got D']);
      expect(w.launches).toHaveLength(1);
    });

    it('an abort answers the call that waits, and one sent after it, as failures, and ends the process', async () => {
      const w = world();
      const log: string[] = [];
      let tool: Promise<void> = Promise.resolve();
      const abort = new AbortController();
      await step(w.client.stream(request([sys, user('read them')])), () => { w.launches[0]!.process.say(...message(NAMES)); tool = oneByOne(w, ['a.txt'], log); });
      const second = await step(w.client.stream(request(history(NAMES.map((name) => ({ name, text: name }))), { signal: abort.signal })), async () => { await tool; abort.abort(); });
      expect(second.error).toMatchObject({ code: 'aborted' });
      expect(w.launches[0]!.process.killed).toBe(true);
      // The results of b and c were kept for calls that had not come; with the turn gone they are given to nobody.
      await oneByOne(w, ['b.txt'], log);
      expect(log).toEqual(['ask a.txt', 'got a.txt', 'ask b.txt', expect.stringContaining('error This call could not be matched')]);
      expect(w.released).toEqual([0]);

      const v = world();
      const cut: string[] = [];
      await step(v.client.stream(request([sys, user('read them')])), () => { v.launches[0]!.process.say(...message(NAMES)); tool = oneByOne(v, ['a.txt'], cut); });
      v.client.shutdown();
      await tool;
      expect(cut).toEqual(['ask a.txt', expect.stringContaining('error The run ended before')]);
    });

    it('a message cut short at its length is not run from its text: its whole calls count once the tool sends one', async () => {
      const w = world();
      let ended = false;
      const reading = step(w.client.stream(request([sys, user('read them')])), () => w.launches[0]!.process.say(...message(NAMES, 'max_tokens'))).then((r) => { ended = true; return r; });
      for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
      expect(ended).toBe(false);
      void w.sessions[0]!.call({ callId: idOf('a.txt'), name: 'read_file', args: { path: 'a.txt' } });
      // The last block is the one the length cut, whatever the tool made of its arguments.
      expect(callsOf((await reading).parts)).toEqual(['{"path":"a.txt"}', '{"path":"b.txt"}']);
      // Should the tool send it all the same, it is told so at once: no step will answer it.
      expect(await w.sessions[0]!.call({ callId: idOf('c.txt'), name: 'read_file', args: {} })).toEqual({ text: expect.stringContaining('cut off'), isError: true });
      w.client.shutdown();
    });

    it('a cut call that reached the bridge before its message ended is refused, and the step reads on', async () => {
      const w = world();
      let sent: Promise<{ text: string; isError: boolean }> | null = null;
      const { parts, error } = await step(w.client.stream(request([sys, user('read them')])), async () => {
        sent = w.sessions[0]!.call({ callId: idOf('a.txt'), name: 'read_file', args: {} });
        w.launches[0]!.process.say(...message(['a.txt'], 'max_tokens'), ...textTurn('again'));
      });
      expect(error).toBeNull();
      expect(callsOf(parts)).toEqual([]);
      expect(parts.at(-1)).toEqual({ kind: 'finish', reason: 'stop' });
      expect(await sent!).toEqual({ text: expect.stringContaining('cut off'), isError: true });
    });
  });

  /**
   * PD-PROVIDER-002 clause 3: the calls the product runs are the ones made to ITS tools. Claude Code answers any other itself
   * ("No such tool available", an argument text that is no JSON) and lets the model try again, so a call taken from the message
   * alone ran one the model was told had failed. Measured 2026-12-23 with Claude Code 2.1.356 against a scripted endpoint.
   */
  describe('a call Claude Code refuses itself', () => {
    const made = (calls: readonly { id: string; name: string; input: Record<string, unknown> }[]): unknown[] => [
      se({ type: 'message_start', message: { usage: { input_tokens: 5 } } }),
      ...calls.flatMap(({ id, name, input }, index) => [
        se({ type: 'content_block_start', index, content_block: { type: 'tool_use', id, name, input: {} } }),
        se({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: '{' } }),
        { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } },
        se({ type: 'content_block_stop', index }),
      ]),
      se({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { input_tokens: 5, output_tokens: 20 } }),
      se({ type: 'message_stop' }),
    ];
    const input = { path: 'x', content: '1' };
    const ran = (parts: readonly StreamPart[]): unknown[] => parts.flatMap((p) => (p.kind === 'tool-call' ? [`${p.callId} ${p.name}`] : []));

    it('a tool named without the bridge\'s prefix is not run, and the corrected call is run once', async () => {
      const w = world();
      const { parts, error } = await step(w.client.stream(request([sys, user('write it')])), () => {
        w.launches[0]!.process.say(...made([{ id: 'toolu_1', name: 'write_file', input }]), ...made([{ id: 'toolu_2', name: 'mcp__rotaris__write_file', input }]));
        void w.sessions[0]!.call({ callId: 'toolu_2', name: 'write_file', args: input });
      });
      expect(error).toBeNull();
      expect(ran(parts)).toEqual(['toolu_2 write_file']);
      // The refused call is still the model at work, not silence.
      expect(parts.filter((p) => p.kind === 'tool-input' && p.callId === 'toolu_1')).toHaveLength(2);
      w.client.shutdown();
    });

    it('beside a call to the product\'s own tool, only that one is run and owed', async () => {
      const w = world();
      let answer: Promise<{ text: string }> | null = null;
      const first = await step(w.client.stream(request([sys, user('go')])), () => {
        w.launches[0]!.process.say(...made([{ id: 'toolu_1', name: 'mcp__rotaris__read_file', input: { path: 'y' } }, { id: 'toolu_2', name: 'terminal', input: { command: 'x' } }, { id: 'toolu_3', name: 'mcp__other__write_file', input }]));
        answer = w.sessions[0]!.call({ callId: 'toolu_1', name: 'read_file', args: { path: 'y' } });
      });
      expect(ran(first.parts)).toEqual(['toolu_1 read_file']);
      expect(first.parts.filter((p) => p.kind === 'tool-input').map((p) => p.callId)).toEqual(['toolu_1', 'toolu_1', 'toolu_2', 'toolu_2', 'toolu_3', 'toolu_3']);
      await step(w.client.stream(request([sys, user('go'), { role: 'assistant', content: [{ kind: 'tool-call', callId: 'toolu_1', name: 'read_file', args: '{"path":"y"}' }] }, { role: 'tool', content: [{ kind: 'tool-result', callId: 'toolu_1', name: 'read_file', result: 'Y', isError: false }] }])), () => w.launches[0]!.process.say(...textTurn('done')));
      expect((await answer!).text).toBe('Y');
      expect(w.launches).toHaveLength(1);
    });

    it('arguments the tool could not read as JSON are not run', async () => {
      const w = world();
      const { parts, error } = await step(w.client.stream(request([sys, user('go')])), () => w.launches[0]!.process.say(
        ...made([{ id: 'toolu_1', name: 'mcp__rotaris__write_file', input: { __unparsedToolInput: { raw: '{"path":"x', len: 10 } } }]), ...textTurn('sorry')));
      expect(error).toBeNull();
      expect(ran(parts)).toEqual([]);
      expect(parts.filter((p) => p.kind === 'text')).toEqual([{ kind: 'text', delta: 'sorry' }]);
    });

    it('a tool name the session was not offered is not run, though only its spelling differs from one that was', async () => {
      const w = world();
      const { parts, error } = await step(w.client.stream(request([sys, user('write it')])), () => {
        w.launches[0]!.process.say(...made([{ id: 'toolu_1', name: 'mcp__rotaris__Write_File', input }]), ...made([{ id: 'toolu_2', name: 'mcp__rotaris__write_file', input }]));
        void w.sessions[0]!.call({ callId: 'toolu_2', name: 'write_file', args: input });
      });
      expect(error).toBeNull();
      expect(ran(parts)).toEqual(['toolu_2 write_file']);
      w.client.shutdown();
    });

    it('arguments that are JSON but no object beside a valid call do not hold the step, and only the valid call is owed', async () => {
      const w = world();
      const { parts, error } = await step(w.client.stream(request([sys, user('go')])), () => {
        w.launches[0]!.process.say(...made([
          { id: 'toolu_1', name: 'mcp__rotaris__read_file', input: { path: 'y' } },
          { id: 'toolu_2', name: 'mcp__rotaris__write_file', input: 'not an object' as unknown as Record<string, unknown> },
        ]));
        void w.sessions[0]!.call({ callId: 'toolu_1', name: 'read_file', args: { path: 'y' } });
      });
      expect(error).toBeNull();
      expect(ran(parts)).toEqual(['toolu_1 read_file']);
      expect(parts.at(-1)).toEqual({ kind: 'finish', reason: 'stop' });
      w.client.shutdown();
    });

    it('arguments that are an array are no object either, beside a valid call', async () => {
      const w = world();
      const { parts, error } = await step(w.client.stream(request([sys, user('go')])), () => {
        w.launches[0]!.process.say(...made([
          { id: 'toolu_1', name: 'mcp__rotaris__read_file', input: { path: 'y' } },
          { id: 'toolu_2', name: 'mcp__rotaris__write_file', input: [] as unknown as Record<string, unknown> },
        ]));
        void w.sessions[0]!.call({ callId: 'toolu_1', name: 'read_file', args: { path: 'y' } });
      });
      expect(error).toBeNull();
      expect(ran(parts)).toEqual(['toolu_1 read_file']);
      expect(parts.at(-1)).toEqual({ kind: 'finish', reason: 'stop' });
      w.client.shutdown();
    });
  });

  it('a step whose model or instructions differ from the waiting process starts its own, never answering with the old one', async () => {
    for (const [what, change] of [
      ['model', (r: ModelRequest): ModelRequest => ({ ...r, model: { ...r.model, modelId: 'opus' } })],
      ['instructions', (r: ModelRequest): ModelRequest => ({ ...r, messages: [{ role: 'system', content: [{ kind: 'text', text: 'You are another orchestrator.' }] }, ...r.messages.slice(1)] })],
    ] as const) {
      const w = world();
      await step(w.client.stream(request([sys, user('read it')])), () => {
        w.launches[0]!.process.say(...toolTurn('toolu_1', 'read_file'));
        void w.sessions[0]!.call({ callId: 'toolu_1', name: 'read_file', args: {} });
      });
      const history: ChatMessage[] = [sys, user('read it'),
        { role: 'assistant', content: [{ kind: 'tool-call', callId: 'toolu_1', name: 'read_file', args: '{}' }] },
        { role: 'tool', content: [{ kind: 'tool-result', callId: 'toolu_1', name: 'read_file', result: 'R', isError: false }] }];
      const next = await step(w.client.stream(change(request(history))), () => {
        const p = w.launches.at(-1)!.process;
        p.say(...textTurn('done'));
      });
      expect(w.launches, what).toHaveLength(2);
      expect(w.launches[0]!.process.killed, what).toBe(true);
      expect(next.error).toBeNull();
      const args = w.launches[1]!.args;
      expect(args[args.indexOf('--model') + 1], what).toBe(what === 'model' ? 'opus' : 'haiku');
      w.client.shutdown();
    }
  });

  it('starts anew with the conversation as text when no process waits for the results a step carries, and gives up a waiting one at its idle bound', async () => {
    const w = world();
    await step(w.client.stream(request([sys, user('read it')])), async () => {
      w.launches[0]!.process.say(...toolTurn('toolu_9', 'read_file'));
      void w.sessions[0]!.call({ callId: 'toolu_9', name: 'read_file', args: {} }).then((r) => { gaveUp.push(r); });
    });
    w.clock.advance(WAITING_SESSION_IDLE_MS);
    await new Promise((r) => setImmediate(r));
    expect(w.launches[0]!.process.killed).toBe(true);
    expect(gaveUp).toEqual([{ text: expect.stringContaining('ended before'), isError: true }]);
    const history: ChatMessage[] = [sys, user('read it'), { role: 'assistant', content: [{ kind: 'text', text: 'Reading.' }, { kind: 'tool-call', callId: 'toolu_9', name: 'read_file', args: '{}' }] }, { role: 'tool', content: [{ kind: 'tool-result', callId: 'toolu_9', name: 'read_file', result: 'contents', isError: false }] }];
    const again = await step(w.client.stream(request(history)), () => w.launches[1]!.process.say(...textTurn('done')));
    expect(again.error).toBeNull();
    expect(w.launches).toHaveLength(2);
    const opening = (JSON.parse(w.launches[1]!.process.written[0]!) as { message: { content: { text: string }[] } }).message.content[0]!.text;
    expect(opening).toContain('<tool_result id="toolu_9" tool="read_file">\ncontents\n</tool_result>');
    expect(opening).toContain('Continue from where it stands');
  });
  const gaveUp: { text: string; isError: boolean }[] = [];

  it('REQ-PROVIDER-048: refuses before every prompt while another credential outranks the subscription, naming each source', async () => {
    expect(credentialConflict({}, null)).toBeNull();
    expect(credentialConflict({ ANTHROPIC_API_KEY: '' }, '{"model":"x"}')).toBeNull();
    const both = credentialConflict({ ANTHROPIC_API_KEY: 'k', CLAUDE_CODE_USE_BEDROCK: '1' }, '{"apiKeyHelper":"/bin/helper"}')!;
    expect(both).toContain('ANTHROPIC_API_KEY');
    expect(both).toContain('CLAUDE_CODE_USE_BEDROCK');
    expect(both).toContain('apiKeyHelper');
    expect(both).not.toContain(' k');
    const w = world({ env: { ANTHROPIC_AUTH_TOKEN: 't' } });
    const { error } = await step(w.client.stream(request([sys, user('hi')])), () => undefined);
    expect(error).toMatchObject({ code: 'validation', providerMessage: expect.stringContaining('ANTHROPIC_AUTH_TOKEN') });
    expect(w.launches).toEqual([]);
  });

  it('ends the process on an abort, an idle bound and its own failure, and reads the failure for its class', async () => {
    const w = world();
    const abort = new AbortController();
    const aborted = await step(w.client.stream(request([sys, user('hi')], { signal: abort.signal })), () => abort.abort());
    expect(aborted.error).toMatchObject({ code: 'aborted' });
    expect(w.launches[0]!.process.killed).toBe(true);
    const idle = await step(w.client.stream(request([sys, user('hi')], { timeoutMs: 1_000 })), () => w.clock.advance(1_000));
    expect(idle.error).toMatchObject({ code: 'timeout' });
    const limit = await step(w.client.stream(request([sys, user('hi')])), () => w.launches[2]!.process.say({ type: 'result', subtype: 'success', is_error: true, result: 'Claude usage limit reached. Your limit will reset at 3am.' }));
    expect(limit.error).toMatchObject({ code: 'http', status: 429 });
    const gone = await step(w.client.stream(request([sys, user('hi')])), () => w.launches[3]!.process.end(null));
    expect(gone.error).toMatchObject({ code: 'connection', providerMessage: expect.stringContaining('Install Claude Code') });
    expect(failureOf('Invalid API key · Please run /login', null)).toMatchObject({ status: 401 });
    expect(failureOf('boom', 529)).toMatchObject({ code: 'http', status: 529 });
    expect(failureOf('boom', null)).toMatchObject({ code: 'unknown' });
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.files.size).toBe(0);
  });

  it('renders a conversation for a process that was not there for it', () => {
    const messages: ChatMessage[] = [sys, user('one'), { role: 'assistant', content: [{ kind: 'text', text: 'two' }] }, user('three')];
    expect(renderHistory(messages)).toBe('<user>\none\n</user>\n<assistant>\ntwo\n</assistant>\n<user>\nthree\n</user>');
    const opening = openingContent(messages);
    expect(opening[0]).toMatchObject({ type: 'text', text: expect.stringContaining('<assistant>\ntwo\n</assistant>') });
    expect(opening[1]).toEqual({ type: 'text', text: 'three' });
    expect(openingContent([sys, { role: 'user', content: [{ kind: 'image', mediaType: 'image/png', base64: 'AAAA' }] }])).toEqual([{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }]);
  });
});

describe('the tool bridge (PD-PROVIDER-002 clause 3)', () => {
  it('serves one session\'s tools to the bearer it gave that session and to no one else, and hands a call to the handler', async () => {
    const bridge = new LoopbackToolBridge();
    const calls: unknown[] = [];
    const reg = await bridge.register({ tools: () => tools, call: async (c) => { calls.push(c); return { text: 'result text', isError: false }; } });
    const { url, headers } = reg.config.mcpServers['rotaris']!;
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f]{32}$/);
    const post = async (body: unknown, h: Record<string, string> = headers, to = url) => fetch(to, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    expect((await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, {})).status).toBe(401);
    expect((await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { Authorization: 'Bearer wrong' })).status).toBe(401);
    expect((await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers, url.replace(/[0-9a-f]{32}$/, '0'.repeat(32)))).status).toBe(404);
    expect((await fetch(url, { headers })).status).toBe(405);
    expect(await (await post({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25' } })).json()).toMatchObject({ result: { protocolVersion: '2025-11-25', capabilities: { tools: {} } } });
    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    expect(await (await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).json()).toEqual({ jsonrpc: '2.0', id: 1, result: { tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.parameters })) } });
    const called = await (await post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_file', arguments: { path: 'a' }, _meta: { 'claudecode/toolUseId': 'toolu_5' } } })).json();
    expect(called).toEqual({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: 'result text' }], isError: false } });
    expect(calls).toEqual([{ callId: 'toolu_5', name: 'read_file', args: { path: 'a' } }]);
    expect(await (await post({ jsonrpc: '2.0', id: 3, method: 'resources/list' })).json()).toMatchObject({ error: { code: -32601 } });
    reg.release();
    expect((await post({ jsonrpc: '2.0', id: 4, method: 'tools/list' })).status).toBe(404);
    await bridge.close();
  });
});

describe('how the tool is started (PD-PROVIDER-002 clause 1)', () => {
  const args = ['-p', '--tools', '', '--model', 'haiku', '--system-prompt-file', 'instructions-ab12.txt', '--allowedTools', 'mcp__rotaris'];
  it('passes the arguments as they are when no shell reads them', () => {
    expect(launchTargetOf('claude', args, false)).toEqual({ command: 'claude', args });
  });
  it('writes a command shim\'s line without escaping, and refuses an argument the interpreter would read as syntax', () => {
    expect(launchTargetOf('claude', args, true)).toEqual({ command: 'cmd.exe', args: ['/d', '/s', '/c', '"claude -p --tools "" --model haiku --system-prompt-file instructions-ab12.txt --allowedTools mcp__rotaris"'], windowsVerbatimArguments: true });
    for (const hostile of ['a b', 'a&calc', 'a"b', 'a|b', '%PATH%', 'a^b', 'a>b', '(x)', 'a\\b']) expect(() => launchTargetOf('claude', ['--model', hostile], true)).toThrow(/command interpreter/);
  });
});
