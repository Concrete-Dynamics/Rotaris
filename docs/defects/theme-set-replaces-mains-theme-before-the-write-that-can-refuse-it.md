## `theme.set` replaces main's theme before the write that can refuse it

Found 2026-12-16 by reading, while giving the first-launch setup's theme group (PD-WORKSPACE-010 clause 7, revision 3) a
refused write to measure. Not run: the proof host of that day refuses Electron's sandbox, and the measurement is owed to CI.

`theme.set` (`apps/desktop/src/main/commands/shell.ts`) calls `setTheme(req.name)`, which replaces the theme main holds,
and only then `preferences.writeThemeSync(theme.name)`. When the store refuses the write (a read-only preference folder,
a full disk), `writeThemeSync` throws, the handler fails as `command.failed`, and the renderer keeps the theme it wore and
says the choice failed (`windowTheme.change` returns the refusal). Main, though, already holds the refused theme: no window
is told, but `theme.get` answers it, `themeBackground()` paints with it, and the next window built — a replacement after a
chosen folder (REQ-SHELL-017), a second main window, a dialog — opens in it. So after one refused write the windows of one
process can disagree about the theme, and the stored value disagrees with what main hands out until the next launch.

## Specs

- **REQ-SHELL-131**: a theme choice is committed to the preference store at the moment it is made. A refused commit is
  then no choice, yet main acts on it.
- **REQ-SHELL-130**: applying a theme updates every live top-level window. Here a theme is half applied: held by main,
  painted on new windows, never sent to the live ones.

## Relevant files

- `apps/desktop/src/main/commands/shell.ts` — `theme.set`: `setTheme` before `writeThemeSync`.
- `packages/platform/src/preferences.ts` — `writeThemeSync`, which throws on a refused write.
- `apps/desktop/src/renderer/shell.ts` — `windowTheme.change`, which adopts only on success.
- `apps/desktop/scripts/onboarding-proof.mjs` — launch 1 refuses a write by a read-only preference folder and reads the
  renderer's side only.
