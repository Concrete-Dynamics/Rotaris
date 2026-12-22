import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { bellReading } from './bell-reading.js';

/** A document with a bell whose panel is drawn a moment after the press, as React draws it. */
function page(open = false) {
  const state = { open, presses: 0, focus: 'composer' };
  const composer = { focus: () => { state.focus = 'composer'; } };
  const bell = { click: () => { state.presses += 1; state.focus = 'bell'; setImmediate(() => { state.open = !state.open; }); } };
  const document = {
    activeElement: composer,
    querySelector: (selector: string) => (selector.includes('notification-bell') ? bell : state.open ? {} : null),
  };
  const context = createContext({ document, setTimeout, state });
  const run = async (script: string): Promise<unknown> => await (runInContext(script, context) as Promise<unknown>);
  return { state, run };
}
const ENTRIES = '[data-testid="notification-panel"] [data-testid="notification-entry"]';

describe('a probe of the notification panel (PD-NOTIFY-002)', () => {
  it('opens the bell for the read, closes it and gives the focus back', async () => {
    const p = page();
    expect(await p.run(bellReading(ENTRIES, 'state.open'))).toBe(true);
    expect(p.state).toEqual({ open: false, presses: 2, focus: 'composer' });
  });

  it('leaves the panel standing for the picture taken next', async () => {
    const p = page();
    expect(await p.run(bellReading(ENTRIES, 'state.open', true))).toBe(true);
    expect(p.state).toMatchObject({ open: true, presses: 1 });
  });

  it('reads an open panel as it stands', async () => {
    const p = page(true);
    expect(await p.run(bellReading(ENTRIES, 'state.open'))).toBe(true);
    expect(p.state).toEqual({ open: true, presses: 0, focus: 'composer' });
  });

  it('lets readings of one instant take turns', async () => {
    const p = page();
    const script = bellReading(ENTRIES, 'state.open');
    expect(await Promise.all([p.run(script), p.run(script), p.run(script)])).toEqual([true, true, true]);
    expect(p.state).toMatchObject({ open: false, presses: 6 });
  });

  it('is the reading itself for every other selector', () => {
    expect(bellReading('.composer', 'READ')).toBe('READ');
  });
});
