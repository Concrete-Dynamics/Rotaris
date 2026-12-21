// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { cleanEnvironment, findDatabases, hostSwitches, oneDatabase, proofIsolationEnv } from './lib/harness.mjs';
import { overrunMessage, spawnBounded } from './lib/bounded-launch.mjs';
import { unpressedClicks } from './lib/capture-clicks.mjs';
import { STEER_CLICKS, STEER_REST_CLICKS, STEER_REST_TYPE, STEER_REST_WHATS, STEER_TYPE, STEER_WHATS, steerPendingAtPause } from './lib/steer-rest.mjs';
import { STEER_EARLY_CLICKS, STEER_EARLY_TYPE, SUBSCRIBE_HOLD_MS, steerEarlyReading } from './lib/steer-early.mjs';
import { startApp, stopApp, stopOverrunMessage, until, within } from './lib/driver.mjs';
import { answerThemeQuestion } from './lib/theme-answered.mjs';
import { workspaceSuffix } from './lib/window-suffix.mjs';

/**
 * The control channel's first execution in the built app (Part J step 3): a queued message consumed at the
 * iteration boundary; a steer reaching the entry role; a graceful pause and the composer's Continue, which carries the
 * launch's intent unclassified with no changed-instructions warning (OQ-162, OQ-105); a steer still
 * pending at a pause, delivered into the root's record and read by the resumed root, which carries on with its next
 * scripted step; the
 * message-limit pause with its dialog answered "double", then the relaunch finding a session paused at the
 * limit and its dialog answered "cancel"; a user-initiated quit during a run, its active-run confirmation answered Yes, and
 * the same close declined, the run going on to its own end (REQ-STARTUP-046); with two main windows open, an idle window's
 * close asking nothing and the running window's close asking PD-SHELL-009's window box, its Yes resting the run `paused` by
 * `stop` before the window closed; a root the quit cut before its first reply
 * in a later iteration, resumed by the relaunch's Continue at the step after the one cut. Every assertion reads the store.
 */
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const repo = resolve(import.meta.dirname, '..', '..', '..');
const app = join(repo, 'apps', 'desktop');
const electron = process.platform === 'win32' ? join(repo, 'node_modules', 'electron', 'dist', 'electron.exe') : join(repo, 'node_modules', 'electron', 'dist', 'electron');
const output = resolve(repo, '.proof', 'part-j-proof');
if (relative(repo, output).startsWith(`..${sep}`) || relative(repo, output) === '..') throw new Error(`proof output escaped the repository: ${output}`);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });

if (!process.argv.includes('--skip-build')) {
  const built = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'pnpm --filter @rotaris/desktop build'], { cwd: repo, encoding: 'utf8', timeout: 120_000 })
    : spawnSync('pnpm', ['--filter', '@rotaris/desktop', 'build'], { cwd: repo, encoding: 'utf8', timeout: 120_000 });
  writeFileSync(join(output, 'build.log'), `${built.stdout ?? ''}\n${built.stderr ?? ''}`);
  if (built.status !== 0) throw new Error(`desktop build exited ${built.status ?? built.signal ?? 'unknown'}`);
}
if (!existsSync(electron)) throw new Error(`Electron executable is absent: ${electron}`);

function scenario(name, agentsYaml, permissionMode = 'autonomous') {
  const root = join(output, name);
  const workspace = join(root, 'workspace');
  const local = join(root, 'local');
  mkdirSync(join(workspace, '.rotaris'), { recursive: true });
  mkdirSync(local, { recursive: true });
  // The first-launch theme question answered once in the store `launch` names (`<root>/preferences`), before the first of
  // the scenario's launches: its modal would take the typed prompt (`lib/theme-answered.mjs`).
  answerThemeQuestion(join(root, 'preferences'));
  writeFileSync(join(workspace, 'README.md'), '# proof\n');
  writeFileSync(join(workspace, '.rotaris', 'agents.yaml'), [
    'models:', '  scripted: { provider: scripted, model_id: scripted }',
    'small_model: scripted', 'medium_model: scripted', 'large_model: scripted',
    'runtime:', `  permission_mode: ${permissionMode}`, ...agentsYaml,
    // Since Part T the shipped code_intelligence entry is enabled by default and its discovery costs every run start
    // about 4.5 s (ADR-0035's note, finding 6); this proof measures the control channel, so the entry is off here.
    'mcp_servers:', '  code_intelligence: { enabled: false }',
    'rotaris:', '  delegation_strategy: single', '',
  ].join('\n'));
  return { root, workspace, local };
}
async function launch(name, s, extra, opts = {}) {
  const png = join(output, `${name}.png`);
  const result = await spawnBounded(electron, [join(app, 'out', 'main', 'index.js'), ...hostSwitches, s.workspace], {
    cwd: app, timeoutMs: 120_000, windowsHide: true,
    env: {
      ...cleanEnvironment(), ...proofIsolationEnv({ local: s.local, preferences: join(s.root, 'preferences') }),
      ROTARIS_MODEL_DIALECT: 'scripted', ROTARIS_CAPTURE_PNG: png, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true', ...extra,
    },
  });
  const log = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  writeFileSync(join(output, `${name}.log`), log);
  if (result.overran) throw new Error(`${overrunMessage(name, result, log)}\n(see ${name}.log)`);
  if (result.status !== 0) throw new Error(`${name} exited ${result.status ?? result.signal ?? 'unknown'}; see ${name}.log`);
  if (opts.expectPng !== false && !existsSync(png)) throw new Error(`${name} produced no screenshot`);
  return log;
}
function open(s) { return new Database(oneDatabase(s.local), { readonly: true }); }
/*
 * ADR-0005 (the repair of a-continuation-in-the-process-that-ran-the-session-holds-no-lock.md, R-067): what the store
 * says WHILE the app runs. A worker thread samples the store every 50 ms and records each change of (status, lock
 * holder, run starts, summary) in one snapshot. The driver waits on that same record. A busy read is skipped,
 * not guessed. The worker samples independently of the driver's event loop.
 * A reading that fails drops the handle (2026-11-22): with the code-intelligence bundle present, the launch recycles the
 * store's -wal/-shm while the runs happen (the project setup it lets run), and a read-only handle opened before that failed with
 * `disk I/O error` on every later read, so the sampler saw nothing (docs/archive/defects/part-j-proofs-pause-sampler-sees-nothing-when-the-code-intelligence-bundle-is-present.md).
 */
function sampleStore(local) {
  const stop = new Int32Array(new SharedArrayBuffer(4));
  const file = join(output, `samples-${Date.now()}.json`);
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    const { existsSync, readdirSync, writeFileSync } = require('node:fs');
    const { join } = require('node:path');
    const Database = require(workerData.sqlite);
    const find = (root) => { if (!existsSync(root)) return []; const out = []; for (const e of readdirSync(root, { withFileTypes: true })) { const p = join(root, e.name); if (e.isDirectory()) out.push(...find(p)); else if (e.name === 'workspace.db') out.push(p); } return out; };
    const samples = []; let db = null; let last = '';
    const tick = new Int32Array(new SharedArrayBuffer(4));
    while (Atomics.load(workerData.stop, 0) === 0) {
      try {
        if (!db) { const found = find(workerData.local); if (found.length === 1 && existsSync(found[0] + '-shm')) db = new Database(found[0], { readonly: true, fileMustExist: true }); }
        if (db) {
          const { status, summary, lock, runStarts } = db.prepare(\`
            SELECT s.execution_status AS status, s.summary_text AS summary, l.pid AS lock,
              (SELECT count(*) FROM timeline WHERE session_id = s.session_id AND name = 'run_start') AS runStarts
            FROM sessions s LEFT JOIN session_locks l ON l.session_id = s.session_id LIMIT 1
          \`).get() ?? { status: null, summary: null, lock: null, runStarts: 0 };
          const key = JSON.stringify([status, lock, runStarts, summary]);
          if (key !== last) {
            const sample = { status, lock, runStarts, summary };
            samples.push(sample);
            writeFileSync(workerData.file, JSON.stringify(samples));
            parentPort.postMessage(sample);
            last = key;
          }
        }
      } catch { /* the store is busy, not yet migrated, or its -wal/-shm were recycled under the handle (a read then fails with "disk I/O error" for good): skipped, and the handle is dropped so the next tick opens the store afresh */ try { db?.close(); } catch { /* closing */ } db = null; }
      Atomics.wait(tick, 0, 0, 50);
    }
    try { db?.close(); } catch { /* closing */ }
  `, { eval: true, workerData: { local, file, stop, sqlite: require.resolve('better-sqlite3') } });
  let latest;
  worker.on('message', (sample) => { latest = sample; });
  return {
    latest: () => latest,
    async finish() {
      Atomics.store(stop, 0, 1);
      await new Promise((done) => { worker.once('exit', done); });
      return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
    },
  };
}
const names = (db, sid) => db.prepare('SELECT name FROM timeline WHERE session_id = ? ORDER BY ordinal').all(sid).map((r) => r.name);
const results = {};
// REQ-SESSION-055's six values that assert a run in progress (`packages/contracts/src/status.ts`).
const ACTIVE = new Set(['starting', 'running', 'background', 'waiting', 'pausing', 'cancelling']);

// 1. A message queued during the run is consumed at the iteration boundary as a "Queued Prompts" task, exactly once.
const s1 = scenario('queue', []);
// The capture at 9 s sat on a knife-edge the Parts R and S merge found (2026-09-05): the launch reaches `session.start`
// ~1.2 s in, the run needs ~8 s from there (the iteration boundary alone is ~4.2 s), and three runs landed 100 ms either
// side. The assertion is consumption, not a budget; the capture now waits 13 s.
await launch('queue', s1, { ROTARIS_SCRIPT: 'read,read,read', ROTARIS_CAPTURE_PROMPT: 'first task', ROTARIS_CAPTURE_TYPE: 'and then this>>composer@2200', ROTARIS_CAPTURE_AFTER_MS: '13000' });
{
  const db = open(s1);
  const session = db.prepare('SELECT session_id, execution_status, iterations_completed, todo FROM sessions').get();
  const prompts = db.prepare('SELECT prompt_id, content, status FROM queued_prompts WHERE session_id = ?').all(session.session_id);
  // REQ-CHAT-040 (the repair of every-iteration-is-sent-the-prompt-the-run-was-launched-with.md): the iteration that took
  // the queued prompt up was SENT it — its root's first user message, in the conversation record (PD-ORCH-005 clause 1),
  // carries the launch prompt and then the queued prompt as its task; the launch prompt's own iteration's does not.
  const iterations = db.prepare('SELECT iteration, root_task_id, todo_task_id FROM iterations WHERE session_id = ? ORDER BY iteration').all(session.session_id);
  const firstUser = (taskId) => {
    const sent = db.prepare("SELECT body FROM agent_messages WHERE session_id = ? AND task_id = ? AND kind = 'message' ORDER BY seq").all(session.session_id, taskId).map((r) => JSON.parse(r.body)).find((m) => m.role === 'user');
    return sent ? sent.content.filter((c) => c.kind === 'text').map((c) => c.text).join('\n') : '';
  };
  // REQ-CHAT-089: the queued prompt's task carries the backend's own id, so the iteration that took it up is known by that
  // id (the `prompt_triggered` timeline entry carries the prompt's).
  const queuedTaskId = JSON.parse(session.todo).phases.find((p) => p.name === 'Queued Prompts')?.tasks[0]?.id;
  const sent = iterations.map((i) => ({ iteration: i.iteration, queued: i.todo_task_id === queuedTaskId, first: firstUser(i.root_task_id) }));
  const triggered = db.prepare("SELECT metadata FROM timeline WHERE session_id = ? AND name = 'prompt_triggered'").all(session.session_id).map((r) => JSON.parse(r.metadata).prompt_id);
  db.close();
  if (session.execution_status !== 'completed' || session.iterations_completed < 2) throw new Error(`the queued run did not complete two iterations: ${JSON.stringify(session)}`);
  if (prompts.length !== 1 || prompts[0].content !== 'and then this' || prompts[0].status !== 'COMPLETED') throw new Error(`the queued prompt was not consumed exactly once: ${JSON.stringify(prompts)}`);
  const todo = JSON.parse(session.todo);
  const phase = todo.phases.find((p) => p.name === 'Queued Prompts');
  if (!phase || phase.tasks[0].state !== 'complete') throw new Error(`the queued prompt did not become a completed task: ${session.todo}`);
  // REQ-CHAT-040 / REQ-ORCH-071 (acceptance A28): the task is NAMED "Queued Prompt: <first 8 characters of the prompt id>"
  // and carries the prompt text as its content.
  if (phase.tasks[0].name !== `Queued Prompt: ${prompts[0].prompt_id.slice(0, 8)}` || phase.tasks[0].text !== 'and then this') throw new Error(`the queued prompt's task is not named "Queued Prompt: <id>" with the prompt as its content: ${JSON.stringify(phase.tasks[0])}`);
  // REQ-CHAT-089 (the repair of a-queued-prompts-task-id-is-not-eight-hex-characters.md): every task and phase id
  // the backend assigned is 8 lowercase hexadecimal characters — the queued prompt's task's no longer its prompt's UUID —
  // and the prompt is still found, by the timeline entry its trigger wrote.
  const hex = /^[0-9a-f]{8}$/;
  const malformed = todo.phases.flatMap((p) => [p.id, ...p.tasks.map((t) => t.id)]).filter((id) => !hex.test(id));
  if (malformed.length > 0) throw new Error(`a backend task or phase id is not 8 lowercase hexadecimal characters: ${JSON.stringify(malformed)} in ${session.todo}`);
  if (triggered.length !== 1 || triggered[0] !== prompts[0].prompt_id) throw new Error(`the queued prompt's trigger is not on the timeline with its id: ${JSON.stringify(triggered)}`);
  const took = sent.filter((s) => s.queued);
  if (took.length !== 1 || !took[0].first.startsWith('first task') || !took[0].first.endsWith('\n\nand then this')) throw new Error(`the iteration that took the queued prompt up was not sent it: ${JSON.stringify(sent)}`);
  if (sent.some((s) => !s.queued && s.first.includes('and then this'))) throw new Error(`an iteration whose task is the launch prompt was sent the queued prompt: ${JSON.stringify(sent)}`);
  results.queue = { iterations: session.iterations_completed, prompt: prompts[0], task: phase.tasks[0], sent };
}

// 2. A steer reaches the entry role at its next step. The schedule is `lib/steer-rest.mjs`'s steer: Steer the run waits for
// its control and the composer's settled send, the text and the dialog's Steer follow that deadline, and a step the log
// does not show pressed fails by name. Until 2026-10-01 the presses were fixed appointments (1900, 2300, 2600 ms) that a
// run starting late misses, and the proof then read "the steer was not submitted and injected", a red about the proof
// (docs/archive/defects/part-j-proofs-steer-launch-presses-steer-at-an-appointment-the-runs-start-can-miss.md). The second
// step is held 5 s, so the run is still at it when the steer is submitted at the latest, and injects it at the step after.
const s2 = scenario('steer', []);
const steerLog = await launch('steer', s2, { ROTARIS_SCRIPT: 'read,wait:5000,read,read', ROTARIS_CAPTURE_PROMPT: 'steer me', ROTARIS_CAPTURE_CLICKS: STEER_CLICKS, ROTARIS_CAPTURE_TYPE: STEER_TYPE, ROTARIS_CAPTURE_AFTER_MS: '11000' });
{
  const unpressed = unpressedClicks(steerLog, Object.values(STEER_WHATS));
  if (unpressed.length > 0) throw new Error(`the steer launch did not press every step on its own control: ${JSON.stringify(unpressed)} (see steer.log)`);
  const db = open(s2);
  const sid = db.prepare('SELECT session_id FROM sessions').get().session_id;
  const list = names(db, sid);
  db.close();
  if (!list.includes('steering_submitted') || !list.includes('steering_injected')) throw new Error(`the steer was not submitted and injected: ${list.join(',')}`);
  results.steer = { timeline: list.filter((n) => n.startsWith('steering')) };
}

// 2b. A steer whose dialog opened while the composer's send was still settling (the repair of
// a-modal-opened-while-the-composers-send-is-settling-loses-its-focus-to-the-composer.md, REQ-MONITOR-137). The run is
// drawn active before the `session.subscribe` reply settles the composer's send; a dialog opened in between had its focus
// taken back by the composer when the reply landed, so the steer's text went into the composer behind the modal and the
// steer was never submitted. That window is a few milliseconds wide on its own, so main holds the reply
// (`ROTARIS_CAPTURE_SUBSCRIBE_HOLD_MS`) and the schedule is `lib/steer-early.mjs`'s: Steer the run pressed while the send
// is unsettled, the text typed after the reply went, and the order read back from the log. The second step is held 6 s,
// so the steer submitted during it is injected at the step after, and the root's record must hold the text typed.
const s2b = scenario('steer-early', []);
const steerEarlyLog = await launch('steer-early', s2b, { ROTARIS_SCRIPT: 'read,wait:6000,read,read', ROTARIS_CAPTURE_PROMPT: 'steer me early', ROTARIS_CAPTURE_SUBSCRIBE_HOLD_MS: String(SUBSCRIBE_HOLD_MS), ROTARIS_CAPTURE_CLICKS: STEER_EARLY_CLICKS, ROTARIS_CAPTURE_TYPE: STEER_EARLY_TYPE, ROTARIS_CAPTURE_AFTER_MS: '12000' });
{
  const wrong = steerEarlyReading(steerEarlyLog, unpressedClicks);
  if (wrong !== null) throw new Error(`the steer-early launch did not open the dialog inside the settling send's window: ${wrong} (see steer-early.log)`);
  const db = open(s2b);
  const sid = db.prepare('SELECT session_id FROM sessions').get().session_id;
  const list = names(db, sid);
  const root = db.prepare('SELECT root_task_id FROM iterations WHERE session_id = ? ORDER BY iteration').get(sid)?.root_task_id ?? '';
  const record = db.prepare("SELECT body FROM agent_messages WHERE session_id = ? AND task_id = ? AND kind = 'message' ORDER BY seq").all(sid, root).map((r) => JSON.parse(r.body));
  db.close();
  if (list.filter((n) => n === 'steering_submitted').length !== 1 || !list.includes('steering_injected')) throw new Error(`the steer whose dialog opened before the send settled was not submitted once and injected: ${list.join(',')} (see steer-early.log and steer-early.png)`);
  // The text typed into the dialog is the text the root read — none of it went into the composer behind the modal.
  const text = (m) => (m?.content ?? []).filter((c) => c.kind === 'text').map((c) => c.text).join('');
  if (!record.some((m) => m.role === 'user' && text(m) === '[Steering prompt] go left')) throw new Error(`the root's record does not hold the steer typed into the dialog: ${JSON.stringify(record.map((m) => [m.role, text(m).slice(0, 60)]))}`);
  results.steerEarly = { timeline: list.filter((n) => n.startsWith('steering')) };
}

// 3. A graceful pause, then the paused Continue. The strip can appear before teardown releases the lock;
// clicking as soon as it appears can hide the entire unlocked interval between two samples (ADR-0005).
const s = scenario('pause', []);
{
  const pauseSamples = sampleStore(s.local);
  let samples;
  try {
    const started = await startApp({ root: s.root, workspace: s.workspace, extra: { ROTARIS_SCRIPT: 'read,read,read,read,read' } });
    const d = started.driver;
    const drive = async (request) => {
      const result = await within(request, 30_000);
      if (!result) throw new Error('pause: driver did not answer within 30 s');
      if (result.error) throw result.error;
      return result.value;
    };
    const png = join(output, 'pause.png');
    let stopped;
    try {
      await drive(d.click('.nav-item', { text: 'Workspace', settle: true, timeoutMs: 25_000 }));
      await drive(d.waitFor('.composer__input', { timeoutMs: 10_000 }));
      await drive(d.chord('Ctrl+L'));
      await until(() => drive(d.eval("document.activeElement?.classList.contains('composer__input') === true")), (v) => v === true,
        { timeoutMs: 10_000, what: 'the composer holding focus' });
      await drive(d.type('pause me', { enter: true }));
      await drive(d.click('[data-testid="composer-strip"] [aria-label="Pause the run"]', { settle: true }));
      await until(pauseSamples.latest, (x) => x?.status === 'paused' && x.runStarts === 1 && x.lock === null,
        { timeoutMs: 24_000, what: "the pause's teardown releasing the lock before Continue" });
      // PD-ORCH-005 phase 5: the pill reads Continue; its accessible name is Continue run.
      await drive(d.click('.composer__strip .btn-primary[aria-label="Continue run"]', { settle: true }));
      await until(pauseSamples.latest, (x) => x?.runStarts >= 2 && x.status === 'completed',
        { timeoutMs: 45_000, what: 'the continued run completing' });
    } finally {
      stopped = await stopApp(started, { screenshot: png });
      writeFileSync(join(output, 'pause.log'), readFileSync(started.logFile));
    }
    if (stopped.overran) throw new Error(stopOverrunMessage('pause', stopped, readFileSync(started.logFile, 'utf8')));
    if (stopped.exit?.code !== 0) throw new Error(`pause exited ${stopped.exit?.code ?? stopped.exit?.signal}; see pause.log`);
    if (stopped.screenshot !== 'taken' || !existsSync(png)) throw new Error(`pause produced no screenshot: ${stopped.screenshot}`);
  } finally {
    samples = await pauseSamples.finish();
  }
  const db = open(s);
  const session = db.prepare('SELECT session_id, execution_status, stop_reason FROM sessions').get();
  const rows = db.prepare("SELECT body FROM transcript_rows WHERE session_id = ? AND kind = 'system'").all(session.session_id).map((r) => r.body);
  const list = names(db, session.session_id);
  // OQ-162 and OQ-105 as ruled (R-071, PD-ORCH-005 revision 7 clauses 40 and 14): the Continue action resumes the paused
  // iteration with the launch's intent, carried without classifying; no agent is said to resume under changed
  // instructions; and every fingerprint is of a persona's own definition (marked `persona:`).
  const launchIntent = JSON.parse(db.prepare('SELECT payload FROM launch_audits WHERE session_id = ?').get(session.session_id)?.payload ?? 'null')?.run_intent ?? null;
  const carried = db.prepare("SELECT metadata FROM timeline WHERE session_id = ? AND name = 'run_continuation_intent' ORDER BY ordinal").all(session.session_id).map((r) => JSON.parse(r.metadata)?.run_intent ?? null);
  const changed = db.prepare("SELECT COUNT(*) AS n FROM issues WHERE session_id = ? AND kind = 'resumed_under_changed_instructions'").get(session.session_id).n;
  const prints = db.prepare('SELECT instructions, tools FROM agent_fingerprints WHERE session_id = ?').all(session.session_id);
  db.close();
  if (launchIntent === null || carried.length === 0 || carried.some((i) => i === null || i.carried_over !== true || i.category !== launchIntent.category || !String(i.reason).includes('without classifying again'))) throw new Error(`the Continue did not carry the launch's intent unclassified: ${JSON.stringify({ launchIntent, carried })}`);
  if (changed !== 0) throw new Error(`the Continue raised ${changed} resumed_under_changed_instructions issue(s)`);
  if (prints.length === 0 || prints.some((p) => !p.instructions.startsWith('persona:') || !p.tools.startsWith('persona:'))) throw new Error(`a fingerprint is not of a persona's definition: ${JSON.stringify(prints)}`);
  if (!rows.some((b) => b.includes("paused at the user's request"))) throw new Error(`no pause row: ${rows.join(' | ')}`);
  if (!list.includes('run_pause_requested') || list.filter((n) => n === 'run_start').length < 2) throw new Error(`the pause and the continuation are not both recorded: ${list.join(',')}`);
  if (session.execution_status !== 'completed') throw new Error(`the continued run did not complete: ${JSON.stringify(session)}`);
  // ADR-0005, REQ-SESSION-083: the pause's teardown released the lock, and the Continue in the same process took it
  // back — every sample of the continued run while it was active names a holder (it held none before the repair).
  const continued = samples.filter((x) => x.runStarts >= 2 && ACTIVE.has(x.status));
  if (continued.length === 0) throw new Error(`the sampler saw no active continued run: ${JSON.stringify(samples)}`);
  if (continued.some((x) => x.lock === null)) throw new Error(`the continued run ran without the session's lock: ${JSON.stringify(samples)}`);
  if (!samples.some((x) => x.runStarts === 1 && x.status === 'paused' && x.lock === null)) throw new Error(`the pause's teardown did not release the lock: ${JSON.stringify(samples)}`);
  // REQ-ORCH-082 rule 1 (the repair of a-paused-runs-notice-says-a-person-stopped-it.md, R-067, OQ-118): the rest's summary,
  // which the notice carries, names no stop beside the row that says the run paused — one message for every rest a person asks for.
  const restSummary = samples.find((x) => x.runStarts === 1 && x.status === 'paused')?.summary ?? null;
  if (restSummary !== "The run came to rest at the user's request.") throw new Error(`the paused session's summary reads ${JSON.stringify(restSummary)}`);
  results.pause = { status: session.execution_status, runStarts: list.filter((n) => n === 'run_start').length, carriedIntent: carried, fingerprints: prints.length, lockWhileContinued: [...new Set(continued.map((x) => x.lock))], restSummary, samples };
}

// 3b. A steer still pending when the run comes to rest (the repair of a-steering-prompt-pending-at-a-rest-is-lost.md,
// R-067, REQ-MONITOR-134 with PD-ORCH-005 clause 4). The entry role's second step is held 7 s and then asks for a read
// (`wait:` prefixes the step after it), so the steer submitted meanwhile and the pause that follows it both land inside
// that step: the pause lets the read finish and stops the root before the step that would have injected the steer. The
// schedule is `lib/steer-rest.mjs`'s: the Steer waits for its control, and the Pause waits, from after the dialog's Steer,
// for the steer dialog to close on the steer's acceptance, so the pause follows the steer (it raced it before 2026-10-01,
// docs/archive/defects/part-j-proofs-steer-rest-presses-pause-as-soon-as-the-run-starts.md), and the store must say the
// steer was pending when the pause was asked for, or the launch exercised a plain pause and is read as such. The
// rest delivers it into the root's record, marked injected once by the pause, and the Continue's resumed root reads it
// as the last message of its first request, whose answer follows it in the record. That answer is the script's third
// read: the resumed root carries on with its next step rather than its first.
const s3b = scenario('steer-rest', []);
const steerRestLog = await launch('steer-rest', s3b, { ROTARIS_SCRIPT: 'read,wait:7000,read,read', ROTARIS_CAPTURE_PROMPT: 'steer then pause', ROTARIS_CAPTURE_CLICKS: STEER_REST_CLICKS, ROTARIS_CAPTURE_TYPE: STEER_REST_TYPE, ROTARIS_CAPTURE_AFTER_MS: '27000' });
{
  const unpressed = unpressedClicks(steerRestLog, Object.values(STEER_REST_WHATS));
  if (unpressed.length > 0) throw new Error(`the steer-rest launch did not press every step on its own control: ${JSON.stringify(unpressed)} (see steer-rest.log)`);
  const db = open(s3b);
  const session = db.prepare('SELECT session_id, execution_status FROM sessions').get();
  const sid = session.session_id;
  const iterations = db.prepare('SELECT iteration, root_task_id, state, interruption FROM iterations WHERE session_id = ? ORDER BY iteration').all(sid);
  const record = db.prepare("SELECT body FROM agent_messages WHERE session_id = ? AND task_id = ? AND kind = 'message' ORDER BY seq").all(sid, iterations[0]?.root_task_id ?? '').map((r) => JSON.parse(r.body));
  const steering = db.prepare("SELECT name, metadata FROM timeline WHERE session_id = ? AND name LIKE 'steering%' ORDER BY ordinal").all(sid).map((r) => ({ name: r.name, ...JSON.parse(r.metadata) }));
  const list = names(db, sid);
  db.close();
  const text = (m) => (m?.content ?? []).filter((c) => c.kind === 'text').map((c) => c.text).join('');
  const at = record.findIndex((m) => m.role === 'user' && text(m) === '[Steering prompt] go left');
  // PD-ORCH-005 (the repair of the-scripted-client-restarts-its-script-for-every-run.md): the resumed root carries on with
  // the step after the ones its record holds — the third read — so its record holds the script's three reads exactly.
  // Before the repair the continue's new client took the script from its first step again, and the record held the two
  // reads before the rest and all three again after it.
  const reads = record.filter((m) => m.role === 'assistant').flatMap((m) => m.content).filter((c) => c.kind === 'tool-call' && c.name === 'read_file').length;
  if (!list.includes('run_pause_requested') || list.filter((n) => n === 'run_start').length < 2) throw new Error(`the pause and the continuation are not both recorded: ${list.join(',')}`);
  const notPending = steerPendingAtPause(list);
  if (notPending !== null) throw new Error(`the steer was not pending when the pause was asked for: ${notPending} (${list.join(',')})`);
  if (at < 0) throw new Error(`the steer never reached the root's record: ${JSON.stringify(record.map((m) => [m.role, text(m).slice(0, 60)]))}`);
  if (record[at - 1]?.role !== 'tool' || record[at + 1]?.role !== 'assistant') throw new Error(`the steer is not where the rest delivers it, after the read's result and before the resumed step: ${JSON.stringify(record.map((m) => m.role))}`);
  if (reads !== 3) throw new Error(`the resumed root did not carry on from its record: it holds ${reads} reads where the script names 3`);
  const injected = steering.filter((e) => e.name === 'steering_injected');
  if (steering.filter((e) => e.name === 'steering_submitted').length !== 1 || injected.length !== 1 || injected[0].interruption !== 'pause') throw new Error(`the steer was not submitted once and injected once, by the pause: ${JSON.stringify(steering)}`);
  if (session.execution_status !== 'completed' || iterations[0]?.state !== 'closed') throw new Error(`the continued run did not complete its resumed iteration: ${JSON.stringify({ session, iterations })}`);
  results.steerRest = { steering, reads, roles: record.map((m) => m.role), iterations };
}

// 4. The message limit: paused durably with the dialog, "double" continues; a second launch finds the session paused and "cancel" resolves it.
const s4 = scenario('limit', ['  message_limit: 1']);
await launch('limit-double', s4, { ROTARIS_SCRIPT: 'answer', ROTARIS_CAPTURE_PROMPT: 'limited', ROTARIS_CAPTURE_TYPE: 'one more>>composer@1500', ROTARIS_CAPTURE_PAUSE_ANSWER: 'double', ROTARIS_CAPTURE_AFTER_MS: '12000' });
{
  const db = open(s4);
  const session = db.prepare('SELECT session_id, execution_status, message_limit, paused_at_count, iterations_completed FROM sessions').get();
  const list = names(db, session.session_id);
  db.close();
  const pauses = list.filter((n) => n === 'run_paused_message_limit').length;
  const resolved = list.filter((n) => n === 'pause_resolved').length;
  if (pauses < 1 || resolved < 1) throw new Error(`no pause/resolution recorded: ${list.join(',')}`);
  if (session.message_limit < 2) throw new Error(`the limit was not doubled: ${JSON.stringify(session)}`);
  results.limitDouble = { session, pauses, resolved };
}
const s5 = scenario('limit-relaunch', ['  message_limit: 1']);
await launch('limit-paused', s5, { ROTARIS_SCRIPT: 'answer', ROTARIS_CAPTURE_PROMPT: 'limited', ROTARIS_CAPTURE_TYPE: 'one more>>composer@1500', ROTARIS_CAPTURE_AFTER_MS: '8000' });
{
  const db = open(s5);
  const session = db.prepare('SELECT execution_status, paused_at_count, message_limit FROM sessions').get();
  const locks = db.prepare('SELECT count(*) AS c FROM session_locks').get().c;
  db.close();
  if (session.execution_status !== 'paused_message_limit' || session.paused_at_count !== 1) throw new Error(`the pause did not survive the exit: ${JSON.stringify(session)}`);
  // The capture's exit is not the quit path: the paused session's lock row survives it, naming a pid that is now dead;
  // the relaunch below resumes through REQ-SESSION-047's one reap, which is the evidence that matters.
  results.limitPausedLocks = locks;
}
await launch('limit-cancel', s5, { ROTARIS_CAPTURE_RESUME: 'latest', ROTARIS_CAPTURE_PAUSE_ANSWER: 'cancel', ROTARIS_CAPTURE_AFTER_MS: '7000' });
{
  const db = open(s5);
  const session = db.prepare('SELECT execution_status, paused_at_count, stop_reason FROM sessions').get();
  const list = names(db, db.prepare('SELECT session_id FROM sessions').get().session_id);
  db.close();
  if (session.execution_status !== 'paused' || session.paused_at_count !== null || session.stop_reason !== 'message_limit_reached') throw new Error(`cancel did not resolve the pause: ${JSON.stringify(session)}`);
  if (!list.includes('pause_resolved')) throw new Error('the resolution was not recorded');
  results.limitRelaunch = { session };
}

// 5. A user-initiated quit during a run: the close asks REQ-STARTUP-046's confirmation (REQ-SHELL-119's question, Cancel
// first and the default), answered Yes; the run stops for shutdown, its terminal result is written, the lock is released.
// `ROTARIS_CAPTURE_ANSWERS` answers the box (`askBox`), whose log line is the evidence it was asked.
const ACTIVE_RUN_BOX = /capture: message box "Quit while a run is active\?" \| Quit while a run is active\? \| A run is still executing\. Closing this window ends it: Rotaris will request shutdown of the run, and work in flight may not finish\. Choose Cancel to return to the window and let it finish\. \| buttons \["Cancel","Yes"\] default 0 → answered (\d)/;
const s6 = scenario('quit', []);
const quitLog = await launch('quit', s6, { ROTARIS_SCRIPT: 'read,read,read,read,read,read', ROTARIS_CAPTURE_PROMPT: 'quit me', ROTARIS_CAPTURE_QUIT_MS: '2200', ROTARIS_CAPTURE_ANSWERS: '1', ROTARIS_CAPTURE_AFTER_MS: '40000' }, { expectPng: false });
{
  if (ACTIVE_RUN_BOX.exec(quitLog)?.[1] !== '1') throw new Error('the close during a run asked no active-run confirmation, or not in REQ-SHELL-119\'s words (REQ-STARTUP-046); see quit.log');
  const db = open(s6);
  const session = db.prepare('SELECT execution_status, stop_reason FROM sessions').get();
  const locks = db.prepare('SELECT count(*) AS c FROM session_locks').get().c;
  const events = db.prepare("SELECT kind FROM events WHERE kind IN ('session.end', 'result')").all().map((e) => e.kind);
  db.close();
  if (session.stop_reason !== 'application_shutdown') throw new Error(`the quit did not stop the run for shutdown: ${JSON.stringify(session)}`);
  if (!events.includes('session.end') || !events.includes('result')) throw new Error(`the terminal pair was not written before exit: ${events.join(',')}`);
  if (locks !== 0) throw new Error('the quit left a lock behind');
  results.quit = { session, events, confirmation: 'asked; answered Yes' };
}

// 5b. The same close declined (REQ-STARTUP-046): Cancel aborts the close, the window stays and accepts input, and the run
// keeps executing to its own end — not stopped for shutdown. "Accepts input" is measured: a message typed into the composer
// after the Cancel, while the run is still executing, is taken as a queued prompt (REQ-CHAT-040), which only the window that
// stayed can send. The capture then photographs it.
const s6b = scenario('quit-declined', []);
const declinedLog = await launch('quit-declined', s6b, { ROTARIS_SCRIPT: 'read,read,read,answer', ROTARIS_CAPTURE_PROMPT: 'keep me', ROTARIS_CAPTURE_QUIT_MS: '2200', ROTARIS_CAPTURE_ANSWERS: '0', ROTARIS_CAPTURE_TYPE: 'still here>>composer@3400', ROTARIS_CAPTURE_AFTER_MS: '20000' });
{
  if (ACTIVE_RUN_BOX.exec(declinedLog)?.[1] !== '0') throw new Error('the close during a run asked no active-run confirmation to decline (REQ-STARTUP-046); see quit-declined.log');
  if (!/close: active-run confirmation \(\d+ active\) → return to the window/.test(declinedLog)) throw new Error('main did not record the declined close; see quit-declined.log');
  const db = open(s6b);
  const session = db.prepare('SELECT execution_status, stop_reason FROM sessions').get();
  const typed = db.prepare('SELECT content, status FROM queued_prompts').all();
  db.close();
  if (session.stop_reason === 'application_shutdown' || session.execution_status !== 'completed') throw new Error(`the declined close did not leave the run executing to its own end: ${JSON.stringify(session)}`);
  if (!typed.some((p) => p.content === 'still here')) throw new Error(`the window that stayed did not accept input after the Cancel (REQ-STARTUP-046): ${JSON.stringify(typed)}`);
  results.quitDeclined = { session, confirmation: 'asked; answered Cancel', inputAfterCancel: typed.find((p) => p.content === 'still here') };
}

// 5c. Two main windows (PD-SHELL-009, ruling OQ-206 under R-072): closing a window ends the active runs of its own project,
// asking first. A driven launch, so each window is closed through its own title-bar command (`window.close`, the person's
// close): window A runs a held scripted turn while window B, on another project, is idle. Closing B (one of two) asks
// nothing and A's run keeps executing; B is opened again, and closing A (one of two) asks "Close this window while a run is
// active?", answered Yes (`ROTARIS_CAPTURE_ANSWERS`, which needs the capture flag; its own finish is set past the launch's
// end), and A's session rests `paused`, `user_cancelled`, its iteration open by `stop`, before the window closes. The last
// window's quit then asks nothing: no run is active anywhere.
//
// Since fin29 (fin28 reviewers' finding g), A's run waits on a person as its window closes: A runs under `permission_mode:
// ask` and its root's `write_file` holds REQ-TOOLS-063's approval dialog open over A. The window close's stop withdraws it
// (PD-ORCH-005 clause 9): the store records `approval_withdrawn` and no `approval_denied` — the dialog that closes with its
// window answers nothing (`dialogCloseAnswersDeny` reading `QuitState.withdrawnByClose`). And the stopped run's own outcome
// is the notice `QuitState.holdsBack` holds from the window that stays (REQ-STARTUP-046's last sentence), which main logs.
//
// Since fin29 (PD-GIT-001, OQ-224), while A's run waits, B starts a plain new session (no launch dialog since PD-SHELL-019):
// a run of another project never counts, and B's run must end `completed` on B's base tree, with no worktree binding.
const PAIR_WINDOW_BOX = /capture: message box "Close this window while a run is active\?" \| Close this window while a run is active\? \| A run is still executing in this project\. Closing this window ends it: Rotaris will stop the run, and work in flight may not finish\. Choose Cancel to return to the window and let it finish\. \| buttons \["Cancel","Yes"\] default 0 → answered (\d)/;
const pairA = scenario('pair-a', [], 'ask');
const pairB = scenario('pair-b', []);
{
  const pairRoot = join(output, 'pair-app');
  // The driven launch's own profile (`startApp` names `pairRoot`'s store), answered as `scenario` answers its own: the
  // modal would cover the Workspace item and hold the composer's focus (`lib/theme-answered.mjs`).
  answerThemeQuestion(join(pairRoot, 'preferences'));
  const started = await startApp({
    root: pairRoot, workspace: pairA.workspace, timeoutMs: 90_000,
    extra: { ROTARIS_SCRIPT: 'read,write,answer', ROTARIS_CAPTURE_PROJECT_FOLDER: pairB.workspace, ROTARIS_CAPTURE_PNG: join(output, 'pair-unused.png'), ROTARIS_CAPTURE_AFTER_MS: '170000', ROTARIS_CAPTURE_ANSWERS: '1' },
  });
  const d = started.driver;
  const readLog = () => (existsSync(started.logFile) ? readFileSync(started.logFile, 'utf8') : '');
  const windowsOf = async () => { const r = await d.windows(); return Array.isArray(r?.windows) ? r.windows : []; };
  const storeOf = () => findDatabases(started.local).map((file) => {
    const db = new Database(file, { readonly: true });
    try { return { file, sessions: db.prepare('SELECT session_id, workspace_root, execution_status, stop_reason, worktree FROM sessions').all(), iterations: db.prepare('SELECT session_id, iteration, state, interruption FROM iterations ORDER BY iteration').all(), timeline: db.prepare("SELECT session_id, name FROM timeline WHERE name LIKE 'approval_%' ORDER BY ordinal").all() }; }
    finally { db.close(); }
  });
  const pairSessionA = () => storeOf().flatMap((s) => s.sessions.map((row) => ({ ...row, iterations: s.iterations.filter((i) => i.session_id === row.session_id), approvals: s.timeline.filter((t) => t.session_id === row.session_id).map((t) => t.name) }))).find((row) => String(row.workspace_root).endsWith('pair-a/workspace') || String(row.workspace_root).endsWith('pair-a\\workspace'));
  let failure = null;
  const reading = {};
  try {
    await d.waitFor('.nav-item', { timeoutMs: 30_000 });
    await d.click('.nav-item', { text: 'Workspace' });
    await d.waitFor('.composer__input', { timeoutMs: 10_000 });
    await d.chord('Ctrl+L');
    await until(() => d.eval("document.activeElement?.classList.contains('composer__input') === true"), (v) => v === true, { timeoutMs: 10_000, what: 'the composer holding focus' });
    await d.type('hold this run while the windows close', { enter: true });
    // A's root asks to write: REQ-TOOLS-063's dialog opens over A, and the run waits on it through both closes.
    await until(() => d.windows(), (w) => Array.isArray(w?.auxiliary) && w.auxiliary.some((a) => a.selector === 'approval'), { timeoutMs: 30_000, what: "A's approval dialog open" });
    // B, the idle window, on the other project; then B's own close, one of two windows: nothing is asked.
    await d.command({ kind: 'workspace.choose', newWindow: true });
    await until(windowsOf, (w) => w.length === 2, { timeoutMs: 30_000, what: 'two main windows' });
    await d.useWindow(workspaceSuffix(['pair-b', 'workspace']));
    await d.command({ kind: 'window.close' });
    await d.useWindow();
    await until(windowsOf, (w) => w.length === 1, { timeoutMs: 15_000, what: "the idle window closed by its own close" });
    reading.idleClose = { boxes: (readLog().match(/capture: message box /g) ?? []).length, aStatus: pairSessionA()?.execution_status ?? null };
    if (reading.idleClose.boxes !== 0) throw new Error(`the idle window's close asked a box (PD-SHELL-009: a window with no active run of its own closes without asking); see pair-app.log`);
    if (!['running', 'waiting'].includes(reading.idleClose.aStatus)) throw new Error(`the idle window's close touched the other project's run: ${JSON.stringify(pairSessionA())}`);
    // B again; then A's own close, one of two windows with its project's run active: the window box, answered Yes.
    await d.command({ kind: 'workspace.choose', newWindow: true });
    await until(windowsOf, (w) => w.length === 2, { timeoutMs: 30_000, what: 'two main windows again' });
    // PD-GIT-001 (OQ-224): B's plain new session, while A's project runs, runs on B's base tree. Before, main forced it into
    // a worktree for A's run (and B, no Git repository, could not start at all). Since PD-SHELL-019 there is no launch
    // dialog to read: the sidebar's New session opens the fresh session at once.
    await d.useWindow(workspaceSuffix(['pair-b', 'workspace']));
    await d.click('[data-testid="sidebar-new-session"]'); // the sidebar's: a new window opens on the Workspace since PD-SHELL-016, not on the Overview's button
    await d.waitFor('.composer__input', { timeoutMs: 10_000 });
    await d.chord('Ctrl+L');
    await until(() => d.eval("document.activeElement?.classList.contains('composer__input') === true"), (v) => v === true, { timeoutMs: 10_000, what: "B's composer holding focus" });
    await d.type("B's own run, on B's base tree", { enter: true });
    const pairSessionB = () => storeOf().flatMap((s) => s.sessions).find((row) => String(row.workspace_root).endsWith('pair-b/workspace') || String(row.workspace_root).endsWith('pair-b\\workspace'));
    // A new session's row is written `idle` before its run starts (`SessionWriter`), so `idle` is not an end: read under
    // load, the row was caught there between its creation and its run's first status, and the launch was failed as unended.
    reading.idleLaunch = await until(pairSessionB, (row) => row !== undefined && !['idle', 'starting', 'running', 'waiting', 'background'].includes(row.execution_status), { timeoutMs: 60_000, what: "B's run ending" });
    if (reading.idleLaunch.worktree !== null && reading.idleLaunch.worktree !== '' || reading.idleLaunch.execution_status !== 'completed') throw new Error(`B's plain new session did not run on B's base tree to its end (PD-GIT-001): ${JSON.stringify(reading.idleLaunch)}`);
    await d.useWindow(workspaceSuffix(['pair-a', 'workspace']));
    await d.command({ kind: 'window.close' });
    await d.useWindow();
    await until(windowsOf, (w) => w.length === 1 && String(w[0]?.workspace ?? '').includes('pair-b'), { timeoutMs: 30_000, what: "the running window closed after its confirmation, the idle one staying" });
    const rested = await until(pairSessionA, (row) => row?.execution_status === 'paused', { timeoutMs: 45_000, what: "A's session resting after its window's close" });
    reading.runningClose = { session: rested };
  } catch (cause) {
    failure = cause instanceof Error ? cause.message : String(cause);
  }
  const stopped = await stopApp(started, { graceMs: 30_000, quitMs: 15_000 });
  const log = readLog();
  writeFileSync(join(output, 'pair-app.log'), log);
  if (stopped.overran) throw new Error(stopOverrunMessage('pair', stopped, log));
  if (failure) throw new Error(`the two-window launch: ${failure}; see pair-app.log`);
  const boxes = [...log.matchAll(/capture: message box "([^"]*)"/g)].map((m) => m[1]);
  if (boxes.length !== 1 || PAIR_WINDOW_BOX.exec(log)?.[1] !== '1') throw new Error(`the running window's close did not ask PD-SHELL-009's window box exactly once, answered Yes (boxes asked: ${JSON.stringify(boxes)}); see pair-app.log`);
  if (!/close: window \d+'s close stopped session\(s\) \S+ before it closed \(PD-SHELL-009\)/.test(log)) throw new Error('main did not record the stop before the window closed; see pair-app.log');
  const session = reading.runningClose.session;
  if (session.stop_reason !== 'user_cancelled') throw new Error(`the window's close did not stop the run as the stop control does: ${JSON.stringify(session)}`);
  if (!session.iterations.some((i) => i.state === 'open' && i.interruption === 'stop')) throw new Error(`the stopped run's iteration is not left open by \`stop\` (PD-ORCH-005 clause 3): ${JSON.stringify(session.iterations)}`);
  // PD-ORCH-005 clause 9 through the window close (fin28 reviewers' finding g): the approval A waited on is withdrawn, never
  // denied — its dialog closed with its window and sent nothing.
  if (!session.approvals.includes('approval_withdrawn') || session.approvals.includes('approval_denied')) throw new Error(`the approval A's run waited on was not withdrawn by its window's close, or was denied: ${JSON.stringify(session.approvals)}; see pair-app.log`);
  // REQ-STARTUP-046's last sentence: the stopped run's own outcome is held back from the window that stays (`QuitState.holdsBack`).
  const heldOutcome = /run (\S+): its outcome "([^"]*)" held back: its window's close stopped the run \(REQ-STARTUP-046, PD-SHELL-009\)/.exec(log);
  if (heldOutcome === null || heldOutcome[1] !== session.session_id) throw new Error(`the stopped run's outcome was not held back from the window that stays; see pair-app.log`);
  if (new RegExp(`notice from the run host: [^\\n]*\\(session ${session.session_id}\\)`).test(log)) throw new Error(`a notice of the stopped session reached the window that stays; see pair-app.log`);
  results.pairWindows = { idleClose: reading.idleClose, idleLaunch: { status: reading.idleLaunch.execution_status, worktree: reading.idleLaunch.worktree }, runningClose: { session, box: 'Close this window while a run is active? — answered Yes', heldOutcome: heldOutcome[2] }, boxesAsked: boxes, quit: { exit: stopped.exit } };
}

// 6. A root resumed before its first reply in a later iteration (the repair of
// the-scripted-client-places-a-root-resumed-before-its-first-reply-as-a-fresh-agent.md, PD-ORCH-005 clause 4). The first
// iteration's root reads and answers; the message queued meanwhile opens a second iteration, whose root's first call is
// held 60 s by `wait:` and is cut by the application's quit, so that iteration rests open and its root's record holds only
// its task — nothing the scripted client wrote. The relaunch's Continue resumes that root in a new client, which reads
// where it stood from the ledger the first launch's client left (`StandingLedger`): it takes the step after the wait, the
// `glob`. Before the repair it was placed as a fresh agent and took the script's first step, the `read`, again.
const s7 = scenario('quit-before-reply', []);
const BEFORE_REPLY_SCRIPT = 'read,answer,wait:60000,glob,answer';
await launch('quit-before-reply', s7, { ROTARIS_SCRIPT: BEFORE_REPLY_SCRIPT, ROTARIS_CAPTURE_PROMPT: 'first task', ROTARIS_CAPTURE_TYPE: 'and then this>>composer@2200', ROTARIS_CAPTURE_QUIT_MS: '22000', ROTARIS_CAPTURE_ANSWERS: '1', ROTARIS_CAPTURE_AFTER_MS: '40000' }, { expectPng: false });
const laterRoot = (s) => {
  const db = open(s);
  const sid = db.prepare('SELECT session_id FROM sessions').get().session_id;
  const session = db.prepare('SELECT execution_status, stop_reason FROM sessions').get();
  const iterations = db.prepare('SELECT iteration, root_task_id, state, interruption FROM iterations WHERE session_id = ? ORDER BY iteration').all(sid);
  const second = iterations.find((i) => i.iteration === 2);
  const record = db.prepare("SELECT body FROM agent_messages WHERE session_id = ? AND task_id = ? AND kind = 'message' ORDER BY seq").all(sid, second?.root_task_id ?? '').map((r) => JSON.parse(r.body));
  db.close();
  const calls = record.filter((m) => m.role === 'assistant').flatMap((m) => m.content).filter((c) => c.kind === 'tool-call').map((c) => c.name);
  return { session, iterations, second, record, calls };
};
const ledgerFile = (s) => { const out = []; const walk = (d) => { if (!existsSync(d)) return; for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name === 'scripted-standing.json') out.push(p); } }; walk(s.local); return out[0] ?? null; };
const atQuit = laterRoot(s7);
{
  if (atQuit.session.stop_reason !== 'application_shutdown') throw new Error(`the quit did not stop the run for shutdown: ${JSON.stringify(atQuit.session)}`);
  if (atQuit.second === undefined || atQuit.second.state !== 'open') throw new Error(`the quit did not leave a second iteration open, so nothing was resumed before its first reply: ${JSON.stringify(atQuit.iterations)}`);
  if (atQuit.record.some((m) => m.role === 'assistant')) throw new Error(`the second iteration's root replied before the quit, so the launch exercised a resume after a reply: ${JSON.stringify(atQuit.record.map((m) => m.role))}`);
  if (ledgerFile(s7) === null) throw new Error('the scripted client left no standing ledger in the data directory');
}
await launch('resume-before-reply', s7, { ROTARIS_SCRIPT: BEFORE_REPLY_SCRIPT, ROTARIS_CAPTURE_RESUME: 'latest', ROTARIS_CAPTURE_CLICKS: '.composer__strip .btn-primary[aria-label="Continue run"]@~14000', ROTARIS_CAPTURE_AFTER_MS: '26000' });
{
  const resumed = laterRoot(s7);
  if (resumed.second?.root_task_id !== atQuit.second.root_task_id) throw new Error(`the continue did not resume the second iteration's root: ${JSON.stringify(resumed.iterations)}`);
  if (resumed.calls[0] !== 'glob' || resumed.calls.includes('read_file')) throw new Error(`the resumed root did not carry on from the step after the one the quit cut: its calls are ${JSON.stringify(resumed.calls)}, where the script's next is glob`);
  results.resumeBeforeReply = { atQuit: { session: atQuit.session, iterations: atQuit.iterations, roles: atQuit.record.map((m) => m.role) }, resumed: { session: resumed.session, iterations: resumed.iterations, calls: resumed.calls } };
}

writeFileSync(join(output, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify(results, null, 2));
