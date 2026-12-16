import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * PD-WORKSPACE-010 clause 7 (revision 3, RQ-20261216-82W3NY): the first-launch theme is chosen in the setup's project
 * step, and no theme dialog opens by itself — not after the setup is carried through, not on Skip setup, not at a later
 * launch, not at a launch that never begins the setup. Until 2026-12-16 the root drew a `ThemeChoiceDialog` once no setup
 * was owed, the first time `appearance/themeChosen` was false, so every launch of a fresh profile without the setup met it.
 * The root runs under Electron with a preload no `node` test reaches, so what pins the wiring is its source;
 * `onboarding-proof` measures the built app.
 */
describe('the first-launch theme is chosen in the setup, and nothing opens after it (PD-WORKSPACE-010 clause 7)', () => {
  const main = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
  const ui = readFileSync(new URL('../../../../packages/ui/src/index.ts', import.meta.url), 'utf8');

  it('draws no theme dialog, and the UI package exports none', () => {
    expect(main).not.toMatch(/ThemeChoiceDialog|theme-choice/);
    expect(ui).not.toMatch(/ThemeChoiceDialog/);
  });

  it('neither reads nor writes the retired appearance/themeChosen preference', () => {
    expect(main).not.toContain('appearance/themeChosen');
    expect(main).not.toMatch(/themeChosen/);
  });

  it('hands the setup the registry, the running theme and the setter Settings uses', () => {
    const setup = main.slice(main.indexOf('<FirstRunSetup '), main.indexOf('/>', main.indexOf('<FirstRunSetup ')));
    expect(setup).toContain('themes={THEMES}');
    expect(setup).toContain('activeTheme={theme.name}');
    expect(setup).toContain('onTheme={changeTheme}');
    expect(main).toContain('const changeTheme = useCallback((name: ThemeName) => windowTheme.change(name), []);');
    expect(main).toMatch(/<Settings [^\n]*onTheme=\{changeTheme\}/);
  });
});
