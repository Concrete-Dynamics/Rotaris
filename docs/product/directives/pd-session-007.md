[Product directives](../directives.md) › PD-SESSION-007

<a id="pd-session-007"></a>

### PD-SESSION-007 — sessions are grouped by state, titled by the small model, and can be renamed, pinned and archived

1. **The groups.** The sidebar's session list and the session browser SHALL show sessions under these headings, in this order, each session
   in the first that fits it, a group with no session not drawn:
   - **Needs you** — it waits for an answer, an approval or a plan decision, or it is paused;
   - **Running** — its status claims a live run;
   - **Ready to review** — it has a worktree of its own and changes not landed ([`PD-GIT-008`](pd-git-008.md#pd-git-008));
   - **Done** — every other session.
   Inside a group pinned sessions stand first, then the latest update first. Each row keeps its state in words.
2. **The sidebar's count** stays twelve. The groups fill it in their order, and what is left is counted under the list.
3. **Opening** a row focuses its session as before. A row of "Ready to review" also carries a control that opens its review page
   ([`PD-GIT-006`](pd-git-006.md#pd-git-006)), and until that page exists the Git view.
4. **The title.** After a new session's first prompt the small model SHALL write a title of three to six words in the prompt's
   language. Until it arrives, and where the call fails or no small model is set, the name is the start of the prompt, as
   before. It is written once. The call is a helper call ([`PD-MONITOR-007`](pd-monitor-007.md#pd-monitor-007)), its cost counts, and no run waits for it.
5. **Rename.** The user can give a session a name of at most 80 characters. The user's name is never replaced by the
   product. Emptying it returns the title.
6. **Pin.** A pinned session stands first in its group and is never archived by the product.
7. **Archive.** An archived session is not in the sidebar or in the browser's groups; the browser shows archived sessions
   on request and can bring one back. Archiving deletes nothing. The product archives a session of "Done" once it has landed and
   no window follows it, or 14 days after its last update. The user can archive any session that is not running. A new prompt
   in an archived session brings it back.
8. **The record.** The listing record of REQ-SESSION-030 gains the user's name, the title, whether it is pinned, when it was archived, and
   the number of files changed and not landed. The list reads nothing else (REQ-SESSION-042).
9. **Outside callers** can do none of this (REQ-MCP-123).

**Why, and what it costs.** The list was one row of time order, named by the cut start of a prompt, and grew without end. The owner
chose groups that tidy themselves over folders and over hand sorting. What it costs: a row moves when its state changes; one
small model call per session; and a session someone expects after two weeks is behind "archived", where the search of
[`PD-SHELL-023`](pd-shell-023.md#pd-shell-023) still finds it.

**Built in part, 2026-12-22: every clause but 4.** The record holds a place for the title and the label order reads it, and nothing
writes one yet. The control of clause 3 opens the Git view, since the review page does not exist. "Landed" is a worktree binding whose merge
status is `merged`, which no code sets yet.

> **Narrows:** REQ-SESSION-030, REQ-SESSION-154
> **Extends:** REQ-SESSION-042

Its case on REQ-SESSION-030 is the five fields of clause 8; [`PD-SESSION-001`](pd-session-001.md#pd-session-001)'s is three others. Its case on REQ-SESSION-154 is the
label alone: the user's name, else the title, else that requirement's order. [`PD-SHELL-016`](pd-shell-016.md#pd-shell-016) clause 3's order of the list gives way to clause 1.

*Raised by the owner, 2026-12-22; logged as [RQ-20261221-MR62N0](../request-records/rq-20261221-mr62n0.md).*
