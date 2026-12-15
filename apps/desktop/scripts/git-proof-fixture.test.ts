/**
 * Two readings of git-proof's fixture that the pull request's Linux proof job found wrong on its first runs (2026-12-15),
 * held on the script's text so neither returns unseen:
 *
 * - a scratch profile is a first launch, and the first-launch theme question is a modal that takes the Git view's keys,
 *   even with onboarding off. The profile's preferences answer it (`appearance/themeChosen`) before the first launch, as
 *   `package.mjs` does — the product's own preference store, no seam;
 * - the `flow` scenario activates the focused node's control with a complete Return — keyDown, char and keyUp, the
 *   driver's `type('', { enter: true })` (`apps/desktop/src/main/driver.ts`) — because a key's down and up alone move
 *   focus on Tab but do not activate a native button under Linux Chromium.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dirname, '..', '..', '..');
const SCRIPT = readFileSync(join(REPO, 'apps', 'desktop', 'scripts', 'git-proof.mjs'), 'utf8');

describe('git-proof\'s fixture keeps the first launch out of the Git view\'s keys (PD-GIT-005\'s keyboard path)', () => {
  it('answers the first-launch theme question in the profile\'s preferences before the first launch', () => {
    const answered = SCRIPT.indexOf('\'appearance/themeChosen\': true');
    const firstScenario = SCRIPT.indexOf('await scenarios.run(');
    expect(answered).toBeGreaterThan(0);
    expect(answered).toBeLessThan(firstScenario);
    const line = SCRIPT.slice(SCRIPT.lastIndexOf('\n', answered), SCRIPT.indexOf('\n', answered));
    expect(line).toContain('writeFileSync(join(preferences, \'preferences.json\')');
    // Every launch, captured or driven, reads that same directory.
    expect(SCRIPT).toContain('const preferences = join(root, \'preferences\');');
  });

  it('activates the focused flow control with a complete Return, never a key\'s down and up alone', () => {
    const flow = SCRIPT.slice(SCRIPT.indexOf('await scenarios.run(\'flow\''));
    expect(flow).toContain('await d.chord(\'Tab\');');
    expect(flow).toContain('await d.type(\'\', { enter: true });');
    expect(flow).not.toMatch(/chord\('(?:Return|Enter)'\)/);
    expect(flow).not.toMatch(/ROTARIS_CAPTURE_KEYS:[^\n]*(?:Return|Enter)/);
  });
});
