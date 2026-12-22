[Product directives](../directives.md) › PD-SHELL-023

<a id="pd-shell-023"></a>

### PD-SHELL-023 — the command palette also finds sessions, messages, changed files and artifacts

1. **What is searched.** From two characters on, the palette SHALL search the open project's sessions by name, what was said in them by
   the user and the agents, the files they changed by path, and the Library's artifacts by title and text. Reasoning and tool output are not searched.
   Archived sessions are; internal ones are not.
2. **How results stand.** Commands come first, as before. Results follow under the headings "Sessions", "Messages", "Files" and
   "Artifacts", at most five each, the best match first and then the newest. A result shows the matching text and names its session and its date.
   Under a heading with more, one row shows the rest of that kind.
3. **Selection.** The first command stays selected while one matches, otherwise the first result. A late result never
   moves the selection or takes the place of the row under it.
4. **Opening.** Return on a session or a message opens the session, a message at its row. A file opens the session's changes at that
   file, on its review page where it has one ([`PD-GIT-006`](pd-git-006.md#pd-git-006)). An artifact opens in the Library.
5. **All projects.** The last row, "Search all projects", widens this search to every project this machine has a session store for.
   Each result then names its project, and opening one opens that project as choosing it does. A store that cannot be read is
   named and left out; no store is changed by being searched. The next opening of the palette starts with the open project again.
6. **The index** is part of the project's session store and holds only text the store already holds, after redaction. Older sessions are added
   in the background without delaying a launch or a run; until that is done the palette says that older sessions are still
   being added. Deleting a session removes its text.
7. **Speed.** A keystroke is never held by a search. A result for an older text than the field holds is dropped.
8. **The field** reads "Type an action or search…". Its accessible name and the list's name both commands and results.
9. **Outside callers** cannot search (REQ-MCP-123).

**Why, and what it costs.** The session browser matches a name, a status and a branch, so finished work could be found only by
someone who remembered its first words. The owner chose the palette over the browser, the sidebar and a view of its own,
and the open project first, so that another client's work does not appear while a screen is shared. What it costs: a
larger session store, and a palette that is no longer commands alone.

**Recorded, not built.**

> **Narrows:** REQ-SHELL-051, REQ-SHELL-052

Its case is a query of two characters or more and the field's words; the commands' own matching stands. REQ-SHELL-048 is not
touched: a result is a place and not an action, so no other surface owes it.

*Raised by the owner, 2026-12-22; logged as [RQ-20261221-MR62N0](../request-records/rq-20261221-mr62n0.md).*
