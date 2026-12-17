## Ten proofs red on the first CI run the theme dialog no longer blocks

Found 2026-12-17 in pull request #211's Linux proof job (CI run 49932435021, head `88d040a44`, base `0c31e76cb`): 58
proofs planned, 48 green, 10 red, in 6302 s. That pull request removes the first-launch theme dialog (PD-WORKSPACE-010
revision 3), which until then stood over every fresh profile's main window: of the 28 proofs pull request #208's run
49888303683 found red behind it, 22 are green here, `onboarding-proof` is 57 of 57, and `resilience-proof` fails one
scenario of its suite where it failed 23. The ten below reach what they measure for the first time in CI, and none of
their failures names the setup, the theme or a dialog. Each is its own investigation; this note records them, it does not
diagnose them. A red is a defect of the product until the harness is shown wrong.

- `artifacts-proof`: the continuation's handoff does not carry the edited artifact marked edited (PD-LIBRARY-003 (e)).
- `checkpoint-proof`: checkpoint 2 does not hold the edit to `NOTES.md`.
- `continuation-proof`, scenario `later-run`: no child continues the earlier background agent (`continuation_of` null).
- `mission-proof`: an expectation at `mission-proof.mjs:871` fails against a `delegation_strategy: swarm` workspace.
- `notice-proof`, scenario `project-init`: the background banner reads "Project setup did not finish: closed-project"
  within its 45 s wait, not the banner it waits for.
- `palette-proof`: 21 rows at the minimum size, not the registry's 20 (PD-SHELL-015).
- `plan-gate-proof`: the two roots did not call two different tools under their own names (one `read_file` call).
- `resilience-proof`, scenario `two-waits`: the relaunch called the root alone, not the root and a child.
- `sessions-proof`: the live delete was answered with an empty string.
- `theme-proof`: contrast below the 4.5:1 floor on `rotaris-dim` at every scale and on `nocturne` at 1×, the texts "→"
  (3.54:1, 4.20:1) and "No command" (4.14:1); OQ-56 keeps one `rotaris-dim` finding red by decision, which the next
  reading should tell apart from these.

## Specs

Per proof, the requirement or directive its failing assertion cites (above); none is established as violated by the
product rather than the harness until each is read.

## Relevant files

- `apps/desktop/scripts/{artifacts,checkpoint,continuation,mission,notice,palette,plan-gate,resilience,sessions,theme}-proof.mjs` — the ten.
- `packages/ui/src/HooksSettings.tsx`, `packages/ui/src/settings/InitGrid.tsx` — where "No command" is drawn.
- The run's evidence: the `proof-evidence` artifact of CI run 49932435021, `proofs-run/<id>.log` and `<id>/results.json`.
