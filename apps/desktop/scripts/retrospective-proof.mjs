// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
/**
 * The retrospective proof (`pnpm retrospective-proof`) — ADR-0065's first execution in the BUILT application.
 *
 * PD-LIBRARY-002 asks for a second analysis pass that reads THIS workspace's own history and proposes how the
 * workspace is worked in. Every unit test around it can only show that the pieces agree with each other; what
 * the directive actually promises is a gesture a person makes and an outcome they can review, so this drives
 * the built application through the driver seam, with the scripted provider and a scratch profile, and reads
 * the store, the DOM and the log back.
 *
 * What it proves, in the order the launches run:
 *
 *   1. PASS — a workspace with a seeded multi-session record: the Library's gesture captures, analyses and
 *      stores an artifact with `source_kind: 'retrospective'`, a NULL source session and
 *      `considered_session_ids` naming every session the capture read. The proposals reach the Library's
 *      Proposals tab AND the Overview card, and an approval on one of them still writes through.
 *      Evidence attribution is measured in both directions: an entry citing a session the pass read keeps it,
 *      and an entry citing a session it never read is stripped to null rather than carried. With an `AGENTS.md`
 *      under a scratch `~/.agents` and a scratch machine-wide base, both enabled for injection, the capture is
 *      handed the workspace root's file alone (PD-LIBRARY-002 revision 2, OQ-235).
 *   2. INDICATORS — REQ-LIBRARY-125/126, built here for both passes: while the pass runs, the title-bar and
 *      the run-header indicators are on screen, labelled in words and marked with the pass they describe; when
 *      no pass runs, neither exists. Both halves are measured in launch 1, which is the only way to tell an
 *      indicator that appears from one that is always there.
 *   3. PALETTE — the third surface the gesture lives on is in the palette's list under its own label. While the
 *      retrospective runs, the Library gesture rests with "A retrospective is already queued or running." and the
 *      palette's entry answers with one info notice and queues nothing (PD-LIBRARY-002 revision 2 (e)); the store
 *      still holds exactly one artifact afterwards. The Overview hint and the Library note name both sources ((f), (g)).
 *   4. NO MODEL — a workspace whose model slot names nothing configured: each gesture answers with its own
 *      informational notice carrying the Settings action, the second gesture raises a SECOND notice rather
 *      than being suppressed (REQ-LIBRARY-037 per gesture, not per workspace), the action opens Settings at
 *      Models, and no artifact is written.
 *   5. TIMEOUT — a provider that never answers: within `retrospective_timeout` the pass ends in the empty
 *      artifact whose notes say it timed out, the indicators go, and the composer still accepts input.
 *   6. SHUTDOWN — the application closed while a pass is running leaves no artifact and no proposal behind
 *      (REQ-LIBRARY-127).
 *   7. DURING A POST-RUN ANALYSIS (since fin42) — a scripted run completes and its post-run analysis is held open; the
 *      Library's gesture is available beside it, a press queues the retrospective behind it (REQ-LIBRARY-123's FIFO) and
 *      then rests the gesture with its reason, and both artifacts are stored in that order (PD-LIBRARY-002 revision 2 (e)).
 *      Launch 5 also reads the Proposals card's empty label (g) beside the timed-out pass's empty artifact.
 *   8. THE LIVE RUN'S STEPS (since fin42, N58) — what `live-run.mjs`'s `ask` scenario does to a real model, here through the
 *      same capture seams against the scripted provider: the Improvement analysis timeout set through Settings and saved,
 *      a run whose capture holds until its post-run analysis has ended, and the Library's gesture pressed and waited for;
 *      then the limit set to 10 s and an analyst that never answers: the empty artifact and the notice naming the limit.
 *   9. A FAILED COLLECTOR (since fin44, PD-LIBRARY-005, OQ-285) — a provider refusing the credential (`crash`) and an answer
 *      that is no JSON twice (`garbage`): each stores its empty artifact and posts the retrospective's failure warning, its
 *      reason and the artifact holding no proposals in the detail, never "found nothing to propose"; the log carries a warning.
 *      Launch 5 also reads the timed-out retrospective's detail stating its limit. Once the pass has ended, no notice on
 *      screen says "found nothing to propose" (since fin45: the wait accepts either title, so it alone could read only one).
 *  11. AN ENTRY ROLE WITH NO USABLE MODEL (since fin47, PD-LIBRARY-002) — `large_model`, the entry role's tier, names nothing
 *      configured while `medium_model` resolves: the gesture runs the pass on the retrospective's own model and stores its
 *      artifact, the log saying the setup took that model in the entry's place; no "could not be started" / "The workspace
 *      configuration could not be loaded" notice, which is what it answered until fin47
 *      (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-the-entry-role-has-no-usable-model.md).
 *  12. CONFINEMENT REQUESTED (since fin47, PD-LIBRARY-002 with REQ-SANDBOX-094/095/097) — `sandbox_mode: workspace-write` on a
 *      launch whose PATH holds no `bwrap`, so the run host's verdict settles unavailable: the gesture runs the pass and stores its
 *      artifact, no "could not be started" / "could not be loaded" notice, which is what it answered until fin47; a prompt
 *      submitted after it is still refused by the gate before the run starts
 *      (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-confinement-is-requested.md).
 *      Where the run host's verdict reads available (a host this launch cannot take `bwrap` from: macOS), that last check is
 *      inverted — the prompt's run is not refused — and the check names which the host read (since loc1).
 *  13. AN UNKNOWN PERSONA (since loc1, PD-LIBRARY-002 revision 6, OQ-363) — `default_persona` names a role this build does not
 *      know, `medium_model` resolving: the gesture raises no refusal notice, the pass runs and stores its retrospective artifact,
 *      the log says the setup was completed on the retrospective's own model and carries the configuration's referential
 *      message as a `retrospective: ` warning; a prompt submitted afterwards in the same launch is still refused before its run
 *      starts, "names no role this build knows". Until loc1 the gesture was answered "The retrospective could not be started"
 *      with "The workspace configuration refused the retrospective", and nothing was stored. The unattended branch (no live
 *      presenter at the analysis) cannot be reached here — the gesture is always attended — so `launch.test.ts` carries it.
 *  10. A FAILED POST-RUN ANALYST (since fin45, PD-LIBRARY-005) — a scripted run completes and its post-run analyst's provider
 *      refuses the credential (`crash`): the run's empty artifact is stored with REQ-LIBRARY-023's notes, and the completed
 *      run's failure warning names the session, the reason and the artifact holding no proposals, with no action and no
 *      "Improvement analysis complete — no proposals" notice beside it; the log carries the warning line.
 *
 * Evidence under `.proof/retrospective-proof/`: a PNG per scenario, each launch's `app.log`, `results.json`.
 * `--skip-build` skips the build.
 *
 * PD-SHELL-015 (2026-11-11): the capture variables name a view by its identifier (`library`), not by its digit. The
 * Library is the fifth view (Ctrl+5); Mission is no view.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { buildDesktop, cleanEnvironment, evidenceDirectory, findDatabases, homeSeams, hostSwitches, mainEntry, proofIsolationEnv } from './lib/harness.mjs';
import { startApp } from './lib/driver.mjs';
import { overrunMessage, spawnBounded } from './lib/bounded-launch.mjs';
import { fieldSaveReading, runtimeFieldSteps } from './lib/settings-runtime-field.mjs';
import { passOutcome, retrospectiveInstructionFiles, settledAfterMs, settledWait } from './lib/analysis-reading.mjs';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const output = evidenceDirectory('.retrospective-proof');
rmSync(output, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
mkdirSync(output, { recursive: true });
if (!process.argv.includes('--skip-build')) buildDesktop(output);

const results = [];
let failures = 0;
const check = (name, ok, detail) => {
  results.push({ name, verdict: ok ? 'PASS' : 'FAIL', detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One scratch workspace: the configuration, the instruction file and the persona memory the capture reads.
 * `medium` is the model slot's target — a name that is NOT in `models:` is how a workspace with no resolvable
 * retrospective model is written, which is the fourth launch's whole subject. `large` is the entry role's tier (the
 * shipped `orchestrator` runs on it); the same unconfigured name there leaves the entry role with no usable model, the
 * eleventh launch's subject. `sandbox` is `runtime.sandbox_mode`, unset unless given: the twelfth launch's subject. `persona` is
 * `default_persona`, unset unless given: the thirteenth launch's subject.
 */
function workspaceAt(name, { medium = 'scripted', large = 'scripted', timeout = 120, sandbox = null, persona = null } = {}) {
  const workspace = join(output, name, 'workspace');
  mkdirSync(join(workspace, '.rotaris', 'persona_memory'), { recursive: true });
  writeFileSync(join(workspace, 'README.md'), `# retrospective proof workspace (${name})\n`);
  writeFileSync(join(workspace, 'AGENTS.md'), '# House rules\n\nRun the suite before claiming a change is done.\n');
  writeFileSync(join(workspace, '.rotaris', 'persona_memory', 'coding-agent.md'), 'Remember: this workspace has no build gate named anywhere.\n');
  writeFileSync(join(workspace, '.rotaris', 'agents.yaml'), [
    ...(persona === null ? [] : [`default_persona: ${persona}`]),
    'models:', '  scripted: { provider: scripted, model_id: scripted }',
    'small_model: scripted', `medium_model: ${medium}`, `large_model: ${large}`,
    'runtime:', '  permission_mode: autonomous', `  retrospective_timeout: ${timeout}`, ...(sandbox === null ? [] : [`  sandbox_mode: ${sandbox}`]),
    'mcp_servers:', '  code_intelligence: { enabled: false }',
    /*
     * The project-initialization section as a workspace that has already been set up holds it
     * (REQ-WORKSPACE-088/115). Without it the one registered task runs in the background on every launch,
     * fails for want of the bundled code-intelligence runtime, and publishes its own error notice — which,
     * since exactly one notice is current (REQ-NOTIFY-024, superseded by PD-NOTIFY-002), would replace the notice this proof is reading
     * and make every notice assertion a race. Nothing here is a test seam: it is the product's own state.
     */
    'initialization:', '  completed: [code-intelligence-setup]', '  skipped: []',
    '  last_run: "2026-09-01T00:00:00.000+00:00"', '  classification: code', '',
  ].join('\n'));
  return workspace;
}

/** The one store below a launch root, opened after the process that owned it has exited. */
function storeOf(root) {
  const databases = findDatabases(join(root, 'local'));
  if (databases.length !== 1) throw new Error(`expected one workspace database below ${root}; found ${databases.length}`);
  return new Database(databases[0], { readonly: true });
}
function artifactsIn(root) {
  const db = storeOf(root);
  try {
    return db.prepare('SELECT artifact_id, source_session_id, source_kind, source_run_type, body FROM improvement_artifacts ORDER BY generated_at DESC, artifact_id ASC').all()
      .map((row) => ({ ...row, artifact: JSON.parse(row.body) }));
  } finally { db.close(); }
}

/**
 * The sessions the retrospective looks back over, planted directly into the store between two launches.
 *
 * Driving three real runs would cost minutes and measure the run loop, which has its own proofs; what THIS
 * proof needs is a record with several sessions in it. The columns are asserted before anything is written,
 * so a schema that moves fails here loudly instead of seeding less than it claims to.
 */
function plantSessions(root, workspaceRoot, count) {
  const databases = findDatabases(join(root, 'local'));
  if (databases.length !== 1) throw new Error(`expected one workspace database below ${root}; found ${databases.length}`);
  const db = new Database(databases[0]);
  try {
    const columns = new Set(db.prepare('PRAGMA table_info(sessions)').all().map((column) => column.name));
    for (const needed of ['session_id', 'execution_status', 'workspace_root', 'created_at', 'updated_at', 'run_type', 'stop_reason', 'iterations_completed', 'tool_calls']) {
      if (!columns.has(needed)) throw new Error(`the sessions table has no ${needed} column; this proof's seed is stale`);
    }
    const ids = [];
    const insert = db.prepare('INSERT INTO sessions (session_id, execution_status, workspace_root, created_at, updated_at, run_type, stop_reason, iterations_completed, tool_calls) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const row = db.prepare("INSERT INTO transcript_rows (session_id, row_index, kind, settled, body, at, persona, name, ts) VALUES (?, 0, 'user', 1, ?, '', NULL, NULL, '')");
    const tx = db.transaction(() => {
      for (let index = 0; index < count; index += 1) {
        const id = `planted-${String(index + 1).padStart(2, '0')}`;
        insert.run(id, 'completed', workspaceRoot, `2026-09-16T0${index}:00:00.000Z`, `2026-09-16T0${index}:30:00.000Z`, 'task_run', 'completed', 3 + index, 5 + index);
        row.run(id, `Planted prompt ${index + 1}: tidy the workspace and run the suite.`);
        ids.push(id);
      }
    });
    tx();
    return ids;
  } finally { db.close(); }
}

/**
 * The run-header indicator's visible label, word by word (L10): each word's Range boxes against the indicator's own
 * box, whether the box scrolls (overflow), whether it runs under the next control in the header, and how many lines the
 * label takes. The accessible description (`.visually-hidden`) is not drawn and is left out.
 */
const RUN_HEADER_LABEL_GEOMETRY = `(() => {
  const tag = document.querySelector('[data-testid="improvement-activity-run-header"]');
  if (!tag) return null;
  const header = tag.closest('.run-header');
  const box = tag.getBoundingClientRect();
  const walker = document.createTreeWalker(tag, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement && n.parentElement.closest('.visually-hidden') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const words = []; const tops = new Set(); let label = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    label += node.data;
    for (const match of node.data.matchAll(/\\S+/g)) {
      const range = document.createRange(); range.setStart(node, match.index); range.setEnd(node, match.index + match[0].length);
      const rects = [...range.getClientRects()];
      const inside = rects.length > 0 && rects.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5);
      rects.forEach((r) => tops.add(Math.round(r.top)));
      words.push({ word: match[0], inside });
    }
  }
  const next = tag.nextElementSibling;
  const nextBox = next ? next.getBoundingClientRect() : null;
  const overlapsNext = nextBox !== null && nextBox.width > 0 && box.right > nextBox.left + 0.5 && box.bottom > nextBox.top && box.top < nextBox.bottom;
  const hb = header ? header.getBoundingClientRect() : null;
  return { label: label.trim(), words, lines: tops.size, box: { width: box.width, height: box.height },
    overflows: tag.scrollWidth > tag.clientWidth + 1 || tag.scrollHeight > tag.clientHeight + 1, overlapsNext,
    insideHeader: hb !== null && box.left >= hb.left - 0.5 && box.right <= hb.right + 0.5 };
})()`;

/**
 * The title-bar indicator's label (L10, the verifier's fix round 1): the title bar is one fixed row, so there the label
 * is either whole or elided on the label element itself, where `text-overflow: ellipsis` draws. It must not scroll the
 * indicator, and must not run under the control after it.
 */
const TITLE_BAR_LABEL_GEOMETRY = `(() => {
  const tag = document.querySelector('[data-testid="improvement-activity-title-bar"]');
  if (!tag) return null;
  const label = tag.querySelector('.improvement-activity__label');
  if (!label) return { label: null };
  const box = tag.getBoundingClientRect();
  const style = getComputedStyle(label);
  const elided = label.scrollWidth > label.clientWidth + 1;
  const next = tag.nextElementSibling;
  const nextBox = next ? next.getBoundingClientRect() : null;
  const overlapsNext = nextBox !== null && nextBox.width > 0 && box.right > nextBox.left + 0.5 && box.bottom > nextBox.top && box.top < nextBox.bottom;
  return { label: (label.textContent || '').trim(), width: box.width, elided, ellipsis: style.textOverflow === 'ellipsis' && style.overflow === 'hidden',
    overflows: tag.scrollWidth > tag.clientWidth + 1, overlapsNext };
})()`;

/**
 * Acceptance A40: every design Tag on screen — its foundation and its tone, and whether the loaded stylesheets define
 * that tone. Half the Tag's kinds named classes the adopted sheet does not define, and one caller spelled `tag-failure`;
 * a tone with no rule draws a bare tag. The walk reaches imported sheets and grouping rules.
 */
const TAG_TONES = `(() => {
  const defined = new Set();
  const walk = (rules) => { for (const r of rules) {
    if (r.styleSheet) { try { walk(r.styleSheet.cssRules); } catch {} }
    if (r.cssRules && !r.selectorText) walk(r.cssRules);
    if (r.selectorText) for (const sel of r.selectorText.split(',')) { const m = sel.trim().match(/^\\.(tag-[a-z]+)$/); if (m) defined.add(m[1]); }
  } };
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch {} }
  return [...document.querySelectorAll('[data-ui-component="Tag"]')].map((t) => {
    const tones = [...t.classList].filter((c) => c.startsWith('tag-'));
    return { text: (t.textContent || '').trim().slice(0, 40), tag: t.classList.contains('tag'), tones, undefinedTones: tones.filter((c) => !defined.has(c)) };
  });
})()`;
const tagsWellFormed = (tags) => Array.isArray(tags) && tags.length > 0 && tags.every((t) => t.tag && t.tones.length === 1 && t.undefinedTones.length === 0);
const tagsDetail = (tags) => (Array.isArray(tags) ? `${tags.length} tag(s): ${tags.map((t) => `"${t.text}" ${t.tag ? 'tag' : 'NO tag'} ${t.tones.join('+') || 'NO tone'}${t.undefinedTones.length > 0 ? ` (undefined: ${t.undefinedTones.join(', ')})` : ''}`).join('; ').slice(0, 400)}` : 'not read');

/** Acceptance A40: the indicator's design StatusDot — the state it writes and the colour it is painted. */
const INDICATOR_DOT = `(() => {
  const dot = document.querySelector('[data-testid="improvement-activity-run-header"] [data-ui-component="StatusDot"]');
  if (dot === null) return null;
  // Painted means a background other than the one an unstyled span computes, so no colour is written here.
  const bare = document.createElement('span'); document.body.append(bare); const none = getComputedStyle(bare).backgroundColor; bare.remove();
  const background = getComputedStyle(dot).backgroundColor;
  return { state: dot.getAttribute('data-state'), kind: dot.getAttribute('data-kind'), background, painted: background !== none };
})()`;

/** Every element matching the selector, with its text and its data/aria attributes. */
const probe = (d, selector) => d.probe(selector);
const one = async (d, selector) => (await d.probe(selector))[0] ?? null;
/** Poll until the predicate holds over the probe, or the deadline passes; returns whether it held. */
async function until(d, selector, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const matches = await d.probe(selector);
    if (predicate(matches)) return true;
    if (Date.now() > deadline) return false;
    await sleep(200);
  }
}
/**
 * `until` over `inspect`'s matches (every attribute, as `attrs`): a wait that reads the attributes the same way as the check
 * after it, so the two cannot disagree. Launch 7's wait read `.data['aria-disabled']` from `probe` and timed out on every
 * run while the check that followed read `aria-disabled=true` (fin42's review); read through `inspect`, it holds at once.
 */
async function untilInspected(d, selector, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { matches } = await d.inspect(selector);
    if (predicate(matches ?? [])) return true;
    if (Date.now() > deadline) return false;
    await sleep(200);
  }
}

/**
 * The notice whose text matches, returned AS IT MATCHED rather than re-probed afterwards.
 *
 * Exactly one notice is current (REQ-NOTIFY-024, superseded by PD-NOTIFY-002), so any later publication replaces it: a proof that waits
 * for its notice and then asks the DOM again is reading whatever arrived in between. This returns null when
 * none matched inside the bound.
 */
async function noticeMatching(d, pattern, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = (await d.probe('[data-testid="notice"]')).find((notice) => pattern.test(notice.text));
    if (found) return found;
    if (Date.now() > deadline) return null;
    await sleep(200);
  }
}

/**
 * Let the launch's own notices finish before a gesture raises one.
 *
 * Found by this proof's first execution: with no provider authenticated, startup publishes "No model provider
 * is authenticated yet" about a second in, and exactly one notice is current (REQ-NOTIFY-024, superseded by PD-NOTIFY-002) — so a gesture
 * made before it lands has its answer replaced within ~80 ms, and the assertion reads the startup notice
 * instead. That is the product behaving as specified; waiting for the last startup notice is what makes the
 * measurement about the gesture.
 */
async function settleStartupNotices(d) {
  await noticeMatching(d, /No model provider is authenticated/, 30_000);
  await sleep(400);
}

/** Open the Library at its Proposals tab, from wherever the shell happens to be. */
async function openProposals(d) {
  await d.click('.nav-item', { text: 'Library', timeoutMs: 20_000 });
  await d.waitFor('[data-testid="library"]', { timeoutMs: 20_000 });
  await d.click('[data-testid="library-tab"][data-tab="proposals"]', { timeoutMs: 20_000 });
  await d.waitFor('[data-testid="library-proposals"]', { timeoutMs: 20_000 });
}

const launches = [];
/** Start the built app on a scratch profile, run `body` against the driver, and always quit and keep the log. */
async function launch(name, workspace, extra, body, timeoutMs = 120_000) {
  const root = join(output, name, 'app');
  const started = await startApp({ root, workspace, extra, timeoutMs: 90_000 });
  const d = started.driver;
  try {
    await d.waitFor('.app-shell', { timeoutMs });
    await settleStartupNotices(d);
    return await body(d, root);
  } finally {
    await d.quit().catch(() => undefined);
    d.close();
    try { if (started.child.pid) process.kill(started.child.pid); } catch { /* already gone after the quit */ }
    await sleep(1_200);
    const log = existsSync(started.logFile) ? readFileSync(started.logFile, 'utf8') : '';
    writeFileSync(join(output, `${name}.log`), log);
    launches.push({ name, log: `${name}.log` });
  }
}

// ── 1. The seed launch: the store exists only once the application has opened the workspace once.
const passWorkspace = workspaceAt('pass');
let planted = [];
await launch('seed', passWorkspace, {}, async (d, root) => {
  await d.screenshot(join(output, 'seed.png'));
  return root;
});
planted = plantSessions(join(output, 'seed', 'app'), passWorkspace, 3);
check('the seeded record holds the sessions the pass will read', planted.length === 3, `planted ${planted.join(', ')}`);

// The pass launch reuses the seeded profile, so it opens the store the sessions were planted into.
const passRoot = join(output, 'seed', 'app');

/*
 * PD-LIBRARY-002 revision 2 (OQ-235): instruction files at two bases beyond the workspace root — `~/.agents` under a
 * scratch home and the machine-wide base under a scratch directory, through the seams the inventory proof uses — both
 * enabled for injection by default. The retrospective must read the workspace's own `AGENTS.md` and neither of these.
 */
const beyondRoot = join(output, 'pass', 'beyond');
mkdirSync(join(beyondRoot, 'home', '.agents'), { recursive: true });
mkdirSync(join(beyondRoot, 'machine'), { recursive: true });
writeFileSync(join(beyondRoot, 'home', '.agents', 'AGENTS.md'), '# A user-global rule the retrospective must not read\n');
writeFileSync(join(beyondRoot, 'machine', 'AGENTS.md'), '# A machine-wide rule the retrospective must not read\n');
const beyondTheRoot = { ...homeSeams(join(beyondRoot, 'home')), ROTARIS_CAPTURE_INSTRUCTIONS_MACHINE: join(beyondRoot, 'machine') };

// ── 2. The pass itself, held open for fourteen seconds so the indicators can be READ — and measured at two window
//    sizes (L10, below) — while it runs. Six seconds held the reads alone; two resizes and two shots are added, and
//    four for the pending-retrospective gesture and the palette's refusal (PD-LIBRARY-002 revision 2 (e)).
await (async () => {
  const started = await startApp({ root: passRoot, workspace: passWorkspace, extra: { ROTARIS_IMPROVEMENT_SCRIPT: 'wait:14000', ...beyondTheRoot }, timeoutMs: 90_000 });
  const d = started.driver;
  try {
    await d.waitFor('.app-shell', { timeoutMs: 60_000 });
    await settleStartupNotices(d);

    // The indicators are absent before any pass runs — the half that tells an indicator from a fixture.
    const before = await probe(d, '[data-testid="improvement-activity-title-bar"]');
    check('no indicator is drawn while no analysis runs (REQ-LIBRARY-126)', before.length === 0, `${before.length} indicator(s) on screen before the gesture`);

    // The third surface: the palette carries the gesture under its own label (REQ-SHELL-051's list).
    await d.chord('Ctrl+K');
    await d.waitFor('[data-testid="command-palette"]', { timeoutMs: 15_000 });
    const entry = await one(d, '.cmdk-item[data-command="improvements.retrospective"]');
    check('the palette offers the retrospective under its own label', entry !== null && /retrospective/i.test(entry.text), entry === null ? 'no palette row carries the command id' : `"${entry.text}"`);
    await d.screenshot(join(output, 'palette.png'));
    await d.chord('Escape');
    await sleep(400);

    // PD-LIBRARY-002 revision 2, clause (f): the Overview card's empty hint, word for word, before any proposal exists.
    // The card is drawn once the record holds a session (the seed launch, with none, shows the Overview's own empty state).
    await d.click('.nav-item', { text: 'Overview', timeoutMs: 20_000 });
    // Since 2026-11-03 the card's empty case is its own body, not a nested EmptyState (the Overview audit of 2026-11-02, item 10).
    const hint = await until(d, '.ov-card--proposals [data-testid="overview-proposals-hint"]', (m) => m.length === 1, 20_000) ? await one(d, '.ov-card--proposals [data-testid="overview-proposals-hint"]') : null;
    check('the Overview card\'s empty hint names both sources (PD-LIBRARY-002 revision 2 (f), REQ-LIBRARY-130)',
      hint !== null && hint.text.trim() === "Run improvement analysis, or a retrospective over this workspace's history, to produce reviewable suggestions.",
      hint === null ? 'no empty hint on the card' : `"${hint.text.trim()}"`);

    await openProposals(d);
    const empty = await probe(d, '[data-testid="library-improvements-empty"]');
    check('the Proposals tab starts empty in a workspace that has never been looked back over', empty.length === 1, `${empty.length} empty state(s)`);
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });

    // ── The indicators, WHILE the pass runs. The title bar is always on screen; the run header is the
    //    Workspace view's, so the proof goes there and comes back rather than assuming one stands for both.
    await d.waitFor('[data-testid="improvement-activity-title-bar"]', { timeoutMs: 30_000 });

    // ── PD-LIBRARY-002 revision 2, clause (e): while THIS workspace's retrospective is queued or running, the gesture
    //    rests with its reason, and the palette — listed always — answers with one info notice and queues nothing.
    const resting = (await d.inspect('[data-testid="library-retrospective"]')).matches[0] ?? null;
    check('while a retrospective runs, the Library gesture is unavailable and says why (PD-LIBRARY-002 revision 2 (e))',
      resting !== null && resting.attrs['aria-disabled'] === 'true' && resting.attrs['title'] === 'A retrospective is already queued or running.',
      resting === null ? 'no gesture on the tab' : `aria-disabled=${resting.attrs['aria-disabled']} title="${resting.attrs['title']}"`);
    await d.chord('Ctrl+K');
    await d.waitFor('[data-testid="command-palette"]', { timeoutMs: 15_000 });
    await d.click('.cmdk-item[data-command="improvements.retrospective"]', { timeoutMs: 15_000 });
    const refused = await noticeMatching(d, /A retrospective is already queued or running/, 15_000);
    check('the palette\'s retrospective, raised while one runs, posts one info notice and starts nothing (PD-LIBRARY-002 revision 2 (e))',
      refused !== null && refused.data['data-severity'] === 'info',
      refused === null ? `no such notice; the current one reads "${(await probe(d, '[data-testid="notice-title"]')).map((n) => n.text).join(' | ')}"` : `severity=${refused.data['data-severity']} — "${refused.text.slice(0, 80)}"`);
    await d.screenshot(join(output, 'pending-refused.png'));
    // `inspect` rather than `probe`: `role` is neither a data- nor an aria- attribute, and the accessible
    // role is half of what REQ-LIBRARY-125 fixes.
    const titleProbe = (await d.inspect('[data-testid="improvement-activity-title-bar"]')).matches[0] ?? null;
    check('the title-bar indicator names the pass in words, not by colour alone (REQ-LIBRARY-125, REQ-SHELL-149)',
      titleProbe !== null && titleProbe.attrs['data-pass'] === 'retrospective' && /Reviewing workspace history for improvements/.test(titleProbe.text) && titleProbe.attrs['aria-label'] === 'Improvement analysis status' && titleProbe.attrs['role'] === 'status',
      titleProbe === null ? 'absent while the pass ran' : `"${titleProbe.text.slice(0, 60)}" pass=${titleProbe.attrs['data-pass']} role=${titleProbe.attrs['role']} name=${titleProbe.attrs['aria-label']}`);
    await d.screenshot(join(output, 'activity-title-bar.png'));

    await d.click('.nav-item', { text: 'Workspace', timeoutMs: 15_000 });
    const header = await one(d, '[data-testid="improvement-activity-run-header"]');
    check('the run header carries the same indicator while the pass runs (REQ-LIBRARY-126)',
      header !== null && header.data['data-pass'] === 'retrospective' && /Reviewing workspace history for improvements/.test(header.text),
      header === null ? 'no run-header indicator while a pass was active' : `"${header.text}" pass=${header.data['data-pass']}`);
    await d.screenshot(join(output, 'activity-run-header.png'));
    const dot = await d.eval(INDICATOR_DOT);
    check('the run-header indicator\'s design StatusDot writes the language\'s `run` state and is painted (A40)',
      dot !== null && dot.state === 'run' && dot.kind === null && dot.painted,
      dot === null ? 'no StatusDot in the indicator' : `data-state=${dot.state} data-kind=${dot.kind} background ${dot.background}${dot.painted ? '' : ' (unpainted)'}`);

    // ── Live-run finding L10: the run header's label was cut mid-word at 1440 px ("Reviewing run for improvem")
    //    with no ellipsis. REQ-LIBRARY-125 with REQ-SHELL-149: the label is carried in words. Every word of the
    //    visible label is measured with a Range and must lie whole inside the indicator's box, the box must not
    //    overflow, and it must not run under the control after it — at the live run's 1440 px and at the
    //    1000×680 minimum (REQ-SHELL-022), where it may wrap between words but never cut one.
    const initial = await d.eval('[innerWidth, innerHeight]');
    for (const [width, height] of [[1440, 900], [1000, 680]]) {
      await d.resize(width, height);
      await sleep(300);
      const g = await d.eval(RUN_HEADER_LABEL_GEOMETRY);
      const clippedWords = g === null ? [] : g.words.filter((w) => !w.inside).map((w) => w.word);
      check(`at ${width}×${height} the run-header indicator carries its label in whole words, none cut at its edge (REQ-LIBRARY-125, REQ-SHELL-149; L10)`,
        g !== null && g.words.length > 0 && clippedWords.length === 0 && !g.overflows && !g.overlapsNext && g.insideHeader,
        g === null ? 'no run-header indicator while the pass ran' : `"${g.label}" in ${Math.round(g.box.width)}×${Math.round(g.box.height)} px, ${g.lines} line(s); cut: ${clippedWords.length === 0 ? 'none' : clippedWords.join(', ')}; overflows ${g.overflows}; overlaps the next control ${g.overlapsNext}; inside the header ${g.insideHeader}`);
      await d.screenshot(join(output, `activity-run-header-${width}.png`));
      const t = await d.eval(TITLE_BAR_LABEL_GEOMETRY);
      check(`at ${width}×${height} the title-bar indicator's label is whole or elided with its ellipsis drawn, never cut bare (REQ-LIBRARY-125, REQ-SHELL-149; L10)`,
        t !== null && t.label !== null && t.label.length > 0 && (!t.elided || t.ellipsis) && !t.overflows && !t.overlapsNext,
        t === null ? 'no title-bar indicator while the pass ran' : t.label === null ? 'the title-bar indicator has no label element' : `"${t.label}" in ${Math.round(t.width)} px; ${t.elided ? (t.ellipsis ? 'elided with an ellipsis' : 'cut without an ellipsis') : 'whole'}; overflows ${t.overflows}; overlaps the next control ${t.overlapsNext}`);
    }
    if (Array.isArray(initial) && initial[0] > 0 && initial[1] > 0) await d.resize(initial[0], initial[1]);

    // ── The outcome: the completion notice, then the proposals on the Library's tab.
    const completion = await noticeMatching(d, /retrospective proposals? ready/, 90_000);
    check('the completion notice says which pass proposed (REQ-LIBRARY-124 with PD-LIBRARY-002)', completion !== null,
      completion === null ? `no such notice; the current one reads "${(await probe(d, '[data-testid="notice-title"]')).map((n) => n.text).join(' | ')}"` : `"${completion.text.slice(0, 80)}"`);
    const action = await one(d, '.notice__action');
    check('the completion notice offers the review action', action !== null && action.data['data-action'] === 'open-library', action === null ? 'no action on the notice' : `${action.data['data-action']} — "${action.text}"`);

    const gone = await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.length === 0, 30_000);
    const headerGone = (await probe(d, '[data-testid="improvement-activity-run-header"]')).length === 0;
    check('both indicators go when the pass ends (REQ-LIBRARY-125/126)', gone && headerGone, `title bar ${gone ? 'gone' : 'still there'}, run header ${headerGone ? 'gone' : 'still there'}`);

    await openProposals(d);
    const rowsAppeared = await until(d, '.library-proposals__proposals tbody tr', (m) => m.some((r) => /Name the build gate/.test(r.text)), 30_000);
    const summaries = (await probe(d, '.library-proposals__proposals tbody tr')).map((r) => r.text);
    check('the proposals reach the Library’s Proposals tab', rowsAppeared, `rows: ${JSON.stringify(summaries).slice(0, 300)}`);
    const note = await one(d, '.library-proposals__note');
    check('the Library card\'s note names both sources (PD-LIBRARY-002 revision 2 (g), REQ-LIBRARY-109)',
      note !== null && note.text.trim() === "Evidence-backed suggestions from the improvement collector after each run, and from retrospectives over this workspace's history.",
      note === null ? 'no note on the card' : `"${note.text.trim()}"`);
    const free = (await d.inspect('[data-testid="library-retrospective"]')).matches[0] ?? null;
    check('once the retrospective has ended, the gesture is available again (PD-LIBRARY-002 revision 2 (e))',
      free !== null && free.attrs['aria-disabled'] === 'false', free === null ? 'no gesture on the tab' : `aria-disabled=${free.attrs['aria-disabled']} title="${free.attrs['title']}"`);
    const libraryTags = await d.eval(TAG_TONES);
    check('every design Tag on the Proposals tab carries its foundation and one tone the loaded stylesheet defines (A40)', tagsWellFormed(libraryTags), tagsDetail(libraryTags));
    // The artifact row, selected, so the detail card names what a retrospective belongs to instead of a blank.
    await d.click('.library-proposals__artifacts tbody tr', { timeoutMs: 15_000 });
    const source = await one(d, '[data-testid="library-proposal-source"]');
    check('the artifact detail names the workspace history rather than an empty session cell',
      source !== null && /history/i.test(source.text) && /session/i.test(source.text),
      source === null ? 'the detail card carries no source cell' : `"${source.text}"`);
    await d.screenshot(join(output, 'library-proposals.png'));

    // ── The second surface: the Overview's proposals card carries the same proposals and the same gesture.
    await d.click('.nav-item', { text: 'Overview', timeoutMs: 15_000 });
    const onCard = await until(d, '.ov-proposal', (m) => m.some((r) => /Name the build gate/.test(r.text)), 20_000);
    const gesture = await one(d, '[data-testid="overview-retrospective"]');
    check('the proposals reach the Overview card, which carries the gesture too', onCard && gesture !== null, `${(await probe(d, '.ov-proposal')).length} row(s) on the card, gesture ${gesture === null ? 'absent' : `"${gesture.text}"`}`);
    const overviewTags = await d.eval(TAG_TONES);
    check('every design Tag on the Overview carries its foundation and one tone the loaded stylesheet defines (A40)', tagsWellFormed(overviewTags), tagsDetail(overviewTags));
    await d.screenshot(join(output, 'overview-card.png'));

    // ── Review still works on a retrospective proposal: it is an ordinary proposal (ADR-0065 decision 2).
    await openProposals(d);
    await d.click('.library-proposals__proposals tbody tr', { timeoutMs: 15_000 });
    await sleep(300);
    await d.click('.library-proposals__actions button', { text: 'Approve', timeoutMs: 15_000 });
    await d.waitFor('.proposal-dialog', { timeoutMs: 15_000 });
    await d.click('.proposal-dialog .btn-primary', { text: 'Yes', timeoutMs: 15_000 });
    const approved = await until(d, '.library-proposals__proposals tbody tr', (m) => m.some((r) => /approved/i.test(r.text)), 20_000);
    check('a retrospective proposal can be approved by the machinery that already existed', approved, approved ? 'the row reads approved' : (await probe(d, '.library-proposals__proposals tbody tr')).map((r) => r.text).join(' | '));
    await d.screenshot(join(output, 'approved.png'));
  } finally {
    await d.quit().catch(() => undefined);
    d.close();
    try { if (started.child.pid) process.kill(started.child.pid); } catch { /* already gone after the quit */ }
    await sleep(1_500);
    const log = existsSync(started.logFile) ? readFileSync(started.logFile, 'utf8') : '';
    writeFileSync(join(output, 'pass.log'), log);
    launches.push({ name: 'pass', log: 'pass.log' });
  }
})();

// ── 2b. PD-LIBRARY-002 revision 2 (OQ-235): the capture was handed the workspace root's files and no other base's. The machine-wide
//    base is read only where an /etc hierarchy exists (`packages/config/src/instructions.ts`, `hasEtcHierarchy` in
//    `packages/config/src/skills/roots.ts`), so on win32 the enabled set names two bases and the read line "1 of 2"; elsewhere three
//    and "1 of 3". Until 2026-11-04 the check required the machine base on every platform and was red on every Windows run
//    (docs/archive/defects/retrospective-proofs-instruction-file-check-requires-a-machine-wide-base-windows-never-reads.md).
{
  const log = readFileSync(join(output, 'pass.log'), 'utf8');
  const read = log.split('\n').find((line) => /retrospective: \d+ of \d+ enabled instruction file\(s\) at the workspace root/.test(line)) ?? null;
  const offered = log.split('\n').find((line) => /retrospective: \d+ of \d+ instruction file\(s\) enabled for /.test(line)) ?? null;
  const machineBaseRead = process.platform !== 'win32';
  const enabledCount = machineBaseRead ? 3 : 2;
  check('the retrospective reads the workspace root\'s instruction files and none from the user-global or machine-wide bases (PD-LIBRARY-002 revision 2, OQ-235)',
    read !== null && new RegExp(`: 1 of ${enabledCount} enabled instruction file\\(s\\) at the workspace root \\(workspace:AGENTS\\.md\\) for `).test(read)
      && offered !== null && /user-agents:AGENTS\.md/.test(offered) && (machineBaseRead ? /machine-codex:AGENTS\.md/.test(offered) : !/machine-codex:/.test(offered)),
    `enabled: ${offered === null ? 'no line' : offered.replace(/^.*?retrospective: /, '')} | read: ${read === null ? 'no line' : read.replace(/^.*?retrospective: /, '')} (the machine-wide base is ${machineBaseRead ? 'read on this platform' : 'never read on win32, which has no /etc hierarchy'})`);
}

// ── 3. What the store actually holds, read after the process that owned it has gone.
{
  const stored = artifactsIn(passRoot);
  check('exactly one artifact was stored by the pass', stored.length === 1, `${stored.length} artifact(s): ${stored.map((a) => a.artifact_id).join(', ')}`);
  const row = stored[0];
  if (row) {
    check('the row is marked as the retrospective pass and belongs to no session (ADR-0065 decision 2)',
      row.source_kind === 'retrospective' && row.source_session_id === null,
      `source_kind=${row.source_kind}, source_session_id=${JSON.stringify(row.source_session_id)}, source_run_type=${row.source_run_type}`);
    const considered = row.artifact.considered_session_ids ?? [];
    check('considered_session_ids names every session the capture read',
      planted.every((id) => considered.includes(id)) && considered.length === planted.length,
      `considered ${JSON.stringify(considered)} against planted ${JSON.stringify(planted)}`);
    const evidence = row.artifact.proposals.flatMap((proposal) => proposal.evidence.map((entry) => entry.source_session_id));
    check('evidence citing a session the pass read keeps its attribution, and evidence citing one it never read is refused (PD-LIBRARY-002)',
      evidence.some((id) => planted.includes(id)) && evidence.some((id) => id === null) && !evidence.includes('session-never-read'),
      `evidence attributions: ${JSON.stringify(evidence)}`);
    const approvedCount = row.artifact.proposals.filter((proposal) => proposal.status === 'approved').length;
    check('the approval was written through to the stored artifact', approvedCount === 1, `${approvedCount} approved proposal(s) of ${row.artifact.proposals.length}`);
  }
}

// ── 4. No resolvable model: one notice per gesture, its action opening Settings, and nothing written.
{
  const workspace = workspaceAt('no-model', { medium: 'a-model-this-workspace-does-not-have' });
  await launch('no-model', workspace, {}, async (d, root) => {
    await openProposals(d);
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });
    const firstNotice = await noticeMatching(d, /needs a model/, 30_000);
    check('a workspace with no resolvable retrospective model answers the gesture with an informational notice (REQ-LIBRARY-037)',
      firstNotice !== null && firstNotice.data['data-severity'] === 'info',
      firstNotice === null ? 'no notice named the missing model' : `severity=${firstNotice.data['data-severity']} id=${firstNotice.data['data-notice-id']} — "${firstNotice.text.slice(0, 80)}"`);
    const firstId = Number(firstNotice?.data['data-notice-id'] ?? -1);
    const settings = await one(d, '.notice__action');
    check('the notice carries the action that opens the slot that would resolve it',
      settings !== null && settings.data['data-action'] === 'open-settings',
      settings === null ? 'no action on the notice' : `${settings.data['data-action']} — "${settings.text}"`);
    await d.screenshot(join(output, 'no-model-notice.png'));

    // The SECOND gesture: a new notice, not a suppressed repeat. A keyed notice would leave the id unmoved.
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });
    const second = await until(d, '[data-testid="notice"]', (m) => m.some((n) => Number(n.data['data-notice-id']) > firstId && /needs a model/.test(n.text)), 30_000);
    const secondNotice = (await probe(d, '[data-testid="notice"]')).find((n) => /needs a model/.test(n.text)) ?? null;
    const secondId = Number(secondNotice?.data['data-notice-id'] ?? -1);
    check('every gesture is answered — the second raises its own notice rather than being suppressed', second && secondId === firstId + 1, `first notice #${firstId}, second #${secondId}`);

    // The action reaches Settings at the category holding the slot (REQ-SHELL-115's vocabulary).
    await d.click('.notice__action', { timeoutMs: 15_000 });
    const opened = await until(d, '.app-shell', (m) => m.some((shell) => shell.data['data-view'] === 'settings'), 15_000);
    const body = await one(d, '.settings__body');
    check('the notice action opens Settings at Models', opened && body !== null && /model/i.test(body.data['aria-label'] ?? ''), `view=${((await probe(d, '.app-shell'))[0] ?? { data: {} }).data['data-view']}, category="${body?.data['aria-label'] ?? 'none'}"`);
    await d.screenshot(join(output, 'no-model-settings.png'));
    return root;
  });
  const stored = artifactsIn(join(output, 'no-model', 'app'));
  check('a refused gesture writes no artifact', stored.length === 0, `${stored.length} artifact(s) in the store`);
}

// ── 5. A provider that never answers: the empty artifact inside the bound, and an application still usable.
{
  const workspace = workspaceAt('timeout', { timeout: 5 });
  await launch('timeout', workspace, { ROTARIS_IMPROVEMENT_SCRIPT: 'timeout' }, async (d, root) => {
    await openProposals(d);
    const started = Date.now();
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });
    await d.waitFor('[data-testid="improvement-activity-title-bar"]', { timeoutMs: 30_000 });
    const ended = await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.length === 0, 60_000);
    const elapsed = Math.round((Date.now() - started) / 1000);
    check('a provider that never answers ends the pass inside its own bound, and the indicators go with it',
      ended && elapsed <= 40, `the indicator was gone after ${elapsed} s against a 5 s bound`);
    const notice = await noticeMatching(d, /found nothing to propose/, 20_000);
    check('the timeout takes the zero-proposal outcome, said in an informational notice (REQ-LIBRARY-124)',
      notice !== null && notice.data['data-severity'] === 'info',
      notice === null ? (await probe(d, '[data-testid="notice-title"]')).map((n) => n.text).join(' | ') : `severity=${notice.data['data-severity']} — "${notice.text.slice(0, 80)}"`);
    // PD-LIBRARY-005 (OQ-285): the timed-out retrospective's detail states its limit and names no control (it has none).
    check('the timed-out retrospective\'s notice states its limit and names no control (PD-LIBRARY-005)',
      notice !== null && notice.text.includes('The retrospective reached its 5-second limit before it proposed anything.') && !/Settings ›/.test(notice.text) && !/Nothing was proposed/.test(notice.text),
      notice === null ? 'no notice' : `"${notice.text.slice(0, 200)}"`);

    // REQ-LIBRARY-130: the application stays usable throughout — the composer still takes what is typed into it.
    await d.click('.nav-item', { text: 'Workspace', timeoutMs: 15_000 });
    await d.click('.composer__input', { timeoutMs: 15_000 });
    await d.type('the composer still accepts input');
    await sleep(400);
    const composer = await one(d, '.composer__input');
    check('the application stayed usable while the pass ran and after it ended', composer !== null && composer.value === 'the composer still accepts input', `the composer holds ${JSON.stringify(composer?.value ?? null)}`);
    await d.screenshot(join(output, 'timeout.png'));

    // PD-LIBRARY-002 revision 2 (g), REQ-LIBRARY-109: an artifact exists and no proposal matches — the timed-out pass's empty
    // artifact — so the Library's proposals card draws its empty label beside the artifact's row, not the no-artifact state.
    await openProposals(d);
    const artifactRows = await until(d, '.library-proposals__artifacts tbody tr', (m) => m.length === 1, 20_000);
    const label = await one(d, '.library-proposals__proposals .empty-state-title');
    const noArtifactState = await probe(d, '[data-testid="library-improvements-empty"]');
    check('with an artifact stored and no proposal in it, the proposals card reads its empty label word for word (PD-LIBRARY-002 revision 2 (g))',
      artifactRows && noArtifactState.length === 0 && label !== null && label.text.trim() === "No proposals yet. They appear here after a run's improvement collector finds signals, or after a retrospective over this workspace's history.",
      `artifact rows ${artifactRows ? 1 : (await probe(d, '.library-proposals__artifacts tbody tr')).length}, no-artifact state ${noArtifactState.length}, label ${label === null ? 'absent' : `"${label.text.trim()}"`}`);
    await d.screenshot(join(output, 'filtered-empty.png'));
    return root;
  });
  const stored = artifactsIn(join(output, 'timeout', 'app'));
  const artifact = stored[0]?.artifact;
  check('the timed-out pass stored the empty artifact and said why (REQ-LIBRARY-016/023)',
    stored.length === 1 && artifact?.proposals.length === 0 && /collector timed out after 5 seconds/.test(artifact?.notes ?? ''),
    stored.length === 0 ? 'nothing was stored' : `${artifact?.proposals.length} proposal(s), notes ${JSON.stringify(artifact?.notes ?? null)}`);
}

// ── 6. Shutdown during a pass: nothing written, nothing announced (REQ-LIBRARY-127).
{
  const workspace = workspaceAt('shutdown');
  await launch('shutdown', workspace, { ROTARIS_IMPROVEMENT_SCRIPT: 'wait:60000' }, async (d, root) => {
    await openProposals(d);
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });
    await d.waitFor('[data-testid="improvement-activity-title-bar"]', { timeoutMs: 30_000 });
    await d.screenshot(join(output, 'shutdown.png'));
    return root; // the finally block quits the application with the pass still running
  });
  const root = join(output, 'shutdown', 'app');
  const stored = artifactsIn(root);
  const log = readFileSync(join(output, 'shutdown.log'), 'utf8');
  // The assertion is only worth anything if the pass really WAS running: both halves are in the log.
  check('the pass was running when the application was closed',
    /retrospective .* queued over/.test(log) && /scripted improvement analyst: wait:60000/.test(log),
    log.split('\n').filter((line) => /retrospective|improvement analyst/.test(line)).slice(0, 3).join(' | ') || 'no retrospective line in the log');
  check('a pass cancelled by shutdown leaves no artifact behind (REQ-LIBRARY-127)', stored.length === 0, `${stored.length} artifact(s) in the store`);
}

// ── 7. A press made while a post-run analysis runs (PD-LIBRARY-002 revision 2 (e), REQ-LIBRARY-123/125): a scripted run
//    completes and its post-run analysis is held open; the Library's gesture is available beside it, a press queues the
//    retrospective behind it in the FIFO and only then rests the gesture with its reason; the indicator names the post-run
//    pass first and the retrospective after it; both artifacts are stored, the retrospective's after the post-run one's.
{
  const workspace = workspaceAt('during');
  await launch('during-post-run', workspace, { ROTARIS_IMPROVEMENT_SCRIPT: 'wait:10000' }, async (d, root) => {
    await d.click('.nav-item', { text: 'Workspace', timeoutMs: 15_000 });
    await d.click('.composer__input', { timeoutMs: 20_000 });
    await d.type('tidy the workspace and say so', { enter: true });
    const postRun = await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.some((x) => x.data['data-pass'] === 'post_run'), 60_000);
    const indicator = await one(d, '[data-testid="improvement-activity-title-bar"]');
    check('a completed run\'s post-run analysis runs and its indicator names it (REQ-LIBRARY-125)',
      postRun && indicator !== null && /Reviewing run for improvements/.test(indicator.text),
      indicator === null ? 'no indicator after the run' : `pass=${indicator.data['data-pass']} "${indicator.text.slice(0, 60)}"`);
    await openProposals(d);
    const offered = (await d.inspect('[data-testid="library-retrospective"]')).matches[0] ?? null;
    const stillPostRun = (await one(d, '[data-testid="improvement-activity-title-bar"]'))?.data['data-pass'] ?? null;
    check('while a post-run analysis runs, the retrospective gesture stays available (PD-LIBRARY-002 revision 2 (e))',
      offered !== null && offered.attrs['aria-disabled'] === 'false' && stillPostRun === 'post_run',
      offered === null ? 'no gesture on the tab' : `aria-disabled=${offered.attrs['aria-disabled']} title="${offered.attrs['title'] ?? ''}" with the ${stillPostRun ?? 'no'} pass running`);
    await d.screenshot(join(output, 'during-post-run.png'));
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });
    const queued = await untilInspected(d, '[data-testid="library-retrospective"]', (m) => m[0]?.attrs?.['aria-disabled'] === 'true', 3_000);
    const rested = (await d.inspect('[data-testid="library-retrospective"]')).matches[0] ?? null;
    const passAfterPress = (await one(d, '[data-testid="improvement-activity-title-bar"]'))?.data['data-pass'] ?? null;
    check('the press queues the retrospective behind the post-run analysis, and the gesture then rests with its reason (PD-LIBRARY-002 revision 2 (e))',
      rested !== null && rested.attrs['aria-disabled'] === 'true' && rested.attrs['title'] === 'A retrospective is already queued or running.' && passAfterPress === 'post_run',
      `${queued ? '' : '(not seen within 3 s) '}aria-disabled=${rested?.attrs['aria-disabled']} title="${rested?.attrs['title'] ?? ''}"; the indicator names the ${passAfterPress ?? 'no'} pass`);
    await d.screenshot(join(output, 'during-post-run-queued.png'));
    const turned = await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.some((x) => x.data['data-pass'] === 'retrospective'), 60_000);
    check('the retrospective runs once the post-run analysis has ended — REQ-LIBRARY-123\'s FIFO', turned, turned ? 'the indicator names the retrospective' : 'the indicator never named the retrospective');
    const ended = await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.length === 0, 60_000);
    const free = (await d.inspect('[data-testid="library-retrospective"]')).matches[0] ?? null;
    check('when both passes have ended the indicator goes and the gesture is available again', ended && free?.attrs['aria-disabled'] === 'false', `indicator ${ended ? 'gone' : 'still there'}, aria-disabled=${free?.attrs['aria-disabled']}`);
    return root;
  }, 180_000);
  const stored = artifactsIn(join(output, 'during-post-run', 'app'));
  const postRun = stored.find((a) => a.source_kind === 'post_run') ?? null;
  const retro = stored.find((a) => a.source_kind === 'retrospective') ?? null;
  check('both passes stored their artifact, the retrospective\'s generated after the post-run one\'s',
    stored.length === 2 && postRun !== null && retro !== null && postRun.source_session_id !== null && retro.source_session_id === null
      && Date.parse(retro.artifact.generated_at) >= Date.parse(postRun.artifact.generated_at)
      && (retro.artifact.considered_session_ids ?? []).includes(postRun.source_session_id),
    stored.map((a) => `${a.source_kind} ${a.artifact_id} at ${a.artifact.generated_at}, ${a.artifact.proposals.length} proposal(s), session ${a.source_session_id}${a.source_kind === 'retrospective' ? `, considered ${JSON.stringify(a.artifact.considered_session_ids ?? [])}` : ''}`).join(' | ') || 'none stored');
  // The queue's order, from the log: the post-run analyst's call, then the press queuing the retrospective while it holds,
  // then the post-run artifact stored, and only then the retrospective's analyst call. (Its proposals repeat the post-run
  // pass's word for word, so REQ-LIBRARY-046 suppresses them and its artifact says so in its notes.)
  const lines = readFileSync(join(output, 'during-post-run.log'), 'utf8').split('\n');
  const at = (pattern, from = 0) => { const i = lines.slice(from).findIndex((line) => pattern.test(line)); return i < 0 ? -1 : i + from; };
  const firstCall = at(/scripted improvement analyst/);
  const queuedAt = at(/retrospective \S+ queued over/);
  const storedAt = at(/library change \(improvement-artifacts\)/, Math.max(queuedAt, 0));
  const secondCall = at(/scripted improvement analyst/, firstCall + 1);
  check('the log orders them: the post-run call, the press queued while it held, the post-run artifact, then the retrospective\'s call (REQ-LIBRARY-123)',
    firstCall >= 0 && queuedAt > firstCall && storedAt > queuedAt && secondCall > storedAt,
    `lines ${firstCall}, ${queuedAt}, ${storedAt}, ${secondCall}; retrospective notes ${JSON.stringify(retro?.artifact.notes ?? null)}`);
}

// ── 8. The live run's `ask` steps, through the capture seams it uses, against the scripted provider (fin42, N58): the
//    Improvement analysis timeout set through Settings and saved, a run whose capture waits until its post-run analysis
//    has ended (`settledWait`), and a launch that presses the Library's retrospective gesture and waits for it the same
//    way — so a live run that spends a real model's time meets steps this build has already run.
{
  const workspace = workspaceAt('live-shape');
  const root = join(output, 'live-shape', 'app');
  const local = join(root, 'local');
  mkdirSync(local, { recursive: true });
  const electron = process.platform === 'win32' ? join(import.meta.dirname, '..', '..', '..', 'node_modules', 'electron', 'dist', 'electron.exe') : join(import.meta.dirname, '..', '..', '..', 'node_modules', 'electron', 'dist', 'electron');
  const capture = async (name, extra, timeoutMs) => {
    const png = join(output, `${name}.png`);
    const r = await spawnBounded(electron, [mainEntry, ...hostSwitches, workspace], {
      cwd: join(import.meta.dirname, '..'), timeoutMs, windowsHide: true,
      env: { ...cleanEnvironment(), ...proofIsolationEnv({ local, preferences: join(root, 'preferences') }), ROTARIS_MODEL_DIALECT: 'scripted', ELECTRON_DISABLE_SECURITY_WARNINGS: 'true', ROTARIS_CAPTURE_PNG: png, ...extra },
    });
    const log = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
    writeFileSync(join(output, `${name}.log`), log);
    launches.push({ name, log: `${name}.log` });
    if (r.overran) throw new Error(`${overrunMessage(name, r, log)}\n(see ${name}.log)`);
    if (r.status !== 0) throw new Error(`${name} exited ${r.status ?? r.signal ?? 'unknown'}; see ${name}.log`);
    return log;
  };
  const setLog = await capture('live-shape-settings', runtimeFieldSteps({ id: 'improvement-timeout', value: 300 }), 90_000);
  const saved = fieldSaveReading(setLog, { id: 'improvement-timeout' });
  const yaml = readFileSync(join(workspace, '.rotaris', 'agents.yaml'), 'utf8');
  check('Settings › Runtime › Improvement analysis timeout set to 300 and saved through the save bar (PD-CONFIG-003 revision 2)',
    saved.afterEdit === 'Unsaved changes' && saved.atEnd === 'All changes saved' && saved.field === '300' && /^\s+improvement_collector_timeout: 300\s*$/m.test(yaml),
    `${JSON.stringify(saved)}; ${/^\s+improvement_collector_timeout:.*$/m.exec(yaml)?.[0]?.trim() ?? 'no improvement_collector_timeout line'}`);

  const askLog = await capture('live-shape-ask', {
    ROTARIS_IMPROVEMENT_SCRIPT: 'wait:6000', ROTARIS_CAPTURE_PROMPT: 'tidy the workspace and say so',
    ROTARIS_CAPTURE_WAIT: settledWait('post_run'), ROTARIS_CAPTURE_WAIT_MS: '90000', ROTARIS_CAPTURE_AFTER_MS: '2500', ROTARIS_CAPTURE_PROBE: '[data-testid="notice"]',
  }, 150_000);
  const askArtifacts = artifactsIn(root);
  const notices = JSON.parse(/capture: probe \[data-testid="notice"\] → (\[.*\])\s*$/m.exec(askLog)?.[1] ?? '[]');
  const post = passOutcome(askArtifacts.find((a) => a.source_kind === 'post_run')?.artifact ?? null, notices);
  check('the run read the timeout Settings saved, and the capture held until its post-run analysis had ended (the live `ask` wait)',
    /improvement_collector_timeout=300 s/.test(askLog) && settledAfterMs(askLog) !== null && post.outcome === 'proposals' && post.noticeMatches === true,
    `${/improvement_collector_timeout=\d+ s/.exec(askLog)?.[0] ?? 'no improvement_collector_timeout line'}; settled after ${settledAfterMs(askLog)} ms; ${post.outcome}, ${post.proposals} proposal(s), notice ${post.noticeMatches} (${notices.map((n) => n.text.slice(0, 60)).join(' | ')})`);

  const retroLog = await capture('live-shape-retrospective', {
    ROTARIS_IMPROVEMENT_SCRIPT: 'wait:4000', ROTARIS_CAPTURE_VIEW: 'library',
    ROTARIS_CAPTURE_CLICKS: '[data-testid="library-tab"][data-tab="proposals"]@~10000;;[data-testid="library-retrospective"]:not([aria-disabled="true"])@~20000',
    ROTARIS_CAPTURE_WAIT: settledWait('retrospective'), ROTARIS_CAPTURE_WAIT_MS: '90000', ROTARIS_CAPTURE_AFTER_MS: '2500', ROTARIS_CAPTURE_PROBE: '[data-testid="notice"]',
  }, 150_000);
  const all = artifactsIn(root);
  const retroRow = all.find((a) => a.source_kind === 'retrospective') ?? null;
  const retroNotices = JSON.parse(/capture: probe \[data-testid="notice"\] → (\[.*\])\s*$/m.exec(retroLog)?.[1] ?? '[]');
  const retro = passOutcome(retroRow?.artifact ?? null, retroNotices, { retrospective: true });
  const files = retrospectiveInstructionFiles(retroLog);
  check('the Library\'s gesture pressed through the capture seams ran the retrospective to its end, its artifact read the run\'s session, and it was handed the root\'s instruction file alone (the live `ask-retrospective` steps)',
    settledAfterMs(retroLog) !== null && retroRow !== null && retroRow.source_session_id === null && (retroRow.artifact.considered_session_ids ?? []).length === 1 && retro.noticeMatches === true && files !== null && files.rootOnly && files.handed === 1,
    `settled after ${settledAfterMs(retroLog)} ms; ${retro.outcome}, notes ${JSON.stringify(retro.notes)}, considered ${JSON.stringify(retroRow?.artifact.considered_session_ids ?? null)}; notice ${retro.noticeMatches} (${retroNotices.map((n) => n.text.slice(0, 60)).join(' | ')}); files ${JSON.stringify(files)}`);

  // The other outcome the live wait may meet (live-run-1 F4: 3 of 6 real analyst calls ran past 60 s): the limit set to 10 s
  // the same way, an analyst that never answers, and the run's empty artifact with REQ-NOTIFY-100's detail naming the limit
  // and the control (PD-CONFIG-003 revision 2) — the notice its first execution left unmeasured in the built app.
  // The field's description names the stored value, the one a run would read (PD-CONFIG-003 revision 2): before Save it is still
  // the value stored before the edit, after Save the saved one. Pinned in the built app since fin47 (fin46's review, accept1-22);
  // until then the proof recorded both readings and asserted neither.
  check('the Improvement analysis timeout\'s description names the stored value: 60 s while the edit is unsaved, 300 s once saved',
    saved.descriptionAfterEdit === 'Stored as 60 seconds.' && saved.descriptionAtEnd === 'Stored as 300 seconds.',
    `after the edit ${JSON.stringify(saved.descriptionAfterEdit)}, after Save ${JSON.stringify(saved.descriptionAtEnd)}`);
  const setLog10 = await capture('live-shape-settings-10', runtimeFieldSteps({ id: 'improvement-timeout', value: 10 }), 90_000);
  const saved10 = fieldSaveReading(setLog10, { id: 'improvement-timeout' });
  check('set to 10 the same way: the description names 300 s while the edit is unsaved and 10 s once saved',
    saved10.descriptionAfterEdit === 'Stored as 300 seconds.' && saved10.descriptionAtEnd === 'Stored as 10 seconds.' && saved10.atEnd === 'All changes saved',
    JSON.stringify(saved10));
  const slowLog = await capture('live-shape-timeout', {
    ROTARIS_IMPROVEMENT_SCRIPT: 'timeout', ROTARIS_CAPTURE_PROMPT: 'tidy the workspace once more',
    ROTARIS_CAPTURE_WAIT: settledWait('post_run'), ROTARIS_CAPTURE_WAIT_MS: '90000', ROTARIS_CAPTURE_AFTER_MS: '2500', ROTARIS_CAPTURE_PROBE: '[data-testid="notice"]',
  }, 150_000);
  const newest = artifactsIn(root).find((a) => a.source_kind === 'post_run') ?? null;
  const slowNotices = JSON.parse(/capture: probe \[data-testid="notice"\] → (\[.*\])\s*$/m.exec(slowLog)?.[1] ?? '[]');
  const slow = passOutcome(newest?.artifact ?? null, slowNotices);
  check('an analysis past its 10 s limit stores the empty artifact, and its notice names the limit and the control (REQ-LIBRARY-023/124, REQ-NOTIFY-100, PD-CONFIG-003 revision 2)',
    /improvement_collector_timeout=10 s/.test(slowLog) && settledAfterMs(slowLog) !== null && slow.outcome === 'timed-out' && slow.limitS === 10 && slow.noticeMatches === true,
    `${/improvement_collector_timeout=\d+ s/.exec(slowLog)?.[0] ?? 'no improvement_collector_timeout line'}; ${slow.outcome}, notes ${JSON.stringify(slow.notes)}; notice ${slow.noticeMatches} (${slowNotices.map((n) => n.text.slice(0, 200)).join(' | ')})`);
}

// ── 9. A collector that failed (PD-LIBRARY-005, OQ-285): the provider refusing the credential (`crash`, REQ-LIBRARY-023's
//    "collector crashed: <exc>") and an answer that is no JSON on the first call and the retry (`garbage`, REQ-LIBRARY-022's
//    "collector parse failed: <err>"). Each stores its empty artifact and is told as the retrospective's failure warning, with no
//    action, its detail carrying the reason and naming that artifact as holding no proposals — never "found nothing to propose".
for (const [script, notesPrefix, reasonText] of [['crash', 'collector crashed: ', 'the analysis call failed ('], ['garbage', 'collector parse failed: ', "the model's answer could not be read ("]]) {
  const name = `failed-${script}`;
  const workspace = workspaceAt(name);
  let seen = null;
  let actions = -1;
  let zeroAfter = null;
  await launch(name, workspace, { ROTARIS_IMPROVEMENT_SCRIPT: script }, async (d, root) => {
    await openProposals(d);
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });
    seen = await noticeMatching(d, /The retrospective could not be completed|The retrospective found nothing to propose/, 60_000);
    actions = (await probe(d, '.notice__action')).length;
    await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.length === 0, 30_000);
    // The wait above accepts either title and returns the first it meets; once the pass has ended, every notice on screen is
    // read, so a zero-proposal notice raised beside the warning (after it, replacing it) fails here (fin44's review).
    await sleep(500);
    zeroAfter = (await probe(d, '[data-testid="notice"]')).filter((notice) => /found nothing to propose/.test(notice.text)).map((notice) => notice.text.slice(0, 120));
    await d.screenshot(join(output, `${name}.png`));
    return root;
  });
  const stored = artifactsIn(join(output, name, 'app'));
  const artifact = stored[0]?.artifact ?? null;
  check(`${script}: the failed collector's empty artifact is stored with its notes (REQ-LIBRARY-022/023)`,
    stored.length === 1 && artifact.proposals.length === 0 && String(artifact.notes ?? '').startsWith(notesPrefix) && stored[0].source_session_id === null,
    stored.length === 0 ? 'nothing was stored' : `${stored[0].artifact_id}: ${artifact.proposals.length} proposal(s), notes ${JSON.stringify(artifact.notes)}`);
  const id = stored[0]?.artifact_id ?? '(none)';
  const outcome = passOutcome(artifact, seen === null ? [] : [seen], { retrospective: true });
  check(`${script}: the retrospective's failure warning, with no action, its reason and the artifact holding no proposals (PD-LIBRARY-005)`,
    seen !== null && seen.data['data-severity'] === 'warning' && seen.text.includes('The retrospective could not be completed') && actions === 0
      && seen.text.includes(reasonText) && seen.text.includes(`${id} holds no proposals.`) && !/found nothing to propose/.test(seen.text)
      && outcome.outcome === (script === 'crash' ? 'crashed' : 'parse-failed') && outcome.noticeMatches === true,
    seen === null ? 'no retrospective notice' : `severity=${seen.data['data-severity']}, ${actions} action(s) — "${seen.text.slice(0, 260)}"; reading ${outcome.outcome}, matches ${outcome.noticeMatches}`);
  check(`${script}: once the pass has ended, no notice on screen says "found nothing to propose" (PD-LIBRARY-005)`,
    Array.isArray(zeroAfter) && zeroAfter.length === 0, zeroAfter === null ? 'not read' : zeroAfter.length === 0 ? 'none' : zeroAfter.join(' | '));
  const log = readFileSync(join(output, `${name}.log`), 'utf8');
  check(`${script}: the failure is written to the application log as a warning (REQ-LIBRARY-035(b), PD-LIBRARY-005)`,
    new RegExp(`warn.*improvement analysis ${id} \\(retrospective\\) stored no proposals because its collector failed: ${notesPrefix}`).test(log),
    log.split('\n').find((line) => /collector failed/.test(line))?.trim().slice(0, 240) ?? 'no such line');
}

// ── 10. A post-run analyst that failed (PD-LIBRARY-005, OQ-285): a scripted run completes and the provider refuses its post-run
//    analyst's credential (`crash`, REQ-LIBRARY-023's "collector crashed: <exc>"). The run's empty artifact is stored, and the
//    completed run's failure warning names the session, the reason and that artifact, with no action — never REQ-LIBRARY-124's
//    "Improvement analysis complete — no proposals". Until fin45 the post-run warning was pinned by unit cases alone.
{
  const name = 'failed-post-run-crash';
  const workspace = workspaceAt(name);
  let seen = null;
  let actions = -1;
  let zeroAfter = null;
  await launch(name, workspace, { ROTARIS_IMPROVEMENT_SCRIPT: 'crash' }, async (d, root) => {
    await d.click('.nav-item', { text: 'Workspace', timeoutMs: 15_000 });
    await d.click('.composer__input', { timeoutMs: 20_000 });
    await d.type('tidy the workspace and say so', { enter: true });
    seen = await noticeMatching(d, /The completed run could not be reviewed for improvements|Improvement analysis complete — no proposals/, 90_000);
    actions = (await probe(d, '.notice__action')).length;
    await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.length === 0, 30_000);
    await sleep(500);
    zeroAfter = (await probe(d, '[data-testid="notice"]')).filter((notice) => /Improvement analysis complete — no proposals/.test(notice.text)).map((notice) => notice.text.slice(0, 120));
    await d.screenshot(join(output, `${name}.png`));
    return root;
  }, 150_000);
  const stored = artifactsIn(join(output, name, 'app'));
  const row = stored.find((a) => a.source_kind === 'post_run') ?? null;
  const artifact = row?.artifact ?? null;
  check('post-run crash: the run\'s empty artifact is stored with REQ-LIBRARY-023\'s notes and the session it reviewed',
    stored.length === 1 && row !== null && row.source_session_id !== null && artifact.proposals.length === 0 && String(artifact.notes ?? '').startsWith('collector crashed: '),
    stored.length === 0 ? 'nothing was stored' : stored.map((a) => `${a.source_kind} ${a.artifact_id}: ${a.artifact.proposals.length} proposal(s), session ${a.source_session_id}, notes ${JSON.stringify(a.artifact.notes)}`).join(' | '));
  const id = row?.artifact_id ?? '(none)';
  const outcome = passOutcome(artifact, seen === null ? [] : [seen]);
  check('post-run crash: the completed run\'s failure warning, with no action, naming the session, the reason and the artifact holding no proposals (PD-LIBRARY-005)',
    seen !== null && row !== null && seen.data['data-severity'] === 'warning' && actions === 0
      && seen.text.includes('The completed run could not be reviewed for improvements')
      && seen.text.includes(`Session ${row.source_session_id} was not reviewed for improvements: the analysis call failed (`)
      && seen.text.includes(`${id} holds no proposals.`) && !/Improvement analysis complete — no proposals/.test(seen.text)
      && outcome.outcome === 'crashed' && outcome.noticeMatches === true,
    seen === null ? 'no post-run notice' : `severity=${seen.data['data-severity']}, ${actions} action(s) — "${seen.text.slice(0, 280)}"; reading ${outcome.outcome}, matches ${outcome.noticeMatches}`);
  check('post-run crash: once the pass has ended, no notice on screen says "Improvement analysis complete — no proposals"',
    Array.isArray(zeroAfter) && zeroAfter.length === 0, zeroAfter === null ? 'not read' : zeroAfter.length === 0 ? 'none' : zeroAfter.join(' | '));
  const log = readFileSync(join(output, `${name}.log`), 'utf8');
  check('post-run crash: the failure is written to the application log as a warning (REQ-LIBRARY-035(b), PD-LIBRARY-005)',
    new RegExp(`warn.*improvement analysis ${id} \\(post_run\\) stored no proposals because its collector failed: collector crashed: `).test(log),
    log.split('\n').find((line) => /collector failed/.test(line))?.trim().slice(0, 240) ?? 'no such line');
}

// ── 11. An entry role with no usable model (PD-LIBRARY-002, fin47): the retrospective sends nothing to the entry role's model, so a
//    `large_model` naming nothing configured — the shipped entry role's tier — does not refuse the pass while `medium_model`, the
//    retrospective's model, resolves. Until fin47 `leasedSetup` turned the entry role's `no-model` refusal into `unconfigured`, and
//    the gesture was answered "The retrospective could not be started: The workspace configuration could not be loaded".
{
  const name = 'entry-no-model';
  const workspace = workspaceAt(name, { large: 'a-model-this-workspace-does-not-have' });
  let refused = null;
  let indicator = false;
  let ended = false;
  await launch(name, workspace, {}, async (d, root) => {
    await openProposals(d);
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });
    // Either the pass starts (its title-bar indicator) or the gesture is refused (its notice): whichever comes first is read.
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && !indicator && refused === null) {
      indicator = (await probe(d, '[data-testid="improvement-activity-title-bar"]')).length > 0;
      refused = (await probe(d, '[data-testid="notice"]')).find((n) => /could not be started|configuration could not be loaded|needs a model/.test(n.text)) ?? null;
      if (!indicator && refused === null) await sleep(200);
    }
    ended = await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.length === 0, 60_000);
    await sleep(500);
    refused ??= (await probe(d, '[data-testid="notice"]')).find((n) => /could not be started|configuration could not be loaded|needs a model/.test(n.text)) ?? null;
    await d.screenshot(join(output, `${name}.png`));
    return root;
  });
  check('an entry role with no usable model does not refuse the retrospective: no refusal notice is raised (PD-LIBRARY-002)',
    refused === null, refused === null ? 'none' : `"${refused.text.slice(0, 200)}"`);
  check('the pass ran on the retrospective\'s own model and ended (REQ-LIBRARY-125)', indicator && ended, `indicator seen ${indicator}, ended ${ended}`);
  const stored = artifactsIn(join(output, name, 'app'));
  check('the pass stored its retrospective artifact (PD-LIBRARY-002)',
    stored.length === 1 && stored[0].source_kind === 'retrospective' && stored[0].source_session_id === null,
    stored.length === 0 ? 'nothing was stored' : stored.map((row) => `${row.artifact_id} ${row.source_kind}`).join(', '));
  const log = readFileSync(join(output, `${name}.log`), 'utf8');
  check('the log says the setup took the retrospective\'s model in the entry role\'s place',
    /configuration: the entry role \S+ has no usable model \(model 'a-model-this-workspace-does-not-have' is not a configured model\); a retrospective sends nothing to it, so its setup is completed on its own model 'scripted' \(PD-LIBRARY-002\)/.test(log),
    log.split('\n').find((line) => /a retrospective sends nothing to it/.test(line))?.trim().slice(0, 260) ?? 'no such line');
}

// ── 12. Confinement requested where the host cannot deliver it (PD-LIBRARY-002 with REQ-SANDBOX-094/095/097, fin47): ADR-0022's
//    start-time gate is a run start's, and a retrospective opens no shell, runs no tool and starts no session. `sandbox_mode:
//    workspace-write` is set and the launch's PATH holds every launcher but `bwrap`, so the run host's verdict settles unavailable
//    (REQ-SANDBOX-066's launcher lookup) — the case of every host without confinement, and the gate's reading of a verdict not yet
//    settled. Until fin47 the gesture was answered "The retrospective could not be started: The workspace configuration could not
//    be loaded" (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-confinement-is-requested.md).
//    The same launch then submits a prompt, which the gate still refuses before the run starts (REQ-SANDBOX-095).
{
  const name = 'confinement-requested';
  const workspace = workspaceAt(name, { sandbox: 'workspace-write' });
  // A PATH of links to every executable the host's PATH holds, `bwrap` left out. Linux only: there the launcher is `bwrap`.
  const bin = join(output, name, 'bin');
  mkdirSync(bin, { recursive: true });
  if (process.platform === 'linux') {
    for (const directory of (process.env.PATH ?? '').split(':').filter(Boolean)) {
      let entries = [];
      try { entries = readdirSync(directory); } catch { continue; }
      for (const entry of entries) {
        if (entry === 'bwrap' || existsSync(join(bin, entry))) continue;
        try { symlinkSync(join(directory, entry), join(bin, entry)); } catch { /* a name another directory already linked */ }
      }
    }
  }
  const extra = process.platform === 'linux' ? { PATH: bin } : {};
  let refused = null;
  let indicator = false;
  let ended = false;
  let runRefusal = null;
  await launch(name, workspace, extra, async (d, root) => {
    await openProposals(d);
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });
    // Either the pass starts (its title-bar indicator) or the gesture is refused (its notice): whichever comes first is read.
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && !indicator && refused === null) {
      indicator = (await probe(d, '[data-testid="improvement-activity-title-bar"]')).length > 0;
      refused = (await probe(d, '[data-testid="notice"]')).find((n) => /could not be started|configuration could not be loaded|refused the retrospective/.test(n.text)) ?? null;
      if (!indicator && refused === null) await sleep(200);
    }
    ended = await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.length === 0, 60_000);
    await sleep(500);
    refused ??= (await probe(d, '[data-testid="notice"]')).find((n) => /could not be started|configuration could not be loaded|refused the retrospective/.test(n.text)) ?? null;
    await d.screenshot(join(output, `${name}.png`));
    // The run start keeps its gate: the same configuration and verdict refuse a run before it starts.
    await d.click('.nav-item', { text: 'Workspace', timeoutMs: 15_000 });
    await d.click('.composer__input', { timeoutMs: 20_000 });
    await d.type('tidy the workspace and say so', { enter: true });
    runRefusal = await noticeMatching(d, /The run was refused before it started/, 30_000);
    await d.screenshot(join(output, `${name}-run.png`));
    return root;
  });
  const log = readFileSync(join(output, `${name}.log`), 'utf8');
  const verdictLine = log.split('\n').find((line) => /run host: confinement: (available|unavailable)/.test(line))?.trim() ?? null;
  const verdictAvailable = verdictLine !== null && /confinement: available/.test(verdictLine);
  /*
   * The instrument. On Linux `bwrap` is left off PATH, so the verdict must read unavailable. Elsewhere this launch removes no
   * launcher and the host decides: native Windows has no mechanism (REQ-SANDBOX-073) and reads unavailable, macOS reads available.
   * Until loc1 the check passed off Linux without reading anything (fin47's reviewers); it now requires the verdict line on every
   * host and says which the host read.
   */
  check(`confinement requested: the run host settled its verdict in this launch, read ${verdictLine === null ? 'nothing' : verdictAvailable ? 'available' : 'unavailable'} (${process.platform === 'linux' ? 'the instrument: `bwrap` left off PATH, so unavailable is required' : `${process.platform}: the host's own verdict`})`,
    verdictLine !== null && (process.platform !== 'linux' || !verdictAvailable), verdictLine?.slice(0, 260) ?? 'no verdict line in the log');
  check('confinement requested: the retrospective is not refused by the confinement gate — no refusal notice is raised (PD-LIBRARY-002, REQ-SANDBOX-095)',
    refused === null, refused === null ? 'none' : `"${refused.text.slice(0, 220)}"`);
  check('confinement requested: the pass ran and ended (REQ-LIBRARY-125)', indicator && ended, `indicator seen ${indicator}, ended ${ended}`);
  const stored = artifactsIn(join(output, name, 'app'));
  check('confinement requested: the pass stored its retrospective artifact (PD-LIBRARY-002)',
    stored.length === 1 && stored[0].source_kind === 'retrospective' && stored[0].source_session_id === null,
    stored.length === 0 ? 'nothing was stored' : stored.map((row) => `${row.artifact_id} ${row.source_kind}`).join(', '));
  // Inverted where the verdict reads available: the gate then admits the run, and a refusal would be the defect (since loc1).
  if (verdictAvailable) {
    check('confinement requested and AVAILABLE on this host (the refusal check inverted): a run start is not refused by the gate (REQ-SANDBOX-094)',
      runRefusal === null, runRefusal === null ? 'no "The run was refused before it started" notice after the prompt' : `"${runRefusal.text.slice(0, 260)}"`);
  } else {
    check('confinement requested and unavailable on this host: a run start is still refused before it starts, with the backend\'s reason (REQ-SANDBOX-095, REQ-NOTIFY-061)',
      runRefusal !== null && runRefusal.data['data-severity'] === 'error' && (process.platform !== 'linux' || /`bwrap` was not found on PATH/.test(runRefusal.text)),
      runRefusal === null ? 'no "The run was refused before it started" notice after the prompt' : `severity=${runRefusal.data['data-severity']} — "${runRefusal.text.slice(0, 260)}"`);
  }
}

// ── 13. An unknown persona (PD-LIBRARY-002 revision 6, OQ-363, ruled 2026-10-20 under R-072): a `default_persona` naming no role this
//    build knows refuses a run and not a retrospective, which sends nothing to the entry role: the pass's setup is completed on its
//    own model (`medium_model` here), and the configuration's referential message is written to the log at the capture as a
//    `retrospective: ` warning. Until loc1 the gesture was answered "The retrospective could not be started" with "The workspace
//    configuration refused the retrospective: default_persona '…' names no role this build knows.", and nothing was stored. The
//    same launch then submits a prompt, which the run start still refuses word for word (REQ-EVENTS-021).
{
  const name = 'unknown-persona';
  const persona = 'a-role-this-build-does-not-know';
  const workspace = workspaceAt(name, { persona, medium: 'scripted' });
  const refusing = /could not be started|refused the retrospective|could not be loaded|needs a model/;
  let refused = null;
  let indicator = false;
  let ended = false;
  let runRefusal = null;
  await launch(name, workspace, {}, async (d, root) => {
    await openProposals(d);
    await d.click('[data-testid="library-retrospective"]', { timeoutMs: 15_000 });
    // Either the pass starts (its title-bar indicator) or the gesture is refused (its notice): whichever comes first is read.
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && !indicator && refused === null) {
      indicator = (await probe(d, '[data-testid="improvement-activity-title-bar"]')).length > 0;
      refused = (await probe(d, '[data-testid="notice"]')).find((n) => refusing.test(n.text)) ?? null;
      if (!indicator && refused === null) await sleep(200);
    }
    ended = await until(d, '[data-testid="improvement-activity-title-bar"]', (m) => m.length === 0, 60_000);
    await sleep(500);
    refused ??= (await probe(d, '[data-testid="notice"]')).find((n) => refusing.test(n.text)) ?? null;
    await d.screenshot(join(output, `${name}.png`));
    // The run start keeps its refusal: the same configuration refuses a run before it starts.
    await d.click('.nav-item', { text: 'Workspace', timeoutMs: 15_000 });
    await d.click('.composer__input', { timeoutMs: 20_000 });
    await d.type('tidy the workspace and say so', { enter: true });
    runRefusal = await noticeMatching(d, /The run was refused before it started/, 30_000);
    await d.screenshot(join(output, `${name}-run.png`));
    return root;
  });
  check('an unknown default_persona does not refuse the retrospective: no refusal notice is raised (PD-LIBRARY-002 revision 6)',
    refused === null, refused === null ? 'none' : `"${refused.text.slice(0, 260)}"`);
  check('unknown persona: the pass ran and ended — the title-bar indicator seen, then gone (REQ-LIBRARY-125)', indicator && ended, `indicator seen ${indicator}, ended ${ended}`);
  const stored = artifactsIn(join(output, name, 'app'));
  check('unknown persona: the pass stored exactly one retrospective artifact with no source session (PD-LIBRARY-002)',
    stored.length === 1 && stored[0].source_kind === 'retrospective' && stored[0].source_session_id === null,
    stored.length === 0 ? 'nothing was stored' : stored.map((row) => `${row.artifact_id} ${row.source_kind} ${row.source_session_id}`).join(', '));
  const log = readFileSync(join(output, `${name}.log`), 'utf8');
  const standInLine = `configuration: default_persona '${persona}' names no role this build knows; a retrospective sends nothing to it, so its setup is completed on its own model 'scripted' (PD-LIBRARY-002)`;
  check('unknown persona: the log says the setup was completed on the retrospective\'s own model',
    log.includes(standInLine), log.split('\n').find((line) => /a retrospective sends nothing to it/.test(line))?.trim().slice(0, 280) ?? 'no such line');
  // The log writes the level as `warning` in its level column (`[main <instant>] warning run host: …`); once per pass, at the capture.
  const warnLines = log.split('\n').filter((line) => line.includes(`retrospective: configuration: default_persona '${persona}' names no existing role`));
  check('unknown persona: the capture writes the referential message to the log once, as a `retrospective: ` warning (PD-LIBRARY-002 revision 6)',
    warnLines.length === 1 && /^\[main [^\]]+\] warning /.test(warnLines[0]), warnLines.length === 0 ? 'no such line' : `${warnLines.length} line(s): ${warnLines[0].trim().slice(0, 280)}`);
  check('unknown persona: a run start is still refused before it starts, "names no role this build knows" (REQ-EVENTS-021)',
    runRefusal !== null && /names no role this build knows/.test(runRefusal.text),
    runRefusal === null ? 'no "The run was refused before it started" notice after the prompt' : `"${runRefusal.text.slice(0, 260)}"`);
}

writeFileSync(join(output, 'results.json'), `${JSON.stringify({ checks: results, failures, launches }, null, 2)}\n`);
console.log(`\n${results.filter((r) => r.verdict === 'PASS').length} passed, ${failures} failed — evidence in ${output}`);
process.exit(failures === 0 ? 0 : 1);
