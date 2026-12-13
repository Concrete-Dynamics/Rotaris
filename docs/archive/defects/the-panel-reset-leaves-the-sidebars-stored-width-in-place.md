## The panel reset leaves the sidebar's stored width in place

Noticed 2026-12-13 in the R-156 follow-up that checked PD-SHELL-022's closing sentence against the reset
PD-SHELL-021 built. "Reset panel sizes" (REQ-SHELL-070) writes the four views' declared default layouts and moves
the views already open, but `packages/ui/src/pane-defaults.ts` declared no layout for the sidebar and
`apps/desktop/src/renderer/main.tsx`'s `PANE_LAYOUT_KEYS` held no `panels/sidebar/state`: a sidebar the user dragged
to any width between 232 and 400 px stayed at that width after the press. The store kept it (PD-SHELL-022 clause 1),
so the reset's promise was false for the one divider of the three that frame the window, and it stayed false across
every relaunch.

## Specs

- `REQ-SHELL-070` (`docs/spec/12-desktop-shell-windows/02-title-bar.md`) says every registered divider in every
  view — including views not on screen — is at its declared default size afterwards. The sidebar's divider is a
  registered divider: it is built as the design system's `PaneDivider` (PD-SHELL-022 clause 3, REQ-SHELL-066 to
  REQ-SHELL-068), and its width is stored as a pane layout under REQ-SHELL-069's key `sidebar`
  (`panels/sidebar/state`, one pane: PD-SHELL-022 clause 1).
- `PD-SHELL-021` clause 4 writes "every registered view's declared default layout" to the pane-layout keys — a
  faithful reading of REQ-SHELL-070's "in every view", and the reason the sidebar, which belongs to no view, was
  left out. PD-SHELL-022 clause 3 and its cost paragraph assert that the reset covers these three dividers.
  Together they require the reset to write `panels/sidebar/state` too.

## Relevant files

- `packages/ui/src/pane-defaults.ts` — `DECLARED_PANE_LAYOUTS` and `declaredPaneLayouts()`, which declared and
  wrote the four views' layouts only; `PaneLayoutView`, typed to those four.
- `apps/desktop/src/renderer/main.tsx` — `PANE_LAYOUT_KEYS` (no `panels/sidebar/state`) and `onResetPanels`, the
  reset's caller, which moved the four in-memory view layouts and not the mounted sidebar's.
- `packages/ui/src/panel-widths.ts` — `SIDEBAR_WIDTH`, the sidebar's declared default, minimum and maximum.
- `packages/ui/src/AppShell.tsx` — the sidebar's `PaneDivider` and its one-pane layout writer.

## Outcome — repaired 2026-12-13 (the `fix-panel-reset-sidebar` lane, the R-156 follow-up)

`packages/ui/src/pane-defaults.ts` declares the sidebar's layout (`{ version: 1, panes: 1, sizes:
[SIDEBAR_WIDTH.defaultSize] }` — the constant the sidebar's own divider reads, never a transcribed 232) and
`declaredPaneLayouts()` writes it beside the others: always, with the Workspace's refused-read rule untouched, since
the sidebar carries no collapsed state. `apps/desktop/src/renderer/main.tsx` adds `sidebar: 'panels/sidebar/state'`
to `PANE_LAYOUT_KEYS` and moves the mounted sidebar with the other in-memory setters, so an open sidebar returns to
its declared width at once and the store holds it after a relaunch. `packages/ui/src/pane-defaults.test.ts` holds
the new figure (a case fails if it drifts from `SIDEBAR_WIDTH.defaultSize`), the new write list, and the refused-read
list with the sidebar in it; `apps/desktop/src/main/commands/shell.test.ts` already held each layout writer to
`PANE_LAYOUT_PANES` (one pane for the sidebar) and passes unchanged.

PD-SHELL-022 revision 2 (2026-12-13) states the truth in the directive: the reset is built (PD-SHELL-021 clause 4)
and these three are among the dividers it resets; its reach is recorded as an extension of REQ-SHELL-070, with the
back-pointer at that requirement.
