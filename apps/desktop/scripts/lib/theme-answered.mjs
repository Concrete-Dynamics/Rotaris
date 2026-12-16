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
 * Seed a new scratch store once, including any scenario-specific keys. Reopening the profile never touches
 * its preferences. Onboarding measures the actual first launch and does not call this helper.
 *
 * Since 2026-12-16 the dialog is gone: the theme is chosen in the first-launch setup (PD-WORKSPACE-010 clause 7, revision
 * 3), which every proof launch holds off, and `appearance/themeChosen` is neither read nor written. The seeded key is
 * therefore inert; what still matters here is the one-time seeding of the scenario's own keys.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const THEME_CHOSEN = 'appearance/themeChosen';

/**
 * @param {string} preferences The new profile's ROTARIS_PREFERENCES_ROOT.
 * @param {Record<string, unknown>} [initial] Other preferences supplied by the scenario.
 */
export function answerThemeQuestion(preferences, initial = {}) {
  mkdirSync(preferences, { recursive: true });
  const file = join(preferences, 'preferences.json');
  const stored = { ...initial, [THEME_CHOSEN]: true };
  writeFileSync(file, `${JSON.stringify(stored, null, 2)}\n`, { flag: 'wx' });
  return file;
}
