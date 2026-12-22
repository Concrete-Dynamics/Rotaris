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

## Outcome — repaired 2026-12-23 (PD-CONFIG-017 revision 2)

The chain and its arrows are gone. The page states the assembly order once, as a strip whose separators (`›`,
`aria-hidden`), values and closing line stand in `--rt-text-secondary`, and every other small text of the page's new block
in `shell.css` does too. `theme-proof` was not run for the repair, on that host or another. The two theme preview texts the
note also recorded are not part of it and stand in
`docs/defects/two-theme-preview-texts-measure-under-the-text-floor-in-rotaris-dim-at-100-percent-scale-on-a-linux-host.md`.
