## The theme registry carries a fourth theme no requirement registers

`THEMES` (`packages/contracts/src/theme/themes.ts`) holds **four** entries: `rotaris-dim`, `nocturne`, `high-contrast` and
**`dusk-light`**. REQ-SHELL-128 fixes three built-in themes and names them; no requirement, and no product directive,
mentions `dusk-light` anywhere in `docs/` (measured 2026-12-12: `grep -rn 'dusk-light' docs/` finds nothing). The theme
reached the build as part of the design language's 2026-11-14 revision (R-101, `docs/design/README/08`), which the
palettes were transcribed from — so the fourth theme is the design material's, adopted into code without the
requirement it displaces, while REQ-SHELL-128 still states that three are offered.

Visible consequence, 2026-12-12: Settings › Appearance (PD-SHELL-021) lists the registry, so it shows four themes where
REQ-SHELL-128 says three, and a plate states `Dusk Light`'s own planes and contrast like any other. Nothing here is a
defect of that page — it reads the registry, which is what REQ-SHELL-133 requires — and the plate is not the place to
settle it: registering a fourth theme is a directive, and removing one is a product decision.

The IC-2 bound that once stood over `rotaris-dim`/`nocturne`/`high-contrast` was discharged by `pnpm theme-proof` on
2026-09-04 (`AGENTS.md`), and `theme-proof` measures every registered theme; `dusk-light` passes it. So the gap is one of
registration, not of contrast.

## Specs

- **REQ-SHELL-128** (`docs/spec/12-desktop-shell-windows/04-transient-and-persistent-feedback-surfaces.md`): "Three
  built-in themes are offered in order: `rotaris-dim` (the default), `nocturne`, and `high-contrast`." The registry
  offers four.
- **REQ-SHELL-133**: the Settings theme control lists "every registered theme by its display label" — faithfully built,
  and the reason the fourth is visible at all.
- No back-pointer on REQ-SHELL-128 names a directive governing a fourth theme, and `docs/product/directives.md` holds no
  entry for one.

## Relevant files

- `packages/contracts/src/theme/themes.ts` — `THEME_NAMES` and `THEMES`: the fourth entry, its label, its description
  and its `DUSK_LIGHT` palette; `--rt-text-disabled` and `--rt-boundary-strong` are its own overrides in `palette(...)`.
- `packages/contracts/src/theme/static-contrast.ts` — measures every registered theme, `dusk-light` included.
- `packages/ui/src/settings/AppearanceSettings.tsx` (PD-SHELL-021) — draws the registry, so the fourth theme is stated on
  the page as a plate.
- `docs/spec/12-desktop-shell-windows/04-transient-and-persistent-feedback-surfaces.md` — REQ-SHELL-128's text.

*Noticed 2026-12-12 while building PD-SHELL-021; recorded, not repaired, and not classified (the paths that would
settle it are an amendment round or a directive, and neither is a builder's to take).*
