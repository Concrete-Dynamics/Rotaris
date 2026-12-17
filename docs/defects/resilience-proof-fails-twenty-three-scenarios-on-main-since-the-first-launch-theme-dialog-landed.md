## `resilience-proof` fails twenty-three scenarios on `main`

`pnpm resilience-proof`, alone, on `origin/main` at `0febcaa1` built in a clean worktree on a developer's Ubuntu host
(2026-11-25, under `xvfb-run`): 23 scenarios fail and none passes. Three shapes: five scenarios and `transient` "overran
its 180000 ms bound"; eleven say "the composer holding focus did not hold within 15000 ms; last seen false"; five say
"Cannot read properties of undefined (reading 'session_id')"; `switch-back` completed one iteration where two are asked.
A branch rebased onto that head fails the same 23 with the same messages. On `af3906d1`, the day before, the suite had
one red beside other suites (`switch-over-override`). What moved between the two heads was not bisected; the commits
between them include the first-launch theme dialog (`cbd3526d`), which would explain a composer that never holds focus,
and that is a guess.

## Specs

None established. The proof's own record is `docs/proofs/`; a red there is a defect of the product until the harness is
shown wrong.

## Relevant files

- `apps/desktop/scripts/resilience-proof.mjs` — the suite, and the composer-focus wait its driven scenarios begin with.
- `apps/desktop/src/renderer/` — whatever a launch shows before the composer since `cbd3526d`.

## Since 2026-12-16

The dialog this note guesses at no longer exists: `PD-WORKSPACE-010` revision 3
([RQ-20261216-82W3NY](../product/request-records/rq-20261216-82w3ny.md)) moved the theme choice into the first-launch
setup, which a proof launch holds off, and removed the dialog. `resilience-proof` was not run against that change, so the
guess is neither confirmed nor refuted; its next run is the test of it, and a green one repairs this note.

Measured 2026-12-17 on pull request #211 (CI run 49932435021, head `88d040a44`, sandboxed Linux runner): with the dialog
removed, `resilience-proof` failed one scenario (`two-waits`: the relaunch called the root alone, not the root and a
child) where it failed 23. The guess holds for the 22 others; the one left is recorded in
[`ten-proofs-red-on-the-first-ci-run-the-theme-dialog-no-longer-blocks.md`](ten-proofs-red-on-the-first-ci-run-the-theme-dialog-no-longer-blocks.md),
and this note stays open until a green run repairs it.
