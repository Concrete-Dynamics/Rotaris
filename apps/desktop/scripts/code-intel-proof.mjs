// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
/**
 * The code-intelligence proof (Part T): ADR-0035's first execution behind the real run host — the bundled runtime
 * (`pnpm code-intel:bundle`, run here when `bundle.mjs --check` finds it absent or stale, its output streamed as it builds), the pre-bootstrap
 * branch, the generated manifest, the client's owed halves and the project setup, in fifteen numbered launches against one scratch profile
 * (launches 2 and 3 share one app launch, launch 5 is five, launch 6 starts no app, launch 7 runs only packaged; this read "seven launches",
 * the count before fin32's eighth):
 *
 *   1. branch     — the development entry with the token → JSON-RPC only on standard output (the bytes before the
 *                   first `{` recorded and asserted to be Electron's CR LF and nothing else), no window, the runtime's
 *                   own exit status propagated (the server exits 0 on stdin's end; an unknown subcommand exits 2);
 *                   the same against `win-unpacked` under ROTARIS_CODE_INTEL_PACKAGED=1.
 *   2. discovery  — a run whose persona carries `code_intelligence` → the connection made through the token, the
 *                   manifest's names listed, the prompt section carrying the 12-name grant and the memories block,
 *                   the binding probe's success, `granted_mcp` on the child row.
 *   3. binding    — the launch line carries the two appended arguments; `tools/list` under a project holds no
 *                   project-switching or configuration-introspection tool (launch 1's listing, 22 names).
 *   4. call       — `get_symbols_overview` scripted against a TypeScript file → the symbols named; tool.start before
 *                   tool.finish. Needs the runtime's TypeScript language server, which it provisions on first use
 *                   (IC-7); the runtime's home is kept across proof runs so the second run is warm.
 *   5. setup      — the action in the MCP category: three `succeeded` and the marker; again → creation skipped; a
 *                   workspace without code → `skipped-no-code` twice; an entry without the launch subcommand → the
 *                   non-retryable text; a cancel while creating → `not-attempted`.
 *   6. drift      — the manifest generator's `--check` against a doctored module → refused.
 *   7. contained  — (packaged only) the packaged executable with the token, outbound blocked, a fresh runtime home:
 *                   tools/list answers; the symbol overview either answers or names what the runtime tried to fetch.
 *
 *   8. child edit — (fin32, PD-ORCH-004, REQ-MCP-015, REQ-ORCH-109) a delegated tester edits a file through the EDIT tier's
 *                   single-file content replacement → the call `ok`, the file changed on disk, and the path in the child's
 *                   stored report's `edited_files` and its child-report artifact's: the duress live run at `a68f121`
 *                   reported such a child as having changed nothing (finding D1).
 *   9. child across — (fin35, OQ-245, PD-ORCH-004, REQ-ORCH-109) a delegated tester runs the EDIT tier's cross-file
 *                   replacement across the whole project (no path argument) → both files it changed on disk in the child's
 *                   stored report's `edited_files` and its child-report artifact's, observed by the run host around the
 *                   call; until the ruling such a call was listed by its argument path, here none. No language server.
 *  10. child rename — (fin42, N59, OQ-245, PD-ORCH-004, REQ-ORCH-109, REQ-MCP-015) a delegated refactorer searches for the
 *                   references of a TypeScript function declared in one file and called from another, then renames it through
 *                   the EDIT tier's symbol rename (`rename_symbol`, reach `project`) → the call `ok`, both files renamed on
 *                   disk, and exactly those two files in the child's stored report's `edited_files` and its child-report
 *                   artifact's: launch 9's reach observation met through the TypeScript language server, which the runtime
 *                   provisions on first use (launch 4).
 *  11. child rename, cold — (fin42, N59, OQ-273; PD-MCP-004) the same rename as the child's only call. The report must list
 *                   exactly the files that changed on disk (OQ-245), the rename must reach the calling file, and the session must
 *                   hold the rename's one row and no row for the reference search the run host sends before it (PD-MCP-004:
 *                   the pinned runtime renamed the declaring file alone when the rename was its first cross-file request,
 *                   docs/archive/defects/a-symbol-rename-that-is-the-servers-first-cross-file-request-renames-the-declaring-file-alone.md).
 *                   Since PD-MCP-004 revision 2 (OQ-362) it also asserts that no `jsconfig.json` was written beside its
 *                   `tsconfig.json`: a project file covers this workspace, so clause 5 does not apply.
 *                   PD-MCP-004's acceptance gate: it rests on the runtime's internals, so it is RE-RUN ON EVERY PIN CHANGE.
 *                   Its failure is held: the launches after it run, results.json is written, and the proof fails at its end.
 *  12. renamed tool — (fin42, N59; REQ-MCP-005, REQ-ORCH-109) the global configuration's own `tool_name_map` on the
 *                   code-intelligence entry offers the cross-file replacement as `replace_across_project`; a delegated tester
 *                   calls it by that name → both files changed on disk in the child's stored report and its child-report artifact.
 *                   The shipped entry renames nothing, so only a doctored entry reaches fin38's repair
 *                   (docs/archive/defects/a-code-intelligence-edit-tool-renamed-by-tool-name-map-is-not-read-as-a-write.md).
 *  13. child rename, cold, JavaScript — (fin47, OQ-362; PD-MCP-004 revision 2) launch 11's rename in a workspace of its own
 *                   holding two JavaScript ES modules and no `tsconfig.json` or `jsconfig.json`, the live run's `todo-app` shape:
 *                   the rename must reach the calling file. The live `rename` scenario at 3c03287 renamed the declaring file alone
 *                   there, PD-MCP-004's search notwithstanding
 *                   (docs/archive/defects/a-symbol-rename-that-is-the-servers-first-cross-file-request-renames-the-declaring-file-alone.md);
 *                   since revision 2 (OQ-362, ruled 2026-10-20) the run host places a `jsconfig.json` of the product's own at the
 *                   root for the search and the rename, so the launch also asserts the log's one placement and one removal and
 *                   that no `jsconfig.json` or `tsconfig.json` stands at the root afterwards. Held, as launch 11's failure is.
 *  14. child rename, opened, JavaScript — (OQ-362; PD-MCP-004 revision 2) launch 13's shape in a workspace of its own, the child
 *                   taking a symbol overview of the declaring file before the rename, so the server has opened that file before
 *                   the product's file is placed; the same assertions. Held.
 *  15. child rename, cold, TypeScript — (OQ-362; PD-MCP-004 revision 2) launch 11's two TypeScript files in a workspace of its
 *                   own with no `tsconfig.json`; the same assertions. Held.
 *
 *   Launches 11, 13, 14 and 15 rest on the runtime's internals and the language server's project discovery: they are RE-RUN ON
 *   EVERY PIN CHANGE (ADR-0035; docs/proofs/code-intel-proof.md).
 *
 * Evidence under `.proof/code-intel-proof/`: one log and PNG per launch, `results.json` (its `bundle` names the recipe, pins
 * hash and target the launches ran on, and whether this run built it). `--skip-build` skips the desktop build only: the
 * bundle is checked (`bundle.mjs --check`) and rebuilt when absent or stale either way.
 *
 * PD-SHELL-015 (2026-11-11): Settings is the sixth view; the setup launches open it by the chord Ctrl+6 (Ctrl+7 until
 * then, bound to nothing now). PD-CONFIG-008: MCP Servers is still found by its name among `.nav-list__item`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve, sep } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { cleanEnvironment, configDirFor, dataDirFor, electron, hostSwitches, proofIsolationEnv, workspacesRootFor } from './lib/harness.mjs';
import { overrunMessage, spawnBounded } from './lib/bounded-launch.mjs';
import { answerThemeQuestion } from './lib/theme-answered.mjs';
import { lineRpcClient } from './lib/line-rpc-client.mjs';
import { codeIntelligenceListing } from './lib/code-intelligence-discovery.mjs';
import { ensureBundle } from './lib/code-intelligence-bundle.mjs';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const repo = resolve(import.meta.dirname, '..', '..', '..');
const app = join(repo, 'apps', 'desktop');
// `electron` is the harness's, by platform: this proof spelled `electron.exe` alone and could not launch off Windows
// (`docs/archive/defects/code-intel-proof-names-the-windows-electron-binary-alone.md`).
const mainEntry = join(app, 'out', 'main', 'index.js');
const packagedExe = join(app, 'release', 'win-unpacked', 'Rotaris.exe');
const packaged = process.env['ROTARIS_CODE_INTEL_PACKAGED'] === '1';
const output = resolve(repo, '.proof', 'code-intel-proof');
if (relative(repo, output).startsWith(`..${sep}`) || relative(repo, output) === '..') throw new Error(`proof output escaped the repository: ${output}`);
const TOKEN = 'builtin:code-intelligence';
// `--steps=1,2` runs a subset (the launches are long); `--keep` leaves the previous evidence and merges results.json.
const stepsArg = process.argv.find((a) => a.startsWith('--steps='));
const wanted = new Set((stepsArg ? stepsArg.slice('--steps='.length) : '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15').split(',').map((s) => s.trim()));
const want = (n) => wanted.has(String(n));
const keepOutput = process.argv.includes('--keep');

// The runtime's per-user home (the language servers it provisions live there) is kept across proof runs: everything else is wiped.
const root = join(output, 'profile');
const local = join(root, 'local');
// Where the product keeps it on THIS platform: `join(resolveUserDirs().data, 'code-intelligence')` (`src/main/sentinel.ts`).
const runtimeHome = join(dataDirFor(local), 'code-intelligence');
const keep = join(repo, '.proof', '.code-intel-proof-home.tmp');
let previous = {};
if (keepOutput && existsSync(join(output, 'results.json'))) { try { previous = JSON.parse(readFileSync(join(output, 'results.json'), 'utf8')); } catch { previous = {}; } }
if (!keepOutput) {
  if (existsSync(runtimeHome)) { rmSync(keep, { recursive: true, force: true }); renameSync(runtimeHome, keep); }
  rmSync(output, { recursive: true, force: true });
  mkdirSync(dataDirFor(local), { recursive: true });
  if (existsSync(keep)) renameSync(keep, runtimeHome);
}
mkdirSync(dataDirFor(local), { recursive: true });

// The bundle, then the build. `bundle.mjs --check` first, as `init-proof` and `live-run` ask it: a tree built under an older
// recipe or pin is stale, and launch 11 is PD-MCP-004's acceptance gate, re-run on every pin change, so it must run on the
// pinned runtime. This proof used to test the marker's presence alone and ran launches 1 to 13 on the recipe-3 bundle that
// 559003b superseded, without a word (docs/archive/defects/code-intel-proof-uses-a-stale-code-intelligence-bundle-without-checking-it.md).
// Unlike `init-proof` it builds the bundle under `--skip-build` too, as it always built an absent one: the bundle is this
// proof's subject (ADR-0035), and `--skip-build` skips the desktop build alone.
const bundleState = ensureBundle({ skipBuild: false });
console.log(`[code-intel-proof] the code-intelligence bundle is ${bundleState}`);
const marker = join(app, 'resources', 'code-intelligence', 'bundle.json');
const bundle = JSON.parse(readFileSync(marker, 'utf8'));
if (!process.argv.includes('--skip-build')) {
  // By platform, as `init-proof` builds: `cmd.exe` alone could not build off Windows.
  const built = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'pnpm --filter @rotaris/desktop build'], { cwd: repo, encoding: 'utf8', timeout: 180_000 })
    : spawnSync('pnpm', ['--filter', '@rotaris/desktop', 'build'], { cwd: repo, encoding: 'utf8', timeout: 180_000 });
  writeFileSync(join(output, 'build.log'), `${built.stdout ?? ''}\n${built.stderr ?? ''}`);
  if (built.status !== 0) throw new Error(`desktop build exited ${built.status ?? built.signal ?? 'unknown'}`);
}
if (!existsSync(electron)) throw new Error(`Electron executable is absent: ${electron}`);
if (packaged && !existsSync(packagedExe)) throw new Error(`ROTARIS_CODE_INTEL_PACKAGED=1 but ${packagedExe} is absent (pnpm package with ROTARIS_PACKAGE_DIR_ONLY=1 ROTARIS_PACKAGE_SKIP_APP=1, and ROTARIS_PACKAGE_WITHOUT_NOTICES=1 while pnpm notices refuses)`);

const workspace = join(root, 'workspace');
const noCode = join(root, 'workspace-nocode');
// The global configuration directory by the platform that reads it (`configDirFor`), not the Windows spelling alone.
const configDir = configDirFor(local);
// Every window launch reads this one store; the first-launch theme question is answered in it once, before the first: its
// modal would cover the MCP view's setup buttons the captures press (`lib/theme-answered.mjs`). Under `--keep` the profile
// is the previous run's, and its store already holds the answer.
const preferences = join(root, 'preferences');
if (!existsSync(join(preferences, 'preferences.json'))) answerThemeQuestion(preferences);
mkdirSync(join(workspace, '.rotaris'), { recursive: true });
mkdirSync(join(workspace, 'src'), { recursive: true });
mkdirSync(join(noCode, '.rotaris'), { recursive: true });
mkdirSync(configDir, { recursive: true });
writeFileSync(join(workspace, 'README.md'), '# code-intelligence proof workspace\n');
writeFileSync(join(workspace, 'src', 'index.ts'), 'export interface Greeter { name: string }\nexport function greet(g: Greeter): string { return `hi ${g.name}`; }\nexport class Counter { private n = 0; bump(): number { return ++this.n; } }\n');
writeFileSync(join(noCode, 'README.md'), '# no code here\n');
for (const ws of [workspace, noCode]) spawnSync('git', ['init', '-q'], { cwd: ws, stdio: 'ignore' });
// The initialization marker resolves `code-intelligence-setup` (skipped, REQ-WORKSPACE-078/111), so no launch starts it
// in the background at open (ADR-0064, REQ-WORKSPACE-083/088). This proof measures ADR-0035's branch and REQ-MCP-099's
// setup action; without the marker every launch opened a never-initialized workspace, the background task was already
// running when section 5 clicked, and the run host refused the click
// (`docs/archive/defects/code-intel-proofs-setup-launches-collide-with-the-background-initialization.md`).
const INITIALIZED = ['initialization:', '  completed: []', '  skipped: [code-intelligence-setup]', "  last_run: '2026-09-28T00:00:00.000Z'"];
const WORKSPACE = ['# workspace configuration', 'runtime:', '  permission_mode: autonomous', '  allow_unsandboxed_autonomous: true', 'rotaris:', '  delegation_strategy: single', ...INITIALIZED, ''].join('\n');
const GLOBAL = ['# scratch configuration written by the code-intelligence proof', 'models:', '  scripted: { provider: scripted, model_id: scripted }', 'small_model: scripted', 'medium_model: scripted', 'large_model: scripted', ''].join('\n');
/** REQ-MCP-036/099: an entry whose arguments hold no launch subcommand — the non-retryable failure. */
const GLOBAL_BROKEN = `${GLOBAL}mcp_servers:\n  code_intelligence: { args: ["--transport", "stdio"] }\n`;

function databases() {
  const found = [];
  const walk = (dir) => { if (!existsSync(dir)) return; for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) walk(p); else if (e.name === 'workspace.db') found.push(p); } };
  walk(workspacesRootFor(local));
  if (found.length < 1) throw new Error(`no workspace database below ${local}`);
  return found.sort();
}
const lines = (log, re) => log.split('\n').filter((l) => re.test(l));
/**
 * The session THIS launch produced, taken across every store rather than from one of them.
 *
 * The sixty-eighth defect: the proof drives two workspaces - `workspace`, which holds the TypeScript file, and
 * `workspace-nocode`, which holds none - and the product keys a store directory by a hash of the workspace path.
 * The read was "the last workspace.db by path sort", which names whichever hash sorts last and not the workspace the
 * launch was given: `workspace` hashes to v1-08b5... and `workspace-nocode` to v1-fb8c..., so section 4 read the
 * no-code store, found no `get_symbols_overview` row in it, and reported the call as unmade while its own run log
 * held the language server's answer. Sorted hashes are stable within a checkout and arbitrary across checkouts,
 * which is why the same bytes passed in the worktree they were written in and failed in the main tree.
 */
function sessionFrom(r) {
  let best = null;
  for (const path of databases()) {
    const db = new Database(path, { readonly: true });
    const session = db.prepare('SELECT session_id, created_at, execution_status, stop_reason FROM sessions ORDER BY created_at DESC, rowid DESC LIMIT 1').get();
    if (session && (best === null || session.created_at > best.session.created_at)) { best?.db.close(); best = { db, session, path }; } else db.close();
  }
  if (best === null) throw new Error(`no session in any workspace database below ${local}`);
  if (best.session.created_at < r.startedAt) throw new Error(`the newest session (${best.session.created_at}, ${best.path}) predates the launch at ${r.startedAt}: this launch wrote none`);
  return best;
}
function toolRows(db, sessionId, tool) { return db.prepare('SELECT ordinal, status, is_error, entry FROM tool_calls WHERE session_id = ? AND tool_name = ? ORDER BY ordinal').all(sessionId, tool).map((r) => ({ ...r, entry: JSON.parse(r.entry) })); }
function eventOrdinals(db, sessionId, kind) { return db.prepare('SELECT ordinal, payload FROM events WHERE session_id = ? AND kind = ? ORDER BY ordinal').all(sessionId, kind); }

async function launch(name, extra, { ws = workspace, global = GLOBAL, timeout = 150_000, workspaceConfig = WORKSPACE } = {}) {
  writeFileSync(join(configDir, 'agents.yaml'), global);
  writeFileSync(join(ws, '.rotaris', 'agents.yaml'), workspaceConfig);
  const png = join(output, `${name}.png`);
  const started = Date.now();
  const result = await spawnBounded(electron, [mainEntry, ...hostSwitches, ws], {
    cwd: app, timeoutMs: timeout, windowsHide: true, env: {
      ...cleanEnvironment(), ...proofIsolationEnv({ local, preferences }),
      ROTARIS_MODEL_DIALECT: 'scripted', ROTARIS_INTENT_SCRIPT: 'explicit_trivial', ROTARIS_CIRCUIT_BREAKER: 'off', ROTARIS_CAPTURE_PNG: png,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
      // PD-MONITOR-002: the launch lines this proof reads (`mcp code_intelligence: launching …`) are the MCP child's
      // `debug` diagnostics, which the application log leaves out at its `info` default.
      ROTARIS_APP_LOG_LEVEL: 'debug',
      ...extra,
    },
  });
  const elapsedMs = Date.now() - started;
  const log = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  writeFileSync(join(output, `${name}.log`), log);
  if (result.overran) throw new Error(`${overrunMessage(name, result, log)}\n(see ${name}.log)`);
  if (result.status !== 0) throw new Error(`${name} exited ${result.status ?? result.signal ?? 'unknown'}; see ${name}.log`);
  // The marker above is what keeps the setup this proof drives the only one: say so if the product started another.
  if (/initialization: running code-intelligence-setup/.test(log)) throw new Error(`${name}: the workspace's initialization started code-intelligence-setup in the background beside this launch's own; see ${name}.log`);
  return { log, elapsedMs, png, startedAt: new Date(started).toISOString() };
}

/** A raw JSON-RPC client over the branch (launch 1 and launch 7): the bytes before the first '{', the listing, one call, the exit status. */
async function branch({ exe, before, tail, ws, env, call = null, callTimeoutMs = 120_000, sample = true }) {
  const t0 = Date.now();
  const launchedAt = new Date();
  // The product's own order (`code-intelligence-launch.ts`): the token FIRST, where the sentinel reads it at its fixed
  // index (REQ-MCP-033), then `hostSwitches`, then `--`. The branch is a Chromium process too and as root it dies without
  // the switch; ahead of the token the sentinel does not see the token and the whole application starts instead
  // (`docs/archive/defects/code-intel-proofs-branch-launch-puts-the-sandbox-switch-ahead-of-the-token.md`).
  const child = spawn(exe, [...before, TOKEN, ...hostSwitches, '--', ...tail], { env, cwd: ws, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  // The client rejects every pending request when the child exits, errors or is killed by the guard, with the exit
  // status and standard error's tail — a branch that dies fails here in seconds instead of hanging (`lib/line-rpc-client.mjs`).
  const rpc = lineRpcClient(child, { guardMs: callTimeoutMs + 60_000, t0 });
  const send = (method, params) => rpc.send(method, params);
  const ps = `$since = [DateTime]::Parse('${launchedAt.toISOString()}').ToLocalTime(); Get-Process -Name electron,Rotaris,python,conhost,node -ErrorAction SilentlyContinue | Where-Object { $_.StartTime -gt $since } | Select-Object Id,ProcessName,MainWindowHandle,MainWindowTitle | ConvertTo-Json -Compress`;
  const samples = [];
  // The window sampler reads `Get-Process`'s MainWindowHandle through `powershell.exe`: Windows only. Elsewhere the
  // "no window" check is NOT MEASURED, and is said so in the results rather than passing on an empty sample. A branch
  // that opened a window would fail consequence 1 on any platform; what is missing off Windows is the instrument.
  const sampling = sample && process.platform === 'win32';
  const sampler = sampling ? setInterval(() => {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 5_000 });
    let procs = []; try { const parsed = JSON.parse(r.stdout.trim() || '[]'); procs = Array.isArray(parsed) ? parsed : [parsed]; } catch { procs = []; }
    samples.push({ atMs: Date.now() - t0, processes: procs.map((p) => ({ id: p.Id, name: p.ProcessName, handle: String(p.MainWindowHandle), title: p.MainWindowTitle ?? '' })) });
  }, 300) : null;
  const result = {};
  try {
    const init = await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'code-intel-proof', version: '0' } });
    result.initializeMs = Date.now() - t0; result.serverName = init.serverInfo?.name; result.protocol = init.protocolVersion;
    rpc.notify('notifications/initialized', {});
    const tools = await send('tools/list', {});
    result.toolsListMs = Date.now() - t0; result.toolNames = tools.tools.map((t) => t.name).sort();
    if (call) {
      const c0 = Date.now();
      const r = await Promise.race([send('tools/call', { name: call.name, arguments: call.args }), new Promise((_, rej) => setTimeout(() => rej(new Error(`no answer to ${call.name} within ${callTimeoutMs} ms`)), callTimeoutMs))]);
      result.call = { name: call.name, ms: Date.now() - c0, isError: r.isError ?? false, text: (r.content ?? []).map((c) => c.text ?? '').join('\n').slice(0, 800) };
    }
  } catch (e) { result.error = String(e.message ?? e); }
  // `exited` settles however early the child went — the inline wait attached its listener only now, so a child that had
  // already exited was reported `killed-after-30s`.
  rpc.close();
  let exitTimer;
  const exit = await Promise.race([rpc.exited, new Promise((res) => { exitTimer = setTimeout(() => { child.kill(); res({ code: null, signal: 'killed-after-30s' }); }, 30_000); })]);
  clearTimeout(exitTimer);
  if (sampler) clearInterval(sampler);
  result.exit = exit;
  result.firstStdoutByteMs = rpc.firstByteAt;
  result.bytesBeforeFirstBrace = Buffer.from(rpc.preamble ?? '').toString('hex');
  result.nonJsonStdoutLines = rpc.nonJsonLines;
  result.windowed = [...new Set(samples.flatMap((s) => s.processes.filter((p) => p.handle !== '0' && p.handle !== '')).map((p) => `${p.name}#${p.id} handle ${p.handle} "${p.title}"`))];
  result.postLaunchProcesses = [...new Set(samples.flatMap((s) => s.processes.filter((p) => p.name !== 'conhost').map((p) => p.name)))];
  result.samples = samples.length;
  result.windowCheck = sampling ? `sampled ${samples.length} time(s)` : sample ? `not measured on this host (${process.platform}): the sampler reads Get-Process's MainWindowHandle through powershell.exe, which exists on Windows only, and no window lister stands in for it here, so a window this launch opened would go unseen` : 'not sampled';
  const stderr = rpc.stderr;
  result.fetchLines = stderr.split(/\r?\n/).filter((l) => /npm install|uvx|Failed to fetch|Could not find|not installed|download|Installing/i.test(l)).map((l) => l.replace(/^.*? - /, '').slice(0, 220)).slice(0, 12);
  result.stderrBytes = stderr.length;
  return result;
}
async function exitStatus({ exe, before, env }) {
  const r = await spawnBounded(exe, [...before, TOKEN, ...hostSwitches, '--', 'no-such-subcommand'], { env, windowsHide: true, timeoutMs: 60_000 });
  if (r.overran) throw new Error(overrunMessage('the unknown-subcommand launch', r, `${r.stdout}\n${r.stderr}`));
  return { code: r.status, stdout: r.stdout ?? '', stderrTail: (r.stderr ?? '').trim().split(/\r?\n/).at(-1) ?? '' };
}
const SERVER_TAIL = (ws) => ['start-mcp-server', '--transport', 'stdio', '--context', 'ide', '--project', ws];
const results = { ...previous, bundle: { recipe: bundle.recipe, pinsHash: bundle.pinsHash, target: bundle.target, ensured: bundleState, python: bundle.python, distribution: bundle.distribution, version: bundle.version, bytes: bundle.size.bytes, files: bundle.size.files, compiled: bundle.compiled, trimmed: bundle.trimmed } };
const baseEnv = { ...cleanEnvironment(), ...proofIsolationEnv({ local }), ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };

// ---- 1. the branch guard (ADR-0035 c.1) ------------------------------------------------------------------------
if (want(1)) {
  const dev = await branch({ exe: electron, before: [mainEntry], tail: SERVER_TAIL(noCode), ws: noCode, env: baseEnv });
  if (dev.error) throw new Error(`branch (dev): ${dev.error}`);
  if (!/^(0d0a|0a|)$/.test(dev.bytesBeforeFirstBrace)) throw new Error(`branch (dev): ${dev.bytesBeforeFirstBrace} on standard output before the first '{' (Electron's CR LF is the one tolerated preamble)`);
  if (dev.nonJsonStdoutLines.length !== 0) throw new Error(`branch (dev): non-JSON on standard output: ${JSON.stringify(dev.nonJsonStdoutLines)}`);
  if (dev.windowed.length !== 0) throw new Error(`branch (dev): a window appeared: ${dev.windowed.join('; ')}`);
  if (dev.exit.code !== 0) throw new Error(`branch (dev): the server's exit on stdin end was ${JSON.stringify(dev.exit)}, not 0`);
  if (!dev.toolNames.includes('list_memories') || dev.toolNames.includes('activate_project') || dev.toolNames.includes('get_current_config')) throw new Error(`branch (dev): the listing under a project is wrong: ${dev.toolNames.join(' ')}`);
  const status = await exitStatus({ exe: electron, before: [mainEntry], env: baseEnv });
  if (status.code !== 2) throw new Error(`branch (dev): an unknown subcommand exited ${status.code}, not the runtime's 2 (${status.stderrTail})`);
  results.branch = { dev: { ...dev, unknownSubcommandExit: status.code, unknownSubcommandStderr: status.stderrTail } };
  if (packaged) {
    const pk = await branch({ exe: packagedExe, before: [], tail: SERVER_TAIL(noCode), ws: noCode, env: baseEnv });
    if (pk.error) throw new Error(`branch (packaged): ${pk.error}`);
    if (!/^(0d0a|0a|)$/.test(pk.bytesBeforeFirstBrace) || pk.nonJsonStdoutLines.length !== 0) throw new Error(`branch (packaged): standard output is not clean: ${pk.bytesBeforeFirstBrace} ${JSON.stringify(pk.nonJsonStdoutLines)}`);
    if (pk.windowed.length !== 0) throw new Error(`branch (packaged): a window appeared: ${pk.windowed.join('; ')}`);
    if (pk.exit.code !== 0) throw new Error(`branch (packaged): exit ${JSON.stringify(pk.exit)}`);
    const pstatus = await exitStatus({ exe: packagedExe, before: [], env: baseEnv });
    if (pstatus.code !== 2) throw new Error(`branch (packaged): an unknown subcommand exited ${pstatus.code}`);
    results.branch.packaged = { ...pk, unknownSubcommandExit: pstatus.code };
  }
  console.log(`[code-intel-proof] 1 branch: tools/list at ${dev.toolsListMs} ms (dev), ${dev.toolNames.length} tools, preamble ${dev.bytesBeforeFirstBrace || 'none'}, exit ${dev.exit.code}; unknown subcommand → ${status.code}; window check ${dev.windowCheck}${packaged ? `; packaged tools/list at ${results.branch.packaged.toolsListMs} ms` : ''}`);
}

// ---- 2. discovery through the token, the grant, the block, the probe; 3. the binding -------------------------------
if (want(2) || want(3)) {
  const r = await launch('discovery', { ROTARIS_CAPTURE_PROMPT: 'list the project memories', ROTARIS_SCRIPT: 'mcp:code_intelligence.list_memories,answer', ROTARIS_CAPTURE_AFTER_MS: '25000' }, { ws: noCode, timeout: 180_000 });
  const surface = lines(r.log, /mcp: surface for orchestrator/);
  if (surface.length === 0) throw new Error(`discovery: no surface line:\n${r.log.slice(-3000)}`);
  const first = surface[0];
  const section = JSON.parse(first.slice(first.indexOf('section ') + 'section '.length));
  const callable = /callable (.*?); dropped/.exec(first)[1];
  const ci = /code_intelligence\[([^\]]*)\]/.exec(callable)?.[1]?.split(',') ?? [];
  if (ci.length !== 12) throw new Error(`discovery: the orchestrator's grant holds ${ci.length} names, not 12: ${callable}`);
  if (!section.includes('Project memories:')) throw new Error(`discovery: the memories block is absent from the section:\n${section}`);
  if (!section.includes('- **`code_intelligence`**')) throw new Error(`discovery: the server is not listed with tools:\n${section}`);
  // PD-MCP-001 (OQ-115): the usage-instruction tool is described in the product's words, read from the manifest that
  // carries them, and the runtime's own imperative ("If you have not yet read the manual, call this tool immediately")
  // reaches no prompt (live-run finding L8).
  const manifestText = readFileSync(join(repo, 'packages', 'config', 'src', 'mcp', 'code-intelligence-manifest.generated.ts'), 'utf8');
  const usageName = /usageInstructions: '([^']+)'/.exec(manifestText)?.[1];
  const usageText = /productDescriptions: \{ usageInstructions: '((?:[^'\\]|\\.)*)'/.exec(manifestText)?.[1]?.replace(/\\'/g, "'");
  if (!usageName || !usageText) throw new Error('discovery: the manifest names no usage-instruction tool or carries no product description for it (PD-MCP-001)');
  if (!section.includes(`  - \`${usageName}\` — ${usageText}`)) throw new Error(`discovery: the section does not describe ${usageName} in the product's words (PD-MCP-001):\n${section}`);
  if (/have not yet read the manual/i.test(section)) throw new Error(`discovery: the runtime's own imperative description reached the section (PD-MCP-001):\n${section}`);
  const launchLine = lines(r.log, /mcp code_intelligence: launching /)[0] ?? lines(r.log, /mcp probe:code_intelligence: launching |mcp discovery:code_intelligence: launching /)[0] ?? '';
  const anyLaunch = lines(r.log, /launching .*builtin:code-intelligence/);
  if (anyLaunch.length === 0) throw new Error(`discovery: no launch line for the token:\n${r.log.slice(-2000)}`);
  if (!anyLaunch.every((l) => l.includes(`--project ${noCode}`))) throw new Error(`binding: a launch line lacks the appended project path:\n${anyLaunch.join('\n')}`);
  if (!anyLaunch.every((l) => l.includes(`${TOKEN} --`))) throw new Error(`binding: a launch line lacks the token-first form:\n${anyLaunch.join('\n')}`);
  const connected = lines(r.log, /mcp code_intelligence: connected for the session/)[0] ?? '';
  if (!/hook code_intelligence:ok/.test(connected)) throw new Error(`discovery: the binding probe did not succeed: ${connected || '(no connected line)'}\n${lines(r.log, /code_intelligence/).slice(-10).join('\n')}`);
  // REQ-MCP-053's discovery time and the listing, read from the line as it is since REQ-MCP-034's binding was shown (with its
  // project); an empty record fails the proof rather than writing null (docs/archive/defects/code-intel-proof-reads-the-discovery-line-without-its-project-and-records-nan.md).
  const listing = codeIntelligenceListing(r.log);
  if (listing === null || !Number.isFinite(listing.listed) || !Number.isFinite(listing.ms)) throw new Error(`discovery: no line records the discovery's listing and time:\n${lines(r.log, /mcp: discovery of |tool discovery failed/).join('\n') || r.log.slice(-2000)}`);
  if (listing.project !== noCode) throw new Error(`discovery: the listing line names the project ${listing.project}, not ${noCode}`);
  const { listed, ms: discoveryMs } = listing;
  const { db, session: s } = sessionFrom(r);
  const calls = toolRows(db, s.session_id, 'list_memories');
  const children = db.prepare('SELECT canonical_name, granted_mcp FROM children WHERE session_id = ?').all(s.session_id);
  db.close();
  if (s.execution_status !== 'completed') throw new Error(`discovery: the run ended ${s.execution_status}`);
  if (calls.length !== 1 || calls[0].status !== 'ok') throw new Error(`discovery: list_memories did not succeed: ${JSON.stringify(calls)}`);
  const evidence = children.length > 0 ? JSON.parse(children[0].granted_mcp) : null;
  if (evidence && (evidence.granted?.code_intelligence?.length ?? 0) !== 12) throw new Error(`discovery: granted_mcp holds ${evidence.granted?.code_intelligence?.length} names: ${children[0].granted_mcp}`);
  results.discovery = { grant: ci, listed, discoveryMs, connectMs: Number(/in (\d+) ms/.exec(connected)?.[1]), hook: /hook code_intelligence:(\w+)/.exec(connected)?.[1], sectionHasBlock: true, usageDescribedByProduct: true, childEvidence: evidence ? evidence.granted.code_intelligence.length : 'no child row', launches: anyLaunch.length, elapsedMs: r.elapsedMs };
  results.binding = { launchLine: (launchLine || anyLaunch[0]).slice(launchLine.indexOf('mcp')).slice(0, 400), projectSwitchingWithheld: !(results.branch?.dev?.toolNames ?? []).includes('activate_project'), listingUnderProject: results.branch?.dev?.toolNames?.length ?? null, isolatedTree: 'not exercised: the proof starts no isolated session (the start-session dialog flow of the Git proof); the binding reads the root the run was configured with' };
  console.log(`[code-intel-proof] 2 discovery: ${listed} listed in ${discoveryMs} ms, grant 12, block present, probe ${results.discovery.hook}, connect ${results.discovery.connectMs} ms; 3 binding: ${anyLaunch.length} launch line(s) carry --project`);
}

// ---- 4. a real call against a TypeScript file -----------------------------------------------------------------------
if (want(4)) {
  const r = await launch('call', { ROTARIS_CAPTURE_PROMPT: 'overview of src/index.ts', ROTARIS_SCRIPT: 'mcp:code_intelligence.get_symbols_overview,answer', ROTARIS_SCRIPT_MCP_ARGS: JSON.stringify({ get_symbols_overview: { relative_path: 'src/index.ts' } }), ROTARIS_CAPTURE_AFTER_MS: '240000' }, { timeout: 330_000 });
  const { db, session: s } = sessionFrom(r);
  const calls = toolRows(db, s.session_id, 'get_symbols_overview');
  const starts = eventOrdinals(db, s.session_id, 'tool.start');
  const finishes = eventOrdinals(db, s.session_id, 'tool.finish');
  db.close();
  const text = String(calls[0]?.entry?.result ?? calls[0]?.entry?.error ?? '');
  if (calls.length !== 1 || calls[0].status !== 'ok' || !/Greeter/.test(text) || !/greet/.test(text) || !/Counter/.test(text)) throw new Error(`call: get_symbols_overview did not name the symbols: ${JSON.stringify(calls).slice(0, 800)}\n${lines(r.log, /npm|language server|Language server/i).slice(-8).join('\n')}`);
  if (starts.length < 1 || finishes.length < 1 || starts[0].ordinal >= finishes[0].ordinal) throw new Error('call: tool.start was not observed before tool.finish');
  const fetched = lines(r.log, /Running command 'npm install|Installing\.\.\./).map((l) => l.replace(/^.*? - /, '').slice(0, 200));
  results.call = { status: calls[0].status, text: text.slice(0, 300), startBeforeFinish: true, elapsedMs: r.elapsedMs, languageServerProvisioned: fetched };
  console.log(`[code-intel-proof] 4 call: ${text.slice(0, 120)} (${r.elapsedMs} ms; ${fetched.length} provisioning line(s))`);
}

// ---- 5. project setup from the MCP category ------------------------------------------------------------------------
// The presses wait for what they press (`docs/archive/defects/code-intel-proofs-setup-launches-press-at-fixed-offsets.md`).
// Every setup launch raises one notice at the open's 800 ms slot ("No model provider is authenticated yet": the profile
// has no provider, REQ-WORKSPACE-152), and that persistent banner, drawn above the view, moves Settings down by its own
// height. A press whose point was read before it drew lands on whatever sat above its target. The shared seam's
// `ROTARIS_CAPTURE_VIEW=7` (written `settings` since PD-SHELL-015) read its category's point once and pressed there once, at ~800 ms, the same instant, so it was
// deflected onto a category above more than once: in `setup-again` on 2026-09-29, and then in `setup-cancel`, where
// Start had already been pressed and the card, Cancel with it, left the screen before Cancel could be pressed (the fix
// round's verifier, three reds in seven runs; the seam's own note,
// `docs/archive/defects/the-capture-seams-settings-category-press-can-be-deflected-by-a-notice.md`,
// repaired 2026-09-30: the seam now presses again until the category is selected). These launches still do not use that seam. They open Settings with its chord (Ctrl+6 since PD-SHELL-015, 2026-11-11; Ctrl+7 until then), which has no point to miss, and every press waits until the notice
// has been drawn (`body:has([data-testid="notice"])`), so no point is read before the one shift of the launch. The
// category press is made only if MCP Servers is not the selected category. Start is pressed as soon as it is drawn
// enabled, which is once the setup status has arrived. `settledPresses` refuses a launch whose Start was never
// pressed, and says whether the notice drew.
const AFTER_NOTICE = 'body:has([data-testid="notice"])';
const NAV_TO_MCP = `${AFTER_NOTICE} .nav-list__item:not(.is-selected)>>MCP servers@~20000`;
const PRESS_START = `${AFTER_NOTICE} button[data-action="setup-start"]:not([disabled])@~30000`;
const PRESS_CANCEL = `${AFTER_NOTICE} button[data-action="setup-cancel"]@~30000`;
const SETUP_ENV = (after, extra = {}) => ({ ROTARIS_CAPTURE_CHORDS: 'Ctrl+6@600', ROTARIS_CAPTURE_CLICKS: `${NAV_TO_MCP};;${PRESS_START}`, ROTARIS_CAPTURE_PROBE: '[data-setup-step];;[data-setup-message];;[data-setup-refused];;[data-setup-invocation];;[data-language-server-store];;[data-language-server]', ROTARIS_CAPTURE_AFTER_MS: String(after), ...extra });
function setupSteps(log) {
  const probe = lines(log, /capture: probe \[data-setup-step\]/).at(-1) ?? '';
  const found = JSON.parse(probe.slice(probe.indexOf('→') + 2) || '[]');
  return found.map((f) => ({ id: f.data['data-setup-step'], status: f.data['data-step-status'], text: f.text }));
}
function setupMessage(log) {
  const probe = lines(log, /capture: probe \[data-setup-message\]/).at(-1) ?? '';
  const found = JSON.parse(probe.slice(probe.indexOf('→') + 2) || '[]');
  return found.map((f) => f.text).join(' | ');
}
const setupLog = (log) => lines(log, /mcp setup:/).map((l) => l.slice(l.indexOf('mcp setup:')).slice(0, 240));
/** The presses above reached Start; if not, say whether the notice they wait for ever drew, rather than a step list. */
function settledPresses(name, log) {
  if (lines(log, /capture: clicked ".*setup-start/).length > 0) return;
  const notice = lines(log, /notice: /).length > 0;
  throw new Error(`${name}: Start was never pressed; the open's notice ${notice ? 'drew' : 'never drew, and every press waits for it'}\n${lines(log, /capture: /).slice(-8).join('\n')}`);
}
if (want(5)) {
  // The runtime auto-creates its project marker when a server is started with `--project` (launches 1–4 did), so the
  // marker is removed first: this launch must run the creation step for real, not skip it.
  rmSync(join(workspace, '.serena'), { recursive: true, force: true });
  const r = await launch('setup', SETUP_ENV(90_000), { timeout: 200_000 });
  settledPresses('setup', r.log);
  const steps = setupSteps(r.log);
  if (steps.map((s) => s.status).join(',') !== 'succeeded,succeeded,succeeded') throw new Error(`setup: ${JSON.stringify(steps)}\n${setupLog(r.log).join('\n')}`);
  if (/creation skipped/.test(steps[0].text)) throw new Error(`setup: creation was skipped on a workspace without a marker: ${steps[0].text}`);
  if (!existsSync(join(workspace, '.serena', 'project.yml'))) throw new Error('setup: the marker file is absent after creation');
  const message = setupMessage(r.log);
  if (!/Completed/.test(message)) throw new Error(`setup: the outcome reads '${message}'`);
  const times = Object.fromEntries(setupLog(r.log).map((l) => /mcp setup: (\w+) succeeded[^(]*\((\d+) ms\)/.exec(l)).filter(Boolean).map((m) => [m[1], Number(m[2])]));
  results.setup = { first: { steps: steps.map((s) => s.status), message, times, elapsedMs: r.elapsedMs, png: r.png } };
  // REQ-MCP-118 (ESC-32 / IC-7): the disclosure is on the card — the store path under the profile's data directory, and every
  // declared package with its version — and it is TRUE to the runtime: launch 4's provisioning lines named a declared version.
  const probeOf = (sel) => { const p = lines(r.log, new RegExp(`capture: probe \\[${sel}\\]`)).at(-1) ?? ''; return JSON.parse(p.slice(p.indexOf('→') + 2) || '[]'); };
  const store = probeOf('data-language-server-store').map((f) => f.text).join('');
  const declared = probeOf('data-language-server').map((f) => ({ name: f.data['data-language-server'], version: f.data['data-version'], language: f.data['data-language'], text: f.text }));
  if (!store.includes(join(root, 'local')) && !/code-intelligence/.test(store)) throw new Error(`disclosure: the store path is missing or wrong: '${store}'`);
  if (declared.length < 3 || !declared.every((d) => /^\d+\.\d+\.\d+$/.test(d.version) && d.text.includes(d.name) && d.text.includes(d.version) && /licence/.test(d.text))) throw new Error(`disclosure: the declared servers are incomplete: ${JSON.stringify(declared)}`);
  const provisioned = results.call?.languageServerProvisioned ?? previous.call?.languageServerProvisioned ?? [];
  const named = declared.filter((d) => provisioned.some((l) => l.includes(`${d.name}@${d.version}`)));
  if (provisioned.length > 0 && named.length === 0) throw new Error(`disclosure: launch 4 provisioned ${JSON.stringify(provisioned)} and none of it is a declared package`);
  if (!existsSync(store)) console.log(`[code-intel-proof] 5 disclosure: the store ${store} does not exist yet (no language provisioned in this profile)`);
  results.disclosure = { store, storeExists: existsSync(store), declared: declared.map((d) => `${d.language}: ${d.name} ${d.version}`), trueToRuntime: provisioned.length === 0 ? 'not exercised' : named.map((d) => `${d.name}@${d.version}`) };
  console.log(`[code-intel-proof] 5 disclosure: ${declared.length} declared, store ${results.disclosure.storeExists ? 'present' : 'absent'}, true to the runtime: ${JSON.stringify(results.disclosure.trueToRuntime)}`);
  console.log(`[code-intel-proof] 5 setup: ${steps.map((s) => s.status).join(' ')} — ${message} (${JSON.stringify(times)})`);
}
if (want(5)) {
  const r = await launch('setup-again', SETUP_ENV(60_000), { timeout: 150_000 });
  settledPresses('setup-again', r.log);
  const steps = setupSteps(r.log);
  // Say what was found rather than indexing into nothing. A launch that emits no setup line at all — the 150 s
  // timeout reached on a loaded machine, or the window dying before the first step — used to fail here as
  // `Cannot read properties of undefined (reading 'status')`, which names neither the scenario nor the cause. The
  // assertions below are unchanged; only the silence is given words (merge 2's proof pass, the same shape as AJ2-2).
  if (steps.length === 0) throw new Error(`setup-again: the launch logged no setup step within its window; exit ${r.status ?? 'unknown'}, ${r.log.length} log bytes`);
  if (steps[0].status !== 'succeeded' || !/creation skipped/.test(steps[0].text)) throw new Error(`setup-again: creation was not skipped: ${JSON.stringify(steps[0])}`);
  if (steps.map((s) => s.status).join(',') !== 'succeeded,succeeded,succeeded') throw new Error(`setup-again: ${JSON.stringify(steps)}`);
  results.setup.again = { steps: steps.map((s) => s.status), creation: steps[0].text.slice(0, 160) };
  console.log(`[code-intel-proof] 5 setup again: creation skipped — ${steps[0].text.slice(0, 80)}`);
}
if (want(5)) {
  rmSync(join(noCode, '.serena'), { recursive: true, force: true });
  const r = await launch('setup-nocode', SETUP_ENV(40_000), { ws: noCode, timeout: 120_000 });
  settledPresses('setup-nocode', r.log);
  const steps = setupSteps(r.log);
  if (steps.map((s) => s.status).join(',') !== 'succeeded,skipped-no-code,skipped-no-code') throw new Error(`setup-nocode: ${JSON.stringify(steps)}\n${setupLog(r.log).join('\n')}`);
  if (/creation skipped/.test(steps[0].text)) throw new Error(`setup-nocode: creation was skipped: ${steps[0].text}`);
  if (!existsSync(join(noCode, '.serena', 'project.yml'))) throw new Error('setup-nocode: creation still runs in a workspace without code, and the marker is absent');
  results.setup.noCode = { steps: steps.map((s) => s.status), message: setupMessage(r.log) };
  console.log(`[code-intel-proof] 5 setup no-code: ${steps.map((s) => s.status).join(' ')}`);
}
if (want(5)) {
  const r = await launch('setup-broken', SETUP_ENV(12_000), { global: GLOBAL_BROKEN, timeout: 90_000 });
  settledPresses('setup-broken', r.log);
  const message = setupMessage(r.log);
  const refused = setupLog(r.log).find((l) => /refused/.test(l)) ?? '';
  if (!/not a local launch/.test(message) || !/not a local launch/.test(refused)) throw new Error(`setup-broken: the non-retryable text is missing: '${message}' / '${refused}'`);
  const steps = setupSteps(r.log);
  if (steps.map((s) => s.status).join(',') !== 'not-attempted,not-attempted,not-attempted') throw new Error(`setup-broken: ${JSON.stringify(steps)}`);
  results.setup.broken = { message, refused: refused.slice(0, 300), steps: steps.map((s) => s.status) };
  console.log(`[code-intel-proof] 5 setup broken entry: ${message.slice(0, 120)}`);
}
if (want(5)) {
  // REQ-MCP-112: cancel while `create` runs. The step in flight reaches its terminal result; later steps are not attempted.
  // Cancel is pressed as soon as it is drawn, which is when the run host has reported `create` running: the step's child
  // is spawned in the same turn as that report (`packages/mcp/src/setup.ts`), so the press lands on a running step.
  rmSync(join(noCode, '.serena'), { recursive: true, force: true });
  const r = await launch('setup-cancel', SETUP_ENV(30_000, { ROTARIS_CAPTURE_CLICKS: `${NAV_TO_MCP};;${PRESS_START};;${PRESS_CANCEL}` }), { ws: noCode, timeout: 120_000 });
  settledPresses('setup-cancel', r.log);
  const steps = setupSteps(r.log);
  const message = setupMessage(r.log);
  if (!['succeeded', 'failed'].includes(steps[0]?.status) || steps[1]?.status !== 'not-attempted' || steps[2]?.status !== 'not-attempted' || !/Cancelled/.test(message)) throw new Error(`setup-cancel: ${JSON.stringify(steps)} — '${message}'\n${setupLog(r.log).join('\n')}`);
  results.setup.cancel = { steps: steps.map((s) => s.status), message, detail: steps[0].text.slice(0, 200) };
  console.log(`[code-intel-proof] 5 setup cancel: ${steps.map((s) => s.status).join(' ')} — ${message}`);
}

// ---- 6. manifest drift ---------------------------------------------------------------------------------------------
if (want(6)) {
  const module = join(repo, 'packages', 'config', 'src', 'mcp', 'code-intelligence-manifest.generated.ts');
  const original = readFileSync(module, 'utf8');
  const doctored = original.replace("symbolLookup: 'find_symbol'", "symbolLookup: 'find_symbols'");
  if (doctored === original) throw new Error('drift: the module could not be doctored');
  writeFileSync(module, doctored);
  let check;
  try { check = spawnSync(process.execPath, [join(app, 'scripts', 'code-intelligence', 'manifest.mjs'), '--check'], { cwd: repo, encoding: 'utf8', timeout: 180_000, windowsHide: true }); } finally { writeFileSync(module, original); }
  if (check.status === 0) throw new Error('drift: the check accepted a doctored module');
  const clean = spawnSync(process.execPath, [join(app, 'scripts', 'code-intelligence', 'manifest.mjs'), '--check'], { cwd: repo, encoding: 'utf8', timeout: 180_000, windowsHide: true });
  if (clean.status !== 0) throw new Error(`drift: the check refused the committed module:\n${clean.stderr}`);
  results.drift = { doctoredRefused: true, refusal: (check.stderr ?? '').trim().slice(0, 300), committedAccepted: true };
  console.log(`[code-intel-proof] 6 drift: refused — ${results.drift.refusal.slice(0, 100)}`);
}

// ---- 8. a child's EDIT-tier write reaches its report ---------------------------------------------------------------
// fin32 (PD-ORCH-004, REQ-MCP-015, REQ-ORCH-109): the duress live run at a68f121 had a tester continuation edit one document
// eleven times through the single-file content replacement, every call `ok`, and its report said it changed nothing
// (docs/archive/defects/a-child-that-edits-through-the-code-intelligence-edit-tools-is-reported-as-having-changed-nothing.md).
// A delegating workspace (no `delegation_strategy: single`), a tester child whose one call is that tool, then its stored
// report and its child-report artifact read for the path.
if (want(8)) {
  const edited = join(workspace, 'src', 'edit.ts');
  writeFileSync(edited, "export const state = 'before';\n");
  const delegating = WORKSPACE.replace('rotaris:\n  delegation_strategy: single\n', '');
  if (delegating === WORKSPACE) throw new Error('child-edit: the workspace configuration could not be made delegating');
  const r = await launch('child-edit', {
    ROTARIS_CAPTURE_PROMPT: 'delegate one tester that edits src/edit.ts', ROTARIS_INTENT_SCRIPT: 'moderate_feature',
    ROTARIS_SCRIPT: 'delegate:tester:edit-through-code-intelligence,wait:20000,answer',
    ROTARIS_CHILD_SCRIPT: 'mcp:code_intelligence.replace_content,answer',
    ROTARIS_SCRIPT_MCP_ARGS: JSON.stringify({ replace_content: { relative_path: 'src/edit.ts', needle: 'before', repl: 'after', mode: 'literal' } }),
    ROTARIS_CAPTURE_AFTER_MS: '60000',
  }, { workspaceConfig: delegating, timeout: 240_000 });
  const { db, session: s } = sessionFrom(r);
  const calls = toolRows(db, s.session_id, 'replace_content');
  const children = db.prepare('SELECT canonical_name, persona, state, report FROM children WHERE session_id = ?').all(s.session_id);
  const artifacts = db.prepare("SELECT edited_files FROM artifacts WHERE session_id = ? AND kind = 'child_report'").all(s.session_id);
  db.close();
  if (calls.length !== 1 || calls[0].status !== 'ok') throw new Error(`child-edit: the replacement did not succeed: ${JSON.stringify(calls).slice(0, 800)}\n${lines(r.log, /code_intelligence|scripted:/).slice(-10).join('\n')}`);
  const onDisk = readFileSync(edited, 'utf8');
  if (!onDisk.includes("'after'")) throw new Error(`child-edit: src/edit.ts was not changed on disk: ${JSON.stringify(onDisk)}`);
  if (children.length !== 1) throw new Error(`child-edit: expected one child, found ${children.length}: ${JSON.stringify(children)}`);
  const report = JSON.parse(children[0].report ?? 'null');
  if (!report || !Array.isArray(report.edited_files) || !report.edited_files.includes('src/edit.ts')) throw new Error(`child-edit: the child's report does not list src/edit.ts among its edited files: ${JSON.stringify(report?.edited_files)} (PD-ORCH-004, REQ-ORCH-109)`);
  const artifactFiles = artifacts.map((a) => JSON.parse(a.edited_files ?? '[]'));
  if (artifactFiles.length !== 1 || !artifactFiles[0].some((f) => (typeof f === 'string' ? f : f?.path) === 'src/edit.ts')) throw new Error(`child-edit: the child-report artifact does not list src/edit.ts: ${JSON.stringify(artifactFiles)} (REQ-LIBRARY-088)`);
  results.childEdit = { call: calls[0].status, child: children[0].canonical_name, persona: children[0].persona, state: children[0].state, reportEditedFiles: report.edited_files, artifactEditedFiles: artifactFiles[0], elapsedMs: r.elapsedMs };
  console.log(`[code-intel-proof] 8 child edit: ${children[0].persona} ${children[0].state}, report edited_files ${JSON.stringify(report.edited_files)}, artifact ${JSON.stringify(artifactFiles[0])} (${r.elapsedMs} ms)`);
}

// ---- 9. a child's cross-file EDIT call lists every file it changed ---------------------------------------------------
// fin35 (OQ-245, XE1, ruled 2026-10-13 under R-072): a cross-file replacement with no path argument reaches the whole
// project, and until the ruling its report listed nothing — the arguments name no file, and the server's result is its own
// prose (docs/archive/defects/a-cross-file-code-intelligence-edit-is-reported-by-its-argument-path-alone.md). The run host now
// observes the files it can reach before and after the call. A delegated tester whose one call is that replacement across two
// files, then its stored report and its child-report artifact read for both. The replacement needs no language server.
if (want(9)) {
  const first = join(workspace, 'src', 'across-a.ts');
  const second = join(workspace, 'docs', 'across-b.md');
  mkdirSync(join(workspace, 'docs'), { recursive: true });
  writeFileSync(first, "export const label = 'crossFileToken';\n");
  writeFileSync(second, '# crossFileToken\n');
  const delegating = WORKSPACE.replace('rotaris:\n  delegation_strategy: single\n', '');
  if (delegating === WORKSPACE) throw new Error('child-across: the workspace configuration could not be made delegating');
  const r = await launch('child-across', {
    ROTARIS_CAPTURE_PROMPT: 'delegate one tester that renames a token across the project', ROTARIS_INTENT_SCRIPT: 'moderate_feature',
    ROTARIS_SCRIPT: 'delegate:tester:replace-across-the-project,wait:20000,answer',
    ROTARIS_CHILD_SCRIPT: 'mcp:code_intelligence.replace_in_files,answer',
    ROTARIS_SCRIPT_MCP_ARGS: JSON.stringify({ replace_in_files: { needle: 'crossFileToken', repl: 'renamedToken', mode: 'literal' } }),
    ROTARIS_CAPTURE_AFTER_MS: '60000',
  }, { workspaceConfig: delegating, timeout: 240_000 });
  const { db, session: s } = sessionFrom(r);
  const calls = toolRows(db, s.session_id, 'replace_in_files');
  const children = db.prepare('SELECT canonical_name, persona, state, report FROM children WHERE session_id = ?').all(s.session_id);
  const artifacts = db.prepare("SELECT edited_files FROM artifacts WHERE session_id = ? AND kind = 'child_report'").all(s.session_id);
  db.close();
  if (calls.length !== 1 || calls[0].status !== 'ok') throw new Error(`child-across: the replacement did not succeed: ${JSON.stringify(calls).slice(0, 800)}\n${lines(r.log, /code_intelligence|scripted:/).slice(-10).join('\n')}`);
  for (const f of [first, second]) if (!readFileSync(f, 'utf8').includes('renamedToken')) throw new Error(`child-across: ${f} was not changed on disk`);
  if (children.length !== 1) throw new Error(`child-across: expected one child, found ${children.length}: ${JSON.stringify(children)}`);
  const report = JSON.parse(children[0].report ?? 'null');
  const want2 = ['docs/across-b.md', 'src/across-a.ts'];
  const listed = Array.isArray(report?.edited_files) ? report.edited_files : [];
  if (!want2.every((p) => listed.includes(p))) throw new Error(`child-across: the child's report does not list both files it changed: ${JSON.stringify(listed)} (OQ-245, PD-ORCH-004, REQ-ORCH-109)`);
  if (listed.some((p) => p === '' || p === '.' || p === 'src' || p === 'docs')) throw new Error(`child-across: the report lists a directory as an edited file: ${JSON.stringify(listed)} (REQ-ORCH-108)`);
  const artifactFiles = artifacts.map((a) => JSON.parse(a.edited_files ?? '[]').map((f) => (typeof f === 'string' ? f : f?.path)));
  if (artifactFiles.length !== 1 || !want2.every((p) => artifactFiles[0].includes(p))) throw new Error(`child-across: the child-report artifact does not list both files: ${JSON.stringify(artifactFiles)} (REQ-LIBRARY-088)`);
  results.childAcross = { call: calls[0].status, child: children[0].canonical_name, persona: children[0].persona, state: children[0].state, reportEditedFiles: listed, artifactEditedFiles: artifactFiles[0], elapsedMs: r.elapsedMs };
  console.log(`[code-intel-proof] 9 child across: ${children[0].persona} ${children[0].state}, report edited_files ${JSON.stringify(listed)}, artifact ${JSON.stringify(artifactFiles[0])} (${r.elapsedMs} ms)`);
}

// ---- 10 and 11. a child's symbol rename lists every file it changed ------------------------------------------------
// fin42 (N59; OQ-245, XE1; PD-ORCH-004, REQ-ORCH-109): launch 9 measured the reach observation for the cross-file replacement,
// which needs no language server; the symbol rename (`renameSymbol`, reach `project`) is the other reach-scoped EDIT tool and
// had never run in the built app. Its result names a count of changes and no file, so the files it changed can be known only by
// the run host's look before and after. A delegated refactorer renames a function declared in one TypeScript file and imported
// and called by another; then the call row, both files on disk, and the child's stored report and child-report artifact, which
// must list exactly the files that changed. The TypeScript language server is the runtime's, provisioned on first use (launch 4;
// IC-7 discharged 2026-09-27), so these launches wait for the run's result rather than for a clock: a cold provisioning takes
// minutes.
//
// Launch 10 searches for the symbol's references first, as a model looking before it renames does; launch 11 renames with nothing
// before it. The first launch of this pair as built was launch 11's shape, and its rename changed the declaring file alone while
// saying "Successfully renamed … (1 changes applied)": the pinned runtime waits for the language server's project loading before
// a references request and not before a rename
// (docs/archive/defects/a-symbol-rename-that-is-the-servers-first-cross-file-request-renames-the-declaring-file-alone.md, OQ-273).
// PD-MCP-004 (ruled 2026-10-13 under R-072) repairs it in the run host: every rename is preceded by the reference search of the
// same symbol and file, its answer discarded and no row written. Launch 11 is that directive's acceptance gate, re-run on every pin
// change: both files renamed, and the child's only rows the rename's. Its failure is held — it records what it read, the launches
// after it still run, and the proof fails at its end.
/** Failures a launch records and the proof raises only at its end, after every later launch has run (launch 11). */
const heldFailures = [];
/** The names that count as a project file of the TypeScript language server (PD-MCP-004 revision 2's `covering`); the product writes the second. */
const PROJECT_FILE_NAMES = ['tsconfig.json', 'jsconfig.json'];
/**
 * PD-MCP-004 revision 2 (OQ-362): the application log's lines for the product's project file at `ws`'s root — each placement,
 * adoption and removal, written at `info` and naming the file's path — and every `warn` line naming the clause.
 */
function projectFileLines(log, ws) {
  const file = join(ws, 'jsconfig.json').toLowerCase();
  const at = (re) => lines(log, re).filter((l) => l.toLowerCase().includes(file)).length;
  return {
    placed: at(/mcp: placed the product's project file /),
    adopted: at(/mcp: adopted the product's project file /),
    removed: at(/mcp: removed the product's project file /),
    warned: lines(log, /PD-MCP-004 revision 2/).filter((l) => /\]\s+warn\s/.test(l)).length,
  };
}
/** Launches 13 to 15: the product's file was placed once and removed once at the root, said at `info`, and no project file is left. */
function projectFileFailures(name, reading) {
  const out = [];
  const { placed, adopted, removed, warned } = reading.projectFileLog;
  if (placed !== 1 || adopted !== 0 || removed !== 1 || warned !== 0) out.push(`${name}: the application log holds ${placed} placement(s), ${adopted} adoption(s), ${removed} removal(s) and ${warned} warn line(s) for the product's project file at the root, not one placement and one removal (PD-MCP-004 revision 2, OQ-362)`);
  if (reading.projectFilesAfter.length !== 0) out.push(`${name}: ${reading.projectFilesAfter.join(' and ')} stands at the workspace root after the launch; the product's project file must be removed when the rename has answered and no other is written (PD-MCP-004 revision 2, OQ-362)`);
  return out;
}
/** Launches 13 to 15 each open a workspace of their own: a package with `src/`, a git repository, nothing else. */
function ownWorkspace(dir, packageName) {
  const ws = join(root, dir);
  rmSync(ws, { recursive: true, force: true });
  mkdirSync(join(ws, '.rotaris'), { recursive: true });
  mkdirSync(join(ws, 'src'), { recursive: true });
  writeFileSync(join(ws, 'package.json'), `${JSON.stringify({ name: packageName, private: true, type: 'module' }, null, 2)}\n`);
  spawnSync('git', ['init', '-q'], { cwd: ws, stdio: 'ignore' });
  return ws;
}
/**
 * `ws` is the workspace the launch opens (launches 10 and 11: the shared TypeScript one, which gains a `tsconfig.json`); `js` writes
 * the two files as JavaScript ES modules and no project file at all — launch 13's shape, the live run's `todo-app`
 * (docs/archive/defects/a-symbol-rename-that-is-the-servers-first-cross-file-request-renames-the-declaring-file-alone.md, OQ-362); `bare`
 * writes the two TypeScript files with no `tsconfig.json` — launch 15's shape. `mcpArgs` adds scripted arguments for the child's
 * other calls (launch 14's symbol overview). The reading also says which project files stand at the root after the launch and how
 * many of PD-MCP-004 revision 2's placement, adoption, removal and warn lines the application log holds for that root.
 */
async function childRename({ name, symbol, renamed, files, childScript, ws = workspace, js = false, bare = false, mcpArgs = {} }) {
  const [declaringRel, callingRel] = files;
  const declaring = join(ws, declaringRel);
  const calling = join(ws, callingRel);
  if (js || bare) {
    for (const f of PROJECT_FILE_NAMES) if (existsSync(join(ws, f))) throw new Error(`${name}: ${f} stands in ${ws}; this launch is the shape with no project file`);
  }
  if (js) {
    writeFileSync(declaring, `export function ${symbol}(items) {\n  return items.length;\n}\n\nexport const none = ${symbol}([]);\n`);
    writeFileSync(calling, `import { ${symbol} } from './${declaringRel.replace(/^src\//, '')}';\n\nexport function report(items) {\n  return \`\${${symbol}(items)} item(s)\`;\n}\n`);
  } else {
    const module = `./${declaringRel.replace(/^src\//, '').replace(/\.ts$/, '')}`;
    if (!bare) writeFileSync(join(ws, 'tsconfig.json'), `${JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ES2022', moduleResolution: 'bundler', strict: true, noEmit: true }, include: ['src/**/*.ts'] }, null, 2)}\n`);
    writeFileSync(declaring, `export function ${symbol}(items: readonly string[]): number {\n  return items.length;\n}\n\nexport const none = ${symbol}([]);\n`);
    writeFileSync(calling, `import { ${symbol} } from '${module}';\n\nexport function report(items: readonly string[]): string {\n  return \`\${${symbol}(items)} item(s)\`;\n}\n`);
  }
  const srcFiles = () => readdirSync(join(ws, 'src')).filter((f) => !f.startsWith('.'));
  const before = Object.fromEntries(srcFiles().map((f) => [f, readFileSync(join(ws, 'src', f), 'utf8')]));
  const delegating = WORKSPACE.replace('rotaris:\n  delegation_strategy: single\n', '');
  if (delegating === WORKSPACE) throw new Error(`${name}: the workspace configuration could not be made delegating`);
  const r = await launch(name, {
    ROTARIS_CAPTURE_PROMPT: `delegate one refactorer that renames ${symbol} to ${renamed}`, ROTARIS_INTENT_SCRIPT: 'moderate_feature',
    ROTARIS_SCRIPT: 'delegate:refactorer:rename-a-symbol-across-files,wait:20000,answer',
    ROTARIS_CHILD_SCRIPT: childScript,
    ROTARIS_SCRIPT_MCP_ARGS: JSON.stringify({ find_referencing_symbols: { name_path: symbol, relative_path: declaringRel }, rename_symbol: { name_path: symbol, relative_path: declaringRel, new_name: renamed }, ...mcpArgs }),
    ROTARIS_CAPTURE_WAIT: 'result', ROTARIS_CAPTURE_WAIT_MS: '360000', ROTARIS_CAPTURE_AFTER_MS: '3000',
  }, { ws, workspaceConfig: delegating, timeout: 480_000 });
  const { db, session: s } = sessionFrom(r);
  const calls = toolRows(db, s.session_id, 'rename_symbol');
  const searches = toolRows(db, s.session_id, 'find_referencing_symbols');
  const children = db.prepare('SELECT canonical_name, persona, state, report FROM children WHERE session_id = ?').all(s.session_id);
  const artifacts = db.prepare("SELECT edited_files FROM artifacts WHERE session_id = ? AND kind = 'child_report'").all(s.session_id);
  db.close();
  const resultText = String(calls[0]?.entry?.result ?? calls[0]?.entry?.error ?? '');
  if (calls.length !== 1 || calls[0].status !== 'ok') throw new Error(`${name}: the rename did not succeed: ${JSON.stringify(calls).slice(0, 800)}\n${lines(r.log, /code_intelligence|scripted:|npm|language server|Language server/i).slice(-12).join('\n')}`);
  if (children.length !== 1) throw new Error(`${name}: expected one child, found ${children.length}: ${JSON.stringify(children)}`);
  // What changed on disk under src/, read against the bytes written above: the files the run host could have observed.
  const changedOnDisk = srcFiles().filter((f) => before[f] !== readFileSync(join(ws, 'src', f), 'utf8')).map((f) => `src/${f}`).sort();
  const report = JSON.parse(children[0].report ?? 'null');
  const listed = Array.isArray(report?.edited_files) ? [...report.edited_files].sort() : [];
  const artifactFiles = artifacts.map((a) => JSON.parse(a.edited_files ?? '[]').map((f) => (typeof f === 'string' ? f : f?.path)).sort());
  const fetched = lines(r.log, /Running command 'npm install|Installing\.\.\./).map((l) => l.replace(/^.*? - /, '').slice(0, 200));
  const reading = { call: calls[0].status, result: resultText.slice(0, 300), searchedFirst: searches.length > 0 && searches[0].ordinal < calls[0].ordinal, searchRows: searches.length, child: children[0].canonical_name, persona: children[0].persona, state: children[0].state, changedOnDisk, reportEditedFiles: listed, artifactEditedFiles: artifactFiles[0] ?? null, elapsedMs: r.elapsedMs, languageServerProvisioned: fetched, projectFilesAfter: PROJECT_FILE_NAMES.filter((f) => existsSync(join(ws, f))), projectFileLog: projectFileLines(r.log, ws) };
  console.log(`[code-intel-proof] ${name}: ${children[0].persona} ${children[0].state}, ${reading.searchedFirst ? 'references searched first' : 'nothing before the rename'}, the call said ${JSON.stringify(resultText.slice(0, 80))}, changed on disk ${JSON.stringify(changedOnDisk)}, report edited_files ${JSON.stringify(listed)}, artifact ${JSON.stringify(artifactFiles[0])} (${r.elapsedMs} ms; ${fetched.length} provisioning line(s))`);
  // OQ-245: the report and the artifact list exactly what the call changed on disk, and only files — whatever it changed.
  if (JSON.stringify(listed) !== JSON.stringify(changedOnDisk)) throw new Error(`${name}: the child's report lists ${JSON.stringify(listed)}, not exactly the files the rename changed on disk ${JSON.stringify(changedOnDisk)} (OQ-245, PD-ORCH-004, REQ-ORCH-109, REQ-ORCH-108)`);
  if (artifactFiles.length !== 1 || JSON.stringify(artifactFiles[0]) !== JSON.stringify(changedOnDisk)) throw new Error(`${name}: the child-report artifact lists ${JSON.stringify(artifactFiles)}, not exactly ${JSON.stringify(changedOnDisk)} (REQ-LIBRARY-088)`);
  // REQ-MCP-015: a rename of the symbol reaches the file that imports and calls it, and leaves the old name nowhere.
  const declared = readFileSync(declaring, 'utf8');
  const called = readFileSync(calling, 'utf8');
  const both = [declaringRel, callingRel].sort();
  const reached = new RegExp(`function ${renamed}\\(`).test(declared) && !declared.includes(symbol) && new RegExp(`import \\{ ${renamed} \\}`).test(called) && !called.includes(symbol);
  return { reading: { ...reading, reachedBoth: reached && JSON.stringify(changedOnDisk) === JSON.stringify(both) }, failure: reached && JSON.stringify(changedOnDisk) === JSON.stringify(both) ? null : `${name}: the rename of ${symbol} changed ${JSON.stringify(changedOnDisk)}, not both ${JSON.stringify(both)} — ${callingRel} still reads ${JSON.stringify(called)} (the call said ${JSON.stringify(resultText.slice(0, 200))}; REQ-MCP-015, PD-MCP-004; docs/archive/defects/a-symbol-rename-that-is-the-servers-first-cross-file-request-renames-the-declaring-file-alone.md, OQ-273)` };
}
if (want(10)) {
  const { reading, failure } = await childRename({ name: 'child-rename', symbol: 'countItems', renamed: 'tallyItems', files: ['src/rename-a.ts', 'src/rename-b.ts'], childScript: 'mcp:code_intelligence.find_referencing_symbols,mcp:code_intelligence.rename_symbol,answer' });
  results.childRename = reading;
  if (!reading.searchedFirst) throw new Error(`child-rename: the child's referencing-symbol search did not run before its rename: ${JSON.stringify(reading)}`);
  if (failure !== null) throw new Error(failure);
}
if (want(11)) {
  const { reading, failure } = await childRename({ name: 'child-rename-cold', symbol: 'sumItems', renamed: 'totalItems', files: ['src/cold-a.ts', 'src/cold-b.ts'], childScript: 'mcp:code_intelligence.rename_symbol,answer' });
  results.childRenameCold = reading;
  // Held to the end, so the launches after this one still run and report: the proof fails on it once they have.
  if (failure !== null) heldFailures.push(failure);
  // PD-MCP-004 clause 3: the search the run host sends before the rename writes no tool-call row; the model made one call.
  if (reading.searchRows !== 0) heldFailures.push(`child-rename-cold: the session holds ${reading.searchRows} reference-search row(s) beside the rename; the run host's warm-up must write none (PD-MCP-004)`);
  // PD-MCP-004 revision 2 (OQ-362): a `tsconfig.json` covers this workspace, so clause 5 does not apply: no `jsconfig.json` beside it.
  const { placed, adopted } = reading.projectFileLog;
  if (reading.projectFilesAfter.includes('jsconfig.json') || placed !== 0 || adopted !== 0) heldFailures.push(`child-rename-cold: a jsconfig.json was written beside the workspace's tsconfig.json (${placed} placement(s), ${adopted} adoption(s) in the log; at the root afterwards: ${reading.projectFilesAfter.join(', ')}); clause 5 applies only where no project file covers the declaring file (PD-MCP-004 revision 2)`);
}

// ---- 12. an EDIT tool renamed by the entry's tool_name_map is still read as a write --------------------------------
// fin42 (N59; REQ-MCP-005, REQ-ORCH-109): fin38 carried a granted callable's reported name to the engine, so a code-intelligence
// EDIT tool a `tool_name_map` renames is read as the write it is; it was pinned by unit tests alone, since the shipped entry renames
// nothing and no live run can reach it (docs/archive/defects/a-code-intelligence-edit-tool-renamed-by-tool-name-map-is-not-read-as-a-write.md).
// Here the global configuration renames the cross-file replacement, a delegated tester calls it by the new name across the whole
// project, and its stored report and child-report artifact must list both files it changed. No language server.
if (want(12)) {
  const RENAMED = 'replace_across_project';
  const first = join(workspace, 'src', 'mapped-c.ts');
  const second = join(workspace, 'docs', 'mapped-d.md');
  mkdirSync(join(workspace, 'docs'), { recursive: true });
  writeFileSync(first, "export const label = 'mappedToken';\n");
  writeFileSync(second, '# mappedToken\n');
  const delegating = WORKSPACE.replace('rotaris:\n  delegation_strategy: single\n', '');
  if (delegating === WORKSPACE) throw new Error('child-renamed-tool: the workspace configuration could not be made delegating');
  const mapped = `${GLOBAL}mcp_servers:\n  code_intelligence:\n    tool_name_map: { replace_in_files: ${RENAMED} }\n`;
  const r = await launch('child-renamed-tool', {
    ROTARIS_CAPTURE_PROMPT: 'delegate one tester that replaces a token across the project through a renamed tool', ROTARIS_INTENT_SCRIPT: 'moderate_feature',
    ROTARIS_SCRIPT: 'delegate:tester:replace-through-a-renamed-tool,wait:20000,answer',
    ROTARIS_CHILD_SCRIPT: `mcp:code_intelligence.${RENAMED},answer`,
    ROTARIS_SCRIPT_MCP_ARGS: JSON.stringify({ [RENAMED]: { needle: 'mappedToken', repl: 'remappedToken', mode: 'literal' } }),
    ROTARIS_CAPTURE_WAIT: 'result', ROTARIS_CAPTURE_WAIT_MS: '240000', ROTARIS_CAPTURE_AFTER_MS: '3000',
  }, { global: mapped, workspaceConfig: delegating, timeout: 330_000 });
  const { db, session: s } = sessionFrom(r);
  const calls = [...toolRows(db, s.session_id, RENAMED), ...toolRows(db, s.session_id, 'replace_in_files')];
  const children = db.prepare('SELECT canonical_name, persona, state, report, granted_mcp FROM children WHERE session_id = ?').all(s.session_id);
  const artifacts = db.prepare("SELECT edited_files FROM artifacts WHERE session_id = ? AND kind = 'child_report'").all(s.session_id);
  db.close();
  if (calls.length !== 1 || calls[0].status !== 'ok') throw new Error(`child-renamed-tool: the renamed replacement did not succeed: ${JSON.stringify(calls).slice(0, 800)}\n${lines(r.log, /code_intelligence|scripted:|tool_name_map/).slice(-10).join('\n')}`);
  for (const f of [first, second]) if (!readFileSync(f, 'utf8').includes('remappedToken')) throw new Error(`child-renamed-tool: ${f} was not changed on disk`);
  if (children.length !== 1) throw new Error(`child-renamed-tool: expected one child, found ${children.length}: ${JSON.stringify(children.map((c) => c.canonical_name))}`);
  const granted = JSON.parse(children[0].granted_mcp ?? 'null');
  const report = JSON.parse(children[0].report ?? 'null');
  const want12 = ['docs/mapped-d.md', 'src/mapped-c.ts'];
  const listed = Array.isArray(report?.edited_files) ? [...report.edited_files].sort() : [];
  if (JSON.stringify(listed) !== JSON.stringify(want12)) throw new Error(`child-renamed-tool: the child's report lists ${JSON.stringify(listed)}, not exactly the two files the renamed tool changed ${JSON.stringify(want12)} (REQ-MCP-005, REQ-ORCH-109); evidence ${JSON.stringify(granted?.renamed ?? null)}`);
  const artifactFiles = artifacts.map((a) => JSON.parse(a.edited_files ?? '[]').map((f) => (typeof f === 'string' ? f : f?.path)).sort());
  if (artifactFiles.length !== 1 || JSON.stringify(artifactFiles[0]) !== JSON.stringify(want12)) throw new Error(`child-renamed-tool: the child-report artifact lists ${JSON.stringify(artifactFiles)}, not exactly ${JSON.stringify(want12)} (REQ-LIBRARY-088)`);
  results.childRenamedTool = { callable: RENAMED, rowName: calls[0].entry?.tool_name ?? null, call: calls[0].status, child: children[0].canonical_name, persona: children[0].persona, state: children[0].state, renamedEvidence: granted?.renamed ?? null, reportEditedFiles: listed, artifactEditedFiles: artifactFiles[0], elapsedMs: r.elapsedMs };
  console.log(`[code-intel-proof] 12 renamed tool: ${children[0].persona} ${children[0].state} called ${RENAMED}, evidence ${JSON.stringify(granted?.renamed ?? null)}, report edited_files ${JSON.stringify(listed)}, artifact ${JSON.stringify(artifactFiles[0])} (${r.elapsedMs} ms)`);
}

// ---- 13 to 15. the rename where no project file covers the files (the live run's shape) -------------------------------
// fin47 (OQ-362): PD-MCP-004's search made launch 11's rename reach both files because a `tsconfig.json` covers them. The live
// `rename` scenario at 3c03287 renamed in the `todo-app` fixture — `.js`/`.jsx` and no `tsconfig.json` or `jsconfig.json`, as a
// Vite React project ships — and the rename changed the declaring file alone after the search: there the TypeScript language
// server holds only the files open in it, the runtime opens the declaring file alone, and the search answers nothing
// (docs/archive/defects/a-symbol-rename-that-is-the-servers-first-cross-file-request-renames-the-declaring-file-alone.md, reopened).
// Launch 13 is that shape in the built app: its own workspace, two ES modules, no project file, the rename as the child's only
// call. It was red until OQ-362 was ruled and built. PD-MCP-004 revision 2 (ruled 2026-10-20 under R-072), clause 5: the run host
// places a `jsconfig.json` of the product's own at the root for the search and the rename and removes it when the rename has
// answered, so each of these launches asserts the rename reached the calling file, exactly those two files in the report and the
// artifact, no search row, the application log's one placement and one removal of the product's file, and no project file left at
// the root. Launch 14 takes a symbol overview of the declaring file first, so the server has opened it before the file is placed;
// launch 15 is launch 11's two TypeScript files with no `tsconfig.json`. Each failure is held as launch 11's is, so the proof fails
// at its end; like launch 11 they rest on the runtime's internals and are re-run on every pin change.
const coldRenameFailures = (name, { reading, failure }, shape) => [
  ...(failure === null ? [] : [`${failure} — ${shape} (OQ-362, PD-MCP-004 revision 2)`]),
  ...(reading.searchRows === 0 ? [] : [`${name}: the session holds ${reading.searchRows} reference-search row(s) beside the rename; the run host's warm-up must write none (PD-MCP-004)`]),
  ...projectFileFailures(name, reading),
];
if (want(13)) {
  const outcome = await childRename({ name: 'child-rename-cold-js', symbol: 'countLeft', renamed: 'tallyLeft', files: ['src/cold-c.js', 'src/cold-d.js'], childScript: 'mcp:code_intelligence.rename_symbol,answer', ws: ownWorkspace('workspace-js', 'rename-js'), js: true });
  results.childRenameColdJs = { ...outcome.reading, projectFile: 'none' };
  heldFailures.push(...coldRenameFailures('child-rename-cold-js', outcome, 'a JavaScript workspace with no tsconfig.json or jsconfig.json, the live run\'s shape'));
}
if (want(14)) {
  const outcome = await childRename({
    name: 'child-rename-opened-js', symbol: 'countOpen', renamed: 'tallyOpen', files: ['src/opened-e.js', 'src/opened-f.js'], ws: ownWorkspace('workspace-js-opened', 'rename-js-opened'), js: true,
    childScript: 'mcp:code_intelligence.get_symbols_overview,mcp:code_intelligence.rename_symbol,answer',
    mcpArgs: { get_symbols_overview: { relative_path: 'src/opened-e.js' } },
  });
  results.childRenameOpenedJs = { ...outcome.reading, projectFile: 'none', before: 'a symbol overview of the declaring file' };
  heldFailures.push(...coldRenameFailures('child-rename-opened-js', outcome, 'a JavaScript workspace with no project file, the declaring file opened by a symbol overview first'));
}
if (want(15)) {
  const outcome = await childRename({ name: 'child-rename-cold-ts', symbol: 'sumBare', renamed: 'totalBare', files: ['src/bare-g.ts', 'src/bare-h.ts'], childScript: 'mcp:code_intelligence.rename_symbol,answer', ws: ownWorkspace('workspace-ts-bare', 'rename-ts-bare'), bare: true });
  results.childRenameColdTs = { ...outcome.reading, projectFile: 'none' };
  heldFailures.push(...coldRenameFailures('child-rename-cold-ts', outcome, 'two TypeScript files with no tsconfig.json'));
}

// ---- 7. self-containment (packaged only) ---------------------------------------------------------------------------
if (want(7) && packaged) {
  const fresh = join(output, 'fresh-local');
  mkdirSync(fresh, { recursive: true });
  const ws2 = join(output, 'workspace-contained');
  mkdirSync(join(ws2, 'src'), { recursive: true });
  writeFileSync(join(ws2, 'src', 'index.ts'), 'export function contained(): number { return 1; }\n');
  spawnSync('git', ['init', '-q'], { cwd: ws2, stdio: 'ignore' });
  // The whole isolation moves to `fresh`, not just its Windows half: overriding `LOCALAPPDATA` alone left
  // the XDG pair inherited from `baseEnv`, so on a POSIX host this launch shared the previous one's store.
  const blocked = { ...baseEnv, ...proofIsolationEnv({ local: fresh }), HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9', NO_PROXY: '', npm_config_proxy: 'http://127.0.0.1:9', npm_config_https_proxy: 'http://127.0.0.1:9', npm_config_offline: 'true', npm_config_cache: join(fresh, 'npm-cache-empty') };
  const c = await branch({ exe: packagedExe, before: [], tail: SERVER_TAIL(ws2), ws: ws2, env: blocked, call: { name: 'get_symbols_overview', args: { relative_path: 'src/index.ts' } }, callTimeoutMs: 120_000, sample: false });
  results.contained = { toolsListMs: c.toolsListMs, toolCount: c.toolNames?.length, call: c.call ?? null, error: c.error ?? null, fetchLines: c.fetchLines, exit: c.exit, verdict: c.call && !c.call.isError && /contained/.test(c.call.text) ? 'answered without fetching' : 'the runtime tried to fetch (IC-7 evidence)' };
  console.log(`[code-intel-proof] 7 contained: ${results.contained.verdict}; ${c.fetchLines.length} fetch line(s)`);
  // ESC-32 / IC-7 adopted: what the packaged runtime tried to fetch with outbound blocked must be a DECLARED package at its
  // declared version — the disclosure of REQ-MCP-118 is what the user was told, and it must be what happens.
  const declaredPins = (previous.disclosure?.declared ?? results.disclosure?.declared ?? []).map((d) => d.replace(/^.*: /, '').replace(' ', '@'));
  const tried = c.fetchLines.filter((l) => /npm install|uvx/.test(l));
  if (tried.length > 0 && declaredPins.length > 0 && !tried.some((l) => declaredPins.some((p) => l.includes(p)))) throw new Error(`contained: the runtime tried ${JSON.stringify(tried)}, none of which the disclosure declared (${declaredPins.join(', ')})`);
  results.contained.declaredFetch = tried.length === 0 ? 'nothing fetched' : declaredPins.filter((p) => tried.some((l) => l.includes(p)));
} else if (want(7)) {
  results.contained = 'skipped: ROTARIS_CODE_INTEL_PACKAGED is not set (the packaged binary is needed)';
}

writeFileSync(join(output, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
if (heldFailures.length > 0) throw new Error(`code-intel-proof FAILED after every launch ran (results.json written):\n${heldFailures.join('\n')}`);
console.log(`[code-intel-proof] PASSED → ${join(output, 'results.json')}`);
