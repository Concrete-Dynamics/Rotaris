## Twenty-eight proofs drive a fresh profile behind the first-launch theme dialog and never answer it

Found 2026-12-16 while reading pull request #208's first Linux proof run (CI run 49888303683, head `b7c9d3533`), the
first to plan the run, Tools, Composer and Driver suites: 15 proofs green, 28 red. The 28 red proofs all launch the built
application against a fresh scratch profile and drive its main window. Since `cbd3526d` (2026-11-24, "first-launch theme
dialog") a fresh profile opens the modal "Choose your theme" dialog over the shell. These 28 scripts never answer it,
so their presses, typing and Enter land on the dialog rather than on the window behind it.

The evidence, from that run's uploaded evidence (`proof-evidence`):

- `mode-reset-proof`, `slash-proof`: the capture seam names the cause itself — `"[data-testid="chip-mode"]
  [aria-haspopup="menu"]" is not under the pointer at 840,841 — "dialog-backdrop theme-choice__backdrop" is`.
- `composer-proof` (`draft.png`), `skills-proof` (`discover.png`) and `sandbox-proof` (`verdict.png`): the screenshot
  shows the theme dialog over the window. The failures are a pane layout never stored, a skills table never filled, and
  a run that never reported its confinement verdict.
- `sessions-proof`: a typed prompt and its Enter go to the dialog, and Enter closes it. The composer is left empty and
  no session is created (`session_id` undefined). `approvals-proof` fails the same way.
- `driver-proof` (the composer never holds focus), `persona-chip-proof` (no live run), `continuation-proof`,
  `resilience-proof` (23 scenarios with no run) and the rest of the 28 fail the same way: nothing they drive reaches
  the shell.

None of the 28 scripts answers the dialog. `answerThemeQuestion` (`lib/theme-answered.mjs`, `a8f43bb9e`/`63424209b`) is
used by `config-proof`, `exit-trace-proof`, `init-proof`, `settings-proof`, `updater-proof` and `workspace-proof`, and
`git-proof` seeds the choice itself. Those were the seven fixtures the proofs job found on its first run, which planned
only the Configuration and startup suite and the tooling smoke (`first-launch-fixtures.test.ts` says so in its header).

`main` carries the same 28 scripts and the same harness. Pull request #208 changes neither: its only changes under
`apps/desktop/scripts/` are the new `acp-proof.mjs` and one exemption in `lib/launch-sites.test.ts`. The run, Tools,
Composer and Driver suites had never run in CI before it planned them, so the defect stayed unseen. The green proofs
answer the dialog, measure the first launch itself (`onboarding-proof`), or never press anything in the main window
(`acp-proof` drives the bridges and the approval window; `attachments-`, `terminal-stream-`, `todo-`, `restore-kill-`
and `portable-proof`).

The 28: approvals, artifacts, chat-controls, checkpoint, code-intel, composer, compression, continuation, delegation,
dictation, driver, edits, fetch, injection, mcp, mode-reset, part-h, part-j, persona-chip, plan-gate, questions,
resilience, sandbox, sessions, skills, slash, store-resolution and tool-shapes (each `-proof`).

## Repair on #208, and what is still owed

At the owner's request (relayed 2026-12-16), each of the 28 now answers the dialog with `answerThemeQuestion`. The
answer is written in every profile the script launches, once, where the profile is created and before its first
launch, and never in a launch helper, because a relaunch would throw on the exclusive write. `code-intel-proof`'s call
is guarded by the file's existence, since `--keep` reopens the previous run's profile, as `settings-proof` never seeds a
reopened one. `first-launch-fixtures.test.ts` holds the 28 to it. It also holds every proof that launches the
application to one rule: it answers, or it is listed with its reason. The planner maps the helper to all 34 of its
consumers (`map.mjs`), and `plan.test.ts` pins that list to the scripts that import it.

The repair is measured by CI's next proofs run; this note moves to the archive once that run is green for the 28.
Still owed, listed as such in the fixture test: layout, library, mission, notice, overview, palette, requirements,
retrospective, rows, slice, terminal, theme, traceability, transcript and update-depth (each `-proof`). Each launches a
fresh profile and does not answer, and no CI run has planned any of them yet, so whether the dialog blocks each one is
unmeasured. `onboarding-proof` keeps the real first launch. `acp-proof` and `portable-proof` never press or type in the
main window, and both were green in CI.

## Specs

None contradicted by the product: the dialog is REQ-SHELL-128's first-launch theme choice, working as specified. The
defect is in the verification tooling. A proof is evidence, and a red is a defect of the product until the harness is
shown wrong (`AGENTS.md`). Here the harness is shown wrong: every one of these reds measures the dialog, not the
mechanism the proof is named for.

## Relevant files

- `apps/desktop/scripts/lib/theme-answered.mjs` — `answerThemeQuestion`, the answer the 28 scripts do not give.
- `apps/desktop/scripts/first-launch-fixtures.test.ts` — holds the seven repaired fixtures to it; it names no other proof.
- `apps/desktop/scripts/lib/driver.mjs` — `startApp`, the fresh-profile launch every one of the 28 makes.
- `apps/desktop/scripts/{approvals,artifacts,chat-controls,checkpoint,code-intel,composer,compression,continuation,delegation,dictation,driver,edits,fetch,injection,mcp,mode-reset,part-h,part-j,persona-chip,plan-gate,questions,resilience,sandbox,sessions,skills,slash,store-resolution,tool-shapes}-proof.mjs` — the 28 scripts.
- `packages/ui/src/ThemeChoiceDialog.tsx` — the dialog (`theme-choice__backdrop`), unchanged by pull request #208.
