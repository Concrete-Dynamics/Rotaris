/**
 * A scratch profile's first-launch theme question, answered before the launch reads it.
 *
 * A proof's scratch profile is a first launch every time, and since `cbd3526d` (2026-11-24) a first launch draws the
 * theme dialog (the preference `appearance/themeChosen`, false by default) once no first-run setup is owed — which is
 * every proof launch, since `proofIsolationEnv` holds that setup off. The dialog is modal: it takes the keys a view chord
 * or a typed prompt sends and covers the point a click presses. The pull request's Linux proof job (2026-12-16) found
 * `config-proof`, `exit-trace-proof`, `init-proof`, `settings-proof`, `updater-proof` and `workspace-proof` red behind it,
 * as `git-proof` was the day before (`git-proof-fixture.test.ts`).
 *
 * The answer is written in the product's own preference store, as `package.mjs` and `git-proof` write it — no seam. Keys
 * a scenario stored there are kept, and a store that already holds the answer is left byte for byte as it is. A proof
 * that measures the first launch itself (`onboarding-proof`) does not call this.
 */
import { closeSync, ftruncateSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';

export const THEME_CHOSEN = 'appearance/themeChosen';

/**
 * Answer the theme question in the preference store at `preferences` (the directory a launch names as
 * `ROTARIS_PREFERENCES_ROOT`), and return its `preferences.json`.
 *
 * @param {string} preferences
 * @returns {string}
 */
export function answerThemeQuestion(preferences) {
  mkdirSync(preferences, { recursive: true });
  const file = join(preferences, 'preferences.json');
  const answer = { [THEME_CHOSEN]: true };
  // Create exclusively. For an existing profile, read and update the same open file before launching Electron.
  try {
    writeFileSync(file, `${JSON.stringify(answer, null, 2)}\n`, { flag: 'wx' });
    return file;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
  }
  let fd;
  try {
    fd = openSync(file, 'r+');
  } catch (error) {
    // A profile which already answered the question needs no write permission.
    const chosen = JSON.parse(readFileSync(file, 'utf8'))[THEME_CHOSEN];
    if (chosen === true || chosen === 'true') return file;
    throw error;
  }
  try {
    /** @type {Record<string, unknown>} */
    const stored = JSON.parse(readFileSync(fd, 'utf8'));
    if (stored[THEME_CHOSEN] === true || stored[THEME_CHOSEN] === 'true') return file;
    const bytes = Buffer.from(`${JSON.stringify({ ...stored, ...answer }, null, 2)}\n`);
    if (writeSync(fd, bytes, 0, bytes.length, 0) !== bytes.length) throw new Error('Incomplete proof preferences write');
    ftruncateSync(fd, bytes.length);
  } finally {
    closeSync(fd);
  }
  return file;
}
