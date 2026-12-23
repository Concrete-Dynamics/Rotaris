# Agent workflow — branch, worktree, rebase, pull request, line endings, the handoff

How a change reaches `main` in Rotaris product development. `AGENTS.md` states the rules; this file holds the steps
that are only needed while doing them. It keeps its address under `docs/clean-room/` because the record cites it
there; what it describes is day-to-day product development, not the clean-room process ([History](#history)).

## Product development, and what stays from the clean room

Since 2026-12-15 (the owner) Rotaris is developed as a product. Reconstructing the earlier implementation is no
longer a goal, so a change owes no derivation round, gate narrative or routine bookkeeping for work that changes
nothing the product does. What stays exactly as it was:

- the protected sources in `AGENTS.md` stay closed; nothing here opens one or restores what was removed;
- the provenance evidence, the gates' and rulings' records, `docs/archive/` and git history stay as written, never
  deleted or rewritten;
- the specification stays the historical foundation, never edited in place; directives govern over it per identifier;
- the implementation conditions IC-1 to IC-8 bind as written, and no one doing the work downgrades one.

## What a change needs

| The change | What it carries | What it does not need |
|---|---|---|
| Refactoring, tooling, CI, documentation, no product change | the change and the tests it affects; the pull request states its purpose | a request record, a directive, an open question, a first-execution row, a reconciliation entry or date, an "unchanged" note |
| A fix against behaviour already decided | a regression test and the fix, citing the existing `REQ` or `PD` | a new decision, an amendment round, a second record |
| New or changed behaviour | a request record (`pnpm spec request new`) classified before code by [`docs/product/README.md`](../product/README.md); code, tests, commits and the pull request cite the `REQ`/`PD` they implement | — |
| A genuine ambiguity | one open question for the unclear part only; other work goes on | a question raised pro forma and answered at once |
| A changed responsibility, boundary, protocol, data model or entry point | the affected view ([router](../architecture/views/README.md)) with its reconciliation date and log entry, or [`docs/module-map.md`](../module-map.md), in the same commit; an ADR only for a lasting decision whose reasons need keeping | a date or log entry for a view that did not change |
| A function operable from outside (R-135) | its evaluation for the inbound MCP surface; a new or changed exposure updates `packages/contracts/src/inbound-ledger.ts` with tests; serving something new is the owner's directive | a repeated description in the pull request, the ledger and a register |
| A side finding | a defect note in `docs/defects/` ([its shape](../defects/README.md)), without asking first | a second note, an empty "found nothing" report |
| A first execution that found a defect or disproved a reason, requirement or condition result | the finding in its deciding record, the old reason kept beside the new, and a row in [the register](../architecture/first-executions.md) | a row for a run that found nothing |

Run evidence is the tools' own output (`pnpm proofs:run`, `pnpm evidence write|verify <dir>`, the CI run's page),
never copied into a record by hand. **Who rules what:** an open question is ruled by the orchestrator's consortium
under the owner's delegation ([R-072](../product/requests.md#r-072)); an escalation, and a clause the owner ruled
personally, stay the owner's. Any other agent raises a question and never rules it.

## Work on a temporary branch in a temporary worktree

The primary checkout is not a place to write: another agent may be working in it,
`apps/desktop/out` is shared by every Electron proof, and a half-finished edit there is
indistinguishable from someone else's. Only trivially reversible, single-file
documentation edits may be made in place, and only when `git status` is clean.

```
pnpm worktree:new <topic>                     # fetch, worktree+branch from origin/main, install, preflight
```

`pnpm worktree:new` wraps the block that stood here: it re-reads `origin/main` with a fetch, adds the worktree
beside the checkout at `<checkout>-wt-<topic>`, runs `pnpm install --prefer-offline`, electron's `install.js`
(its `dist/` is NOT carried into a worktree) and `pnpm preflight`. It refuses `main`, a branch that exists, or a
taken directory. The by-hand form, when something needs it:

```
git log --oneline -1 main                     # the merge base, read before anything
git worktree add -b <topic> ../Rotaris-crw-wt-<short> main
cd ../Rotaris-crw-wt-<short>
pnpm install --prefer-offline
node node_modules/electron/install.js         # electron's dist/ is NOT installed into a worktree
```

Branch names say what the work is (`fix-<topic>`, `feat-<topic>`). The worktree
directory sits beside the checkout, never inside it.

**Never `git stash` while another worktree is live.** Every worktree of the repository
shares one stash (`refs/stash` sits in the common git directory), so a `pop` takes whatever
entry is on top, and that can be another agent's: on 2026-10-03 two builders in sibling
worktrees each received the other's uncommitted edits that way
([the note](../archive/defects/parallel-worktree-agents-swap-uncommitted-edits-through-the-shared-git-stash.md)).
To set a change aside, write it to a patch file outside the checkout and restore the files
(`git diff -- <files> > <patch>`, `git checkout -- <files>`, and `git apply <patch>` after),
or read the base in a throwaway detached worktree (`git worktree add --detach <path> main`,
removed after).

## Rebase onto main, and persevere

Protected `main` takes pull requests. The owner or an agent may merge a PR by rebase only when
all required checks are green and required reviews and manual checks have passed.
Never push directly to `main`, force blindly or create a merge commit.
`pnpm worktree:land` prepares a **local** review
candidate; it neither publishes nor integrates it.

1. Commit on the temporary branch after `pnpm check`. Run `pnpm worktree:overlaps` to inspect shared work.
2. From that tree run `pnpm worktree:land`. It fetches the current base and rebases the branch; a published owned
   topic branch is safe to rebase locally only while its remote tip is already in local HEAD. If the published copy
   is ahead of HEAD, diverged from it or not held in this clone, the tool stops before the rebase: bring the remote
   tip in first and never overwrite unseen commits. The verified pre-rebase remote head and verified local head are
   kept in the worktree's git directory so a retry after a failed gate or a manually resolved conflict stays safe;
   arbitrary divergence, a changed or unseen remote head, or a different branch, worktree or origin is refused. The
   tool reports overlap, rebases, checks the plan strictly and runs the full gate on a detached copy of that exact
   head. It runs no proof suite and never pushes. A conflict aborts the rebase and names the paths; resolve
   manually. Read the diff even after a clean rebase.
3. If `main` moved meanwhile it rebases and verifies again (at most three attempts; `--max-attempts=N`). It removes
   only the clean detached tree on success unless `--keep` is set; the working branch remains, and
   `--worktree=<path>` selects it from another directory.
4. Review the diff locally. When authorized, publish the verified branch and open a pull request against `main`
   stating its purpose, the `REQ`/`PD` ids it implements, the plan's suites and every manual item (step 7).
   An owned PR topic whose base moved or that conflicts keeps its branch and pull request (never an
   `orchestrated-build` bundle's, below): rebase it locally with
   `pnpm worktree:land`, resolve any conflict, and only when authorized update the same branch and pull request.
   A fast-forward of the published branch uses a normal push (`git push origin <branch>`), never a force. A verified
   rebase that rewrote the published topic uses an explicit lease pinned to the verified pre-rebase remote head and
   the verified local head
   (`git push --force-with-lease=refs/heads/<branch>:<verified pre-rebase remote head sha> origin <verified local head sha>:refs/heads/<branch>`).
   A lease that does not match the remote head fails; never use a blind `--force`, never overwrite unseen remote
   commits, and never a merge commit. The new head needs fresh remote checks and review before integration.
5. **The remote checks** run on the pull request's merge ref (`refs/pull/<n>/merge`, GitHub's test merge of head H
   into the current base B, tree T; `.github/workflows/ci.yml`):
   - **`gate (pnpm check)`**, Windows: the identity of the test merge, the dependency audits, `pnpm symbols`, then
     typecheck and lint side by side. Four Windows workers run disjoint Vitest shards alongside those checks.
     The gate requires every job and merges all four reports to enforce the global coverage floors.
   - **`proofs (affected suites, linux-x86_64)`**, Linux: the suites `pnpm verify:plan` names for the test merge
     against B, read strictly. Up to eight isolated workers each build once and run their assigned suites to
     completion. Each worker uploads its own `proof-evidence-<index>` artifact. The check requires all workers. A review request, an unmapped path, an unreadable
     plan or a proof this runner cannot run unattended fails the job and names it; it stays red until the plan itself
     resolves the path (the planner's map names the suites it needs, or records it as needing none). A written
     reason belongs in the pull request but never turns a check green.
   - **`linux-acceptance-proof`** is planned there and not run: it measures the installed Debian package (PD-STARTUP-013
     revision 2), which a pull request never builds or installs. A person dispatches `.github/workflows/ci.yml` on the
     branch at H, which must contain B and have tree T; its `package (linux-x86_64, development)` job installs exactly
     the package it built and runs "The installed Debian package's acceptance criteria (ADR-0066)". A dispatch from
     before 2026-12-16, whose step measured the AppImage, is not that evidence.
6. **`pnpm worktree:land --pr <n>`** reads GitHub without changing the pull request: open, not a draft, mergeable,
   from this repository and branch against `main`, at the verified local head H. H must contain B. Test merge M
   must have parents B and H in that order and the same tree T as H. The tool checks the plan strictly at H,
   requires this pull request's CI run with both checks once and green (only the two development package jobs may
   be skipped) and, when the plan names `linux-acceptance-proof`, that dispatch green. A pull request that touches the
   release workflow also has that workflow's own run, its source build probe alone: when exactly one such run for this
   pull request at H and B began after main reached B and passed with the probe green, its seven release-only jobs pass by that
   run's check ids, and any other reading of that run blocks. Missing, unknown, pending,
   neutral or red evidence blocks. A person compares B, H, M and T with "The commit under test" and reads any
   installed-package report (`linux-acceptance.json`). Check again right before integration. A changed head or base needs fresh verification and
   checks. A stale or conflicting owned PR topic (never an orchestrated bundle's) is rebased locally onto
   `origin/main`, verified again, and its same
   branch and pull request updated only when authorized with an explicit lease pinned to the verified pre-rebase
   remote head and the verified local head; its new head needs fresh remote checks and review. A remote head not in
   local HEAD fails closed: bring it in first, never overwrite unseen commits. `--pr` only reads: for a stale test
   merge it says to wait for GitHub to recompute it, and for an unverified or conflicting head it points to
   `pnpm worktree:land` rather than printing a push.
7. **Manual, paid and platform-specific checks** stay explicit: a metered live run, `slice-proof`, a suite only one
   platform or host can run, the owner's hardware checks, a release acceptance. Each is a named item in the pull
   request with who runs it, judged by a person, never by a model. Whether GitHub enforces a check is a repository
   setting no agent changes or relies on.
8. **The owner or an agent may now rebase-merge the verified PR.** Integration writes new commits on `main`, so the identity that carries over
   is the tree: `main`'s new head must have tree T. A difference stops dependent work and any release from it.
   Only after confirming integration and preserving local work, remove the temporary trees and branch. A regression
   is undone by a revert pull request, never by rewriting history.

Local proof runs are diagnosis, never the evidence a merge relies on: `pnpm preflight <id>`, `pnpm proofs:run <id>`,
a scenario (`pnpm proofs:run git-proof:flow`), `pnpm proofs:run --smoke` and `pnpm proofs:run --plan` stay available,
and a partial selection is never a suite pass. `orchestrated-build` keeps its own boundary: its builders and reviewers
rebase only unpublished bundle branches and never publish; each bundle is verified on its exact integration head and
independently reviewed, waits at `awaiting-pr` with its verified head, and resumes only once `render --runs` confirms
the merged pull request. No orchestrated bundle's branch or pull request is an owned PR topic in the sense above, for
anyone, inside or outside that workflow: after handoff it keeps its journaled `verifiedHead`, it is never rebased in
place or force-pushed, and a head that must change takes a fresh plan.

New requests have independent [records](../product/README.md). Preserve historical IDs. For numbered registers,
check the current base before integrating. If two entries claimed one number, keep the first and update
the later entry and its citations together. A commit on `main` by the owner without a session trailer is theirs:
surface a collision with it, never reset it.

- **Resolve every conflict by reading both sides**, in a merge of `main` into your branch and
  in each commit a rebase replays (stage the paths, `git rebase --continue`;
  `git rebase --skip` only a commit the resolution left empty). The five shapes seen here: disjoint
  blocks in one file (concatenate); a shared array or object literal both sides extended
  (merge the entries); a shared import line naming different symbols (the wider form wins,
  or a symbol binds twice); prose one side revised in place (splice the clause into the
  newer copy, or one side's content is silently dropped); a real implementation against the
  other branch's placeholder (the implementation wins, or the stub shadows it).
- **Never `git add -A` or `git commit -a` during a merge or a rebase, or in a shared
  checkout.** Stage the conflicted paths by name.
- **A conflict marker left behind fails the lint.** `tools/check-conflict-markers.mjs` reads
  every tracked text file, working copy and index, and fails `pnpm lint` on a line git writes
  as a marker: seven `<`, `|` or `>` at column 0 followed by a space or the line's end, and a
  line of exactly seven `=` between an opening and a closing marker (alone, that line is a
  Markdown heading underline and passes). It names the file and the line. Markdown and JSON
  read as text are where it matters: a marker there broke nothing else the gate runs
  ([the note](../archive/defects/the-gate-passes-a-committed-merge-conflict-marker.md)).
  Text means the content, not an attribute: `pnpm-lock.yaml` (`-diff` in `.gitattributes`)
  is read too, though until 2026-10-02's third correction it was not. `pnpm` itself
  rewrites a conflicted lockfile on disk when it runs (`pnpm lint` prints "Merge conflict
  detected in pnpm-lock.yaml and successfully merged"), so the block it leaves staged is
  caught on the index side: stage the resolved lockfile again before committing.
- **After a keep-both resolution, run the compiler, not a sweep you wrote.** Command ids,
  preference keys, barrel re-exports, zod literal kinds, `case` labels, script names and
  ignore entries all duplicate silently; `tsc` finds in seconds what a regex misses.
- **Verify the rebased head, never only the branch before it.** The rebased commit is the
  one that lands; a gate green before the rebase judged a different tree. `pnpm worktree:land`
  runs the gate on that head in another tree, and the remote checks judge its test merge.
- **Dependabot** follows the same protected-branch rules: its pull request takes the same remote checks and
  the same rebase and review rules. Never merge an unverified update.

## Line endings are LF

`.gitattributes` sets `* text=auto eol=lf`; `tools/check-line-endings.mjs` fails
`pnpm lint` on a staged CRLF or mixed blob. Write LF and stop thinking about it.

A checkout made before that file landed still holds CRLF on disk until it merges this —
harmless while it lasts, because git normalises on the way in. It heals in two steps, in
this order: convert the files in place (`git checkout-index -f` does not rewrite existing
files), then `git add --renormalize .` to refresh the index's stat cache. If a diff ever
reports a whole file again, `git diff --ignore-cr-at-eol --numstat` separates the endings
from the content.

## The handoff — one shape for every closing report

Use a heading and four lines for every closing report, including a verified `pnpm worktree:land` run.

```
**Übergabe**
- Zustand: what is true now, including whether publication is pending
- Beweise: the local gate, the remote checks (run, B, H, T) or why they are pending, timings and evidence location
- Offen: remaining work and blockers, including manual items
- Nächster Schritt: one next action or nothing
```

Keep the labels in order; write their contents in the report's language. A failed verification gives the repair step instead.

## History

Rotaris began as a clean-room reimplementation. The Specification Gate closed on 2026-08-31 and the Architecture Gate
on 2026-09-03; their records, the reference record, the zone policy and the provenance record left `docs/clean-room/`
on 2026-10-26 (`d5f11418b`) and stay in git history. Until 2026-12-15 this file's landing was a rebase onto
`origin/main`, the gate and the affected proof suites on the rebased head in a landing worktree, and a fast-forward
push of that head by the agent (the owner, 2026-10-04: "please always use rebase instead of a merge commit for
main"; until then the section was "Merge back, and persevere"). Since 2026-12-15 protected `main` takes pull requests
with rebase integration and remote proof suites. On 2026-12-21 the owner authorized agents to merge green PRs too. Earlier rules and their
reasons are in git history and `docs/archive/`, kept as written.
