[Product directives](../directives.md) › PD-NOTIFY-002

<a id="pd-notify-002"></a>

### PD-NOTIFY-002 — a bell collects every notice, an acknowledgement announces it, and there is no banner

1. **No banner.** No window SHALL draw a notice as a banner, and no notice SHALL move the content of a view. The slot
   between the title bar and the view is gone. The terminal window's own banners (REQ-SHELL-089 to REQ-SHELL-094), the
   requirements board's (REQ-NOTIFY-181, REQ-NOTIFY-185) and the composer's "command not run" message are not this
   surface and stand.
2. **The list.** The application process SHALL keep every published notice as an entry of one ordered list. A later
   publication replaces nothing. Publications, changes and removals stay totally ordered (REQ-NOTIFY-033).
3. **The bell.** Each main window's title bar SHALL carry one bell, after Sessions and before the window controls. It
   opens a panel over the content. The bell carries the number of unread entries the panel would list and, while one of
   them is open (clause 7), a mark that is not told by colour alone. Pop-out windows carry no bell.
4. **Whose entries.** A panel lists the entries of its window's project and those that belong to no project, newest
   first. An entry names its session where it has one.
5. **Announcement.** A published notice SHALL also be shown once as an acknowledgement on REQ-NOTIFY-013's one surface,
   carrying the notice's title, message and action, in the window that holds its project, or in the last active main
   window for a notice of no project. For a project no window holds, the last active main window shows it, naming the
   project, with one action that opens the project; the entry waits unread for that project's bell. That acknowledgement
   closes when the action is pressed or a window comes to hold the project. What is published before a window can show it
   is announced once it can, a reloaded window included.
6. **Errors stay.** The acknowledgement of an `error` notice SHALL NOT expire (REQ-NOTIFY-020's non-expiring case) and
   SHALL survive a change of view. Every other one keeps REQ-NOTIFY-011's lifetime. At most two stay at once, so one
   place of REQ-NOTIFY-016's three is left; a third takes the place of the oldest, whose entry stays unread.
7. **Open and settled.** An `error` entry is open from its publication. An entry that states a lasting condition is
   settled only when the product finds the condition ended: it then reads `Resolved`, loses its action, counts as read
   and its acknowledgement closes. Any other error entry is also settled when the user closes its acknowledgement,
   removes the entry, or starts a run that clause 11 names it for. Bringing a session on screen closes the acknowledgement of its
   background notice, so one failure asks for attention once.
8. **Read.** Opening the panel marks which entries are new; closing it marks every entry it listed as read. Closing an
   acknowledgement by hand marks its entry read, except in another project's window (clause 5). While the
   panel is open its window shows no acknowledgement of a notice: those standing leave as it opens, which settles
   nothing, and a notice published meanwhile appears in the list alone.
9. **Removing.** An entry can be removed one by one. "Clear all" removes every listed entry except those that state a
   condition still holding.
10. **Repeats.** A notice with the severity, title, project and session of an entry not yet settled SHALL raise that
    entry's count, move it to the top, make it unread and renew its acknowledgement, and SHALL add no second entry. An
    entry that is neither an error nor a condition counts as settled here once it is read.
11. **Run start.** A run that starts closes the acknowledgements of the notices REQ-NOTIFY-029 names and marks their
    entries read. It removes none, and touches no notice of another project.
12. **The corner.** The acknowledgement stack stands at the top right of the window's content area, under the bell, with
    REQ-NOTIFY-012's margins; the newest is on top and earlier ones move down.
13. **What is a notice.** A routine success that carries no action and reports what the user just did in the window they
    did it in is an acknowledgement alone, as REQ-NOTIFY-003 allows. A failure, a refusal and an outcome with an action
    stay notices, and so do the two restores that name the checkpoint which undoes them (REQ-GIT-100, REQ-LIBRARY-171).

A rule that withholds a notice while another is current holds nothing back any more
([`PD-PROVIDER-003`](pd-provider-003.md#pd-provider-003) clause 3).

Where a live requirement or directive says "banner", "the current notice" or "the notice slot" of this surface, it is
read as the notice's entry, and its text on severity, glyph, title, message, detail, copy, action and progress governs
that entry.

**Why, and what it costs.** The banner held one notice and each new one replaced it: the run's outcome replaced the hooks
advisory one millisecond later (ADR-0049's first execution), the no-provider notice replaced a launch warning within a
second ([`PD-STARTUP-010`](pd-startup-010.md#pd-startup-010)), and a notice published during the first-launch setup was covered by it. It also pushed the
view down each time. What it costs: one more control in a title bar already measured at its minimum width; an `info`
notice that is missed for 4.2 s is seen only by opening the bell; and an error covers the upper right corner until closed.
The corner moved because an error that stays covered the composer's Send at 1000×680, drawn before anything was built
([brief](../../design/briefs/notification-bell.md) §10).
A project's failure is announced elsewhere only while no window holds that project, since the owner chose a list per project.

**Built, 2026-12-22.** The list is `main/notices.ts`, which window shows what `main/notice-windows.ts`, the bell and its panel
`packages/ui/src/NotificationBell.tsx`.

> **Supersedes:** REQ-NOTIFY-024, REQ-NOTIFY-026, REQ-NOTIFY-034, REQ-NOTIFY-040, REQ-NOTIFY-042, REQ-NOTIFY-259
> **Narrows:** REQ-NOTIFY-003, REQ-NOTIFY-012, REQ-NOTIFY-016, REQ-NOTIFY-017, REQ-NOTIFY-020, REQ-NOTIFY-021, REQ-NOTIFY-029, REQ-NOTIFY-035, REQ-NOTIFY-041, REQ-NOTIFY-043, REQ-NOTIFY-058, REQ-SHELL-024, REQ-SHELL-114
> **Extends:** REQ-NOTIFY-013, REQ-SHELL-033

Its case on REQ-SHELL-114 is where a notice is drawn and how many there are; [`PD-STARTUP-008`](pd-startup-008.md#pd-startup-008)'s is which dismissal
records a version, and the two do not meet. Its case on REQ-NOTIFY-020 is the action control beside the close control.

*Raised by the owner, 2026-12-21; logged as [RQ-20261221-2XWN99](../request-records/rq-20261221-2xwn99.md). Clause 12 and the second sentence of
clause 8 were put to the owner with the drawn brief and approved 2026-12-22.*
