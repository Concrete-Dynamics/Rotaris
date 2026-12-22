## The inspector links test leaves the shell store on the Library

`packages/ui/src/inspector-links.test.ts` opens the Library through the global `useShellState` store and never puts the
store back, so `activeView` stays `library` for every later file in the same shared worker. `packages/ui/src/ui.test.ts`
reads the store's starting view ("starts on the Workspace…") and fails with `expected 'library' to be 'workspace'`
whenever the scheduler runs it after that file in one worker; alone it passes. Found by a full `pnpm check` on
2026-12-23 while building PD-CONFIG-015 revision 2, whose change touches neither file; the second run's order decides
whether the gate is red.

## Specs

`.claude/rules/tests-and-proofs.md`: the product's unit suites share their workers, and anything else a file changes,
a module's state included, it puts back (`tools/vitest-config.test.ts`). REQ-SHELL-025 is what `ui.test.ts` checks.

## Relevant files

- `packages/ui/src/inspector-links.test.ts` — "a link deep-links to the Library…" calls `openLibrary` and leaves `activeView: 'library'`.
- `packages/ui/src/ui.test.ts` — "starts on the Workspace, switches to a known view…" asserts the store's starting view.
- `packages/ui/src/shell-state.ts` — the module-level `useShellState` store both files share.
