// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
/**
 * `pnpm updater-proof` — the updater in the BUILT application, on the one path a development host can execute:
 * a launch that is not a released artifact performs no update check and issues no request (REQ-STARTUP-106,
 * REQ-STARTUP-114, REQ-STARTUP-150), and says so once, at `info`, in the application log (PD-MONITOR-002).
 *
 * How the absence is observed, twice over. (1) The application log: main writes exactly one `update check:` line per
 * main window shown, and on this launch that line says the build is not updatable and that no request is made; no
 * line names the feed endpoint. (2) The network: Electron is started with `--proxy-server=127.0.0.1:<port>` pointing
 * at a listener this script owns, so every request Chromium's network stack would make — `net.fetch` in main among
 * them — arrives here as a connection or a CONNECT, and the listener records each one. A launch that made the request
 * would show `api.github.com` in that record. The listener records nothing.
 *
 * The same sink holds the runtime to REQ-STARTUP-160 and REQ-SHELL-005: from launch to first paint and an orderly quit
 * it must record NO connection at all, not merely none for `github.com`. The first execution (2026-09-28) recorded one,
 * `CONNECT redirector.gvt1.com:443` — Electron's spellchecker fetching a Hunspell dictionary — and `main/runtime-requests.ts`
 * removed it; this check keeps that finding found. The launch also writes a Chromium net-log (`--log-net-log`), and the
 * report lists every http(s) URL it names, so a connection the sink records arrives with the request that made it.
 *
 * The launch's environment is fixed here rather than inherited from the operator's shell: `APPIMAGE` and
 * `ROTARIS_PORTABLE_ARTIFACT` are SET, to files that name other things, because both are inherited by every child of an
 * AppImage-hosted terminal or editor (or of a shell that ran the portable), and a source-tree launch must stay not
 * updatable whatever they say (REQ-STARTUP-106: no variable overrides the released-artifact test). A launch the
 * classification got wrong would show a flavour and a `GET` in its `update check:` line, and `api.github.com` at the sink.
 *
 * What this proof cannot show (IC-3; first-release-plan.md §4.6's first-execution note): a check that DOES go out, an
 * offer, a download, the installer or portable apply, and the restart, all of which need a packaged Windows artifact
 * launched from its own install directory or its own launcher. Those steps are decided by the unit tests beside
 * `apps/desktop/src/main/updater/` over fakes, and their first execution against a real artifact is owed to the next
 * Windows package. Nothing here fakes a Windows run.
 *
 * A second launch measures the other half of the same two variables (REQ-STARTUP-147; the defect note
 * `docs/archive/defects/the-artifact-variables-reach-the-products-own-child-processes.md`): each is true of the one launch whose artifact
 * runtime set it and of no process that launch starts, so main takes both out of its own environment before it forks
 * anything. The launch starts with both set, a scripted run in `autonomous` mode issues one `terminal` call that writes
 * the shell's environment to a file, and the file must carry neither variable — while still carrying the launch's
 * other variables, because the take removes those two names and nothing else. The terminal's shell is started by the
 * confinement service from the run host's environment, which is main's as forked; it is the end of the longest chain
 * a variable would travel (main → run host → tool shell), and every other spawn path in the run host — hooks, MCP
 * servers, the code-intelligence branch — starts from the same run-host environment. Read from a file the shell wrote
 * rather than from `/proc/<pid>/environ`, because Chromium rewrites its processes' title over the region that file
 * reads, so it shows neither the variables a utility process started with nor their absence.
 *
 * The same launch measures REQ-STARTUP-173's last sentence (PD-STARTUP-008, R-117): a build classified not updatable never
 * applies a pending update and leaves the record and its files exactly as it found them. Before it starts, a pending update
 * is planted under the launch's own per-user data directory (`<data>/updates/`, REQ-STARTUP-171) — a record, its version
 * directory with the manifest, the signature and the asset, plus what an updatable launch's cleanup would remove (another
 * version's `.partial`, the record's temporary file, an earlier build's hand-off record) — and after the quit every file
 * there must have the same name and the same SHA-256, and no file may have appeared. A development launch resolves the same
 * per-user directories an installed build does (`packages/platform/src/dirs.ts`), which is why it is measured here.
 *
 * A third launch measures PD-STARTUP-014's link-only build (R-117, the plan's Stage 3): a packaged build classified not
 * updatable that still checks. A development host cannot be the Debian package, so the launch carries the driver and
 * `ROTARIS_UPDATE_AS_PACKAGED=1`, a verification-only reading (`index.ts`, compiled out of a packaged bundle) that hands the
 * REAL classifier `packaged: true`; on Linux with `APPIMAGE` empty that is the Debian package's case. It moves no endpoint
 * (REQ-STARTUP-111): the request goes to the real feed host through the same proxy sink, which refuses it, so the check
 * fails silently (REQ-STARTUP-110). The sink must record EXACTLY ONE connection, `CONNECT api.github.com:443`, and the log
 * one `update check:` line naming the link-only build and the endpoint, then its silent failure — nothing else: no asset
 * host, no release page, no notice. On another platform the stage reads what that platform's packaged build is.
 *
 * The first launch carries no workspace, so it opens the directory it runs in (REQ-SHELL-010 (c)): a directory of the
 * proof's own, emptied before it and in no repository (`lib/working-directory.mjs`), which it is asserted to have opened.
 * Until plan `loc1` it ran in `apps/desktop`, opened the checkout and set up code intelligence in the product's source
 * (`docs/archive/defects/workspace-proof-and-updater-proof-launches-with-no-workspace-argument-open-the-checkout.md`).
 *
 *   node apps/desktop/scripts/updater-proof.mjs [--skip-build]
 *
 * Evidence: `.proof/updater-proof/` — the application log, the proxy record, the net-log and `report.json`.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { startApp } from './lib/driver.mjs';
import { overrunMessage, spawnBounded } from './lib/bounded-launch.mjs';
import { app, buildDesktop, cleanEnvironment, dataDirFor, electron, evidenceDirectory, hostSwitches, mainEntry, proofIsolationEnv } from './lib/harness.mjs';
import { answerThemeQuestion } from './lib/theme-answered.mjs';
import { assertOpenedGeneral, emptyWorkingDirectory, setupResidue } from './lib/working-directory.mjs';

const output = evidenceDirectory('updater-proof');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const skipBuild = process.argv.includes('--skip-build');
if (!skipBuild) buildDesktop(output);

const checks = [];
const check = (name, pass, detail) => { checks.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The proxy sink: records every connection and every request line it receives, answers nothing useful, closes. */
const connections = [];
const sink = createServer((socket) => {
  const entry = { at: new Date().toISOString(), from: `${socket.remoteAddress}:${socket.remotePort}`, firstLine: '' };
  connections.push(entry);
  socket.setEncoding('utf8');
  socket.once('data', (chunk) => { entry.firstLine = String(chunk).split(/\r?\n/)[0] ?? ''; socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n'); });
  socket.on('error', () => undefined);
});
await new Promise((resolve) => sink.listen(0, '127.0.0.1', resolve));
const port = sink.address().port;
console.log(`proxy sink listening on 127.0.0.1:${port}`);

/** What an AppImage-hosted editor and a shell the portable started would leave in a `pnpm dev`'s environment. */
const INHERITED_APPIMAGE = '/tmp/SomeEditor-x86_64.AppImage';
const INHERITED_PORTABLE = '/tmp/Rotaris-0.1.0-windows-x64-portable.exe';
const netLog = join(output, 'netlog.json');
// The launch carries no workspace, so it opens where it runs: here, never the checkout's `apps/desktop`.
const workingDirectory = emptyWorkingDirectory(join(output, 'working-directory'));
const residueBefore = setupResidue(app);

/**
 * REQ-STARTUP-173's last sentence: a pending update planted where the launch's own data directory puts it (`startApp`
 * isolates the launch at `<output>/local`). The version is far ahead of any the build declares, so an updatable build
 * would hold it; the asset is the one this host's flavour would select (REQ-STARTUP-108).
 */
const updatesDirectory = join(dataDirFor(join(output, 'local')), 'updates');
const PLANTED_VERSION = '9.9.9';
const plantedFlavour = process.platform === 'win32' ? { flavour: 'portable', platformKey: 'windows-x64', asset: `Rotaris-${PLANTED_VERSION}-windows-x64-portable.exe` } : { flavour: 'appimage', platformKey: 'linux-x86_64', asset: `Rotaris-${PLANTED_VERSION}-linux-x86_64.AppImage` };
const plantedAsset = Buffer.alloc(65_536, 7);
mkdirSync(join(updatesDirectory, PLANTED_VERSION), { recursive: true });
mkdirSync(join(updatesDirectory, '9.9.10'), { recursive: true });
writeFileSync(join(updatesDirectory, PLANTED_VERSION, 'SHA256SUMS.txt'), `${createHash('sha256').update(plantedAsset).digest('hex')}  ${plantedFlavour.asset}\n`);
writeFileSync(join(updatesDirectory, PLANTED_VERSION, 'SHA256SUMS.txt.sig'), Buffer.alloc(64, 1));
writeFileSync(join(updatesDirectory, PLANTED_VERSION, plantedFlavour.asset), plantedAsset);
writeFileSync(join(updatesDirectory, 'pending.json'), `${JSON.stringify({ schema: 1, version: PLANTED_VERSION, flavour: plantedFlavour.flavour, platformKey: plantedFlavour.platformKey, asset: { name: plantedFlavour.asset, size: plantedAsset.byteLength, sha256: createHash('sha256').update(plantedAsset).digest('hex') }, state: 'verified', downloadedBy: '0.1.0', verifiedAt: '2026-11-21T12:00:00.000Z', applyAttempts: 0 }, null, 2)}\n`);
writeFileSync(join(updatesDirectory, '9.9.10', `Rotaris-9.9.10.partial`), 'an interrupted download');
writeFileSync(join(updatesDirectory, 'pending.json.tmp'), '{');
writeFileSync(join(updatesDirectory, 'installer-handoff.json'), `${JSON.stringify({ schema: 1, version: PLANTED_VERSION, staging: join(output, 'rotaris-update-planted') })}\n`);
/** Every file under the updates directory: its relative name, size, SHA-256 and modification time. */
const snapshotUpdates = () => {
  const out = {};
  const walk = (dir, prefix) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const stat = statSync(path);
      if (stat.isDirectory()) walk(path, `${prefix}${name}/`);
      else out[`${prefix}${name}`] = { size: stat.size, sha256: createHash('sha256').update(readFileSync(path)).digest('hex'), mtimeMs: stat.mtimeMs };
    }
  };
  walk(updatesDirectory, '');
  return out;
};
const plantedBefore = snapshotUpdates();

const started = await startApp({
  root: output,
  cwd: workingDirectory,
  electronArgs: [`--proxy-server=127.0.0.1:${port}`, `--log-net-log=${netLog}`],
  extra: { ROTARIS_APP_LOG_LEVEL: 'info', APPIMAGE: INHERITED_APPIMAGE, ROTARIS_PORTABLE_ARTIFACT: INHERITED_PORTABLE },
});
let log = '';
try {
  await started.driver.waitFor('.app-shell', { timeoutMs: 60_000 });
  // The check is initiated from the post-show activation, so the line lands shortly after the window is shown;
  // wait for it rather than sleeping a fixed time, bounded.
  const deadline = Date.now() + 30_000;
  for (;;) {
    log = readFileSync(started.logFile, 'utf8');
    if (/update check: /.test(log) || Date.now() > deadline) break;
    await sleep(200);
  }
  // Give any request that WOULD have been made time to reach the sink, then quit through the ordinary path.
  await sleep(1_500);
  const before = started.driver;
  await before.quit();
  before.close();
  const exited = Date.now() + 30_000;
  while (Date.now() < exited) {
    try { process.kill(started.child.pid, 0); } catch { break; }
    await sleep(200);
  }
  log = readFileSync(started.logFile, 'utf8');
} finally {
  try { process.kill(started.child.pid); } catch { /* already gone */ }
  await new Promise((resolve) => sink.close(() => resolve()));
}

const lines = log.split('\n');
const checkLines = lines.filter((l) => l.includes('update check: '));
const notUpdatable = checkLines.filter((l) => /update check: this build is not updatable — .*; no request is made \(REQ-STARTUP-106\)/.test(l));
const requestLines = lines.filter((l) => /GET https:\/\/api\.github\.com/.test(l) || l.includes('REQ-STARTUP-105'));
const githubConnections = connections.filter((c) => /github\.com/i.test(c.firstLine));
/** Every http(s) or ws(s) URL the net-log names — what made a connection, when the sink records one. */
const netLogUrls = existsSync(netLog) ? [...new Set([...readFileSync(netLog, 'utf8').matchAll(/"url":"((?:https?|wss?):[^"]*)"/g)].map((m) => m[1]))] : [];

check('the application log carries exactly one `update check:` line — one main window, one activation (REQ-STARTUP-114)', checkLines.length === 1, `${checkLines.length} line(s)`);
check('that line says the build is not updatable and that no request is made (REQ-STARTUP-106)', notUpdatable.length === 1, notUpdatable[0] ?? checkLines[0] ?? '(none)');
check('with APPIMAGE and ROTARIS_PORTABLE_ARTIFACT set in the launch\'s environment, the reason is still the source-tree launch (REQ-STARTUP-106)', notUpdatable.length === 1 && !/appimage flavour|portable flavour/.test(log), `APPIMAGE=${INHERITED_APPIMAGE}, ROTARIS_PORTABLE_ARTIFACT=${INHERITED_PORTABLE}`);
check('the line names a development or source-tree launch as the reason', notUpdatable.some((l) => l.includes('development or source-tree launch')), notUpdatable[0] ?? '(none)');
check('the line is written at `info`, in the level column (PD-MONITOR-002)', notUpdatable.some((l) => /^\[main [^\]]+\] info\s+update check:/.test(l)), notUpdatable[0]?.slice(0, 60) ?? '(none)');
check('no line records a request to the feed endpoint (REQ-STARTUP-150)', requestLines.length === 0, `${requestLines.length} line(s)`);
check('the proxy sink saw no connection for github.com — no update request left the process (REQ-STARTUP-106)', githubConnections.length === 0, `${connections.length} connection(s) in all${connections.length > 0 ? `: ${connections.map((c) => c.firstLine || '(no request line)').join(' | ')}` : ''}`);
check('the proxy sink saw NO connection at all from launch to first paint and an orderly quit — the runtime makes no request of its own (REQ-STARTUP-160, REQ-SHELL-005)', connections.length === 0, connections.length === 0 ? `0 connections; the net-log names ${netLogUrls.length} http(s) URL(s)` : `${connections.map((c) => c.firstLine || '(no request line)').join(' | ')}; net-log URLs: ${netLogUrls.join(' | ') || '(none)'}`);
check('the launch quit cleanly after the check (REQ-STARTUP-046: nothing was in flight to wait for)', /quit: exiting with status 0/.test(log), lines.filter((l) => l.includes('quit:')).join(' / '));
const plantedAfter = snapshotUpdates();
const plantedChanged = [...new Set([...Object.keys(plantedBefore), ...Object.keys(plantedAfter)])].filter((name) => JSON.stringify(plantedBefore[name]) !== JSON.stringify(plantedAfter[name]));
check('a not-updatable launch leaves a planted pending update — the record, its files, and what an updatable launch would clean — byte-for-byte as it found them (REQ-STARTUP-173, REQ-STARTUP-171)', Object.keys(plantedBefore).length === 7 && plantedChanged.length === 0, plantedChanged.length === 0 ? `${Object.keys(plantedAfter).length} file(s) under ${updatesDirectory}, each the same size, digest and modification time` : `changed, removed or added: ${plantedChanged.join(', ')}`);
check('no log line says the launch touched the update path\'s files (REQ-STARTUP-173)', !/pending update|updates directory|backup beside the artifact/.test(lines.filter((l) => l.includes('update check: ')).join('\n')), checkLines.join(' / '));
let openedOwn;
try { openedOwn = { ok: true, detail: assertOpenedGeneral(log, workingDirectory, 'the first launch') }; } catch (cause) { openedOwn = { ok: false, detail: cause instanceof Error ? cause.message : String(cause) }; }
check('the launch with no workspace argument opened the general workspace, never its working directory or the checkout (PD-WORKSPACE-011)', openedOwn.ok, openedOwn.detail);

/**
 * Stage 2 — what the product's children inherit (REQ-STARTUP-106, REQ-STARTUP-147). A capture launch: the workspace's
 * own `agents.yaml` names the scripted model and `autonomous`, so the one `terminal` call runs without an approval. Its
 * preference store holds the first-launch theme question's answer: unanswered, the modal dialog with its focused Continue
 * button stands between the typed prompt and the composer (`lib/theme-answered.mjs`).
 */
const stage2 = join(output, 'children');
const workspace = join(stage2, 'workspace');
const local = join(stage2, 'local');
const stage2Preferences = join(stage2, 'preferences');
answerThemeQuestion(stage2Preferences);
mkdirSync(join(workspace, '.rotaris'), { recursive: true });
mkdirSync(local, { recursive: true });
writeFileSync(join(workspace, 'README.md'), '# scratch\n');
writeFileSync(join(workspace, '.rotaris', 'agents.yaml'), 'models:\n  scripted: { provider: scripted, model_id: scripted }\nsmall_model: scripted\nmedium_model: scripted\nlarge_model: scripted\nruntime:\n  permission_mode: autonomous\nrotaris:\n  delegation_strategy: single\n');
const environmentFile = 'terminal-environment.txt';
const launched = await spawnBounded(electron, [mainEntry, ...hostSwitches, workspace], {
  cwd: app, timeoutMs: 180_000, windowsHide: true,
  env: {
    ...cleanEnvironment(), ...proofIsolationEnv({ profileRoot: stage2, local, preferences: stage2Preferences }),
    ROTARIS_MODEL_DIALECT: 'scripted', ROTARIS_INTENT_SCRIPT: 'explicit_trivial', ROTARIS_CIRCUIT_BREAKER: 'off',
    ELECTRON_DISABLE_SECURITY_WARNINGS: 'true', ROTARIS_APP_LOG_LEVEL: 'info',
    APPIMAGE: INHERITED_APPIMAGE, ROTARIS_PORTABLE_ARTIFACT: INHERITED_PORTABLE,
    ROTARIS_SCRIPT: 'terminal:env,answer',
    // `env` rather than `printenv NAME`: the file then shows what was kept as well as what was not.
    ROTARIS_SCRIPT_TERMINAL_ARGS: JSON.stringify({ env: { command: process.platform === 'win32' ? `set > ${environmentFile}` : `env > ${environmentFile}` } }),
    ROTARIS_CAPTURE_PNG: join(stage2, 'after-terminal.png'),
    ROTARIS_CAPTURE_PROMPT: 'write the environment down',
    ROTARIS_CAPTURE_AFTER_MS: '9000',
  },
});
const launchLog = `${launched.stdout ?? ''}\n${launched.stderr ?? ''}`;
writeFileSync(join(stage2, 'app.log'), launchLog);
check('the capture launch ended by itself within its bound', launched.overran === null, launched.overran === null ? `exit ${launched.status ?? launched.signal} in ${launched.elapsedMs} ms` : `${overrunMessage('the capture launch', launched, launchLog)}\n(see children/app.log)`);
const written = join(workspace, environmentFile);
const terminalEnvironment = existsSync(written) ? readFileSync(written, 'utf8').split(/\r?\n/) : null;
const has = (name) => terminalEnvironment !== null && terminalEnvironment.some((l) => l.toUpperCase().startsWith(`${name}=`));
check('the scripted run\'s terminal call wrote its shell\'s environment (the launch ran a tool through the run host)', terminalEnvironment !== null, terminalEnvironment === null ? `no ${environmentFile}; app exit ${launched.status ?? launched.signal}, see children/app.log` : `${terminalEnvironment.length} line(s)`);
check('the tool\'s shell carries neither APPIMAGE nor ROTARIS_PORTABLE_ARTIFACT, although the launch was started with both (REQ-STARTUP-106, REQ-STARTUP-147)', terminalEnvironment !== null && !has('APPIMAGE') && !has('ROTARIS_PORTABLE_ARTIFACT'), terminalEnvironment === null ? '(not written)' : `APPIMAGE ${has('APPIMAGE') ? 'PRESENT' : 'absent'}, ROTARIS_PORTABLE_ARTIFACT ${has('ROTARIS_PORTABLE_ARTIFACT') ? 'PRESENT' : 'absent'}`);
check('and it still carries the launch\'s other variables — the take removes those two names and nothing else', has('ROTARIS_APP_LOG_LEVEL') && has('ROTARIS_INTENT_SCRIPT'), terminalEnvironment === null ? '(not written)' : `ROTARIS_APP_LOG_LEVEL ${has('ROTARIS_APP_LOG_LEVEL') ? 'present' : 'ABSENT'}, ROTARIS_INTENT_SCRIPT ${has('ROTARIS_INTENT_SCRIPT') ? 'present' : 'ABSENT'}`);

/**
 * Stage 3 — PD-STARTUP-014's link-only build: one feed request and nothing else. A fresh sink, so its record is this
 * launch's alone; `APPIMAGE` is set EMPTY, which names no file (`classify.ts`), so an operator's AppImage-hosted shell
 * cannot turn the launch into the AppImage flavour.
 */
const linkOnlyRoot = join(output, 'link-only');
const linkOnlyConnections = [];
const linkOnlySink = createServer((socket) => {
  const entry = { at: new Date().toISOString(), firstLine: '' };
  linkOnlyConnections.push(entry);
  socket.setEncoding('utf8');
  socket.once('data', (chunk) => { entry.firstLine = String(chunk).split(/\r?\n/)[0] ?? ''; socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n'); });
  socket.on('error', () => undefined);
});
await new Promise((resolve) => linkOnlySink.listen(0, '127.0.0.1', resolve));
const linkOnlyNetLog = join(linkOnlyRoot, 'netlog.json');
mkdirSync(linkOnlyRoot, { recursive: true });
const linkOnlyWorking = emptyWorkingDirectory(join(linkOnlyRoot, 'working-directory'));
const linkOnlyUpdates = join(dataDirFor(join(linkOnlyRoot, 'local')), 'updates');
let linkOnlyLog = '';
const linkOnly = await startApp({
  root: linkOnlyRoot,
  cwd: linkOnlyWorking,
  electronArgs: [`--proxy-server=127.0.0.1:${linkOnlySink.address().port}`, `--log-net-log=${linkOnlyNetLog}`],
  extra: { ROTARIS_APP_LOG_LEVEL: 'info', ROTARIS_UPDATE_AS_PACKAGED: '1', APPIMAGE: '', ROTARIS_PORTABLE_ARTIFACT: '' },
});
try {
  await linkOnly.driver.waitFor('.app-shell', { timeoutMs: 60_000 });
  // The check's own end is the line that says it failed silently (or offered); wait for it, bounded, never a fixed sleep.
  const deadline = Date.now() + 30_000;
  for (;;) {
    linkOnlyLog = readFileSync(linkOnly.logFile, 'utf8');
    if (/update check failed silently|update check: nothing to offer|update check: Rotaris .* is available|this build is not updatable/.test(linkOnlyLog) || Date.now() > deadline) break;
    await sleep(200);
  }
  // Time for any request that WOULD follow the feed's to reach the sink, then the ordinary quit.
  await sleep(1_500);
  await linkOnly.driver.quit();
  linkOnly.driver.close();
  const exited = Date.now() + 30_000;
  while (Date.now() < exited) {
    try { process.kill(linkOnly.child.pid, 0); } catch { break; }
    await sleep(200);
  }
  linkOnlyLog = readFileSync(linkOnly.logFile, 'utf8');
} finally {
  try { process.kill(linkOnly.child.pid); } catch { /* already gone */ }
  await new Promise((resolve) => linkOnlySink.close(() => resolve()));
}
const linkOnlyLines = linkOnlyLog.split('\n');
const linkOnlyCheckLines = linkOnlyLines.filter((l) => l.includes('update check: ') || l.includes('update check failed'));
const linkOnlyRequestLine = linkOnlyLines.filter((l) => /update check: window \d+, a link-only build \(.*\), GET https:\/\/api\.github\.com\/repos\/Concrete-Dynamics\/Rotaris\/releases\/latest \(REQ-STARTUP-105, PD-STARTUP-014\)/.test(l));
const linkOnlySeamLine = linkOnlyLines.find((l) => l.includes('ROTARIS_UPDATE_AS_PACKAGED')) ?? '';
const linkOnlyFiles = [];
const walkFiles = (dir, prefix) => { if (!existsSync(dir)) return; for (const name of readdirSync(dir).sort()) { const path = join(dir, name); if (statSync(path).isDirectory()) walkFiles(path, `${prefix}${name}/`); else linkOnlyFiles.push(`${prefix}${name}`); } };
walkFiles(linkOnlyUpdates, '');
const linkOnlyNetLogUrls = existsSync(linkOnlyNetLog) ? [...new Set([...readFileSync(linkOnlyNetLog, 'utf8').matchAll(/"url":"((?:https?|wss?):[^"]*)"/g)].map((m) => m[1]))] : [];
if (process.platform === 'linux') {
  check('link-only: the verification reading made the real classifier answer the Debian package\'s case (PD-STARTUP-013, PD-STARTUP-014)', /→ link-only$/.test(linkOnlySeamLine.trim()), linkOnlySeamLine.trim() || '(no line)');
  check('link-only: exactly one `update check:` request line, naming the link-only build and the one endpoint (REQ-STARTUP-105, PD-STARTUP-014)', linkOnlyRequestLine.length === 1, linkOnlyRequestLine[0] ?? linkOnlyCheckLines.join(' / ') ?? '(none)');
  check('link-only: the proxy sink recorded EXACTLY ONE connection, the feed host\'s — the one request and nothing else (PD-STARTUP-014)', linkOnlyConnections.length === 1 && /^CONNECT api\.github\.com:443 /.test(linkOnlyConnections[0].firstLine), `${linkOnlyConnections.length} connection(s): ${linkOnlyConnections.map((c) => c.firstLine || '(no request line)').join(' | ') || '(none)'}; net-log URLs: ${linkOnlyNetLogUrls.join(' | ') || '(none)'}`);
  check('link-only: the refused feed is a silent check failure, at info, and nothing else is written of the update (REQ-STARTUP-110)', linkOnlyLines.filter((l) => /^\[main [^\]]+\] info\s+update check failed silently: /.test(l)).length === 1 && !/update (install|download|release page|restart)|pending update/.test(linkOnlyLog), linkOnlyCheckLines.join(' / ') || '(none)');
  check('link-only: no notice was raised by the check (REQ-STARTUP-110)', !/notice #\d+|is available/.test(linkOnlyCheckLines.join('\n')), linkOnlyCheckLines.join(' / ') || '(none)');
  check('link-only: nothing was written under the launch\'s updates directory — no settlement, no download (REQ-STARTUP-173)', linkOnlyFiles.length === 0, linkOnlyFiles.length === 0 ? `${linkOnlyUpdates}: no file` : linkOnlyFiles.join(', '));
  check('link-only: the launch quit cleanly after the check', /quit: exiting with status 0/.test(linkOnlyLog), linkOnlyLines.filter((l) => l.includes('quit:')).join(' / '));
} else {
  check('link-only: (not Linux) the verification reading names what this platform\'s packaged build is', linkOnlySeamLine !== '', linkOnlySeamLine.trim() || '(no line)');
}

const appeared = setupResidue(app).filter((name) => !residueBefore.includes(name));
check('no launch opened the checkout: its `apps/desktop` gained no code-intelligence setup residue while the proof ran', appeared.length === 0, appeared.length === 0 ? `before ${JSON.stringify(residueBefore)}, after the same` : `${appeared.join(' and ')} appeared in ${app}`);

writeFileSync(join(output, 'proxy-record.json'), `${JSON.stringify(connections, null, 2)}\n`);
writeFileSync(join(output, 'report.json'), `${JSON.stringify({ at: new Date().toISOString(), proxyPort: port, plantedPendingUpdate: { directory: updatesDirectory, before: plantedBefore, after: plantedAfter }, environment: { APPIMAGE: INHERITED_APPIMAGE, ROTARIS_PORTABLE_ARTIFACT: INHERITED_PORTABLE }, checkLines, requestLines, linkOnly: { seamLine: linkOnlySeamLine, checkLines: linkOnlyCheckLines, connections: linkOnlyConnections, netLogUrls: linkOnlyNetLogUrls, updatesFiles: linkOnlyFiles }, terminalEnvironment: terminalEnvironment === null ? null : { APPIMAGE: has('APPIMAGE'), ROTARIS_PORTABLE_ARTIFACT: has('ROTARIS_PORTABLE_ARTIFACT'), ROTARIS_APP_LOG_LEVEL: has('ROTARIS_APP_LOG_LEVEL') }, connections: connections.length, githubConnections: githubConnections.length, netLogUrls, checks }, null, 2)}\n`);
const failed = checks.filter((c) => !c.pass).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed; evidence in ${output}`);
if (!existsSync(started.logFile)) console.log('(no application log was written)');
process.exit(failed === 0 ? 0 : 1);
