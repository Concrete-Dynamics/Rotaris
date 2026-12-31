import { t } from '@rotaris/i18n';
import { clampPaneSize, type PaneBounds } from './design-system/index.js';

/**
 * PD-SHELL-022 (R-156, the GitHub issue numbered 171): the widths of the main window's three side columns — the sidebar, the
 * Workspace's Run panel and its inspector — are the user's, set by dragging the divider at the column's inner edge or by
 * the keyboard on it, and remembered per user (REQ-SHELL-069).
 *
 * Each column's declared default is the width the design draws it at (`--rt-sidebar-width`, PD-SHELL-017's
 * `RUN_PANEL_WIDTH` and `INSPECTOR_WIDTH`), and it is also its minimum: every one of the three was drawn and audited at
 * that width (PD-SHELL-016's view labels are never elided; the Run panel never scrolls sideways), and the issue asked for
 * room, not for less of it. The maximums keep the work beside them readable; `fitPanelWidths` keeps it so at every window
 * width as well, without changing what is stored.
 */
export const SIDEBAR_WIDTH: PaneBounds = { min: 232, max: 400, defaultSize: 232 };
export const RUN_PANEL_BOUNDS: PaneBounds = { min: 280, max: 480, defaultSize: 280 };
export const INSPECTOR_BOUNDS: PaneBounds = { min: 320, max: 560, defaultSize: 320 };
/** The narrowest the Workspace's work column is left by the two panels' dividers (PD-SHELL-022 clause 2). */
export const WORK_COLUMN_MIN = 480;

/**
 * The narrowest Workspace the two panels may both stand beside the work in: their declared minima and the work column's
 * floor together (PD-SHELL-022 clause 2). The window figure both panels dock from — 1400 px, PD-SHELL-017 clause 5 —
 * counts the sidebar at its minimum (232 px, so 1168 px of Workspace); a sidebar the user widened takes the difference
 * from the Workspace, so the Workspace's measured width, not the window's, decides whether both panels may stand.
 * Under this the inspector is the drawer, as it is below the window figure (the review of PR 174).
 */
export const BOTH_DOCKED_MIN_WIDTH = RUN_PANEL_BOUNDS.min + INSPECTOR_BOUNDS.min + WORK_COLUMN_MIN;

/**
 * Whether both panels may stand beside the work in a Workspace `containerWidth` px wide. An unmeasured Workspace (0)
 * says yes, and the first measurement corrects it.
 */
export function bothPanelsFit(containerWidth: number): boolean {
  return !(containerWidth > 0) || containerWidth >= BOTH_DOCKED_MIN_WIDTH;
}

/** The dividers' accessible names; REQ-SHELL-068 has each begin with "Resize ". */
export const SIDEBAR_DIVIDER_NAME = () => t('ui.panelWidths.resizeTheSidebar');
export const RUN_PANEL_DIVIDER_NAME = () => t('ui.panelWidths.resizeTheRunPanel');
export const INSPECTOR_DIVIDER_NAME = () => t('ui.panelWidths.resizeTheInspector');

/**
 * A stored width read back: a positive number inside the bounds, else the declared default (REQ-SHELL-069 restores the
 * defaults over anything it cannot apply). 0 is a folded Workspace panel (PD-SHELL-017 clause 5) and is answered by the
 * caller before this is asked; here it reads as nothing stored.
 */
export function storedPaneWidth(value: unknown, bounds: PaneBounds): number {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? clampPaneSize(n, bounds) : bounds.defaultSize;
}

/**
 * The widths the Workspace draws its two docked panels at, inside a Workspace `containerWidth` px wide: each the stored
 * width, narrowed where the two together would leave the work under `WORK_COLUMN_MIN` — the panel the user is not
 * dragging gives way first, the inspector before the Run panel otherwise — and never below its own minimum. A folded or
 * drawer panel (`shown` false) takes nothing. The stored widths are not changed: a window made wider again shows them.
 * A container not yet measured (0) leaves the stored widths as they are.
 */
export function fitPanelWidths(
  widths: readonly [number, number],
  shown: readonly [boolean, boolean],
  containerWidth: number,
  dragging: 'run' | 'inspector' | null = null,
): readonly [number, number] {
  let run = clampPaneSize(widths[0], RUN_PANEL_BOUNDS);
  let inspector = clampPaneSize(widths[1], INSPECTOR_BOUNDS);
  if (!(containerWidth > 0)) return [run, inspector];
  const room = containerWidth - WORK_COLUMN_MIN;
  const used = () => (shown[0] ? run : 0) + (shown[1] ? inspector : 0);
  const order: ReadonlyArray<'run' | 'inspector'> = dragging === 'inspector' ? ['run', 'inspector'] : ['inspector', 'run'];
  for (const which of order) {
    const over = used() - room;
    if (over <= 0) break;
    if (which === 'run' && shown[0]) run = Math.max(RUN_PANEL_BOUNDS.min, run - over);
    if (which === 'inspector' && shown[1]) inspector = Math.max(INSPECTOR_BOUNDS.min, inspector - over);
  }
  return [run, inspector];
}

/**
 * The widest a docked panel may be dragged to inside the Workspace: its own maximum, or what the work column's minimum and
 * the other panel leave — never below its minimum. The Workspace passes the other panel's MINIMUM (or 0 when it is not
 * docked), since that panel gives way to the drag (`fitPanelWidths`); passing its drawn width froze a divider at its
 * minimum beside a wide neighbour (the first review of PD-SHELL-022).
 */
export function panelBoundsIn(bounds: PaneBounds, containerWidth: number, other: number): PaneBounds {
  if (!(containerWidth > 0)) return bounds;
  return { ...bounds, max: Math.max(bounds.min, Math.min(bounds.max, containerWidth - WORK_COLUMN_MIN - other)) };
}

/** What the Workspace draws: each docked panel's width, and how far each divider may be dragged (PD-SHELL-022 clause 2). */
export interface PanelGeometry {
  readonly drawn: readonly [number, number];
  readonly runBounds: PaneBounds;
  readonly inspectorBounds: PaneBounds;
}

export function panelGeometry(
  stored: readonly [number, number],
  docked: readonly [boolean, boolean],
  containerWidth: number,
  drag: { readonly which: 'run' | 'inspector'; readonly size: number } | null = null,
): PanelGeometry {
  const wanted: readonly [number, number] = [drag?.which === 'run' ? drag.size : stored[0], drag?.which === 'inspector' ? drag.size : stored[1]];
  return {
    drawn: fitPanelWidths(wanted, docked, containerWidth, drag?.which ?? null),
    runBounds: panelBoundsIn(RUN_PANEL_BOUNDS, containerWidth, docked[1] ? INSPECTOR_BOUNDS.min : 0),
    inspectorBounds: panelBoundsIn(INSPECTOR_BOUNDS, containerWidth, docked[0] ? RUN_PANEL_BOUNDS.min : 0),
  };
}
