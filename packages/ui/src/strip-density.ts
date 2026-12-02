/**
 * PD-CHAT-001 revision 5 (the strip fits what it holds, R-139): the composer strip's density is derived from
 * whether its controls FIT, measured on the built strip, and never from a width threshold.
 *
 * Revision 3 derived it from the dock's width at two fixed numbers (900 px, 700 px), measured on 2026-09-18
 * against the strip of that day. The strip has since gained the money chip, the delegation strategy, dictation
 * and a run's steer, pause and stop, and a model's name is as long as its provider made it — so a dock just
 * above 900 px drew every value, held more than it showed, and scrolled its trailing actions out of the box
 * with the scrollbar hidden (the owner's screenshot, 2026-12-02). A number measured once cannot know what a
 * strip holds today; the strip itself can.
 *
 * The model is a pure step over two measurements, so the rule is checkable without a DOM:
 *   - `natural`: the width the strip's two regions need at the density they are drawn in;
 *   - `room`: the width the strip has for them, the same at every density.
 * It steps one density poorer while the controls do not fit, and one richer once the richer density is known
 * to fit. What a density needs is learnt by drawing it — `needs` is that memory — and it is forgotten when
 * the content of the current density changes width, because then the richer ones changed too.
 */
export type StripDensity = 'full' | 'tight' | 'narrow';

/** Richest first: `tight` shortens the small fixed sets and the estimate, `narrow` additionally persona, model and money. */
export const STRIP_DENSITIES: readonly StripDensity[] = ['full', 'tight', 'narrow'];

/** Layout reports whole pixels for a scroll extent and fractions for a box; one pixel is the two disagreeing, never an overflow. */
export const STRIP_FIT_TOLERANCE = 1;

export interface StripFit {
  readonly density: StripDensity;
  /** The strip's natural width at each density it has been drawn in since its content last changed. */
  readonly needs: Readonly<Partial<Record<StripDensity, number>>>;
}

export interface StripMeasure {
  /** Width the controls and the actions need at the current density. */
  readonly natural: number;
  /** Width the strip has for both regions. */
  readonly room: number;
}

/** Unmeasured, the strip draws full: the first measurement lands before the first paint. */
export const STRIP_FIT_UNMEASURED: StripFit = { density: 'full', needs: {} };

export function fitStrip(prev: StripFit, measure: StripMeasure): StripFit {
  const { natural, room } = measure;
  const at = STRIP_DENSITIES.indexOf(prev.density);
  const known = prev.needs[prev.density];
  const contentChanged = known !== undefined && Math.abs(known - natural) > STRIP_FIT_TOLERANCE;
  const needs = contentChanged ? { [prev.density]: natural } : known === natural ? prev.needs : { ...prev.needs, [prev.density]: natural };
  const fits = (need: number) => need <= room + STRIP_FIT_TOLERANCE;

  let density = prev.density;
  if (!fits(natural)) {
    // `narrow` has nothing left to shorten: its controls region scrolls, and the actions stay pinned beside it.
    density = STRIP_DENSITIES[at + 1] ?? prev.density;
  } else if (at > 0) {
    const richer = STRIP_DENSITIES[at - 1]!;
    const need = needs[richer];
    // An unknown need is learnt by drawing it: the next measurement either keeps it or steps back and remembers why.
    if (need === undefined || fits(need)) density = richer;
  }
  return density === prev.density && needs === prev.needs ? prev : { density, needs };
}

/**
 * Reads the two measurements off the built strip. The controls region shrinks and scrolls (`flex: 0 1 auto`),
 * so its scroll extent is its natural width whether or not it fits; the actions region is pinned at the strip's
 * end by an auto margin, and that margin — the gap between the two boxes — is the room still unused.
 *
 * Both figures count the actions region. It is as wide as the density draws it (the estimate stands in it and
 * `tight` hides it), so a need stated for the controls alone would be compared against room a richer density
 * does not have: the strip would step richer, find the actions grown, step back, and repeat for ever (measured
 * on the first build of this revision, 2026-12-02, at a 900 px dock). Counted whole, the room is the strip's
 * own inner width and does not move with the density.
 */
export function measureStrip(controls: HTMLElement, actions: HTMLElement): StripMeasure {
  const actionsBox = actions.getBoundingClientRect();
  const slack = Math.max(0, actionsBox.left - controls.getBoundingClientRect().right);
  return { natural: controls.scrollWidth + actionsBox.width, room: controls.clientWidth + slack + actionsBox.width };
}
