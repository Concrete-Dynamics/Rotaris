import { t } from '@rotaris/i18n';
import { contrastRatio, parseOklch, type Theme } from '@rotaris/contracts';

/**
 * PD-SHELL-021 (R-150): the figures a theme plate states about a registered theme. The plate is the fourth drawn
 * direction of `docs/design/mockup/appearance/04-entwurf.png` — the theme's own name, its dark/light word, the four
 * planes it stacks and the three contrast pairs it holds — and every figure here is READ FROM THE THEME'S OWN TOKENS
 * rather than transcribed: the design draws Rotaris Dim at 18/21/24.5/28 % and 14.86/8.69/6.15, and the same numbers
 * come back out of `THEMES` because they are its values. A plate that carried the mockup's literals would keep
 * stating them after a theme changed, which is the drift this module exists to prevent.
 *
 * `parseOklch` and `contrastRatio` are `@rotaris/contracts`' own (`theme/colour.ts`, the pair
 * `theme/static-contrast.ts` measures the themes with), so the plate and the theme check cannot disagree about what a
 * ratio is. Nothing here draws and nothing here is a colour: `tools/check-theme-colours.mjs` keeps every literal
 * colour in `packages/contracts/src/theme`, and this module names tokens only.
 */

/** One step of the plane ladder: the plane's name, the token it paints and its own lightness, in per-cent. */
export interface PlaneStep {
  readonly label: string;
  readonly token: `--rt-${string}`;
  /** The token's lightness, or `null` where the theme's value is not a directly measurable OKLCH colour. */
  readonly lightness: number | null;
}

/** One contrast pair: what is measured on what, and the ratio between them. */
export interface ContrastFigure {
  readonly label: string;
  readonly foreground: `--rt-${string}`;
  readonly background: `--rt-${string}`;
  readonly ratio: number | null;
}

/**
 * The contrast axis the plates are drawn on: the mockup's `0–21:1`, the widest ratio any registered theme reaches
 * (`high-contrast` measures 20.2 on the ground). It is the plate bar's full width and the number the band's reach line
 * states, so a bar's length and the figure beside it are the same figure twice.
 *
 * It is the page's one figure that is no theme's token, and it is admissible because it is the AXIS and not a value of
 * any theme: 21:1 is the maximum the contrast-ratio definition can produce, the ratio black on white measures, so no
 * change to a registry, a token or a theme can make the figure stale. A theme past the axis is capped at its end
 * (`contrastAxisPercent`) — a bar drawn short, never a plate that lies. A floor themes had to MEET would belong to a
 * requirement, and REQ-SHELL-129's floors are read where they are stated; this is the scale they are read on.
 */
export const CONTRAST_AXIS_MAX = 21;

/** The four planes, in the order the design stacks them: the chrome recedes below the ground, the content is lit. */
const PLANES = [
  { get label() { return t('settings.appearanceFigures.sidebar'); }, token: '--rt-chrome' },
  { get label() { return t('settings.appearanceFigures.ground'); }, token: '--rt-bg' },
  { get label() { return t('settings.appearanceFigures.surface'); }, token: '--rt-surface' },
  { get label() { return t('settings.appearanceFigures.raised'); }, token: '--rt-surface-2' },
] as const satisfies readonly { readonly label: string; readonly token: `--rt-${string}` }[];

/** The three pairs REQ-SHELL-129's floors are read on, named as the design names them. */
const FIGURES = [
  { get label() { return t('settings.appearanceFigures.textGround'); }, foreground: '--rt-text', background: '--rt-bg' },
  { get label() { return t('settings.appearanceFigures.secondarySurface'); }, foreground: '--rt-text-secondary', background: '--rt-surface' },
  { get label() { return t('settings.appearanceFigures.tertiaryGround'); }, foreground: '--rt-text-tertiary', background: '--rt-bg' },
] as const satisfies readonly { readonly label: string; readonly foreground: `--rt-${string}`; readonly background: `--rt-${string}` }[];

/**
 * A token's own value, following the `var(--rt-…)` aliases one theme writes in terms of another exactly as
 * `static-contrast.ts` resolves them; `null` where the token is absent or an alias runs in a circle.
 */
function tokenValue(theme: Theme, token: `--rt-${string}`): string | null {
  const colours = theme.tokens.color as Readonly<Record<string, string>>;
  let value = colours[token];
  const seen = new Set<string>();
  while (typeof value === 'string' && value.startsWith('var(')) {
    const alias = /^var\((--rt-[^)]+)\)$/.exec(value)?.[1];
    if (alias === undefined || seen.has(alias)) return null;
    seen.add(alias);
    value = colours[alias];
  }
  return typeof value === 'string' ? value : null;
}

const percentOf = (value: string | null): number | null => {
  if (value === null) return null;
  try {
    return Math.round(parseOklch(value).l * 1000) / 10;
  } catch {
    return null;
  }
};

const ratioOf = (foreground: string | null, background: string | null): number | null => {
  if (foreground === null || background === null) return null;
  try {
    return Math.round(contrastRatio(foreground, background) * 100) / 100;
  } catch {
    return null;
  }
};

/** The theme's four plane lightnesses, in per-cent, one entry per plane whether its value can be read or not. */
export function planeLadder(theme: Theme): readonly PlaneStep[] {
  return PLANES.map((plane) => ({ label: plane.label, token: plane.token, lightness: percentOf(tokenValue(theme, plane.token)) }));
}

/** The theme's three contrast pairs, one entry per pair whether its value can be read or not. */
export function contrastFigures(theme: Theme): readonly ContrastFigure[] {
  return FIGURES.map((figure) => ({
    label: figure.label,
    foreground: figure.foreground,
    background: figure.background,
    ratio: ratioOf(tokenValue(theme, figure.foreground), tokenValue(theme, figure.background)),
  }));
}

/** A ratio as a share of the contrast axis, in per-cent — the plate bars' width. A figure beyond the axis is capped at it. */
export function contrastAxisPercent(ratio: number): number {
  return Math.max(0, Math.min(100, Math.round((ratio / CONTRAST_AXIS_MAX) * 1000) / 10));
}
