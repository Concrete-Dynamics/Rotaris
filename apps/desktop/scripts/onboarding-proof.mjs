/**
 * The onboarding proof — PD-WORKSPACE-010's first-launch setup in the built app, free, with no provider.
 *
 * Every other proof holds the setup off (`ROTARIS_CAPTURE_ONBOARDING=off`, `proofIsolationEnv`), because a scratch
 * profile is a first launch every time. This one names `on` and measures what the others cannot see:
 *
 *   1. first-launch — a fresh profile and no project. The window opens on the setup at its project step, the shell
 *                     beneath is inert, the deferred chooser is not scheduled and the no-provider notice is not
 *                     published (clause 4). The step's own press opens the chooser (answered by
 *                     `ROTARIS_CAPTURE_PROJECT_FOLDER`); the window is replaced, the folder remembered, and the
 *                     replacement opens on the model step with the catalogue as one radio group.
 *   2. resumed      — the same profile launched again. The remembered project opens and the setup is still owed, at the
 *                     model step (clause 1). Skip setup clears it: the shell takes focus again, the state is `done`, and
 *                     the no-provider notice is published then.
 *   3. ended        — a third launch of that profile shows no setup.
 *   4. held-off     — a fresh profile under the seam every other proof names: no setup, and the deferred chooser offered.
 *
 * Revision 3 (clause 7, RQ-20261216-82W3NY): the theme is chosen in the project step, and no theme dialog opens by itself.
 * Launch 1 reads the theme group, moves it with an arrow key and a press, each applied at once and stored, measures the
 * step at the minimum window and follows the theme into the replacement window; launch 2 finds it after the restart, and
 * every launch that ends or never shows the setup — Skip, the third launch, the held-off one, no project — is read for a
 * theme dialog after it. Two seeded profiles stand for profiles from before the revision:
 *   6. existing     — a profile whose setup ended, with a stored theme and `appearance/themeChosen` false (the state the
 *                     removed dialog opened on): no setup, no theme dialog, the stored theme worn, nothing rewritten.
 *   7. stored-theme — a profile owing the setup with a theme already stored: the project step checks that theme and
 *                     writes nothing; Skip leaves it as it was.
 *   8. stale-theme  — two profiles owing the setup with a stored name the registry no longer holds: the default is checked
 *                     and worn and nothing is written, until Space (one profile) or Enter (the other) on the checked row
 *                     chooses it, which stores it.
 *   9. completed    — the setup carried through: a theme chosen, the project chosen, a key for a loopback endpoint signed
 *                     in, "Open Rotaris without a prompt"; the state is `done`, and no theme dialog follows.
 *  10. named        — a fresh profile whose launch names its project: no setup begins, and no theme dialog opens.
 * Launch 1 also holds the press on the checked row (stored though nothing changes), two arrow keys in a row moving from
 * the focused row before the first is applied, and a refused write (the profile's preference folder made read-only): the
 * step says so and the window keeps the theme it wore.
 *
 * A theme dialog is read for in two ways: a snapshot at the moments named, and a watch every launch installs once its
 * shell stands (and again in a replacement window), which records any theme surface outside the setup that appears at
 * all, however briefly — the removed dialog, its backdrop, a theme radio group, a dialog naming a theme.
 *
 * The slots, the mode and the first prompt are the product's own paths, measured by `slice-proof`, `config-proof` and
 * `composer-proof`; the setup's use of them is held by `packages/ui/src/first-run.test.ts`.
 *
 * Evidence under `.proof/onboarding-proof/`: one log and one PNG per launch, `results.json`. `--skip-build` skips the build.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { buildDesktop, evidenceDirectory } from './lib/harness.mjs';
import { startApp, stopApp, stopOverrunMessage, until } from './lib/driver.mjs';

const output = evidenceDirectory('onboarding-proof');
rmSync(output, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
mkdirSync(output, { recursive: true });
if (!process.argv.includes('--skip-build')) buildDesktop(output);

/** @typedef {{ child: any, driver: any, endpointFile: string, logFile: string, local: string, preferences: string }} Started */
/** @type {{ checks: { name: string, ok: boolean, detail: string | undefined }[] }} */
const results = { checks: [] };
let failed = 0;
/** @param {string} name @param {boolean} ok @param {string} [detail] */
const check = (name, ok, detail) => {
  results.checks.push({ name, ok, detail });
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const project = join(output, 'atlas-billing');
mkdirSync(join(project, '.git'), { recursive: true });
writeFileSync(join(project, 'README.md'), '# onboarding proof project\n');

const SETUP = `document.querySelector('.first-run') !== null`;
const THEME = `document.documentElement.dataset.theme ?? null`;
const THEME_ROWS = `[...document.querySelectorAll('.first-run [role=radiogroup] [data-theme-option]')].map((r) => ({ name: r.dataset.themeOption, checked: r.getAttribute('aria-checked'), tab: r.tabIndex }))`;
/**
 * Any theme surface standing outside the setup (and outside Settings, whose Appearance page is one by design): the removed
 * dialog was a modal dialog in a backdrop holding theme options, so a modal or a backdrop that names a theme, a theme
 * option and the dialog's own markers are each read. A modal that names no theme (the project setup's, say) is not one.
 */
const NO_THEME_DIALOG = `(() => {
  const outside = (e) => e.closest('.first-run') === null && e.closest('.settings') === null;
  const themed = (e) => outside(e) && /theme/i.test(e.textContent ?? '');
  return {
    modal: [...document.querySelectorAll('[role=dialog][aria-modal=true], [role=alertdialog]')].filter(themed).map((e) => String(e.className)),
    themeOptions: [...document.querySelectorAll('[data-theme-option], [role=radiogroup][aria-label=Theme]')].filter(outside).length,
    backdrop: [...document.querySelectorAll('.dialog-backdrop')].filter(themed).length,
    legacy: document.querySelector('[data-testid=theme-choice-dialog], .theme-choice, .theme-choice__backdrop') !== null,
  };
})()`;
/** @param {any} seen */
const noThemeDialog = (seen) => seen !== null && typeof seen === 'object' && seen.modal.length === 0 && seen.themeOptions === 0 && seen.backdrop === 0 && seen.legacy === false;
/**
 * The watch: every theme surface outside the setup (and outside Settings, whose Appearance page is one by design) that is
 * in the page when it is installed or is added to it afterwards, with the moment it was seen. Installed once per page.
 */
const WATCH_THEME_SURFACES = `(() => {
  if (Array.isArray(window.__themeSurfaces)) return true;
  const seen = window.__themeSurfaces = [];
  const surface = (el) => el instanceof Element && el.closest('.first-run') === null && el.closest('.settings') === null
    && (el.matches('[data-testid=theme-choice-dialog], .theme-choice, .theme-choice__backdrop, [data-theme-option], [role=radiogroup][aria-label=Theme]')
      || (el.matches('[role=dialog], [role=alertdialog], .dialog, .dialog-backdrop') && /theme/i.test(el.textContent ?? '')));
  const scan = (root) => { for (const el of [root, ...root.querySelectorAll('*')]) if (surface(el)) seen.push({ at: Math.round(performance.now()), what: String(el.className || el.tagName), text: (el.textContent ?? '').trim().slice(0, 80) }); };
  scan(document.documentElement);
  new MutationObserver((records) => { for (const r of records) for (const n of r.addedNodes) if (n instanceof Element) scan(n); }).observe(document.documentElement, { childList: true, subtree: true });
  return true;
})()`;
/** @param {any} d */
const watchThemeSurfaces = (d) => d.eval(WATCH_THEME_SURFACES).catch(() => false);
/**
 * No theme surface now, and none seen by the watch since it was installed. A page without the watch fails.
 * @param {any} d @returns {Promise<{ ok: boolean, detail: string }>}
 */
async function noThemeSurface(d) {
  const now = await d.eval(NO_THEME_DIALOG).catch(() => null);
  const sightings = await d.eval(`window.__themeSurfaces ?? null`).catch(() => null);
  return { ok: noThemeDialog(now) && Array.isArray(sightings) && sightings.length === 0, detail: JSON.stringify({ now, sightings }) };
}
/** @param {string} root @param {Record<string, unknown>} stored */
const seedPreferences = (root, stored) => {
  mkdirSync(join(root, 'preferences'), { recursive: true });
  writeFileSync(join(root, 'preferences', 'preferences.json'), `${JSON.stringify(stored, null, 2)}\n`, { flag: 'wx' });
};
const STEP = `document.querySelector('.first-run')?.dataset.step ?? null`;
const INERT = `document.querySelector('.app-shell')?.hasAttribute('inert') ?? null`;
/** @param {Started} started @returns {Record<string, unknown>} */
const prefs = (started) => { const f = join(started.preferences, 'preferences.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}; };
/** @param {Started} started */
const logOf = (started) => (existsSync(started.logFile) ? readFileSync(started.logFile, 'utf8') : '');

/** @param {string} name @param {string} root @param {Record<string, string>} extra */
async function launch(name, root, extra) {
  const started = await startApp({ root, extra, timeoutMs: 90_000 });
  const d = started.driver;
  await d.waitFor('.app-shell', { timeoutMs: 30_000 });
  await watchThemeSurfaces(d);
  return { name, started, d };
}
/** @param {{ name: string, started: Started }} run */
async function end({ name, started }) {
  const stopped = await stopApp(started, { screenshot: join(output, `${name}.png`) });
  const log = logOf(started);
  writeFileSync(join(output, `${name}.log`), log);
  if (stopped.overran) throw new Error(stopOverrunMessage(name, stopped, log));
  return log;
}

const profile = join(output, 'profile');
/** @param {string} name */
const projectFolder = (name) => { const folder = join(output, name); mkdirSync(join(folder, '.git'), { recursive: true }); writeFileSync(join(folder, 'README.md'), `# ${name}\n`); return folder; };
/** The checked row's name, from the rows `THEME_ROWS` reads. @param {any} rows */
const checkedOf = (rows) => (Array.isArray(rows) ? rows.filter((/** @type {any} */ r) => r.checked === 'true').map((/** @type {any} */ r) => r.name).join() : null);
const ON = { ROTARIS_CAPTURE_ONBOARDING: 'on', ROTARIS_CAPTURE_PROJECT_FOLDER: project };

// 1. first-launch
{
  const run = await launch('first-launch', profile, ON);
  const { d, started } = run;
  try {
    check('a first launch opens on the setup, at its project step', await d.eval(SETUP) === true && await d.eval(STEP) === 'project', `step ${await d.eval(STEP)}`);
    check('the shell beneath takes no focus while the setup stands', await d.eval(INERT) === true);
    check('the setup is a modal surface with its Skip control', await d.eval(`document.querySelector('.first-run[role=dialog][aria-modal=true] [data-action=skip-setup]') !== null`) === true);
    const read = await d.command({ kind: 'onboarding.read' });
    check('main reads the setup as owed and no project as chosen', read.ok && read.value.owed === true && read.value.project.chosen === false, JSON.stringify(read.value?.project));
    // The 650 ms of REQ-SHELL-011 and the 800 ms of the notice slot have both passed before the log is read.
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    const early = logOf(started);
    check('the deferred chooser is not scheduled (clause 4)', /is not scheduled: the setup asks for the project/.test(early) && !/offering the first-launch project chooser/.test(early));
    check('the no-provider notice is held back (clause 4)', /held back while the first-launch setup is owed/.test(early) && !/notice: No model provider is authenticated yet/.test(early));
    check('the state is stored as started before anything is chosen', prefs(started)['onboarding/state'] === 'started', JSON.stringify(prefs(started)['onboarding/state']));

    // Clause 7 (revision 3): the theme, in the project step.
    const rows = await d.eval(THEME_ROWS);
    check('the project step offers the themes as one radio group, the running default checked and the one Tab stop (clause 7)', Array.isArray(rows) && rows.length >= 3 && rows.filter((/** @type {any} */ r) => r.checked === 'true').map((/** @type {any} */ r) => r.name).join() === 'rotaris-dim' && rows.filter((/** @type {any} */ r) => r.tab === 0).map((/** @type {any} */ r) => r.name).join() === 'rotaris-dim' && await d.eval(THEME) === 'rotaris-dim', JSON.stringify(rows));
    check('nothing is stored for the theme before one is chosen', prefs(started)['appearance/theme'] === undefined, JSON.stringify(prefs(started)['appearance/theme']));
    /** @param {string} name */
    const appliedAndStored = (name) => until(async () => ({ worn: await d.eval(THEME), stored: prefs(started)['appearance/theme'], checked: checkedOf(await d.eval(THEME_ROWS)) }), (s) => s.worn === name && s.stored === name && s.checked === name, { timeoutMs: 5_000, what: `the window wearing and storing ${name}` }).then((s) => ({ ok: true, s }), (e) => ({ ok: false, s: String(e) }));
    // A press on the row already checked is an explicit choice too: it is stored though nothing on screen changes.
    await d.click('.first-run [data-theme-option=rotaris-dim]');
    const same = await appliedAndStored('rotaris-dim');
    check('a press on the checked row stores that theme (clause 7: an explicit choice of the running theme)', same.ok, JSON.stringify(same.s));
    await d.eval(`document.querySelector('.first-run [data-theme-option][aria-checked=true]')?.focus()`);
    // The driver sends an Electron accelerator key code: `Down`, which the page reads as `ArrowDown`.
    await d.chord('Down');
    const second = Array.isArray(rows) ? rows[1]?.name : undefined;
    const byKey = await appliedAndStored(String(second));
    check('an arrow key moves the group to the next theme, applied at once and stored (clause 7, REQ-SHELL-131)', byKey.ok && await d.eval(`document.activeElement?.dataset.themeOption ?? null`) === second, JSON.stringify(byKey.s));
    // Two presses sent back to back: the second moves from the focused row, not from the theme main has yet to apply.
    const third = Array.isArray(rows) ? rows[2]?.name : undefined;
    await d.eval(`document.querySelector('.first-run [data-theme-option=rotaris-dim]')?.focus()`);
    await Promise.all([d.chord('Down'), d.chord('Down')]);
    const twice = await appliedAndStored(String(third));
    check('two arrow keys in a row move two rows from the focused one, the last applied and stored', twice.ok && await d.eval(`document.activeElement?.dataset.themeOption ?? null`) === third, JSON.stringify(twice.s));
    // A refused write: the preference folder made read-only, so main's theme save fails and the step says so.
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      chmodSync(started.preferences, 0o555);
      /** @type {any} */
      let refused;
      try {
        await d.click('.first-run [data-theme-option=nocturne]');
        refused = await until(async () => ({ alert: await d.eval(`document.querySelector('.first-run__theme [role=alert]')?.textContent ?? null`), worn: await d.eval(THEME), checked: checkedOf(await d.eval(THEME_ROWS)), stored: prefs(started)['appearance/theme'] }), (s) => typeof s.alert === 'string' && s.alert !== '', { timeoutMs: 5_000, what: 'the refusal shown in the step' }).catch((e) => String(e));
      } finally { chmodSync(started.preferences, 0o755); }
      check('a refused theme write is said in the step, and the window keeps the theme it wore (clause 7)', typeof refused === 'object' && refused.worn === third && refused.checked === third && refused.stored === third, JSON.stringify(refused));
    } else check('a refused theme write is said in the step (not measurable as root or on Windows: a read-only folder does not refuse)', true, 'skipped on this host');
    await d.click('.first-run [data-theme-option=dusk-light]');
    const byPress = await appliedAndStored('dusk-light');
    check('a press chooses a theme: the window changes at once and the choice is stored at that moment', byPress.ok, JSON.stringify(byPress.s));
    check('choosing a theme leaves the setup at its project step', await d.eval(STEP) === 'project' && await d.eval(SETUP) === true, `step ${await d.eval(STEP)}`);

    // The minimum window (REQ-SHELL-022): the step's act stays in view and every theme row can be reached.
    const resized = await d.resize(1000, 680).then(() => true, (e) => String(e));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const small = await d.eval(`(() => {
      const shown = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && (hit === el || el.contains(hit)); };
      const act = document.querySelector('.first-run [data-action=choose-folder]');
      const actShown = shown(act);
      const a = document.querySelector('.first-run');
      const sideways = a.scrollWidth > a.clientWidth || document.documentElement.scrollWidth > innerWidth;
      const reached = [...document.querySelectorAll('.first-run [data-theme-option]')].map((row) => { row.scrollIntoView({ block: 'nearest' }); return shown(row); });
      return { size: [innerWidth, innerHeight], actShown, sideways, reached };
    })()`);
    await d.screenshot(join(output, 'first-launch-theme-minimum.png')).catch(() => undefined);
    check('at the minimum window the project step does not scroll sideways, its act is in view and every theme row can be reached', resized === true && small.sideways === false && small.actShown === true && small.reached.length >= 3 && small.reached.every(Boolean), JSON.stringify({ resized, small }));

    await d.click('[data-action=choose-folder]');
    const step = await until(() => d.eval(STEP).catch(() => null), (s) => s === 'model', { timeoutMs: 30_000, what: 'the replacement window opening on the model step' }).then(() => 'model', (e) => String(e));
    check('choosing a folder replaces the window, and the replacement opens on the model step', step === 'model', step);
    await watchThemeSurfaces(d);
    check('the replacement window opens in the theme chosen in the project step (clause 7)', await d.eval(THEME) === 'dusk-light', String(await d.eval(THEME)));
    check('the model step carries no theme group', await d.eval(`document.querySelectorAll('.first-run [data-theme-option]').length`) === 0);
    const stored = prefs(started);
    check('the chosen folder is remembered', typeof stored['workspace/lastOpened'] === 'string' && stored['workspace/lastOpened'].endsWith('atlas-billing'), String(stored['workspace/lastOpened']));
    const radios = await d.eval(`[...document.querySelectorAll('.first-run [role=radiogroup] [role=radio]')].map((r) => ({ id: r.dataset.choice, disabled: r.disabled, checked: r.getAttribute('aria-checked') }))`);
    check('the model step lists the catalogue as one radio group with one choice checked', Array.isArray(radios) && radios.length >= 3 && radios.filter((/** @type {any} */ r) => r.checked === 'true').length === 1, JSON.stringify(radios));
    // R-111: device-code and browser sign-in are carried by the step itself, so those entries are offered; nothing is pressed
    // that would reach a provider.
    check('a provider that signs in by its own flow is offered beside the key providers', radios.some((/** @type {any} */ r) => r.id === 'copilot' && !r.disabled) && radios.some((/** @type {any} */ r) => r.id === 'codex' && !r.disabled) && radios.some((/** @type {any} */ r) => r.id === 'openai-compatible' && !r.disabled), JSON.stringify(radios));
    await d.click('.first-run [data-choice=copilot]');
    const flow = await d.eval(`({ flow: document.querySelector('.first-run [data-sign-in=flow]') !== null, key: document.querySelector('#first-run-key') !== null, connect: document.querySelector('.first-run [data-action=connect]')?.disabled === false })`);
    check('choosing it shows its sign-in in place: no key field, and Connect enabled', flow.flow === true && flow.key === false && flow.connect === true, JSON.stringify(flow));
    await d.click('.first-run [data-choice=openai-compatible]');
    const fits = await d.eval(`(() => { const a = document.querySelector('.first-run'); return a.scrollWidth <= a.clientWidth && document.documentElement.scrollWidth <= innerWidth; })()`);
    check('the surface does not scroll sideways', fits === true);
  } finally { await end(run); }
}

// 2. resumed
{
  const run = await launch('resumed', profile, ON);
  const { d, started } = run;
  try {
    const step = await until(() => d.eval(STEP), (s) => s !== null, { timeoutMs: 20_000, what: 'the setup on the relaunch' }).catch(() => null);
    check('a relaunch of a setup that was begun opens the remembered project and resumes at the model step (clause 1)', step === 'model', `step ${step}`);
    const theme = await d.command({ kind: 'theme.get' });
    check('the theme chosen in the setup is worn after the restart (clause 7, REQ-SHELL-132)', await d.eval(THEME) === 'dusk-light' && theme.ok && theme.value.name === 'dusk-light', JSON.stringify({ worn: await d.eval(THEME), main: theme.value }));
    await d.click('[data-action=skip-setup]');
    const gone = await until(() => d.eval(SETUP), (shown) => shown === false, { timeoutMs: 10_000, what: 'the setup clearing' }).then(() => true, () => false);
    check('Skip setup clears the surface', gone);
    check('the shell takes focus again', await d.eval(INERT) === false);
    const state = await until(() => Promise.resolve(prefs(started)['onboarding/state']), (s) => s === 'done', { timeoutMs: 10_000, what: 'the stored state' }).catch(() => prefs(started)['onboarding/state']);
    check('the state is stored as done', state === 'done', String(state));
    const notice = await d.waitFor('.notice-slot', { timeoutMs: 10_000 }).then(() => until(() => d.eval(`document.querySelector('.notice-slot')?.textContent ?? ''`), (t) => /No model provider is authenticated yet/.test(t), { timeoutMs: 10_000, what: 'the no-provider notice' })).then(() => true, () => false);
    check('the no-provider notice is published once the setup ended with none (clause 4)', notice);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const after = await noThemeSurface(d);
    check('no theme dialog opens after Skip setup, not even for a moment (clause 7)', after.ok, after.detail);
  } finally { await end(run); }
}

// 3. ended
{
  const run = await launch('ended', profile, ON);
  try {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    check('a launch after the setup ended shows none', await run.d.eval(SETUP) === false);
    const none = await noThemeSurface(run.d);
    check('and no theme dialog either, the chosen theme still worn (clause 7)', none.ok && await run.d.eval(THEME) === 'dusk-light', `${none.detail} worn ${await run.d.eval(THEME)}`);
  } finally { await end(run); }
}

// 4. held-off
{
  const run = await launch('held-off', join(output, 'held-off-profile'), { ROTARIS_CAPTURE_PROJECT_FOLDER: '(cancel)' });
  try {
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    check('a proof launch holds the setup off', await run.d.eval(SETUP) === false);
    check('and is offered the deferred chooser as before', /offering the first-launch project chooser/.test(logOf(run.started)));
    const none = await noThemeSurface(run.d);
    check('a fresh profile that never begins the setup meets no theme dialog, not even for a moment (clause 7)', none.ok, none.detail);
  } finally { await end(run); }
}

// 5. no project (PD-WORKSPACE-011)
{
  const run = await launch('no-project', join(output, 'no-project-profile'), { ROTARIS_CAPTURE_ONBOARDING: 'on', ROTARIS_CAPTURE_PROJECT_FOLDER: '(cancel)' });
  const { d, started } = run;
  try {
    const before = await d.command({ kind: 'onboarding.read' });
    check('a first launch with no folder stands on the general workspace, not chosen (PD-WORKSPACE-011 clause 2)', before.ok && before.value.project.general === true && before.value.project.chosen === false, JSON.stringify(before.value?.project));
    await d.click('[data-action=no-project]');
    const step = await until(() => d.eval(STEP).catch(() => null), (s) => s === 'model', { timeoutMs: 20_000, what: 'the setup moving to the model step' }).then(() => 'model', (e) => String(e));
    check('"Continue without a project" is an answer to the project step: the setup goes on to the model step (clause 5)', step === 'model', step);
    const remembered = String(prefs(started)['workspace/lastOpened'] ?? '');
    check('and the general workspace is remembered, so the next launch offers no chooser (clause 3)', /[\\/]general-workspace$/.test(remembered), remembered);
    check('no folder chooser was shown for it', !/capture: project folder chooser/.test(logOf(started)));
    await d.click('[data-action=skip-setup]');
    await until(() => d.eval(SETUP), (shown) => shown === false, { timeoutMs: 10_000, what: 'the setup clearing' });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const none = await noThemeSurface(d);
    check('no theme dialog follows Skip setup without a project (clause 7)', none.ok, none.detail);
    const chip = await d.eval(`(() => { const c = document.querySelector('.title-bar__workspace'); return { text: c?.querySelector('.title-bar__workspace-path')?.textContent ?? null, general: c?.dataset.general ?? null, description: c?.getAttribute('aria-description') ?? '' }; })()`);
    check('the title-bar chip reads "No project" and keeps the absolute path in its description (clause 4)', chip.text === 'No project' && chip.general === '1' && /general-workspace/.test(chip.description), JSON.stringify(chip));
    // Main resolves the open's initialization once the setup has ended, and the chip can be read first: the Linux proof job
    // read the log 10 ms before the decision was written (2026-12-16). Wait for the decision, either way it went, then
    // judge it; a launch that never writes one fails below with what the log holds.
    const decided = /holds no Git repository, so .* waits for Initialize Project|initialization: running /;
    const reading = await until(() => logOf(started), (log) => typeof log === 'string' && decided.test(log), { timeoutMs: 10_000, what: 'the open\'s initialization decision' }).catch(() => null);
    const init = typeof reading === 'string' ? reading : logOf(started);
    check('the open starts no background setup in a folder without a Git repository (clause 6)', /holds no Git repository, so .* waits for Initialize Project/.test(init) && !/initialization: running /.test(init), (init.match(/initialization: .*/g) ?? []).slice(0, 4).join(' / '));
  } finally { await end(run); }
}

// 6. existing — a profile from before revision 3 whose setup ended and whose theme dialog was never answered.
{
  const root = join(output, 'existing-profile');
  const before = { 'onboarding/state': 'done', 'appearance/theme': 'nocturne', 'appearance/themeChosen': false, 'workspace/lastOpened': project };
  seedPreferences(root, before);
  const run = await launch('existing', root, ON);
  const { d, started } = run;
  try {
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    check('an existing profile whose setup ended is shown no setup', await d.eval(SETUP) === false);
    const none = await noThemeSurface(d);
    check('and no theme dialog, though appearance/themeChosen is false (clause 7)', none.ok, none.detail);
    check('it wears its stored theme', await d.eval(THEME) === 'nocturne', String(await d.eval(THEME)));
    const after = prefs(started);
    check('and nothing it held is rewritten', after['appearance/theme'] === 'nocturne' && after['appearance/themeChosen'] === false && after['onboarding/state'] === 'done', JSON.stringify({ theme: after['appearance/theme'], chosen: after['appearance/themeChosen'], state: after['onboarding/state'] }));
  } finally { await end(run); }
}

// 7. stored-theme — the setup is owed and a theme is already stored.
{
  const root = join(output, 'stored-theme-profile');
  seedPreferences(root, { 'appearance/theme': 'high-contrast' });
  const run = await launch('stored-theme', root, { ROTARIS_CAPTURE_ONBOARDING: 'on', ROTARIS_CAPTURE_PROJECT_FOLDER: '(cancel)' });
  const { d, started } = run;
  try {
    const step = await until(() => d.eval(STEP), (s) => s !== null, { timeoutMs: 20_000, what: 'the setup' }).catch(() => null);
    const rows = await d.eval(THEME_ROWS);
    check('the setup opens at its project step with the stored theme checked and worn (clause 7)', step === 'project' && Array.isArray(rows) && rows.filter((/** @type {any} */ r) => r.checked === 'true').map((/** @type {any} */ r) => r.name).join() === 'high-contrast' && await d.eval(THEME) === 'high-contrast', JSON.stringify({ step, rows, worn: await d.eval(THEME) }));
    await d.click('[data-action=skip-setup]');
    await until(() => d.eval(SETUP), (shown) => shown === false, { timeoutMs: 10_000, what: 'the setup clearing' });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const none = await noThemeSurface(d);
    check('Skip setup leaves the stored theme as it was and opens no theme dialog', prefs(started)['appearance/theme'] === 'high-contrast' && await d.eval(THEME) === 'high-contrast' && none.ok, JSON.stringify({ stored: prefs(started)['appearance/theme'], worn: await d.eval(THEME) }) + none.detail);
  } finally { await end(run); }
}

// 8. stale-theme — a stored name the registry no longer holds; Space, then (a second profile) Enter, on the checked row.
for (const [name, press] of /** @type {const} */ ([['stale-theme-space', 'Space'], ['stale-theme-enter', 'Enter']])) {
  const root = join(output, `${name}-profile`);
  seedPreferences(root, { 'appearance/theme': 'retired-theme' });
  const run = await launch(name, root, { ROTARIS_CAPTURE_ONBOARDING: 'on', ROTARIS_CAPTURE_PROJECT_FOLDER: '(cancel)' });
  const { d, started } = run;
  try {
    await until(() => d.eval(STEP), (s) => s === 'project', { timeoutMs: 20_000, what: 'the setup at its project step' }).catch(() => null);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const before = { checked: checkedOf(await d.eval(THEME_ROWS)), worn: await d.eval(THEME), stored: prefs(started)['appearance/theme'] };
    check(`${name}: a stored name the registry does not hold degrades to the default, checked and worn, and nothing is written without a choice (REQ-SHELL-128, clause 7)`, before.checked === 'rotaris-dim' && before.worn === 'rotaris-dim' && before.stored === 'retired-theme', JSON.stringify(before));
    await d.eval(`document.querySelector('.first-run [data-theme-option=rotaris-dim]')?.focus()`);
    // A full key press: keyDown, the character and keyUp, as a person's Space or Enter reaches a button.
    if (press === 'Space') await d.type(' '); else await d.type('', { enter: true });
    const stored = await until(() => Promise.resolve(prefs(started)['appearance/theme']), (v) => v === 'rotaris-dim', { timeoutMs: 5_000, what: 'the default stored' }).catch(() => prefs(started)['appearance/theme']);
    check(`${name}: ${press} on the checked default chooses it, and the default is stored in place of the retired name`, stored === 'rotaris-dim' && await d.eval(STEP) === 'project', `stored ${JSON.stringify(stored)}, step ${await d.eval(STEP)}`);
  } finally { await end(run); }
}

// 9. completed — the setup carried through to its end, against a loopback endpoint that lists one model.
{
  const catalog = createServer((req, res) => {
    const bearer = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    if (req.method === 'GET' && /\/models$/.test(req.url ?? '') && bearer !== '') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'stub-model' }] })); return; }
    res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: `not served: ${req.method} ${req.url}` } }));
  });
  await new Promise((resolve) => catalog.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = catalog.address();
  const base = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}/v1`;
  const folder = projectFolder('completed-project');
  const run = await launch('completed', join(output, 'completed-profile'), { ROTARIS_CAPTURE_ONBOARDING: 'on', ROTARIS_CAPTURE_PROJECT_FOLDER: folder });
  const { d, started } = run;
  try {
    await d.click('.first-run [data-theme-option=nocturne]');
    await until(() => Promise.resolve(prefs(started)['appearance/theme']), (v) => v === 'nocturne', { timeoutMs: 5_000, what: 'nocturne stored' }).catch(() => null);
    await d.click('[data-action=choose-folder]');
    await until(() => d.eval(STEP).catch(() => null), (s) => s === 'model', { timeoutMs: 30_000, what: 'the model step' });
    await watchThemeSurfaces(d);
    await d.click('.first-run [data-choice=openai-compatible]');
    await d.click('#first-run-label'); await d.type('Loopback');
    await d.eval(`(() => { const i = document.querySelector('#first-run-url'); i.focus(); i.select(); return true; })()`); await d.type(base);
    await d.click('#first-run-key'); await d.type('proof-key');
    await d.click('.first-run [data-action=connect]');
    const connected = await until(() => d.eval(`document.querySelector('.first-run [data-pane=model] [data-action=continue]') !== null`), (v) => v === true, { timeoutMs: 30_000, what: 'the provider connected' }).then(() => true, async (e) => `${e} — ${await d.eval(`document.querySelector('.first-run [role=alert]')?.textContent ?? ''`)}`);
    check('completed: a key for a loopback endpoint signs in from the model step', connected === true, String(connected));
    await d.click('.first-run [data-pane=model] [data-action=continue]');
    await until(() => d.eval(STEP), (s) => s === 'prompt', { timeoutMs: 10_000, what: 'the prompt step' });
    await d.click('[data-action=open-without-prompt]');
    const gone = await until(() => d.eval(SETUP), (shown) => shown === false, { timeoutMs: 15_000, what: 'the setup clearing' }).then(() => true, () => false);
    const state = await until(() => Promise.resolve(prefs(started)['onboarding/state']), (v) => v === 'done', { timeoutMs: 10_000, what: 'the stored state' }).catch(() => prefs(started)['onboarding/state']);
    check('completed: "Open Rotaris without a prompt" carries the setup through, and the state is done', gone && state === 'done' && /the first-launch setup ended, completed/.test(logOf(started)), `cleared ${gone}, state ${JSON.stringify(state)}`);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const none = await noThemeSurface(d);
    check('completed: no theme dialog follows the setup carried through, not even for a moment, and the theme chosen in it is worn (clause 7)', none.ok && await d.eval(THEME) === 'nocturne', `${none.detail} worn ${await d.eval(THEME)}`);
  } finally {
    await end(run);
    await new Promise((resolve) => catalog.close(() => resolve(undefined)));
  }
}

// 10. named — a fresh profile whose launch names its project: the setup never begins (clause 1), and no theme dialog opens.
{
  const folder = projectFolder('named-project');
  const started = await startApp({ root: join(output, 'named-profile'), workspace: folder, extra: { ROTARIS_CAPTURE_ONBOARDING: 'on' }, timeoutMs: 90_000 });
  const run = { name: 'named', started, d: started.driver };
  try {
    await run.d.waitFor('.app-shell', { timeoutMs: 30_000 });
    await watchThemeSurfaces(run.d);
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    const none = await noThemeSurface(run.d);
    check('named: a launch that names its project on a fresh profile begins no setup and opens no theme dialog (clauses 1 and 7)', await run.d.eval(SETUP) === false && none.ok && await run.d.eval(THEME) === 'rotaris-dim', `${none.detail} setup ${await run.d.eval(SETUP)}`);
  } finally { await end(run); }
}

writeFileSync(join(output, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(`\n${results.checks.length - failed} of ${results.checks.length} checks passed; evidence in ${output}`);
if (failed > 0) process.exit(1);
