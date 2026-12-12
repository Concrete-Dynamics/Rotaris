# The mockups — one folder per surface, the drawn directions it was chosen from

`docs/design/mockup/` holds **drawn material that belongs to the record**: built HTML/CSS directions with rendered
screenshots at 1440×900, one folder per surface, written before that surface was built and kept beside the build it
produced. The mockups of a surface are **read for craft, never for structure** — a screen's structure comes from
`docs/spec/` (`REQ-SHELL-023` is canonical), and where a mockup and the specification disagree the specification
governs (`docs/design/README.md` §2, `AGENTS.md`). What they are read FOR is what a direction looks like: the
spacing, the rhythm, the proportions, the way a control is drawn beside its label.

`docs/design/mockup/rotaris-ui-mockup.dc.html` is the design material's own library file and is not a direction.

## What is in each folder

- **One folder per surface**, named for the surface, holding the directions drawn for it in the order they were made:
  `NN-<slug>.html` (the drawn direction), `NN-<slug>.png` (that direction rendered at 1440×900) and the stylesheet
  they share (`<surface>.css`). The last number is the direction that was **chosen**; the ones before it are the
  alternatives the choice was made against, kept so that a later change can see what else was on the table.
- **`model-persona/`** — choosing a model and a persona in the settings: five directions, of which Master/Detail
  (`01-master-detail.html`) is the favoured one, with its anti-slop and information-density passes beside it.
- **`appearance/`** — Settings › Appearance: four directions, of which the fourth (`04-entwurf.html`, the theme
  plates above the bands of reach) was approved and is what `PD-SHELL-021` builds.
- **`settings-review/`** — Settings › Review: four directions, of which the fourth (`04-entwurf.html`, the checks
  table beside the judgments and gates) was approved and is what `PD-CONFIG-018` builds; the three before it are the
  directions the choice was made against — `01-coverage-matrix`, `02-run-pipeline` and `03-rules-workbench`, each of
  which draws a figure nothing in the build writes. The one filled action the approved direction carries, "Gate
  kalibrieren", is **not built**, and the page says so where the action would stand: no probe runner, no writer of the
  gate's state and no event for it exist (REQ-TOOLS-159).
- **A mockup is evidence of a choice, not a requirement.** The directive or requirement a direction became is cited
  in the code that built it (`packages/ui/src/settings/AppearanceSettings.tsx` for `appearance/`,
  `packages/ui/src/settings/ReviewSettings.tsx` for `settings-review/`); a direction that became nothing says so here
  rather than being deleted.

## Keep it traversable

A folder here owes this README the moment it holds two directions' worth of subfolders (`tools/folder-indexes.mjs`,
`tools/folder-indexes.test.ts`): name the surface, say which direction was chosen, and cite what it became.
