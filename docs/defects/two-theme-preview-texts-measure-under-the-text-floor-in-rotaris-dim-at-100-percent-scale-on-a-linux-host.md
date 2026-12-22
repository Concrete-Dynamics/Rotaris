## Two theme preview texts measure under the text floor in rotaris-dim at 100 % scale on a Linux host

`theme-proof` reads two texts of the theme preview on Settings › Appearance, "Sidebar" and "Secondary / surface", at 4.47:1
in `rotaris-dim` at 100 % scale, under the 4.5:1 floor. At 125 % and above, and in every other theme, they pass. Measured
2026-12-22 on a developer's Ubuntu host under Xvfb, on the branch `feat-notification-bell`, which does not touch the page.
The hosted Linux runner reported neither in run `50948939508`, so the reading differs by host; the fonts are the likely
difference and were not compared. Whether the colour or the reading is at fault is not decided.

Split on 2026-12-23 from the note on the instruction page's chain arrows, which recorded both readings; the arrows are gone
under PD-CONFIG-017 revision 2, these two are not. Not repaired.

## Specs

REQ-SHELL-145's contrast floor, as `theme-proof` reads it.

## Relevant files

- `packages/ui/src/settings/appearance-figures.ts` — the preview's figures, "Secondary / surface" among them.
- `apps/desktop/scripts/theme-proof.mjs`, `apps/desktop/scripts/pixels.cjs` — the reading.
