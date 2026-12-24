## The shell-state suite reads the view another test file left in the shared worker

`packages/ui/src/ui.test.ts`'s case "starts on the Workspace, switches to a known view, and treats an unknown identifier
as a silent no-op" expects a fresh `useShellState`, but the `shared` test project runs with `isolate: false`, so a worker
keeps the store between files. `packages/ui/src/inspector-links.test.ts` leaves `activeView` at `library`; where one worker
runs it first, the case reads `library` and fails. Seen on Linux on 2026-12-25 in two of six full
`pnpm check` runs of branch `feat-context-size` and in one of three of unchanged `main` (`e1f04567b`); the file passed
alone five times. Which files share a worker, and in what order, varies by run.

## Specs

None is violated: the product starts on the Workspace (REQ-SHELL-025). The test states a precondition it does not set.

## Relevant files

- `packages/ui/src/ui.test.ts` — the case (line 72).
- `packages/ui/src/inspector-links.test.ts` — sets the view and does not put it back.
- `vitest.config.ts` — the `shared` project, `isolate: false`.
