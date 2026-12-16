// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
/**
 * `pnpm workspace-proof` — reaching a project folder from inside the application, measured against the built app.
 *
 * Stage A built one window through one builder, Stage B the resolution precedence, the chooser, the gates and the
 * switch, Stage C the two product directives. None of it had an assertion of its own: `layout-proof` measures the
 * Workspace grid and `sessions-proof` clicks the title bar's Sessions control, and neither can see a second main
 * window, a vetoed close or a preference written at the wrong moment.
 *
 * Each check here is the one whose absence lets a specific defect live, and the ones that cannot be reached in this
 * build SKIP with the reason named rather than passing quietly — a proof that reports PASS having tested nothing is
 * a failure mode this repository has already met (`ui-audit`'s "tested === 0 is a finding").
 *
 * The seams: `ROTARIS_DRIVER` (the control socket, `main/driver.ts`) and `ROTARIS_CAPTURE_PROJECT_FOLDER`, a
 * `;;`-separated QUEUE of answers for the native folder chooser — `(cancel)` answers as a dismissal, which is how
 * REQ-SHELL-012's reminder is reached with nobody at the machine. Both are compiled out of a packaged build by
 * `__ROTARIS_SEAMS__`.
 *
 * Evidence under `.proof/workspace-proof/`: one `app.log` per launch and `results.json`. `--skip-build` skips the build.
 *
 * The two launches that carry no workspace (`cold`, and `gone`, whose remembered folder has gone) open the directory they
 * run in (REQ-SHELL-010 (c), REQ-WORKSPACE-007). Each runs in a directory of its own, emptied before it and in no
 * repository (`lib/working-directory.mjs`), and is asserted to have opened that directory. Until plan `loc1` they ran in
 * `apps/desktop`, opened the checkout and set up code intelligence in the product's source
 * (`docs/archive/defects/workspace-proof-and-updater-proof-launches-with-no-workspace-argument-open-the-checkout.md`); the
 * last check holds that the checkout's `apps/desktop` gained no `.rotaris` or `.serena` while the proof ran.
 *
 * A trap this file's own first execution fell into, recorded so the next harness does not: the driver's two
 * reading ops answer in DIFFERENT shapes. `command` and `windows` resolve an already-parsed value (the client
 * returns `reply.value`), while `eval` resolves a string — which is why every `eval` here evaluates a
 * `JSON.stringify(...)` and is parsed, and why nothing parses a `command`. Parsing a command's answer fails with
 * `"[object Object]" is not valid JSON` at the first assertion, before anything has been measured.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { app as appDirectory, buildDesktop, cleanEnvironment, dataDirFor, electron, evidenceDirectory, findDatabases, hostSwitches, mainEntry, proofIsolationEnv, scratchHomeFor } from './lib/harness.mjs';
import { exitWithin, overrunMessage, spawnBounded } from './lib/bounded-launch.mjs';
import { endLaunch, startApp } from './lib/driver.mjs';
import { answerThemeQuestion } from './lib/theme-answered.mjs';
import { assertOpenedGeneral, emptyWorkingDirectory, holdRepository, setupResidue } from './lib/working-directory.mjs';

const output = evidenceDirectory('.workspace-proof');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
/** What the code-intelligence setup had left in the checkout's `apps/desktop` before this proof launched anything. */
const residueBefore = setupResidue(appDirectory);
if (!process.argv.includes('--skip-build')) buildDesktop(output);

const results = [];
let failures = 0;
const check = (name, ok, detail) => {
  results.push({ name, verdict: ok ? 'PASS' : 'FAIL', detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`);
};
/** Not reachable in this build, and why. A skip is never a pass: it is counted and printed separately. */
const skip = (name, reason) => {
  results.push({ name, verdict: 'SKIP', detail: reason });
  console.log(`SKIP  ${name} — ${reason}`);
};

const AGENTS = [
  'models:', '  scripted: { provider: scripted, model_id: scripted }',
  'small_model: scripted', 'medium_model: scripted', 'large_model: scripted',
  'runtime:', '  permission_mode: autonomous',
  'mcp_servers:', '  code_intelligence: { enabled: false }',
  'rotaris:', '  delegation_strategy: single', '',
].join('\n');

/** A throwaway project folder. The name is a parameter because REQ-WORKSPACE-149 rule 3 is about names. */
function project(name) {
  const root = join(output, name);
  mkdirSync(join(root, '.rotaris'), { recursive: true });
  writeFileSync(join(root, 'README.md'), `# ${name}\n`);
  writeFileSync(join(root, '.rotaris', 'agents.yaml'), AGENTS);
  return root;
}

const A = project('project-a');
const B = project('project-b');
const C = project('project-c');
const D = project('project-d');
/**
 * REQ-WORKSPACE-149 rule 3: a folder name must reach the window as literal text, whatever it contains.
 *
 * The obvious fixture — a folder literally named `<b>bold</b>` — cannot exist on this platform: Windows forbids
 * `<`, `>` and `/` in a path component, and the first attempt died creating the fixture rather than testing
 * anything. The entity form is the better test anyway: if any surface ever rendered this label as markup, `&lt;b&gt;`
 * would DISPLAY as `<b>`, so the characters are dangerous exactly where the rule is about. The braces and the
 * ampersand cover a template literal and an entity, which are the two ways a label reaches code that parses it.
 */
const MARKUP_NAME = 'project-&lt;b&gt;-and-{x}';
const MARKUP = project(MARKUP_NAME);

/**
 * REQ-WORKSPACE-013's switch-time cancellation needs a `code-intelligence-setup` still under way when the switch lands,
 * and the bundled runtime's `project create` on a documentation tree ends in well under a second. So these two projects
 * name a stand-in runtime as their `code_intelligence` entry: a local launch of this Node with the launch subcommand,
 * from which REQ-MCP-036 derives the setup invocation `node <stand-in> project create <root>` and the rest. The stand-in
 * writes its pid beside the project, holds `create` for 90 s in a project carrying `SLOW` — and, asked to terminate
 * there, takes 2 s to go, inside REQ-WORKSPACE-092's 5 s, so the outgoing setup is still ending when the replacement
 * resolves — and ends every other step at once; anything else (a server launch) exits 1. Nothing about the product is changed by it: the entry is an ordinary
 * workspace configuration, read through the ordinary resolution.
 */
const STAND_IN = join(output, 'code-intelligence-stand-in.mjs');
/** REQ-MCP-116: the runtime's marker file, as the binding manifest generated into the configuration package names it. */
const MARKER_FILE = readFileSync(join(appDirectory, '..', '..', 'packages', 'config', 'src', 'mcp', 'code-intelligence-manifest.generated.ts'), 'utf8').match(/markerFile: '([^']+)'/)[1];
/**
 * The pid a stand-in wrote to `file`, or 0 while there is none. Read as a positive integer only: an empty file read as
 * `Number('')` is 0, and pid 0 names the proof's own process group (`process.kill(0, 0)` always succeeds), which once made
 * a check read a stand-in as running when it had not been read at all. The stand-in writes each file whole besides.
 */
const pidIn = (file) => {
  let text;
  try { text = readFileSync(file, 'utf8').trim(); } catch { return 0; }
  return /^[1-9]\d*$/.test(text) ? Number(text) : 0;
};
writeFileSync(STAND_IN, [
  "import { spawn } from 'node:child_process';",
  "import { existsSync, renameSync, writeFileSync } from 'node:fs';",
  "import { join } from 'node:path';",
  'const [group, verb, root] = process.argv.slice(2);',
  "if (group === 'project' && verb === 'create') {",
  '  // Each pid file is written whole (a temporary file, then a rename): a reader never sees one created and still empty.',
  "  writeFileSync(join(root, '.stand-in-create.pid.tmp'), String(process.pid));",
  "  renameSync(join(root, '.stand-in-create.pid.tmp'), join(root, '.stand-in-create.pid'));",
  '  // In a project carrying FAILS (8g) creation writes to both streams, non-ASCII included, and exits 3.',
  "  if (existsSync(join(root, 'FAILS'))) {",
  "    process.stdout.write('stand-in: Sprache nicht erkannt — ä\\n');",
  "    process.stderr.write('stand-in: no language could be configured\\n');",
  '    process.exitCode = 3;',
  '  }',
  '  // In a project carrying STUBBORN (8f) the step, and a process it starts, ignore the ask to terminate: only the force-kill ends them.',
  "  else if (existsSync(join(root, 'STUBBORN'))) {",
  "    process.on('SIGTERM', () => undefined);",
  "    const pidFile = JSON.stringify(join(root, '.stand-in-descendant.pid'));",
  "    const pidTmp = JSON.stringify(join(root, '.stand-in-descendant.pid.tmp'));",
  "    spawn(process.execPath, ['-e', `process.on('SIGTERM', () => undefined); const fs = require('node:fs'); fs.writeFileSync(${pidTmp}, String(process.pid)); fs.renameSync(${pidTmp}, ${pidFile}); setInterval(() => undefined, 1_000);`], { stdio: 'ignore' });",
  '    setInterval(() => undefined, 1_000);',
  '  }',
  "  else if (existsSync(join(root, 'SAYS'))) { process.stdout.write('stand-in: project created\\n'); process.exitCode = 0; }",
  "  else if (!existsSync(join(root, 'SLOW'))) process.exit(0);",
  '  // Asked to terminate, it takes 2 s to go: the outgoing setup is still ending when the replacement resolves.',
  "  else {",
  "    process.on('SIGTERM', () => setTimeout(() => process.exit(143), 2_000));",
  '    setTimeout(() => process.exit(0), 90_000);',
  '  }',
  "} else if ((group === 'project' && verb === 'index') || (group === 'memories' && verb === 'initialize')) {",
  '  process.exit(0);',
  '} else {',
  '  process.exit(1);',
  '}',
  '',
].join('\n'));
function initProject(name, { slow = false, stubborn = false, fails = false, says = false, marker = false, code = false } = {}) {
  const root = join(output, name);
  mkdirSync(join(root, '.rotaris'), { recursive: true });
  writeFileSync(join(root, 'README.md'), `# ${name}\n`);
  if (slow) writeFileSync(join(root, 'SLOW'), 'the stand-in holds project create here\n');
  if (stubborn) writeFileSync(join(root, 'STUBBORN'), 'the stand-in and a process it starts ignore the ask to terminate here\n');
  if (fails) writeFileSync(join(root, 'FAILS'), 'the stand-in fails project create here\n');
  if (says) writeFileSync(join(root, 'SAYS'), 'the stand-in reports its project create here\n');
  if (code) writeFileSync(join(root, 'main.py'), 'print("hello")\n');
  // The runtime's own per-project marker, its name read from the binding manifest (REQ-MCP-116), never written out here.
  if (marker) { const at = join(root, ...MARKER_FILE.split('/')); mkdirSync(join(at, '..'), { recursive: true }); writeFileSync(at, 'languages: []\n'); }
  writeFileSync(join(root, '.rotaris', 'agents.yaml'), AGENTS.replace('  code_intelligence: { enabled: false }',
    `  code_intelligence: { command: ${JSON.stringify(process.execPath)}, args: [${JSON.stringify(STAND_IN)}, start-mcp-server] }`));
  // PD-WORKSPACE-011 clause 6: these projects' setup is followed from the open, which starts it only where a repository is held.
  holdRepository(root);
  return root;
}
const INIT_SLOW = initProject('init-slow', { slow: true });
const INIT_QUICK = initProject('init-quick');
const INIT_HELD = initProject('init-held', { slow: true });
const INIT_LOST = initProject('init-lost', { slow: true });
const INIT_QUEUED = initProject('init-queued');
const INIT_TWO_A = initProject('init-two-a', { slow: true });
const INIT_TWO_B = initProject('init-two-b');
const INIT_QUIT = initProject('init-quit', { stubborn: true });
const INIT_FAILS = initProject('init-fails', { fails: true });
/*
 * The marker's project holds a source file, so its other steps run. Its documentation-only twin carries the marker and
 * no source file: every step ends without waiting, inside the run host's start, and until 2026-10-02 the coordinator
 * never saw that setup finish (`docs/archive/defects/a-setup-that-finishes-before-its-start-is-answered-is-never-seen-to-finish.md`).
 */
const INIT_MARKER = initProject('init-marker', { marker: true, code: true });
const INIT_DOCS_MARKER = initProject('init-docs-marker', { marker: true });
const INIT_SAYS = initProject('init-says', { says: true });
// The second window's workspace has been initialized before, so the two windows' states tell apart by `lastRun` alone;
// its setup is still pending, as no list names it.
writeFileSync(join(INIT_TWO_B, '.rotaris', 'agents.yaml'), `${readFileSync(join(INIT_TWO_B, '.rotaris', 'agents.yaml'), 'utf8')}initialization:\n  completed: []\n  skipped: []\n  last_run: "2026-09-01T00:00:00.000+00:00"\n  classification: code\n`);

const launches = [];
/** Quit every app still running, keeping its log as evidence. Idempotent, so `finally` may call it again. */
async function closeAll() {
  for (const { name, started } of launches.splice(0)) {
    await started.driver.quit().catch(() => undefined);
    // The quit answers before the app has ended; a kill at once cut its orderly end short, and a code-intelligence setup
    // the run host's shutdown was ending outlived the launch (8b's stand-in, found 2026-10-01). Wait for the exit first,
    // and keep the log once the quit's own lines are in it.
    await exitWithin(started.child, 15_000);
    writeFileSync(join(output, `app-${name}.log`), existsSync(started.logFile) ? readFileSync(started.logFile, 'utf8') : '');
    started.driver.close();
    try { if (started.child.pid) process.kill(started.child.pid); } catch { /* already gone after quit */ }
    // The rest of the launch's process group with it (finacc3 A2-19): the proof once exited beside its zygotes.
    await endLaunch(started.child);
  }
}
/**
 * One launch of the built app, with its own preference store unless `preferences` is supplied, so a scenario that
 * asserts what was remembered cannot be contaminated by the one before it. Either way the store holds the first-launch
 * theme question's answer beside what the scenario stored: unanswered, its modal covers the chip a click presses
 * (`lib/theme-answered.mjs`).
 */
async function launch(name, { workspace, folders = [], extra = {}, preferences, cwd } = {}) {
  // At most ONE app alive at a time. The first version kept every launch open until the end, which cost two
  // things: seven Electron processes competing for the machine while a 650 ms budget was being measured, and a
  // crash — a finished launch's driver socket rejects its pending promises when the app exits, and with nobody
  // awaiting them Node took the unhandled rejection and killed the run after the sixteenth check.
  await closeAll();
  const root = join(output, `app-${name}`);
  if (preferences) {
    mkdirSync(join(root, 'preferences'), { recursive: true });
    writeFileSync(join(root, 'preferences', 'preferences.json'), `${JSON.stringify(preferences, null, 2)}\n`);
  }
  answerThemeQuestion(join(root, 'preferences'));
  const started = await startApp({
    root,
    ...(workspace === undefined ? {} : { workspace }),
    ...(cwd === undefined ? {} : { cwd }),
    timeoutMs: 90_000,
    extra: { ...(folders.length > 0 ? { ROTARIS_CAPTURE_PROJECT_FOLDER: folders.join(';;') } : {}), ...extra },
  });
  launches.push({ name, started });
  await started.driver.waitFor('.app-shell', { timeoutMs: 30_000 });
  return started;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let handOverSequence = 0;
/**
 * Launch the same profile again and wait for the secondary process to hand its request to the owner. The launch is
 * `spawnBounded`'s since 2026-09-30: its own 30 s bound sent SIGTERM alone and rejected at once, so a secondary that
 * did not answer SIGTERM outlived the proof, and the failure carried none of its log
 * (`docs/archive/defects/proofs-launched-through-spawnsync-cannot-end-an-overrun-launch.md`).
 */
async function handOver(started, workspace, extra = {}) {
  const sequence = ++handOverSequence;
  // `hostSwitches` as the driver's launch carries them: as root this second instance died with SIGTRAP and the proof's
  // two hand-over checks were red for the host, not the product (`fixed/a-driven-launch-dies-as-root-on-linux.md`).
  const result = await spawnBounded(electron, [mainEntry, ...hostSwitches, ...(workspace ? [workspace] : [])], {
    timeoutMs: 30_000,
    cwd: appDirectory,
    windowsHide: false,
    env: {
      ...cleanEnvironment(),
      ...proofIsolationEnv({ local: started.local, preferences: started.preferences }),
      ROTARIS_MODEL_DIALECT: 'scripted',
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
      // The same variables the instance it is handed to was launched with (13b takes the runtime directory away).
      ...extra,
    },
  });
  const outputText = `${result.stdout}${result.stderr}`;
  writeFileSync(join(output, `hand-over-${sequence}.log`), outputText);
  if (result.error) throw result.error;
  if (result.overran) throw new Error(overrunMessage(`the hand-over launch ${sequence}`, result, outputText));
  return { code: result.status, signal: result.signal };
}
async function waitForWindowCount(driver, count, timeoutMs = 30_000) {
  const began = Date.now();
  for (;;) {
    const windows = await windowsOf(driver);
    if (windows.length === count) return windows;
    if (Date.now() - began > timeoutMs) throw new Error(`expected ${count} main windows within ${timeoutMs} ms; found ${windows.length}`);
    await sleep(100);
  }
}
async function waitForRememberedWorkspace(started, workspace, timeoutMs = 30_000) {
  const began = Date.now();
  for (;;) {
    if (String(preferenceFile(started)['workspace/lastOpened'] ?? '').toLowerCase() === workspace.toLowerCase()) return;
    if (Date.now() - began > timeoutMs) throw new Error(`workspace/lastOpened did not become ${workspace} within ${timeoutMs} ms`);
    await sleep(100);
  }
}
/**
 * The main windows open, most recently focused first. The driver answers `{ windows, selected }` rather than a
 * bare list, and the first version of this file read the envelope as the list: every window assertion then
 * compared `undefined` and reported `? window(s)` — a guard that cannot pass is as useless as one that cannot
 * fail, and it hid whether the product had done the right thing in three checks at once.
 */
const windowsOf = async (d) => {
  const r = await d.windows();
  return Array.isArray(r?.windows) ? r.windows : [];
};
const logOf = (started) => (existsSync(started.logFile) ? readFileSync(started.logFile, 'utf8') : '');
/**
 * The directory a launch with no workspace argument runs in: emptied, in no repository, its own. Since PD-WORKSPACE-011
 * such a launch opens the general workspace; `openedOwn` reads from the launch's log that it opened that and not this
 * directory (`assertOpenedGeneral`), as a verdict.
 */
const ownWorkingDirectory = (name) => emptyWorkingDirectory(join(output, `app-${name}`, 'working-directory'));
const openedOwn = (started, directory, name) => {
  try { return { ok: true, detail: `it opened the general workspace ${assertOpenedGeneral(logOf(started), directory, name)}, not its working directory` }; }
  catch (cause) { return { ok: false, detail: cause instanceof Error ? cause.message : String(cause) }; }
};
const preferenceFile = (started) => {
  const file = join(started.preferences, 'preferences.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
};
/** The elapsed milliseconds between two log lines, read from the log's own timestamps. */
function elapsedBetween(log, first, second) {
  const stamp = (needle) => {
    const line = log.split('\n').find((l) => l.includes(needle));
    // `[main 2026-09-12T12:44:37.959Z] …` — the process name sits between the bracket and the stamp. The first
    // version of this anchored the stamp to the bracket, captured nothing, and reported "the log does not carry
    // both lines" about a log that carried both: a timing assertion that cannot read the clock fails the product
    // for the harness's mistake, which is the one direction a proof must never fail in.
    const iso = line?.match(/^\[\w+ ([\d\-T:.Z]+)\]/)?.[1];
    return iso ? Date.parse(iso) : Number.NaN;
  };
  return stamp(second) - stamp(first);
}
/** Every acknowledgement currently on screen, with its action label where it carries one. */
const TOASTS = `JSON.stringify([...document.querySelectorAll('[data-testid="acknowledgement"]')].map((el) => ({
  title: el.querySelector('[data-testid="acknowledgement-title"]')?.textContent ?? '',
  action: el.querySelector('[data-testid="acknowledgement-action"]')?.textContent ?? null,
})))`;
const CHIP = `JSON.stringify((() => {
  const el = document.querySelector('.title-bar__workspace');
  if (!el) return { missing: true };
  const path = el.querySelector('.title-bar__workspace-path');
  const b = el.getBoundingClientRect();
  return {
    tag: el.tagName, name: el.getAttribute('aria-label'), description: el.getAttribute('aria-description'),
    tooltip: el.getAttribute('title'), text: el.textContent ?? '', label: path ? path.textContent : null,
    labelDrawn: path ? path.getBoundingClientRect().width > 0 : false,
    icon: !!el.querySelector('i.ph'), html: el.innerHTML,
    // Rule 3: if the label were ever treated as markup, the folder's name would have BUILT this element.
    parsed: !!el.querySelector('b'),
    box: { w: Math.round(b.width), h: Math.round(b.height) },
    focusable: el.tabIndex >= 0 || el.tagName === 'BUTTON',
    // Rule 2 forbids a clipped label, so the proof has to be able to SEE one: a label wider than the box it
    // sits in is exactly what a measurer that charges nothing produces, and nothing here could read it before.
    clipped: el.scrollWidth > el.clientWidth + 1,
    slot: el.parentElement ? Math.round(el.parentElement.clientWidth) : 0,
    // The three widths the chip's own budget is computed from. A red that prints them says WHY it is red: a span
    // still at its full width inside a clamped button is a budget that came out larger than the label it measured.
    chipW: Math.round(b.width),
    spanW: path ? Math.round(path.getBoundingClientRect().width) : null,
  };
})())`;

try {
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 1 / 2 — cold launch, no argv, nothing remembered: the working directory, then the deferred chooser cancelled.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const workingDirectory = ownWorkingDirectory('cold');
    const s = await launch('cold', { folders: ['(cancel)'], cwd: workingDirectory });
    await sleep(2_500);
    const log = logOf(s);
    const hello = await s.driver.command({ kind: 'shell.hello' });
    const workspace = hello?.value?.workspace ?? '(unread)';
    const own = openedOwn(s, workingDirectory, 'cold');
    check('PD-WORKSPACE-011 (REQ-SHELL-010 (c)): a launch carrying nothing opens on the general workspace, not on its working directory or the sentinel, and says so',
      own.ok && workspace !== '(no workspace)' && workspace !== '(unread)' && hello?.value?.general === true,
      `the window is open on ${workspace}; ${own.detail}`);

    const deferred = elapsedBetween(log, 'loaded for', 'capture: project folder chooser');
    check('REQ-SHELL-011: the first-launch chooser is deferred at least 650 ms past the window being shown',
      Number.isFinite(deferred) ? deferred >= 650 : false,
      Number.isFinite(deferred) ? `${deferred} ms between the window loading and the chooser opening` : 'the log does not carry both lines');

    const toasts = JSON.parse(await s.driver.eval(TOASTS));
    check('REQ-SHELL-012: cancelling the chooser leaves the desktop usable and shows the reminder',
      toasts.some((t) => t.title.includes('Open a project folder when you’re ready') || t.title.includes("Open a project folder when you're ready")),
      `${toasts.length} acknowledgement(s): ${JSON.stringify(toasts.map((t) => t.title))}`);
    check('REQ-WORKSPACE-009: a cancelled chooser writes no remembered workspace',
      preferenceFile(s)['workspace/lastOpened'] === undefined,
      `workspace/lastOpened is ${JSON.stringify(preferenceFile(s)['workspace/lastOpened'])}`);
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 3 / 4 — what is remembered, and what a remembered path that has gone must not become.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = await launch('remembered', { preferences: { 'workspace/lastOpened': A }, folders: ['(cancel)'] });
    await sleep(2_000);
    const hello = await s.driver.command({ kind: 'shell.hello' });
    const onA = String(hello?.value?.workspace ?? '').toLowerCase() === A.toLowerCase();
    check('REQ-WORKSPACE-006: a remembered folder that still exists is reopened with no prompt at all',
      onA && !logOf(s).includes('capture: project folder chooser'),
      `open on ${hello?.value?.workspace}, chooser ${logOf(s).includes('capture: project folder chooser') ? 'opened' : 'never opened'}`);
  }
  {
    const gone = join(output, 'deleted-project');
    const workingDirectory = ownWorkingDirectory('gone');
    const s = await launch('gone', { preferences: { 'workspace/lastOpened': gone }, folders: ['(cancel)'], cwd: workingDirectory });
    await sleep(2_500);
    const hello = await s.driver.command({ kind: 'shell.hello' });
    const own = openedOwn(s, workingDirectory, 'gone');
    check('REQ-WORKSPACE-007: a remembered folder that no longer exists falls back and is NOT overwritten',
      own.ok && String(hello?.value?.workspace ?? '').toLowerCase() !== gone.toLowerCase() && preferenceFile(s)['workspace/lastOpened'] === gone,
      `open on ${hello?.value?.workspace}; ${own.detail}; the stored value is still ${JSON.stringify(preferenceFile(s)['workspace/lastOpened'])}`);
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 5 / 14 — the chip itself: what it is, what it says, and the three label rules.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    // Two dismissals armed, one for the pointer route and one for the keyboard route. An exhausted queue falls
    // back to the REAL native chooser, and a proof that opens one is a proof that waits for a person.
    const s = await launch('chip', { workspace: MARKUP, folders: ['(cancel)', '(cancel)'] });
    await sleep(1_200);
    const chip = JSON.parse(await s.driver.eval(CHIP));
    check('REQ-SHELL-035 / REQ-WORKSPACE-016: the chip is a button carrying the exact name, tooltip and description',
      chip.tag === 'BUTTON' && chip.name === 'Open project folder' && chip.tooltip === 'Open another project folder'
        && chip.description === `Current project: ${MARKUP}. Opens the native project folder chooser.` && chip.focusable,
      `<${chip.tag}> name=${JSON.stringify(chip.name)} tooltip=${JSON.stringify(chip.tooltip)} description=${JSON.stringify(chip.description)}`);
    check('REQ-WORKSPACE-017: a folder icon, the path, a · separator and an em dash for the session this product has no name for',
      chip.icon && chip.text.includes('·') && chip.text.includes('—'),
      `icon=${chip.icon} text=${JSON.stringify(chip.text)}`);
    /*
     * Asserted on the accessible description and on the DOM's shape rather than on a substring of the label,
     * because the label is subject to rule 2: a narrow window may have elided the very characters being
     * checked, and an assertion that passes only at one window width is not the rule this requirement states.
     */
    check('REQ-WORKSPACE-149 rule 3: a folder name reaches the window as literal text, never as markup',
      chip.description.includes(MARKUP_NAME) && !chip.parsed && !chip.html.includes('<b>'),
      `the description carries the raw name (${chip.description.includes(MARKUP_NAME)}), no element was built from it (${!chip.parsed})`);

    // Rule 2 — the budget is the rendered width, so the assertion has to change the width and read the label again.
    const wide = JSON.parse(await s.driver.eval(CHIP));
    await s.driver.resize(1_000, 680);
    await sleep(600);
    const narrow = JSON.parse(await s.driver.eval(CHIP));
    /*
     * FALSIFIED, kept beside its replacement rather than repaired quietly. This asserted that a NARROWER WINDOW
     * re-elides, written as `narrow.label !== wide.label ? ellipses === 1 : ellipses === 0` — which lets "the
     * label did not change" mean "zero ellipses is correct". It could not fail: at REQ-SHELL-022's own floor of
     * 1000 px the centred slot is still some 760 px wide and every fixture path fits whole, so it passed having
     * measured nothing. Driving the built app by hand then found the rule genuinely broken behind it, and the
     * defect was in the measurer rather than in the rules. What rule 2 is about is the width available to the
     * label, however the layout arrived at it, so the budget is squeezed directly below.
     */
    check('REQ-WORKSPACE-149 rule 2: a window resize changes the width the label is measured against',
      narrow.slot < wide.slot && narrow.label !== null,
      `the slot went ${wide.slot} px → ${narrow.slot} px, label ${JSON.stringify(narrow.label)}`);
    check('REQ-SHELL-022: the window refuses to be smaller than 1000×680',
      JSON.parse(await s.driver.eval('JSON.stringify({ w: innerWidth, h: innerHeight })')).w >= 990,
      `the viewport is ${await s.driver.eval('`${innerWidth}x${innerHeight}`')} after asking for 800×600`);
    await s.driver.resize(1_440, 900);
    await sleep(600);

    /*
     * The budget squeezed directly, which is the only route to rule 2's own subject on a window this platform
     * will actually give us. `max-width` on the SLOT is what the layout itself varies — the slot has a zero flex
     * basis, so the title bar decides its width and the chip cannot widen it — so this drives the same path a
     * resize drives, at widths a resize cannot reach. Each step waits for the observer to deliver and for React
     * to commit before the label is read; reading at the same instant measures the frame before the change.
     */
    const squeeze = async (css) => {
      // ONE expression: the driver evaluates an expression, so an assignment is wrapped rather than sequenced.
      await s.driver.eval(`Boolean(document.querySelector('.title-bar__workspace-slot').style.maxWidth = ${JSON.stringify(css)})`);
      await sleep(700);
      const first = JSON.parse(await s.driver.eval(CHIP));
      await sleep(500);
      const second = JSON.parse(await s.driver.eval(CHIP));
      /*
       * Read twice, deliberately. A label read after the observer has delivered but before React has committed is
       * the frame BEFORE the change, and one reading cannot tell that apart from a label that never moves at all —
       * the two have the same shape in a report and opposite causes. When they disagree the detail says so.
       */
      return { ...second, settled: first.label === second.label, firstLabel: first.label };
    };
    const shape = (m) => `slot ${m.slot} px, chip ${m.chipW} px, span ${m.spanW} px${m.settled ? '' : `, UNSETTLED (first read ${JSON.stringify(m.firstLabel)})`}`;
    const at260 = await squeeze('260px');
    const at90 = await squeeze('90px');
    const at46 = await squeeze('46px');
    const restored = await squeeze('');
    const ellipsesOf = (label) => (label ?? '').split('…').length - 1;
    check('REQ-WORKSPACE-149 rule 2: a squeezed budget re-elides from the middle with exactly one ellipsis',
      ellipsesOf(at260.label) === 1 && ellipsesOf(at90.label) === 1,
      `260 px → ${JSON.stringify(at260.label)} (${shape(at260)}); 90 px → ${JSON.stringify(at90.label)} (${shape(at90)})`);
    check('REQ-WORKSPACE-149 rule 2: the label is never drawn clipped, and is hidden where even … will not fit',
      !at260.clipped && !at90.clipped && at46.label === null,
      `clipped at 260/90 px = ${at260.clipped}/${at90.clipped}; at 46 px the label is ${at46.label === null ? 'hidden' : JSON.stringify(at46.label)} (${shape(at46)})`);
    check('REQ-WORKSPACE-149 rule 2: widening restores the whole path, so the elision is not a one-way trip',
      restored.label === wide.label && ellipsesOf(restored.label) === 0,
      `restored to ${JSON.stringify(restored.label)} (was ${JSON.stringify(wide.label)}, ${shape(restored)})`);

    /*
     * The budget must not depend on the label's own box — the assertion whose absence let a latch live for two
     * days. `WorkspaceChip` computed what the chip spends on its furniture as `button.offsetWidth -
     * span.offsetWidth`, which is content-independent only while the span is SHRUNK to fit. A measurement taken
     * while the span still stands at its full width inside a clamped button gives a NEGATIVE spend, hence a
     * budget larger than the label itself, hence "it fits" — a wrong answer that is self-consistent, so no
     * further observer delivery ever comes and the label stays clipped for the life of the window. It appeared
     * twice, intermittently, and no single reading can tell it apart from a frame read too early: both print a
     * whole label in a narrow chip.
     *
     * So the state is forced rather than waited for. The span is pinned to its full width, the slot is nudged by
     * a pixel so the observer delivers, and the label must still elide. Against the arithmetic above this fails;
     * against a budget taken from the slot and the fixed furniture alone it passes. `clipped` is deliberately not
     * asserted here — the pin itself overflows the button, whatever the label says.
     */
    await squeeze('260px');
    /*
     * The pin is `flex-shrink: 0` WITH a `min-width`, and the first attempt is kept here because it read as a
     * pass: pinning `width: 444px` alone changes only the flex BASE size, and a span with `flex-shrink: 1` and
     * the stylesheet's `min-width: 0` shrank straight past it to 198 px. The forced state never existed, the
     * check reported PASS against the very arithmetic it was written to catch, and a repair could have been
     * claimed on it. A harness that cannot reach the state it claims to force is the failure mode this file's
     * header already names once.
     */
    await s.driver.eval("Boolean(Object.assign(document.querySelector('.title-bar__workspace-path').style, { flexShrink: '0', minWidth: '444px' }))");
    const pinned = await squeeze('261px');
    await s.driver.eval("Boolean(Object.assign(document.querySelector('.title-bar__workspace-path').style, { flexShrink: '', minWidth: '' }))");
    const unpinned = await squeeze('');
    check('REQ-WORKSPACE-149 rule 2: the budget ignores the label’s own box, so a stale span cannot latch it whole',
      ellipsesOf(pinned.label) === 1 && pinned.label !== wide.label,
      `span pinned to 444 px at a 261 px slot → ${JSON.stringify(pinned.label)} (${shape(pinned)}); unpinned → ${JSON.stringify(unpinned.label)}`);

    /*
     * The POINTER route, which nothing here reached: every other check drives `workspace.choose` through the
     * driver's command op, so the chip's own handler could have been unwired — or wired to nothing, which is
     * what a missing `onChooseWorkspace` prop would leave — and all of them would still pass. A debugging
     * session mistook exactly this for a product defect when a scrubbed seam opened the real dialog instead.
     */
    const beforeClick = (logOf(s).match(/capture: project folder chooser/g) ?? []).length;
    await s.driver.click('.title-bar__workspace');
    await sleep(900);
    const afterClick = (logOf(s).match(/capture: project folder chooser/g) ?? []).length;
    check('REQ-SHELL-035: a click on the chip opens the chooser, so the control is wired to the command',
      afterClick > beforeClick, `the chooser opened ${afterClick - beforeClick} more time(s) after a click`);

    // Return activates it: the chooser opens, and the seam's `(cancel)` answers it.
    const before = (logOf(s).match(/capture: project folder chooser/g) ?? []).length;
    /*
     * `type('', { enter: true })` rather than `chord('Return')`, and the difference is the point rather than a
     * convenience. The driver's `chord` op sends `keyDown` + `keyUp`; its `type` op's Enter path sends
     * `keyDown` + **`char`** + `keyUp`, and Chromium performs a focused button's native activation only with
     * that `char` event. `chord` therefore cannot exercise REQ-SHELL-035's Return activation at all — the first
     * run of this file read that as the product failing to be keyboard-activatable, which it is not: what was
     * missing was the keystroke. Asserting through `type` keeps the activation the PLATFORM's, which is the
     * whole reason the chip is a real `<button>`.
     */
    await s.driver.eval(`document.querySelector('.title-bar__workspace').focus()`);
    await s.driver.type('', { enter: true });
    await sleep(800);
    const after = (logOf(s).match(/capture: project folder chooser/g) ?? []).length;
    check('REQ-SHELL-035: Return on the focused chip opens the chooser',
      after > before, `the chooser opened ${after - before} more time(s) after Return`);
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 7 — PD-WORKSPACE-001: the folder this window already has open.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = await launch('same-folder', { workspace: A, folders: [A] });
    await sleep(1_200);
    await s.driver.command({ kind: 'workspace.choose' });
    await sleep(1_200);
    const toasts = JSON.parse(await s.driver.eval(TOASTS));
    const windows = await windowsOf(s.driver);
    check('PD-WORKSPACE-001: choosing the folder already open offers a new session instead of doing nothing',
      toasts.some((t) => t.action === 'Start a new session'),
      `${toasts.length} acknowledgement(s): ${JSON.stringify(toasts)}`);
    check('PD-WORKSPACE-001: no window is built and none is closed by that offer',
      windows.length === 1,
      `${windows.length} main window(s) open`);
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 8 / 9 — the replacement, and the veto that must discard it.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = await launch('replace', { workspace: A, folders: [B] });
    await sleep(1_200);
    await s.driver.command({ kind: 'workspace.choose' });
    await sleep(3_000);
    const log = logOf(s);
    const windows = await windowsOf(s.driver);
    check('REQ-SHELL-017: the replacement is built and shown BEFORE the old window is closed',
      log.indexOf('main window 2 loaded') !== -1 && log.indexOf('main window 2 loaded') < log.indexOf('workspace switched to'),
      `the build ${log.includes('main window 2 loaded') ? 'is logged' : 'is NOT logged'} ahead of the switch`);
    check('REQ-SHELL-017: one main window is left, on the chosen folder, and it is what is remembered',
      windows.length === 1 && preferenceFile(s)['workspace/lastOpened'] === B,
      `${windows.length} window(s); lastOpened=${JSON.stringify(preferenceFile(s)['workspace/lastOpened'])}`);
  }
  {
    const s = await launch('veto', { workspace: A, folders: [B] });
    await sleep(1_200);
    // The guard the window's own close asks — the second caller of one mechanism (REQ-SHELL-021 gate 1's note).
    // ONE expression, not two statements: the driver evaluates what it is given as an expression, so
    // `x = y; true` fails with "Script failed to execute" — which killed the first two runs of this file after
    // the sixteenth check and reported nothing at all about the eight assertions below it.
    await s.driver.eval('Boolean(window.__rotarisCloseGuard = () => false)');
    await s.driver.command({ kind: 'workspace.choose' });
    await sleep(3_000);
    const windows = await windowsOf(s.driver);
    check('REQ-SHELL-018: a refused close discards the REPLACEMENT and changes nothing',
      windows.length === 1 && preferenceFile(s)['workspace/lastOpened'] !== B,
      `${windows.length} window(s); lastOpened=${JSON.stringify(preferenceFile(s)['workspace/lastOpened'])}`);
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 10 — a folder that cannot be opened as a workspace leaves the window usable and says so.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const notADirectory = join(output, 'project-a', 'README.md');
    const s = await launch('open-failure', { workspace: A, folders: [notADirectory] });
    await sleep(1_200);
    await s.driver.command({ kind: 'workspace.choose' });
    await sleep(3_000);
    const windows = await windowsOf(s.driver);
    const shell = JSON.parse(await s.driver.eval(`JSON.stringify({ alive: !!document.querySelector('.app-shell'), body: document.body.innerText.slice(0, 4000) })`));
    check('REQ-SHELL-019: a failure to open the selected project leaves the old window usable and reports the reason',
      shell.alive && windows.length === 1 && shell.body.includes('Could not open the selected project'),
      `${windows.length} window(s), shell ${shell.alive ? 'alive' : 'gone'}, the sentence ${shell.body.includes('Could not open the selected project') ? 'is shown' : 'is NOT shown'}`);
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 11 — PD-SHELL-001: the add route, and that it evaluates no gate.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = await launch('add-window', { workspace: A, folders: [B] });
    await sleep(1_200);
    // The unsaved-settings guard says NO. On the add route it is never asked, so this must change nothing.
    // ONE expression, not two statements: the driver evaluates what it is given as an expression, so
    // `x = y; true` fails with "Script failed to execute" — which killed the first two runs of this file after
    // the sixteenth check and reported nothing at all about the eight assertions below it.
    await s.driver.eval('Boolean(window.__rotarisCloseGuard = () => false)');
    await s.driver.command({ kind: 'workspace.choose', newWindow: true });
    await sleep(3_500);
    const windows = await windowsOf(s.driver);
    const count = windows.length;
    const roots = windows.map((w) => String(w.workspace ?? w).toLowerCase());
    check('PD-SHELL-001: the add route holds TWO main windows open at once, one per project',
      count === 2 && roots.some((r) => r.includes('project-a')) && roots.some((r) => r.includes('project-b')),
      `${count} main window(s): ${JSON.stringify(windows)}`);
    check('PD-SHELL-001: no gate is evaluated on the add route — a guard that refuses every close changes nothing',
      count === 2 && !logOf(s).includes('REQ-SHELL-021 gate 1'),
      `the unsaved-settings gate ${logOf(s).includes('REQ-SHELL-021 gate 1') ? 'WAS' : 'was not'} evaluated`);
    check('PD-SHELL-001 / REQ-WORKSPACE-005: the added window’s folder is what is remembered',
      preferenceFile(s)['workspace/lastOpened'] === B,
      `lastOpened=${JSON.stringify(preferenceFile(s)['workspace/lastOpened'])}`);

    // Both windows must be usable: each answers for itself, which is REQ-SHELL-020's attribution.
    const second = windows.find((w) => String(w.workspace ?? '').toLowerCase().includes('project-b'));
    if (second) {
      await s.driver.useWindow('project-b');
      const shell = await s.driver.eval(`JSON.stringify({ view: document.querySelector('.app-shell')?.dataset?.view ?? null })`);
      await s.driver.useWindow('project-a');
      const first = await s.driver.eval(`JSON.stringify({ view: document.querySelector('.app-shell')?.dataset?.view ?? null })`);
      check('REQ-STARTUP-161: both main windows of the one instance are alive and answer for themselves',
        JSON.parse(shell).view !== null && JSON.parse(first).view !== null,
        `project-b is on ${JSON.parse(shell).view}, project-a on ${JSON.parse(first).view}`);
      await s.driver.useWindow();
    } else {
      skip('REQ-STARTUP-161: both main windows answer for themselves', 'the second window was never built, so there is nothing to address');
    }

    // REQ-STARTUP-163's rule, cited by both directives: a folder already open is SURFACED, never opened twice.
    await s.driver.command({ kind: 'workspace.choose', newWindow: true });
    await sleep(2_000);
    const afterDuplicate = await windowsOf(s.driver);
    check('REQ-STARTUP-163: choosing a folder another window already holds surfaces that window and builds none',
      afterDuplicate.length === 2,
      `${afterDuplicate.length} main window(s) after choosing an already-open folder`);
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 12 — overlapping opens, sender attribution and one deferred offer per window.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = await launch('concurrent', { workspace: A, folders: [B, C, D, C, '(cancel)'] });
    await s.driver.command({ kind: 'workspace.choose', newWindow: true });
    await waitForWindowCount(s.driver, 2);

    await s.driver.useWindow('project-a');
    const openingC = s.driver.command({ kind: 'workspace.choose', newWindow: true });
    await s.driver.useWindow('project-b');
    const openingD = s.driver.command({ kind: 'workspace.choose', newWindow: true });
    await Promise.all([openingC, openingD]);
    const opened = await waitForWindowCount(s.driver, 4);
    const overlapLog = logOf(s);
    const bothBuilt = Math.max(overlapLog.indexOf(`loaded for ${C}`), overlapLog.indexOf(`loaded for ${D}`));
    const firstSettled = Math.min(overlapLog.indexOf('added main window', overlapLog.indexOf(`loaded for ${C}`)), overlapLog.indexOf('added main window', overlapLog.indexOf(`loaded for ${D}`)));
    check('MainWindows: concurrent project opens retain four independently attributed windows',
      opened.length === 4 && bothBuilt >= 0 && firstSettled > bothBuilt,
      `${opened.length} windows; both builds ${firstSettled > bothBuilt ? 'started before either settled' : 'did not overlap'}: ${JSON.stringify(opened)}`);

    await s.driver.useWindow('project-c');
    await s.driver.deferProjectOffer(1_500);
    await s.driver.useWindow('project-d');
    const deferredD = await s.driver.deferProjectOffer(1_500);
    await s.driver.useWindow('project-c');
    await s.driver.command({ kind: 'workspace.choose', newWindow: true });
    await sleep(2_500);
    const deferredLog = logOf(s);
    const offered = [...deferredLog.matchAll(/offering the first-launch project chooser for window (\d+)/g)].map((match) => Number(match[1]));
    check('REQ-SHELL-020: the driver command is attributed to its selected main window',
      JSON.parse(await s.driver.eval(TOASTS)).some((toast) => toast.action === 'Start a new session'),
      `project-c acknowledgements: ${await s.driver.eval(TOASTS)}`);
    await s.driver.useWindow('project-d');
    const dToasts = JSON.parse(await s.driver.eval(TOASTS));
    check('REQ-SHELL-011 / REQ-WORKSPACE-008: answering one window cancels only its deferred offer',
      offered.length === 1 && offered[0] === deferredD.windowId && dToasts.some((toast) => toast.title.includes('Open a project folder')),
      `offered for ${JSON.stringify(offered)}; project-d acknowledgements ${JSON.stringify(dToasts)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 13 — a real second launch: surface an existing workspace, then add a different one.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = await launch('hand-over', { workspace: A });
    const surfacedExit = await handOver(s, A);
    const surfaced = await waitForWindowCount(s.driver, 1);
    check('REQ-STARTUP-162/163: hand-over for an open workspace surfaces its holder and builds nothing',
      surfacedExit.code === 0 && surfaced.length === 1 && logOf(s).includes('hand-over surfaced window'),
      `secondary exit ${surfacedExit.code ?? surfacedExit.signal}; ${surfaced.length} main window(s)`);

    const addedExit = await handOver(s, B);
    const added = await waitForWindowCount(s.driver, 2);
    await waitForRememberedWorkspace(s, B);
    check('REQ-STARTUP-163: hand-over for a different workspace adds a main window',
      addedExit.code === 0 && added.some((window) => String(window.workspace).toLowerCase() === B.toLowerCase()) && logOf(s).includes('origin hand-over'),
      `secondary exit ${addedExit.code ?? addedExit.signal}; windows ${JSON.stringify(added)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 13b — the hand-over socket with no usable runtime directory, from a profile too deep for one (REQ-STARTUP-164).
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    /*
     * This proof's data directory is far past a unix socket's 108 bytes, which is why the harness hands every launch a
     * short `XDG_RUNTIME_DIR`. Here it is taken away (unset) and then emptied, so the claim has to find a directory of its
     * own. Until fin30 the unset launch's listen failed with `EINVAL`, the rejection went unhandled in main and no window
     * was ever built (`docs/archive/defects/a-deep-data-directory-leaves-the-launch-windowless.md`); and the empty one put
     * the socket in the working directory, this proof's `apps/desktop`, where it stayed after the launch ended
     * (`docs/archive/defects/an-empty-xdg-runtime-dir-puts-the-instance-socket-in-the-working-directory.md`).
     *
     * Since OQ-248 (R-072, 2026-10-13) the fallback below the temporary directory is a private directory each claim attempt
     * makes (`rotaris-XXXXXX`) and removes with its socket: the handed-over launch must leave none of its own, and the ended
     * instance must take its own with it (`docs/archive/defects/a-handed-over-launch-can-leave-the-private-socket-directory-behind.md`,
     * `docs/archive/defects/another-local-user-can-deny-the-instance-sockets-temporary-fallback.md`).
     */
    if (process.platform === 'win32') {
      skip('REQ-STARTUP-164: the hand-over socket from a profile too deep for one', 'Windows hands over through a named pipe, which has no directory and no length cap');
    } else {
      const limit = process.platform === 'linux' ? 107 : 103;
      const strays = () => readdirSync(appDirectory).filter((name) => /^instance-.*\.sock$/.test(name));
      for (const [label, value] of [['unset', undefined], ['empty', '']]) {
        const extra = { XDG_RUNTIME_DIR: value };
        let s;
        try {
          s = await launch(`socket-${label}`, { workspace: A, extra });
        } catch (cause) {
          check(`REQ-STARTUP-164/155: with XDG_RUNTIME_DIR ${label}, a launch from a profile too deep for a socket paints and claims`, false,
            `no window: ${cause instanceof Error ? cause.message : String(cause)}`);
          continue;
        }
        const dataDir = dataDirFor(s.local);
        const recordFile = join(dataDir, 'instance.json');
        const endpoint = existsSync(recordFile) ? String(JSON.parse(readFileSync(recordFile, 'utf8')).endpoint) : '';
        const bytes = Buffer.byteLength(endpoint);
        const stray = strays();
        check(`REQ-STARTUP-164/155: with XDG_RUNTIME_DIR ${label}, a launch from a profile too deep for a socket paints and claims`,
          posix.isAbsolute(endpoint) && bytes <= limit && !endpoint.startsWith(`${dataDir}/`) && stray.length === 0,
          `endpoint ${endpoint || '(no record)'} (${bytes} bytes, cap ${limit}); data directory ${Buffer.byteLength(dataDir)} bytes; socket files in the working directory: ${JSON.stringify(stray)}`);
        // The instance's own private directory, and the temporary directory it was made below.
        const own = posix.dirname(endpoint);
        const isPrivate = /^rotaris-[A-Za-z0-9]{6}$/.test(posix.basename(own));
        const temp = posix.dirname(own);
        const privates = () => (isPrivate && existsSync(temp) ? readdirSync(temp).filter((name) => /^rotaris-[A-Za-z0-9]{6}$/.test(name)) : []);
        const beforeHandOver = new Set(privates());
        const exit = await handOver(s, A, extra);
        const windows = await waitForWindowCount(s.driver, 1);
        check(`REQ-STARTUP-162: with XDG_RUNTIME_DIR ${label}, a second launch is handed over through that socket`,
          exit.code === 0 && windows.length === 1 && logOf(s).includes('hand-over surfaced window'),
          `secondary exit ${exit.code ?? exit.signal}; ${windows.length} main window(s)`);
        const leftByHandOver = privates().filter((name) => !beforeHandOver.has(name));
        check(`OQ-248: with XDG_RUNTIME_DIR ${label}, the instance's socket sits in a private directory of its own below the temporary directory, and the handed-over launch leaves no directory of its own`,
          isPrivate && leftByHandOver.length === 0, `endpoint directory ${own}${isPrivate ? '' : ' (not a per-attempt private directory)'}; left by the handed-over launch ${JSON.stringify(leftByHandOver)}`);
        await closeAll();
        check(`REQ-STARTUP-145: with XDG_RUNTIME_DIR ${label}, the ended launch leaves no socket behind, here or in the working directory`,
          !existsSync(endpoint) && strays().length === 0, `endpoint ${existsSync(endpoint) ? 'still present' : 'removed'}; strays ${JSON.stringify(strays())}`);
        // Here the socket can only be below the temporary directory, so whatever directory holds it is the instance's to remove.
        check(`OQ-248: with XDG_RUNTIME_DIR ${label}, the ended instance takes its private directory with it`,
          !existsSync(own), `${own} ${existsSync(own) ? 'still present' : 'removed'}`);
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 13c — relative XDG base directories are ignored, as the XDG Base Directory Specification says (REQ-STARTUP-145).
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    /*
     * Until fin30 `xdgBaseDirectory` passed a relative value through, so a launch with `XDG_DATA_HOME=rel-data` kept its
     * machine identifier, its instance record and its workspace stores under `<working directory>/rel-data/rotaris`, this
     * proof's `apps/desktop` (`docs/archive/defects/a-relative-xdg-config-home-or-xdg-data-home-is-used-as-it-stands.md`).
     * Now both variables are ignored and the launch takes the defaults below the scratch HOME the harness gives it.
     *
     * What this asserts is the product's own per-user state (`resolveUserDirs`, `resolvePreferenceRoot`) and, since fin34,
     * Chromium's own profile too: until then main never placed it, so Chromium put it at `$XDG_CONFIG_HOME/<name>` taken as
     * it stands, `rel-config/Electron` here, and this scenario reported it without failing. Main now places it below the
     * data directory before `app` is ready (`placeChromiumProfile`), and the second check below fails a launch that writes
     * it anywhere else (`docs/archive/defects/electrons-own-profile-is-written-outside-the-per-user-directories.md`).
     */
    if (process.platform === 'win32' || process.platform === 'darwin') {
      skip('REQ-STARTUP-145: a relative XDG base directory is ignored', `${process.platform} reads no XDG base-directory variable`);
    } else {
      // The product's own directories under each relative value: the data directory and the configuration directory.
      const relative = ['rel-config', 'rel-data'];
      const ours = [join('rel-data', 'rotaris'), join('rel-config', 'rotaris')];
      const strays = () => relative.filter((name) => existsSync(join(appDirectory, name)));
      const oursMade = () => ours.filter((name) => existsSync(join(appDirectory, name)));
      const before = strays();
      try {
        const s = await launch('relative-xdg', { workspace: A, extra: { XDG_CONFIG_HOME: 'rel-config', XDG_DATA_HOME: 'rel-data' } });
        const home = scratchHomeFor(s.local);
        const dataDir = join(home, '.local', 'share', 'rotaris');
        // The store is opened after the window paints, so it is waited for rather than read at once.
        const began = Date.now();
        while (findDatabases(join(dataDir, 'workspaces')).length === 0 && Date.now() - began < 30_000) await sleep(200);
        const stores = findDatabases(join(dataDir, 'workspaces'));
        const made = oursMade();
        check('REQ-STARTUP-145: a launch with relative XDG_CONFIG_HOME and XDG_DATA_HOME keeps its per-user state under its home, never under the working directory',
          stores.length === 1 && existsSync(join(dataDir, 'machine-id')) && existsSync(join(dataDir, 'instance.json')) && made.length === 0,
          `${stores.length} store(s) under ${dataDir}; machine-id ${existsSync(join(dataDir, 'machine-id')) ? 'there' : 'missing'}; the product's own made in the working directory: ${JSON.stringify(made)}`);
        await closeAll();
        // Read once the launch has ended: Chromium writes `Local State` as it shuts down, not when it starts.
        // A system library that takes a relative XDG_CONFIG_HOME as it stands (IBus's `ibus/bus`, measured 2026-11-21;
        // libpulse's `pulse/cookie` likewise) may write there too; that is neither the product's directory nor Chromium's profile, which is
        // recognised by its own files or by Electron's `<name>` directory.
        const relConfig = join(appDirectory, 'rel-config');
        const underRelConfig = existsSync(relConfig) ? readdirSync(relConfig, { recursive: true }).map(String) : [];
        const strayProfile = underRelConfig.filter((p) => /(^|[\\/])(Local State|Preferences|Crashpad)$/.test(p) || /^(Electron|rotaris|Rotaris)$/.test(p));
        const chromiumProfile = join(dataDir, 'chromium');
        const profileEntries = existsSync(chromiumProfile) ? readdirSync(chromiumProfile) : [];
        check('REQ-STARTUP-145: Chromium\'s own profile is written below the machine-local data directory, never at $XDG_CONFIG_HOME/<name> under the working directory',
          strayProfile.length === 0 && profileEntries.includes('Local State') && profileEntries.includes('Preferences'),
          `under rel-config: ${JSON.stringify(underRelConfig)}; ${chromiumProfile}: ${JSON.stringify(profileEntries)}`);
      } finally {
        // Whatever an unrepaired build made in the working directory is not left in the repository.
        for (const name of strays()) if (!before.includes(name)) rmSync(join(appDirectory, name), { recursive: true, force: true });
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 8b — a switch away from a workspace whose initialization run is under way (REQ-WORKSPACE-013).
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    /*
     * Before the repair nothing in main cancelled the outgoing workspace's run: its setup went on for its whole 90 s, the
     * replacement's own setup was refused as already running, and a return to the first project resolved nothing
     * (`docs/archive/defects/a-workspace-switch-never-cancels-the-outgoing-initialization-run.md`). And with the
     * cancellation alone, the replacement's setup could still meet the outgoing one ending in the run host's one slot,
     * whose statuses carry no workspace (`docs/archive/defects/a-closed-workspaces-run-can-clear-the-reopened-workspaces-setup-listener.md`).
     */
    const s = await launch('init-switch', { workspace: INIT_SLOW, folders: [INIT_QUICK, INIT_SLOW] });
    const startedFor = (name) => (logOf(s).match(new RegExp(`mcp setup: started for [^\\n]*${name}`, 'g')) ?? []).length;
    const waitUntil = async (predicate, timeoutMs) => {
      const began = Date.now();
      while (!predicate()) {
        if (Date.now() - began > timeoutMs) return false;
        await sleep(100);
      }
      return true;
    };
    const slowStarted = await waitUntil(() => startedFor('init-slow') === 1 && pidIn(join(INIT_SLOW, '.stand-in-create.pid')) > 0, 30_000);
    if (!slowStarted) {
      skip('REQ-WORKSPACE-013: a switch cancels the outgoing workspace\'s initialization run', `the first project's setup never started within 30 s, so there was no run to cancel (log tail: ${JSON.stringify(logOf(s).slice(-600))})`);
    } else {
      const pid = pidIn(join(INIT_SLOW, '.stand-in-create.pid'));
      await s.driver.command({ kind: 'workspace.choose' });
      // The switch has closed the outgoing window by the time the command answers, so the cancellation was asked before now.
      const answeredAt = Date.now();
      const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
      const ended = await waitUntil(() => !alive(), 5_000);
      const endedAfter = Date.now() - answeredAt;
      await waitUntil(() => /mcp setup: (cancelled|completed|failed) /.test(logOf(s)), 10_000);
      let log = logOf(s);
      check('REQ-WORKSPACE-013 / REQ-WORKSPACE-109: switching away cancels the outgoing workspace\'s initialization run',
        /initialization: [^\n]*init-slow was closed while its run was under way/.test(log) && log.includes('mcp setup: cancellation requested') && log.includes('mcp setup: cancelled'),
        `closed-while-running ${/init-slow was closed while its run was under way/.test(log) ? 'logged' : 'NOT logged'}; cancellation ${log.includes('mcp setup: cancellation requested') ? 'requested' : 'NEVER requested'}; setup ${log.match(/mcp setup: (cancelled|completed|failed) /)?.[1] ?? 'still running'}`);
      check('REQ-WORKSPACE-092: nothing the cancelled step launched is still running 5 s later',
        ended,
        ended ? `the stand-in's project create (pid ${pid}) had ended ${endedAfter} ms after the switch answered` : `pid ${pid} was still running 5 s after the switch answered`);
      const slowFile = readFileSync(join(INIT_SLOW, '.rotaris', 'agents.yaml'), 'utf8');
      check('REQ-WORKSPACE-013: nothing is recorded for the cancelled run, so its task stays pending',
        !slowFile.includes('code-intelligence-setup') && !slowFile.includes('last_run'),
        `the outgoing workspace's file ${slowFile.includes('initialization:') ? `carries ${JSON.stringify(slowFile.slice(slowFile.indexOf('initialization:')))}` : 'carries no initialization section'}`);
      const quickRecorded = await waitUntil(() => readFileSync(join(INIT_QUICK, '.rotaris', 'agents.yaml'), 'utf8').includes('code-intelligence-setup'), 30_000);
      // The coordinator logs a run's outcome once the run has ended, which is after its recording has landed, so the file
      // can carry the outcome a few ms before the log says it: wait for the log line too before reading it.
      const quickLogged = () => { const l = logOf(s); const at = l.search(/mcp setup: started for [^\n]*init-quick/); return at >= 0 && /code-intelligence-setup → (success|failure)/.test(l.slice(at)); };
      await waitUntil(quickLogged, 10_000);
      log = logOf(s);
      check('REQ-WORKSPACE-013 / REQ-WORKSPACE-084 / REQ-WORKSPACE-109: the replacement resolves its own workspace, and its run is followed to its own recorded outcome',
        quickRecorded && startedFor('init-quick') === 1 && /code-intelligence-setup → success/.test(log.slice(log.search(/mcp setup: started for [^\n]*init-quick/))),
        `the replacement's setup ${startedFor('init-quick') === 1 ? 'started' : `started ${startedFor('init-quick')} time(s)`}${/init-quick waits for the setup under way to end/.test(log) ? ', once the outgoing setup had ended' : ''}; its outcome is ${quickRecorded ? 'recorded' : 'NOT recorded'}${/code-intelligence-setup → success/.test(log.slice(log.search(/mcp setup: started for [^\n]*init-quick/))) ? '' : ', and the log after its start says no success'}${/not a local launch/.test(log) ? '; a start was refused and reported as "not a local launch"' : ''}`);
      await s.driver.command({ kind: 'workspace.choose' });
      const resolvedAgain = await waitUntil(() => startedFor('init-slow') === 2, 30_000);
      check('REQ-WORKSPACE-102: a return to the first project is a new open, with its own automatic resolution',
        resolvedAgain,
        resolvedAgain ? 'the pending task started again when the first project was opened again' : `the first project's setup started ${startedFor('init-slow')} time(s)`);
    }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 8c — a start the run host refuses, its one setup slot taken by the MCP category's setup (REQ-WORKSPACE-093/094).
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    /*
     * The coordinator's own setups are one at a time (8b), but the MCP settings category's setup (REQ-MCP-112) takes the
     * run host's one slot too, and a coordinator run starting beside it is refused `mcp.setup.running`. Before the repair
     * every refusal was reported as REQ-WORKSPACE-094's non-retryable "not a local launch", for an entry that is one
     * (`docs/archive/defects/a-refused-setup-start-is-reported-as-not-a-local-launch.md`). The order: the open's background
     * run holds `create`; Cancel ends it; the category's setup starts and holds `create`; Initialize starts the task.
     * The Cancel is read for REQ-WORKSPACE-092's words on the step it stopped.
     */
    const s = await launch('init-held', { workspace: INIT_HELD });
    const startedFor = () => (logOf(s).match(/mcp setup: started for [^\n]*init-held/g) ?? []).length;
    const outcomes = () => logOf(s).match(/initialization: code-intelligence-setup → [^\n]*/g) ?? [];
    const waitUntil = async (predicate, timeoutMs) => {
      const began = Date.now();
      while (!predicate()) {
        if (Date.now() - began > timeoutMs) return false;
        await sleep(100);
      }
      return true;
    };
    const backgroundStarted = await waitUntil(() => startedFor() === 1 && pidIn(join(INIT_HELD, '.stand-in-create.pid')) > 0, 30_000);
    if (!backgroundStarted) {
      skip('REQ-WORKSPACE-093 / REQ-WORKSPACE-094: a refused setup start is a retryable failure', `the open's background setup never started within 30 s (log tail: ${JSON.stringify(logOf(s).slice(-600))})`);
    } else {
      await s.driver.command({ kind: 'initialization.cancel' });
      const cancelled = await waitUntil(() => outcomes().length === 1, 15_000);
      // The run host wrote its own sentence for the step it stopped; this domain reports REQ-WORKSPACE-092's
      // (`docs/archive/defects/a-stopped-setup-step-is-not-reported-in-req-workspace-092s-words.md`).
      check('REQ-WORKSPACE-092 / REQ-WORKSPACE-093: a step stopped by Cancel is reported as "Setup was stopped before this step finished."',
        (outcomes()[0] ?? '').endsWith("→ failure — Code intelligence could not create this project's configuration: Setup was stopped before this step finished.")
          && /mcp setup: create failed — cancelled while running/.test(logOf(s)),
        cancelled ? `the cancelled run ended: ${JSON.stringify((outcomes()[0] ?? '').slice(0, 320))}` : 'the background run never ended after Cancel');
      const categoryStart = await s.driver.command({ kind: 'mcp.setup', action: 'start' });
      const categoryHolds = await waitUntil(() => startedFor() === 2, 15_000);
      if (!cancelled || !categoryHolds) {
        skip('REQ-WORKSPACE-093 / REQ-WORKSPACE-094: a refused setup start is a retryable failure', `the background run ${cancelled ? 'was cancelled' : 'never ended after Cancel'}, and the category's setup ${categoryHolds ? 'started' : `did not start (${JSON.stringify(categoryStart).slice(0, 300)})`}`);
      } else {
        const initialize = await s.driver.command({ kind: 'initialization.start' });
        const ended = await waitUntil(() => outcomes().length === 2, 15_000);
        const line = outcomes()[1] ?? '';
        const read = await s.driver.command({ kind: 'initialization.read' });
        const task = read?.value?.report?.tasks?.find((t) => t.id === 'code-intelligence-setup');
        check('REQ-WORKSPACE-093 / REQ-WORKSPACE-094: a start refused because the MCP category\'s setup holds the slot fails retryably, in the refusal\'s own words, and not as "not a local launch"',
          ended && /refused code-intelligence-setup's setup start [^\n]*\(mcp\.setup\.running: /.test(logOf(s))
            && line.includes("→ failure — Code intelligence could not complete this project's setup: A code-intelligence setup is already running")
            && !/not a local launch/.test(logOf(s)) && task?.retryable === true && task?.summary === 'Code intelligence setup did not complete for this project. It runs again the next time this workspace is opened.',
          `Initialize answered ${JSON.stringify(initialize).slice(0, 120)}; the task ${ended ? `ended: ${JSON.stringify(line.slice(0, 320))}` : 'never ended'}; retryable ${String(task?.retryable)}; summary ${JSON.stringify(task?.summary ?? null)}${/not a local launch/.test(logOf(s)) ? '; the log says "not a local launch"' : ''}`);
      }
      await s.driver.command({ kind: 'mcp.setup', action: 'cancel' });
      await waitUntil(() => (logOf(s).match(/mcp setup: cancelled /g) ?? []).length >= 2, 10_000);
    }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 8d — the run host lost while a setup is under way, another workspace's setup queued behind it (REQ-WORKSPACE-084/109).
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    /*
     * The coordinator's setups are one at a time, and a follow ended only on the run host's `finished` status. Main never
     * forks the run host again, so with the run host gone that status could never come: the run under way never ended and
     * every later workspace's setup waited behind it for the life of the process
     * (`docs/archive/defects/nothing-bounds-the-wait-of-a-setup-queued-behind-one-that-never-finishes.md`). The run host is
     * found as the nearest Electron utility process above the stand-in's `project create`, and killed.
     */
    const s = await launch('init-host-lost', { workspace: INIT_LOST, folders: [INIT_QUEUED] });
    const startedFor = (name) => (logOf(s).match(new RegExp(`mcp setup: started for [^\\n]*${name}`, 'g')) ?? []).length;
    const outcomes = () => logOf(s).match(/initialization: code-intelligence-setup → [^\n]*/g) ?? [];
    const waitUntil = async (predicate, timeoutMs) => {
      const began = Date.now();
      while (!predicate()) {
        if (Date.now() - began > timeoutMs) return false;
        await sleep(100);
      }
      return true;
    };
    /** The nearest ancestor of `pid` that is an Electron utility process — the run host, which launched the setup step. */
    const utilityAbove = (pid) => {
      let at = pid;
      for (let depth = 0; depth < 8; depth += 1) {
        let stat;
        try { stat = readFileSync(`/proc/${at}/stat`, 'utf8'); } catch { return null; }
        const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
        if (!(parent > 1)) return null;
        let cmdline = '';
        try { cmdline = readFileSync(`/proc/${parent}/cmdline`, 'utf8'); } catch { return null; }
        if (cmdline.includes('--type=utility')) return parent;
        at = parent;
      }
      return null;
    };
    const lostStarted = await waitUntil(() => startedFor('init-lost') === 1 && pidIn(join(INIT_LOST, '.stand-in-create.pid')) > 0, 30_000);
    const createPid = lostStarted ? pidIn(join(INIT_LOST, '.stand-in-create.pid')) : 0;
    let queued = false;
    if (lostStarted) {
      await s.driver.command({ kind: 'workspace.choose', newWindow: true });
      queued = await waitUntil(() => /init-queued waits for the setup under way to end/.test(logOf(s)), 30_000);
    }
    const host = lostStarted && process.platform === 'linux' ? utilityAbove(createPid) : null;
    if (!lostStarted || !queued || host === null) {
      skip('REQ-WORKSPACE-084 / REQ-WORKSPACE-109: a setup whose run host is lost ends, and the setup queued behind it is attempted',
        !lostStarted ? `the first project's setup never started within 30 s (log tail: ${JSON.stringify(logOf(s).slice(-600))})`
          : !queued ? 'the second window\'s setup never queued behind the first'
            : `no run host was found above the stand-in's project create (pid ${createPid}${process.platform === 'linux' ? '' : `; /proc is Linux's, and this is ${process.platform}`})`);
    } else {
      process.kill(host, 'SIGKILL');
      const killedAt = Date.now();
      const lostEnded = await waitUntil(() => outcomes().length >= 1, 10_000);
      const lostAfter = Date.now() - killedAt;
      // The queued run's start then goes to a run host that is gone, and ends within the request's own 15 s bound.
      const queuedEnded = await waitUntil(() => outcomes().length >= 2, 30_000);
      const log = logOf(s);
      const [lost = '', next = ''] = outcomes();
      check('REQ-WORKSPACE-084 / REQ-WORKSPACE-093 / REQ-WORKSPACE-109: a setup whose run host is lost ends as a retryable failure, and the setup queued behind it is then attempted',
        lostEnded && queuedEnded && /initialization: the run host exited \(\d+\) while code-intelligence-setup's setup was under way/.test(log)
          && lost.endsWith("→ failure — Code intelligence could not create this project's configuration: the run host exited before the setup finished.")
          && next.includes('→ failure'),
        `run host pid ${host} killed; the lost setup's run ${lostEnded ? `ended ${lostAfter} ms later: ${JSON.stringify(lost.slice(0, 260))}` : 'NEVER ended'}; the queued run ${queuedEnded ? `ended: ${JSON.stringify(next.slice(0, 260))}` : 'NEVER ended'}`);
      // The queued run's start goes to a run host that is gone, and since OQ-462 (3) that request is refused at once
      // (`runHost.gone`) rather than left unanswered: REQ-WORKSPACE-093's retryable failure in this task's own words, its
      // summary the banner's (REQ-WORKSPACE-103), never REQ-WORKSPACE-084's generic "ended without reporting an outcome"
      // (`docs/archive/defects/a-setup-start-the-run-host-never-answers-is-reported-as-a-task-with-no-outcome.md`). The
      // unanswered start itself is `initialization.test.ts`'s.
      await s.driver.useWindow('init-queued');
      const queuedRead = await s.driver.command({ kind: 'initialization.read' });
      await s.driver.useWindow();
      const queuedTask = queuedRead?.value?.report?.tasks?.find((t) => t.id === 'code-intelligence-setup');
      check('REQ-WORKSPACE-084 / REQ-WORKSPACE-093 / REQ-WORKSPACE-103: a setup start sent to a run host that is gone fails retryably in REQ-WORKSPACE-093\'s summary, not as a task with no outcome',
        queuedEnded && /the run host refused code-intelligence-setup's setup start [^\n]*\(runHost\.gone: /.test(log)
          && next.includes("→ failure — Code intelligence could not complete this project's setup: The run host has stopped; no run can start until the application is restarted")
          && !/ended without reporting an outcome/.test(log) && queuedTask?.retryable === true
          && queuedTask?.summary === 'Code intelligence setup did not complete for this project. It runs again the next time this workspace is opened.',
        `the queued run ${queuedEnded ? `ended: ${JSON.stringify(next.slice(0, 260))}` : 'NEVER ended'}; its report reads retryable ${String(queuedTask?.retryable)}, summary ${JSON.stringify(queuedTask?.summary ?? null)}${/ended without reporting an outcome/.test(log) ? '; the log says "ended without reporting an outcome"' : ''}`);
    }
    // Nothing in main ends a step's processes when the run host that launched them is killed (OQ-169): end the stand-in here.
    if (createPid > 0) { try { process.kill(createPid, 'SIGKILL'); } catch { /* already gone */ } }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 8e — two main windows, one per project (PD-SHELL-001): each window's initialization is its own (REQ-WORKSPACE-013/105).
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    /*
     * The coordinator held one "active" root, the one opened last, and answered every window's `initialization.*` with it;
     * channel 12 reached every window; and main addressed the setup port by the focused window's workspace
     * (`docs/archive/defects/initialization-answers-for-the-last-opened-workspace-not-the-asking-window.md`). Here the first
     * window's setup holds `create`, the second window opens on another project, focused and opened last, and its setup
     * queues behind the first. The first window then reads its state and presses Cancel: before the repair the read
     * answered the second project's state, and the Cancel cancelled the second project's queued run while the first
     * project's setup ran on for its 90 s.
     */
    const s = await launch('init-two-windows', { workspace: INIT_TWO_A, folders: [INIT_TWO_B] });
    const startedFor = (name) => (logOf(s).match(new RegExp(`mcp setup: started for [^\\n]*${name}`, 'g')) ?? []).length;
    const waitUntil = async (predicate, timeoutMs) => {
      const began = Date.now();
      while (!predicate()) {
        if (Date.now() - began > timeoutMs) return false;
        await sleep(100);
      }
      return true;
    };
    const firstStarted = await waitUntil(() => startedFor('init-two-a') === 1 && pidIn(join(INIT_TWO_A, '.stand-in-create.pid')) > 0, 30_000);
    const pid = firstStarted ? pidIn(join(INIT_TWO_A, '.stand-in-create.pid')) : 0;
    let queued = false;
    if (firstStarted) {
      await s.driver.command({ kind: 'workspace.choose', newWindow: true });
      queued = await waitUntil(() => /init-two-b waits for the setup under way to end/.test(logOf(s)), 30_000);
    }
    if (!firstStarted || !queued) {
      skip('PD-SHELL-001 / REQ-WORKSPACE-013 / REQ-WORKSPACE-105: each of two windows reads and cancels its own workspace\'s initialization',
        !firstStarted ? `the first project's setup never started within 30 s (log tail: ${JSON.stringify(logOf(s).slice(-600))})` : 'the second window\'s setup never queued behind the first');
    } else {
      const windows = await windowsOf(s.driver);
      await s.driver.useWindow('init-two-a');
      const readA = await s.driver.command({ kind: 'initialization.read' });
      await s.driver.useWindow('init-two-b');
      const readB = await s.driver.command({ kind: 'initialization.read' });
      // `lastRun` is null for a workspace never initialized, so absence is told from it by the view itself.
      const lastRunA = readA?.value?.view === undefined ? 'absent' : readA.value.view.lastRun;
      const lastRunB = readB?.value?.view === undefined ? 'absent' : readB.value.view.lastRun;
      check('PD-SHELL-001 / REQ-WORKSPACE-105: each window reads its own workspace\'s initialization state, whichever was opened last',
        windows.length === 2 && lastRunA === null && lastRunB === '2026-09-01T00:00:00.000+00:00',
        `${windows.length} main window(s), the second opened last${windows[0]?.workspace?.endsWith('init-two-b') ? ' and focused' : ''}; the first window read lastRun ${JSON.stringify(lastRunA)} (its project was never initialized), the second ${JSON.stringify(lastRunB)}`);
      // The first window's Cancel, pressed while the second window is the one opened last.
      await s.driver.useWindow('init-two-a');
      await s.driver.command({ kind: 'initialization.cancel' });
      const answeredAt = Date.now();
      const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
      const ended = await waitUntil(() => !alive(), 5_000);
      const endedAfter = Date.now() - answeredAt;
      const recorded = await waitUntil(() => readFileSync(join(INIT_TWO_B, '.rotaris', 'agents.yaml'), 'utf8').includes('code-intelligence-setup'), 30_000);
      const log = logOf(s);
      const fileA = readFileSync(join(INIT_TWO_A, '.rotaris', 'agents.yaml'), 'utf8');
      const fileB = readFileSync(join(INIT_TWO_B, '.rotaris', 'agents.yaml'), 'utf8');
      check('PD-SHELL-001 / REQ-WORKSPACE-013 / REQ-WORKSPACE-092 / REQ-WORKSPACE-109: the first window\'s Cancel cancels the first workspace\'s run and setup, and the second workspace\'s queued setup then runs to its own recorded outcome',
        ended && recorded && log.includes('mcp setup: cancellation requested') && startedFor('init-two-b') === 1
          && fileB.includes('code-intelligence-setup') && !fileA.includes('code-intelligence-setup'),
        `the first project's create (pid ${pid}) ${ended ? `ended ${endedAfter} ms after the Cancel answered` : 'was STILL running 5 s after the Cancel'}; cancellation ${log.includes('mcp setup: cancellation requested') ? 'requested' : 'NEVER requested'}; the second project's setup started ${startedFor('init-two-b')} time(s) and its outcome is ${recorded ? `recorded (${JSON.stringify(fileB.slice(fileB.indexOf('initialization:')).slice(0, 160))})` : 'NOT recorded'}${/init-two-b was closed|cancelled before it started/.test(log) ? '; the second project\'s run was cancelled instead' : ''}`);
    }
    if (pid > 0) { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 8f — an orderly quit while a setup step, and a process it started, are running (REQ-WORKSPACE-092/109).
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    /*
     * The run host's `shutdown` never reached the setup: the host exited with the step still running, and the step and
     * what it had launched outlived the application, while the close's cancellation, sent to a run host already going,
     * was logged as a warning
     * (`docs/archive/defects/an-orderly-quit-during-the-background-setup-warns-its-cancellation-could-not-be-delivered.md`).
     * Here the stand-in holds `create` and has started a process of its own, and both ignore the ask to terminate, so
     * only the shutdown's force-kill of the step's process group ends them. Measured with `dispatch`'s call to
     * `McpHost.endSetup` replaced by `Promise.resolve()`: the quit took 144 ms and both were still running 5 s after it.
     */
    const s = await launch('init-quit', { workspace: INIT_QUIT });
    const waitUntil = async (predicate, timeoutMs) => {
      const began = Date.now();
      while (!predicate()) {
        if (Date.now() - began > timeoutMs) return false;
        await sleep(100);
      }
      return true;
    };
    const createFile = join(INIT_QUIT, '.stand-in-create.pid');
    const descendantFile = join(INIT_QUIT, '.stand-in-descendant.pid');
    const running = await waitUntil(() => /mcp setup: started for [^\n]*init-quit/.test(logOf(s)) && pidIn(createFile) > 0 && pidIn(descendantFile) > 0, 30_000);
    const pids = running ? [pidIn(createFile), pidIn(descendantFile)] : [];
    /** Whether a process still runs: present, and not a zombie (one ended whose parent has not reaped it yet). */
    const alive = (pid) => {
      if (process.platform === 'linux') {
        let stat;
        try { stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); } catch { return false; }
        return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
      }
      try { process.kill(pid, 0); return true; } catch { return false; }
    };
    if (!running || !pids.every(alive)) {
      skip('REQ-WORKSPACE-092 / REQ-WORKSPACE-109: an orderly quit during a setup step ends the step and what it started',
        !running ? `the stand-in's create and its descendant never both ran within 30 s (log tail: ${JSON.stringify(logOf(s).slice(-600))})` : `of the stand-in's pids ${JSON.stringify(pids)} one had already ended before the quit`);
    } else {
      const quitAt = Date.now();
      await s.driver.quit();
      const exit = await exitWithin(s.child, 15_000);
      const exitedAfter = Date.now() - quitAt;
      if (exit !== null) await sleep(5_000);
      const left = pids.filter(alive);
      const log = logOf(s);
      const undelivered = log.split('\n').filter((l) => /\] warning /.test(l) && l.includes('could not be delivered'));
      check('REQ-WORKSPACE-092 / REQ-WORKSPACE-109: an orderly quit during a setup step completes within 5000 ms, and neither the step nor a process it started is running 5 s later',
        exit !== null && exitedAfter <= 5_000 && left.length === 0 && log.includes("mcp setup: ended by the run host's shutdown"),
        `the quit ${exit === null ? 'did NOT end the app within 15 s' : `ended the app in ${exitedAfter} ms (${exit.code ?? exit.signal})`}; the run host's shutdown ${log.includes("mcp setup: ended by the run host's shutdown") ? 'ended the setup' : 'NEVER reached the setup'}; 5 s after the exit ${left.length === 0 ? `neither the step (pid ${pids[0]}) nor its descendant (pid ${pids[1]}) is running` : `still running: ${JSON.stringify(left)}`}`);
      check('PD-MONITOR-002: the close\'s cancellation, undeliverable at the quit, is not reported as a fault',
        undelivered.length === 0,
        undelivered.length === 0 ? `no warning that a cancellation could not be delivered${/did not reach the run host at the quit/.test(log) ? ' (it was said at info, as expected at a quit)' : ''}` : `warned: ${JSON.stringify(undelivered[0].slice(0, 300))}`);
    }
    for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 8g — the setup's step details in this domain's words (REQ-WORKSPACE-091/092/093), the run host's kept for the MCP category.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    /*
     * The coordinator passed the run host's own sentences through as the steps' details: "the project already exists (its
     * marker file is present); …", "skipped: the workspace contains no file the runtime indexes" and "exited with code N;
     * its last output: …" (`docs/archive/defects/the-other-setup-step-details-are-not-in-req-workspace-091-092s-words.md`).
     * Four projects: one carrying the runtime's marker (and a source file, so its other steps run), its documentation-only
     * twin whose every step ends inside the run host's start (recorded as
     * `docs/archive/defects/a-setup-that-finishes-before-its-start-is-answered-is-never-seen-to-finish.md`), one
     * holding documentation only whose stand-in creation reports itself, and one whose creation writes to both streams and exits 3.
     */
    const waitUntil = async (predicate, timeoutMs) => {
      const began = Date.now();
      while (!predicate()) {
        if (Date.now() - began > timeoutMs) return false;
        await sleep(100);
      }
      return true;
    };
    const outcome = (s) => logOf(s).match(/initialization: code-intelligence-setup → [^\n]*/)?.[0] ?? null;
    const NO_SYMBOLS = 'No source files found, so there are no symbols to index.';
    const NO_MEMORY = 'No source files found, so no memory layout was seeded.';
    {
      const s = await launch('init-marker', { workspace: INIT_MARKER });
      const ended = await waitUntil(() => outcome(s) !== null, 30_000);
      const read = await s.driver.command({ kind: 'initialization.read' });
      const task = read?.value?.report?.tasks?.find((t) => t.id === 'code-intelligence-setup');
      const details = (task?.steps ?? []).map((step) => step.detail);
      check('REQ-WORKSPACE-091 / REQ-WORKSPACE-092: creation with the marker present reports "project file already exists; left as is", and a step that wrote nothing an empty detail',
        ended && task?.status === 'success' && JSON.stringify(details) === JSON.stringify(['project file already exists; left as is', '', ''])
          && /mcp setup: create succeeded — the project already exists/.test(logOf(s)),
        `the run ${ended ? `ended: ${JSON.stringify(outcome(s))}` : 'NEVER ended'}; its step details ${JSON.stringify(details)}; the run host's own words ${/mcp setup: create succeeded — the project already exists/.test(logOf(s)) ? 'kept in its log line' : 'NOT in its log line'}`);
    }
    {
      // REQ-WORKSPACE-109/084/103: a documentation-only project carrying the marker — creation skipped on it, indexing and
      // seeding skipped for no code — all three steps and the finished status before main's start request is answered.
      // The run ended at SETUP_FOLLOW_BOUND_MS (2235 s) as a retryable failure before the repair; it ends at once now.
      const began = Date.now();
      const s = await launch('init-docs-marker', { workspace: INIT_DOCS_MARKER });
      const ended = await waitUntil(() => outcome(s) !== null, 15_000);
      const tookMs = Date.now() - began;
      const read = await s.driver.command({ kind: 'initialization.read' });
      const task = read?.value?.report?.tasks?.find((t) => t.id === 'code-intelligence-setup');
      const details = (task?.steps ?? []).map((step) => step.detail);
      const log = logOf(s);
      check('REQ-WORKSPACE-109 / REQ-WORKSPACE-084: a setup whose every step ends before its start is answered is seen to finish — the three steps and the non-code summary within seconds, not at the follow\'s bound',
        ended && task?.status === 'success' && JSON.stringify(details) === JSON.stringify(['project file already exists; left as is', NO_SYMBOLS, NO_MEMORY])
          && task?.summary === 'Code intelligence is set up for this project. No symbols were indexed because the workspace contains documentation only.'
          && /mcp setup: completed — /.test(log) && !/no finished status/.test(log),
        `the run ${ended ? `ended ${tookMs} ms after the launch began: ${JSON.stringify(outcome(s))}` : `had NOT ended ${tookMs} ms after the launch began`}; its steps ${JSON.stringify(details)}; its summary ${JSON.stringify(task?.summary ?? null)}; the run host ${/mcp setup: completed — /.test(log) ? 'logged its completion' : 'logged NO completion'}`);
    }
    {
      const s = await launch('init-says', { workspace: INIT_SAYS });
      const ended = await waitUntil(() => outcome(s) !== null, 30_000);
      const read = await s.driver.command({ kind: 'initialization.read' });
      const task = read?.value?.report?.tasks?.find((t) => t.id === 'code-intelligence-setup');
      const details = (task?.steps ?? []).map((step) => step.detail);
      check('REQ-WORKSPACE-091 / REQ-WORKSPACE-092: a succeeded step reads as its output, and the two stages a non-code workspace skips read their fixed sentences',
        ended && task?.status === 'success' && JSON.stringify(details) === JSON.stringify(['stand-in: project created', NO_SYMBOLS, NO_MEMORY])
          && /mcp setup: index skipped-no-code — skipped: the workspace contains no file the runtime indexes/.test(logOf(s)),
        `the run ${ended ? `ended: ${JSON.stringify(outcome(s))}` : 'NEVER ended'}; its step details ${JSON.stringify(details)}; the run host's own words ${/mcp setup: index skipped-no-code — skipped: the workspace/.test(logOf(s)) ? 'kept in its log line' : 'NOT in its log line'}`);
    }
    {
      const s = await launch('init-fails', { workspace: INIT_FAILS });
      const ended = await waitUntil(() => outcome(s) !== null, 30_000);
      const read = await s.driver.command({ kind: 'initialization.read' });
      const task = read?.value?.report?.tasks?.find((t) => t.id === 'code-intelligence-setup');
      const create = task?.steps?.[0]?.detail ?? '';
      const line = outcome(s) ?? '';
      check('REQ-WORKSPACE-092 / REQ-WORKSPACE-093: a stage that exits non-zero reads as its output\'s tail, non-ASCII intact and with no prefix, in its row and in the error',
        ended && task?.status === 'failure' && task?.retryable === true
          && create.includes('Sprache nicht erkannt — ä') && create.includes('no language could be configured') && !create.includes('exited with')
          && line.includes("→ failure — Code intelligence could not create this project's configuration: ") && !line.includes('exited with')
          && /mcp setup: create failed — exited with code 3; its last output: /.test(logOf(s)),
        `the run ${ended ? `ended: ${JSON.stringify(line.slice(0, 320))}` : 'NEVER ended'}; the creation row reads ${JSON.stringify(create.slice(0, 200))}; the run host's own words ${/mcp setup: create failed — exited with code 3/.test(logOf(s)) ? 'kept in its log line' : 'NOT in its log line'}`);
    }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 6 — the gate with the exact sentence. Left last: it needs a run, and a run leaves state behind.
  // ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = await launch('run-active', { workspace: A, folders: [B] });
    await sleep(1_200);
    /*
     * `session.start` CARRIES the prompt — the schema refuses a start without one, and the first run of this
     * file sent `{ kind: 'session.start' }`, was answered `command.malformed`, and skipped the only assertion
     * that checks a requirement's exact sentence. There is no separate prompt call to make afterwards.
     *
     * And the choose is issued immediately, with no sleep between: the gate reads `runs.active` from the run
     * host, so what must be true is that a run is in flight at that instant. A wait here would let a scripted
     * run finish first and turn a real gate into a passing no-op.
     */
    const started = await s.driver.command({ kind: 'session.start', prompt: 'Keep running while the gate is asked.' });
    if (started?.ok) {
      const answer = await s.driver.command({ kind: 'workspace.choose' });
      const declined = JSON.stringify(answer).includes('Finish the active run before opening another project.');
      const log = logOf(s);
      check('REQ-SHELL-021 gate 3: with a run active the flow is declined with the exact sentence and no chooser opens',
        declined && (log.match(/capture: project folder chooser/g) ?? []).length === 0,
        declined ? 'declined with the requirement’s own sentence, and the chooser never opened' : `the answer was ${JSON.stringify(answer).slice(0, 300)}`);
    } else {
      skip('REQ-SHELL-021 gate 3: the active-run decline', `no session could be started to make a run active (${JSON.stringify(started).slice(0, 200)})`);
    }
    skip('REQ-SHELL-021 gate 2: the worktree-integration decline',
      'the gate is built in its place between gates 1 and 3 (`apps/desktop/src/main/integration-guard.ts`, pinned by `main-windows.test.ts` and `integration-guard.test.ts`) and, since OQ-361 (ruled 2026-10-20, PD-SHELL-009 revision 3), is asked with the requesting window’s own workspace id and reads main’s own record of an integration it admitted, never a binding’s `merge_status`; but no worktree integration can run in this build — worktree integration is deferred, so main reads `noWorktreeIntegration` and the gate still cannot decline; the gate 3 check above passes through it');
    skip('REQ-STARTUP-043: a constructed-but-unshown window opens no network connection',
      'the add route shows its window in the same turn it builds it, so there is no observable unshown interval to measure from outside the process');
  }
} catch (cause) {
  /*
   * A harness error is a FAILURE OF THIS FILE and is reported as one, rather than being allowed to kill the
   * run. Twice now an exception after the sixteenth check took the process down with a stack trace, and the
   * eight assertions below it reported nothing — neither pass nor fail — which reads exactly like a shorter
   * proof. A proof that stops early must say so in the same place it says everything else.
   */
  check('the harness ran to the end', false, `it threw instead: ${cause instanceof Error ? cause.message : String(cause)}`);
} finally {
  await closeAll();
  const appeared = setupResidue(appDirectory).filter((name) => !residueBefore.includes(name));
  check('no launch opened the checkout: its `apps/desktop` gained no code-intelligence setup residue while the proof ran',
    appeared.length === 0,
    appeared.length === 0 ? `before ${JSON.stringify(residueBefore)}, after the same` : `${appeared.join(' and ')} appeared in ${appDirectory}`);
  writeFileSync(join(output, 'results.json'), `${JSON.stringify({ checks: results, failures }, null, 2)}\n`);
}

const passed = results.filter((r) => r.verdict === 'PASS').length;
const skipped = results.filter((r) => r.verdict === 'SKIP').length;
console.log(`\n${passed} passed, ${failures} failed, ${skipped} skipped — evidence in ${output}`);
process.exit(failures === 0 ? 0 : 1);
