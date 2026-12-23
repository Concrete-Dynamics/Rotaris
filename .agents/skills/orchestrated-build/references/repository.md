# This repository's process, for agents of an orchestrated build

A one-page map. Each line points at the authority that governs it; read the authority for anything your work
touches. Where this page and an authority disagree, the authority governs and this page is wrong: fix it.

## Boundaries that bind every step

- `AGENTS.md`'s hard boundary (the clean-room sources) binds every command, file and search. A task that seems to
  need a forbidden source does not; raise the gap as an open question.
- **Never edited in place:** `docs/spec/` (a directive governs over a requirement it names, and the requirement
  gains a back-pointer in the same commit; `pnpm symbols` enforces the identifiers); a shipped store migration;
  anything under `packages/kernel/src/generated/`.
- **The owner's alone:** ruling an escalation, or reversing a clause the owner ruled personally (R-048's and R-071's
  child ceiling, for one). **An open question** that would wait on the owner is ruled, since 2026-10-07, by the orchestrator's
  consortium under the owner's standing delegation (`docs/product/requests.md` R-072; SKILL.md §1.2): never by a
  workflow's builder or reviewer, which raise it at the number the brief assigns and leave it open. *(This read "ruling
  an open question or an escalation"; R-072 delegates open questions only, `docs/architecture/open-questions.md`
  OQ-214.)* **Not for workflow agents:** editing
  owner request records unless the orchestrator's notes authorize a specific record. The historical request log
  is frozen. Also the owner's: downgrading or removing an implementation condition
  (`docs/architecture/implementation-conditions.md`: discharging one means recording its result where its entry
  says, pass or fail, and that is the work's to do); a macOS release artifact (IC-3) or the Linux one (ADR-0066 authorises building it; accepting and publishing it are not a workflow's), signing and release
  workflows; granting permissions or spending. Raise; never decide.
- A requirement found wrong while building is a **defect found by building**: record it, add its row to
  `docs/architecture/first-executions.md`, and raise it for the amendment round; never correct the requirement.
- Never undo a commit you did not make; never force blindly, reset or rewrite a shared branch. A workflow builder or reviewer rebases only its own unpublished bundle branch and never publishes. Outside this workflow, an authorized human or lead may rebase an owned PR topic whose remote tip is in local HEAD locally with `pnpm worktree:land` and update its same branch and PR only when authorized: a normal push for a fast-forward, and only for a verified rewrite an explicit lease pinned to the verified pre-rebase remote head and the verified local head.

## Owner requests — `AGENTS.md`, `docs/product/README.md`

The orchestrator logs product requests when made and classifies them before code, including refusals.
Use `pnpm spec request new` per `docs/product/request-records/README.md` on a docs-only branch before the
run. Cite the resulting stable record. Never append to `docs/product/requests.md` or change its count.
`pnpm spec request list` includes both eras. `pnpm spec next pd <DOMAIN>` and `pnpm spec next oq` advise,
not reserve. Keep the classification, disposition and precedence rules of `docs/product/README.md`.

## Another writer on main

The owner or another session may land on `main` while a plan runs (2026-10-02: the owner's Codex-built branch,
head `d367280`, landed request R-069 with code, test and record edits while fin4 and fin5 ran). At each check-in, list
what landed since the last confirmed integration, with the session trailer, since every Claude session authors
as "Claude" and a trailer-less commit by the owner is theirs:

```bash
git log --format='%h %an %(trailers:key=Claude-Session,valueonly,separator=%x2C) %s' <that head>..origin/main
```

When another author or session appears, run `node tools/check-request-log.mjs` and `node tools/check-record-links.mjs`
(no install needed; seconds) in a short-lived detached worktree at origin/main beside the checkout, removed straight
after (`git -C <repo> worktree add --detach <repo>-wt-maincheck-<id> origin/main`, then
`git -C <repo> worktree remove <repo>-wt-maincheck-<id>`), so a red base is known before a bundle's gate blames the
bundle. Never refresh a running plan's reference worktree for it: that plan's agents read `references/*` there under
prompts rendered from the older copy (SKILL.md §4 refreshes it between runs only). Judge their head commit, never an
intermediate merge of theirs (`a46180d`, before they merged this session's work, read like a lost row). A red base is
reported to the owner and recorded as a defect note (`docs/defects/README.md`). When a docs-only change repairs it (a
count line, a link a moved note left behind), the orchestrator repairs it forward on its own branch in its own
worktree from origin/main, the note moved to `docs/archive/defects/` and registered by `pnpm archive:migrate` (Records) in
the same commit, landed with the gate green before the next bundle's merge gate meets it; a red that needs code goes to the owner or into a plan. Their commit is never reverted
(`docs/clean-room/agent-workflow.md`, "Rebase onto main, and persevere": surface a collision with the owner's
commit, never reset it).

## Worktrees and branches — `docs/clean-room/agent-workflow.md`, "Work on a temporary branch in a temporary worktree"

One temporary branch in one temporary worktree per bundle (`<repo>-wt-<short>`), cut from `origin/main`. The primary
checkout is not a place to write. Workflow builders and reviewers rebase only an unpublished bundle branch onto
`origin/main`, resolving conflicts as repository.md (Merge conflicts) says, gate that exact head in its own detached
verification worktree and keep it local. The local reviewer stops before publication, integration or cleanup. Show
the owner the branch, SHA, diff and results before publication. When authorized, use a PR from that branch to
protected main. Reverify changed inputs before integration. Use rebase, never a merge commit or a blind force.
Outside this workflow, an authorized human or lead may rebase a stale or conflicting owned PR topic locally with
`pnpm worktree:land`, verify the rebased head, and update the same branch and PR only when authorized — a normal push
for a fast-forward, and for a verified rewrite an explicit lease pinned to the verified pre-rebase remote head and the
verified local head. A remote tip local HEAD does not hold fails closed until it is brought in, and a failed gate or
manually resolved conflict retries only over a verified rebase, never arbitrary divergence. Before the owner or an
agent merges a green PR by rebase, `pnpm worktree:land --pr <n>` reads the PR read-only (gh GET, the test merge into no
ref): same repository, open, this branch at the verified head, HEAD holding the current base so the test merge's tree
is HEAD's, the CI run's `gate (pnpm check)` and `proofs (affected suites, linux-x86_64)` jobs green, and, where the
plan names `linux-acceptance-proof`, a green manual dispatch whose installed-package report a person reads. `--pr`
itself points to local verification or waiting and prints no push; a new head needs fresh remote checks and review
before integration. No replacement branch or pull request is required for that rebase.
`render --runs` uses `gh` to confirm the merged PR's branch, base and verified SHA and its `prChecks` green; where the
receipt's `owedProofs` hold `linux-acceptance-proof`, a green dispatch at that head (`tools/worktree/pr.mjs`), whose
report stays the owner's to judge. Then Git confirms the reviewed commits' trees, base included, recur in order as
single-parent commits on fetched main: a squash or a merge commit does not. A receipt without `owedProofs` confirms
nothing. Only after confirmation preserve evidence and remove the worktrees and branch. Stage paths by name, never
`git add -A`; LF line endings.

**Never `git stash`**: `refs/stash` lives in the common git directory, one stash for every worktree, so a `pop` takes
whatever entry is on top, another agent's included. On 2026-10-03 at about 07:04 UTC the builders of finacc's
`accept1-5` and `accept1-6` each received the other's uncommitted edits that way
(`docs/archive/defects/parallel-worktree-agents-swap-uncommitted-edits-through-the-shared-git-stash.md`). Set a change
aside with a patch file outside the checkout (`git diff -- <files> > <scratchpad>/<name>.patch`,
`git checkout -- <files>`, then `git apply <scratchpad>/<name>.patch`), or read the base in a throwaway detached worktree
(`git worktree add --detach <path> origin/main`, removed after).

## Before and after an edit — `AGENTS.md`

Consult the architecture view the router in `docs/architecture/views/README.md` names before changing code, and
update it after. A change that draws or restyles a surface follows `docs/design/README.md` §7 (`pnpm mockup` before;
the `build-ui` and `debug-ui` skills). `docs/module-map.md` changes when a package appears, moves or changes what it
owns, or when an entry point it names moves.

## The gate

`pnpm check` (symbols, typecheck, lint, tests, and this skill's self-test) fully green under Node 24 on the rebased
head before handoff: the reviewer runs it once per candidate. Before handing over, a builder runs the quick checks
(`pnpm symbols && pnpm typecheck && pnpm lint`) and the tests beside every unit it changed (`pnpm vitest run <paths>`).
`pnpm verify:plan --strict --base=origin/main` names the proof suites a change owes. They run remotely, never as a
routine local launch (the owner, 2026-12-15): the PR's `proofs (affected suites, linux-x86_64)` job on GitHub's test
merge, beside the `gate (pnpm check)` job on Windows; `linux-acceptance-proof` only by a manual dispatch of
`.github/workflows/ci.yml` on the published branch. The reviewer's receipt lists them in `owedProofs`. CI runs only
the plan's ids: a proof a task names that the plan does not name, and a review or an unmapped path, are mapped in the
bundle (`tools/verify-plan/map.mjs` for paths, `PLAN_GROUPS` in `tools/proof-registry/registry.mjs` for suites) until
the plan names them; no flag or written reason stands in. **Manual** items are never planned for CI and stay explicit
in `manualItems` for a person to judge on the PR: the registry's `manual` entries (`live-run`, `slice-proof`), a suite
only another platform runs, the owner's hardware checks, a release acceptance. A proof may run locally after
`pnpm build` only as an optional, focused diagnostic; `pnpm proofs:run --smoke` is feedback only. Authorized live runs
and the acceptance sweep (the registry's non-manual proofs, never `slice-proof` or `live-run`) stay local. The proof
registry — which entry measures what, its neighbours, what it needs and its flags — is `docs/proofs/README.md`,
rendered from `tools/proof-registry/registry.mjs`.

## Records

The same commits as the code carry:
- the affected architecture view and the "Last reconciled with the code" date in
  `docs/architecture/views/README.md`, when a view's content changed, with the change's entry at the top of
  `docs/architecture/views/reconciliation-log.md` (never in the README, since 2026-10-13);
- a mechanism's first execution reported in place into the record that decided it, plus one row in
  `docs/architecture/first-executions.md`; a falsified claim corrected in place with the old reason kept beside it, and
  the same commit runs `pnpm archive:migrate` for an ADR correction or strike, a ruling the specification now carries,
  or a requirement withdrawn or superseded (`docs/README.md`, "The archive");
- a repaired defect note: its outcome written on it (what changed, which test or proof pins it), `git mv` to
  `docs/archive/defects/` (`docs/defects/fixed/` is retired since 2026-11-01; `pnpm archive:migrate` moves a note left
  there), its own relative links rebased one level deeper, every link to its old path repointed (`pnpm lint` runs `tools/check-record-links.mjs`), then
  `pnpm archive:migrate` run so that `docs/archive/manifest.json` registers it (since 2026-11-02 `--check` fails an
  archived file or passage the script has not hashed; a rebase that conflicts on the manifest re-runs the script);
- a defect noticed along the way recorded in `docs/defects/` (schema in `docs/defects/README.md`), fixed or not;
- a question the specification leaves open appended to the last part of `docs/architecture/open-questions.md` (its
  index names the part) as the next free number, and once it is ruled, closed, resolved or withdrawn (a deferred one stays live) moved to `docs/archive/` by
  `pnpm archive:migrate` in the same commit, which a rebase re-runs rather than merging moved entries by hand
  (`docs/README.md`, "The archive"; `pnpm lint` fails while a settled entry is live);
- `docs/architecture/codebase.md`, `AGENTS.md` and `docs/architecture/first-release-plan.md` updated where they name
  the work.

## Commits

Small, one task's commits never mixed with another's, citing the requirement and directive ids in the subject
(`fix(area): what (REQ-…)`), the body saying why, ending with the session's trailer lines exactly.

## Boundaries the reviewer checks — `docs/architecture/views/01-component-view.md`, `.claude/rules/`

No import across a package edge the component view forbids; `electron` imported only in the five roots under
`apps/desktop/src/`; engine code takes time from the clock ports; design-equivalent controls only in
`packages/ui/src/design-system/` and tokens by name; nothing hand-written under `packages/kernel/src/generated/`;
a store migration appended, never edited.

## Merge conflicts

The same shapes hold for a merge of `origin/main` into a bundle branch and for each commit a rebase replays.

- Numbering collisions (open questions, escalations, directives): `origin/main` keeps its number; the branch takes the
  next free one, says so in its own entry, and renumbers its citations. Defect notes are named: two notes with one
  name describing one defect become one note; describing two, the branch's is renamed and its links follow.
- `first-executions.md` rows: keep both, in date order. The views' reconciled date: the later one.
- `docs/architecture/views/reconciliation-log.md`: keep both entries, newest first (the file's own rule).
  Keep independent request records separate. Do not edit historical R-072 to log new rulings.
  `docs/product/directives.md`'s Count: recompute it from the entries below it, never take either side's. The proof
  registry: keep both sides' entries in `tools/proof-registry/registry.mjs` and both `docs/proofs/<id>.md` records;
  never merge the generated `docs/proofs/README.md` by hand, regenerate it (`pnpm proofs:index`).
- Shared array or object literals: merge the entries. Store migrations: the branch's is renumbered after main's.
- Code: keep both sides' intent; the compiler and the tests decide.

## Live runs

`apps/desktop/scripts/live-run.mjs` (`--confirm` to spend, `--only=<scenarios>`, `--skip-build`); its header lists
the scenarios. `references/live-runs.md` covers authorization, permissions and long runs.
