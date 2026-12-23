## ui.test.ts reads the startup view after another file in its worker opened the Library

`packages/ui/src/ui.test.ts` expects the shell state's first `activeView` to be `workspace`. `packages/ui/src/inspector-links.test.ts`
calls `openLibrary` on the same module-level store and leaves it there. The product's unit suites share their workers, so where the
second file runs before the first in one worker the expectation reads `library` and is red. Seen once on 2026-12-23 in a run of the
packages and the desktop's sources together ("expected 'library' to be 'workspace'"); the same files passed in the two runs after it.
Neither file nor the view's state was part of the change under test. Which file shares a worker with which is Vitest's choice.

## Specs

None. `.claude/rules/tests-and-proofs.md` asks a file to put back what it changes of a module's state, which `inspector-links.test.ts`
does not. Not repaired: found beside other work.

## Relevant files

- `packages/ui/src/inspector-links.test.ts` — the case that opens the Library and does not restore the view.
- `packages/ui/src/ui.test.ts` — "starts on the Workspace, switches to a known view, …", which itself leaves `git`.
