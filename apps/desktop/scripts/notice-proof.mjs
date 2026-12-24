// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { cleanEnvironment, configDirFor, hostSwitches, oneDatabase, proofIsolationEnv } from './lib/harness.mjs';
import { overrunMessage, spawnBounded } from './lib/bounded-launch.mjs';
import { backgroundSetupStarted, SETUP_ANSWERED } from './lib/initialization-marker.mjs';
import { startApp, stopApp, until } from './lib/driver.mjs';
import { parseEvals, readEval } from './lib/capture-evals.mjs';
import { ENTRY_DETAILS, ENTRY_MESSAGES, ENTRY_TITLES, noticeNow, noticesNow, noticeTitled, pressNoticeAction, pressSteps, READ_NOTICES } from './lib/notice-list.mjs';
import { holdRepository } from './lib/working-directory.mjs';
import { replicaRunStartDeclines, unexpectedRendererErrors } from './lib/renderer-console.mjs';

/**
 * The notices of PD-NOTIFY-002 and PD-NOTIFY-003 (ADR-0049 as amended 2026-12-21), in the built application.
 *
 *  1. THE BURST. A global hook that fails is switched off, so at teardown the run publishes the "Hooks need attention"
 *     advisory and its own outcome in one turn. The banner of ADR-0049's first execution held the last of the two; the list
 *     holds the advisory whatever follows it, and it is READ BACK OUT OF THE SESSION'S TIMELINE (REQ-NOTIFY-268).
 *  1b. An invalid hook entry (a global `timeout_seconds: 0`) fails the configuration load before the hook port sees it
 *     (REQ-HOOKS-012): the run is refused with REQ-CONFIG-478's report — file, scope, key path — on screen, and no hook
 *     runs. REQ-HOOKS-085's "continuing without them" line is therefore not reachable this way; its unit cases stand.
 *     Since OQ-279's ruling the same report is a notice when the workspace opens, before any prompt.
 *  1c. The same fault in the WORKSPACE scope (OQ-279): raised at the open, then the file corrected and a run started with
 *     no relaunch, which marks the notice resolved (REQ-CONFIG-478's recovery).
 *  1d. A fault found on the merged document, stated in the GLOBAL file (an unknown key under `requirements:`): the open-time
 *     notice names the global file and the global scope, not the workspace file (REQ-CONFIG-478).
 *  1e. A WARNING found on the merged document, stated in the GLOBAL file (an unknown key under `compressor:`): the run starts,
 *     and the run host's configuration warning names the global file by full path, the key and the global scope
 *     (REQ-CONFIG-233). Until fin46 it read `compressor.bogus_key: unknown key …`, naming no file.
 *  1f. A fault on a role the GLOBAL file states under its legacy name (`personas: { oracle: … }`): the open-time notice names
 *     the key as the file spells it, `personas.oracle.purpose`, not the canonical `personas.codebase-analyst.purpose` the
 *     file does not hold (REQ-CONFIG-478, REQ-CONFIG-062).
 *  2. Scoping (REQ-NOTIFY-028/029/058 with PD-NOTIFY-002 clauses 9 to 11): a run start takes down the toast of an unscoped notice
 *     and not of one about another session, and both entries stay, read; removing one entry leaves the others; a repeat raises
 *     the count of its entry.
 *  3. The bell, DRIVEN (PD-NOTIFY-002): a notice moves no view; an error's toast outlives its 4200 ms and a change of view; opening
 *     the bell takes it down, marks the entry new and settles nothing; closing it marks the entry read; Escape gives the focus
 *     back; an entry is removed. Then the application is started again: the entry is listed as one of an earlier start
 *     (PD-NOTIFY-003), and "Clear all" empties the list.
 *  4. The ONE transient surface (REQ-NOTIFY-012/013/016/017/021 with PD-NOTIFY-002 clause 12): four published, three visible,
 *     newest on top, the widths and the 16 px inset below the title bar and from the right edge; a view change clears.
 *  5. The presentations (REQ-NOTIFY-014/035/258): border and rule, never a filled background; the severity word in
 *     the accessible name; the four severities and the four kinds drawing one glyph set.
 *  6. The action carries its object, and the object is the one on screen (REQ-NOTIFY-044 as amended under ESC-34,
 *     REQ-NOTIFY-224): the unreviewed-hooks notice offers `open-hook-review` naming its workspace, and activating it
 *     opens REQ-HOOKS-106's review for THAT workspace. The identity main writes and the identity main reaches with it
 *     travel through the renderer, so only the built application proves they are the same string.
 *     6b. And when the object is NOT the one on screen (ESC-34's owed half, OQ-267): a notice naming a workspace no
 *     window holds adds a window for it, asking nothing and closing nothing, and opens its review there.
 *     6e. And when main REFUSES the review (REQ-NOTIFY-254, REQ-NOTIFY-003): the notice names the window's own workspace, which
 *     declares no hooks, and the press publishes main's "This workspace declares no hooks" as a persistent warning notice in
 *     the pressing window, with no renderer console line.
 *     6f. And when main refuses a `focus-session` or project-setup press (REQ-NOTIFY-254, REQ-SHELL-019): both name a regular
 *     file, the reach answers REQ-SHELL-019's "Could not open the selected project", said once in the pressing window, and
 *     the arms hand the answer to the refusal report, which publishes nothing twice and writes no renderer console line.
 *     6c. Whose entries (PD-NOTIFY-002 clauses 4 and 5): a project's failed setup is listed in the window holding it and in no
 *     other; its "Try again" shows Settings › Project there, an unsaved edit in another category kept (PD-WORKSPACE-005 revisions 2
 *     and 3). A notice of a project no window holds is a toast in the last active window, naming the project, whose "Open
 *     project" adds a window for it; the entry waits there unread. REQ-NOTIFY-031's notice is listed in its project's window.
 *     6d. An entry waits for its project: its window switched to another project, no window lists it, and the window that opens
 *     the project again does; "Open the session" there follows the session (PD-SHELL-001 revision 3).
 *  7. The retry action reaches its target (REQ-NOTIFY-045, REQ-NOTIFY-030, OQ-178): activated on a failed session, it
 *     resubmits that session's last submitted prompt as a second run of that session.
 *     And it resubmits the prompt the session sent, wherever its row is (REQ-SESSION-192) and with the image it carried
 *     (REQ-CHAT-173): a failed session whose prompt — one PNG attached — has been released from the resident window is
 *     reopened, and the retry sends the same text and the same image, digest for digest, to the model.
 *  8. A run that ends while its session is not on screen (REQ-NOTIFY-031, REQ-MONITOR-202): DRIVEN — a run is started,
 *     "New session" is accepted while it runs (the window then shows no session, REQ-MONITOR-249/252), and its completion
 *     raises the persistent `success` notice naming the session and the state, saying the session on screen is
 *     unaffected, without moving the window; its "Open the session" action then focuses the finished session.
 *  9. A run that ends on a provider limit while its session is not on screen (REQ-NOTIFY-093 with REQ-NOTIFY-030/031):
 *     DRIVEN — a run parks on a quota wait with no candidate (the wait never resumes on its own), "New session" is
 *     accepted, and the parked run is stopped from the background (the Stop control's own `session.control` cancel,
 *     addressed to that session: no control in the window reaches a session it does not show). REQ-NOTIFY-031's `info`
 *     notice names it; its "Open the session" action focuses it, and REQ-NOTIFY-063's notice — the provider limit and its
 *     "Open Models settings" action — arrives with the focus.
 *
 * Every assertion reads the application's own log, its store, or the rendered DOM.
 *
 * PD-SHELL-015 (2026-11-11): the capture variables name a view by its identifier (`requirements`), not by its digit.
 * Requirements is the third view (Ctrl+3); Mission is no view. PD-CONFIG-008: a Settings category is still found by its name
 * among `.nav-list__item`, under its group heading. PD-SHELL-016 (2026-11-14): Ctrl+1 opens the Workspace and Ctrl+2 the Overview
 * (the other way before), and the window opens on the Workspace.
 */
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const repo = resolve(import.meta.dirname, '..', '..', '..');
const app = join(repo, 'apps', 'desktop');
const electron = process.platform === 'win32' ? join(repo, 'node_modules', 'electron', 'dist', 'electron.exe') : join(repo, 'node_modules', 'electron', 'dist', 'electron');
const output = resolve(repo, '.proof', 'notice-proof');
if (relative(repo, output).startsWith(`..${sep}`) || relative(repo, output) === '..') throw new Error(`proof output escaped the repository: ${output}`);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });

if (!process.argv.includes('--skip-build')) {
  const built = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'pnpm --filter @rotaris/desktop build'], { cwd: repo, encoding: 'utf8', timeout: 300_000 })
    : spawnSync('pnpm', ['--filter', '@rotaris/desktop', 'build'], { cwd: repo, encoding: 'utf8', timeout: 300_000 });
  writeFileSync(join(output, 'build.log'), `${built.stdout ?? ''}\n${built.stderr ?? ''}`);
  if (built.status !== 0) throw new Error(`desktop build exited ${built.status ?? built.signal ?? 'unknown'}`);
}
if (!existsSync(electron)) throw new Error(`Electron executable is absent: ${electron}`);
// `--only=<sections>` (comma-separated: 1, 1b, 1c, 1d, 1e, 1f, 2, 3, 4, 6, 6b, 6e, 6f, 6c, 6d, 7, 7b, 8, 9) runs those sections alone; the default is all.
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const only = onlyArg === undefined ? null : onlyArg.slice('--only='.length).split(',').map((x) => x.trim()).filter((x) => x !== '');
const want = (id) => only === null || only.includes(id);

function scenario(name, { globalHooks = null, workspaceHook = false, images = false, runtime = [], workspaceLines = [] } = {}) {
  const root = join(output, name);
  const workspace = join(root, 'workspace');
  const local = join(root, 'local');
  mkdirSync(join(workspace, '.rotaris'), { recursive: true });
  mkdirSync(local, { recursive: true });
  writeFileSync(join(workspace, 'README.md'), '# notice proof workspace\n');
  writeFileSync(join(workspace, '.rotaris', 'agents.yaml'), [
    '# scratch configuration written by the proof script',
    'models:', `  scripted: { provider: scripted, model_id: scripted${images ? ', accepts_image_input: true' : ''} }`,
    'small_model: scripted', 'medium_model: scripted', 'large_model: scripted',
    // Part T's shipped code_intelligence entry costs about 4.5 s per run start; this proof measures notices.
    'mcp_servers:', '  code_intelligence: { enabled: false }',
    'runtime:', '  permission_mode: autonomous', ...runtime,
    // The project-setup task answered (REQ-WORKSPACE-081/111): `enabled: false` above does not make it inapplicable
    // (REQ-WORKSPACE-090), and without the bundled runtime its background run (REQ-WORKSPACE-083) fails and publishes
    // "Project setup did not finish", which is not this proof's subject.
    ...SETUP_ANSWERED, '',
    // REQ-HOOKS-013: a WORKSPACE hook is never trusted without review, so the summary reports `review` and
    // REQ-NOTIFY-224's notice is raised once the window is interactive.
    ...(workspaceHook ? ['hooks:', '  entries:', '    - event: pre_tool', '      command: "exit 0"', ''] : []),
    ...workspaceLines,
  ].join('\n'));
  if (globalHooks !== null) {
    // The GLOBAL scope is trusted without review (REQ-HOOKS-013), so the run reaches the failure limit without a dialog.
    // By the platform that reads it (`configDirFor`), not the Windows spelling alone.
    const configDir = configDirFor(local);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, 'agents.yaml'), globalHooks);
  }
  return { root, workspace, local, preferences: join(root, 'preferences') };
}
async function launch(name, s, extra, opts = {}) {
  const png = join(output, `${name}.png`);
  const started = Date.now();
  const result = await spawnBounded(electron, [join(app, 'out', 'main', 'index.js'), ...hostSwitches, s.workspace], {
    cwd: app, timeoutMs: opts.timeout ?? 150_000, windowsHide: true,
    env: {
      ...cleanEnvironment(), ...proofIsolationEnv({ local: s.local, preferences: s.preferences }),
      ROTARIS_MODEL_DIALECT: 'scripted', ROTARIS_CAPTURE_PNG: png, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true', ...extra,
    },
  });
  const log = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  writeFileSync(join(output, `${name}.log`), log);
  if (result.overran) throw new Error(`${overrunMessage(name, result, log)}\n(see ${name}.log)`);
  if (result.status !== 0) throw new Error(`${name} exited ${result.status ?? result.signal ?? 'unknown'}; see ${name}.log`);
  if (!existsSync(png)) throw new Error(`${name} produced no screenshot`);
  // The precondition the section establishes, checked rather than assumed: a background setup's notice is not this proof's subject.
  if (backgroundSetupStarted(log)) throw new Error(`${name}: the workspace's initialization started code-intelligence-setup in the background, so its notice may be listed; see ${name}.log`);
  const errors = log.split('\n').filter((l) => /renderer console:/.test(l));
  // The replica's run-start decline is REQ-SESSION-161's own recovery, which a launch that starts a run meets under load with
  // nothing wrong on screen: every check reads `errors` through `unexpectedRendererErrors` (renderer-console.mjs, shared with
  // palette-proof and mission-proof), and what it let through is counted here
  // (docs/archive/defects/notice-proof-and-two-mission-proof-checks-still-fail-on-the-replicas-run-start-decline.md).
  (results.replicaRunStartDeclines ??= {})[name] = replicaRunStartDeclines(errors);
  return { log, png, elapsedMs: Date.now() - started, errors };
}
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const inspectAt = (log, at, selector) => { const m = log.match(new RegExp(`capture: inspect-at ${at} ${escape(selector)} → (\\{.*\\})`)); return m ? JSON.parse(m[1]) : null; };
const probesAt = (log, at, selector) => { const m = log.match(new RegExp(`capture: probe-at ${at} ${escape(selector)} → (\\[.*\\])`)); return m ? JSON.parse(m[1]) : null; };
/** The list as `READ_NOTICES` answered it at that offset. */
const noticesAt = (log, at) => readEval(parseEvals(log), at, READ_NOTICES);
const noticeSteps = (log) => log.split('\n').filter((l) => /capture: notices at /.test(l)).map((l) => l.slice(l.indexOf('capture: notices at ')));
const results = {};
const expect = (cond, message) => { if (!cond) throw new Error(message); };
const open = (s) => new Database(oneDatabase(s.local), { readonly: true });
const timelineOf = (db) => db.prepare('SELECT session_id, name, actor, message, metadata, id, severity FROM timeline ORDER BY ordinal').all();

// ─────────────────────────────────────────────────────────────────────────────
// 1. The advisory is recorded before it is rendered, and listed whatever follows it (REQ-NOTIFY-268, PD-NOTIFY-002 clause 2).
const s1 = scenario('advisory', {
  globalHooks: [
    '# a global hook that always fails: three failures switch it off (REQ-HOOKS-046), and the switched-off',
    '# advisory is published at teardown, a moment before the run\'s own outcome (REQ-HOOKS-054).',
    'hooks:', '  entries:', '    - event: pre_tool', '      command: "exit 1"', '',
  ].join('\n'),
});
if (want('1')) {
  const r = await launch('advisory', s1, {
    ROTARIS_SCRIPT: 'read,read,read,read,answer',
    ROTARIS_CAPTURE_PROMPT: 'read a few files so the hook fails its way to being switched off',
    ROTARIS_CAPTURE_WAIT: 'result', ROTARIS_CAPTURE_WAIT_MS: '90000', ROTARIS_CAPTURE_AFTER_MS: '2500',
    ROTARIS_CAPTURE_PROBE: ENTRY_TITLES,
  }, { timeout: 180_000 });

  const db = open(s1);
  const rows = timelineOf(db);
  const session = db.prepare('SELECT session_id, execution_status FROM sessions ORDER BY created_at DESC').get();
  db.close();
  const noticeRows = rows.filter((t) => t.name === 'notice');
  expect(/switched off|Hooks need attention/i.test(r.log), 'the run never switched the hook off, so no advisory was raised — see advisory.log');
  const advisory = noticeRows.find((t) => t.message === 'Hooks need attention');
  expect(advisory !== undefined, `the timeline holds ${JSON.stringify(noticeRows.map((t) => t.message))} — the advisory was not recorded (REQ-NOTIFY-268)`);
  const meta = JSON.parse(advisory.metadata);
  // REQ-NOTIFY-268: title, body and technical detail go in unchanged. The run host carries the advisory's sentence as
  // the notice's body (its text is prose, not diagnostic output), so that is the field the entry must hold.
  expect(meta.severity === 'warning' && typeof meta.message === 'string' && meta.message.length > 0, `the recorded entry carries ${JSON.stringify(meta)} — title, body and detail go in unchanged`);
  expect(advisory.actor === 'system' && advisory.session_id === session.session_id, `the entry was written as ${advisory.actor} on ${advisory.session_id}`);
  // REQ-SESSION-134 (schema v10, the repair of Part U's defect 42): the entry has its own 12-hex id, and the notice's
  // severity reaches the record's COLUMN — mapped from REQ-NOTIFY-023's vocabulary, which is not the timeline's.
  // Every hook_run entry the same run wrote carries an id too: nothing this run recorded is left without one.
  expect(/^[0-9a-f]{12}$/.test(advisory.id) && advisory.severity === 'warning', `the recorded entry's id and severity: ${JSON.stringify([advisory.id, advisory.severity])}`);
  expect(rows.every((t) => /^[0-9a-f]{12}$/.test(t.id)) && new Set(rows.map((t) => t.id)).size === rows.length, `an entry this run wrote carries no id, or two share one: ${JSON.stringify(rows.map((t) => [t.name, t.id]))}`);
  const hookRuns = rows.filter((t) => t.name === 'hook_run');
  expect(hookRuns.length > 0 && hookRuns.every((t) => t.severity === 'info' || t.severity === 'warning'), `REQ-HOOKS-119's severities: ${JSON.stringify(hookRuns.map((t) => t.severity))}`);
  expect(hookRuns.every((t) => JSON.parse(t.metadata).severity === undefined), `a hook_run entry still carries severity in its metadata: ${JSON.stringify(hookRuns.map((t) => t.metadata))}`);
  // The burst itself: the run's outcome and the advisory are published in the same turn of the loop, and neither hides the other.
  const outcomeLogged = /run [0-9a-f-]+ ended /.test(r.log);
  const advisoryLogged = /notice from the run host: Hooks need attention/.test(r.log);
  expect(outcomeLogged && advisoryLogged, `the burst did not happen: outcome=${outcomeLogged}, advisory=${advisoryLogged}`);
  const label = `capture: probe ${ENTRY_TITLES} → `;
  const probed = r.log.split('\n').findLast((l) => l.includes(label));
  const listed = probed === undefined ? [] : JSON.parse(probed.slice(probed.indexOf(label) + label.length)).map((n) => n.text);
  expect(listed.includes('Hooks need attention'), `the advisory is not listed after the burst: ${JSON.stringify(listed)} (PD-NOTIFY-002 clause 2)`);
  results.advisory = {
    sessionStatus: session.execution_status,
    recordedNotices: noticeRows.map((t) => ({ title: t.message, severity: JSON.parse(t.metadata).severity })),
    advisoryBody: meta.message.slice(0, 160),
    listedAfterTheBurst: listed,
    burst: { outcomePublished: outcomeLogged, advisoryPublished: advisoryLogged },
    png: r.png, elapsedMs: r.elapsedMs,
  };
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 1b. An invalid hook entry in the built app (REQ-HOOKS-012 before REQ-HOOKS-085). The run host's unit case for
// REQ-HOOKS-085 (`run-host/hooks.test.ts`) fails the hook port's own load with a `timeout_seconds: 0` entry and reads
// "Could not resolve this run's hooks; continuing without them." on the application log (first-executions, 2026-09-28:
// "Not measured on a run with a failing hook in the built app"). Driven here on 2026-10-13, the same entry never reaches
// that port: REQ-HOOKS-012 makes the CONFIGURATION load fail first, naming the YAML path, so the run is refused before
// it starts — REQ-CONFIG-478's report, file, scope and key path — and no hook runs. So REQ-HOOKS-085's line is not
// reachable in the built app by an invalid entry; it needs a hook set that fails to assemble after the configuration
// loaded, which no free seam produces, and its unit cases stay its evidence. What this launch pins is the order.
// OQ-279 (ruled 2026-10-13 under R-072): "a workspace opens" is its configuration loading. The window, the history and
// Settings stay available; what the user is told, and when, changed: the report is raised as a persistent error notice
// when the workspace opens — the file, its scope, the key — before any prompt (until 2026-10-14 it first showed as the
// refusal of the first prompt). The prompt is then refused as before (REQ-EVENTS-021).
const s1b = scenario('hook-load-fault', {
  globalHooks: ['# an entry with a budget of zero (REQ-HOOKS-012)', 'hooks:', '  entries:', '    - event: pre_tool', '      command: "exit 1"', '      timeout_seconds: 0', ''].join('\n'),
});
if (want('1b')) {
  const r = await launch('hook-load-fault', s1b, {
    ROTARIS_SCRIPT: 'read,answer',
    ROTARIS_CAPTURE_PROMPT: 'read a file; no hook should run',
    // The run is refused, so no result comes: the wait is short and its timeout is the expected end.
    // The prompt waits until the open-time notice has been read (OQ-279).
    ROTARIS_CAPTURE_PROMPT_MS: '5000', ROTARIS_CAPTURE_PROBE_AT: `${ENTRY_TITLES}@3500;;${ENTRY_DETAILS}@3500;;${ENTRY_MESSAGES}@3500`,
    ROTARIS_CAPTURE_WAIT: 'result', ROTARIS_CAPTURE_WAIT_MS: '12000', ROTARIS_CAPTURE_AFTER_MS: '800',
    ROTARIS_CAPTURE_PROBE: ENTRY_TITLES,
  }, { timeout: 150_000 });
  // OQ-279: before any prompt, the open has raised the fatal load as the notice on screen, naming the file, the global
  // scope and the rejected key, with the step that recovers.
  const atOpen = (probesAt(r.log, 3500, ENTRY_TITLES) ?? []).map((n) => n.text);
  const detailAtOpen = (probesAt(r.log, 3500, ENTRY_DETAILS) ?? []).map((n) => n.text).join('\n');
  const messageAtOpen = (probesAt(r.log, 3500, ENTRY_MESSAGES) ?? []).map((n) => n.text).join('\n');
  expect(atOpen.includes('The workspace configuration did not load'), `before the prompt the notices listed were ${JSON.stringify(atOpen)}, not the fatal load (OQ-279)`);
  expect(/agents\.yaml at hooks\.entries\.0\.timeout_seconds \(global scope\)/.test(detailAtOpen), `the open-time notice does not name the file, the key and the global scope: ${JSON.stringify(detailAtOpen)}`);
  expect(/open the workspace again or start a run/.test(messageAtOpen), `the open-time notice does not name the step that recovers: ${JSON.stringify(messageAtOpen)}`);
  const refusedAt = r.log.split('\n').findIndex((l) => / run refused: The run was refused before it started/.test(l));
  const raisedAt = r.log.split('\n').findIndex((l) => l.includes('notice: The workspace configuration did not load for'));
  expect(raisedAt >= 0 && (refusedAt < 0 || raisedAt < refusedAt), `the fatal-load notice was not raised before the prompt's refusal (raised at line ${raisedAt}, refused at line ${refusedAt})`);
  const db = open(s1b);
  const rows = timelineOf(db);
  const sessions = db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
  db.close();
  const refused = r.log.split('\n').find((l) => / info +run refused: The run was refused before it started — The configuration could not be loaded: /.test(l));
  expect(refused !== undefined, 'the run was not refused on the configuration load — see hook-load-fault.log');
  expect(/agents\.yaml at hooks\.entries\.0\.timeout_seconds \(global scope\): /.test(refused), `the refusal does not name the file, the key path and the scope (REQ-HOOKS-012, REQ-CONFIG-478): ${refused}`);
  expect(!r.log.includes("Could not resolve this run's hooks"), "the hook port's load ran although the configuration did not load");
  expect(rows.filter((t) => t.name === 'hook_run').length === 0 && sessions === 0, `a run started or a hook ran: ${sessions} session(s), ${rows.filter((t) => t.name === 'hook_run').length} hook_run entries`);
  const onScreen = JSON.parse((r.log.match(new RegExp(`capture: probe ${escape(ENTRY_TITLES)} → (\\[.*\\])`)) ?? [])[1] ?? '[]');
  expect(onScreen.some((n) => n.text === 'The run was refused before it started'), `the refusal is not listed: ${JSON.stringify(onScreen)}`);
  results.hookLoadFault = { atOpen: { titles: atOpen, detail: detailAtOpen, message: messageAtOpen }, refusal: refused.slice(refused.indexOf('The configuration could not be loaded')), notice: onScreen.map((n) => n.text), sessions, hookRuns: 0, hookPortLoadLine: 'not reached (REQ-HOOKS-012 fails the configuration load first)', png: r.png, elapsedMs: r.elapsedMs };
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
const FATAL_LOAD = 'The workspace configuration did not load';
// 1c. OQ-279 in the WORKSPACE scope, and REQ-CONFIG-478's recovery within one launch. The workspace file carries the rejected
// key; the open raises the fatal load naming that file, the workspace scope and the key. The proof then corrects the file
// on disk and submits a prompt: the run's own load (the per-run reload) succeeds, the run starts with no relaunch, and the
// standing notice is resolved.
const s1c = scenario('workspace-load-fault', { workspaceLines: ['hooks:', '  entries:', '    - event: pre_tool', '      command: "exit 0"', '      timeout_seconds: 0', ''] });
if (want('1c')) {
  const workspaceFile = join(s1c.workspace, '.rotaris', 'agents.yaml');
  const launched = await startApp({ root: join(output, 'workspace-load-fault-app'), workspace: s1c.workspace, timeoutMs: 90_000, extra: { ROTARIS_SCRIPT: 'answer' } });
  const d = launched.driver;
  let value = null;
  let failure = null;
  try {
    const atOpen = await until(() => noticeNow(d, FATAL_LOAD), (n) => n?.title === FATAL_LOAD, { timeoutMs: 30_000, what: 'the open-time fatal-load notice' });
    // REQ-CONFIG-478's recovery: correct the rejected key in the named file, then start a run — no relaunch.
    writeFileSync(workspaceFile, readFileSync(workspaceFile, 'utf8').replace('      timeout_seconds: 0\n', '      timeout_seconds: 5\n').replace(/hooks:\n  entries:\n(    .*\n)+/u, ''));
    await d.click('.nav-item', { text: 'Workspace' });
    await d.waitFor('.composer__input', { timeoutMs: 10_000 });
    await d.click('.composer__input');
    await d.type('the file is corrected; start the run', { enter: true });
    const header = await until(() => d.eval(`document.querySelector('[data-testid="run-header"]')?.getAttribute('data-state') ?? null`), (v) => v !== null, { timeoutMs: 30_000, what: 'a run header after the corrected file' });
    const after = await until(() => noticesNow(d), (all) => Array.isArray(all) && all.some((n) => n.title === FATAL_LOAD && n.resolved), { timeoutMs: 15_000, what: 'the fatal-load notice resolved' });
    value = { atOpen, header, after };
  } catch (cause) {
    failure = cause;
  }
  const stopped = await stopApp(launched, { screenshot: join(output, 'workspace-load-fault.png') });
  const log = existsSync(launched.logFile) ? readFileSync(launched.logFile, 'utf8') : '';
  writeFileSync(join(output, 'workspace-load-fault.log'), log);
  if (failure) throw new Error(`workspace-load-fault: ${failure.message} (see workspace-load-fault.log)`);
  expect(!stopped.overran, 'workspace-load-fault: the app did not stop within its bound');
  expect(/\.rotaris[\\/]agents\.yaml at hooks\.entries\.0\.timeout_seconds \(workspace scope\)/.test(value.atOpen.detail ?? ''), `the open-time notice does not name the workspace file, the key and the workspace scope: ${JSON.stringify(value.atOpen)}`);
  expect(value.atOpen.action === 'Open Models settings', `the open-time notice offers ${JSON.stringify(value.atOpen.action)}, not the Settings category drawing the report`);
  expect(!/run refused: The run was refused before it started — The configuration could not be loaded/.test(log), 'the run after the corrected file was refused');
  expect(/the configuration of .* loaded again; the fatal-load notice #\d+ is resolved/.test(log), 'main did not resolve the fatal-load notice when the run started');
  results.workspaceLoadFault = value;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1d. A fault found on the MERGED document, stated in the GLOBAL file (REQ-CONFIG-478, REQ-CONFIG-183): an unknown key under
// `requirements:` in the global `agents.yaml`, the workspace file stating no `requirements:` at all. The open-time notice names
// the global file by full path and the global scope — until 2026-10-14 every merged-document fault named the workspace file
// and scope whatever file stated it (docs/archive/defects/a-fatal-key-in-the-global-file-is-reported-in-the-workspace-file.md).
// 1b's hook fault is found before the merge, so it never reached that attribution.
const s1d = scenario('global-merged-fault');
if (want('1d')) {
  // The driven launch keeps its profile under its own root (`startApp`), so the global file is written in THAT profile's configuration directory.
  const appRoot = join(output, 'global-merged-fault-app');
  const globalFile = join(configDirFor(join(appRoot, 'local')), 'agents.yaml');
  mkdirSync(dirname(globalFile), { recursive: true });
  writeFileSync(globalFile, ['# an unknown key under requirements: (REQ-CONFIG-183)', 'requirements:', '  no_such_key: 1', ''].join('\n'));
  const launched = await startApp({ root: appRoot, workspace: s1d.workspace, timeoutMs: 90_000, extra: { ROTARIS_SCRIPT: 'answer' } });
  const d = launched.driver;
  let value = null;
  let failure = null;
  try {
    value = await until(() => noticeNow(d, FATAL_LOAD), (n) => n?.title === FATAL_LOAD, { timeoutMs: 30_000, what: 'the open-time fatal-load notice' });
  } catch (cause) {
    failure = cause;
  }
  const stopped = await stopApp(launched, { screenshot: join(output, 'global-merged-fault.png') });
  const log = existsSync(launched.logFile) ? readFileSync(launched.logFile, 'utf8') : '';
  writeFileSync(join(output, 'global-merged-fault.log'), log);
  if (failure) throw new Error(`global-merged-fault: ${failure.message} (see global-merged-fault.log)`);
  expect(!stopped.overran, 'global-merged-fault: the app did not stop within its bound');
  expect((value.detail ?? '').includes(`${globalFile} at requirements.no_such_key (global scope)`), `the open-time notice does not name the global file ${globalFile}, the key and the global scope: ${JSON.stringify(value)}`);
  expect(!(value.detail ?? '').includes('workspace scope'), `the open-time notice names the workspace scope for a key the global file stated: ${JSON.stringify(value)}`);
  results.globalMergedFault = { ...value, globalFile };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1e. A WARNING found on the MERGED document, stated in the GLOBAL file (REQ-CONFIG-233, REQ-CONFIG-040): an unknown key
// under `compressor:` in the global `agents.yaml`. The load completes and the run starts; the run host's configuration
// warning names the global file by full path, the key's full path and the global scope, in the fatal report's form. Until
// fin46 the section readers' warnings reached the load as `<path>: <message>` alone
// (docs/archive/defects/an-unknown-key-in-a-merged-section-is-reported-without-the-file-that-states-it.md).
const s1e = scenario('global-merged-warning', { globalHooks: ['# an unknown key in a merged section (REQ-CONFIG-233)', 'compressor:', '  bogus_key: 1', ''].join('\n') });
if (want('1e')) {
  const globalFile = join(configDirFor(s1e.local), 'agents.yaml');
  const r = await launch('global-merged-warning', s1e, {
    ROTARIS_SCRIPT: 'answer',
    ROTARIS_CAPTURE_PROMPT: 'answer once; the configuration carries an unknown compressor key',
    ROTARIS_CAPTURE_WAIT: 'result', ROTARIS_CAPTURE_WAIT_MS: '60000', ROTARIS_CAPTURE_AFTER_MS: '500',
  }, { timeout: 150_000 });
  const lines = r.log.split('\n').filter((l) => l.includes("unknown key 'bogus_key'"));
  expect(lines.length > 0, 'no configuration warning for the unknown compressor key was logged — see global-merged-warning.log');
  expect(lines.every((l) => l.includes(`configuration: ${globalFile} at compressor.bogus_key (global scope): unknown key 'bogus_key'`)), `the warning does not name the global file ${globalFile}, the key and the global scope: ${JSON.stringify(lines)}`);
  expect(!/configuration: compressor\.bogus_key: /.test(r.log), 'a warning still names the key with no file (the defect)');
  expect(/run [0-9a-f-]+ ended /.test(r.log), 'the run did not end: a warning must not stop the load (REQ-CONFIG-233) — see global-merged-warning.log');
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
  results.globalMergedWarning = { globalFile, warning: lines[0].slice(lines[0].indexOf('configuration: ')), elapsedMs: r.elapsedMs };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1f. A fault on a role the GLOBAL file states under its legacy name (REQ-CONFIG-478, REQ-CONFIG-062): `oracle` is
// canonicalised to `codebase-analyst` before the merge, and the readers raise the fault on the merged document. The
// open-time notice names the key as the named file spells it. Until fin46 it read `personas.codebase-analyst.purpose`, a key
// the global file does not hold (docs/archive/defects/a-fatal-report-names-a-legacy-role-by-a-name-its-file-does-not-hold.md).
const s1f = scenario('global-legacy-role-fault');
if (want('1f')) {
  const appRoot = join(output, 'global-legacy-role-fault-app');
  const globalFile = join(configDirFor(join(appRoot, 'local')), 'agents.yaml');
  mkdirSync(dirname(globalFile), { recursive: true });
  writeFileSync(globalFile, ['# a role under its legacy name, with a two-line purpose (REQ-CONFIG-062)', 'personas:', '  oracle:', '    purpose: "two\\nlines"', ''].join('\n'));
  const launched = await startApp({ root: appRoot, workspace: s1f.workspace, timeoutMs: 90_000, extra: { ROTARIS_SCRIPT: 'answer' } });
  const d = launched.driver;
  let value = null;
  let failure = null;
  try {
    value = await until(() => noticeNow(d, FATAL_LOAD), (n) => n?.title === FATAL_LOAD, { timeoutMs: 30_000, what: 'the open-time fatal-load notice' });
  } catch (cause) {
    failure = cause;
  }
  const stopped = await stopApp(launched, { screenshot: join(output, 'global-legacy-role-fault.png') });
  const log = existsSync(launched.logFile) ? readFileSync(launched.logFile, 'utf8') : '';
  writeFileSync(join(output, 'global-legacy-role-fault.log'), log);
  if (failure) throw new Error(`global-legacy-role-fault: ${failure.message} (see global-legacy-role-fault.log)`);
  expect(!stopped.overran, 'global-legacy-role-fault: the app did not stop within its bound');
  expect((value.detail ?? '').includes(`${globalFile} at personas.oracle.purpose (global scope)`), `the open-time notice does not name the key as the global file ${globalFile} spells it: ${JSON.stringify(value)}`);
  expect(!(value.detail ?? '').includes('codebase-analyst'), `the open-time notice names the canonical role, which the file does not hold: ${JSON.stringify(value)}`);
  results.globalLegacyRoleFault = { ...value, globalFile };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Scoping, removal and repeats, through the real store. The toasts are what a run start takes down; the entries stay.
const s2 = scenario('scoping');
if (want('2')) {
  const step = (at, obj) => `${JSON.stringify(obj)}@${at}`;
  const TOAST = '[data-testid="acknowledgement"]';
  const BELL = '[data-testid="notification-bell"]';
  const r = await launch('scoping', s2, {
    ROTARIS_CAPTURE_NOTICES: [
      // Unscoped, then a run starts: its toast goes (REQ-NOTIFY-058), and so does the boot notice's.
      step(2600, { op: 'report', severity: 'info', title: 'unscoped notice' }),
      step(3000, { op: 'run-start', sessionId: 'session-a' }),
      // About another session, then a run starts elsewhere: it stands (REQ-NOTIFY-029).
      step(3400, { op: 'report', severity: 'warning', title: 'about session b', sessionId: 'session-b' }),
      step(3800, { op: 'run-start', sessionId: 'session-a' }),
      // Its own session starting does take it down.
      step(4200, { op: 'run-start', sessionId: 'session-b' }),
      step(4600, { op: 'report', severity: 'info', title: 'first of two' }),
      step(5000, { op: 'report', severity: 'error', title: 'second of two', detail: 'a stack trace' }),
      // Identifier 4 is 'first of two' (1 is the boot notice, 2 and 3 the two above): removing it leaves the others.
      step(5300, { op: 'remove', id: 4 }),
      // Clause 10: the same failure again, still open, is one entry counted twice.
      step(5500, { op: 'report', severity: 'error', title: 'second of two', detail: 'a stack trace' }),
    ].join(';;'),
    ROTARIS_CAPTURE_INSPECT_AT: [`${TOAST}@3200`, `${TOAST}@4000`, `${TOAST}@4400`, `${TOAST}@5800`, `${BELL}@5800`, `${BELL}@6800`].join(';;'),
    ROTARIS_CAPTURE_EVAL_AT: `${READ_NOTICES}@6000`,
    ROTARIS_CAPTURE_AFTER_MS: '7200',
  });
  const toasts = (at) => (inspectAt(r.log, at, TOAST)?.matches ?? [{ text: 'not read' }]).map((m) => m.text);
  expect(toasts(3200).length === 0, `the toast of an unscoped notice survived a run start: ${JSON.stringify(toasts(3200))} (REQ-NOTIFY-058)`);
  expect(toasts(4000).length === 1 && /about session b/.test(toasts(4000)[0]), `the toast of a notice about another session did not survive an unrelated run start: ${JSON.stringify(toasts(4000))} (REQ-NOTIFY-029)`);
  expect(toasts(4400).length === 0, 'the toast survived its own session starting (REQ-NOTIFY-029)');
  const pinned = inspectAt(r.log, 5800, TOAST)?.matches ?? [];
  expect(pinned.length === 1 && pinned[0].attrs['data-severity'] === 'error' && pinned[0].attrs['role'] === 'alert', `the error's toast: ${JSON.stringify(pinned.map((m) => [m.text, m.attrs]))}`);
  const bell = (at) => inspectAt(r.log, at, BELL)?.matches[0]?.attrs ?? {};
  expect(bell(5800)['data-unread'] === '1' && bell(5800)['data-error'] === '1', `the bell before it was opened: ${JSON.stringify(bell(5800))} (clause 3)`);
  expect(bell(6800)['data-unread'] === '0' && bell(6800)['data-error'] === '1', `the bell after it was read: ${JSON.stringify(bell(6800))} — an open error keeps its mark (clauses 7 and 8)`);
  const listed = noticesAt(r.log, 6000);
  const titles = listed.map((n) => n.title);
  expect(titles[0] === 'second of two' && titles.filter((t) => t === 'second of two').length === 1, `the newest entry is not the one repeated failure: ${JSON.stringify(titles)} (clauses 4 and 10)`);
  expect(!titles.includes('first of two') && titles.includes('about session b') && titles.includes('unscoped notice'), `removing one entry did not leave exactly the others: ${JSON.stringify(titles)} (clause 9)`);
  expect(listed.filter((n) => n.title !== 'second of two').every((n) => !n.isNew), `a run start left an entry unread: ${JSON.stringify(listed)} (clause 11)`);
  const failure = listed[0];
  expect(failure.count === 2 && failure.severity === 'error' && failure.open && failure.isNew, `the repeated failure: ${JSON.stringify(failure)}`);
  expect(failure.label === 'Error: second of two', `the accessible name omits the severity word: ${failure.label} (REQ-NOTIFY-258)`);
  expect(failure.detail === 'a stack trace', `the detail row: ${JSON.stringify(failure.detail)} (REQ-NOTIFY-037)`);
  results.scoping = { listed, bellBefore: bell(5800), bellAfter: bell(6800), steps: noticeSteps(r.log), png: r.png, elapsedMs: r.elapsedMs };
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. The bell in a driven window, then the list after a restart (PD-NOTIFY-002, PD-NOTIFY-003).
const sBell = scenario('bell');
if (want('3')) {
  const FAILURE = 'a failure that stays until it is closed';
  const KEPT = 'a warning kept for the next start';
  const report = (severity, title) => ({ kind: 'notice.report', severity, title, message: 'Said by the proof.', detail: '', persistent: true });
  const LOOK = `(() => { const bell = document.querySelector('[data-testid="notification-bell"]'); const view = document.querySelector('main.view')?.getBoundingClientRect(); const a = document.activeElement; return {
    toasts: [...document.querySelectorAll('[data-testid="acknowledgement"][data-notice-id]')].map((t) => t.querySelector('[data-testid="acknowledgement-title"]').textContent),
    entries: [...document.querySelectorAll('[data-testid="notification-entry"]')].map((e) => ({ title: e.querySelector('[data-testid="notice-title"]').textContent, isNew: e.dataset.new === '1', open: e.dataset.open === '1' })),
    panel: document.querySelector('[data-testid="notification-panel"]') !== null, unread: bell?.dataset.unread ?? null, error: bell?.dataset.error ?? null,
    view: view === undefined ? null : [view.top, view.height], focus: a === bell ? 'bell' : a?.tagName ?? null, name: document.querySelector('.app-shell')?.dataset.view ?? null }; })()`;
  const root = join(output, 'bell-app');
  const run = async (name, body) => {
    const launched = await startApp({ root, workspace: sBell.workspace, timeoutMs: 90_000 });
    let failure = null;
    let value = null;
    try {
      await launched.driver.waitFor('[data-testid="notification-bell"]', { timeoutMs: 60_000 });
      value = await body(launched.driver, (what, accept, timeoutMs = 10_000) => until(() => launched.driver.eval(LOOK), accept, { timeoutMs, what }));
      await launched.driver.screenshot(join(output, `${name}.png`));
    } catch (cause) { failure = cause; }
    const stopped = await stopApp(launched, { screenshot: join(output, `${name}.closing.png`) });
    writeFileSync(join(output, `${name}.log`), existsSync(launched.logFile) ? readFileSync(launched.logFile, 'utf8') : '');
    if (failure) throw new Error(`${name}: ${failure.message} (see ${name}.log)`);
    expect(!stopped.overran, `${name}: the app did not stop within its bound`);
    return value;
  };
  const first = await run('bell', async (d, look) => {
    const before = await d.eval(LOOK);
    await d.command(report('error', FAILURE));
    const raised = await look('the error\'s toast', (l) => l.toasts.includes(FAILURE));
    expect(JSON.stringify(raised.view) === JSON.stringify(before.view), `the notice moved the view from ${JSON.stringify(before.view)} to ${JSON.stringify(raised.view)} (clause 1)`);
    expect(raised.error === '1' && Number(raised.unread) >= 1, `the bell does not carry the failure: ${JSON.stringify(raised)} (clause 3)`);
    // REQ-NOTIFY-011's 4200 ms pass, and the view changes.
    await new Promise((r) => setTimeout(r, 4_700));
    await d.chord('Ctrl+3');
    const pinned = await look('the changed view', (l) => l.name === 'requirements');
    expect(pinned.toasts.includes(FAILURE), `the error's toast went by itself: ${JSON.stringify(pinned.toasts)} (clause 6)`);
    await d.screenshot(join(output, 'bell-toast.png'));
    await d.click('[data-testid="notification-bell"]');
    const opened = await look('the open panel', (l) => l.panel && l.toasts.length === 0);
    const entry = opened.entries.find((e) => e.title === FAILURE);
    expect(entry?.isNew === true && entry.open, `opening the bell settled the failure or did not mark it new: ${JSON.stringify(opened.entries)} (clause 8)`);
    // PD-SHELL-003: a press in a drag region is the window's. The driver's own clicks never meet that region, so it is read.
    const dragged = await d.eval(`[...document.querySelectorAll('[data-testid="notification-panel"], [data-testid="notification-panel"] button')].filter((e) => getComputedStyle(e).webkitAppRegion !== 'no-drag').map((e) => e.getAttribute('aria-label') ?? e.textContent)`);
    expect(Array.isArray(dragged) && dragged.length === 0, `in the title bar's drag region, where no press reaches them: ${JSON.stringify(dragged)} (PD-SHELL-003)`);
    // Past the panel's entrance, so the picture shows it at rest.
    await d.eval(`Promise.allSettled(document.querySelector('[data-testid="notification-panel"]').getAnimations({ subtree: true }).map((a) => a.finished)).then(() => true)`);
    await d.screenshot(join(output, 'bell-panel.png'));
    await d.chord('Escape');
    const closed = await look('the panel closed and everything read', (l) => !l.panel && l.unread === '0');
    expect(closed.focus === 'bell' && closed.error === '1' && closed.toasts.length === 0, `after Escape: ${JSON.stringify(closed)}`);
    const id = (await noticeNow(d, FAILURE)).id;
    await d.click('[data-testid="notification-bell"]');
    await d.click(`[data-notice-id="${id}"] .entry__remove`);
    const removed = await look('the entry removed', (l) => l.panel && !l.entries.some((e) => e.title === FAILURE));
    expect(removed.error === '0', `the mark outlived the removed failure: ${JSON.stringify(removed)}`);
    await d.chord('Escape');
    await d.command(report('warning', KEPT));
    await look('the kept warning\'s toast', (l) => l.toasts.includes(KEPT));
    return { before, raised, pinned, opened, closed, removed };
  });
  const second = await run('bell-restarted', async (d, look) => {
    const kept = await until(() => noticeNow(d, KEPT), (n) => n?.title === KEPT, { timeoutMs: 20_000, what: 'the entry of the earlier start' });
    expect(/From an earlier start/.test(kept.meta ?? '') && !kept.open, `the entry of the earlier start: ${JSON.stringify(kept)} (PD-NOTIFY-003)`);
    expect(!(await d.eval(LOOK)).toasts.includes(KEPT), 'an entry of an earlier start was announced again (PD-NOTIFY-003)');
    await d.click('[data-testid="notification-bell"]');
    await d.click('[data-testid="notification-clear"]');
    const cleared = await look('the cleared list', (l) => l.panel && l.entries.length === 0);
    return { kept, cleared };
  });
  results.bell = { first, second, toastPng: join(output, 'bell-toast.png'), panelPng: join(output, 'bell-panel.png') };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4 and 5. The one transient surface: depth, order, widths, inset, the clear on a view change, the presentations.
const s3 = scenario('stack');
if (want('4')) {
  const step = (at, obj) => `${JSON.stringify(obj)}@${at}`;
  const r = await launch('stack', s3, {
    ROTARIS_CAPTURE_NOTICES: [
      // The boot notice's toast is taken down first, as a run start does.
      step(2300, { op: 'run-start', sessionId: 'none' }),
      // One alone: the wide presentation (REQ-NOTIFY-013).
      step(2600, { op: 'acknowledge', kind: 'info', title: 'alone' }),
      // Three more within the lifetime: the stack, the fourth evicting the oldest (REQ-NOTIFY-016).
      step(3200, { op: 'acknowledge', kind: 'ok', title: 'second' }),
      step(3400, { op: 'acknowledge', kind: 'warn', title: 'third', body: 'with a body' }),
      step(3600, { op: 'acknowledge', kind: 'fail', title: 'fourth' }),
    ].join(';;'),
    ROTARIS_CAPTURE_INSPECT_AT: '[data-testid="acknowledgement"]@2900;;[data-testid="acknowledgement"]@3900;;[data-testid="acknowledgements"]@3900;;[data-testid="acknowledgement-title"]@3900;;.title-bar@3900;;[data-testid="acknowledgement"]@5200',
    // REQ-NOTIFY-021: a view change clears every visible acknowledgement.
    ROTARIS_CAPTURE_VIEWS: 'requirements@4200',
    ROTARIS_CAPTURE_PROBE_AT: '[data-testid="acknowledgement"]@4600',
    ROTARIS_CAPTURE_PNG_AT: `${join(output, 'stack.png')}@3950`,
    ROTARIS_CAPTURE_AFTER_MS: '5600',
  });
  const alone = inspectAt(r.log, 2900, '[data-testid="acknowledgement"]');
  expect(alone?.matches.length === 1, `one acknowledgement was published and ${alone?.matches.length} are on screen`);
  expect(Math.round(alone.matches[0].rect.width) === 520, `a lone acknowledgement measured ${Math.round(alone.matches[0].rect.width)} px, not 520 (REQ-NOTIFY-013)`);
  const stacked = inspectAt(r.log, 3900, '[data-testid="acknowledgement"]');
  expect(stacked?.matches.length === 3, `four were published and ${stacked?.matches.length} are visible; three is the maximum (REQ-NOTIFY-016)`);
  // The titles from their own elements: a row's text is its glyph, its title, its body and its close control.
  const order = (inspectAt(r.log, 3900, '[data-testid="acknowledgement-title"]')?.matches ?? []).map((m) => m.text);
  expect(order[0] === 'fourth' && order[2] === 'second', `the stack reads ${JSON.stringify(order)} — the oldest went and the newest is on top (REQ-NOTIFY-016/017, PD-NOTIFY-002 clause 12)`);
  const tops = stacked.matches.map((m) => m.rect.y);
  expect(tops[0] < tops[1] && tops[1] < tops[2], `the stack does not run down in the order drawn: ${JSON.stringify(tops)} (REQ-NOTIFY-017)`);
  const gaps = [Math.round(tops[1] - (tops[0] + stacked.matches[0].rect.height)), Math.round(tops[2] - (tops[1] + stacked.matches[1].rect.height))];
  expect(gaps.every((g) => g === 8), `the gaps measured ${JSON.stringify(gaps)} px, not 8 (REQ-NOTIFY-017)`);
  expect(stacked.matches.every((m) => Math.round(m.rect.width) === 360), `a stacked acknowledgement measured ${JSON.stringify(stacked.matches.map((m) => Math.round(m.rect.width)))}, not 360 (REQ-NOTIFY-013)`);
  const stack = inspectAt(r.log, 3900, '[data-testid="acknowledgements"]');
  const view = stack.viewport ?? null;
  expect(view !== null, 'the inspect seam reported no viewport to measure the inset against');
  const right = Math.round(view.width - (stack.matches[0].rect.x + stack.matches[0].rect.width));
  const bar = inspectAt(r.log, 3900, '.title-bar').matches[0].rect;
  const top = Math.round(stack.matches[0].rect.y - (bar.y + bar.height));
  expect(right === 16 && top === 16, `the surface sits ${right} px from the right and ${top} px below the title bar, not 16 (REQ-NOTIFY-012, PD-NOTIFY-002 clause 12)`);
  const kinds = stacked.matches.map((m) => m.attrs['data-kind']);
  const names = stacked.matches.map((m) => m.attrs['aria-label']);
  expect(JSON.stringify(kinds) === JSON.stringify(['fail', 'warn', 'ok']), `the kinds on screen: ${JSON.stringify(kinds)}`);
  expect(names[0].startsWith('Failed.') && names[1].startsWith('Warning.') && names[2].startsWith('Done.'), `the kind words are wrong: ${JSON.stringify(names)} (REQ-NOTIFY-019)`);
  const cleared = probesAt(r.log, 4600, '[data-testid="acknowledgement"]') ?? [];
  expect(cleared.length === 0, `a view change left ${cleared.length} acknowledgement(s) standing (REQ-NOTIFY-021)`);
  const expired = inspectAt(r.log, 5200, '[data-testid="acknowledgement"]');
  expect(expired?.matches.length === 0, `an acknowledgement outlived its 4200 ms: ${JSON.stringify(expired?.matches.map((m) => m.text))} (REQ-NOTIFY-011)`);
  results.stack = {
    aloneWidth: Math.round(alone.matches[0].rect.width), stackedWidths: stacked.matches.map((m) => Math.round(m.rect.width)),
    visible: stacked.matches.length, order, gaps, insetRight: right, insetTop: top, kinds, accessibleNames: names,
    afterViewChange: cleared.length, afterLifetime: expired.matches.length,
    png: join(output, 'stack.png'), elapsedMs: r.elapsedMs,
  };
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. ESC-34: the review action names its workspace, and that name reaches the review.
const s4 = scenario('review-action', { workspaceHook: true });
if (want('6')) {
  const r = await launch('review-action', s4, {
    ROTARIS_CAPTURE_AFTER_MS: '6000',
    // The notice is raised 800 ms after the workspace opens; read it, then press its action in the panel.
    ROTARIS_CAPTURE_EVAL_AT: `${READ_NOTICES}@2500`,
    ROTARIS_CAPTURE_CLICKS: pressSteps('Review hooks', 3200),
    // Leaving the review without choosing is a rejection (REQ-HOOKS-107); the proof chooses, so nothing is left open.
    ROTARIS_CAPTURE_HOOK_REVIEW: 'refuse', ROTARIS_CAPTURE_HOOK_REVIEW_MS: '900',
  });
  const listed = noticesAt(r.log, 2500);
  // OQ-293 (ruled 2026-10-14 under R-072): the notice names its project on PD-WORKSPACE-005's pattern — the title followed by
  // the folder's name, REQ-HOOKS-101's sentence in the message row (not folded under Details), the folder heading the detail.
  const named = `Workspace hooks need review: ${basename(s4.workspace)}`;
  const notice = noticeTitled(listed, named);
  expect(notice !== null, `the notices listed: ${JSON.stringify(listed.map((n) => n.title))}, not "${named}" (REQ-NOTIFY-224, OQ-293)`);
  expect(notice.message?.startsWith('Skipped ') === true, `the message row holds ${JSON.stringify(notice.message)}, not REQ-HOOKS-101's "Skipped …" sentence (REQ-NOTIFY-005, OQ-293)`);
  const sameFolder = (a, b) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();
  const folderLine = /^Project folder: (.*)$/m.exec((notice.detail ?? '').split('\n')[0])?.[1];
  expect(folderLine !== undefined && sameFolder(folderLine, s4.workspace), `the detail area holds ${JSON.stringify(notice.detail)}, not "Project folder: ${s4.workspace}" first (OQ-293)`);
  expect(notice.action === 'Review hooks' && notice.actionKind === 'open-hook-review', `the notice offers ${JSON.stringify([notice.action, notice.actionKind])}, not the member REQ-NOTIFY-044 gained under ESC-34 (REQ-NOTIFY-224)`);
  // The whole point of the parameter: main writes the workspace into the action, the renderer hands it back, main reaches
  // the window holding it (here the one on screen) and the review opens for THAT workspace. A mismatch in the form of the
  // string — a slash, a drive letter's case — would add a second window on the same folder, which the assertion below
  // that the reach `surfaced` catches; no unit test spans the processes to catch it.
  const opened = r.log.match(/hook review opened for (.+) \((\d+) hook\(s\)\)/);
  expect(opened !== null, `the action was activated and no review opened — see review-action.log`);
  expect(!/is not the open workspace/.test(r.log), `the renderer refused the action's workspace: ${(r.log.match(/names .+ which is not the open workspace/) ?? [''])[0]}`);
  const surfaced = r.log.match(/notice action reached (.+): (added|surfaced) window (\d+)/);
  expect(surfaced?.[2] === 'surfaced', `the action named the window's own workspace and main ${surfaced?.[2] ?? 'reached nothing'} (a second window on one folder is REQ-STARTUP-163's breach)`);
  const sameRoot = opened[1].replace(/\\/g, '/').toLowerCase() === s4.workspace.replace(/\\/g, '/').toLowerCase();
  expect(sameRoot, `the review opened for ${opened[1]}, not for ${s4.workspace}`);
  results.reviewAction = {
    notice,
    reviewOpenedFor: opened[1], hooks: Number(opened[2]), workspaceMatched: sameRoot,
    png: join(output, 'review-action.png'), elapsedMs: r.elapsedMs,
  };
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6b. ESC-34's owed half: the action names ANOTHER workspace than the window it is activated in. Notices are
// application-wide, so this is a second window's notice, or one that outlived a workspace switch. The window holds a
// workspace with no hooks; the notice names a second workspace declaring one, which no window holds. Activating it
// reaches that workspace — a window added for it, nothing asked, nothing closed (OQ-267) — and opens ITS review there.
// Before the repair of docs/archive/defects/a-hook-review-notice-for-another-workspace-opens-nothing.md the renderer logged
// "… which is not the open workspace" and opened nothing.
const s4b = scenario('review-other');
const s4bTarget = scenario('review-other-target', { workspaceHook: true });
if (want('6b')) {
  const step = (at, obj) => `${JSON.stringify(obj)}@${at}`;
  const r = await launch('review-other', s4b, {
    ROTARIS_CAPTURE_AFTER_MS: '11000',
    ROTARIS_CAPTURE_NOTICES: step(2000, {
      // OQ-293: the shape main's composer (`hooksReviewNotice`) gives the notice, named for the workspace its action reaches.
      op: 'report', severity: 'warning', title: `Workspace hooks need review: ${basename(s4bTarget.workspace)}`,
      message: "Skipped 1 hook declared by this workspace's .rotaris/agents.yaml: workspace hooks run shell commands and this workspace has not been reviewed and trusted yet. Review the hooks in Rotaris to allow them to run.",
      detail: `Project folder: ${s4bTarget.workspace}`, persistent: true,
      action: { label: 'Review hooks', action: { kind: 'open-hook-review', workspace: s4bTarget.workspace } },
    }),
    ROTARIS_CAPTURE_EVAL_AT: `${READ_NOTICES}@2600`,
    ROTARIS_CAPTURE_CLICKS: pressSteps('Review hooks', 3200),
    ROTARIS_CAPTURE_HOOK_REVIEW: 'refuse', ROTARIS_CAPTURE_HOOK_REVIEW_MS: '900',
  });
  const listed = noticesAt(r.log, 2600);
  expect(listed.some((n) => n.action === 'Review hooks' && n.actionKind === 'open-hook-review'), `the notices offer ${JSON.stringify(listed.map((n) => n.actionKind))}`);
  expect(!/is not the open workspace/.test(r.log), `the renderer refused the action as naming another workspace: ${(r.log.match(/names .+ which is not the open workspace/) ?? [''])[0]}`);
  const reached = r.log.match(/notice action reached (.+): (added|surfaced) window (\d+)/);
  expect(reached !== null, `the action was activated and no window reached the named workspace — see review-other.log`);
  const same = (a, b) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();
  expect(same(reached[1], s4bTarget.workspace), `the action reached ${reached[1]}, not ${s4bTarget.workspace}`);
  expect(reached[2] === 'added', `no window held ${s4bTarget.workspace}, yet the action ${reached[2]} window ${reached[3]}`);
  const opened = r.log.match(/hook review opened for (.+) \((\d+) hook\(s\)\)/);
  expect(opened !== null, `the named workspace was reached and no review opened — see review-other.log`);
  expect(same(opened[1], s4bTarget.workspace), `the review opened for ${opened[1]}, not for ${s4bTarget.workspace}`);
  // Nothing the user had open was closed, and nothing asked: the first window kept its workspace and no chooser opened.
  expect(!/workspace switched to/.test(r.log), 'the activating window was replaced; the action must add or surface, never close (OQ-267)');
  expect(!/workspace open declined|ended by the unsaved-settings guard/.test(r.log), 'a REQ-SHELL-021 gate ran on a notice action');
  // The decision was stored against the named workspace (the dialog's own payload), not the window it was activated in.
  const decided = r.log.match(/hook review → (allowed|refused) for (.+)/);
  expect(decided !== null && decided[1] === 'refused', `the scripted choice was not recorded: ${decided?.[0] ?? 'no decision line'}`);
  expect(same(decided[2].trim(), s4bTarget.workspace), `the decision was stored for ${decided[2]}, not for ${s4bTarget.workspace}`);
  results.reviewOther = {
    actionWorkspace: s4bTarget.workspace, windowWorkspace: s4b.workspace,
    reached: { workspace: reached[1], how: reached[2], window: Number(reached[3]) },
    reviewOpenedFor: opened[1], hooks: Number(opened[2]), decision: decided[1], decidedFor: decided[2].trim(),
    png: join(output, 'review-other.png'), elapsedMs: r.elapsedMs,
  };
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6e. The review action REFUSED (REQ-NOTIFY-254, REQ-NOTIFY-003): the unreviewed-hooks notice names the window's own
// workspace, whose configuration declares no hooks by the time it is pressed (its hooks were removed after the notice was
// raised). Main reaches the workspace and refuses the review — "This workspace declares no hooks" — and that refusal is
// published as a persistent notice in the pressing window, in main's words. Until 2026-10-14 the renderer's arm answered it
// with `console.warn` alone and the screen did not move
// (docs/archive/defects/a-refused-hook-review-notice-action-is-reported-only-to-the-renderer-console.md).
const s4e = scenario('review-refused');
if (want('6e')) {
  const pressed = `Workspace hooks need review: ${basename(s4e.workspace)}`;
  const r = await launch('review-refused', s4e, {
    ROTARIS_CAPTURE_AFTER_MS: '6500',
    ROTARIS_CAPTURE_NOTICES: `${JSON.stringify({
      op: 'report', severity: 'warning', title: pressed,
      message: "Skipped 1 hook declared by this workspace's .rotaris/agents.yaml: workspace hooks run shell commands and this workspace has not been reviewed and trusted yet. Review the hooks in Rotaris to allow them to run.",
      detail: `Project folder: ${s4e.workspace}`, persistent: true,
      action: { label: 'Review hooks', action: { kind: 'open-hook-review', workspace: s4e.workspace } },
    })}@2000`,
    ROTARIS_CAPTURE_EVAL_AT: `${READ_NOTICES}@2600;;${READ_NOTICES}@5500`,
    ROTARIS_CAPTURE_CLICKS: pressSteps('Review hooks', 3200),
  });
  expect(noticeTitled(noticesAt(r.log, 2600), pressed) !== null, `the notice pressed was not listed: ${JSON.stringify(noticesAt(r.log, 2600))}`);
  const reached = r.log.match(/notice action reached (.+): (added|surfaced) window (\d+)/);
  expect(reached?.[2] === 'surfaced', `the action named the window's own workspace and main ${reached?.[2] ?? 'reached nothing'}`);
  expect(!/hook review opened for/.test(r.log), 'a review opened for a workspace that declares no hooks — the refusal this section needs was not met');
  const after = noticeTitled(noticesAt(r.log, 5500), 'This workspace declares no hooks');
  expect(after !== null && after.isNew, `the refusal is not listed after the press: ${JSON.stringify(noticesAt(r.log, 5500).map((n) => n.title))} (REQ-NOTIFY-254, REQ-NOTIFY-003)`);
  const reported = r.log.match(/notice from the renderer: (\w+) "This workspace declares no hooks" → #(\d+)/);
  expect(reported?.[1] === 'warning', `main did not publish the refusal as a warning notice: ${reported?.[0] ?? 'no notice.report line'}`);
  results.reviewRefused = {
    pressed, reached: { workspace: reached[1], how: reached[2] }, noticeAfter: after, published: { severity: reported[1], id: Number(reported[2]) },
    png: join(output, 'review-refused.png'), elapsedMs: r.elapsedMs,
  };
  // The refusal is said on screen, not on the console: before the repair its `console.warn` was relayed here.
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6f. The focus-session and project-setup actions REFUSED (REQ-NOTIFY-254, REQ-NOTIFY-003, REQ-SHELL-019): each names a
// "workspace" that is a regular file, so main's reach adds no window and answers `workspace.openFailed`, after
// `MainWindows.#addWindow` has said REQ-SHELL-019's "Could not open the selected project: …" in the pressing window. The arms
// hand that answer to `reportNoticeActionRefusal`, which logs it and — the failure already reported — publishes nothing a second
// time. Until 2026-10-15 each arm wrote it to the console (`console.warn`), relayed here as a renderer error, and every other
// refusal of the two (`window.gone`, `window.notMain`, which no built-app press reaches deterministically, and the unit cases
// in `notice-action-refusal.test.ts` pin) reached no one
// (docs/archive/defects/a-refused-focus-session-or-project-setup-notice-action-is-reported-only-to-the-renderer-console.md).
const s4f = scenario('action-refused');
if (want('6f')) {
  const notADirectory = join(s4f.workspace, 'README.md');
  const SESSION = 'proof-refused-session';
  const r = await launch('action-refused', s4f, {
    ROTARIS_CAPTURE_AFTER_MS: '11000',
    ROTARIS_CAPTURE_NOTICES: [
      `${JSON.stringify({ op: 'report', severity: 'success', title: `Session ${SESSION} completed`, message: 'The session on screen is unaffected.', persistent: true, action: { label: 'Open the session', action: { kind: 'focus-session', sessionId: SESSION, workspace: notADirectory } } })}@2000`,
      `${JSON.stringify({ op: 'report', severity: 'error', title: 'Project setup did not finish: README.md', message: 'Rotaris could not finish setting this workspace up for code search.', persistent: true, action: { label: 'Try again', action: { kind: 'open-project-init', workspace: notADirectory } } })}@6000`,
    ].join(';;'),
    ROTARIS_CAPTURE_EVAL_AT: `${READ_NOTICES}@2600;;${READ_NOTICES}@6600`,
    ROTARIS_CAPTURE_PROBE_AT: '[data-testid="acknowledgement-title"]@4600;;[data-testid="acknowledgement-title"]@8600',
    ROTARIS_CAPTURE_CLICKS: `${pressSteps('Open the session', 3000)};;${pressSteps('Try again', 7000)}`,
  });
  const titles = (at, selector) => (probesAt(r.log, at, selector) ?? []).map((m) => m.text);
  expect(noticeTitled(noticesAt(r.log, 2600), `Session ${SESSION} completed`) !== null, `the focus-session notice was not listed: ${JSON.stringify(noticesAt(r.log, 2600))}`);
  expect(noticeTitled(noticesAt(r.log, 6600), 'Project setup did not finish: README.md') !== null, `the project-setup notice was not listed: ${JSON.stringify(noticesAt(r.log, 6600))}`);
  const focusRefused = r.log.match(new RegExp(`notice action "focus-session" for ${SESSION}: .*README\\.md could not be reached \\((Could not open the selected project: [^)]*)\\)`));
  expect(focusRefused !== null, 'main did not log the focus-session reach refused');
  const initRefused = r.log.match(/project-setup action for .*README\.md: the workspace could not be reached \((Could not open the selected project: [^)]*)\)/);
  expect(initRefused !== null, 'main did not log the project-setup reach refused');
  expect(!/added main window \d+ on/.test(r.log), 'a window was added for a regular file');
  // REQ-SHELL-019's report, said once in the pressing window by `#addWindow` for each press.
  const said = [...titles(4600, '[data-testid="acknowledgement-title"]'), ...titles(8600, '[data-testid="acknowledgement-title"]')];
  expect(said.filter((t) => t.startsWith('Could not open the selected project:')).length >= 2, `REQ-SHELL-019's report is not on screen after each press: ${JSON.stringify(said)}`);
  // …and not published a second time by the renderer, whose arms now only log a refusal already reported.
  expect(!/notice from the renderer: \w+ "Could not open the selected project/.test(r.log), 'the renderer published REQ-SHELL-019\'s report a second time');
  results.actionRefused = { focus: focusRefused[1], projectInit: initRefused[1], said, png: join(output, 'action-refused.png'), elapsedMs: r.elapsedMs };
  // The refusal is handed to the report, not written to the console: before the repair both arms' `console.warn` were relayed here.
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6c. Whose entries a bell lists (PD-NOTIFY-002 clauses 4 and 5), with PD-WORKSPACE-005 revisions 2 and 3 and PD-SHELL-001
// revision 3. The launch opens a project that has answered every task; a second main window is added on `atlas-billing`, which
// owes one failing background task (`ROTARIS_INIT_TEST_TASK`, the ordinary registry), so its open raises "Project setup did not
// finish: atlas-billing" with "Try again" — a real notice, not a publication of the proof's. It is listed in the window holding
// the project and not in the other one. With an unsaved edit standing in Settings › Instructions, "Try again" shows Settings ›
// Project in that window, its edit still pending.
// Then a notice of a project folder no window holds: its toast stands in the last active window, names the project and offers
// "Open project", which adds a third main window on PD-SHELL-001's add terms; the entry waits there unread, and its own "Try
// again" shows that window's Settings › Project. The project owes the same failing task, so its card reaches "Retry
// initialization".
// Last, a run in the `atlas-billing` window, released there by "New session", ends while no window shows it: REQ-NOTIFY-031's
// notice is listed in that window alone, and "Open the session" brings the session back into it. No "could not be loaded" error
// is raised.
if (want('6c')) {
  const base = join(output, 'project-init');
  const folder = (name, skipped) => {
    const root = join(base, name);
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    writeFileSync(join(root, 'README.md'), `# notice proof, ${name}\n`);
    writeFileSync(join(root, 'AGENTS.md'), '# instructions the proof switches off without saving\n');
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), [
      '# scratch configuration written by the proof script',
      'models:', '  scripted: { provider: scripted, model_id: scripted }',
      'small_model: scripted', 'medium_model: scripted', 'large_model: scripted',
      'mcp_servers:', '  code_intelligence: { enabled: false }',
      // The improvement collector off: its notice follows a completed run and is not this section's.
      'runtime:', '  permission_mode: autonomous', '  improvement_collector_enabled: false',
      'initialization:', '  completed: []', `  skipped: [${skipped.join(', ')}]`, "  last_run: '2026-09-29T00:00:00.000Z'", '',
    ].join('\n'));
    // PD-WORKSPACE-011 clause 6: background setup starts at the open only in a folder that holds a Git repository.
    holdRepository(root);
    return root;
  };
  const PROMPT = 'a run that ends while its window shows another session';
  const holder = folder('atlas-billing', ['code-intelligence-setup']);
  const other = folder('other-project', ['code-intelligence-setup', 'verification-fail']);
  // A real project folder now (PD-WORKSPACE-005 revision 3): the press opens it in an added window. It owes the failing task too.
  const closed = folder('closed-project', ['code-intelligence-setup']);
  const launched = await startApp({
    root: join(base, 'app'), workspace: other, timeoutMs: 90_000,
    extra: {
      // The capture seams are installed only while capturing; the capture's own end is put past the proof's, which quits first.
      ROTARIS_INIT_TEST_TASK: 'fail', ROTARIS_CAPTURE_PROJECT_FOLDER: holder, ROTARIS_CAPTURE_PNG: join(output, 'project-init.png'), ROTARIS_CAPTURE_AFTER_MS: '170000',
      // The focus leg's run holds its one model call 6 s, long enough to release it from its window before it ends.
      ROTARIS_SCRIPT: 'wait:6000,answer',
      // The notice of a folder no window holds: published through the REAL store once the first press is done.
      ROTARIS_CAPTURE_NOTICES: [
        `${JSON.stringify({ op: 'report', severity: 'error', title: 'Project setup did not finish: closed-project', message: 'Rotaris could not finish setting this workspace up for code search.', persistent: true, project: closed, action: { label: 'Try again', action: { kind: 'open-project-init', workspace: closed } } })}@15000`,
      ].join(';;'),
    },
  });
  const d = launched.driver;
  const trail = [];
  const step = async (what, promise) => { const t0 = Date.now(); try { const v = await promise; trail.push({ what, ms: Date.now() - t0 }); return v; } catch (cause) { trail.push({ what, ms: Date.now() - t0, error: String(cause) }); throw cause; } };
  // "On screen" is the VIEW's text: since PD-SHELL-016 the sidebar lists every session by its first prompt and the title bar names
  // the followed one, so the shell's whole text holds a released run's prompt by design (2026-11-14). The same holds for `onScreen` below.
  const onScreenIn = async (which, text) => { await d.useWindow(which); return await d.eval(`document.querySelector('.app-shell main.view')?.innerText.includes(${JSON.stringify(text)}) === true`); };
  const listedIn = async (which, title) => { await d.useWindow(which); return await noticeNow(d, title); };
  let value = null;
  let failure = null;
  try {
    await step('the first window', d.waitFor('.nav-item', { timeoutMs: 30_000 }));
    // The second window, on the project that owes the failing task, added last and so the active one.
    await step('the second window', d.command({ kind: 'workspace.choose', newWindow: true }));
    await step('two main windows', until(() => d.windows(), (w) => w.windows.length === 2 && String(w.windows[0]?.workspace ?? '').endsWith('atlas-billing'), { timeoutMs: 30_000, what: 'the holding window added' }));
    const banner = await step('the project-setup notice in the holding window', until(() => listedIn('atlas-billing', 'Project setup did not finish: atlas-billing'), (n) => n?.title !== undefined, { timeoutMs: 45_000, what: 'the background setup notice' }));
    const there = await step('the first window\'s list', listedIn('other-project', 'Project setup did not finish: atlas-billing'));
    // An unsaved edit in another Settings category of the holding window (REQ-CONFIG-287: Settings-to-Settings is free).
    await d.useWindow('atlas-billing');
    await step('Settings in the holding window', d.click('.nav-item', { text: 'Settings' }));
    await step('Instructions', d.click('.settings__categories .nav-list__item', { text: 'Instructions' }));
    await step('the instruction switch', d.click('[data-testid="instruction-toggle"][data-id="workspace:AGENTS.md"]'));
    const dirty = await step('the unsaved edit', until(() => d.eval(`document.querySelector('.save-bar__status')?.textContent ?? null`), (v) => v === 'Unsaved changes', { timeoutMs: 10_000, what: 'the save bar reporting the edit' }));
    await step('Try again in the holding window', pressNoticeAction(d, banner));
    const surfaced = await step('the holding window surfaced', until(() => d.windows(), (w) => String(w.windows[0]?.workspace ?? '').endsWith('atlas-billing'), { timeoutMs: 10_000, what: 'the holding window focused' }));
    await d.useWindow('atlas-billing');
    const project = await step('Settings › Project in the holding window', until(() => d.eval(`({ view: document.querySelector('main.view')?.getAttribute('aria-label') ?? null, category: document.querySelector('.settings__body')?.getAttribute('aria-label') ?? null, card: document.querySelector('[data-project-init]')?.getAttribute('data-init-state') ?? null, retry: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Retry initialization'), save: document.querySelector('.save-bar__status')?.textContent ?? null })`), (v) => v?.view === 'Settings' && v?.category === 'Initialization' && v?.card !== null, { timeoutMs: 10_000, what: 'Settings › Project' }));
    await d.useWindow('other-project');
    const stayed = await d.eval(`document.querySelector('main.view')?.getAttribute('aria-label') ?? null`);
    // The notice of a project no window holds: one toast, in the last active window, the one just pressed in.
    const TOASTS = `[...document.querySelectorAll('[data-testid="acknowledgement"]')].map((t) => ({ text: t.textContent, action: t.querySelector('[data-testid="acknowledgement-action"]')?.textContent ?? null }))`;
    const toastsIn = async (which) => { await d.useWindow(which); return (await d.eval(TOASTS)).filter((t) => t.text.includes('closed-project')); };
    const closedToast = await step('the closed project\'s toast', until(async () => [...(await toastsIn('atlas-billing')), ...(await toastsIn('other-project'))], (t) => Array.isArray(t) && t.length > 0, { timeoutMs: 60_000, what: 'the closed project\'s toast' }));
    const closedListed = [await listedIn('atlas-billing', /closed-project/), await listedIn('other-project', /closed-project/)];
    await d.useWindow('other-project');
    if ((await toastsIn('other-project')).length === 0) await d.useWindow('atlas-billing');
    await step('Open project', d.click('[data-testid="acknowledgement-action"]', { text: 'Open project' }));
    // PD-WORKSPACE-005 revision 3: a third main window, added for the closed project, shows its Settings › Project.
    const after = await step('a third window, on the closed project', until(() => d.windows(), (w) => w.windows.length === 3 && w.windows.some((x) => String(x.workspace).endsWith('closed-project')), { timeoutMs: 30_000, what: 'a window added for the closed project' }));
    const told = [...(await toastsIn('atlas-billing')), ...(await toastsIn('other-project'))];
    await d.useWindow('closed-project');
    await step('the added window', d.waitFor('[data-testid="notification-bell"]', { timeoutMs: 30_000 }));
    const waiting = await step('the entry waiting there', until(() => listedIn('closed-project', 'Project setup did not finish: closed-project'), (n) => n?.title !== undefined, { timeoutMs: 15_000, what: 'the waiting entry' }));
    await step('Try again in the added window', pressNoticeAction(d, waiting));
    const addedProject = await step('Settings › Project in the added window', until(() => d.eval(`({ view: document.querySelector('main.view')?.getAttribute('aria-label') ?? null, category: document.querySelector('.settings__body')?.getAttribute('aria-label') ?? null, card: document.querySelector('[data-project-init]')?.getAttribute('data-init-state') ?? null, retry: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Retry initialization') })`), (v) => v?.view === 'Settings' && v?.category === 'Initialization' && v?.retry === true, { timeoutMs: 45_000, what: 'Settings › Project with "Retry initialization" in the added window' }));
    // The edit was the proof's, and an unsaved one would hold the quit at the unsaved-settings guard: it is discarded.
    await d.useWindow('atlas-billing');
    await step('Discard the edit', d.click('.save-bar .btn-secondary', { text: 'Discard' }));
    await step('the form clean again', until(() => d.eval(`document.querySelector('.save-bar__status')?.textContent ?? null`), (v) => v === 'All changes saved', { timeoutMs: 10_000, what: 'the save bar clean' }));
    // PD-SHELL-001 revision 3: a run of the holding window, released there, ends while no window shows it.
    await step('Workspace in the holding window', d.chord('Ctrl+1'));
    await step('the composer', d.waitFor('.composer__input'));
    await step('Ctrl+L', d.chord('Ctrl+L'));
    await step('the caret', until(() => d.eval(`document.activeElement?.classList.contains('composer__input') === true`), (v) => v === true, { what: 'the composer holding focus' }));
    await step('the prompt', d.type(PROMPT, { enter: true }));
    await step('the run on screen', until(() => onScreenIn('atlas-billing', PROMPT), (v) => v === true, { timeoutMs: 20_000, what: 'the prompt on screen' }));
    await d.useWindow('atlas-billing');
    await step('Ctrl+2', d.chord('Ctrl+2'));
    await step('New session', d.click('button', { text: 'New session' }));
    await step('the holding window released it', until(() => onScreenIn('atlas-billing', PROMPT), (v) => v === false, { timeoutMs: 10_000, what: 'the released run off screen' }));
    const ending = await step('the ending notice in the holding window', until(() => listedIn('atlas-billing', /^Session \S+ completed$/), (n) => n?.title !== undefined, { timeoutMs: 60_000, what: "REQ-NOTIFY-031's notice in the holding window" }));
    const endingElsewhere = await listedIn('other-project', /^Session \S+ completed$/);
    await d.useWindow('atlas-billing');
    await step('Open the session', pressNoticeAction(d, ending));
    const followed = await step('the holding window follows the session', until(() => onScreenIn('atlas-billing', PROMPT), (v) => v === true, { timeoutMs: 20_000, what: 'the session on screen in the holding window' }));
    const firstStill = await onScreenIn('other-project', PROMPT);
    const windowsAtEnd = await d.windows();
    value = { ending, endingElsewhere, followed, firstStill, windowsAtEnd: windowsAtEnd.windows.map((w) => w.workspace), banner, dirty, there, surfaced: surfaced.windows.map((w) => w.workspace), project, stayed, closedToast, closedListed, waiting, told, addedProject, windowsAfter: after.windows.map((w) => w.workspace) };
  } catch (cause) {
    failure = cause;
  }
  const stopped = await stopApp(launched, { screenshot: join(output, 'project-init.closing.png') });
  const log = existsSync(launched.logFile) ? readFileSync(launched.logFile, 'utf8') : '';
  writeFileSync(join(output, 'project-init.log'), log);
  writeFileSync(join(output, 'project-init.steps.json'), `${JSON.stringify(trail, null, 2)}\n`);
  if (failure) throw new Error(`project-init: ${failure.message} (see project-init.log, project-init.steps.json)`);
  expect(!stopped.overran, 'project-init: the app did not stop within its bound');
  expect(value.banner.action === 'Try again' && value.banner.actionKind === 'open-project-init', `the background setup's notice offers ${JSON.stringify(value.banner)} (PD-WORKSPACE-005 revision 2, REQ-WORKSPACE-103)`);
  expect(value.there === null, `another project's window lists the notice: ${JSON.stringify(value.there)} (PD-NOTIFY-002 clause 4)`);
  const holderId = (log.match(/main window (\d+) loaded for .*atlas-billing/) ?? [])[1];
  expect(holderId !== undefined && new RegExp(`project-setup action for .*atlas-billing: surfaced window ${holderId} and opened`).test(log), `main did not surface the holding window (${holderId ?? 'not found'})`);
  expect(value.project.view === 'Settings' && value.project.category === 'Initialization', `the holding window shows ${JSON.stringify(value.project)}, not Settings › Project`);
  expect(value.project.retry === true, `Settings › Project offers no "Retry initialization": ${JSON.stringify(value.project)}`);
  expect(value.project.save === 'Unsaved changes', `opening Settings › Project lost the unsaved Instructions edit: the save bar reads ${JSON.stringify(value.project.save)}`);
  expect(value.stayed !== 'Settings', 'the window of the other project opened Settings; only the holding window should');
  expect(value.surfaced[0]?.endsWith('atlas-billing'), `the holding window is not the focused one after the press: ${JSON.stringify(value.surfaced)}`);
  expect(/project-setup action for .*atlas-billing: surfaced window \d+ and opened Settings › Project there/.test(log), 'main did not log the surfacing');
  expect(!/notice action "open-project-init" has no target/.test(log), 'the renderer still reports the action without a target');
  // Clause 5: one toast, naming the project and offering to open it; listed nowhere until a window holds the project.
  expect(value.closedToast.length === 1 && value.closedToast[0].action === 'Open project', `the toast of a project no window holds: ${JSON.stringify(value.closedToast)}`);
  expect(value.closedListed.every((n) => n === null), `a window lists a notice of a project it does not hold: ${JSON.stringify(value.closedListed)}`);
  expect(value.waiting.isNew && value.waiting.open && value.waiting.action === 'Try again', `the entry did not wait unread: ${JSON.stringify(value.waiting)}`);
  expect(value.windowsAfter.length === 3 && value.windowsAfter.some((w) => w.endsWith('closed-project')), `no window was added for the closed project: ${JSON.stringify(value.windowsAfter)}`);
  expect(value.addedProject.view === 'Settings' && value.addedProject.category === 'Initialization' && value.addedProject.retry === true, `the added window shows ${JSON.stringify(value.addedProject)}, not Settings › Project with "Retry initialization"`);
  expect(value.told.length === 0, `the toast outlived the window opened for its project: ${JSON.stringify(value.told)} (PD-NOTIFY-002 clause 5)`);
  expect(/project-setup action for .*closed-project: surfaced window \d+ and opened Settings › Project there/.test(log), 'main did not log the closed project\'s "Try again"');
  // PD-SHELL-001 revision 3 (OQ-292): the press reached the holding window, which follows the session; nothing was refused.
  expect(value.ending.actionKind === 'focus-session' && value.ending.action === 'Open the session', `the ending notice offers ${JSON.stringify(value.ending)}`);
  expect(value.endingElsewhere === null, `another project's window lists the ending: ${JSON.stringify(value.endingElsewhere)}`);
  const endedId = (value.ending.title.match(/^Session (\S+) completed$/) ?? [])[1];
  expect(new RegExp(`notice action "focus-session" for ${endedId}: surfaced window ${holderId} for .*atlas-billing; the focus was sent`).test(log), `main did not log the press reaching the holding window ${holderId}`);
  expect(value.followed === true, 'the holding window does not show the session after the press');
  expect(value.firstStill === false, 'the window of the other project loaded the session');
  expect(value.windowsAtEnd.length === value.windowsAfter.length, `the press added or closed a window: ${JSON.stringify([value.windowsAfter, value.windowsAtEnd])}`);
  expect(!/notice #\d+ error "The session could not be loaded"/.test(log), 'the focus-session press raised "The session could not be loaded"');
  expect(!/not dispatched in window/.test(log), 'the withdrawn silence still logged a press as not dispatched');
  results.projectInit = value;
}

// ─────────────────────────────────────────────────────────────────────────────
// 6d. An entry waits for its project (PD-NOTIFY-002 clause 4, PD-SHELL-001 revision 3). Window A runs a session and releases it
// with "New session"; window B stands on another project. The run ends, and REQ-NOTIFY-031's notice is listed in A alone. A then
// switches to a third project (REQ-SHELL-017's replacement: no run is active by then), and no window lists it. The project is
// opened again in a new window, built long after the publication: its bell lists the entry, and "Open the session" follows the
// session there.
if (want('6d')) {
  const base = join(output, 'focus-reach');
  const folder = (name) => {
    const root = join(base, name);
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    writeFileSync(join(root, 'README.md'), `# notice proof, ${name}\n`);
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), [
      '# scratch configuration written by the proof script',
      'models:', '  scripted: { provider: scripted, model_id: scripted }',
      'small_model: scripted', 'medium_model: scripted', 'large_model: scripted',
      'mcp_servers:', '  code_intelligence: { enabled: false }',
      'runtime:', '  permission_mode: autonomous', '  improvement_collector_enabled: false',
      ...SETUP_ANSWERED, '',
    ].join('\n'));
    return root;
  };
  const alpha = folder('reach-alpha');
  const beta = folder('reach-beta');
  const gamma = folder('reach-gamma');
  const PROMPT = 'a run whose window switched away before its notice was pressed';
  const launched = await startApp({
    root: join(base, 'app'), workspace: alpha, timeoutMs: 90_000,
    extra: { ROTARIS_SCRIPT: 'wait:6000,answer', ROTARIS_CAPTURE_PROJECT_FOLDER: `${beta};;${gamma};;${alpha}`, ROTARIS_CAPTURE_PNG: join(output, 'focus-reach.png'), ROTARIS_CAPTURE_AFTER_MS: '170000' },
  });
  const d = launched.driver;
  const trail = [];
  const step = async (what, promise) => { const t0 = Date.now(); try { const v = await promise; trail.push({ what, ms: Date.now() - t0 }); return v; } catch (cause) { trail.push({ what, ms: Date.now() - t0, error: String(cause) }); throw cause; } };
  const onScreenIn = async (which, text) => { await d.useWindow(which); return await d.eval(`document.querySelector('.app-shell main.view')?.innerText.includes(${JSON.stringify(text)}) === true`); };
  const listedIn = async (which, title) => { await d.useWindow(which); return await noticeNow(d, title); };
  let value = null;
  let failure = null;
  try {
    await step('the first window', d.waitFor('.nav-item', { timeoutMs: 30_000 }));
    // B, added before the run ends, so the notice is published while it exists.
    await step('window B', d.command({ kind: 'workspace.choose', newWindow: true }));
    await step('two main windows', until(() => d.windows(), (w) => w.windows.length === 2, { timeoutMs: 30_000, what: 'window B added' }));
    // The run in A, released there by "New session" while its scripted call waits.
    await d.useWindow('reach-alpha');
    await step('Workspace in A', d.chord('Ctrl+1'));
    await step('the composer', d.waitFor('.composer__input'));
    await step('Ctrl+L', d.chord('Ctrl+L'));
    await step('the caret', until(() => d.eval(`document.activeElement?.classList.contains('composer__input') === true`), (v) => v === true, { what: 'the composer holding focus' }));
    await step('the prompt', d.type(PROMPT, { enter: true }));
    await step('the run on screen', until(() => onScreenIn('reach-alpha', PROMPT), (v) => v === true, { timeoutMs: 20_000, what: 'the prompt on screen' }));
    await d.useWindow('reach-alpha');
    await step('Ctrl+2', d.chord('Ctrl+2'));
    await step('New session', d.click('button', { text: 'New session' }));
    await step('A released it', until(() => onScreenIn('reach-alpha', PROMPT), (v) => v === false, { timeoutMs: 10_000, what: 'the released run off screen' }));
    const ending = await step('the ending notice in A', until(() => listedIn('reach-alpha', /^Session \S+ completed$/), (n) => n?.title !== undefined, { timeoutMs: 60_000, what: "REQ-NOTIFY-031's notice in window A" }));
    const inB = await listedIn('reach-beta', ending.title);
    // A switches to the third project: the replacement route, no run active any more.
    await d.useWindow('reach-alpha');
    await step('A switches to gamma', d.command({ kind: 'workspace.choose', newWindow: false }));
    const switched = await step('no window holds alpha', until(() => d.windows(), (w) => w.windows.length === 2 && w.windows.every((x) => !String(x.workspace).endsWith('reach-alpha')) && w.windows.some((x) => String(x.workspace).endsWith('reach-gamma')), { timeoutMs: 30_000, what: 'A replaced by gamma' }));
    await d.useWindow('reach-gamma');
    await step('the gamma window', d.waitFor('[data-testid="notification-bell"]', { timeoutMs: 30_000 }));
    const afterSwitch = [await listedIn('reach-beta', ending.title), await listedIn('reach-gamma', ending.title)];
    await step('alpha opened again', d.command({ kind: 'workspace.choose', newWindow: true }));
    const added = await step('a window added for alpha', until(() => d.windows(), (w) => w.windows.length === 3 && w.windows.some((x) => String(x.workspace).endsWith('reach-alpha')), { timeoutMs: 30_000, what: 'a window added for alpha' }));
    await d.useWindow('reach-alpha');
    await step('the alpha window', d.waitFor('[data-testid="notification-bell"]', { timeoutMs: 30_000 }));
    const lateNotice = await step('the notice in the window built after it', until(() => listedIn('reach-alpha', ending.title), (n) => n?.title === ending.title, { timeoutMs: 15_000, what: 'the entry in the window built after its publication' }));
    await step('Open the session', pressNoticeAction(d, lateNotice));
    const followed = await step('the added window follows the session', until(() => onScreenIn('reach-alpha', PROMPT), (v) => v === true, { timeoutMs: 30_000, what: 'the session on screen in the added window' }));
    const bStill = await onScreenIn('reach-beta', PROMPT);
    const gammaStill = await onScreenIn('reach-gamma', PROMPT);
    value = { ending, inB, afterSwitch, lateNotice, switched: switched.windows.map((w) => w.workspace), added: added.windows.map((w) => w.workspace), followed, bStill, gammaStill };
  } catch (cause) {
    failure = cause;
  }
  const stopped = await stopApp(launched, { screenshot: join(output, 'focus-reach.closing.png') });
  const log = existsSync(launched.logFile) ? readFileSync(launched.logFile, 'utf8') : '';
  writeFileSync(join(output, 'focus-reach.log'), log);
  writeFileSync(join(output, 'focus-reach.steps.json'), `${JSON.stringify(trail, null, 2)}\n`);
  if (failure) throw new Error(`focus-reach: ${failure.message} (see focus-reach.log, focus-reach.steps.json)`);
  expect(!stopped.overran, 'focus-reach: the app did not stop within its bound');
  expect(value.ending.actionKind === 'focus-session' && value.ending.action === 'Open the session', `the ending notice offers ${JSON.stringify(value.ending)}`);
  expect(value.inB === null && value.afterSwitch.every((n) => n === null), `a window of another project lists the ending: ${JSON.stringify([value.inB, value.afterSwitch])} (PD-NOTIFY-002 clause 4)`);
  expect(value.lateNotice.id === value.ending.id && value.lateNotice.actionKind === 'focus-session', `the window built after the publication lists ${JSON.stringify(value.lateNotice)}`);
  const endedId = (value.ending.title.match(/^Session (\S+) completed$/) ?? [])[1];
  expect(new RegExp(`notice action "focus-session" for ${endedId}: surfaced window \\d+ for .*reach-alpha; the focus was (sent|held)`).test(log), 'main did not log the press reaching the alpha window');
  expect(value.followed === true, 'the added window does not show the session');
  expect(value.bStill === false && value.gammaStill === false, `a window other than the added one loaded the session: ${JSON.stringify([value.bStill, value.gammaStill])}`);
  expect(!/workspace open declined|ended by the unsaved-settings guard/.test(log.slice(log.lastIndexOf('notice action "focus-session"'))), 'a REQ-SHELL-021 gate ran on the notice action');
  expect(!/notice #\d+ error "The session could not be loaded"/.test(log), 'the focus-session press raised "The session could not be loaded"');
  results.focusReach = value;
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. REQ-NOTIFY-045 (OQ-178): the retry action reaches its target. A run fails at its first model call (a 401, which no
// recovery retries), so the session's last submitted prompt is the one that failed and the composer, submitted, is empty.
// No failure notice in this build carries the retry as its one action (OQ-178's reading, confirmed 2026-10-06 by R-071: each failure class names
// another), so the proof publishes one carrying it through the REAL store, scoped to the failed session, and clicks it:
// the window resubmits the last submitted prompt to the session it follows, and a second run of that session starts on
// it. (Its outcome is the double's: a new iteration's root starts the script again, so it meets the same 401; what is
// measured is that the retry reached its target.) Before the repair of
// `docs/archive/defects/the-retry-run-notice-action-has-no-target.md` the window logged "has no target" and nothing ran.
const s5 = scenario('retry-action');
if (want('7')) {
  const step = (at, obj) => `${JSON.stringify(obj)}@${at}`;
  const PROMPT = 'the prompt that failed once';
  const r = await launch('retry-action', s5, {
    ROTARIS_SCRIPT: 'fail:401',
    ROTARIS_CAPTURE_PROMPT: PROMPT,
    ROTARIS_CAPTURE_NOTICES: step(6000, { op: 'report', severity: 'error', title: 'The run failed', message: 'Retry the failed run.', persistent: true, action: { label: 'Retry', action: { kind: 'retry-run' } } }),
    ROTARIS_CAPTURE_EVAL_AT: `${READ_NOTICES}@6600`,
    ROTARIS_CAPTURE_CLICKS: pressSteps('Retry', 7000),
    ROTARIS_CAPTURE_AFTER_MS: '14000',
  });
  const retry = noticesAt(r.log, 6600).find((n) => n.action === 'Retry') ?? null;
  expect(retry?.title === 'The run failed' && retry.actionKind === 'retry-run', `the notices offer ${JSON.stringify(noticesAt(r.log, 6600).map((n) => [n.title, n.actionKind]))}`);
  expect(/capture: clicked "Retry"/.test(r.log), 'the retry action was not clicked — see retry-action.log');
  expect(!/notice action "retry-run" has no target/.test(r.log), 'the window still dispatches retry-run nowhere');
  const db = open(s5);
  const sessions = db.prepare('SELECT session_id, execution_status, iterations_completed FROM sessions ORDER BY created_at').all();
  const users = sessions.length === 1 ? db.prepare("SELECT body FROM transcript_rows WHERE session_id = ? AND kind = 'user' ORDER BY row_index").all(sessions[0].session_id).map((row) => row.body) : [];
  db.close();
  expect(sessions.length === 1, `the retry went to ${sessions.length} sessions, not the one that failed (REQ-NOTIFY-030)`);
  expect(users.length === 2 && users.every((b) => b === PROMPT), `the session's submitted prompts: ${JSON.stringify(users)} — the retry did not resubmit the last one (REQ-NOTIFY-045)`);
  // The retried run is a second run of the same session: a second iteration, and an orchestrator call after the click.
  expect(sessions[0].iterations_completed === 2, `the retry started no second run of the session: ${JSON.stringify(sessions[0])}`);
  const afterClick = r.log.slice(r.log.indexOf('capture: clicked "Retry"'));
  expect(/scripted model call: [^\n]* \(orchestrator\)/.test(afterClick), 'no model call followed the retry');
  expect((r.log.match(/run [0-9a-f-]+ ended /g) ?? []).length === 2, `the session did not run twice: ${(r.log.match(/run [0-9a-f-]+ ended [^\n]*/g) ?? []).join(' | ')}`);
  results.retryAction = {
    notice: retry, submittedPrompts: users,
    session: sessions[0], png: join(output, 'retry-action.png'), elapsedMs: r.elapsedMs,
  };
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// 7b. REQ-NOTIFY-045 with REQ-SESSION-192 and REQ-CHAT-173: the retry resubmits the session's last prompt from the store,
// image included. A first launch fails a prompt at its first model call; between the launches the proof gives that
// prompt's row one stored PNG (the file under the session's directory, its digest on the row, as `persistAttachments`
// writes them) and appends more rows after it than the resident window holds, releasing the oldest pages as the writer
// does, so the prompt is no longer resident. The second launch reopens the session, and the retry action is clicked.
// Before the repair of `docs/archive/defects/the-retry-action-reads-the-last-prompt-from-the-resident-window.md` the
// window searched its replica, found no prompt and refused ("Nothing was retried"); before that of
// `docs/archive/defects/the-retry-action-resubmits-a-prompt-without-its-images.md` it re-sent the text alone.
const s6 = scenario('retry-image', { images: true });
if (want('7b')) {
  const step = (at, obj) => `${JSON.stringify(obj)}@${at}`;
  const PROMPT = 'the prompt that failed with its image';
  const RESIDENT_ROW_CAP = 5000;
  const PAGE = 50;
  const first = await launch('retry-image-first', s6, { ROTARIS_SCRIPT: 'fail:401', ROTARIS_CAPTURE_PROMPT: PROMPT, ROTARIS_CAPTURE_AFTER_MS: '9000' });
  expect(unexpectedRendererErrors(first.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(first.errors).join(' | ')}`);
  const dbPath = oneDatabase(s6.local);
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137]);
  const digest = createHash('sha256').update(png).digest('hex');
  let sid;
  {
    const db = new Database(dbPath);
    const sessions = db.prepare('SELECT session_id, execution_status FROM sessions').all();
    expect(sessions.length === 1 && sessions[0].execution_status === 'failed', `the first launch left ${JSON.stringify(sessions)}, not one failed session`);
    sid = sessions[0].session_id;
    const user = db.prepare("SELECT row_index FROM transcript_rows WHERE session_id = ? AND kind = 'user'").all(sid);
    expect(user.length === 1, `the first launch recorded ${user.length} prompts`);
    const rel = `attachments/${digest.slice(0, 16)}-shot.png`;
    mkdirSync(join(dirname(dbPath), 'sessions', sid, 'attachments'), { recursive: true });
    writeFileSync(join(dirname(dbPath), 'sessions', sid, rel), png);
    db.prepare('UPDATE transcript_rows SET attachments = ? WHERE session_id = ? AND row_index = ?').run(JSON.stringify([{ name: 'shot.png', mediaType: 'image/png', size: png.length, path: rel, digest }]), sid, user[0].row_index);
    const at = new Date().toISOString();
    const insert = db.prepare(`INSERT INTO transcript_rows (session_id, row_index, kind, settled, body, at, ts, page, attachments) VALUES (?, ?, 'agent', 1, ?, ?, ?, NULL, '[]')`);
    const release = db.prepare(`UPDATE transcript_rows SET page = ? WHERE rowid IN (SELECT rowid FROM transcript_rows WHERE session_id = ? AND page IS NULL ORDER BY row_index LIMIT ${PAGE})`);
    db.transaction(() => {
      let next = db.prepare('SELECT max(row_index) AS m FROM transcript_rows WHERE session_id = ?').get(sid).m + 1;
      for (let i = 0; i < RESIDENT_ROW_CAP + PAGE; i += 1, next += 1) insert.run(sid, next, `a later row ${i}`, at, at.slice(11, 19));
      while (db.prepare('SELECT count(*) AS c FROM transcript_rows WHERE session_id = ? AND page IS NULL').get(sid).c > RESIDENT_ROW_CAP) {
        release.run((db.prepare('SELECT max(page) AS m FROM transcript_rows WHERE session_id = ?').get(sid).m ?? -1) + 1, sid);
      }
    })();
    const prompt = db.prepare("SELECT page FROM transcript_rows WHERE session_id = ? AND kind = 'user'").get(sid);
    expect(prompt.page !== null, 'the planted rows did not release the prompt from the resident window');
    db.close();
  }
  const calls = join(output, 'retry-image-calls.jsonl');
  const r = await launch('retry-image', s6, {
    ROTARIS_CAPTURE_RESUME: sid,
    ROTARIS_CAPTURE_MODEL_REQUESTS: calls,
    ROTARIS_CAPTURE_NOTICES: step(9000, { op: 'report', severity: 'error', title: 'The run failed', message: 'Retry the failed run.', persistent: true, sessionId: sid, action: { label: 'Retry', action: { kind: 'retry-run' } } }),
    ROTARIS_CAPTURE_CLICKS: pressSteps('Retry', 10000),
    ROTARIS_CAPTURE_AFTER_MS: '18000',
  }, { timeout: 180_000 });
  expect(new RegExp(`capture: opened session "${sid}"`).test(r.log), 'the failed session was not reopened — see retry-image.log');
  expect(/capture: clicked "Retry"/.test(r.log), 'the retry action was not clicked — see retry-image.log');
  expect(!/Nothing was retried/.test(r.log), 'the retry was refused — the window still looks for the prompt in its resident window');
  const db = open(s6);
  const session = db.prepare('SELECT session_id, execution_status, iterations_completed FROM sessions WHERE session_id = ?').get(sid);
  const users = db.prepare("SELECT row_index, body, page, attachments FROM transcript_rows WHERE session_id = ? AND kind = 'user' ORDER BY row_index").all(sid);
  db.close();
  expect(users.length === 2 && users.every((u) => u.body === PROMPT), `the session's submitted prompts: ${JSON.stringify(users.map((u) => u.body))} — the retry did not resubmit the released prompt (REQ-NOTIFY-045, REQ-SESSION-192)`);
  const resent = JSON.parse(users[1].attachments);
  expect(resent.length === 1 && resent[0].digest === digest && resent[0].name === 'shot.png', `the retried prompt's row carries ${users[1].attachments}, not the image it was sent with (REQ-CHAT-173)`);
  expect(session.iterations_completed === 2, `the retry started no second run of the session: ${JSON.stringify(session)}`);
  const sent = existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const withImage = sent.filter((c) => c.who === 'orchestrator' && c.images.includes(digest));
  expect(withImage.length >= 1, `no model call after the retry carried the image: ${JSON.stringify(sent.map((c) => [c.who, c.images]))}`);
  results.retryImage = {
    releasedPromptPage: users[0].page, promptRowIndex: users[0].row_index, retriedRowIndex: users[1].row_index,
    digest, retriedDigest: resent[0].digest, modelCallsWithImage: withImage.length, session, png: join(output, 'retry-image.png'), elapsedMs: r.elapsedMs,
  };
  expect(unexpectedRendererErrors(r.errors).length === 0, `renderer errors: ${unexpectedRendererErrors(r.errors).join(' | ')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. REQ-NOTIFY-031 / REQ-MONITOR-202: a run that completes while its session is not the one on screen raises the notice
// naming it. Before the repair of `docs/archive/defects/a-background-runs-non-failure-ending-raises-its-summary-not-a-notice-naming-the-session.md`
// the ending raised the run's summary ("The run completed.") whatever the focus, and after "New session" main still
// counted the released session as the one on screen (`session.release`).
// The improvement collector off: its own notice follows a completed run and is not this scenario's.
const s7 = scenario('background-ending', { runtime: ['  improvement_collector_enabled: false'] });
if (want('8')) {
  const PROMPT = 'a run that finishes in the background';
  const started = Date.now();
  const launched = await startApp({ root: s7.root, workspace: s7.workspace, timeoutMs: 60_000, extra: { ROTARIS_SCRIPT: 'wait:6000,answer' } });
  const d = launched.driver;
  const trail = [];
  const step = async (label, pending) => { const at = Date.now() - started; const value = await pending; trail.push({ at, label }); return value; };
  const onScreen = (text) => d.eval(`document.querySelector('.app-shell main.view')?.innerText.includes(${JSON.stringify(text)}) === true`);
  let failure = null;
  let value = null;
  try {
    await step('the shell', d.waitFor('.app-shell', { timeoutMs: 60_000 }));
    await step('Ctrl+1', d.chord('Ctrl+1'));
    await step('the composer', d.waitFor('.composer__input'));
    await step('Ctrl+L', d.chord('Ctrl+L'));
    await step('the caret', until(() => d.eval(`document.activeElement?.classList.contains('composer__input') === true`), (v) => v === true, { what: 'the composer holding focus' }));
    await step('the prompt', d.type(PROMPT, { enter: true }));
    await step('the run on screen', until(() => onScreen(PROMPT), (v) => v === true, { timeoutMs: 20_000, what: 'the prompt on screen' }));
    // "New session" from the Overview, pressed while the run holds its scripted 6 s wait: the window follows nothing now.
    await step('Ctrl+2', d.chord('Ctrl+2'));
    await step('New session', d.click('button', { text: 'New session' }));
    const released = await step('the window released it', until(() => onScreen(PROMPT), (v) => v === false, { timeoutMs: 10_000, what: 'the released run off screen' }));
    const notice = await step('the notice naming the session', until(() => noticeNow(d, /^Session \S+ completed$/), (n) => n?.title !== undefined, { timeoutMs: 60_000, what: "REQ-NOTIFY-031's notice" }));
    const stillReleased = await step('the window did not move', onScreen(PROMPT));
    await step('the notice picture', d.screenshot(join(output, 'background-ending.png')));
    await step('Open the session', pressNoticeAction(d, notice));
    const focused = await step('the finished session on screen', until(() => onScreen(PROMPT), (v) => v === true, { timeoutMs: 20_000, what: 'the finished session focused' }));
    await step('the focused picture', d.screenshot(join(output, 'background-ending-focused.png')));
    value = { released, notice, stillReleased, focused };
  } catch (cause) {
    failure = cause;
  }
  const stopped = await stopApp(launched, { screenshot: join(output, 'background-ending.closing.png') });
  const log = existsSync(launched.logFile) ? readFileSync(launched.logFile, 'utf8') : '';
  writeFileSync(join(output, 'background-ending.log'), log);
  writeFileSync(join(output, 'background-ending.steps.json'), `${JSON.stringify(trail, null, 2)}\n`);
  if (failure) throw new Error(`background-ending: ${failure.message} (see background-ending.log, background-ending.steps.json)`);
  expect(!stopped.overran, 'background-ending: the app did not stop within its bound');
  expect(!backgroundSetupStarted(log), 'background-ending: a background setup started, so its notice may be listed');
  const db = open(s7);
  const session = db.prepare('SELECT session_id, execution_status FROM sessions ORDER BY created_at').all();
  db.close();
  expect(session.length === 1 && session[0].execution_status === 'completed', `the released run: ${JSON.stringify(session)}`);
  const sid = session[0].session_id;
  const p = value.notice;
  expect(p.title === `Session ${sid} completed` && p.severity === 'success', `the notice names ${JSON.stringify(p.title)} at ${p.severity}, not the session and its state at success (REQ-NOTIFY-031)`);
  expect(p.message === 'The session on screen is unaffected. Open the finished session to review it.', `the notice's body: ${JSON.stringify(p.message)}`);
  expect(p.action === 'Open the session' && p.actionKind === 'focus-session', `the notice's action: ${JSON.stringify([p.action, p.actionKind])}`);
  expect(value.stillReleased === false, 'publishing the notice moved the window onto the finished session (REQ-NOTIFY-031)');
  expect(/session \S+ is not focused; REQ-NOTIFY-031's notice is raised/.test(log), 'main did not log the unfocused ending');
  results.backgroundEnding = { sessionId: sid, notice: p, windowMovedByNotice: value.stillReleased, focusedByAction: value.focused, png: join(output, 'background-ending.png'), focusedPng: join(output, 'background-ending-focused.png'), elapsedMs: Date.now() - started };
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. REQ-NOTIFY-093 with REQ-NOTIFY-030/031: a run that ends on a provider limit while its session is not on screen raises
// REQ-NOTIFY-031's notice naming it, and REQ-NOTIFY-063's notice with its model-settings action arrives with the focus.
// Before the repair of `docs/archive/defects/a-background-run-ended-on-a-provider-limit-loses-its-quota-notice.md` nothing
// was held for the focus, so the limit reached the user only as a plain ending.
const s9 = scenario('background-quota', { runtime: ['  improvement_collector_enabled: false'] });
if (want('9')) {
  const PROMPT = 'a run that parks on a provider limit';
  const started = Date.now();
  // `fail:quota` with no same-tier candidate: the provider is marked exhausted and the wait never resumes on its own.
  const launched = await startApp({ root: s9.root, workspace: s9.workspace, timeoutMs: 60_000, extra: { ROTARIS_SCRIPT: 'fail:quota,answer' } });
  const d = launched.driver;
  const trail = [];
  const step = async (label, pending) => { const at = Date.now() - started; const value = await pending; trail.push({ at, label }); return value; };
  const onScreen = (text) => d.eval(`document.querySelector('.app-shell main.view')?.innerText.includes(${JSON.stringify(text)}) === true`);
  const sessionRow = () => { const db = open(s9); try { return db.prepare('SELECT session_id, execution_status FROM sessions ORDER BY created_at').all(); } finally { db.close(); } };
  let failure = null;
  let value = null;
  try {
    await step('the shell', d.waitFor('.app-shell', { timeoutMs: 60_000 }));
    await step('Ctrl+1', d.chord('Ctrl+1'));
    await step('the composer', d.waitFor('.composer__input'));
    await step('Ctrl+L', d.chord('Ctrl+L'));
    await step('the caret', until(() => d.eval(`document.activeElement?.classList.contains('composer__input') === true`), (v) => v === true, { what: 'the composer holding focus' }));
    await step('the prompt', d.type(PROMPT, { enter: true }));
    await step('the wait header', d.waitFor('.wait-header', { timeoutMs: 60_000 }));
    const rows = await step('the session recorded', until(() => sessionRow(), (r) => r.length === 1, { timeoutMs: 10_000, what: 'the parked session in the store' }));
    const sid = rows[0].session_id;
    await step('Ctrl+2', d.chord('Ctrl+2'));
    // Under load the Overview can take longer than the click's default to be actionable
    // (a verifier saw it at load 4.58); the bound is the wait for it, not a timing claim.
    await step('New session', d.click('button', { text: 'New session', timeoutMs: 60_000 }));
    const released = await step('the window released it', until(() => onScreen(PROMPT), (v) => v === false, { timeoutMs: 10_000, what: 'the parked run off screen' }));
    const cancel = await step('the parked run stopped from the background', d.eval(`window.rotaris.command({ kind: 'session.control', request: { op: 'cancel', sessionId: ${JSON.stringify(sid)}, args: { force: false } } })`));
    const ending = await step('the notice naming the session', until(() => noticeNow(d, new RegExp(`^Session ${sid} `)), (n) => n?.title !== undefined, { timeoutMs: 60_000, what: "REQ-NOTIFY-031's notice" }));
    const stillReleased = await step('the window did not move', onScreen(PROMPT));
    await step('the notice picture', d.screenshot(join(output, 'background-quota.png')));
    await step('Open the session', pressNoticeAction(d, ending));
    const focused = await step('the parked session on screen', until(() => onScreen(PROMPT), (v) => v === true, { timeoutMs: 20_000, what: 'the stopped session focused' }));
    const quota = await step("REQ-NOTIFY-063's notice", until(() => noticeNow(d, 'The provider limit was reached; the session is preserved'), (n) => n?.title !== undefined, { timeoutMs: 20_000, what: "REQ-NOTIFY-063's notice with the focus" }));
    await step('the focused picture', d.screenshot(join(output, 'background-quota-focused.png')));
    await step('Open Models settings', pressNoticeAction(d, quota));
    const settings = await step('the model settings', until(() => d.eval(`document.querySelector('main.view')?.getAttribute('aria-label') ?? null`), (v) => v === 'Settings', { timeoutMs: 10_000, what: 'the Settings view' }));
    value = { sid, released, cancel, ending, stillReleased, focused, quota, settings };
  } catch (cause) {
    failure = cause;
  }
  const stopped = await stopApp(launched, { screenshot: join(output, 'background-quota.closing.png') });
  const log = existsSync(launched.logFile) ? readFileSync(launched.logFile, 'utf8') : '';
  writeFileSync(join(output, 'background-quota.log'), log);
  writeFileSync(join(output, 'background-quota.steps.json'), `${JSON.stringify(trail, null, 2)}\n`);
  if (failure) throw new Error(`background-quota: ${failure.message} (see background-quota.log, background-quota.steps.json)`);
  expect(!stopped.overran, 'background-quota: the app did not stop within its bound');
  expect(!backgroundSetupStarted(log), 'background-quota: a background setup started, so its notice may be listed');
  const db = open(s9);
  const sessions = db.prepare('SELECT session_id, execution_status FROM sessions ORDER BY created_at').all();
  db.close();
  const row = sessions.find((r) => r.session_id === value.sid);
  expect(row !== undefined && row.execution_status !== 'failed', `the parked run: ${JSON.stringify(sessions)} (a cancelled wait is not a failure, so REQ-NOTIFY-032 does not reach it)`);
  const e = value.ending;
  // REQ-NOTIFY-031: `info` for every non-failure terminal state but `completed`, the state in the normalised vocabulary.
  // The cancelled wait is not a failure: the run rests at the state the stop reached (`paused`, observed 2026-10-02).
  const reached = new RegExp(`^Session ${value.sid} (\\w+)$`).exec(e.title ?? '')?.[1];
  expect(e.severity === 'info' && reached !== undefined && reached !== 'failed' && reached !== 'completed', `the ending notice: ${JSON.stringify(e)}`);
  expect(e.message === 'The session on screen is unaffected. Open the finished session to review it.' && e.action === 'Open the session' && e.actionKind === 'focus-session', `REQ-NOTIFY-031's notice: ${JSON.stringify(e)}`);
  expect(value.stillReleased === false, 'publishing the notice moved the window onto the stopped session (REQ-NOTIFY-031)');
  const q = value.quota;
  expect(q.severity === 'error' && q.action === 'Open Models settings' && q.actionKind === 'open-settings', `REQ-NOTIFY-063's notice: ${JSON.stringify(q)}`);
  expect(/Choose another model, or retry once the provider resets\./.test(q.detail ?? ''), `REQ-NOTIFY-063's notice carries no recovery sentence: ${JSON.stringify(q)}`);
  expect(/session \S+ is not focused; REQ-NOTIFY-031's notice is raised in place of its own, and REQ-NOTIFY-063's waits for the focus/.test(log), 'main did not log the held quota notice');
  expect(new RegExp(`session ${value.sid} is focused; its quota recovery is published`).test(log), 'main did not publish the held quota notice with the focus');
  results.backgroundQuota = { sessionId: value.sid, status: row.execution_status, stateNamed: reached, cancel: value.cancel, endingNotice: e, quotaNotice: { title: q.title, severity: q.severity, action: q.action }, settingsOpened: value.settings, png: join(output, 'background-quota.png'), focusedPng: join(output, 'background-quota-focused.png'), elapsedMs: Date.now() - started };
}

writeFileSync(join(output, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify(results, null, 2));
console.log('\nPART V PROOF PASSED');
