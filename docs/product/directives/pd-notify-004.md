[Product directives](../directives.md) › PD-NOTIFY-004

<a id="pd-notify-004"></a>

### PD-NOTIFY-004 — while no Rotaris window has focus, four events reach the desktop

1. **The events.** While no window of Rotaris has focus, one desktop notification SHALL be sent when: a run waits for the
   user's answer (an approval, a question or a plan decision); a run ends, whichever session is focused; an `error` notice
   is published; a verified update is ready. A run that fails sends one notification and not two.
2. **What it shows.** The project's name, the session's name and the headline, and nothing else: no technical detail, no
   prompt text and no path, because a desktop may show it on a locked screen.
3. **Pressing it** brings forward the window that holds the project, opening one where none does, and focuses the session.
4. **One switch**, "Desktop notifications", stands in Settings › Appearance and is on by default. It is the
   preference `notifications/desktop`. Off, none is sent.
5. **Where the platform shows none**, nothing else changes: the bell and the acknowledgements carry every notice, no error
   is raised, and the switch says that this system shows no desktop notifications where the product can tell.

A run waiting for an answer is not a notice: in the window the sidebar states it (REQ-MONITOR-171, "needs you").

**Why, and what it costs.** The owner asked for all four events. A run that waits stands still until someone answers, so
it is the most costly event to miss, and the product had no way to say so outside its own window. What it costs: on
Windows a notification needs a Start Menu shortcut carrying the application's identity, so the portable build may show none.

**Built, 2026-12-22.** `main/desktop-notifications.ts` decides what is told. The behaviour on a real Windows and a real
Linux desktop is a manual check of the pull request; a captured or driven launch logs the text and shows none.

> **New:** no live requirement covers a notification outside the window. The preference is a row of the key registry.

*Raised by the owner, 2026-12-21; logged as [RQ-20261221-2XWN99](../request-records/rq-20261221-2xwn99.md).*
