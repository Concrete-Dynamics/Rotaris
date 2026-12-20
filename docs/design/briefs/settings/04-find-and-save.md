[Settings — brief](../settings.md) › part 4 · [RQ-20261220-K7MG2J](../../../product/request-records/rq-20261220-k7mg2j.md)

## Audit 2026-12-20

View 6, `rotaris-dim`, built desktop on Linux. Iteration 1 (`9aba9c0b4414`) had no deterministic findings at
1400×900 or 1000×680. It captured Setup, not the transitions. The following are from `app:drive` at 1000×680.

1. **F1, save and change pages (REQ-CONFIG-270).** The earlier brief's §1 put Save above the rows. That did not
   put it outside their scroll area: scrolling Tools by 1100 moved the header from y=139 to −961. Selecting Models
   left it at −272. Keep the display heading and shared bar on one ruled line above an independent page scroller.
   Hold y=139 through both steps. Do not remount Save or its in-flight state when the page changes.
2. **F1/F3, Find (PD-CONFIG-012 §6).** Web search opened the top of a 4098-high Tools page. Reach the named row
   wherever mounted, without activating it. Keep a page fallback for conditional rows. Allow keyboard selection beyond
   the first match. C3/C4: `tool` put five results and their centred page names on different axes over 358 units of
   height. Align both lines to the same start, with the destination in secondary type and no gap between lines.
3. **F3, page selection (REQ-SHELL-153).** The later tint-only rule (shell audit C-18) hid the left rule announced
   to assistive technology. Restore it and keep the selected entry visible after a jump. The list needs 621 units
   in 491: tighten groups at short heights, never the control target. Keep the field outside the list's scroll area.
4. **C1, Setup (PD-CONFIG-012 §2).** Make the first blocker the primary action, distinguish it from optional setup,
   and signal which workspace figures are links. Preserve the existing order and the three lists, not extra cards.

Keep the mockup's medium display heading, aligned control heights and quiet ground per design §8. No changes to
configuration, navigation order or save scope. Other page interiors, non-Linux platforms and a full subjective
rubric review are outside this pass.

## Implementation

`layout-proof` now exercises the previously unmeasured interaction: Find → Keep going → toggle → scroll to end →
Models → Discard. `settings-content` checks the scrollable pane separately from `settings-body`. Find and Setup
use the same page-local anchors; if a row is absent, its page still opens. This is window-local navigation only
(R-135): no new operation for external callers.
