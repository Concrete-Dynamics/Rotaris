---
name: verify-plan
description: 'Local verification planner: given a diff, print the required gate, the complete affected proof suites, and the architecture documents to consult. Use whenever deciding which proofs to run, after editing product code, before a commit, when the user asks what to verify, which proofs a change needs, or "run the whole suite a part touches". Unmapped paths require explicit review — never treat them as no proofs. Run pnpm verify:plan rather than reconstructing that list from script headers or the proof registry.'
argument-hint: '[--files paths | --base=ref]'
---

# Verification planner

AGENTS.md's rule is to **run the whole suite a part touches**, not the one script named after the file. Do not reconstruct that list yourself — not from forty script headers, and not from the proof registry. Run the planner and follow it.

```
pnpm verify:plan
pnpm verify:plan --files packages/engine/src/run/run.ts
pnpm verify:plan --base=origin/main --strict --json
```

Default input is the working tree, index and untracked files against the merge-base with `main` (`origin/main` if `main` is missing or behind it). Git failures are errors, not an empty plan. Flags after `--files` stay flags.

## What to do with the output

1. **Gate** — `pnpm check` before each commit. The narrow tests are the fastest loop while editing; they do not replace the gate.
2. **Proofs** — every listed suite is owed as the pull request's remote check: CI's `proofs (affected suites, linux-x86_64)` reads this plan strictly for the test merge and runs the complete suites; a review request or an unmapped path fails it until the plan resolves the path. A planned `linux-acceptance-proof` is owed by a manual dispatch's `package (linux-x86_64, development)` job, and a suite the remote checks cannot run (a platform, a host, a metered endpoint) is an explicit pull-request item a person judges. `pnpm worktree:land --pr <n>` reads that evidence (`docs/clean-room/agent-workflow.md`). Locally, `pnpm proofs:run --plan --base=origin/main`, `--smoke` and selected scenarios are optional diagnosis, never that evidence.
3. **Architecture** — read the named views before changing code; update them in the same commit when the change adds, removes or moves what they describe (`docs/architecture/views/README.md`).
4. **Review required** — stop guessing. An unmapped path, or a shared seam (contracts, run-host dispatch, design-system), is not "no proofs". Name the suites in writing before skipping any; a written reason never turns the remote proofs check green, which stays red until the plan itself resolves the path. A shared seam resolves only through a guard read on both sides of the diff: a workspace manifest's reviewed shape (`tools/verify-plan/manifest-guard.mjs`), or a seam whose base and file are, by Git object identity (mode and full blob id on each side), exactly a reviewed change recorded with its areas in `tools/verify-plan/seam-guard.mjs`; any other edit, and any move of the base, stays review until the change is recorded and reviewed again. `--strict` exits 2 when this section is present.
5. **Notes** — `live-run` and `slice-proof` are never automatic. Do not add them because a path looked related.
6. **Requirements this diff cites** — the identifiers the touched files newly cite and drop against the merge-base (`pnpm req-coverage --since`), and with `--drift` the drifted among all they cite: each new citation is a claim the diff's tests or proofs must carry, and a dropped live requirement marked "now cited nowhere" fails `pnpm lint`'s ratchet (`pnpm req-coverage --check`).

`tools/verify-plan/map.mjs` owns paths and views; `tools/proof-registry/registry.mjs` owns suite membership (`PLAN_GROUPS`) and manual exclusions. Keep both current when adding a proof.

This skill does not run the proofs. It decides which ones are owed.
