/**
 * Shared anchoring for the press-revealed picker panels (`SearchableSelect` in
 * `searchable-select.tsx`, `PopoverMenu` in `overlays.tsx`).
 *
 * Falsified cause: both pickers anchored their panel with
 * `bottom: viewportHeight - trigger.bottom` unconditionally, so the panel always
 * grew upward from the trigger's bottom edge. A trigger near the top of the
 * window (the run header's "Switch model…") pushed the panel past the viewport
 * top, where it clipped instead of flipping. The upward anchor is kept for
 * triggers with more room above (the composer's chips at the window bottom);
 * a trigger with at least as much room below now opens downward.
 */
export interface TriggerRect {
  readonly left: number;
  readonly bottom: number;
  readonly width: number;
  /**
   * The trigger's top edge. Given, an upward panel stands above the trigger, the CSS `margin-bottom` (`PANEL_GAP`) clear of
   * it, and the room above is measured from it (the searchable picker, PD-CONFIG-011 revision 2: its upward panel covered all
   * but the bottom border of the persona row it was opened from). Absent, the legacy anchor at the trigger's bottom edge.
   */
  readonly top?: number | undefined;
}

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

export interface PanelBox {
  readonly left: number;
  /** Set when the panel opens downward; mutually exclusive with `bottom`. */
  readonly top?: number | undefined;
  /** Set when the panel opens upward; mutually exclusive with `top`. */
  readonly bottom?: number | undefined;
  readonly minWidth: number;
  /** The free space on the chosen side, so the panel scrolls instead of clipping. */
  readonly maxHeight: number;
}

/** Gap between trigger and panel; the matching CSS margin carries it visually. */
export const PANEL_GAP = 4;
/** Minimum distance kept to the viewport edges. */
export const PANEL_MARGIN = 8;
/** A panel shorter than this is unusable — never report less, so it scrolls instead. */
export const PANEL_MIN_HEIGHT = 96;

/**
 * `panelWidth` is the panel's own width where it is wider than its trigger (a `PopoverPanel`), so its right edge stays in the
 * viewport too; absent, the panel is taken to be as wide as the trigger, which a menu's `minWidth` makes it at least.
 */
export function panelPlacement(trigger: TriggerRect, viewport: ViewportSize, panelWidth?: number): PanelBox {
  const width = Math.max(trigger.width, panelWidth ?? 0);
  const left = Math.max(
    PANEL_MARGIN,
    Math.min(trigger.left, Math.max(PANEL_MARGIN, viewport.width - width - PANEL_MARGIN)),
  );
  const minWidth = trigger.width;
  // The upward anchor: the panel's bottom edge sits at the trigger's top where it is given, else at its bottom edge (the
  // legacy anchor); the CSS `margin-bottom` supplies the visual gap either way.
  const above = trigger.top ?? trigger.bottom;
  const spaceAbove = above - PANEL_MARGIN;
  const spaceBelow = viewport.height - trigger.bottom - PANEL_MARGIN;
  if (spaceBelow >= spaceAbove) {
    return {
      left,
      top: trigger.bottom + PANEL_GAP,
      minWidth,
      maxHeight: Math.max(PANEL_MIN_HEIGHT, spaceBelow - PANEL_GAP),
    };
  }
  return {
    left,
    bottom: viewport.height - above,
    minWidth,
    maxHeight: Math.max(PANEL_MIN_HEIGHT, spaceAbove - PANEL_GAP),
  };
}
