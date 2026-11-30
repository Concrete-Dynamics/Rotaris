# Brief — the project chat card on the Overview

[`PD-ORCH-023`](../../product/directives/pd-orch-023.md#pd-orch-023) clause 6, R-136, 2026-11-29. The owner chose the
Overview for its place. Structure comes from the directive; the drawing comes from `docs/design/system`.

## What the card is for

One sentence typed, one or more sessions working, and a place that says when each is finished. The person should be
able to leave the Overview open and read the state of everything they asked for without opening a session.

## Where it stands

It leads the left column, above the metric band, because it is the one region of the Overview that takes input. With no
session yet it stands above the onboarding empty state, which is where a first ask is made. While no provider is
authenticated it is withheld: the empty state's one control then leads to Settings, and an ask could start nothing.

## Structure, top to bottom

1. **Head.** The kicker "Project chat" and, at the end of the row, the count: `n of 3 running`, with `· n queued`
   while any wait.
2. **In flight.** One row per spawn that waits or whose session has not been reported: status dot, the title as a
   link that opens the session, a `focused` tag on the one this window follows, and the state as a tag (`queued`,
   `starting`, `running`, `waiting`, `idle`). The band is absent while nothing is in flight.
3. **Ledger.** Entries oldest first in two columns: who (You, Coordinator, Session, Report, Notice) in the kicker
   style, then the entry. A spawn shows its title and state; a report shows the title as a link, the status as a tag
   in the state's tone, the stop reason and cost in mono, and the summary. The band scrolls on its own and follows its
   newest entry, so a long history leaves the metric band on the first screen.
4. **Composer.** A two-row text area and one secondary button, `Send`, which reads `Routing…` while the ask is
   routed. Enter sends and Shift+Enter breaks the line. A refusal is one line under the composer and the text is kept.

## States

| State | Drawing |
| --- | --- |
| first read pending | the sentence "Reading the project chat…" where the ledger will stand |
| nothing asked | one sentence saying what an ask does |
| read refused | the Overview's failed cell: one sentence, the refusal as selectable detail, `Read again` |
| routing | composer disabled, button reads `Routing…` |

## Language

`Card`, `StatusDot`, `Tag`, `TextArea` and `Button` from the design system; tokens by name; the root publishes the
layout contract `overview-project-chat` (its gap is `--rt-space-3`). "New session" stays the view's one filled control,
so `Send` is secondary.

## Not drawn

A setting for the parallel bound, a way to write to a running session from the chat, and a marker on chat-started
sessions in the sidebar. Each is named in the directive as later work.
