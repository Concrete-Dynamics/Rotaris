# Rotaris — product development

Rotaris is one Electron desktop application: a pnpm workspace of TypeScript packages (Node ≥ 24, React renderer,
SQLite session store, electron-vite, Vitest) over five composition roots in `apps/desktop/src/`. This file is the
repository's rules for every agent and harness; there is no `CLAUDE.md`. The steps are
[`docs/development/workflow.md`](docs/development/workflow.md).

The clean-room reconstruction ended as the development model on 2026-12-15 (the owner). Source protection, provenance
evidence and history did not end.

## Protected sources

Do **not** read, clone, fetch, search, restore or quote, for any reason:

- `https://github.com/Concrete-Dynamics/Rotaris-legacy` and `https://github.com/theUpsider/Rotaris`, or any mirror,
  fork or package of either
- the reference commit `e7093dda` and its ancestors, wherever they appear
- `D:\Development\Apps\Rotaris-cleanroom-sealed\` (the sealed reference clone and raw analysis)
- any transcript, scratchpad, or report produced by an agent that read the above

`https://github.com/Concrete-Dynamics/Rotaris` is this repository. If a task seems to need a protected source, it does
not: raise the gap as an open question. Convenience, speed and difficulty are never reasons to cross this line.
Provenance evidence and history are kept, never deleted or rewritten. Inputs are this repository, public library and
platform documentation, and approved product and design material.

## Authority

1. `docs/product/` — directives (`PD-<DOMAIN>-<NNN>`) govern over the requirements they name, per identifier.
2. `docs/spec/` — requirements (`REQ-<DOMAIN>-<NNN>`), never edited in place; a directive gives a requirement a
   back-pointer in the same change (`pnpm symbols` enforces the identifiers).
3. `docs/architecture/` — ADRs, views and the implementation conditions IC-1 to IC-8
   (`docs/architecture/implementation-conditions.md`); no condition is downgraded by the person doing the work.
4. `docs/design/` — the adopted design language: tokens by name, never a literal. Its information architecture is not
   adopted (structure: `docs/spec/`, `REQ-SHELL-023`). A drawn surface: `pnpm mockup` before, match after
   (`docs/design/README.md` §7; skills `design-ui`, `build-ui`, `debug-ui`, `review-ui`).

## Where things are

- [`docs/module-map.md`](docs/module-map.md) — packages, roots, entry files, tests.
- [`docs/architecture/views/README.md`](docs/architecture/views/README.md) — the view to read before an edit;
  `04-seams.md` for the common additions.
- [`CONTEXT-MAP.md`](CONTEXT-MAP.md) — the glossary; use its words, a missing word is an open question.
- [`docs/proofs/README.md`](docs/proofs/README.md) — which proof covers what.
- Skills: `.agents/skills/<name>/`; Claude Code reaches each through a one-line router in `.claude/skills/`. Copilot's
  agents in `.github/agents/` defer to this file.
- Path-scoped rules (Claude Code loads them by path; any other harness reads the rule before editing what it binds):

| Rule | Binds |
| --- | --- |
| `.claude/rules/contracts-and-ipc.md` | `packages/contracts/`, `apps/desktop/src/{main,preload}/` |
| `.claude/rules/engine-and-tools.md` | `packages/{engine,agent-tools,hooks,config}/`, `apps/desktop/src/run-host/` |
| `.claude/rules/store.md` | `packages/store/`, `packages/workspace/src/{backup,restore}.ts` |
| `.claude/rules/tests-and-proofs.md` | every `*.test.ts` and `*.test-support.ts`, `apps/desktop/scripts/` |
| `.claude/rules/ui-surfaces.md` | `packages/ui/`, `packages/ui-core/`, `apps/desktop/src/renderer/` |
| `.claude/rules/README.md` | the rules themselves |

## What a change needs

- **No product change** (refactor, tooling, CI, docs): the change and its tests; no register entry, first-execution
  row or date line.
- **A fix against decided behaviour:** a regression test and the fix, citing the existing `REQ`/`PD`.
- **New or changed behaviour:** classified before code by `docs/product/README.md` and logged in
  `docs/product/requests.md` (these register forms stay until their replacement lands); code, tests and the pull
  request cite the `REQ`/`PD` they implement.
- **Architecture changed** (responsibility, boundary, protocol, data model, entry point): the affected view or module
  map in the same pull request; an ADR only for a lasting decision.
- **A function operable from outside:** evaluated for the inbound MCP surface (R-135); a new or changed exposure updates
  `packages/contracts/src/inbound-ledger.ts` with tests; serving something new is the owner's directive.
- **A defect noticed on the way:** a note in `docs/defects/` (`docs/defects/README.md`), never gated on permission.
  A falsified ADR reason or condition result is corrected in its own record, the old reason kept beside it.

Open questions are ruled by the orchestrator's consortium under the owner's delegation
([R-072](docs/product/requests.md#r-072)); an escalation and a clause the owner ruled personally stay the owner's. Any
other agent raises a question and never rules it.

## Verify and integrate

- One temporary branch in its own worktree (`pnpm worktree:new <topic>`); the primary checkout is not a place to
  write. LF line endings; never `git stash` beside another worktree.
- Locally: `pnpm verify:plan --base=origin/main --strict --json` and the tests beside what changed
  (`pnpm vitest run <path>`); run the whole suite a part touches. `pnpm worktree:land` reads readiness and never
  pushes, merges or runs the gate or a proof; `--pr <number>` only once the pull request is published.
- Remote checks run on the pull request's merge ref, the test merge of base B and head H (tree T): the gate runs
  `pnpm check`'s static stages and the tests once, with coverage; a separate job runs the proofs the plan names. A
  review or unmapped path fails that job until the plan itself resolves it; a written reason never turns a check green.
  Missing, unknown or red evidence blocks the merge; GitHub enforcement is not assumed, the person merging verifies.
- Manual, paid and platform-specific checks stay explicit items in the pull request, judged by a person, never by a
  model; `linux-acceptance-proof` needs a manual dispatch of `.github/workflows/ci.yml` at a head holding B, tree T.
- `main` changes only by a squash merge of a pull request, done by the owner after green checks. The squash commit is
  a new commit, not the one checked: its parent must be B and its tree T. No agent merges, pushes `main` or
  force-pushes; a published branch is updated, never rewritten.
- A proof launches the built app against a scratch profile; a red is a product defect until the harness is shown
  wrong.

## The live run — `pnpm live-run`

The built product against a real key. It is never automatic: no `pnpm check`, hook or CI step runs it or
`pnpm slice-proof`. A metered endpoint costs the owner money and is asked for first; the standing exception for the
unmetered default (R-068), the classifier's refusals and the manual are
[`docs/proofs/live-run.md`](docs/proofs/live-run.md) — read it before running or changing the script.

## Never

- a macOS release artifact before its build host exists (IC-3; Linux may be built, meeting ADR-0066); a release,
  signing or publishing nobody asked for (`cut-release`);
- a change to settings, permissions, branch protection or credentials by an agent;
- `electron` imported outside `apps/desktop/src/{main,preload,renderer,run-host,workspace-service}`; an import across
  a package edge (`pnpm lint`); a bare timer in engine code (`rotaris/no-bare-timers`); a design-equivalent control
  outside `packages/ui/src/design-system/`;
- a hand edit under `packages/kernel/src/generated/` (`pnpm symbols` writes it), or to a shipped store migration
  (append a new one);
- a record document over 500 lines or 32 KiB ([the budget](docs/README.md#the-document-budget));
- a root `CLAUDE.md`, or a second copy of these rules.

## Closing report

Every handoff is one heading, then **Zustand**, **Beweise**, **Offen**, **Nächster Schritt**
([§8](docs/development/workflow.md#8-the-handoff)).
