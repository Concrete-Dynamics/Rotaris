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

**Why, and what it costs.** A session in the project folder leaves its changes among the user's own, where they can be
neither reviewed nor landed apart. The owner chose the worktree for every session over a commit from the folder, and chose
the copied edits over a clean start, because a prompt often speaks of work not yet committed. What it costs: disk space per
session; the time and tokens of preparing a tree, every session; a `.env` file the agent does not have, so a task that needs
one stops and asks; and edits that exist twice until the user commits them, which [`PD-GIT-008`](pd-git-008.md#pd-git-008) must recognise.

**Recorded, not built.**

> **Narrows:** REQ-GIT-007, REQ-GIT-015, REQ-SESSION-184

Its case on REQ-GIT-007 is the content a new session's tree starts with: base branch, base revision and branch name stay.
Its case on REQ-SESSION-184 is the tree of a new session nobody chose a tree for; [`PD-SHELL-019`](pd-shell-019.md#pd-shell-019)'s is where the choices are
collected. PD-GIT-001's forced isolation is met by every start clause 1 covers and still governs those of clause 2.

*Raised by the owner, 2026-12-22; logged as [RQ-20261221-9T99AH](../request-records/rq-20261221-9t99ah.md).*
