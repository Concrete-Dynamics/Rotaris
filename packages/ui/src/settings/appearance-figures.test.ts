import { describe, expect, it } from 'vitest';
import { THEMES } from '@rotaris/contracts';
import { CONTRAST_AXIS_MAX, contrastAxisPercent, contrastFigures, planeLadder } from './appearance-figures.js';

/** The theme a case is about, by name; the registry is the only source. */
const theme = (name: 'rotaris-dim' | 'nocturne' | 'high-contrast' | 'dusk-light') => THEMES.find((t) => t.name === name)!;

/**
 * PD-SHELL-021 (R-150): the figures a theme plate states, read from the theme's own tokens. A case fails if a figure
 * stops being derived — a transcribed literal would keep stating the mockup after the theme moved.
 */
describe('the theme plates\' figures (PD-SHELL-021)', () => {
  it('reads the four planes of the default theme off its tokens, in the order the design stacks them', () => {
    expect(planeLadder(theme('rotaris-dim')).map((plane) => [plane.label, plane.lightness])).toEqual([
      ['Sidebar', 18], ['Ground', 21], ['Surface', 24.5], ['Raised', 28],
    ]);
  });

  it('reads the three contrast pairs the approved design states for Rotaris Dim', () => {
    expect(contrastFigures(theme('rotaris-dim')).map((figure) => figure.ratio)).toEqual([14.86, 8.69, 6.15]);
  });

  it('reads every registered theme — four planes and three pairs each, and none of them unreadable', () => {
    expect(THEMES).toHaveLength(4);
    for (const t of THEMES) {
      const planes = planeLadder(t);
      const figures = contrastFigures(t);
      expect(planes.map((plane) => plane.label)).toEqual(['Sidebar', 'Ground', 'Surface', 'Raised']);
      expect(figures.map((figure) => figure.label)).toEqual(['Text / ground', 'Secondary / surface', 'Tertiary / ground']);
      for (const plane of planes) expect(typeof plane.lightness).toBe('number');
      for (const figure of figures) expect(typeof figure.ratio).toBe('number');
    }
  });

  it('holds every pair above REQ-SHELL-129\'s text floor, which is what the figures are for', () => {
    for (const t of THEMES) for (const figure of contrastFigures(t)) expect(figure.ratio!).toBeGreaterThanOrEqual(4.5);
  });

  it('places a ratio on the contrast axis and never past its end', () => {
    expect(CONTRAST_AXIS_MAX).toBe(21);
    expect(contrastAxisPercent(0)).toBe(0);
    expect(contrastAxisPercent(14.86)).toBe(70.8);
    expect(contrastAxisPercent(CONTRAST_AXIS_MAX)).toBe(100);
    expect(contrastAxisPercent(30)).toBe(100);
  });
});
