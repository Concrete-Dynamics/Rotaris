// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
/**
 * The store-resolution proof — OQ-281 (ruled 2026-10-14 by the consortium under the owner's delegation, R-072) in the built
 * application: a place that holds no store (REQ-SESSION-202) is refused, said, and resolved in Settings › Project.
 *
 *   A. seed     — a scripted run records one session; Settings' backup writes the whole store to a file
 *                 (`ROTARIS_CAPTURE_BACKUP_TO`). The app quits, and the proof empties the store's place: `workspace.db` is
 *                 removed and the directory, `origin.txt` and `sessions/` are left — what a copy or a tidy that took the
 *                 database leaves.
 *   B. restore  — the next open is refused: the error notice "The session store for this workspace is not where it is kept"
 *                 carries "Open Project settings" (REQ-NOTIFY-044); `session.list` answers the same refusal, not an empty
 *                 list (REQ-SESSION-043), a start says nothing was started because the store could not be opened
 *                 (REQ-SESSION-089) and another workspace-scoped refusal (`config.read`) states the same condition; the
 *                 notice's action opens Settings at Project, where "Start a new session store…"
 *                 stands beside "Restore session store…". The restore is pressed (its first question answered Restore),
 *                 admitted though the window has no workspace identifier; the backup's session is then listed, the
 *                 refusal's notice is gone, the new-store action is withdrawn, and the found place is kept beside the store.
 *   C. new store — the place is emptied again; the notice's action is followed again; "Start a new session store…" is
 *                 pressed twice: the first question is answered Cancel (its default) and nothing moves; the second is
 *                 answered "Start a new store", and the listing then answers an empty store, the kept place exists with
 *                 what was found in it, and an info notice names it.
 *
 *   D. cut restore — OQ-266's reversal at the next open, which no other launch reaches (fin44): the proof leaves on disk what a
 *                 restore cut between its two renames leaves — the journal `<id>.restore-pending`, the store displaced to
 *                 `<id>.displaced-<stamp>`, the target name empty, the prepared copy at `<id>.restoring-1` — and launches. The
 *                 open puts the store back and raises one info notice naming the stamp, the sessions put back, that nothing
 *                 from the backup was applied, and where the prepared copy is kept; the journal is gone. Then the same cut
 *                 again with the prepared copy deleted by hand: the notice names no kept copy.
 *
 *   E. corrupt store — OQ-477 (ruled 2026-11-04 under R-072): the proof damages the store in its place (the header of each
 *                 b-tree page past the schema's, so SQLite's `quick_check` fails and the file still opens) and launches.
 *                 The open is refused as `workspace.store-corrupt`, its error notice carries "Open Project settings", and
 *                 Settings › Project offers "Set the damaged store aside and start a new one…" beside the restore. E1 restores
 *                 under it: the first question says the store failed its check, that its sessions could not be counted and,
 *                 under PD-SESSION-005 (OQ-542) in place of a count, that whether it holds lock records naming another machine
 *                 cannot be read and what such a record would mean; the backup's session is listed, and the damaged store is
 *                 kept beside its place byte for byte.
 *                 E2 damages that store again and sets it aside: Cancel (the default) moves nothing; confirmed, the question
 *                 is the ruling's third wording, the new store lists empty, and the damaged store is kept byte for byte where
 *                 the question said. Neither flow opens the damaged store: what is kept is the file as the proof left it.
 *
 * Every launch's first store is made beside its place and renamed in (OQ-281): no dot-prefixed sibling is left behind.
 *
 * Message boxes are answered by `ROTARIS_CAPTURE_ANSWERS` in order, which logs each box's title, message, detail, buttons
 * and default; the proof reads those lines to hold the dialogs to the ruling's words. Evidence under
 * `.proof/store-resolution-proof/`: `app/app.log`, the PNGs, `results.json`. `--skip-build` skips the build. Under Xvfb on
 * Linux (`xvfb-run -a -s "-screen 0 1600x1000x24"`).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildDesktop, electron, evidenceDirectory, findDatabases } from './lib/harness.mjs';
import { startApp, stopApp, until } from './lib/driver.mjs';
import { noticeNow, noticesNow, noticeTitled, pressNoticeAction } from './lib/notice-list.mjs';
import { answerThemeQuestion } from './lib/theme-answered.mjs';

const output = evidenceDirectory('store-resolution-proof');
rmSync(output, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
mkdirSync(output, { recursive: true });
if (!process.argv.includes('--skip-build')) buildDesktop(output);
if (!existsSync(electron)) throw new Error(`Electron executable is absent: ${electron}`);

const results = { checks: [] };
const save = () => writeFileSync(join(output, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
const fail = (message) => { save(); throw new Error(message); };
const check = (name, condition, detail) => {
  results.checks.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name} — ${detail}`);
  if (!condition) fail(`${name}: ${detail}`);
};

const root = join(output, 'app');
const workspace = join(output, 'workspace');
const backup = join(output, 'store-backup.tar');
mkdirSync(join(workspace, '.rotaris'), { recursive: true });
writeFileSync(join(workspace, 'README.md'), '# store-resolution proof workspace\n');
writeFileSync(join(workspace, '.rotaris', 'agents.yaml'), [
  '# scratch configuration written by the proof script',
  'models:', '  scripted: { provider: scripted, model_id: scripted }',
  'small_model: scripted', 'medium_model: scripted', 'large_model: scripted',
  'mcp_servers:', '  code_intelligence: { enabled: false }', '',
].join('\n'));
const local = join(root, 'local');
// Every launch is `startApp` on `root`, so all read its one store; the first-launch theme question is answered in it once,
// before the first: its modal would cover the notice's action and the Settings buttons pressed below
// (`lib/theme-answered.mjs`).
answerThemeQuestion(join(root, 'preferences'));
const MISSING_TITLE = 'The session store for this workspace is not where it is kept';
const logFile = join(root, 'app.log');
const logText = () => (existsSync(logFile) ? readFileSync(logFile, 'utf8') : '');
const boxLines = () => logText().split('\n').filter((l) => l.includes('capture: message box "'));

/** A launch that captures (so the message-box and dialog seams answer) and whose capture ends long after the proof quits it. */
const launch = (name, extra = {}) => startApp({
  root, workspace, timeoutMs: 90_000,
  extra: { ROTARIS_SCRIPT: 'answer', ROTARIS_CAPTURE_PNG: join(output, `${name}.capture.png`), ROTARIS_CAPTURE_AFTER_MS: '170000', ...extra },
});
const establishShown = (d) => d.eval(`[...document.querySelectorAll('.settings__action button')].some((b) => b.textContent.trim() === 'Start a new session store…')`);
const listing = (d) => d.command({ kind: 'session.list' });
const stop = async (launched, name) => {
  const stopped = await stopApp(launched, { screenshot: join(output, `${name}.png`) });
  if (stopped.overran) fail(`${name}: the launch had to be ended (${JSON.stringify(stopped.overran)})`);
};
/** The one store's place: `<workspaces>/<id>/`. Its database removed, everything else in it left as found. */
const emptyThePlace = () => {
  const dbs = findDatabases(local).filter((p) => !p.includes('.displaced-'));
  if (dbs.length !== 1) fail(`expected one live store below ${local}; found ${JSON.stringify(dbs)}`);
  const place = dirname(dbs[0]);
  for (const name of ['workspace.db', 'workspace.db-wal', 'workspace.db-shm']) rmSync(join(place, name), { force: true });
  return { place, left: readdirSync(place).sort() };
};
/** The notice's own action, pressed: Settings at Project, the place this condition is resolved (OQ-281). */
const followNotice = async (d, label) => {
  const n = await until(() => noticeNow(d, MISSING_TITLE), (v) => v?.title === MISSING_TITLE, { timeoutMs: 30_000, what: `the store-missing notice (${label})` });
  check(`${label}: the notice offers the project's settings`, n.action === 'Open Project settings', JSON.stringify(n));
  await pressNoticeAction(d, n);
  await d.waitFor('.app-shell[data-view="settings"]', { timeoutMs: 10_000 });
  const selected = await until(() => d.eval(`document.querySelector('.nav-list__item.is-selected')?.textContent ?? null`), (v) => v === 'Session store', { timeoutMs: 10_000, what: 'Settings at Project' });
  const offered = await until(() => establishShown(d), (v) => v === true, { timeoutMs: 10_000, what: '"Start a new session store…" offered' });
  return { notice: n, selected, offered };
};

// ── A. seed: one recorded session, and a backup of the whole store ──
{
  const launched = await launch('seed', { ROTARIS_CAPTURE_BACKUP_TO: backup });
  const d = launched.driver;
  await d.waitFor('.app-shell', { timeoutMs: 60_000 });
  await d.chord('Ctrl+1'); // Workspace is the first view since PD-SHELL-016 (2026-11-14); it was Ctrl+2
  await d.waitFor('.composer__input', { timeoutMs: 10_000 });
  await d.click('.composer__input');
  await d.type('record one session for the backup', { enter: true });
  const seeded = await until(() => listing(d), (r) => r?.ok === true && r.value.sessions.length === 1 && r.value.sessions[0].busy === false, { timeoutMs: 60_000, what: 'one session at rest' });
  const backedUp = await d.command({ kind: 'workspace.backup' });
  check('A: the seed run is recorded and the store backed up', seeded.ok && backedUp.ok && existsSync(backup), `${seeded.value.sessions.length} session(s); backup ${JSON.stringify(backedUp)}`);
  results.seed = { session: seeded.value.sessions[0].sessionId, status: seeded.value.sessions[0].status, backup: backedUp.value };
  await stop(launched, 'seed');
}
const firstEmptying = emptyThePlace();
results.firstEmptying = firstEmptying;
check('A: the place is left holding no store', !firstEmptying.left.includes('workspace.db') && firstEmptying.left.length > 0, `${firstEmptying.place} holds ${JSON.stringify(firstEmptying.left)}`);

// ── B. the refusal, the notice to Settings › Project, and the restore under it ──
{
  const before = boxLines().length;
  const launched = await launch('restore', { ROTARIS_CAPTURE_RESTORE_FROM: backup, ROTARIS_CAPTURE_ANSWERS: '1' });
  const d = launched.driver;
  await d.waitFor('.app-shell', { timeoutMs: 60_000 });
  const followed = await followNotice(d, 'restore');
  check('B: the refusal is raised as an error notice whose action opens Settings › Project', followed.notice.action === 'Open Project settings' && followed.selected === 'Session store', `${JSON.stringify(followed.notice)}; selected ${followed.selected}`);
  check('B: the notice says where it is resolved', /Restore a backup or start a new store from Settings › Project, or put the store back in that place and open the workspace again\.$/.test(followed.notice.detail ?? ''), JSON.stringify(followed.notice.detail));
  const refusedList = await listing(d);
  check('B: the listing answers the condition, not an empty list (REQ-SESSION-043)', refusedList.ok === false && refusedList.code === 'workspace.store-missing', JSON.stringify(refusedList));
  check('B: "Start a new session store…" is offered beside the restore while the place is empty', followed.offered === true, 'offered');
  // REQ-SESSION-089 / REQ-SESSION-202: a start says which store could not be opened and that nothing was started; every other
  // workspace-scoped refusal in the window states the held condition, never "open a workspace" (OQ-281).
  const start = await d.command({ kind: 'session.start', prompt: 'start while the store is missing' });
  check('B: a start is refused as the store that could not be opened, nothing started', start.ok === false && start.code === 'workspace.store-missing' && start.headline === 'Nothing was started: the session store for this workspace could not be opened' && (start.detail ?? '').includes('the store is not in it'), JSON.stringify(start));
  const config = await d.command({ kind: 'config.read' });
  check('B: another workspace-scoped refusal states the held condition', config.ok === false && config.code === 'workspace.store-missing' && config.headline === 'The session store for this workspace is not where it is kept', JSON.stringify(config));
  await d.screenshot(join(output, 'restore.settings-project.png'));
  await d.click('.settings__action button', { text: 'Restore session store…' });
  const restored = await until(() => listing(d), (r) => r?.ok === true && r.value.sessions.length === 1, { timeoutMs: 60_000, what: 'the backup\'s session listed' });
  check('B: the restore is admitted under the refusal and the backup\'s session is listed', restored.ok && restored.value.sessions.length === 1, `${restored.value.sessions.length} session(s)`);
  const boxes = boxLines().slice(before);
  check('B: the first question says what was found, with Cancel the default', boxes.length === 1 && boxes[0].includes('"Restore the session store"') && boxes[0].includes("The place for this workspace's session store exists and the store is not in it. Restoring moves what is in that place aside, keeps it, and puts the backup's 1 session there.") && boxes[0].includes('default 0'), boxes.join(' || '));
  const after = await until(() => noticesNow(d), (all) => noticeTitled(all, /^Restored /) !== null && noticeTitled(all, MISSING_TITLE) === null, { timeoutMs: 15_000, what: 'the refusal notice withdrawn' });
  check('B: the refusal\'s notice is marked resolved; the restore\'s names the kept place', after.some((n) => n.title === MISSING_TITLE && n.resolved) && noticeTitled(after, /What was in the place for this workspace's session store was kept at /) !== null, JSON.stringify(after));
  const withdrawn = await until(() => establishShown(d), (v) => v === false, { timeoutMs: 10_000, what: '"Start a new session store…" withdrawn' });
  check('B: the new-store action is withdrawn once the store is in place', withdrawn === false, 'withdrawn');
  const kept = readdirSync(dirname(firstEmptying.place)).filter((n) => n.includes('.displaced-'));
  check('B: what was in the place is kept beside the store', kept.length === 1 && readdirSync(join(dirname(firstEmptying.place), kept[0])).sort().join(',') === firstEmptying.left.join(','), `${JSON.stringify(kept)} holding ${kept.length ? JSON.stringify(readdirSync(join(dirname(firstEmptying.place), kept[0])).sort()) : '-'}`);
  results.restore = { notice: followed.notice, boxes, after, kept };
  await stop(launched, 'restore');
}

// ── C. empty again, then "Start a new session store…": Cancel first (nothing moves), then confirmed ──
const secondEmptying = emptyThePlace();
results.secondEmptying = secondEmptying;
{
  const before = boxLines().length;
  const workspacesRoot = dirname(secondEmptying.place);
  const asideBefore = readdirSync(workspacesRoot).filter((n) => n.includes('.displaced-')).sort();
  const launched = await launch('establish', { ROTARIS_CAPTURE_ANSWERS: '0,1' });
  const d = launched.driver;
  await d.waitFor('.app-shell', { timeoutMs: 60_000 });
  await followNotice(d, 'establish');
  const cancelled = await d.command({ kind: 'workspace.establishStore' });
  const asideAfterCancel = readdirSync(workspacesRoot).filter((n) => n.includes('.displaced-')).sort();
  check('C: Cancel, the default, moves nothing', cancelled.ok && cancelled.value.cancelled === true && JSON.stringify(asideAfterCancel) === JSON.stringify(asideBefore) && !existsSync(join(secondEmptying.place, 'workspace.db')), `${JSON.stringify(cancelled)}; aside ${JSON.stringify(asideAfterCancel)}`);
  await d.click('.settings__action button', { text: 'Start a new session store…' });
  const empty = await until(() => listing(d), (r) => r?.ok === true, { timeoutMs: 30_000, what: 'the new store listed' });
  check('C: the new store opens and lists empty', empty.ok && empty.value.sessions.length === 0, `${empty.value.sessions.length} session(s)`);
  const boxes = boxLines().slice(before);
  const box = (i) => boxes[i] ?? '';
  check('C: both questions are the ruling\'s, with Cancel the default', boxes.length === 2 && boxes.every((b) => b.includes('"Start a new session store"') && b.includes(`The place for this workspace's session store exists (${secondEmptying.place}) and the store is not in it.`) && b.includes('Starting a new store recovers nothing that may have been there.') && b.includes('buttons ["Cancel","Start a new store"] default 0')) && box(0).includes('→ answered 0') && box(1).includes('→ answered 1'), boxes.join(' || '));
  const keptNow = readdirSync(workspacesRoot).filter((n) => n.includes('.displaced-') && !asideBefore.includes(n));
  check('C: what was found is kept, whole, at the path the question named', keptNow.length === 1 && box(1).includes(`moved aside to ${join(workspacesRoot, keptNow[0])} and kept`) && readdirSync(join(workspacesRoot, keptNow[0])).sort().join(',') === secondEmptying.left.join(','), `${JSON.stringify(keptNow)}`);
  const notice = await until(() => noticeNow(d, 'A new session store was started'), (n) => n?.title === 'A new session store was started', { timeoutMs: 15_000, what: 'the new-store notice' });
  check('C: an info notice names the kept place', (notice.detail ?? '').includes(join(workspacesRoot, keptNow[0])), JSON.stringify(notice));
  check('C: the store is in its place again', existsSync(join(secondEmptying.place, 'workspace.db')), secondEmptying.place);
  results.establish = { cancelled, boxes, kept: keptNow, notice };
  await stop(launched, 'establish');
}
// ── D. a restore cut between its two renames, reversed by the next open (OQ-266): with the prepared copy, then without ──
for (const [name, withCopy] of [['cut-restore', true], ['cut-restore-no-copy', false]]) {
  const place = secondEmptying.place;
  const workspacesRoot = dirname(place);
  const id = place.slice(workspacesRoot.length + 1);
  const stamp = withCopy ? '2026-10-14T00-00-00-000Z' : '2026-10-14T00-00-01-000Z';
  const sessionsBefore = 0; // C left the new, empty store in its place
  for (const n of ['workspace.db-wal', 'workspace.db-shm']) rmSync(join(place, n), { force: true });
  writeFileSync(join(workspacesRoot, `${id}.restore-pending`), `${JSON.stringify({ stamp, stagingN: 1, targetExisted: true })}\n`);
  const displaced = join(workspacesRoot, `${id}.displaced-${stamp}`);
  renameSync(place, displaced);
  const staging = join(workspacesRoot, `${id}.restoring-1`);
  rmSync(staging, { recursive: true, force: true });
  if (withCopy) { mkdirSync(staging); writeFileSync(join(staging, 'origin.txt'), 'the prepared copy\n'); }
  const launched = await launch(name);
  const d = launched.driver;
  await d.waitFor('.app-shell', { timeoutMs: 60_000 });
  const headline = `The restore begun at ${stamp} did not finish`;
  const notice = await until(() => noticeNow(d, headline), (n) => n?.title === headline, { timeoutMs: 30_000, what: `the cut-restore notice (${name})` });
  const kept = ` The prepared copy is kept at ${staging}.`;
  const expected = `The sessions this workspace had here were put back, and nothing from the backup was applied. Restore again from Settings to apply it.${withCopy ? kept : ''}`;
  check(`D: ${name}: one info notice says the restore did not finish, what was put back, and ${withCopy ? 'where the prepared copy is kept' : 'names no copy that is gone'}`, notice.detail === expected, JSON.stringify(notice));
  const listed = await until(() => listing(d), (r) => r?.ok === true, { timeoutMs: 30_000, what: `the put-back store listed (${name})` });
  check(`D: ${name}: the displaced store is back in its place and lists as it did, the journal gone`, listed.ok && listed.value.sessions.length === sessionsBefore && existsSync(join(place, 'workspace.db')) && !existsSync(displaced) && !existsSync(join(workspacesRoot, `${id}.restore-pending`)), `${listed.value?.sessions.length} session(s); displaced ${existsSync(displaced)}`);
  results[name] = { notice, sessions: listed.value.sessions.length };
  await stop(launched, name);
  rmSync(staging, { recursive: true, force: true });
}
// ── E. a store that fails its integrity check, resolved by the restore (E1) and by setting it aside (E2) (OQ-477) ──
const CORRUPT_TITLE = 'The session store for this workspace failed its integrity check';
/**
 * The store in its place, damaged so that `quick_check` fails while the file still opens: the header of every b-tree page
 * after the first (the schema's, which the open reads) overwritten. The app quit cleanly, so no log holds those pages.
 */
const damageTheStore = () => {
  const dbs = findDatabases(local).filter((f) => !f.includes('.displaced-'));
  if (dbs.length !== 1) fail(`expected one live store below ${local}; found ${JSON.stringify(dbs)}`);
  const file = dbs[0];
  if (existsSync(`${file}-wal`) && readFileSync(`${file}-wal`).length > 0) fail(`a clean quit left a non-empty log beside ${file}`);
  const bytes = readFileSync(file);
  const raw = bytes.readUInt16BE(16);
  const pageSize = raw === 1 ? 65536 : raw;
  const pages = bytes.readUInt32BE(28);
  for (let n = 2; n <= pages; n++) bytes.fill(0xa5, (n - 1) * pageSize, (n - 1) * pageSize + 8);
  writeFileSync(file, bytes);
  const place = dirname(file);
  return { file, place, bytes: readFileSync(file), left: readdirSync(place).sort() };
};
const followCorruptNotice = async (d, label) => {
  const n = await until(() => noticeNow(d, CORRUPT_TITLE), (v) => v?.title === CORRUPT_TITLE, { timeoutMs: 30_000, what: `the store-corrupt notice (${label})` });
  check(`${label}: the notice offers the project's settings`, n.action === 'Open Project settings', JSON.stringify(n));
  await pressNoticeAction(d, n);
  await d.waitFor('.app-shell[data-view="settings"]', { timeoutMs: 10_000 });
  const selected = await until(() => d.eval(`document.querySelector('.nav-list__item.is-selected')?.textContent ?? null`), (v) => v === 'Session store', { timeoutMs: 10_000, what: 'Settings at Project' });
  const offered = await until(() => setAsideShown(d), (v) => v === true, { timeoutMs: 10_000, what: '"Set the damaged store aside and start a new one…" offered' });
  return { notice: n, selected, offered };
};
const setAsideShown = (d) => d.eval(`[...document.querySelectorAll('.settings__action button')].some((b) => b.textContent.trim() === 'Set the damaged store aside and start a new one…')`);
const keptBeside = (place, before) => readdirSync(dirname(place)).filter((n) => n.includes('.displaced-') && !before.includes(n));
{
  const damaged = damageTheStore();
  results.firstDamage = { file: damaged.file, left: damaged.left };
  const asideBefore = readdirSync(dirname(damaged.place)).filter((n) => n.includes('.displaced-'));
  const before = boxLines().length;
  const launched = await launch('corrupt-restore', { ROTARIS_CAPTURE_RESTORE_FROM: backup, ROTARIS_CAPTURE_ANSWERS: '1' });
  const d = launched.driver;
  await d.waitFor('.app-shell', { timeoutMs: 60_000 });
  const followed = await followCorruptNotice(d, 'restore');
  check('E1: the corrupt store is refused and raised as an error notice whose action opens Settings › Project', followed.notice.action === 'Open Project settings' && followed.selected === 'Session store', `${JSON.stringify(followed.notice)}; selected ${followed.selected}`);
  check('E1: the notice names the two remedies and the route by hand', /Restore a backup, or set the damaged store aside and start a new one, from Settings › Project/.test(followed.notice.detail ?? '') && /fails SQLite's integrity check: /.test(followed.notice.detail ?? ''), JSON.stringify(followed.notice.detail));
  const refusedList = await listing(d);
  check('E1: the listing answers the condition (REQ-SESSION-043)', refusedList.ok === false && refusedList.code === 'workspace.store-corrupt', JSON.stringify(refusedList));
  check('E1: "Set the damaged store aside and start a new one…" is offered beside the restore while it is held', followed.offered === true, 'offered');
  await d.screenshot(join(output, 'corrupt-restore.settings-project.png'));
  await d.click('.settings__action button', { text: 'Restore session store…' });
  const restored = await until(() => listing(d), (r) => r?.ok === true && r.value.sessions.length === 1, { timeoutMs: 60_000, what: 'the backup\'s session listed over the damaged store' });
  check('E1: the restore is admitted under the refusal and the backup\'s session is listed', restored.ok && restored.value.sessions.length === 1, `${restored.value.sessions.length} session(s)`);
  const boxes = boxLines().slice(before);
  // PD-SESSION-005 (ruled on OQ-542): in place of the foreign-lock clause's count, the one question says the lock records
  // cannot be read, what such a record would mean, and the risk.
  check('E1: the first question is the unreadable target\'s, with Cancel the default (PD-SESSION-005)', boxes.length === 1 && boxes[0].includes('"Restore the session store"') && boxes[0].includes('The session store this backup restores into failed its integrity check: ') && boxes[0].includes('How many sessions it holds cannot be read, and neither can whether it holds lock records naming another machine, or how many.') && boxes[0].includes('nothing on this machine writes under one, because this store was not handed to any run here') && boxes[0].includes('a run there may be writing to it now, and the restore replaces what it writes') && boxes[0].includes('default 0'), boxes.join(' || '));
  const kept = keptBeside(damaged.place, asideBefore);
  check('E1: the damaged store is kept beside its place, byte for byte, never opened', kept.length === 1 && readdirSync(join(dirname(damaged.place), kept[0])).sort().join(',') === damaged.left.join(',') && readFileSync(join(dirname(damaged.place), kept[0], 'workspace.db')).equals(damaged.bytes), `${JSON.stringify(kept)} holding ${kept.length ? JSON.stringify(readdirSync(join(dirname(damaged.place), kept[0])).sort()) : '-'}`);
  const after = await until(() => noticesNow(d), (all) => noticeTitled(all, /^Restored /) !== null && noticeTitled(all, CORRUPT_TITLE) === null, { timeoutMs: 15_000, what: 'the corrupt notice withdrawn' });
  check('E1: the refusal\'s notice is marked resolved; the restore\'s names the damaged store kept', after.some((n) => n.title === CORRUPT_TITLE && n.resolved) && noticeTitled(after, /The damaged store was kept, unchanged, at /) !== null, JSON.stringify(after));
  const withdrawn = await until(() => setAsideShown(d), (v) => v === false, { timeoutMs: 10_000, what: 'the set-aside action withdrawn' });
  check('E1: the set-aside action is withdrawn once a store opens', withdrawn === false, 'withdrawn');
  results.corruptRestore = { notice: followed.notice, boxes, after, kept };
  await stop(launched, 'corrupt-restore');
}
{
  const damaged = damageTheStore();
  results.secondDamage = { file: damaged.file, left: damaged.left };
  const workspacesRoot = dirname(damaged.place);
  const asideBefore = readdirSync(workspacesRoot).filter((n) => n.includes('.displaced-'));
  const before = boxLines().length;
  const launched = await launch('corrupt-set-aside', { ROTARIS_CAPTURE_ANSWERS: '0,1' });
  const d = launched.driver;
  await d.waitFor('.app-shell', { timeoutMs: 60_000 });
  await followCorruptNotice(d, 'set-aside');
  const cancelled = await d.command({ kind: 'workspace.establishStore' });
  const asideAfterCancel = readdirSync(workspacesRoot).filter((n) => n.includes('.displaced-'));
  check('E2: Cancel, the default, moves nothing and leaves the damaged store as it was', cancelled.ok && cancelled.value.cancelled === true && JSON.stringify(asideAfterCancel.sort()) === JSON.stringify(asideBefore.sort()) && readFileSync(damaged.file).equals(damaged.bytes), `${JSON.stringify(cancelled)}`);
  await d.click('.settings__action button', { text: 'Set the damaged store aside and start a new one…' });
  const empty = await until(() => listing(d), (r) => r?.ok === true, { timeoutMs: 30_000, what: 'the new store listed' });
  check('E2: the new store opens and lists empty', empty.ok && empty.value.sessions.length === 0, `${empty.value.sessions.length} session(s)`);
  const boxes = boxLines().slice(before);
  const box = (i) => boxes[i] ?? '';
  check('E2: both questions are the ruling\'s third wording, with Cancel the default', boxes.length === 2 && boxes.every((b) => b.includes('"Set the damaged store aside and start a new one"') && b.includes(`The session store for this workspace (${damaged.place}) failed its integrity check: `) && b.includes('How many sessions it holds cannot be read. Starting a new store recovers nothing: every session in the damaged store will no longer be listed, and this machine holds no other copy of them.') && b.includes('restoring it instead returns the sessions it holds') && b.includes('buttons ["Cancel","Set aside and start a new store"] default 0')) && box(0).includes('→ answered 0') && box(1).includes('→ answered 1'), boxes.join(' || '));
  const keptNow = keptBeside(damaged.place, asideBefore);
  check('E2: the damaged store is kept, whole and byte for byte, at the path the question named', keptNow.length === 1 && box(1).includes(`moved aside to ${join(workspacesRoot, keptNow[0])}, unchanged, and kept`) && readdirSync(join(workspacesRoot, keptNow[0])).sort().join(',') === damaged.left.join(',') && readFileSync(join(workspacesRoot, keptNow[0], 'workspace.db')).equals(damaged.bytes), JSON.stringify(keptNow));
  const notice = await until(() => noticeNow(d, 'A new session store was started'), (n) => n?.title === 'A new session store was started', { timeoutMs: 15_000, what: 'the new-store notice' });
  check('E2: an info notice names the damaged store kept', (notice.detail ?? '').startsWith(`The damaged store was moved aside, unchanged, and kept at ${join(workspacesRoot, keptNow[0])}.`), JSON.stringify(notice));
  results.corruptSetAside = { cancelled, boxes, kept: keptNow, notice };
  await stop(launched, 'corrupt-set-aside');
}
{
  const workspacesRoot = dirname(secondEmptying.place);
  // The sibling is `.<32 hex>` since 2026-10-15 and was `.<identifier>.new` before (layout.ts, `firstStoreSibling`).
  const siblings = readdirSync(workspacesRoot).filter((n) => /^\.[0-9a-f]{32}$/.test(n) || (n.startsWith('.') && n.endsWith('.new')));
  check('every first store was renamed into place: no sibling left beside it', siblings.length === 0, JSON.stringify(readdirSync(workspacesRoot)));
}
save();
console.log(`\nstore-resolution-proof PASSED — ${results.checks.length} checks; evidence under ${output}`);
