## A full composer strip scrolls its actions out of the dock

The strip's density came from the dock's width at two fixed numbers, `tight` below 900 px and `narrow` below 700 px,
measured on the strip of 2026-09-18. The strip holds more now (the money chip, the delegation strategy, dictation, a
run's steer, pause and stop), so a dock just above 900 px drew every value and needed more width than it had. The
strip scrolled on its inline axis with the scrollbar hidden, and what did not fit was its end: the send pill when
idle, `Stop run` and the pill during a run. At a 1300 px window the idle strip needed 912 px in 898 px.

Reported 2026-12-02 by the owner with a screenshot ([R-141](../../product/requests.md#r-141)).

## Specs

`PD-CHAT-001` revision 3, which fixed the two widths, and its "The strip": every control stands in the dock.

## Relevant files

- `packages/ui/src/WorkspaceView.tsx` — `stripDensity`, the two thresholds, the strip's single row.
- `packages/ui/src/shell.css` — `.composer__strip`, the hidden inline scroll.

## Repaired — 2026-12-02

By `PD-CHAT-001` revision 5. The density is stepped from two measurements of the built strip
(`packages/ui/src/strip-density.ts`), and the strip is two regions: controls that shrink and scroll in their own box,
and actions pinned at the end that never shrink. The delegation strategy shortens at `tight` with its neighbours.

Evidence: `composer.test.ts`; the built app across ten window widths and a dock forced from 300 px to 902 px, idle
and running, no action outside the dock; `pnpm composer-proof`'s run step.
