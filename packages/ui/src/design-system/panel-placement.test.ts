import { describe, expect, it } from 'vitest';
import { PANEL_GAP, PANEL_MARGIN, PANEL_MIN_HEIGHT, panelPlacement } from './panel-placement.js';

describe('panelPlacement — the picker panels stay inside the viewport', () => {
  it('opens downward for a trigger near the top (the run header switch)', () => {
    const box = panelPlacement({ left: 300, bottom: 120, width: 150 }, { width: 1280, height: 800 });
    expect(box.top).toBe(120 + PANEL_GAP);
    expect(box.bottom).toBeUndefined();
    expect(box.maxHeight).toBe(800 - 120 - PANEL_MARGIN - PANEL_GAP);
    expect(box.minWidth).toBe(150);
  });

  it('opens upward for a trigger near the bottom (the composer chips), keeping the legacy anchor', () => {
    const box = panelPlacement({ left: 300, bottom: 760, width: 150 }, { width: 1280, height: 800 });
    expect(box.bottom).toBe(800 - 760);
    expect(box.top).toBeUndefined();
    expect(box.maxHeight).toBe(760 - PANEL_MARGIN - PANEL_GAP);
  });

  it('opens upward above a trigger whose top it is given, the usual gap clear of it (the searchable picker)', () => {
    // The panel's bottom edge stands at the trigger's top and the CSS margin-bottom keeps PANEL_GAP between them, as the
    // downward panel keeps PANEL_GAP below the trigger's bottom: the trigger it was opened from stays in view.
    const box = panelPlacement({ left: 300, top: 732, bottom: 760, width: 150 }, { width: 1280, height: 800 });
    expect(box.bottom).toBe(800 - 732);
    expect(box.top).toBeUndefined();
    expect(box.maxHeight).toBe(732 - PANEL_MARGIN - PANEL_GAP);
  });

  it('measures the room above from the trigger\'s top when it is given', () => {
    // 372 px above the top against 382 px below the bottom: down, where the legacy anchor (402 px to the bottom) chose up.
    expect(panelPlacement({ left: 300, top: 380, bottom: 410, width: 150 }, { width: 1280, height: 800 }).top).toBe(410 + PANEL_GAP);
    expect(panelPlacement({ left: 300, bottom: 410, width: 150 }, { width: 1280, height: 800 }).bottom).toBe(800 - 410);
  });

  it('clamps the left edge so a wide trigger never leaves the viewport', () => {
    const box = panelPlacement({ left: 1200, bottom: 120, width: 150 }, { width: 1280, height: 800 });
    expect(box.left).toBe(1280 - 150 - PANEL_MARGIN);
  });

  it('keeps a panel wider than its trigger inside the right edge (the inspector\'s agent select, PD-MONITOR-013)', () => {
    const box = panelPlacement({ left: 1100, bottom: 120, width: 150 }, { width: 1280, height: 800 }, 320);
    expect(box.left).toBe(1280 - 320 - PANEL_MARGIN);
    expect(box.minWidth).toBe(150);
  });

  it('never reports an unusable maxHeight', () => {
    const box = panelPlacement({ left: 8, bottom: 4, width: 100 }, { width: 200, height: 200 });
    expect(box.maxHeight).toBeGreaterThanOrEqual(PANEL_MIN_HEIGHT);
    expect(box.left).toBe(PANEL_MARGIN);
  });
});
