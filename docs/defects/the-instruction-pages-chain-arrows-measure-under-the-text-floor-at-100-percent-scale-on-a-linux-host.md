## The instruction page's chain arrows measure under the text floor at 100 % scale on a Linux host

`theme-proof` reads the two `→` between "Built in", "File" and the next source on the Settings view's instruction page
(`settings-04`) under the 4.5:1 floor at 100 % scale: 4.26:1 in `nocturne` and 4.03:1 in `rotaris-dim`. In `rotaris-dim` at 100 %
two texts of the theme preview, "Sidebar" and "Secondary / surface", read 4.47:1. At 125 % and above, and in `high-contrast` at
every scale, all of them pass. Measured 2026-12-22 on a developer's Ubuntu host under Xvfb, on the branch
`feat-notification-bell`, which does not touch either page. The hosted Linux runner reported none of them at either pair in run
`50948939508`, so the reading differs by host; the fonts are the likely difference and were not compared. Whether the colour or
the reading is at fault is not decided.

The arrow is decoration (`aria-hidden`), and the proof holds every drawn text to the floor.

Recorded while repairing `theme-proof`'s reading of a toast; not repaired there.

## Specs

REQ-SHELL-145's contrast floor, as `theme-proof` reads it.

## Relevant files

- `packages/ui/src/settings/InstructionsFlow.tsx` — draws the arrow, `instr-flow__chain-arrow`.
- `packages/ui/src/shell.css` — gives it `--rt-text-tertiary`.
- `apps/desktop/scripts/theme-proof.mjs`, `apps/desktop/scripts/pixels.cjs` — the reading.
