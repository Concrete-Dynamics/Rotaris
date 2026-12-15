/**
 * The Git proof (Part O): the Git view and the worktrees, painted from what the workspace service reads and writes
 * (REQ-GIT-075..090, 102..112, 115..122, 158, 161; REQ-SHELL-125; ADR-0038's second execution). Scripted client,
 * scratch store, thirteen launches against one scratch profile (7 with a store directory of its own) whose workspace is a
 * repository with three commits, a local bare "remote" one commit behind (so `ahead 1` and one local-tinted row exist)
 * and `.rotaris/` ignored:
 *
 *   1. painted   — the header (branch, `ahead 1  behind 0`), one worktree row carrying the base and active markers and
 *                  `+0 -0 / 0`, three history rows exactly one of them local, the checkpoints card's no-session sentence,
 *                  the status strip's branch item, and `git view: N reads in M ms` logged; the divider dragged in by
 *                  keyboard (three Left presses) so a layout is written under `panels/git/state`.
 *   2. create    — New worktree → `feature/proof` typed → the derived directory → Create: a second row with
 *                  `ahead 0  behind 0`; the directory exists beside the workspace (REQ-GIT-115).
 *   3. isolated  — the sidebar's New session (the Overview's button until PD-SHELL-016, 2026-11-14) → isolation on → accept → the composer's prompt; the scripted run writes
 *                  NOTES.md IN the session worktree under `.rotaris/worktrees/<sid>` and not in the base, the session row
 *                  carries the binding, the worktree table shows the session id and `completed`, the base stays clean.
 *                  The strip names the worktree's branch (REQ-WORKSPACE-020): no ` ↑{n}` (the branch has no upstream yet),
 *                  the base checkout's sentence as its tooltip, and the worktree named in its accessible description alone.
 *   3b. worktree-ahead — the session branch pushed with an upstream, then NOTES.md committed in the worktree; the session reopened
 *                  through the browser: the strip reads `rotaris/session/<sid> ↑1`, tooltip "Branch this workspace is on:
 *                  rotaris/session/<sid>, 1 commit ahead." and the same sentence plus the worktree in its description —
 *                  the count against THAT branch's upstream, while the base checkout is 1 ahead of its own as well.
 *                  In 3 and 3b no worktree cell, heading or body, paints into its neighbour and the State cell's
 *                  `completed · ready` is cut nowhere, at 1440x900 and at the 1000x680 minimum (REQ-GIT-109, REQ-SHELL-022;
 *                  `lib/cell-paint.mjs`), and at 1440x900 the base row's `main` is drawn whole beside its tags. In 3b the
 *                  bound row (keyed by the session id) is among the rows measured at both sizes. In 3 and 3b every row's
 *                  Branch cell leaves room for at least its name's first character and the elision marker, and a name it
 *                  cuts is cut by its own box's `text-overflow: ellipsis` (`runMarksElision`), no tag lies past the
 *                  cell's edge (the base row's `main`, `base` and `active` at 1000x680), and every cell spans its row's
 *                  height.
 *   3c. presented — the session persisted as `paused_message_limit` while the app is closed; the Git view opened: the
 *                  bound row's State cell reads `paused · ready`, the presented status and never the persisted word
 *                  (REQ-NOTIFY-048/049, REQ-GIT-109); the status put back to `completed` after.
 *   4. delete    — a file dropped into `feature/proof`; Delete → Yes → Git refuses → the second confirmation → force:
 *                  the row is gone, the directory is gone, `Worktree deleted.` (REQ-GIT-111/117).
 *   5. relaunch  — the split dragged in (1) is restored (REQ-SHELL-069, `panels/git/state`).
 *   5b. carried-layout — the store rewritten as an older build kept it (one object per view under `panels/<view>`, no
 *                  `panels/version`), the overview's object at version 2 and the git one at version 1: the git split is
 *                  restored at 528 and stored under the three registered keys with the stamp 1, the version-2 object dropped
 *                  (REQ-SHELL-069, REQ-SHELL-006; `results.carriedLayout`).
 *   6. no-git    — PATH without Git: the header's empty version, `Working without Git` raised, no dialog (REQ-GIT-104).
 *   6b. not-a-repository — a plain folder that is not a repository, outside this one: no notice (REQ-GIT-104). In 6 and
 *                  6b the strip's branch item reads its state words whole and unshortened, the plain folder under a deep
 *                  path (REQ-GIT-161, OQ-193).
 *   6c. unborn-branch — a repository before its first commit, outside this one: REQ-WORKSPACE-029's branch name is empty,
 *                  so the strip's branch item is REQ-WORKSPACE-020's empty item — no text, no branch icon, no tooltip, no
 *                  accessible description (`results.unbornBranch`).
 *   7. configured-subpath — a repository whose file sets `worktree_storage_subpath: trees/sessions`: an isolated session's
 *                  tree is bound, written and listed by Git at `.rotaris/trees/sessions/<sid>`, and no `.rotaris/worktrees/`
 *                  is created (REQ-GIT-073, REQ-CONFIG-068, REQ-GIT-005; `results.configuredSubpath`).
 *   8. flow      — PD-GIT-005's worktree flow beside REQ-GIT-076/077's table and never in its place: `data-nodes="2"` with one
 *                  node per worktree carrying the one branch checked out on it and its base/active markers (the base tree's
 *                  `main`, the isolated session's `rotaris/session/<sid>`), the one edge as a sentence, the summary, and the
 *                  metrics band's four named tiles with their figures (`2`, `1 / 0`, `+0 -0 / 0`, the checkpoints card's own
 *                  count). Then the keyboard, at that program: the first node's control pressed with the pointer so it holds
 *                  the window's focus and reads `aria-pressed="true"`, ONE real Tab moving that focus to the second node's
 *                  control, and one real Return activating it — that node selected, the first released (`results.flow`).
 *
 * Evidence under `.proof/git-proof/`: one PNG and one log per launch, `results.json` (written on a red too, with each
 * scenario's time split between its launch and its headless assertions). `--skip-build` skips the build.
 *
 * Each launch is a SCENARIO of the name above, and `--only=<scenario>[,…]` runs the named ones alone while iterating;
 * `--list` prints them with what each needs. A scenario takes what it reads with it — `flow` runs `isolated` first, `create`
 * and `delete` run as a pair — and the run says what it pulled in and that it is PARTIAL (`lib/scenario-select.mjs`).
 * Only the whole script is a proof of the Git view. `pnpm proofs:run --smoke` runs `painted` (build, Electron, run host,
 * workspace service, store, preload commands, renderer paint, view chord, preferences) and `isolated` (a scripted run
 * through the model port and a tool call, its session row, worktree and checkpoint) as the built desktop app's readiness check.
 *
 * PD-SHELL-015 (2026-11-11): the capture variables name a view by its identifier (`git`), not by its digit. Git is the
 * fourth view (Ctrl+4); Mission is no view.
 */
// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { cleanEnvironment, findDatabases, hostSwitches, proofIsolationEnv } from './lib/harness.mjs';
import { overrunMessage, spawnBounded } from './lib/bounded-launch.mjs';
import { restatedFacts } from './lib/restated-facts.mjs';
import { parseEvals, readEval } from './lib/capture-evals.mjs';
import { cellPaintFindings, cellPaintProbe, cellsShortOfRow, controlsOutsideCell, runMarksElision, runShownWhole, runShowsLeadingChars } from './lib/cell-paint.mjs';
import { createScenarios, listing, parseOnly } from './lib/scenario-select.mjs';
import { startApp, stopApp, until } from './lib/driver.mjs';

// The launches, in the order they run. `needs` names an earlier scenario whose state this one reads; `closedBy` a later one
// that restores what this one leaves (`delete` removes the worktree `create` makes, and `flow` counts two worktrees).
const SCENARIOS = [
  { name: 'painted' },
  { name: 'create', closedBy: 'delete' },
  { name: 'isolated' },
  { name: 'worktree-ahead', needs: ['isolated'] },
  { name: 'presented', needs: ['isolated'] },
  { name: 'delete', needs: ['create'] },
  { name: 'relaunch', needs: ['painted'] },
  { name: 'carried-layout', needs: ['painted'] },
  { name: 'no-git' },
  { name: 'not-a-repository' },
  { name: 'unborn-branch' },
  { name: 'configured-subpath' },
  { name: 'flow', needs: ['isolated'] },
];
if (process.argv.includes('--list')) {
  console.log(listing(SCENARIOS));
  process.exit(0);
}
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const scenarios = createScenarios({ specs: SCENARIOS, only: parseOnly(onlyArg) });

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const repo = resolve(import.meta.dirname, '..', '..', '..');
const app = join(repo, 'apps', 'desktop');
const electron = process.platform === 'win32' ? join(repo, 'node_modules', 'electron', 'dist', 'electron.exe') : join(repo, 'node_modules', 'electron', 'dist', 'electron');
const output = resolve(repo, '.proof', 'git-proof');
if (relative(repo, output).startsWith(`..${sep}`) || relative(repo, output) === '..') throw new Error(`proof output escaped the repository: ${output}`);
rmSync(output, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
mkdirSync(output, { recursive: true });

if (!process.argv.includes('--skip-build')) {
  const built = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'pnpm --filter @rotaris/desktop build'], { cwd: repo, encoding: 'utf8', timeout: 180_000 })
    : spawnSync('pnpm', ['--filter', '@rotaris/desktop', 'build'], { cwd: repo, encoding: 'utf8', timeout: 180_000 });
  writeFileSync(join(output, 'build.log'), `${built.stdout ?? ''}\n${built.stderr ?? ''}`);
  if (built.status !== 0) throw new Error(`desktop build exited ${built.status ?? built.signal ?? 'unknown'}`);
}
if (!existsSync(electron)) throw new Error(`Electron executable is absent: ${electron}`);



// REQ-GIT-109 / REQ-SHELL-022: no worktree cell paints into its neighbour, and the State cell's two statuses are cut
// nowhere. Branch and Session elide by design (UIR-002), so a cut run there is no finding; an overrun is, in any column.
const WORKTREE_CELLS = cellPaintProbe('[data-testid="git-worktrees"] table.git__worktree-table');
const BOUND_ROW = '[data-testid="git-worktrees"] tr.git__row:not([data-session=""])';
const ELIDING_COLUMNS = ['Branch', 'Session'];
const cellVerdict = (measured, where) => {
  const findings = cellPaintFindings(measured, { elide: ELIDING_COLUMNS });
  if (findings.length > 0) throw new Error(`${where}: a worktree cell paints outside its column or is cut (REQ-GIT-109): ${findings.map((f) => `${f.row} ${f.column} ${f.kind} "${f.text}" — ${f.detail}`).join(' | ')}`);
  // Branch elides, so a cut name is no finding above; but every row still draws its name's first character and the marker
  // (UIR-002: the name elides, it does not vanish), and no tag is laid out past the cell's edge, where the cell's clip
  // hides it. Until 2026-10-04 the base row at 1000x680 drew neither `main` nor its `active` tag
  // (docs/archive/defects/the-git-views-base-row-hides-its-branch-name-behind-its-tags-at-the-minimum-window.md).
  const body = measured.rows.filter((r) => r.key !== 'header');
  const nameless = body.filter((r) => { const name = r.cells[0]?.runs.find((x) => !x.text.startsWith('[')); return !name || !runShowsLeadingChars(measured, r.key, 'Branch', name.text); });
  if (nameless.length > 0) throw new Error(`${where}: a worktree row's Branch cell leaves no room for its name's first character and the marker: ${nameless.map((r) => `${r.key} ${JSON.stringify(r.cells[0])}`).join(' | ')}`);
  // The room alone passes a name sliced off with no marker; the marker is the name box's own `text-overflow: ellipsis` over
  // a cut it can mark (fin16's verifier: until then only layout-regression.test.ts's stylesheet pin held it).
  const unmarked = body.filter((r) => { const name = r.cells[0]?.runs.find((x) => !x.text.startsWith('[')); return !name || !runMarksElision(measured, r.key, 'Branch', name.text); });
  if (unmarked.length > 0) throw new Error(`${where}: a worktree row's Branch name is cut with no elision marker: ${unmarked.map((r) => `${r.key} ${JSON.stringify(r.cells[0])}`).join(' | ')}`);
  const hidden = body.flatMap((r) => controlsOutsideCell(measured, r.key, 'Branch').map((x) => `${r.key} ${x}`));
  if (hidden.length > 0) throw new Error(`${where}: a Branch cell's tag lies past the cell's edge: ${hidden.join(' | ')}`);
  // Every cell spans its row: the Branch cell was itself the flex box until 2026-10-04, so its border and selected
  // background stopped short of the row's (same note).
  const short = cellsShortOfRow(measured);
  if (short.length > 0) throw new Error(`${where}: a worktree cell does not span its row's height: ${short.join(' | ')}`);
  return { viewport: measured.viewport, rows: measured.rows.length, findings: 0 };
};
const STRIP_BRANCH_ICON = '[data-testid="strip-branch"] i.ph-git-branch.status-strip__icon';
// REQ-WORKSPACE-149 rule 2 shortens a branch NAME from the middle; the state words are never shortened (REQ-GIT-161, OQ-193).
const STRIP_BRANCH_MIDDLE = '[data-testid="strip-branch"][data-middle="1"]';
const STRIP_BRANCH_AHEAD_ONE = '[data-testid="strip-branch"][title="Branch this workspace is on: main, 1 commit ahead."][aria-description="Branch this workspace is on: main, 1 commit ahead."]';
// REQ-WORKSPACE-020: while the item names an isolated worktree's branch, only its accessible description says so.
const WORKTREE_NOTE = 'It belongs to the isolated worktree the active run is using, not to the folder this window is open on.';
const STRIP_BRANCH_WORKTREE_NOTE = `[data-testid="strip-branch"][aria-description$="${WORKTREE_NOTE}"]`;
const STRIP_BRANCH_WORKTREE_TITLE = '[data-testid="strip-branch"][title^="Branch this workspace is on: rotaris/session/"]';
// The sentence the worktree branch carried until the acceptance repair (F8), for tooltip and description alike.
const STRIP_BRANCH_OLD_WORKTREE_SENTENCE = '[data-testid="strip-branch"][title^="Branch this session\'s worktree is on"]';
// PD-GIT-005's flow and its band: the region, the one focusable control per node, the edge sentences and the four tiles.
const FLOW = '[data-testid="git-flow"]';
const FLOW_SUMMARY = '[data-testid="git-flow-summary"]';
const FLOW_NODE = '[data-testid="git-flow-node"]';
const FLOW_SELECT = '[data-testid="git-flow-node-select"]';
const FLOW_EDGE = '[data-testid="git-flow-edge"]';
const BAND_TILE = '[data-testid="git-band-tile"]';
const PROBES = [
  '.git__title', '[data-testid="git-branch"]', '[data-testid="git-sync"]', '[data-testid="git-worktrees"] tr.git__row', '[data-testid="git-tag-base"]', '[data-testid="git-tag-active"]',
  '[data-testid="git-worktrees-empty"]', '[data-testid="git-history"] tr.git__commit', '[data-testid="git-history-empty"]', '[data-testid="git-checkpoints-empty"]', '[data-testid="git-checkpoint-row"]',
  '[data-testid="git-checkpoint-session"]', '[data-testid="git-divider"]', '[data-testid="acknowledgement-title"]', '[data-testid="strip-branch"]', '.notice__headline', '.app-shell',
  '[data-testid="git-new-worktree"]', '[data-testid="git-merge"]', '[data-testid="worktree-dialog"]', '[data-testid="git-confirm-force"]', '[data-testid="git-failure"]',
  // REQ-SHELL-042 / REQ-WORKSPACE-020: the strip's branch icon, and the base checkout's tooltip sentence with its full stop.
  STRIP_BRANCH_ICON, STRIP_BRANCH_AHEAD_ONE, STRIP_BRANCH_MIDDLE,
  STRIP_BRANCH_WORKTREE_NOTE, STRIP_BRANCH_WORKTREE_TITLE, STRIP_BRANCH_OLD_WORKTREE_SENTENCE,
  // PD-GIT-005: the flow, its nodes and their one control each, its edges and its summary, and the band's tiles.
  FLOW, FLOW_SUMMARY, FLOW_NODE, FLOW_SELECT, FLOW_EDGE, BAND_TILE,
];

async function launch(name, workspace, local, preferences, extra, timeoutMs = 120_000, moreProbes = []) {
  const png = join(output, `${name}.png`);
  const result = await scenarios.expensive(() => spawnBounded(electron, [join(app, 'out', 'main', 'index.js'), ...hostSwitches, workspace], {
    cwd: app, timeoutMs, windowsHide: true,
    env: {
      ...cleanEnvironment(), ...proofIsolationEnv({ local, preferences }),
      ROTARIS_MODEL_DIALECT: 'scripted', ROTARIS_CAPTURE_PNG: png, ROTARIS_CAPTURE_PROBE: [...PROBES, ...moreProbes].join(';;'), ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
      ...extra,
    },
  }));
  const log = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  writeFileSync(join(output, `${name}.log`), log);
  if (result.overran) throw new Error(`${overrunMessage(name, result, log)}\n(see ${name}.log)`);
  if (result.status !== 0) throw new Error(`${name} exited ${result.status ?? result.signal ?? 'unknown'}`);
  if (!existsSync(png)) throw new Error(`${name} produced no screenshot`);
  const probes = {};
  for (const line of log.split('\n')) {
    const m = /capture: probe (.+?) → (\[.*\])\s*$/.exec(line);
    if (m) { try { probes[m[1]] = JSON.parse(m[2]); } catch { probes[m[1]] = []; } }
  }
  return { png, log, probes };
}
const text = (probes, selector) => (probes[selector] ?? []).map((p) => p.text);
const first = (probes, selector) => (probes[selector] ?? [])[0] ?? null;
const rows = (probes) => probes['[data-testid="git-worktrees"] tr.git__row'] ?? [];
const readLine = (log) => { const m = /git view: (\d+) reads in (\d+) ms/.exec(log); return m ? { reads: Number(m[1]), ms: Number(m[2]) } : null; };
// Multi-step gestures must follow the rendered state, not offsets from boot.
function drive(name, interact) {
  return scenarios.expensive(async () => {
    const png = join(output, `${name}.png`);
    const logFile = join(root, 'app.log');
    rmSync(logFile, { force: true });
    const started = await startApp({ root, workspace });
    const d = started.driver;
    let readings;
    let probes;
    try {
      await d.click('.nav-item', { text: 'Git', settle: true, timeoutMs: 30_000 });
      await d.waitFor('[data-testid="git-new-worktree"]:enabled', { timeoutMs: 30_000 });
      readings = await interact(d);
      probes = Object.fromEntries(await Promise.all(PROBES.map(async (selector) => [selector, await d.probe(selector)])));
    } finally {
      const stopped = await stopApp(started, { screenshot: png });
      writeFileSync(join(output, `${name}.log`), readFileSync(logFile));
      if (stopped.overran || stopped.screenshot !== 'taken' || stopped.exit?.code !== 0) throw new Error(`${name}: ${JSON.stringify(stopped)}`);
    }
    return { png, probes, log: readFileSync(logFile, 'utf8'), readings };
  });
}
const fold = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

const root = join(output, 'profile');
const workspace = join(root, 'workspace');
const local = join(root, 'local');
const preferences = join(root, 'preferences');
mkdirSync(workspace, { recursive: true });
mkdirSync(local, { recursive: true });
mkdirSync(join(workspace, '.rotaris'), { recursive: true });
writeFileSync(join(workspace, '.rotaris', 'agents.yaml'), [
  '# scratch configuration written by the proof script',
  'models:',
  '  scripted: { provider: scripted, model_id: scripted }',
  'small_model: scripted',
  'medium_model: scripted',
  'large_model: scripted',
  'runtime:',
  '  permission_mode: autonomous',
  // REQ-ORCH-025: `single` grants the entry role the direct-work bundle, so the scripted `write` step has a tool to call.
  'rotaris:',
  '  delegation_strategy: single',
  '',
].join('\n'));
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 'proof', GIT_AUTHOR_EMAIL: 'proof@rotaris.local', GIT_COMMITTER_NAME: 'proof', GIT_COMMITTER_EMAIL: 'proof@rotaris.local' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: gitEnv }).toString().trim();
const commit = (message) => git(workspace, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
git(workspace, 'init', '-q', '-b', 'main');
// Both directories the load's amendment keeps ignored (REQ-CONFIG-013 / REQ-MCP-089; the runtime's marker since Parts T and U),
// so the amendment is a no-op on this scratch repository and the tree stays clean.
writeFileSync(join(workspace, '.gitignore'), '.rotaris/\n.serena/\n');
writeFileSync(join(workspace, 'README.md'), '# Git proof workspace\n');
git(workspace, 'add', 'README.md', '.gitignore');
commit('first');
writeFileSync(join(workspace, 'README.md'), '# Git proof workspace\n\nA second line.\n');
git(workspace, 'add', 'README.md');
commit('second');
// The local bare "remote": the branch pushed, then one more local commit → ahead 1, one local-tinted row (REQ-GIT-108).
const remote = join(root, 'remote.git');
git(root, 'clone', '-q', '--bare', workspace, remote);
git(workspace, 'remote', 'add', 'origin', remote);
git(workspace, 'push', '-q', '-u', 'origin', 'main');
writeFileSync(join(workspace, 'NOTES-BASE.md'), 'a local commit\n');
git(workspace, 'add', 'NOTES-BASE.md');
commit('third (local only)');
const results = {};
// The first-launch theme dialog is modal and takes the view chords' keys, and a scratch profile is a first launch, so it is
// answered beforehand through the product's own preference store (as `package.mjs` does; no seam). Before this, every launch
// here stood under the dialog: the capture was never on the Git view
// (docs/defects/resilience-proof-fails-twenty-three-scenarios-on-main-since-the-first-launch-theme-dialog-landed.md).
mkdirSync(preferences, { recursive: true });
writeFileSync(join(preferences, 'preferences.json'), `${JSON.stringify({ 'appearance/themeChosen': true }, null, 2)}\n`);
// A red leaves its evidence too: `results.json` with what passed before it and each scenario's time, the failed one named.
process.on('exit', (code) => {
  if (code !== 0) writeFileSync(join(output, 'results.json'), `${JSON.stringify({ ...results, ok: false, scenarios: scenarios.report() }, null, 2)}\n`);
});

// 1. Painted, with the divider dragged in by keyboard: click it, then Left three times (16 px each: 480 → 528).
await scenarios.run('painted', async () => {
  const painted = await launch('painted', workspace, local, preferences, {
    ROTARIS_CAPTURE_VIEW: 'git',
    ROTARIS_CAPTURE_CLICKS: '[data-testid="git-divider"]@3200',
    ROTARIS_CAPTURE_KEYS: 'Left@3600;;Left@3800;;Left@4000',
    ROTARIS_CAPTURE_END_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW_UNTIL: '[data-testid="git-sync"]>>ahead 1  behind 0@~20000', ROTARIS_CAPTURE_AFTER_MS: '4600',
  });
  const p = painted.probes;
  if (first(p, '.app-shell')?.data?.['data-view'] !== 'git') throw new Error(`the capture was not on the Git view (${first(p, '.app-shell')?.data?.['data-view'] ?? 'none'})`);
  // PD-GIT-002 (2026-11-11, narrowing REQ-GIT-075): the view is titled "Git", its navigation entry's label, not "Git workspace".
  if (text(p, '.git__title')[0] !== 'Git') throw new Error(`the Git view's title reads "${text(p, '.git__title')[0]}", not "Git" (PD-GIT-002)`);
  if (text(p, '[data-testid="git-branch"]')[0] !== 'main') throw new Error(`the header branch reads "${text(p, '[data-testid="git-branch"]')[0]}"`);
  if (text(p, '[data-testid="git-sync"]')[0] !== 'ahead 1  behind 0') throw new Error(`the sync label reads "${text(p, '[data-testid="git-sync"]')[0]}"`);
  const r = rows(p);
  if (r.length !== 1) throw new Error(`${r.length} worktree row(s) painted, expected 1: ${JSON.stringify(r)}`);
  if (r[0].data['data-base'] !== '1' || r[0].data['data-active'] !== '1') throw new Error(`the one row lacks the base or active marker: ${JSON.stringify(r[0].data)}`);
  if (!/\+0 -0 \/ 0/.test(r[0].text) || !/base/.test(r[0].text) || !/active/.test(r[0].text)) throw new Error(`the base row text is "${r[0].text}"`);
  const commits = p['[data-testid="git-history"] tr.git__commit'] ?? [];
  if (commits.length !== 3) throw new Error(`${commits.length} history rows painted, expected 3`);
  const local1 = commits.filter((c) => c.data['data-local'] === '1');
  if (local1.length !== 1 || !/third \(local only\)/.test(local1[0].text)) throw new Error(`the local rows are ${JSON.stringify(local1.map((c) => c.text))}`);
  if (text(p, '[data-testid="git-checkpoints-empty"]')[0] !== 'Start or open a session to see the checkpoints recorded for it.') throw new Error(`the checkpoints card reads "${text(p, '[data-testid="git-checkpoints-empty"]')[0]}"`);
  if (text(p, '[data-testid="strip-branch"]')[0] !== 'main ↑1') throw new Error(`the strip's branch item reads "${text(p, '[data-testid="strip-branch"]')[0]}"`);
  if ((p[STRIP_BRANCH_ICON] ?? []).length !== 1) throw new Error(`the strip's branch item draws ${(p[STRIP_BRANCH_ICON] ?? []).length} branch icon(s), expected 1 (REQ-SHELL-042)`);
  if ((p[STRIP_BRANCH_AHEAD_ONE] ?? []).length !== 1) throw new Error('the strip\'s branch tooltip and description are not "Branch this workspace is on: main, 1 commit ahead." (REQ-WORKSPACE-020)');
  if ((p[STRIP_BRANCH_MIDDLE] ?? []).length !== 1) throw new Error('the strip\'s branch name is not drawn under REQ-WORKSPACE-149 rule 2 (no data-middle)');
  const merge = first(p, '[data-testid="git-merge"]');
  if (!merge) throw new Error('no Merge selected button');
  const divider = first(p, '[data-testid="git-divider"]');
  if (divider?.data?.['aria-valuenow'] !== '528') throw new Error(`the divider did not move by the three Left presses: aria-valuenow=${divider?.data?.['aria-valuenow'] ?? 'absent'}`);
  const read = readLine(painted.log);
  if (!read) throw new Error('no "git view: N reads in M ms" line in the log');
  // PD-MONITOR-002, live-run finding a71-9: the line is the workspace service's, which did the reads; main does not say it again.
  if (!/workspace service: git view: \d+ reads in \d+ ms/.test(painted.log)) throw new Error('the git view line is not the workspace service\'s');
  const restated = restatedFacts(painted.log);
  if (restated.length > 0) throw new Error(`a fact reached the log twice: ${restated.map((r) => `line ${r.line}, ${r.fact} (owner: ${r.owner}): ${r.text}`).join(' | ')}`);
  const stored = JSON.parse(readFileSync(join(preferences, 'preferences.json'), 'utf8'));
  // REQ-SHELL-069 under REQ-SHELL-006's registered keys: the state, the pane count and the one version stamp.
  if (JSON.stringify(stored['panels/git/state']?.[1]) !== '528' || stored['panels/git/panes'] !== 2 || stored['panels/version'] !== 1 || 'panels/git' in stored) throw new Error(`panels/git/state was not written as [.., 528] with its pane count and version: ${JSON.stringify(stored)}`);
  results.painted = { branch: 'main', sync: text(p, '[data-testid="git-sync"]')[0], rows: r.length, history: commits.length, local: local1.length, reads: read.reads, readMs: read.ms, divider: 528, strip: { text: 'main ↑1', icon: 'ph-git-branch', title: 'Branch this workspace is on: main, 1 commit ahead.' }, png: painted.png };
});

// 2. Create a worktree through the dialog: the branch typed into the focused Branch field, the directory derived, Create.
const derived = join(root, 'feature-proof');
await scenarios.run('create', async () => {
  const created = await drive('create', async (d) => {
    await d.click('[data-testid="git-new-worktree"]', { settle: true });
    await d.click('[data-testid="worktree-branch"]', { settle: true });
    await d.type('feature/proof');
    await d.click('[data-testid="worktree-create"]:enabled', { settle: true });
    await d.waitFor('button[aria-label="Delete worktree feature/proof"]', { timeoutMs: 30_000 });
  });
  const p = created.probes;
  const r = rows(p);
  if (r.length !== 2) throw new Error(`${r.length} worktree row(s) after the create, expected 2: ${JSON.stringify(r.map((x) => x.text))}`);
  const proof = r.find((x) => /feature\/proof/.test(x.text));
  if (!proof) throw new Error(`no feature/proof row: ${JSON.stringify(r.map((x) => x.text))}`);
  if (fold(proof.data['data-path']) !== fold(derived)) throw new Error(`the new row's path is ${proof.data['data-path']}, expected ${derived}`);
  if (!/-\s*idle/.test(proof.text.replace(/\s+/g, ' ')) && !/idle/.test(proof.text)) throw new Error(`the new row lacks the idle state: "${proof.text}"`);
  if (!existsSync(join(derived, 'README.md'))) throw new Error(`the worktree directory was not created at ${derived}`);
  if (!/worktree created by the user: feature\/proof/.test(created.log)) throw new Error('main did not log the creation');
  results.create = { rows: r.length, path: derived, rowText: proof.text, png: created.png };
});

// 3. An isolated session through `/new worktree`; the scripted run writes NOTES.md, which must land in the worktree.
await scenarios.run('isolated', async () => {
  const isolated = await launch('isolated', workspace, local, preferences, {
    ROTARIS_SCRIPT: 'write,answer',
    // PD-SHELL-019: the isolated start is typed, `/new worktree`, since the launch dialog is gone.
    ROTARIS_CAPTURE_TYPE: '/new worktree>>composer@2800;;Write the notes.>>composer@4400',
    ROTARIS_CAPTURE_WAIT: 'result', ROTARIS_CAPTURE_WAIT_MS: '90000', ROTARIS_CAPTURE_AFTER_MS: '1500',
    ROTARIS_CAPTURE_END_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW_UNTIL: `${BOUND_ROW}@200~20000`,
    // The bound row's cells, measured once the Git view paints it at the opening size (1440x900).
    ROTARIS_CAPTURE_EVAL_AT: `${WORKTREE_CELLS}>>${BOUND_ROW}@~170000`,
  }, 180_000);
  const databases = findDatabases(local);
  if (databases.length !== 1) throw new Error(`expected one workspace database below ${local}; found ${databases.length}`);
  const db = new Database(databases[0], { readonly: true });
  const session = db.prepare('SELECT session_id, execution_status, worktree, sandbox_mode FROM sessions ORDER BY created_at DESC, rowid DESC LIMIT 1').get();
  db.close();
  if (!session) throw new Error('no session row was written');
  if (session.execution_status !== 'completed') throw new Error(`the run ended ${session.execution_status}`);
  if (session.worktree === null) throw new Error('the session row carries no worktree binding');
  const binding = JSON.parse(session.worktree);
  const expectedPath = join(workspace, '.rotaris', 'worktrees', session.session_id);
  if (fold(binding.worktree_path) !== fold(expectedPath)) throw new Error(`the binding's path is ${binding.worktree_path}, expected ${expectedPath}`);
  if (binding.branch !== `rotaris/session/${session.session_id}`) throw new Error(`the binding's branch is ${binding.branch}`);
  if (binding.base_branch !== 'main' || binding.created_by_session !== true || binding.merge_status !== 'ready') throw new Error(`the binding is ${session.worktree}`);
  if (session.sandbox_mode !== 'off') throw new Error(`the recorded sandbox mode is ${session.sandbox_mode}`);
  if (!existsSync(join(expectedPath, 'NOTES.md'))) throw new Error(`NOTES.md was not written in the worktree ${expectedPath}`);
  if (existsSync(join(workspace, 'NOTES.md'))) throw new Error('NOTES.md was written in the base workspace');
  const status = git(workspace, 'status', '--porcelain');
  if (status !== '') throw new Error(`the base tree is not clean after the isolated run:\n${status}`);
  const p = isolated.probes;
  const r = rows(p);
  const bound = r.find((x) => x.data['data-session'] === session.session_id);
  if (!bound) throw new Error(`no worktree row carries the session id ${session.session_id}: ${JSON.stringify(r.map((x) => [x.data['data-session'], x.text]))}`);
  if (!/completed/.test(bound.text) || !new RegExp(`rotaris/session/${session.session_id}`).test(bound.text)) throw new Error(`the bound row reads "${bound.text}"`);
  // REQ-GIT-109: both statuses legible — `completed · ready` inside the State column, not under the Ahead figure.
  const cells = readEval(parseEvals(isolated.log), 170000, WORKTREE_CELLS);
  if (!cells?.rows?.some((x) => x.key === session.session_id)) throw new Error(`the bound row's cells were not measured: ${JSON.stringify(cells)?.slice(0, 400)}`);
  const cellsOpening = cellVerdict(cells, `isolated at ${cells.viewport?.join('x')}`);
  if (!new RegExp(`session ${session.session_id} bound to .* on rotaris/session/${session.session_id} \\(created by the session\\)`).test(isolated.log)) throw new Error('main did not log the binding');
  if (!/is isolated: the run works in/.test(isolated.log)) throw new Error('the run host did not log the effective root');
  const picker = first(p, '[data-testid="git-checkpoint-session"]');
  if (!picker || !new RegExp(` · rotaris/session/${session.session_id}`).test(picker.text)) throw new Error(`the checkpoint picker reads "${picker?.text ?? 'absent'}"`);
  // Since Part P an isolated run records a checkpoint per closing iteration (REQ-GIT-044's unset default): the card lists it.
  // (Until then this line asserted the card's empty sentence; the checkpoint proof owns the card's rows in detail.)
  const ckptRows = p['[data-testid="git-checkpoint-row"]'] ?? [];
  if (ckptRows.length !== 1) throw new Error(`the checkpoints card lists ${ckptRows.length} row(s) for the isolated session, expected 1`);
  // REQ-WORKSPACE-020: the strip names the worktree's branch as any branch name is named; it has no upstream, so no marker
  // (the base checkout is 1 ahead of ITS upstream, which must not be borrowed); only the description names the worktree.
  const strip = text(p, '[data-testid="strip-branch"]')[0];
  if (strip !== `rotaris/session/${session.session_id}`) throw new Error(`the strip's branch item reads "${strip}" for the isolated session, expected rotaris/session/${session.session_id} with no ahead marker`);
  if ((p[STRIP_BRANCH_WORKTREE_TITLE] ?? []).length !== 1 || (p[STRIP_BRANCH_WORKTREE_NOTE] ?? []).length !== 1) throw new Error('the strip\'s worktree branch does not carry the base sentence as its tooltip and the worktree in its description (REQ-WORKSPACE-020)');
  if ((p[STRIP_BRANCH_OLD_WORKTREE_SENTENCE] ?? []).length !== 0) throw new Error('the strip\'s worktree branch still carries "Branch this session\'s worktree is on: …"');
  results.isolated = { sessionId: session.session_id, status: session.execution_status, binding, checkpointRows: ckptRows.length, notesInWorktree: true, notesInBase: false, baseClean: true, rowText: bound.text, cells: cellsOpening, strip, png: isolated.png };
});

// 3b. The session branch given an upstream and one commit beyond it; the session reopened: the strip's ` ↑1` is THAT
// branch's count against ITS upstream (REQ-WORKSPACE-020), read by the workspace service (`upstreamAhead`).
await scenarios.run('worktree-ahead', async () => {
  const sid = results.isolated.sessionId;
  const tree = join(workspace, '.rotaris', 'worktrees', sid);
  const branch = `rotaris/session/${sid}`;
  git(tree, 'push', '-q', '-u', 'origin', branch);
  git(tree, 'add', 'NOTES.md');
  git(tree, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'notes (worktree, local only)');
  const title = `Branch this workspace is on: ${branch}, 1 commit ahead.`;
  const exact = `[data-testid="strip-branch"][title="${title}"][aria-description="${title} ${WORKTREE_NOTE}"]`;
  // The worktree cells measured at the opening size once the bound row paints, then at REQ-SHELL-022's 1000x680 minimum
  // (a PNG kept of it), and the window put back before the end probes read the strip at the opening size.
  const minimumPng = join(output, 'worktree-ahead-minimum.png');
  const ahead = await launch('worktree-ahead', workspace, local, preferences, {
    ROTARIS_CAPTURE_RESUME: sid, ROTARIS_CAPTURE_END_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW_MS: '7000', ROTARIS_CAPTURE_AFTER_MS: '3000',
    ROTARIS_CAPTURE_EVAL_AT: `${WORKTREE_CELLS}>>${BOUND_ROW}@~6000;;${WORKTREE_CELLS}@7800`,
    ROTARIS_CAPTURE_RESIZE: '1000x680@6500;;1440x900@8800',
    ROTARIS_CAPTURE_SHOT: `${minimumPng}@8200`,
  }, 120_000, [exact]);
  const p = ahead.probes;
  if (!ahead.log.includes(`capture: opened session "${sid}" from the browser`)) throw new Error(`the session ${sid} was not reopened through the browser (see worktree-ahead.log)`);
  const strip = text(p, '[data-testid="strip-branch"]')[0];
  if (strip !== `${branch} ↑1`) throw new Error(`the strip's branch item reads "${strip}", expected "${branch} ↑1" (REQ-WORKSPACE-020: the ahead count against the worktree branch's upstream)`);
  if ((p[exact] ?? []).length !== 1) throw new Error(`the strip's worktree branch tooltip is not "${title}" with the worktree named in its description alone`);
  if ((p[STRIP_BRANCH_ICON] ?? []).length !== 1) throw new Error('the strip\'s worktree branch draws no branch icon');
  const evals = parseEvals(ahead.log);
  const opening = readEval(evals, 6000, WORKTREE_CELLS);
  const minimum = readEval(evals, 7800, WORKTREE_CELLS);
  if (opening?.viewport?.join('x') !== '1440x900') throw new Error(`the opening-size cell measurement was taken at ${opening?.viewport?.join('x') ?? 'no size'}: ${JSON.stringify(opening)?.slice(0, 300)}`);
  if (minimum?.viewport?.join('x') !== '1000x680') throw new Error(`the minimum-size cell measurement was taken at ${minimum?.viewport?.join('x') ?? 'no size'}: ${JSON.stringify(minimum)?.slice(0, 300)}`);
  // The opening wait goes ahead on its timeout and the minimum read is pinned to the clock, so neither proves by itself
  // that the bound row had painted: on a slow host both could measure the base row alone and pass. The row keyed by the
  // session id must be among the rows each measured.
  for (const [where, measured] of [['1440x900', opening], ['1000x680', minimum]]) {
    if (!measured.rows?.some((x) => x.key === sid)) throw new Error(`the bound row (${sid}) was not among the worktree cells measured at ${where}: ${JSON.stringify(measured.rows?.map((x) => x.key))}`);
  }
  const cellsAtOpening = cellVerdict(opening, 'worktree-ahead at 1440x900');
  const cellsAtMinimum = cellVerdict(minimum, 'worktree-ahead at 1000x680');
  // The Branch column has room at the opening size, so the base row's `main` is drawn whole beside its two tags: elision is
  // for a column that has run out of room, not for a cell capped narrower than its own column.
  const baseRow = opening.rows.find((x) => x.cells[0]?.runs.some((r) => r.text === 'main'));
  if (!baseRow || !runShownWhole(opening, baseRow.key, 'Branch', 'main')) throw new Error(`at 1440x900 the base row's branch is not drawn whole: ${JSON.stringify(baseRow?.cells[0])}`);
  // At the minimum the base row is among the rows measured, so the verdict above read its `main` (at least `m` and the
  // marker) and its two tags (inside the cell) there too.
  if (!minimum.rows.some((x) => x.key === baseRow.key)) throw new Error(`the base row (${baseRow.key}) was not among the worktree cells measured at 1000x680`);
  // Whether the base row's `main` was cut there (fin16's `m…`), so the results say whether the marker check above read a cut
  // or only names drawn whole; and, when cut, what its name box measured.
  const baseAtMinimum = minimum.rows.find((x) => x.key === baseRow.key)?.cells[0]?.runs.find((r) => r.text === 'main');
  const baseBranchCutAtMinimum = !runShownWhole(minimum, baseRow.key, 'Branch', 'main');
  if (!existsSync(minimumPng)) throw new Error('no PNG was kept of the Git view at the minimum size');
  results.worktreeAhead = { strip, title, description: `${title} ${WORKTREE_NOTE}`, cells: { opening: cellsAtOpening, minimum: cellsAtMinimum, baseBranchWhole: true, baseBranchCutAtMinimum, baseBranchMarker: baseAtMinimum?.marker ?? null }, png: ahead.png, minimumPng };
});

// 3c. The bound row's State cell draws the PRESENTED status (REQ-NOTIFY-048/049, REQ-GIT-109): the session's persisted
// `execution_status` set to `paused_message_limit` while the app is closed, the Git view opened without reopening the
// session. The session listing carries the persisted word; the row must read `paused · ready`. Until 2026-10-04 it read
// `paused_message_limit · ready` (docs/archive/defects/the-git-views-state-cell-renders-the-raw-persisted-execution-status.md).
// The status is put back afterwards, so the launches after this one see the session as the run left it.
await scenarios.run('presented', async () => {
  const sid = results.isolated.sessionId;
  const databases = findDatabases(local);
  const setStatus = (status) => { const db = new Database(databases[0]); db.prepare('UPDATE sessions SET execution_status = ? WHERE session_id = ?').run(status, sid); db.close(); };
  const stateCell = `[data-testid="git-worktrees"] tr.git__row[data-session="${sid}"] td.git__cell-state`;
  setStatus('paused_message_limit');
  let presented;
  try {
    presented = await launch('presented', workspace, local, preferences, {
      ROTARIS_CAPTURE_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW: 'git',
      ROTARIS_CAPTURE_END_VIEW_UNTIL: `${stateCell}>>paused · ready@~30000`,
    }, 120_000, [stateCell]);
  } finally {
    setStatus('completed');
  }
  const state = text(presented.probes, stateCell);
  if (state.length !== 1) throw new Error(`the bound row's State cell was not found once: ${JSON.stringify(state)}`);
  if (state[0] !== 'paused · ready') throw new Error(`the bound row's State cell reads "${state[0]}" for a session persisted as paused_message_limit, expected "paused · ready" (REQ-NOTIFY-048/049: never the persisted word)`);
  results.presented = { persisted: 'paused_message_limit', state: state[0], png: presented.png };
});

// 4. Delete the manual worktree through the two-step confirmation: a file dropped in first so Git refuses without --force.
await scenarios.run('delete', async () => {
  writeFileSync(join(derived, 'DROPPED.txt'), 'uncommitted work\n');
  const deleted = await drive('delete', async (d) => {
    await d.click('button[aria-label="Delete worktree feature/proof"]', { settle: true });
    await d.click('[data-testid="git-confirm-delete"] .btn-danger', { settle: true });
    await d.click('[data-testid="git-confirm-force"] .btn-danger', { settle: true });
    await d.waitFor('[data-testid="acknowledgement-title"]', { text: 'Worktree deleted.', timeoutMs: 30_000 });
    await until(() => d.probe('button[aria-label="Delete worktree feature/proof"]'), (buttons) => !buttons.length, { what: 'deleted row removed' });
  });
  const p = deleted.probes;
  if (!/worktree remove refused \(needs force\)/.test(deleted.log)) throw new Error('Git did not refuse the first removal for uncommitted work');
  if (!/worktree deleted by the user: .* \(forced\)/.test(deleted.log)) throw new Error('the forced removal was not logged');
  if (existsSync(derived)) throw new Error(`the worktree directory still exists at ${derived}`);
  const r = rows(p);
  if (r.some((x) => /feature\/proof/.test(x.text))) throw new Error('the feature/proof row is still in the table');
  if (text(p, '[data-testid="acknowledgement-title"]')[0] !== 'Worktree deleted.') throw new Error(`the toast reads "${text(p, '[data-testid="acknowledgement-title"]')[0] ?? 'absent'}"`);
  if ((p['[data-testid="git-failure"]'] ?? []).length > 0) throw new Error('a failure dialog is open after the delete');
  results.delete = { rows: r.length, directoryGone: true, toast: 'Worktree deleted.', png: deleted.png };
});

// 5. Relaunch: the split dragged in (1) is restored from panels/git/state.
await scenarios.run('relaunch', async () => {
  const relaunch = await launch('relaunch', workspace, local, preferences, { ROTARIS_CAPTURE_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW_MS: '800', ROTARIS_CAPTURE_AFTER_MS: '3500' });
  const divider = first(relaunch.probes, '[data-testid="git-divider"]');
  if (divider?.data?.['aria-valuenow'] !== '528') throw new Error(`the stored split was not restored: aria-valuenow=${divider?.data?.['aria-valuenow'] ?? 'absent'}`);
  results.relaunch = { split: 528, rows: rows(relaunch.probes).length, png: relaunch.png };
});

// 5b. Carried layout: the store as an older build wrote it, one object per view under `panels/<view>` and no `panels/version`,
// the overview's object (migrated first) at version 2 and the git one at version 1. Only the version-1 object is carried, and
// the stamp is 1, so the git split is restored at 528; until 2026-10-14 the overview object's 2 became the one stamp and every
// layout fell back to its default (REQ-SHELL-069, REQ-SHELL-006;
// docs/archive/defects/the-pane-layout-carry-over-stamps-every-layout-with-the-first-old-objects-version.md).
await scenarios.run('carried-layout', async () => {
  const file = join(preferences, 'preferences.json');
  const before = JSON.parse(readFileSync(file, 'utf8'));
  const gitState = before['panels/git/state'];
  const old = Object.fromEntries(Object.entries(before).filter(([key]) => !key.startsWith('panels/')));
  writeFileSync(file, `${JSON.stringify({ ...old, 'panels/overview': { version: 2, panes: 2, sizes: [111, 222] }, 'panels/git': { version: 1, panes: 2, sizes: gitState } }, null, 2)}\n`);
  const carried = await launch('carried-layout', workspace, local, preferences, { ROTARIS_CAPTURE_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW_MS: '800', ROTARIS_CAPTURE_AFTER_MS: '3500' });
  const divider = first(carried.probes, '[data-testid="git-divider"]');
  if (divider?.data?.['aria-valuenow'] !== '528') throw new Error(`the version-1 git layout was not carried over beside an overview layout at version 2: aria-valuenow=${divider?.data?.['aria-valuenow'] ?? 'absent'}`);
  const after = JSON.parse(readFileSync(file, 'utf8'));
  if (after['panels/version'] !== 1 || JSON.stringify(after['panels/git/state']) !== JSON.stringify(gitState) || after['panels/git/panes'] !== 2) throw new Error(`the carried git layout was not stored under the three keys with the stamp 1: ${JSON.stringify(after)}`);
  if ('panels/overview' in after || 'panels/git' in after) throw new Error(`an old layout object survived the carry-over: ${JSON.stringify(after)}`);
  if (JSON.stringify(after['panels/overview/state']) === JSON.stringify([111, 222])) throw new Error(`the overview layout at version 2 was carried: ${JSON.stringify(after)}`);
  results.carriedLayout = { split: 528, stamp: after['panels/version'], overviewCarried: false, png: carried.png };
});

// 6. PATH without Git: the header's empty version, the notice raised in main, no dialog.
await scenarios.run('no-git', async () => {
  const noGitPath = process.platform === 'win32' ? 'C:\\Windows\\System32' : '/nonexistent';
  const noGit = await launch('no-git', workspace, local, preferences, { ROTARIS_CAPTURE_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW_MS: '800', ROTARIS_CAPTURE_AFTER_MS: '3500', PATH: noGitPath, Path: noGitPath });
  const p = noGit.probes;
  if (text(p, '[data-testid="git-branch"]')[0] !== 'not a git repository') throw new Error(`with no git the header reads "${text(p, '[data-testid="git-branch"]')[0]}"`);
  if (text(p, '[data-testid="git-sync"]')[0] !== 'ahead —  behind —') throw new Error(`with no git the sync label reads "${text(p, '[data-testid="git-sync"]')[0]}"`);
  if (!/notice: Working without Git/.test(noGit.log)) throw new Error('the Working without Git notice was not raised');
  // The workspace service's line names the root ahead of the state: `git view: N reads in M ms (<root>: git=false …)`.
  if (!/git view: \d+ reads in \d+ ms \([^\n]*git=false/.test(noGit.log)) throw new Error('the read did not end in the git=false state');
  const restatedNoGit = restatedFacts(noGit.log);
  if (restatedNoGit.length > 0) throw new Error(`with no git a fact reached the log twice: ${restatedNoGit.map((r) => r.text).join(' | ')}`);
  if (/Error box|dialog/i.test(noGit.log.split('\n').filter((l) => /git view/.test(l)).join('\n'))) throw new Error('a dialog was raised for a missing git');
  const headlines = text(p, '.notice__headline');
  // ADR-0049 holds ONE current notice: the first-launch provider notice, raised 800 ms after the workspace opened, may have replaced it by capture time.
  // OQ-193's build reading, confirmed 2026-10-06 by R-071: the item conveys the state in words (REQ-GIT-161), and carries no branch icon, as it shows no branch name.
  if ((p[STRIP_BRANCH_ICON] ?? []).length !== 0) throw new Error('with no git the strip\'s branch item draws a branch icon');
  if (text(p, '[data-testid="strip-branch"]')[0] !== 'no git' || (p[STRIP_BRANCH_MIDDLE] ?? []).length !== 0) throw new Error(`with no git the strip's branch item reads "${text(p, '[data-testid="strip-branch"]')[0]}" (middle-shortened: ${(p[STRIP_BRANCH_MIDDLE] ?? []).length})`);
  results.noGit = { header: 'not a git repository', noticeRaised: true, noticeOnScreenAtCapture: headlines.some((h) => /Working without Git/.test(h)), headlinesAtCapture: headlines, dialog: false, strip: text(p, '[data-testid="strip-branch"]')[0], png: noGit.png };
});
// 6b. A plain folder that is not a repository: the same header, and no notice. It must live OUTSIDE this repository —
// a folder under `.proof/git-proof/` is inside the product's own checkout, and Git (asked, REQ-GIT-103) rightly says so.
// Deep on purpose: the strip's path link beside the branch item must be shortened, and the state words `no git repository`
// must still read whole (REQ-GIT-161, OQ-193). Until the 2026-10-03 repair round they were middle-shortened to `no …ry`.
await scenarios.run('not-a-repository', async () => {
  const plainRoot = mkdtempSync(join(tmpdir(), 'rotaris-git-proof-plain-'));
  const plain = join(plainRoot, 'a-plain-folder-deep-enough-that-the-status-strip-must-shorten-its-path-beside-the-branch-item', '349f6b0e-6880-59f4-942d-818d53f7b76a', 'plain');
  mkdirSync(join(plain, '.rotaris'), { recursive: true });
  writeFileSync(join(plain, '.rotaris', 'agents.yaml'), readFileSync(join(workspace, '.rotaris', 'agents.yaml'), 'utf8'));
  const notRepo = await launch('not-a-repository', plain, local, preferences, { ROTARIS_CAPTURE_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW_MS: '800', ROTARIS_CAPTURE_AFTER_MS: '3500' });
  const p = notRepo.probes;
  if (text(p, '[data-testid="git-branch"]')[0] !== 'not a git repository') throw new Error(`for a plain folder the header reads "${text(p, '[data-testid="git-branch"]')[0]}"`);
  if (/Working without Git/.test(notRepo.log)) throw new Error('a plain folder raised the Working without Git notice');
  if (text(p, '.notice__headline').some((h) => /Working without Git/.test(h))) throw new Error('the Working without Git notice is on screen for a plain folder');
  if ((p['[data-testid="git-worktrees-empty"]'] ?? []).length !== 1 || (p['[data-testid="git-history-empty"]'] ?? []).length !== 1) throw new Error('the two empty states were not painted for a plain folder');
  if ((p[STRIP_BRANCH_ICON] ?? []).length !== 0) throw new Error('for a plain folder the strip\'s branch item draws a branch icon');
  if (text(p, '[data-testid="strip-branch"]')[0] !== 'no git repository' || (p[STRIP_BRANCH_MIDDLE] ?? []).length !== 0) throw new Error(`for a plain folder under a deep path the strip's branch item reads "${text(p, '[data-testid="strip-branch"]')[0]}" (middle-shortened: ${(p[STRIP_BRANCH_MIDDLE] ?? []).length})`);
  results.notRepository = { header: 'not a git repository', notice: false, emptyStates: 2, strip: text(p, '[data-testid="strip-branch"]')[0], png: notRepo.png };
  try { rmSync(plainRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* scratch left to the temp folder */ }
});
// 6c. A repository before its first commit (an unborn branch): REQ-WORKSPACE-029's branch name is empty, and REQ-WORKSPACE-020
// renders the item as empty text — no icon, no arrow, no tooltip; PD-WORKSPACE-008's words name other states only. Until fin22
// the item drew the branch icon and a branch named `—`, "Branch this workspace is on: —."
// (`docs/archive/defects/the-status-strips-branch-item-draws-an-unborn-branch-as-a-branch-named-dash.md`). Outside this
// repository, for the reason 6b gives.
const STRIP_BRANCH_EMPTY = '[data-testid="strip-branch"][data-branch-state="empty"][aria-label="Checked-out branch"]';
const STRIP_BRANCH_TITLED = '[data-testid="strip-branch"][title]';
const STRIP_BRANCH_DESCRIBED = '[data-testid="strip-branch"][aria-description]';
await scenarios.run('unborn-branch', async () => {
  const unbornRoot = mkdtempSync(join(tmpdir(), 'rotaris-git-proof-unborn-'));
  const unborn = join(unbornRoot, 'unborn');
  mkdirSync(join(unborn, '.rotaris'), { recursive: true });
  writeFileSync(join(unborn, '.rotaris', 'agents.yaml'), readFileSync(join(workspace, '.rotaris', 'agents.yaml'), 'utf8'));
  git(unborn, 'init', '-q', '-b', 'main');
  const unbornRun = await launch('unborn-branch', unborn, local, preferences, { ROTARIS_CAPTURE_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW: 'git', ROTARIS_CAPTURE_END_VIEW_MS: '800', ROTARIS_CAPTURE_AFTER_MS: '3500' }, 120_000, [STRIP_BRANCH_EMPTY, STRIP_BRANCH_TITLED, STRIP_BRANCH_DESCRIBED]);
  const p = unbornRun.probes;
  if (!/git view: \d+ reads in \d+ ms/.test(unbornRun.log)) throw new Error('the unborn repository was never read');
  if ((p[STRIP_BRANCH_EMPTY] ?? []).length !== 1) throw new Error(`for an unborn branch the strip's branch item is not the empty item: ${JSON.stringify(p['[data-testid="strip-branch"]'] ?? [])}`);
  if (text(p, '[data-testid="strip-branch"]')[0] !== '') throw new Error(`for an unborn branch the strip's branch item reads "${text(p, '[data-testid="strip-branch"]')[0]}"`);
  if ((p[STRIP_BRANCH_ICON] ?? []).length !== 0) throw new Error('for an unborn branch the strip\'s branch item draws a branch icon');
  if ((p[STRIP_BRANCH_TITLED] ?? []).length !== 0 || (p[STRIP_BRANCH_DESCRIBED] ?? []).length !== 0) throw new Error('for an unborn branch the strip\'s branch item carries a tooltip or an accessible description');
  results.unbornBranch = { strip: '', icon: false, tooltip: false, description: false, png: unbornRun.png };
  try { rmSync(unbornRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* scratch left to the temp folder */ }
});

// 7. A configured `worktree_storage_subpath` (REQ-GIT-073, REQ-CONFIG-068, REQ-GIT-005): an isolated session in a repository whose
// file names `trees/sessions` is placed under `.rotaris/trees/sessions/<sid>`, and nothing is created under the default
// `.rotaris/worktrees/`. Until fin41 main sent no subpath and the tree went under `worktrees/` whatever the file said
// (`docs/archive/defects/a-configured-worktree-storage-subpath-is-loaded-but-never-reaches-worktree-creation.md`). Its own
// repository and its own store directory, so the session and the database read here are this launch's alone.
await scenarios.run('configured-subpath', async () => {
  const subpathRoot = join(root, 'configured-subpath');
  const subpathWorkspace = join(subpathRoot, 'workspace');
  const subpathLocal = join(subpathRoot, 'local');
  mkdirSync(join(subpathWorkspace, '.rotaris'), { recursive: true });
  mkdirSync(subpathLocal, { recursive: true });
  writeFileSync(join(subpathWorkspace, '.rotaris', 'agents.yaml'), `${readFileSync(join(workspace, '.rotaris', 'agents.yaml'), 'utf8')}worktree_storage_subpath: trees/sessions\n`);
  git(subpathWorkspace, 'init', '-q', '-b', 'main');
  writeFileSync(join(subpathWorkspace, '.gitignore'), '.rotaris/\n.serena/\n');
  writeFileSync(join(subpathWorkspace, 'README.md'), '# Configured subpath\n');
  git(subpathWorkspace, 'add', 'README.md', '.gitignore');
  git(subpathWorkspace, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'first');
  const subpathRun = await launch('configured-subpath', subpathWorkspace, subpathLocal, preferences, {
    ROTARIS_SCRIPT: 'write,answer',
    // PD-SHELL-019: the isolated start is typed, `/new worktree`, since the launch dialog is gone.
    ROTARIS_CAPTURE_TYPE: '/new worktree>>composer@2800;;Write the notes.>>composer@4400',
    ROTARIS_CAPTURE_WAIT: 'result', ROTARIS_CAPTURE_WAIT_MS: '90000', ROTARIS_CAPTURE_AFTER_MS: '1500',
  }, 180_000);
  const databases = findDatabases(subpathLocal);
  if (databases.length !== 1) throw new Error(`configured-subpath: expected one workspace database below ${subpathLocal}; found ${databases.length}`);
  const db = new Database(databases[0], { readonly: true });
  const session = db.prepare('SELECT session_id, execution_status, worktree FROM sessions ORDER BY created_at DESC, rowid DESC LIMIT 1').get();
  db.close();
  if (!session) throw new Error('configured-subpath: no session row was written');
  if (session.execution_status !== 'completed') throw new Error(`configured-subpath: the run ended ${session.execution_status}`);
  if (session.worktree === null) throw new Error('configured-subpath: the session row carries no worktree binding');
  const binding = JSON.parse(session.worktree);
  const expectedPath = join(subpathWorkspace, '.rotaris', 'trees', 'sessions', session.session_id);
  if (fold(binding.worktree_path) !== fold(expectedPath)) throw new Error(`configured-subpath: the binding's path is ${binding.worktree_path}, expected ${expectedPath} (REQ-GIT-073)`);
  if (!existsSync(join(expectedPath, 'NOTES.md'))) throw new Error(`configured-subpath: NOTES.md was not written in the worktree ${expectedPath}`);
  if (existsSync(join(subpathWorkspace, '.rotaris', 'worktrees'))) throw new Error('configured-subpath: a .rotaris/worktrees directory was created although the file names trees/sessions');
  const listed = git(subpathWorkspace, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => fold(l.slice('worktree '.length)));
  if (!listed.includes(fold(expectedPath))) throw new Error(`configured-subpath: git worktree list does not report ${expectedPath}: ${JSON.stringify(listed)}`);
  if (!new RegExp(`worktree created: rotaris/session/${session.session_id} at .*trees.sessions.${session.session_id}`).test(subpathRun.log)) throw new Error('configured-subpath: the workspace service did not log the tree under trees/sessions');
  results.configuredSubpath = { sessionId: session.session_id, subpath: 'trees/sessions', worktreePath: binding.worktree_path, defaultDirectoryCreated: false, png: subpathRun.png };
});

// 8. PD-GIT-005's worktree flow and its metrics band, drawn BESIDE REQ-GIT-076/077's table and never in its place, and one of its
// nodes reached and activated by the KEYBOARD ALONE at the built application: the first node's control is pressed with the pointer
// only to give the keyboard a starting point, one real Tab then moves the window's own focus to the second node, and one real
// Return activates it. Focus is read from `document.activeElement` by the inspector, never inferred from the DOM's shape; the
// selection is read off the controls' `aria-pressed`. The band's checkpoint figure is the listing the card below already holds,
// so the tile is held against the card's own rows.
await scenarios.run('flow', async () => {
  const sid = results.isolated.sessionId;
  const worktreePath = join(workspace, '.rotaris', 'worktrees', sid);
  const flowed = await drive('flow', async (d) => {
    await d.waitFor(BOUND_ROW, { timeoutMs: 30_000 });
    await d.click(`${FLOW_SELECT}[aria-label^="base tree at "]`, { settle: true });
    const focused = await d.inspect(FLOW_SELECT);
    await d.chord('Tab');
    const tabbed = await until(() => d.inspect(FLOW_SELECT), (r) => r.active?.label?.startsWith('worktree at '), { what: 'worktree focus after Tab' });
    // A button needs the char event of a real Return, not just the chord's down and up.
    await d.type('', { enter: true });
    const activated = await until(() => d.inspect(FLOW_SELECT), (r) => r.matches.some((m) => m.attrs['aria-label']?.startsWith('worktree at ') && m.attrs['aria-pressed'] === 'true'), { what: 'worktree activation after Return' });
    return { focused, tabbed, activated };
  });
  const p = flowed.probes;
  // The flow is an addition beside the table, not a replacement of it: the table's own rows are painted in the same capture.
  const tableRows = rows(p);
  if (tableRows.length !== 2) throw new Error(`the worktrees table paints ${tableRows.length} row(s) beside the flow, expected 2 (PD-GIT-005)`);
  const region = first(p, FLOW);
  if (region?.data['data-nodes'] !== '2' || region?.data['data-has-base'] !== '1') throw new Error(`the flow region reads ${JSON.stringify(region?.data ?? null)}, expected data-nodes="2" and data-has-base="1" (PD-GIT-005)`);
  const nodes = p[FLOW_NODE] ?? [];
  const base = nodes.find((n) => n.data['data-base'] === '1');
  const tree = nodes.find((n) => n.data['data-base'] === '0');
  if (nodes.length !== 2 || base === undefined || tree === undefined) throw new Error(`the flow paints ${nodes.length} node(s) — ${JSON.stringify(nodes.map((n) => n.data))} — expected one per worktree row`);
  if (base.data['data-branch'] !== 'main' || base.data['data-active'] !== '1') throw new Error(`the base node reads ${JSON.stringify(base.data)}, expected branch "main" and the active marker`);
  if (tree.data['data-branch'] !== `rotaris/session/${sid}` || tree.data['data-active'] !== '0') throw new Error(`the worktree node reads ${JSON.stringify(tree.data)}, expected branch "rotaris/session/${sid}"`);
  if (fold(base.data['data-path']) !== fold(workspace) || fold(tree.data['data-path']) !== fold(worktreePath)) throw new Error(`the nodes' paths are ${JSON.stringify(nodes.map((n) => n.data['data-path']))}`);
  const edges = p[FLOW_EDGE] ?? [];
  if (edges.length !== 1) throw new Error(`the flow lists ${edges.length} edge(s), expected one per non-base node`);
  if (!edges[0].text.startsWith('based on — ') || !edges[0].text.includes(tree.data['data-path']) || !edges[0].text.includes(base.data['data-path'])) throw new Error(`the flow's edge reads "${edges[0].text}"`);
  if (text(p, FLOW_SUMMARY)[0] !== 'One base tree on main, and 1 isolated worktree; 1 edge drawn.') throw new Error(`the flow's summary reads "${text(p, FLOW_SUMMARY)[0] ?? 'absent'}"`);
  // The band: four named tiles, each read whole — its name, its figure and what that figure is measured against.
  const tiles = p[BAND_TILE] ?? [];
  if (tiles.length !== 4) throw new Error(`the band draws ${tiles.length} tile(s), expected 4`);
  const byKey = new Map(tiles.map((t) => [t.data['data-tile'], t]));
  const figure = (key, label, value, detail) => { const tile = byKey.get(key); const expected = `${label}${value}${detail}`; if (tile?.text !== expected) throw new Error(`the band's ${key} tile reads "${tile?.text ?? 'absent'}", expected "${expected}"`); };
  figure('worktrees', 'Worktrees', '2', '1 base · 1 isolated');
  figure('counts', 'Ahead / behind', '1 / 0', 'base checkout, against its upstream');
  figure('changes', 'Changes in the working tree', '+0 -0 / 0', 'uncommitted, untracked included');
  const ckptRows = (p['[data-testid="git-checkpoint-row"]'] ?? []).length;
  if (ckptRows !== 1) throw new Error(`the checkpoints card lists ${ckptRows} row(s) for the one session, expected 1`);
  figure('checkpoints', 'Checkpoints', String(ckptRows), `session ${sid}`);
  // The keyboard: three readings of the inspector's `active` and of the two controls' `aria-pressed`.
  const pressed = (reading, startsWith) => reading?.matches.find((m) => (m.attrs['aria-label'] ?? '').startsWith(startsWith))?.attrs['aria-pressed'] ?? null;
  const { focused, tabbed, activated } = flowed.readings;
  for (const reading of [focused, tabbed, activated]) if (reading.matches.length !== 2) throw new Error(`expected two node controls: ${JSON.stringify(reading)}`);
  // The pointer's press is only the keyboard's starting point: it takes the window's focus and reads pressed.
  if (focused.active?.testId !== 'git-flow-node-select' || !(focused.active.label ?? '').startsWith('base tree at ')) throw new Error(`after the press the window holds ${JSON.stringify(focused.active)}, expected the base node's own control`);
  if (pressed(focused, 'base tree at ') !== 'true') throw new Error(`the pressed controls read ${JSON.stringify(focused.matches.map((m) => m.attrs['aria-pressed']))}, expected the base node's control at aria-pressed="true"`);
  // ONE real Tab: the window's own focus is now the second node's control, named for that worktree's branch.
  if (tabbed.active?.testId !== 'git-flow-node-select' || !(tabbed.active.label ?? '').startsWith('worktree at ') || !(tabbed.active.label ?? '').includes(`branch rotaris/session/${sid}`)) throw new Error(`after one Tab the window holds ${JSON.stringify(tabbed.active)}, expected the worktree node's own control`);
  // ONE real Return: it activates the control the keyboard reached — that node selected, the first released.
  if (pressed(activated, 'worktree at ') !== 'true' || pressed(activated, 'base tree at ') !== 'false') throw new Error(`after Return the controls read ${JSON.stringify(activated.matches.map((m) => m.attrs['aria-pressed']))}, expected the worktree node pressed and the base node released`);
  if (activated.active?.testId !== 'git-flow-node-select' || !(activated.active.label ?? '').startsWith('worktree at ')) throw new Error(`after Return the window holds ${JSON.stringify(activated.active)}, expected the control it activated`);
  results.flow = { rows: tableRows.length, nodes: nodes.length, baseBranch: 'main', worktreeBranch: `rotaris/session/${sid}`, edges: edges.length, summary: text(p, FLOW_SUMMARY)[0], band: { worktrees: '2', counts: '1 / 0', changes: '+0 -0 / 0', checkpoints: ckptRows }, keyboard: { pressed: focused.active, afterTab: tabbed.active, afterReturn: activated.active, worktreePressed: true, baseReleased: true }, png: flowed.png };
});

results.ok = true;
results.scenarios = scenarios.report();
writeFileSync(join(output, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify(results, null, 2));
