# Development workflow — worktree, pull request, checks, the handoff

How a change reaches `main` in Rotaris product development. [`AGENTS.md`](../../AGENTS.md) states the rules in a page;
this file holds the steps. It is the one copy: a skill or an agent definition points here rather than repeating it.

## The owner's process decision of 2026-12-15

Recorded here once, and in no register. It is a decision about how the work is done; it changes no product behaviour
and no GitHub setting, and it does not assert one.

- **A — the clean-room process ends.** Reconstructing the earlier implementation is no longer a development goal: no
  routine derivation or amendment rounds, gate narratives, first-execution rows or register entries for a change that
  does not change what the product does. What stays: the protected sources stay closed (nothing here opens one or
  restores what was removed), and the provenance evidence, the rights, the implementation conditions IC-1 to IC-8 and
  the history stay as written.
- **B — what counts as checked.** A change reaches `main` only as a pull request the owner squash-merges after its
  remote checks are green; no agent merges or pushes `main`. Checked means: the test merge of the current base B and
  the head H, with tree T, passed the gate and the planned proofs, and B and H have not moved since. The squash
  commit is a new commit GitHub writes at the merge; it is not the commit that was checked, and the identity that
  carries over is the tree, which is compared after the merge (§4).
- **C — which obligations end.** The routine entries listed in §1 end; the full check moves from each commit on a
  developer's machine to the pull request's remote checks; every product function a change adds or alters is still
  evaluated for the inbound MCP surface (R-135), and its ledger row changes when its exposure does; R-072's mandate
  for open questions, the owner's personal rulings and the escalations are not delegated any further. The register
  forms a change of product behaviour uses stay until their replacement lands.

What held before is in [History](#9-history).

## 1. What a change needs

| The change | What it carries | What it does not need |
|---|---|---|
| Refactoring, tooling, CI, documentation, no product change | the change and the tests it affects; the pull request states its purpose | a request row, a directive, an open question, a first-execution row, a date line, an architecture or MCP "unchanged" note |
| A fix against behaviour already decided | a regression test and the fix, citing the existing `REQ` or `PD` where one applies | a new decision, an amendment round, a second record |
| New or changed behaviour | classified before code by the table in [`docs/product/README.md`](../product/README.md) and logged in [`docs/product/requests.md`](../product/requests.md); code, tests and the pull request cite the `REQ`/`PD` they implement | — the register forms stay in use until their replacement lands, because `pnpm symbols` and `pnpm lint` read them |
| A genuine ambiguity | one open question for the unclear part only; other work goes on | a question raised pro forma and answered at once |
| A changed responsibility, boundary, protocol, data model or entry point | the affected view (router: [`docs/architecture/views/README.md`](../architecture/views/README.md)) or [`docs/module-map.md`](../module-map.md), in the same pull request; an ADR only for a lasting decision whose reasons need keeping | a date stamp or a reconciliation-log entry for architecture that did not change |
| A function operable from outside (R-135) | its evaluation for the inbound MCP surface; a new or changed exposure updates its row in `packages/contracts/src/inbound-ledger.ts` (`served`, `withheld`, `open`) with tests; serving something new displaces REQ-MCP-123/124 and is the owner's directive | a repeated description in the pull request, the ledger and a register |
| A side finding, or a binding condition | a defect not yet recorded goes to `docs/defects/` in the shape [`docs/defects/README.md`](../defects/README.md) gives, without asking first; an implementation condition's result, or an ADR reason a measurement falsified, is corrected in its own record with the old reason kept beside the new | a second note, an empty "found nothing" report |

Run evidence comes from the proof runner's and the evidence tool's own output (`pnpm evidence write|verify <dir>`),
never copied into the record by hand. `docs/architecture/first-executions.md` and
`docs/architecture/views/reconciliation-log.md` are kept as historical evidence and take no routine entries.

**Who rules what.** An open question is ruled by the orchestrator's consortium under the owner's standing delegation
([R-072](../product/requests.md#r-072)); an escalation, and a clause the owner ruled personally, stay the owner's. An
agent that is not the orchestrator raises a question and never rules it.

## 2. Work in a temporary worktree

The primary checkout is not a place to write: another agent may be working in it, `apps/desktop/out` is shared by
every Electron proof, and a half-finished edit there is indistinguishable from someone else's. Only a trivially
reversible, single-file documentation edit may be made in place, and only when `git status` is clean.

```
pnpm worktree:new <topic>                     # fetch, worktree+branch from origin/main, install, electron, preflight
```

It adds the worktree beside the checkout at `<checkout>-wt-<topic>`, runs `pnpm install --prefer-offline`, electron's
`install.js` (its `dist/` is not carried into a worktree) and `pnpm preflight`, and refuses `main`, an existing
branch or a taken directory. By hand:

```
git fetch origin main
git worktree add -b <topic> ../Rotaris-crw-wt-<short> origin/main
cd ../Rotaris-crw-wt-<short>
pnpm install --prefer-offline
node node_modules/electron/install.js
```

Branch names say what the work is (`fix-<topic>`, `feat-<topic>`). `pnpm worktree:overlaps` reports what parallel
worktrees share; it is a report, never a gate.

**Never `git stash` while another worktree is live.** Every worktree shares one stash, so a `pop` can take another
agent's entry; on 2026-10-03 two builders received each other's edits that way
([the note](../archive/defects/parallel-worktree-agents-swap-uncommitted-edits-through-the-shared-git-stash.md)). Set a
change aside as a patch file outside the checkout (`git diff -- <files> > <patch>`, `git checkout -- <files>`,
`git apply <patch>` after), or read the base in a throwaway detached worktree.

**Line endings are LF.** `.gitattributes` sets `* text=auto eol=lf`; `tools/check-line-endings.mjs` fails `pnpm lint`
on a staged CRLF or mixed blob. If a diff reports a whole file, `git diff --ignore-cr-at-eol --numstat` separates the
endings from the content.

## 3. Verify locally

```
pnpm verify:plan --base=origin/main --strict --json    # the gate, the affected proof suites, the docs, review items
pnpm vitest run <paths>                                # the tests beside what changed
```

- **Follow the plan, do not reconstruct it.** It names the complete suites a change touches ("run the whole suite a
  part touches"). Exit 2 means a path is unmapped or needs review, and the remote proofs job fails on the same plan:
  it stays red until the plan itself resolves the path — the planner's map (`tools/verify-plan/map.mjs`) names the
  suites it needs, or records it as needing none, in the same pull request. A written reason belongs in the pull
  request but never turns the check green. An unmapped path is never "no proofs".
- **The narrow checks are the local loop:** the tests beside each changed unit, `pnpm symbols` before tests that read
  the generated symbols, `pnpm typecheck` and `pnpm lint` where the change reaches them. `pnpm check` (symbols,
  typecheck, lint, tests) may be run locally; the merge relies on its remote run.
- **No proof suite is a local landing step.** `pnpm preflight <id>` and `pnpm proofs:run <id>` stay available for
  diagnosis; a local run is never the evidence a merge relies on.
- **Never report green from a piped command** (`cmd | tail` reports tail's status): redirect to a file and read the
  exit status.
- **`pnpm worktree:land`, before publication, reads the branch's readiness:** a clean tree on its own branch, the
  fetched base an ancestor of HEAD, a published branch not rewritten, the strict plan over the base. It prints the
  commands that publish the branch and open the pull request and runs none of them; it never pushes, rebases, merges
  or runs the gate or a proof. A checkout whose `tools/worktree/land.mjs` predates this still pushes `main`: do not
  run it there.

## 4. Pull request and remote checks

1. **Publish the branch and open a pull request against `main`** — the agent when its task authorizes publishing,
   otherwise the person it hands over to. The description states the purpose, the `REQ`/`PD` ids it implements, the
   plan's suites and any review it resolved, and every manual item (below).
2. **The remote checks run on the pull request's merge ref** (`refs/pull/<n>/merge`, GitHub's test merge of the head
   H into the current base B, tree T; `.github/workflows/ci.yml`):
   - **`gate (pnpm check)`**, Windows: the identity of the test merge, the dependency audits, `pnpm check`'s static
     stages (symbols, typecheck, lint) and one run of the whole Vitest suite with coverage (`pnpm test:coverage`) —
     what `pnpm check` checks, without running the tests twice;
   - **`proofs`**, Linux: the suites `pnpm verify:plan` names for the test merge against B, read strictly, built once
     and run to their end. A review or unmapped path, an unreadable plan, or a proof this runner cannot run unattended
     (another platform, a package, an endpoint) fails the job and names it. `linux-acceptance-proof` alone is planned
     and not run there: it measures the AppImage, which a pull request never builds; its evidence is a manual dispatch
     (7).

   A push to `main` or a manual dispatch runs the gate and builds the development packages; a push to any other branch
   runs nothing, and a tag runs nothing here.
3. **Missing, unknown or red evidence blocks.** A suite the plan names with no result, a path the plan has not
   resolved, a red, cancelled or skipped check: not mergeable. A red proof is a product defect until the harness is
   shown wrong; repair it, never retry until green, never narrow a check. A proof the job cannot run is run where it
   can, its result recorded in the pull request and judged by a person (5).
4. **Enforcement is not assumed.** Whether GitHub requires a check is a repository setting no agent changes or relies
   on; the person merging confirms the checks are green for the current head and base.
5. **Manual, paid and platform-specific checks stay explicit:** a metered live run, `slice-proof`, a suite only one
   platform or host can run, the owner's hardware checks, a release acceptance. Each is a named item in the pull
   request with who runs it; a person judges it, never a model.
6. **Update a published branch, never rewrite it:** new commits, or a merge of `origin/main` into it (the squash
   drops it). No force-push. A check judged the B and H of its run: a re-run of an old run does not judge a base that
   moved since, so update the branch, which makes a new test merge, and let the checks run again.
7. **`pnpm worktree:land --pr <number>`, once the pull request is published,** reads it from GitHub (GET only): open,
   against `main`, proposing this branch at HEAD; `refs/pull/<n>/merge` with parents exactly B and HEAD and its tree
   T; an isolated squash preview (`git merge-tree`) that is clean and has tree T; the strict plan over the merge; the
   run of `.github/workflows/ci.yml` for this pull request alone, begun after `main` reached B, with
   `gate (pnpm check)` and `proofs (affected suites, linux-x86_64)` each once and green — the two package jobs
   skipped at most, nothing else missing, pending, neutral, skipped or red. GitHub's records never name the test merge
   a run checked out, so comparing B, H, M and T with the run's "The commit under test" stays the merging person's
   check. Ready means ready for a person's merge; run it again right before merging.

   **When the plan names `linux-acceptance-proof`**, readiness also needs B in HEAD, HEAD's tree equal to T, and the
   newest manual dispatch of `.github/workflows/ci.yml` on the branch at HEAD green, its
   `package (linux-x86_64, development)` job once and green with the step "The AppImage's acceptance criteria
   (ADR-0066)" green; that dispatch's proofs job is skipped by design and admitted by its check id alone. A person
   dispatches it (`gh workflow run ci.yml --ref <branch>`, after merging `origin/main` into the branch if B is
   missing) — never the tool — and judges its acceptance report: the dispatch shows H and T, not the test merge, and
   approves nothing. Without `--pr`, `pnpm worktree:land` names this duty when the plan does.
8. **The owner squash-merges after green.** One pull request becomes one new commit S on `main`, which GitHub writes
   at the merge; S is not the commit the checks ran on. After the merge, S's parent must be B and its tree T
   (`git rev-parse S^ S^{tree}`), and the `main` run gates S itself. A difference stops any release from S; the checks
   run again on S, and the owner judges the deviation. No agent merges, pushes `main`, force-pushes or edits branch
   protection; a Dependabot pull request takes the same path.
9. **A regression is undone by a revert pull request**, never by rewriting history.

## 5. Conflicts

The same shapes hold in a merge of `origin/main` into a branch and in a rebase of a branch not yet published.

- **Read both sides.** Disjoint blocks in one file: concatenate. A shared array or object literal both sides
  extended: merge the entries. A shared import line naming different symbols: the wider form wins. Prose one side
  revised in place: splice the clause into the newer copy. A real implementation against the other side's
  placeholder: the implementation wins.
- **Stage the conflicted paths by name**, never `git add -A` or `git commit -a` in a merge or in a shared checkout.
- **A conflict marker left behind fails `pnpm lint`** (`tools/check-conflict-markers.mjs`, working copy and index,
  `pnpm-lock.yaml` included: stage the resolved lockfile again after `pnpm` rewrites it).
- **After a keep-both resolution, run the compiler**: command ids, preference keys, barrel re-exports, `case` labels
  and script names duplicate silently.
- **A register number taken on the branch may be taken on `main` too** (request, open question, escalation,
  directive, while those registers stand): `main`'s row keeps the number, the branch takes the next free one, keeps
  every word, says in its own entry that it moved, and renumbers its citations in the same pull request.
- **A commit on `main` by the owner without a session trailer is theirs:** surface a collision with it, never reset it.

## 6. Stops

Stop and hand back — never work around — when:

- a task seems to need a protected source (`AGENTS.md`): raise the gap as an open question;
- two rules conflict, or an authorization is unclear;
- the plan exits 2 and the review cannot be resolved in writing;
- a check is red and the repair is not the task's to make;
- the next step spends money, touches credentials, settings, permissions, signing or a release, or would produce a
  macOS artifact (IC-3);
- the next step is a merge, a push to `main` or a force-push.

## 7. Proofs, the driven app, the live run, the time

- **Proof scripts** launch the built app against a scratch profile and measure one mechanism; the registry is
  [`docs/proofs/README.md`](../proofs/README.md). Every launch goes through `spawnBounded`
  (`apps/desktop/scripts/lib/bounded-launch.mjs`), a driven one through the driver's `stopApp`, never a bare `spawn`
  (`apps/desktop/scripts/lib/launch-sites.test.ts`); the registry's "How a proof launch is bounded" explains the bound.
- **`pnpm app:drive`** drives the built app for free with the scripted dialect (`pnpm build` first); its usage is the
  header of `apps/desktop/scripts/drive.mjs`. `shot` writes a PNG an agent reads directly; wait with `waitFor`, never
  a fixed sleep. `click --settle` presses once the target holds still and fails a press that met something else;
  `type` types a line break as Shift+Enter, the composer's newline (REQ-CHAT-001), and submits only with `--enter`;
  `stop` is the application's quit, `stop --crash` the immediate exit; `start --env=ROTARIS_APP_LOG_LEVEL=debug` logs
  every level (an exported variable never reaches it). `command` reaches main's own `runCommand` through the driver
  seam (`apps/desktop/src/main/driver.ts`), which exists only when `ROTARIS_DRIVER` names an endpoint file;
  `pnpm driver-proof` is its proof.
- **`pnpm live-run`** is the built product against a real key. It is never automatic; its manual and the standing
  rules are [`docs/proofs/live-run.md`](../proofs/live-run.md) and `AGENTS.md`.
- **`pnpm dev-time report`** (R-075) reads `~/.rotaris/dev-time/log.jsonl`; most spans record themselves, so wrap
  nothing by habit.
- **The agent advisor** (R-126, `tools/agent-advisor/`) runs as a Claude Code hook from `.claude/settings.json`; its
  nudge means: change the approach.

## 8. The handoff

Every closing report has one shape: one heading, then four labelled lines — five in all, never past eight.

```
**Übergabe**
- Zustand: what is now true — what changed, what was removed or kept, the pull request
- Beweise: what ran and what it said — commands, exit codes, the remote checks, the file that holds the detail
- Offen: what remains, and why — a ruling, a platform, a manual check; nothing, when nothing does
- Nächster Schritt: the one action that follows, with its command; nothing, when none does
```

The four labels are fixed and keep their order (the owner's words); the sentences after them are in the report's
own language. A handoff is a recital, not the record: detail goes to the file that owns it.

## 9. History

Until 2026-12-15 this was `docs/clean-room/agent-workflow.md`, which now only points here. A change then landed by a
rebase onto `origin/main`, `pnpm check` and the affected proof suites on the rebased head in a landing worktree, and a
fast-forward push of that head by the agent (the owner, 2026-10-04: linear history, no merge commit). The
Specification Gate closed on 2026-08-31 and the Architecture Gate on 2026-09-03; their records, the provenance record
and the zone policy were removed from `docs/clean-room/` on 2026-10-26 (`d5f11418b`) and stay in git history. Earlier
rules and their reasons are in git history and `docs/archive/`, kept as written.
