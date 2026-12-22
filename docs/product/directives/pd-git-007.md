[Product directives](../directives.md) › PD-GIT-007

<a id="pd-git-007"></a>

### PD-GIT-007 — a new session in a Git project starts in a worktree that holds the user's uncommitted edits

1. **The default.** The first start of a new session SHALL create an isolated worktree on `rotaris/session/<id>`, through the
   binding path a forced isolation uses (REQ-GIT-010), whether or not another run is active. It holds for a session a person
   starts, one the project chat starts and one an outside caller starts. A session that exists keeps the tree it has.
2. **Where it does not hold.** Where the workspace is no Git repository, is not the root of its worktree or is on a detached
   HEAD (REQ-GIT-006), the session works in the project folder as before. A second run sharing that folder keeps what
   [`PD-GIT-001`](pd-git-001.md#pd-git-001) says of it. The product's internal sessions and requirement units are not changed by this directive.
3. **The user's edits come along.** Where the project folder holds uncommitted changes, the new worktree SHALL start with
   them: modified, deleted and untracked files alike, ignored files excluded. The project folder, its index and its branch
   SHALL NOT be touched by the copying.
4. **The start snapshot.** What the tree holds before the agent's first act SHALL be recorded as the session's start
   snapshot, a commit reachable from no branch, kept as checkpoints are and removed with the session. The binding record of
   REQ-GIT-015 gains one field for it, absent for a binding made earlier. A session in a repository's project folder has a
   start snapshot too.
5. **A failure starts nothing.** Where the worktree, the copy or the snapshot cannot be made, the start is refused with the
   reason, and the worktree and branch it made are removed.
6. **The agent prepares the tree.** The entry agent of a run in a new worktree SHALL be told that the tree is new, that
   ignored files such as installed dependencies and `.env` files are not in it, and that it installs what its task needs
   through its ordinary tools. Its commands pass the permission gate as any other. The product copies no ignored file.
7. **Leaving it.** `exit_worktree` ([`PD-GIT-004`](pd-git-004.md#pd-git-004)) moves a session to the project folder as before.
8. **How long it may take.** *(Added 2026-12-22, building it.)* The checkout of a start's worktree MAY run for 300 s; every
   other Git call on a worktree keeps the 30 s of REQ-GIT-013. A start SHALL end within 600 s, and what waits for one, here or
   in another process, SHALL wait longer than the start and its undoing may take.

**Why, and what it costs.** A session in the project folder leaves its changes among the user's own, where they can be
neither reviewed nor landed apart. The owner chose the worktree for every session over a commit from the folder, and chose
the copied edits over a clean start, because a prompt often speaks of work not yet committed. What it costs: disk space per
session; the time and tokens of preparing a tree, every session; a `.env` file the agent does not have, so a task that needs
one stops and asks; and edits that exist twice until the user commits them, which [`PD-GIT-008`](pd-git-008.md#pd-git-008) must recognise.

**As built.** `prepareStart` and `discardStart` (`packages/workspace/src/git/start.ts`), which create the tree, copy the edits
and record the snapshot at `refs/rotaris/checkpoints/<session>/start`, or undo all of it; the workspace service's requests
`worktree.prepareStart` and `worktree.discardStart`; main's one start coordinator (`apps/desktop/src/main/session-start.ts`),
which every start of clause 1 passes; the binding's optional `start_snapshot`; clause 6's sentences, `NEW_WORKTREE_NOTE`
(`packages/contracts/src/repository.ts`), said to the entry agent by the engine's start and by `enter_worktree`'s continuation.
A session in the project folder has no binding, so its snapshot is found by the ref alone. A repository without a commit has
no revision to cut a worktree from: its session works in the folder, as clause 2's cases do. Where a worktree was asked for,
or another run shares the folder, clause 2's cases are refused with REQ-GIT-006's reasons. PD-GIT-001's notice of a forced
isolation is gone, since nothing is forced any more. Two starts of one session id take turns. The limits of clause 8 are
`START_TREE_LIMIT_MS` and its neighbours in `packages/contracts/src/repository.ts`, which main, an agent's `start_session` and
an ACP client's call derive their waits from.

*An improvement run does not pass the coordinator.* `improvements.start` asks the run host itself, so the run works in the
project folder and has no start snapshot, clause 4's last sentence notwithstanding. Its rollback reads and restores that folder.
Whether it should change is [OQ-563](../../architecture/open-questions/72-spikes-and-later-questions-39.md#oq-563).

*What the copy keeps, and its limits.* The edits arrive unstaged, except those the new tree could not find again by itself: a
file added although it is ignored, and an executable bit where `core.fileMode` is off. These stand in the new worktree's index,
or the next checkpoint would show them as the agent's deletions. A path sparse checkout leaves out is no deletion of the
user's. A submodule arrives as the commit the folder has checked out, not checked out itself. Uncommitted work inside a
submodule, and a repository of its own that lies untracked in the folder, are not copied: Git records neither in the outer
repository. The session's log and the note of clause 6 name both.

> **Narrows:** REQ-GIT-007, REQ-GIT-013, REQ-GIT-015, REQ-SESSION-184

Its case on REQ-GIT-007 is the content a new session's tree starts with: base branch, base revision and branch name stay.
Its case on REQ-GIT-013 is the one call that writes a whole tree, `git worktree add` at a session's start (clause 8).
Its case on REQ-SESSION-184 is the tree of a new session nobody chose a tree for; [`PD-SHELL-019`](pd-shell-019.md#pd-shell-019)'s is where the choices are
collected. PD-GIT-001's forced isolation is met by every start clause 1 covers and still governs those of clause 2.

*Raised by the owner, 2026-12-22; logged as [RQ-20261221-9T99AH](../request-records/rq-20261221-9t99ah.md).*

> **First execution, 2026-12-22.** **What was measured.** On real temporary repositories: the folder's bytes, its
> `git status --porcelain` and its index before and after a start, equal with every Git call of a start refused, failing after it
> ran, or never answering, and with the start cut off before each call; the copy of modified, deleted, staged, untracked,
> renamed, executable, symbolic-link, CRLF, submodule and long-path changes. On a throwaway repository of 20,000 files on an
> NVMe disk (ext4), the files' pages dropped first or not: a start took 0.47 to 0.59 s clean and 0.61 to 0.74 s with 200
> edits, against 0.21 to 0.42 s for `git worktree add` alone. **What it found.** A review on real repositories found
> starts refused that should have been made: REQ-GIT-013's 30 s bounded the checkout too, which clause 8 amends, and a file
> added although it is ignored could not be copied; a sparse path was recorded as the user's deletion, and two starts with
> one id undid each other. The checkpoints' staging listed a submodule with no checkout as deleted, which a new worktree
> always has; it now stages from Git's own comparison. The built application on Linux, driven once with the scripted model
> on a throwaway repository with a modified, a deleted, a staged and an untracked file: the session ran in its worktree with
> all four, the folder and its index were the same bytes after, and the first checkpoint differed from the start snapshot by
> the agent's one file. **Not measured.** The other proof suites this changes, a real model, a slow disk, Windows and macOS.
