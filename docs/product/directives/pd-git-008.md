[Product directives](../directives.md) › PD-GIT-008

<a id="pd-git-008"></a>

### PD-GIT-008 — a session lands as one commit, by plain Git first and by an agent only on a conflict

1. **What lands.** Landing a session SHALL put the changes its review page shows ([`PD-GIT-006`](pd-git-006.md#pd-git-006) clause 3) on the base branch as
   exactly one commit, whose parent is the base branch's tip or the commit of the session landed before it. The user's own
   copied edits are no part of it and stay uncommitted in the project folder.
2. **Its message** is drafted from the session's title, its request and the changed files, and the user can edit it before
   landing. Where the small model gives no draft, the title is the draft. The commit carries the user's own Git identity and
   follows the repository's signing configuration. Commit hooks are not run, because the tree it is made in has no
   dependencies installed; the page SHALL say so beside the control where the repository has any.
3. **Plain Git first.** The commit is made in the integration worktree of REQ-GIT-130, by applying the session's changes to
   the base branch. Where that is clean, no agent and no model takes part.
4. **A conflict.** Where it is not clean, the hidden integration run of REQ-GIT-131 resolves that session's conflicts in
   the same worktree. Its instruction names the conflicting files and the session's title and request, and keeps what
   REQ-GIT-132 says of staying inside that worktree, the validation command, resetting and pushing. The result is still
   one commit.
5. **The user's uncommitted edits.** The project folder need not be clean. Landing brings the landed changes into the folder's files
   and keeps the user's edits in them. Where a landed change meets lines the user has changed and not committed, landing
   stops before anything moves, names the files and asks the user to commit them first. A safety checkpoint of the folder is
   taken before its files change.
6. **Several at once.** "Merge selected" and its dialog (REQ-GIT-083, REQ-GIT-125) land several sessions, one commit each, in
   the dialog's order. The base branch moves once, after every one of them applied. The dialog's description reads: "Each
   session becomes one commit on the base branch, in the order below. An agent resolves conflicts in a separate worktree.
   The base branch changes only after every session applies cleanly."
7. **Which runs stand in the way.** Only a run that works in the base worktree, or in the tree of a session being landed,
   refuses a landing. A run in a worktree of its own does not.
8. **Before the base moves,** REQ-GIT-133's gates hold, with two changes: clause 5 stands in the place of the clean base, and
   the integration branch holding exactly one commit per landed session stands in the place of the ancestor check.
9. **An interruption** leaves the base branch and the folder's files either as they were or with the landing whole. The next
   launch finishes or undoes a landing cut between the two, and says which.
10. **Afterwards** the session's merge status is `merged` and its tree stays until the cleanup of REQ-GIT-135. A session that
    then changes files again returns to `ready`, and its next landing holds only what is new.
11. **Not offered.** Landing never pushes and opens no pull request. It is withheld from the inbound surface (REQ-MCP-123).

**Why, and what it costs.** The integration of REQ-GIT-124 to REQ-GIT-136 was specified and never built, and it starts an agent
for every merge. Most landings have no conflict, so the owner chose plain Git first. One commit per session keeps the base
branch short and a session easy to revert. What it costs: the steps inside a long session are not in the history; two
paths to keep working; and hooks a repository relies on do not see the commit until it is pushed.

**Recorded, not built.**

> **Narrows:** REQ-GIT-124, REQ-GIT-125, REQ-GIT-127, REQ-GIT-129, REQ-GIT-131, REQ-GIT-132, REQ-GIT-133

REQ-GIT-129's commit of a source's pending changes is replaced by clause 1's single commit; no source branch gains one.
REQ-GIT-126, REQ-GIT-128, REQ-GIT-130 and REQ-GIT-134 to REQ-GIT-136 stand as written.

*Raised by the owner, 2026-12-22; logged as [RQ-20261221-9T99AH](../request-records/rq-20261221-9t99ah.md).*
