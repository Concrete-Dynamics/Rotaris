# The notification bell, its panel and the acknowledgements — brief

**Status:** approved 2026-12-22
**Written:** 2026-12-22 by `design-ui` (brief), for [RQ-20261221-2XWN99](../../product/request-records/rq-20261221-2xwn99.md)
**Surface:** the **bell** and its **entries** ([`PD-NOTIFY-002`](../../product/directives/pd-notify-002.md#pd-notify-002)) and the **acknowledgements** that announce a notice; §7 row "Notification bell, acknowledgements"; mockup section `toast` for the acknowledgement's craft, none for the bell; nearest built code `packages/ui/src/Notice.tsx`, `Acknowledgements.tsx`, `UpdateIndicator.tsx`; theme `rotaris-dim`

It supersedes [`notice-banner.md`](notice-banner.md) for where a notice is drawn; that brief's update strings (its §6) stand.
Static mock and renders: [`notification-bell/`](notification-bell/).

## 1. Authority

| Id | The clause that binds here |
|---|---|
| [`PD-NOTIFY-002`](../../product/directives/pd-notify-002.md#pd-notify-002) | no banner; one bell after Sessions; the window's project and no-project entries, newest first; errors stay, two at most; open, settled, read, removed, repeated |
| [`PD-NOTIFY-003`](../../product/directives/pd-notify-003.md#pd-notify-003) | entries from an earlier start; which actions survive one |
| [`PD-NOTIFY-004`](../../product/directives/pd-notify-004.md#pd-notify-004) | the one switch in Settings › Appearance |
| [`PD-SHELL-005`](../../product/directives/pd-shell-005.md#pd-shell-005) rev. 4, [`PD-SHELL-018`](../../product/directives/pd-shell-018.md#pd-shell-018) | the update's one entry, changed in place; the title-bar indicator stays |
| REQ-NOTIFY-005, -035 to -039, -041, -043, -044 | headline and detail apart; left rule and glyph, no fill; copy; action; name and description; meter |
| REQ-NOTIFY-011 to -022, [`PD-NOTIFY-001`](../../product/directives/pd-notify-001.md#pd-notify-001) | the acknowledgement's lifetime, place, widths, focus rule, motion, and the pause under the pointer |
| REQ-SHELL-033, -058, -065, -144, -148, -149 | the bar's order; tooltip and description; the minimum window; contrast; focus ring; state never by colour alone |

**Departures from the mockup:** it draws no bell and no title-bar count; both come from the language alone.

**Left open, settled below:** the panel's size and grouping, the bell's count and mark, every string of §6.

## 2. Journeys that cross it

- **B1 — an error while I work.** When something fails, I want to see it without my page moving, so that I can act or go on. Notice → acknowledgement stays → its action, or close → the entry remains. Recover: the action; else Details and copy.
- **B2 — I was away.** When I return, I want to know what I missed. Count on the bell → panel, "New" on top → action or close → all read.
- **B3 — a background run ends.** Acknowledgement → "Open session", or later from the entry (REQ-NOTIFY-031, -032).
- **B4 — another project, no window.** One acknowledgement names the project → "Open project" → its bell holds the entry.
- **B5 — a condition ends.** The entry reads `Resolved`, its action goes, its acknowledgement closes.
- **B6 — the update.** Journeys U1 to U8 of [`title-bar-and-rail.md`](title-bar-and-rail.md) §2, with one entry in place of the banner.

Ruled out: approvals and questions keep their own surfaces; the bell carries none.

## 3. Content model and hierarchy

- **R1 the bell:** icon, unread count; the count is its primary.
- **R2 the panel:** heading, "Clear all", groups "New" and "Earlier", entries. A group with no entry is not drawn.
- **R3 an entry:** glyph, title (primary) with its repeat count, message, meter, session or project and age, the one action, Details, remove.
- **R4 an acknowledgement:** glyph, title, message, the one action, close.

**Difficult data:** a session name of 90 characters, a detail of 200 lines, 200 entries, a count of 200, the busiest title bar at 1000×680.

## 4. States

| Region | ideal | empty: first use | empty: cleared | empty: no results | filtered | cannot-show | loading | streaming / partial | error | success | disabled | permission-needed |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| R1 | bell and count | bell, no count | as first use | n/a: no search | n/a: no filter | n/a: always drawn | drawn without a count until the list arrives | n/a | an open error: `ph-bell-ringing` in the fail ink, and in its name | n/a | n/a | n/a |
| R2 | groups and entries | §6's empty sentence | as first use | n/a | n/a | list unreadable: starts empty (PD-NOTIFY-003 clause 5) | n/a: main pushes the list | n/a | n/a: entries carry errors | n/a | "Clear all" is absent with nothing to clear | n/a |
| R3 | as §3 | n/a | n/a | n/a | n/a | n/a | n/a | the update's meter (REQ-NOTIFY-043) | left rule while open | glyph `✓` | an action with its reason (`action.disabled`) | "Review hooks" opens the review |
| R4 | as §3 | n/a | n/a | n/a | n/a | n/a | n/a | n/a: a repaint is not announced | stays; left rule | glyph `✓` | n/a | n/a |

## 5. Interaction

- **Pattern:** a non-modal popover, here the **panel**. Escape, a press outside and the bell close it; focus returns to the bell.
- **Tab order:** bell after Sessions, before the window controls. In the panel: "Clear all", then per entry its action, Details, copy, remove. Initial focus is the panel's heading, so nothing is pressed by accident.
- **After a removal** focus moves to the next entry's remove control, else the previous one's, else the heading.
- **While the panel is open** its window shows no acknowledgement of a notice: those standing leave as it opens and new ones appear in the list alone. Leaving this way settles nothing (PD-NOTIFY-002 clause 8).
- **Command palette:** "Show notifications" and "Clear all notifications", without a shortcut: REQ-SHELL-049's list is closed.
- **No confirmation** on remove or "Clear all": nothing of the user's is lost, and the timeline keeps warnings and errors (REQ-NOTIFY-268).

## 6. Copy

| Where | String | Bound |
|---|---|---|
| Panel heading | `Notifications` | — |
| Bell, accessible name | `Notifications`, `Notifications, 3 unread`, `Notifications, 3 unread, an error is open` | the full number |
| Bell, drawn count | the number; above 99 `99+` | three characters |
| Groups | `New`, `Earlier` | — |
| Clear | `Clear all` | — |
| Empty | `No notifications for this project.` and `Failures, finished background runs and updates are listed here.` | — |
| Resolved | `Resolved 14:20`; on another day `Resolved 21 December` | — |
| Earlier start | `From an earlier start` | — |
| Age | `now`, `2 min`, `3 h`, `yesterday`, then the date | — |
| Remove, accessible name | `Remove “{title}”` | the full title |
| Another project | title `{project}: {title}`, action `Open project` | wraps |
| Switch | `Desktop notifications` — `When no Rotaris window has focus, tell me that a run needs an answer or has ended, that something failed, or that an update is ready.` | — |
| Switch, where the system shows none | `This system shows no desktop notifications. The bell in the title bar lists everything.` | — |
| Desktop notification, title | `A run needs your approval`, `A run has a question for you`, `A plan waits for your decision`, `Run completed`, `Run failed`, `Run stopped`, the error's title, `Rotaris 1.4.0 is ready` | — |
| Desktop notification, body | `{project} · {session}` | nothing else (PD-NOTIFY-004 clause 2) |

## 7. Accessibility obligations

- The bell's name carries count and open error; the changed icon shape carries it beside colour (REQ-SHELL-149).
- The stack keeps its polite `status` role; an error's acknowledgement is an `alert`. The panel is a `dialog` labelled by its heading, the entries a list, and nothing in it is live: every notice is announced once.
- An entry's name and description are REQ-NOTIFY-041's; "New" is a heading and not only weight.
- Focus rings inside the bounds (REQ-SHELL-148); every tooltip is also the description (REQ-SHELL-058).

## 8. Composition intent

Compact tier. One earned surface, the panel; entries are lines on it, parted by hairlines, never cards.
Relations: `notification-bell` `align-y` with `shell-title`'s controls; `notification-panel` `containment` in the viewport; `notification-entry-title` `text-fit`; every entry's title on one `align-x`; `acknowledgements` no overlap with the composer's Send.

| Region | 1400×900 | above 1180 | 1180–1080 | below 1080 | 1000×680 |
|---|---|---|---|---|---|
| R1 | icon and count | same | same | same; the update indicator gives way first (PD-SHELL-018) | same |
| R2 | fixed width at the right edge, height to the status strip, the list scrolls | same | same | same | covers the right part of the view, never moves it |
| R4 | top right, under the bell | same | same | same | clear of the composer |

## 9. Components

`Button` (ghost, compact, icon) for the bell and every control; the panel on `PopoverPanel`'s behaviour (focus, Escape, outside press), whose trigger is a composer strip button today and has to take another trigger; `MeterBar`; `ToggleSwitch`. **Gap:** the bell with its count, a proposal for `docs/design/README.md` §4.2.

## 10. Disagreements and gaps

1. **The corner**, ruled by the owner 2026-12-22: top right, newest on top (PD-NOTIFY-002 clause 12). REQ-NOTIFY-012's bottom right was right for a 4.2 s message; an error that stays covers the composer's Send at 1000×680 ([before](notification-bell/notification-bell-corner-bottom.png), [after](notification-bell/notification-bell-corner-top.png)).
2. **The panel takes the acknowledgements down**, ruled by the owner 2026-12-22 (PD-NOTIFY-002 clause 8).

## 11. Evidence plan

- `pnpm ui-review` over all views at 1400×900 and 1000×680, and 1181, 1179, 1081, 1079 wide for the bar.
- `pnpm app:drive`: publish by `notice.report`, `waitFor` `[data-testid="notification-bell"]`, `[data-testid="notification-panel"]`, `[data-testid="acknowledgement"]`; the update's faces by the face seam.
- Rubric rows to pass: F1 to F4, C1 to C9, D2 to D4, O1, O2.
- **Must move:** the view's top edge when a notice is published, from the banner's height to 0.
- **Must hold:** `rows-proof`'s 52, 112 and 30 px; the title bar's overflow at 1000 px, 0; the acknowledgement widths of REQ-NOTIFY-013 (`notice-proof`).
