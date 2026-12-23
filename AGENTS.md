# Rotaris — product development

These rules bind every agent and harness; keep one copy here, not a second `CLAUDE.md`. Since 2026-12-15 (the owner)
Rotaris is developed as a product: reconstructing the earlier implementation is no longer the goal. Source
protection, provenance evidence, history and the implementation conditions did not end.

## Protected sources — a hard boundary

Do **not** read, clone, fetch, search, restore or quote from any of the following, for any reason:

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

## Inputs

- `docs/product/` — product directives (`PD-<DOMAIN>-<NNN>`), which **govern over** the requirements they name
- `docs/spec/` — behavioral requirements (`REQ-<DOMAIN>-<NNN>`), never edited in place
- `docs/architecture/` — architecture, ADRs and implementation conditions
- public library and platform documentation, and the approved Claude Design UX reference for visual design
- sanitized black-box conformance feedback (observable differences only)

## Before editing

- Read [the workflow](docs/clean-room/agent-workflow.md) and the primary checkout's `.scratchpad.md` if present.
  Work on a temporary branch in its own worktree (`pnpm worktree:new <topic>`). Only a trivial reversible
  single-file documentation edit may use a clean primary checkout. Never stash across worktrees.
- [What a change needs](docs/clean-room/agent-workflow.md#what-a-change-needs): tooling, CI, docs or a refactor
  carries its change and tests, with no request, first-execution or reconciliation entry.
- If the request changes product behavior, [record and classify it](docs/product/README.md) before code.
  Use `pnpm spec request new`, not the historical table. A directive overrides only the identifiers it names;
  preserve derived text, add the back-pointer and cite the governing PD in code, tests and commits (otherwise REQ).
  `pnpm spec show <id>` locates the sources; citations are not proof. Do not invent behavior.
- Raise unresolved questions in [open questions](docs/architecture/open-questions.md). Only the orchestrator can
  convene the R-072 consortium (two independent advocates, one ruling agent). Escalations and personally decided
  clauses stay with the owner. A defect found by building requires an amendment and a first-execution row.
- Use [the glossary](CONTEXT-MAP.md), [module map](docs/module-map.md) and [architecture router](docs/architecture/views/README.md).
  Consult the relevant view before editing. When what it describes changes, update it, its reconciliation date and
  log entry in the same commit; an unchanged view gets neither. Update the module map only if ownership or a named
  entry point changes.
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

1. Use `pnpm check:fast` or `pnpm vitest run <path>` while editing.
   [`pnpm verify:plan --base=origin/main`](.agents/skills/verify-plan/SKILL.md) names the gate, affected suites and
   views. An unmapped path or shared seam is never "no proofs": the remote proofs job reads the same plan strictly
   and fails while it asks for review.
2. Run `pnpm check` before committing (orchestrated builds: on each exact integration head). No proof suite is a
   local step: `pnpm proofs:run --smoke`, a scenario or `--plan` is optional diagnosis, never merge evidence.
   Bound every launch and stop the whole group.
3. `pnpm worktree:land` rebases onto `origin/main` and runs the full gate on that exact head; it runs no proof suite
   and never pushes. Publish only when authorized, as a PR to protected `main`. Unless the owner says
   otherwise, each feature has standing authorization to publish its verified branch and open or update its PR.
4. CI judges the PR's test merge (base B, head H, tree T): `gate (pnpm check)` on Windows and
   `proofs (affected suites, linux-x86_64)` with every planned [suite](docs/proofs/README.md). A planned
   `linux-acceptance-proof` also needs a manual dispatch whose `package (linux-x86_64, development)` ran at H with
   tree T. `pnpm worktree:land --pr <n>` reads that evidence for the current test merge; missing, pending or red
   evidence blocks. Treat red as a product defect until shown otherwise. Platform, paid and manual checks are
   explicit PR items a person judges, never a model.
5. The owner or an agent may merge a PR by rebase only when all required checks are green
   and required reviews and manual checks have passed. Never push directly to `main`, force blindly or create a merge commit.
   Reverify a changed head or base. `orchestrated-build` stops at `awaiting-pr` with independent review:
   `render --runs` must confirm the merged PR before dependent work or acceptance. A draft is not a landing.
   Respect the owner's publication and review instructions.
6. Record a first execution that found a defect or disproved a reason in its decision and
   [register](docs/architecture/first-executions.md), keeping the old reason; one that found nothing needs no row.
   Evaluate every feature for [inbound MCP](packages/contracts/src/inbound-ledger.ts) (R-135); exposing new
   behavior needs the owner's directive and tests.
7. Record incidental defects immediately per [defect schema](docs/defects/README.md); recording is not authority
   to fix. Move repaired notes to `docs/archive/defects/`. Keep records within 500 lines and 32 KiB; split at
   [the document budget](docs/README.md). Use [the four-line handoff](docs/clean-room/agent-workflow.md#the-handoff--one-shape-for-every-closing-report).

## The live run — `pnpm live-run`

### When to run it

Read [the live-run manual](docs/proofs/live-run.md) before changing or running it. After a major feature lands,
use a throwaway workspace for a real-provider smoke test. Never automate `live-run` or `slice-proof` in gates,
hooks or CI. Only the registered self-hosted `katalyst` default marked `unmetered` has standing authorization
(R-068). Ask before any metered run and bound iterations explicitly. If a launch is refused, stop, record
the refusal and report it; never retry by another route. Use `run-autopsy` for post-run evidence.
