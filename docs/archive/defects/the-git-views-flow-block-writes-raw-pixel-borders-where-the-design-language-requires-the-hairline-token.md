## The Git view's flow block writes raw pixel borders where the design language requires the hairline token

Noticed 2026-12-13 by rebasing `feat/ui-git` onto a `main` that carried the nine UI slices: `packages/ui/src/shell.css`'s
`PD-GIT-005` block (the worktree flow and its metrics band) declared `border: 1px solid var(--rt-border)` on
`.git-flow__node` and `.git-flow__tile` — two literal pixel values where the design language says to cite the token by
name — and the sibling test the Session store slice added reads exactly that stretch of the file, so the rebased head
went red in `packages/ui/src/settings/SessionStoreSettings.test.ts` alone.

## Specs

- `docs/design/README.md` §7 (the adopted design language): a surface cites the token by name, never a literal colour or
  pixel value. Every sibling block in `shell.css` writes `var(--rt-hairline-width)` for this border; the token exists
  and is the one the design system's own rules read.
- `packages/ui/src/settings/SessionStoreSettings.test.ts` ("appends the .store-ledger CSS block in shell.css using
  design tokens with zero raw px, pt, or ms literals") reads `shell.css` from the Session store block's marker to the
  end of the file, so every block appended after R-149's — this one included — is held to zero raw px/pt/ms literals.
  On the branch's base the test did not yet exist, so only the rebase onto `main` could see this.
- The block's own comment claims "Every value is the token itself"; the two borders contradicted it.

## Relevant files

- `packages/ui/src/shell.css` — the `PD-GIT-005` block: `.git-flow__node` and `.git-flow__tile`'s `border` shorthand.
- `packages/ui/src/settings/SessionStoreSettings.test.ts` — the assertion that caught it (`css.slice(start)` from the
  store-ledger marker to the end of the file).
- `packages/ui/src/GitView.tsx` — the surface the block draws; unchanged by the repair.

## Outcome — repaired 2026-12-13 (`feat/ui-git`'s landing, before its commit reached `main`)

Both shorthands write `var(--rt-hairline-width) solid var(--rt-border)`, the token every sibling block uses. The block
scans clean under the test's own pattern, `SessionStoreSettings.test.ts` passes, and the whole `packages/ui` suite is
green on the rebased head (112 files, 1,459 passed, 1 skipped), with the register checkers green beside it.
