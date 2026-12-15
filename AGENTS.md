# Rotaris-crw — clean-room rewrite

This repository is the **clean side** of a clean-room reimplementation. Everything here must be
traceable to approved behavioral specifications, approved architecture decisions, public technical
documentation, or approved design material.

These rules bind every agent. Keep one copy here, not a second `CLAUDE.md`.

## Hard boundary — applies to every agent and session working in this repository

Do **not** read, clone, fetch, search, or quote from any of the following, for any reason:

- `https://github.com/Concrete-Dynamics/Rotaris-legacy` (the reference, renamed 2026-10-21) and
  `https://github.com/theUpsider/Rotaris` (an earlier home of the same reference), or any mirror, fork, or
  package of either
- the reference commit `e7093dda` and its ancestors, wherever they appear
- `D:\Development\Apps\Rotaris-cleanroom-sealed\` (the sealed reference clone and raw analysis)
- any transcript, scratchpad, or report produced by an agent that read the above

`https://github.com/Concrete-Dynamics/Rotaris` is, since 2026-10-21, this repository itself, not the reference.

If a task seems to require one of those sources, it does not. Raise the gap as an open question
against the relevant requirement instead. Convenience, speed, and implementation difficulty are
never valid reasons to cross the boundary.

## Approved inputs

- `docs/product/` — product directives (`PD-<DOMAIN>-<NNN>`), which **govern over** the requirements they name
- `docs/spec/` — approved behavioral requirements (`REQ-<DOMAIN>-<NNN>`)
- `docs/architecture/` — architecture and Architecture Decision Records
- `docs/clean-room/` — process, reference record, zone policy, provenance
- public library and platform documentation
- the approved Claude Design UX reference for visual design
- sanitized black-box conformance feedback (observable differences only)

## Before editing

- Read [the workflow](docs/clean-room/agent-workflow.md) and the primary checkout's `.scratchpad.md` if present.
  Work on a temporary branch in its own worktree (`pnpm worktree:new <topic>`). Only a trivial reversible
  single-file documentation edit may use a clean primary checkout. Never stash across worktrees.
- If the request changes product behavior, [record and classify it](docs/product/README.md) before code.
  Use `pnpm spec request new`, not the historical table. A directive overrides only the identifiers it names;
  preserve derived text, add the back-pointer and cite the governing PD in code, tests and commits (otherwise REQ).
  `pnpm spec show <id>` locates the sources; citations are not proof. Do not invent behavior.
- Raise unresolved questions in [open questions](docs/architecture/open-questions.md). Only the orchestrator can
  convene the R-072 consortium (two independent advocates, one ruling agent). Escalations and personally decided
  clauses stay with the owner. A defect found by building requires an amendment and a first-execution row.
- Use [the glossary](CONTEXT-MAP.md), [module map](docs/module-map.md) and [architecture router](docs/architecture/views/README.md).
  Consult the relevant view before editing; update it and its reconciliation date in the same commit when facts change.
  Update the module map only if ownership or a named entry point changes.
- Respect [implementation conditions](docs/architecture/implementation-conditions.md). Do not waive conditions or
  claim completion without recording their results. Never produce a macOS release artifact before IC-3;
  Linux must meet ADR-0066. Do not start releases or owner hardware checks unasked.

## Agent harnesses — one set of files

Use `.agents/skills/<name>/SKILL.md` for the task; `.claude/skills/` contains pointers only.
Read the applicable scoped rules before editing if your harness does not load them:

| Rule | Scope |
|---|---|
| `.claude/rules/contracts-and-ipc.md` | contracts, desktop main and preload |
| `.claude/rules/engine-and-tools.md` | engine, agent-tools, hooks, config and run-host |
| `.claude/rules/store.md` | store, workspace backup and restore |
| `.claude/rules/tests-and-proofs.md` | tests, test support and desktop scripts |
| `.claude/rules/ui-surfaces.md` | ui, ui-core and renderer |
| `.claude/rules/README.md` | scoped rules themselves |

For UI use `design-ui` before `build-ui`, `debug-ui` for a bounded defect, `review-ui` for read-only critique
(at most three iterations). Before drawing run `pnpm mockup`: adopt [design craft](docs/design/README.md), not
screen structure (REQ-SHELL-023). Use named tokens and shared controls; verify rendered results with `pnpm app:drive`.

## Verification and handoff

1. Use `pnpm check:fast` or `pnpm vitest run <path>` while editing. `pnpm proofs:run --smoke` is feedback,
   not a gate. Run `pnpm verify:plan --base=origin/main`; resolve unmapped paths and shared seams explicitly
   in writing. Never interpret a review request as no proofs.
2. Run `pnpm check` before committing (orchestrated builds: on each exact integration head). Run **all**
   affected suites on the built app. Use `pnpm proofs:run --plan --base=origin/main`. `pnpm dev-time report --proofs`
   summarizes recorded attempts, not distinct regressions.
   Treat red as a product defect until shown otherwise. Use bounded launches and stop the whole group.
   [Proof registry](docs/proofs/README.md) · [verification planner](.agents/skills/verify-plan/SKILL.md).
3. `pnpm worktree:land` verifies the rebased branch for a PR; it never pushes. Use a reviewed PR for protected
   main, rebase for linear history, never force. Reverify changed heads. `orchestrated-build` also stops
   locally: `render --runs` must confirm the merged PR before dependent work or acceptance. A draft is not a landing.
   Respect the owner's publication and review instructions.
4. Record the first execution of a mechanism in its decision and [register](docs/architecture/first-executions.md),
   retaining disproved reasons. Evaluate every feature for [inbound MCP](packages/contracts/src/inbound-ledger.ts)
   (R-135); exposing new behavior needs the owner's directive and tests.
5. Record incidental defects immediately per [defect schema](docs/defects/README.md); recording is not authority
   to fix. Move repaired notes to `docs/archive/defects/`. Keep records within 500 lines and 32 KiB; split at
   [the document budget](docs/README.md). Use [the four-line handoff](docs/clean-room/agent-workflow.md#the-handoff--one-shape-for-every-closing-report).

## The live run — `pnpm live-run`

### When to run it

Read [the live-run manual](docs/proofs/live-run.md) before changing or running it. After a major feature lands,
use a throwaway workspace for a real-provider smoke test. Never automate `live-run` or `slice-proof` in gates,
hooks or CI. Only the registered self-hosted `katalyst` default marked `unmetered` has standing authorization
(R-068). Ask before any metered run and bound iterations explicitly. If a launch is refused, stop, record
the refusal and report it; never retry by another route. Use `run-autopsy` for post-run evidence.
