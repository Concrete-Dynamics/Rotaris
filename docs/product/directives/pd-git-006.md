[Product directives](../directives.md) › PD-GIT-006

<a id="pd-git-006"></a>

### PD-GIT-006 — the Git view has a review page per session, where comments on lines go back to the session

1. **Where it is.** The Git view SHALL offer a review page for a session, opened from a worktree's row or node, and from the
   sidebar's "Ready to review" group ([`PD-SESSION-007`](pd-session-007.md#pd-session-007)). While it is open it stands in the place of the view's body, with one
   control back to it. It is a page of the Git view and not a seventh primary view.
2. **What it shows.** The files the session changed, each with its added and removed line counts; the whole diff of the
   chosen file; the session's checkpoints; and the landing of [`PD-GIT-008`](pd-git-008.md#pd-git-008). A diff here has no line cap: a large file is
   read when it is chosen, never cut. A binary file is named, with its sizes, and has no diff.
3. **Compared with what.** The changes are those between the session's start snapshot ([`PD-GIT-007`](pd-git-007.md#pd-git-007)) and its tree now, or
   between its last landing and its tree now. The user's own copied edits are therefore not among them. For a session that
   works in the project folder the page says that edits made there by hand since the start are included. A session with
   neither a snapshot nor a base revision on record has no diff, and the page says that its start was not recorded.
4. **Comments.** The user can write a comment on a line or a range of lines. Unsent comments are kept with the session and
   survive a restart. A comment whose lines changed since it was written says so and stays.
5. **Send.** One control sends every unsent comment as one prompt to the session, by the way any follow-up goes: at once
   when the session is at rest, queued when it runs. The prompt names, per comment, the file, the lines, the quoted text and
   the comment. Sent comments stay listed as sent.
6. **No undo.** The page offers no control that discards a file or a block. A rejected change is a comment, or a restore of
   a checkpoint, which the page's checkpoints offer as the view does (REQ-GIT-086 to REQ-GIT-090).
7. **Outside callers.** The page, its comments and its sending are withheld from the inbound surface (REQ-MCP-123).

**Why, and what it costs.** An agent's edits could be read only per agent and at most fifty lines at a time
([`PD-MONITOR-011`](pd-monitor-011.md#pd-monitor-011)), so nobody could read what a session had done before keeping it. Of an undo per file, an undo per
block and comments, the owner chose comments: the agent keeps the code consistent. What it costs: every round of comments
costs tokens and time, and the user leaves the conversation to review.

**Recorded, not built.**

> **Narrows:** REQ-GIT-076

Its case on REQ-GIT-076 is the body while a review page is open. [`PD-GIT-005`](pd-git-005.md#pd-git-005)'s is what the body holds otherwise.

*Raised by the owner, 2026-12-22; logged as [RQ-20261221-9T99AH](../request-records/rq-20261221-9t99ah.md).*
