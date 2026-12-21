#!/usr/bin/env node
/**
 * `pnpm acp-proof` — the ACP server mode (PD-MCP-006, ADR-0069) measured in the BUILT application, driven by the
 * OFFICIAL ACP client (`@agentclientprotocol/sdk`, the version `apps/desktop/package.json` pins) through `rotaris --acp`
 * bridges spawned exactly as an agent host spawns them, against the scripted dialect: no provider, no key, no network.
 *
 * The scenario is issue 193's: one repository opened in the desktop, five worktrees of it, a host that opens one
 * session per worktree. What it measures, each a check in `results.json`:
 *
 *  - a bridge writes nothing but JSON-RPC to its standard output, refuses a request before `initialize`, and answers
 *    an older protocol version with version 1 (v1's negotiation: the client decides), in raw JSON-RPC;
 *  - `initialize` through the SDK answers version 1 and the capabilities;
 *  - four sessions in four worktrees; a fifth, from the same or another connection, is refused at once (never queued);
 *  - a second connection reaches none of the first's sessions (prompt and load answer "not found");
 *  - a prompt turn streams agent text and a `write_file` tool call, asks the client's permission with the desktop's three
 *    answers, writes the file in that worktree once the client allows it, and ends `end_turn`;
 *  - a cancel ends the open turn `cancelled`, and the next prompt in the same session ends `end_turn`;
 *  - a bridge that goes while its approval waits leaves the approval at the desktop (its dialog open), where the
 *    desktop's own answer completes the run — the existing policy, unchanged;
 *  - a later connection loads a session the gone one held, replaying its history before the answer, and resumes another.
 *
 * Flags: `--skip-build`. Every launch keeps Chromium's sandbox, as every proof's does (`hostSwitches` alone).
 */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { client, methods, ndJsonStream } from '@agentclientprotocol/sdk';
import { barEnclosingRepository, buildDesktop, cleanEnvironment, dataDirFor, electron, evidenceDirectory, hostSwitches, mainEntry, proofIsolationEnv } from './lib/harness.mjs';
import { endOverrun, exitWithin, hasExited, trackLaunch } from './lib/bounded-launch.mjs';
import { startApp, stopApp, stopOverrunMessage, until, within } from './lib/driver.mjs';

const output = evidenceDirectory('acp-proof');
const skipBuild = process.argv.includes('--skip-build');
const POSIX = process.platform !== 'win32';
const STEP_MS = 60_000;

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
barEnclosingRepository();
if (!skipBuild) buildDesktop(output);

/** @type {{ name: string, ok: boolean, detail: string }[]} */
const results = [];
/** @param {string} name @param {boolean} ok @param {string} detail */
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : ` — ${detail}`}`);
}

/**
 * @template T
 * @param {Promise<T>} pending
 * @param {string} what
 * @returns {Promise<T>}
 */
async function bounded(pending, what) {
  const r = await within(pending, STEP_MS);
  if (r === null) throw new Error(`${what} was not answered within ${STEP_MS} ms`);
  if ('error' in r) throw r.error;
  return /** @type {T} */ (r.value);
}

/** @param {unknown} e @returns {{ code: number | null, message: string }} */
function rpcError(e) {
  const x = /** @type {{ code?: unknown, message?: unknown }} */ (e);
  return { code: typeof x?.code === 'number' ? x.code : null, message: typeof x?.message === 'string' ? x.message : String(e) };
}

// ---------------------------------------------------------------------------------------------------- the repository
const repo = join(output, 'repo');
const trees = [1, 2, 3, 4, 5].map((n) => join(output, 'trees', `t${n}`));
/** @param {number} i @returns {string} */
const tree = (i) => /** @type {string} */ (trees[i]);
/** @param {string} cwd @param {string[]} args */
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
mkdirSync(repo, { recursive: true });
git(repo, ['init', '-q', '-b', 'main']);
git(repo, ['config', 'user.name', 'ACP proof']);
git(repo, ['config', 'user.email', 'acp-proof@rotaris.invalid']);
writeFileSync(join(repo, 'README.md'), '# A repository an ACP host works in\n');
// The scripted models, the asking default (so a write meets an approval) and `single` (REQ-ORCH-025: the entry role gets the
// direct-work bundle, so the scripted `write` step has a tool to call), committed so every worktree carries it too.
mkdirSync(join(repo, '.rotaris'), { recursive: true });
writeFileSync(join(repo, '.rotaris', 'agents.yaml'), [
  '# scratch configuration written by acp-proof',
  'models:',
  '  scripted: { provider: scripted, model_id: scripted }',
  '  scripted-b: { provider: scripted, model_id: scripted-b }',
  'small_model: scripted',
  'medium_model: scripted',
  'large_model: scripted',
  'runtime:',
  '  permission_mode: ask',
  'rotaris:',
  '  delegation_strategy: single',
  '',
].join('\n'));
git(repo, ['add', 'README.md', '.rotaris/agents.yaml']);
git(repo, ['commit', '-q', '-m', 'initial']);
for (const [i, tree] of trees.entries()) git(repo, ['worktree', 'add', '-q', '-b', `acp-t${i + 1}`, tree]);

// ---------------------------------------------------------------------------------------------------- the application
const profile = join(output, 'profile');
const started = await startApp({ root: profile, workspace: repo, extra: { ROTARIS_SCRIPT: 'write,wait:2500,answer' } });
const { driver } = started;
const bridgeEnv = { ...cleanEnvironment(), ...proofIsolationEnv({ profileRoot: profile, local: started.local, preferences: started.preferences }) };
const posixRecord = join(dataDirFor(started.local), 'acp', 'endpoint.json');
/** A command through main's own `runCommand`, the renderer's path; resolves with the outcome's value. @param {any} request @param {string} what */
async function command(request, what) {
  const outcome = await bounded(driver.command(request), what);
  if (!outcome?.ok) throw new Error(`${what} was refused: ${JSON.stringify(outcome)}`);
  return outcome.value;
}

/** @type {{ name: string, child: import('node:child_process').ChildProcess, raw: () => string }[]} */
const bridges = [];

/**
 * One `rotaris --acp` bridge, spawned as an agent host spawns it: its standard streams are the protocol, its standard
 * error is kept beside the evidence, and every byte of its standard output is kept to read back.
 * @param {string} name
 */
function spawnBridge(name) {
  // PD-MCP-006 revision 2: drive one client with no display and verify its rules in a different client's replay.
  const headless = name === 'host-a';
  const env = { ...bridgeEnv };
  const rules = join(output, 'host.md');
  if (headless) {
    delete env.DISPLAY;
    delete env.WAYLAND_DISPLAY;
    writeFileSync(rules, 'Keep the change small.');
  }
  const options = { env, stdio: /** @type {const} */ ('pipe'), detached: POSIX, windowsHide: true };
  const child = headless
    ? spawn(process.execPath, [join(dirname(mainEntry), 'acp-headless.js'), '--rules-file', rules], options)
    : spawn(electron, [mainEntry, ...hostSwitches, '--acp'], options);
  trackLaunch(child, env);
  let raw = '';
  /** @type {ReadableStreamDefaultController<Uint8Array> | null} */
  let controller = null;
  const readable = new ReadableStream({ start: (c) => { controller = c; } });
  child.stdout?.on('data', (/** @type {Buffer} */ chunk) => { raw += chunk.toString('utf8'); controller?.enqueue(new Uint8Array(chunk)); });
  child.stdout?.on('end', () => { try { controller?.close(); } catch { /* already closed */ } });
  child.stderr?.on('data', (/** @type {Buffer} */ chunk) => { appendFileSync(join(output, `bridge-${name}.stderr.log`), chunk); });
  const entry = { name, child, raw: () => raw };
  bridges.push(entry);
  const writable = /** @type {WritableStream<Uint8Array>} */ (Writable.toWeb(/** @type {import('node:stream').Writable} */ (child.stdin)));
  return { child, raw: () => raw, stream: ndJsonStream(writable, readable) };
}

/** Ends a bridge the way a host does — its input closes — and holds it to ending by itself. @param {import('node:child_process').ChildProcess} child */
async function endBridge(child, what = 'the bridge') {
  child.stdin?.end();
  const exit = await exitWithin(child, 20_000);
  if (exit) {
    check(`${what} ends by itself when its input closes`, exit.code === 0, `exited ${exit.code ?? exit.signal}`);
    return `exited ${exit.code ?? exit.signal}`;
  }
  const ended = await endOverrun(child, { graceMs: 5_000, group: POSIX });
  const note = `did not end within 20 s of its input closing; ended: ${JSON.stringify(ended.exit)}`;
  check(`${what} ends by itself when its input closes`, false, note);
  return note;
}

/**
 * An SDK client over a bridge, recording what it is told. `permission` decides each permission request; returning
 * `null` leaves it unanswered (a host that goes before its user answers).
 * @param {string} name
 * @param {{ permission?: (params: any) => Promise<any> | any | null }} [options]
 */
function sdkClient(name, options = {}) {
  const b = spawnBridge(name);
  /** @type {{ sessionId: string, update: any }[]} */
  const updates = [];
  /** @type {any[]} */
  const permissions = [];
  const app = client({ name: `acp-proof-${name}` })
    .onNotification(methods.client.session.update, (ctx) => { updates.push({ sessionId: ctx.params.sessionId, update: ctx.params.update }); })
    .onRequest(methods.client.session.requestPermission, (ctx) => {
      permissions.push(ctx.params);
      const decided = options.permission ? options.permission(ctx.params) : { outcome: { outcome: 'selected', optionId: 'once' } };
      return decided === null ? new Promise(() => undefined) : decided;
    });
  const connection = app.connect(b.stream);
  return { ...b, agent: connection.agent, connection, updates, permissions };
}

/** A raw JSON-RPC line client: what a bridge answers, line by line, with nothing parsed for it. @param {string} name */
function rawClient(name) {
  const b = spawnBridge(name);
  const reader = b.stream.readable.getReader();
  const writer = b.stream.writable.getWriter();
  return {
    child: b.child,
    raw: b.raw,
    /** @param {any} message */
    send: (message) => writer.write(message),
    /** @returns {Promise<any>} */
    next: async () => { const r = await bounded(reader.read(), `a line from bridge ${name}`); return /** @type {any} */ (r.value); },
  };
}

let failed = false;
try {
  // ------------------------------------------------------------------------------------------------ switching ACP on
  const off = await command({ kind: 'acp.status' }, 'acp.status');
  check('the ACP surface is off until the user switches it on', off?.enabled === false && off?.listening === false && !existsSync(posixRecord), JSON.stringify(off));
  const raw0 = rawClient('switched-off');
  await raw0.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } });
  const refusedOff = await raw0.next();
  check('a bridge says how to switch ACP on when it is off', refusedOff?.error?.code === -31003 && /switch on Settings › MCP servers/.test(refusedOff?.error?.message ?? ''), JSON.stringify(refusedOff?.error));
  await endBridge(raw0.child, 'the switched-off bridge');

  const on = await command({ kind: 'acp.setEnabled', enabled: true }, 'acp.setEnabled');
  await until(() => Promise.resolve(existsSync(posixRecord)), (v) => v, { timeoutMs: 15_000, what: 'the endpoint record' });
  const recordMode = POSIX ? (statSync(posixRecord).mode & 0o777).toString(8) : 'acl';
  check('switching ACP on binds the endpoint and writes the owner-only record', on?.listening === true && (!POSIX || recordMode === '600'), `${JSON.stringify(on)}; record mode ${recordMode}`);

  // ------------------------------------------------------------------------------------------------ raw protocol
  const raw = rawClient('raw');
  await raw.send({ jsonrpc: '2.0', id: 1, method: 'session/new', params: { cwd: repo, mcpServers: [] } });
  const early = await raw.next();
  check('a request before initialize is an invalid request', early?.id === 1 && early?.error?.code === -32600, JSON.stringify(early?.error));
  await raw.send({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: 0 } });
  const old = await raw.next();
  check('an older protocol version is answered with version 1, and the client decides (v1 negotiation)', old?.error === undefined && old?.result?.protocolVersion === 1, JSON.stringify(old?.result?.protocolVersion ?? old?.error));
  await raw.send({ jsonrpc: '2.0', id: 4, method: 'session/fork', params: {} });
  const unknown = await raw.next();
  check('an unknown method is method-not-found', unknown?.error?.code === -32601, JSON.stringify(unknown?.error));
  await endBridge(raw.child, 'the raw bridge');

  // ------------------------------------------------------------------------------------------------ four worktrees
  const a = sdkClient('host-a');
  const initA = await bounded(a.agent.request(methods.agent.initialize, { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'four-worktree-host', version: '1.0.0' } }), 'initialize');
  check('initialize answers protocol version 1 and the capabilities', initA.protocolVersion === 1 && initA.agentCapabilities?.loadSession === true && initA.agentCapabilities?.sessionCapabilities?.resume !== undefined && initA.agentInfo?.name === 'rotaris', JSON.stringify(initA.agentCapabilities));
  const elsewhere = await within(a.agent.request(methods.agent.session.new, { cwd: output, mcpServers: [] }), STEP_MS);
  const elsewhereError = elsewhere !== null && 'error' in elsewhere ? rpcError(elsewhere.error) : null;
  check('a directory no open workspace holds is refused', elsewhereError?.code === -31002 && /open in Rotaris/.test(elsewhereError.message), JSON.stringify(elsewhereError));
  /** @type {string[]} */
  const ids = [];
  /** @type {any[]} */
  const opened = [];
  /** @param {number} i @returns {string} */
  const sid = (i) => /** @type {string} */ (ids[i]);
  for (const tree of trees.slice(0, 4)) {
    const s = await bounded(a.agent.request(methods.agent.session.new, { cwd: tree, mcpServers: [] }), `session/new ${tree}`);
    ids.push(s.sessionId);
    opened.push(s);
  }
  const models = opened[3]?.configOptions?.[0];
  const chosen = await within(a.agent.request(methods.agent.session.setConfigOption, { sessionId: sid(3), configId: 'model', value: 'scripted-b' }), STEP_MS);
  const chosenValue = chosen !== null && !('error' in chosen) ? chosen.value.configOptions?.[0]?.currentValue : null;
  const tooWide = await within(a.agent.request(methods.agent.session.setMode, { sessionId: sid(3), modeId: 'autonomous' }), STEP_MS);
  check('a session offers the workspace\'s models and modes no more permissive than its own, and takes a choice among them', models?.category === 'model' && chosenValue === 'scripted-b' && JSON.stringify(opened[3]?.modes?.availableModes?.map((/** @type {any} */ m) => m.id)) === '["restricted","ask"]' && tooWide !== null && 'error' in tooWide && rpcError(tooWide.error).code === -32602, `model ${chosenValue}; modes ${JSON.stringify(opened[3]?.modes)}`);
  check('four sessions open in four worktrees', new Set(ids).size === 4, ids.join(', '));
  const fifthStarted = Date.now();
  const fifth = await within(a.agent.request(methods.agent.session.new, { cwd: tree(4), mcpServers: [] }), STEP_MS);
  const fifthError = fifth && 'error' in fifth ? rpcError(fifth.error) : null;
  check('a fifth session is refused at once, never queued', fifthError?.code === -31001 && Date.now() - fifthStarted < 5_000, JSON.stringify(fifthError));

  // ------------------------------------------------------------------------------------------------ isolation
  const b = sdkClient('host-b');
  await bounded(b.agent.request(methods.agent.initialize, { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'second-host', version: '1.0.0' } }), 'initialize B');
  const bFifth = await within(b.agent.request(methods.agent.session.new, { cwd: tree(4), mcpServers: [] }), STEP_MS);
  check('the cap counts every connection: a second connection\'s session is the fifth too', bFifth !== null && 'error' in bFifth && rpcError(bFifth.error).code === -31001, bFifth && 'error' in bFifth ? rpcError(bFifth.error).message : 'accepted');
  const foreignPrompt = await within(b.agent.request(methods.agent.session.prompt, { sessionId: sid(0), prompt: [{ type: 'text', text: 'not mine' }] }), STEP_MS);
  const foreignLoad = await within(b.agent.request(methods.agent.session.load, { sessionId: sid(0), cwd: tree(0), mcpServers: [] }), STEP_MS);
  const bList = await bounded(b.agent.request(methods.agent.session.list, {}), 'session/list B');
  check('a second connection reaches none of the first\'s sessions', foreignPrompt !== null && 'error' in foreignPrompt && rpcError(foreignPrompt.error).code === -32002 && foreignLoad !== null && 'error' in foreignLoad && rpcError(foreignLoad.error).code === -32002 && bList.sessions.length === 0, `prompt ${JSON.stringify(foreignPrompt && 'error' in foreignPrompt ? rpcError(foreignPrompt.error) : null)}, list ${bList.sessions.length}`);
  await endBridge(b.child, 'host B');

  // ------------------------------------------------------------------------------------------------ a turn with an approval
  const turn1 = await bounded(a.agent.request(methods.agent.session.prompt, { sessionId: sid(0), prompt: [{ type: 'text', text: 'Fix the failing unit test in worktree one.' }] }), 'session/prompt t1');
  const t1Updates = a.updates.filter((u) => u.sessionId === ids[0]).map((u) => u.update);
  const toolCall = t1Updates.find((u) => u.sessionUpdate === 'tool_call');
  const toolDone = t1Updates.find((u) => u.sessionUpdate === 'tool_call_update' && u.status === 'completed');
  const options = a.permissions[0]?.options?.map((/** @type {any} */ o) => o.kind).join(',');
  check('a turn streams agent text and its tool call', t1Updates.some((u) => u.sessionUpdate === 'agent_message_chunk') && toolCall?.kind === 'edit' && /write_file/.test(toolCall?.title ?? '') && toolDone !== undefined, t1Updates.map((u) => u.sessionUpdate).join(','));
  check('the client is asked with the desktop\'s three answers, and its allow writes the file in that worktree', options === 'allow_once,allow_always,reject_once' && existsSync(join(tree(0), 'NOTES.md')) && !existsSync(join(repo, 'NOTES.md')), `options ${options}`);
  check('the turn ends end_turn', turn1.stopReason === 'end_turn', JSON.stringify(turn1));

  // ------------------------------------------------------------------------------------------------ cancel, then prompt again
  const cancelling = a.agent.request(methods.agent.session.prompt, { sessionId: sid(1), prompt: [{ type: 'text', text: 'Fix the failing unit test in worktree two.' }] });
  await until(() => Promise.resolve(a.updates.some((u) => u.sessionId === ids[1] && u.update.sessionUpdate === 'tool_call_update' && u.update.status === 'completed')), (v) => v, { timeoutMs: STEP_MS, what: 'the second session\'s tool call' });
  await a.agent.notify(methods.agent.session.cancel, { sessionId: sid(1) });
  const cancelled = await bounded(cancelling, 'the cancelled prompt');
  check('a cancel ends the open turn cancelled', cancelled.stopReason === 'cancelled', JSON.stringify(cancelled));
  const again = await bounded(a.agent.request(methods.agent.session.prompt, { sessionId: sid(1), prompt: [{ type: 'text', text: 'Carry on in worktree two.' }] }), 'the prompt after the cancel');
  check('the next prompt in the cancelled session ends end_turn', again.stopReason === 'end_turn', JSON.stringify(again));
  await endBridge(a.child, 'host A');

  // ------------------------------------------------------------------------------------------------ disconnect mid-approval
  const c = sdkClient('host-c', { permission: () => null });
  await bounded(c.agent.request(methods.agent.initialize, { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'host-that-goes', version: '1.0.0' } }), 'initialize C');
  const third = await bounded(c.agent.request(methods.agent.session.new, { cwd: tree(2), mcpServers: [] }), 'session/new t3');
  void c.agent.request(methods.agent.session.prompt, { sessionId: third.sessionId, prompt: [{ type: 'text', text: 'Fix the failing unit test in worktree three.' }] }).catch(() => undefined);
  await until(() => Promise.resolve(c.permissions.length > 0), (v) => v, { timeoutMs: STEP_MS, what: 'the forwarded approval' });
  const approvalId = c.permissions[0]?._meta?.rotaris?.approvalRequestId;
  const gone = await endBridge(c.child, 'host C, gone mid-approval');
  // The existing policy, unchanged: the dialog the desktop presented all along is still open, and its own button answers.
  await bounded(driver.waitFor('button', { text: 'Approve once', window: 'approval', timeoutMs: 15_000 }), 'the desktop\'s approval dialog');
  const listed = await bounded(driver.windows(), 'the windows');
  const dialogOpen = (listed?.auxiliary ?? []).some((/** @type {any} */ w) => w.role === 'approval');
  await bounded(driver.click('button', { text: 'Approve once', window: 'approval' }), 'the dialog\'s Approve once');
  await until(() => Promise.resolve(existsSync(join(tree(2), 'NOTES.md'))), (v) => v, { timeoutMs: STEP_MS, what: 'the third worktree\'s file' });
  check('a bridge that goes leaves its approval at the desktop, where the dialog\'s own answer completes the write', typeof approvalId === 'string' && dialogOpen && existsSync(join(tree(2), 'NOTES.md')), `bridge ${gone}; approval ${approvalId}; dialog ${dialogOpen}`);

  // ------------------------------------------------------------------------------------------------ load and resume
  const d = sdkClient('host-d');
  await bounded(d.agent.request(methods.agent.initialize, { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'returning-host', version: '1.0.0' } }), 'initialize D');
  const list = await bounded(d.agent.request(methods.agent.session.list, {}), 'session/list D');
  const before = d.updates.length;
  await bounded(d.agent.request(methods.agent.session.load, { sessionId: sid(0), cwd: tree(0), mcpServers: [] }), 'session/load t1');
  const replay = d.updates.slice(before).filter((u) => u.sessionId === ids[0]).map((u) => u.update);
  check('a later connection lists the surface\'s sessions and loads one, its history replayed before the answer', list.sessions.some((/** @type {any} */ s) => s.sessionId === ids[0]) && replay.some((u) => u.sessionUpdate === 'user_message_chunk' && /worktree one/.test(u.content?.text ?? '')) && replay.some((u) => u.sessionUpdate === 'tool_call'), `${replay.length} updates replayed`);
  check('the display-free Node bridge includes host rules in the recorded turn', replay.some((u) => u.sessionUpdate === 'user_message_chunk' && /Keep the change small/.test(u.content?.text ?? '')), 'user message replay');
  const resumed = await within(d.agent.request(methods.agent.session.resume, { sessionId: sid(1), cwd: tree(1) }), STEP_MS);
  const afterResume = d.updates.filter((u) => u.sessionId === ids[1]).length;
  const resumedTurn = resumed !== null && !('error' in resumed) ? await bounded(d.agent.request(methods.agent.session.prompt, { sessionId: sid(1), prompt: [{ type: 'text', text: 'One more thing in worktree two.' }] }), 'the resumed prompt') : null;
  check('a session resumes without a replay and takes the next prompt', resumed !== null && !('error' in resumed) && afterResume === 0 && resumedTurn?.stopReason === 'end_turn', JSON.stringify(resumedTurn));
  await endBridge(d.child, 'host D');

  // ------------------------------------------------------------------------------------------------ standard output
  const impure = bridges.flatMap((br) => br.raw().split('\n').filter((l) => l !== '').filter((l) => { try { return JSON.parse(l).jsonrpc !== '2.0'; } catch { return true; } }).map((l) => `${br.name}: ${l.slice(0, 120)}`));
  check('every bridge wrote nothing but JSON-RPC to its standard output', impure.length === 0 && bridges.length >= 5, impure.slice(0, 3).join(' | ') || `${bridges.length} bridges`);

  // ADR-0069 point 3: the token is written to the record alone — never to the application's log or a bridge's diagnostics.
  const token = /** @type {{ token: string }} */ (JSON.parse(readFileSync(posixRecord, 'utf8'))).token;
  const logs = [readFileSync(started.logFile, 'utf8'), ...bridges.map((br) => { const f = join(output, `bridge-${br.name}.stderr.log`); return existsSync(f) ? readFileSync(f, 'utf8') : ''; })];
  check('the token is in no log, and the endpoint is a private socket or pipe, never a port', !logs.some((l) => l.includes(token)) && !/:\d+$/.test(JSON.parse(readFileSync(posixRecord, 'utf8')).address), 'the application log and every bridge\'s standard error read');
  const offAgain = await command({ kind: 'acp.setEnabled', enabled: false }, 'acp.setEnabled off');
  check('switching ACP off removes the record', offAgain?.listening === false && !existsSync(posixRecord), JSON.stringify(offAgain));
} catch (cause) {
  failed = true;
  check('the scenario ran to its end', false, cause instanceof Error ? cause.message : String(cause));
} finally {
  for (const br of bridges) if (!hasExited(br.child)) await endBridge(br.child, `bridge ${br.name}`);
  const stopped = await stopApp(started);
  if (stopped.overran) {
    failed = true;
    check('the application quit by itself', false, stopOverrunMessage('acp-proof', stopped, existsSync(started.logFile) ? readFileSync(started.logFile, 'utf8') : ''));
  }
}

writeFileSync(join(output, 'results.json'), `${JSON.stringify({ proof: 'acp-proof', results }, null, 2)}\n`);
const failures = results.filter((r) => !r.ok);
console.log(`acp-proof: ${results.length - failures.length} of ${results.length} checks passed; evidence in ${output}`);
process.exit(failed || failures.length > 0 ? 1 : 0);
