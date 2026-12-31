import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell.js';
import { clampPaneSize, PANE_DIVIDER_STEP, PaneDivider, paneSizeForDrag, paneSizeForKey, type PaneBounds } from './design-system/index.js';
import {
  fitPanelWidths, INSPECTOR_BOUNDS, panelGeometry, INSPECTOR_DIVIDER_NAME, panelBoundsIn, RUN_PANEL_BOUNDS, RUN_PANEL_DIVIDER_NAME, SIDEBAR_DIVIDER_NAME, SIDEBAR_WIDTH,
  BOTH_DOCKED_MIN_WIDTH, bothPanelsFit, storedPaneWidth, WORK_COLUMN_MIN,
} from './panel-widths.js';
import { WorkspaceView } from './WorkspaceView.js';
import type * as HostModule from './terminal/host.js';

// The transcript toolbar draws the terminal host's live counts through `useSyncExternalStore`, which a static render cannot
// serve; these tests read the Workspace's columns, so that control is drawn as nothing here (as cancel-paused.test.ts does).
vi.mock('./terminal/host.js', async (importOriginal) => ({ ...(await importOriginal<typeof HostModule>()), TerminalToolbarControl: () => null }));

/**
 * PD-SHELL-022 (R-156, the GitHub issue numbered 171): the sidebar, the Run panel and the inspector are widened by dragging the divider at
 * their inner edge, or by the keyboard on it, within their bounds, and the width survives a restart (REQ-SHELL-069). What a
 * unit test proves here is the arithmetic — the clamp, the drag, the keys, the fit against the window, the stored value read
 * back — and the markup each surface draws from a stored layout. The pointer and the focus are driven against the built
 * application (`pnpm app:drive`), since vitest has no DOM (design-system.test.ts says why).
 */
const bounds: PaneBounds = { min: 200, max: 400, defaultSize: 240 };

describe('PaneDivider arithmetic (REQ-SHELL-066/068)', () => {
  it('clamps a size into its bounds, in whole pixels, and a max below the min gives way to the min', () => {
    expect(clampPaneSize(100, bounds)).toBe(200);
    expect(clampPaneSize(999, bounds)).toBe(400);
    expect(clampPaneSize(250.6, bounds)).toBe(251);
    expect(clampPaneSize(Number.NaN, bounds)).toBe(240);
    expect(clampPaneSize(300, { min: 280, max: 100, defaultSize: 280 })).toBe(280);
  });

  it('a drag right grows a pane before the divider and shrinks a pane after it, never past the bounds', () => {
    expect(paneSizeForDrag(240, 50, 'before', bounds)).toBe(290);
    expect(paneSizeForDrag(240, 50, 'after', bounds)).toBe(200);
    expect(paneSizeForDrag(240, -500, 'before', bounds)).toBe(200);
    expect(paneSizeForDrag(240, -500, 'after', bounds)).toBe(400);
  });

  it('arrows move the divider 16 px, Home restores the declared default, other keys are not taken', () => {
    expect(PANE_DIVIDER_STEP).toBe(16);
    expect(paneSizeForKey('ArrowRight', 240, 'before', bounds)).toBe(256);
    expect(paneSizeForKey('ArrowLeft', 240, 'before', bounds)).toBe(224);
    expect(paneSizeForKey('ArrowRight', 240, 'after', bounds)).toBe(224);
    expect(paneSizeForKey('ArrowLeft', 240, 'after', bounds)).toBe(256);
    expect(paneSizeForKey('ArrowLeft', 205, 'before', bounds)).toBe(200);
    expect(paneSizeForKey('ArrowRight', 395, 'before', bounds)).toBe(400);
    expect(paneSizeForKey('Home', 380, 'before', bounds)).toBe(240);
    expect(paneSizeForKey('Enter', 240, 'before', bounds)).toBeNull();
    expect(paneSizeForKey('ArrowUp', 240, 'before', bounds)).toBeNull();
  });

  it('draws a focusable vertical separator whose name begins "Resize " and which states its value and bounds', () => {
    const html = renderToStaticMarkup(createElement(PaneDivider, { label: 'Resize the thing', size: 260, bounds, side: 'before', onCommit: () => undefined, testId: 'd' }));
    expect(html).toContain('role="separator"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-label="Resize the thing"');
    expect(html).toContain('aria-valuemin="200"');
    expect(html).toContain('aria-valuemax="400"');
    expect(html).toContain('aria-valuenow="260"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('data-ui-component="PaneDivider"');
    expect(html).toMatch(/title="Resize the thing: drag, or use the arrow keys\. Home or a double-click restores the default width\."/);
  });
});

describe('the three columns\' bounds and the stored width read back (PD-SHELL-022, REQ-SHELL-069)', () => {
  it('declares each column\'s default as its minimum, and names every divider "Resize …"', () => {
    expect(SIDEBAR_WIDTH).toEqual({ min: 232, max: 400, defaultSize: 232 });
    expect(RUN_PANEL_BOUNDS).toEqual({ min: 280, max: 480, defaultSize: 280 });
    expect(INSPECTOR_BOUNDS).toEqual({ min: 320, max: 560, defaultSize: 320 });
    for (const name of [SIDEBAR_DIVIDER_NAME(), RUN_PANEL_DIVIDER_NAME(), INSPECTOR_DIVIDER_NAME()]) expect(name).toMatch(/^Resize /);
  });

  it('reads a stored width tolerantly and restores the default over anything it cannot apply', () => {
    expect(storedPaneWidth(360, SIDEBAR_WIDTH)).toBe(360);
    expect(storedPaneWidth('360', SIDEBAR_WIDTH)).toBe(360);
    expect(storedPaneWidth(9000, SIDEBAR_WIDTH)).toBe(400);
    expect(storedPaneWidth(100, SIDEBAR_WIDTH)).toBe(232);
    for (const nothing of [undefined, null, 0, -5, Number.NaN, 'wide', {}]) expect(storedPaneWidth(nothing, SIDEBAR_WIDTH)).toBe(232);
  });
});

describe('fitPanelWidths keeps the work column readable at every window width (PD-SHELL-022 clause 2)', () => {
  it('leaves stored widths alone where they fit, and before the Workspace is measured', () => {
    expect(fitPanelWidths([400, 500], [true, true], 1600)).toEqual([400, 500]);
    expect(fitPanelWidths([400, 500], [true, true], 0)).toEqual([400, 500]);
  });

  it('narrows the inspector first, then the Run panel, never below either minimum, so the work keeps WORK_COLUMN_MIN', () => {
    // 1300 - 480 = 820 for the panels; 400 + 500 = 900 → the inspector gives 80.
    expect(fitPanelWidths([400, 500], [true, true], 1300)).toEqual([400, 420]);
    // 1100 - 480 = 620; the inspector stops at 320, the Run panel gives the rest down to 300.
    expect(fitPanelWidths([400, 500], [true, true], 1100)).toEqual([300, 320]);
    // Too narrow for both minimums: each stays at its minimum.
    expect(fitPanelWidths([400, 500], [true, true], 900)).toEqual([280, 320]);
    const [run, inspector] = fitPanelWidths([480, 560], [true, true], 1400);
    expect(1400 - run - inspector).toBeGreaterThanOrEqual(WORK_COLUMN_MIN);
  });

  it('gives way on the panel the user is not dragging', () => {
    expect(fitPanelWidths([400, 500], [true, true], 1300, 'inspector')).toEqual([320, 500]);
  });

  it('a folded panel or a drawer takes nothing', () => {
    expect(fitPanelWidths([480, 560], [true, false], 1000)).toEqual([480, 560]);
    expect(fitPanelWidths([480, 560], [false, true], 1000)).toEqual([480, 520]);
  });

  it('bounds a drag by what the work column and the other panel leave', () => {
    expect(panelBoundsIn(RUN_PANEL_BOUNDS, 1400, 320)).toEqual({ ...RUN_PANEL_BOUNDS, max: 480 });
    expect(panelBoundsIn(RUN_PANEL_BOUNDS, 1200, 320)).toEqual({ ...RUN_PANEL_BOUNDS, max: 400 });
    expect(panelBoundsIn(RUN_PANEL_BOUNDS, 900, 320)).toEqual({ ...RUN_PANEL_BOUNDS, max: 280 });
    expect(panelBoundsIn(RUN_PANEL_BOUNDS, 0, 320)).toEqual(RUN_PANEL_BOUNDS);
  });
});

describe('the two panels dock only where their minima and the work column\'s floor fit (PD-SHELL-022 clause 2; the review of PR 174)', () => {
  it('a Workspace too narrow for both panels keeps the floor by making the inspector the drawer (the review case)', () => {
    // The review's case: a 1400 px window — the width PD-SHELL-017 clause 5 docks both panels from — with the sidebar at
    // its 400 px maximum leaves the Workspace about 1000 px. Both minima (280 + 320) would leave the work column 400 px,
    // 80 under its floor, so the Workspace does not dock both: the inspector is the drawer as it is below 1400 px, and
    // the docked run panel leaves the work its floor.
    expect(fitPanelWidths([480, 560], [true, true], 1000)).toEqual([280, 320]);
    expect(1000 - 280 - 320).toBe(400); // the work column under the floor, were both docked
    expect(bothPanelsFit(1000)).toBe(false);
    const [run] = fitPanelWidths([480, 560], [true, false], 1000);
    expect(1000 - run).toBeGreaterThanOrEqual(WORK_COLUMN_MIN);
    // The boundary is both minima and the floor together: 280 + 320 + 480. At it both dock and the work keeps 480.
    expect(BOTH_DOCKED_MIN_WIDTH).toBe(1080);
    expect(bothPanelsFit(BOTH_DOCKED_MIN_WIDTH)).toBe(true);
    expect(bothPanelsFit(BOTH_DOCKED_MIN_WIDTH - 1)).toBe(false);
    expect(bothPanelsFit(1168)).toBe(true); // 1400 px window with the sidebar at its minimum (232)
    expect(bothPanelsFit(0)).toBe(true); // not yet measured
  });
});

describe('panelGeometry: what the Workspace draws and how far each divider goes (PD-SHELL-022 clause 2; review rounds 1 and 2)', () => {
  it('a divider beside a wide neighbour is not frozen: its bound counts the neighbour at its minimum, and the neighbour gives way', () => {
    // 1168 px Workspace, inspector stored at 560: round 1's bound (from the drawn inspector) was 280–280.
    const still = panelGeometry([280, 560], [true, true], 1168);
    expect(still.drawn).toEqual([280, 408]);
    expect(still.runBounds).toEqual({ ...RUN_PANEL_BOUNDS, max: 368 });
    const dragging = panelGeometry([280, 560], [true, true], 1168, { which: 'run', size: 368 });
    expect(dragging.drawn).toEqual([368, 320]);
    expect(1168 - dragging.drawn[0] - dragging.drawn[1]).toBe(WORK_COLUMN_MIN);
    // Released, WorkspaceView stores both as drawn at the commit ([368, 320]); drawn from that store, nothing moves.
    expect(panelGeometry([368, 320], [true, true], 1168).drawn).toEqual([368, 320]);
  });

  it('the mirror case: the inspector dragged wide beside a wide Run panel keeps its width after release (round 2)', () => {
    expect(panelGeometry([480, 320], [true, true], 1168).inspectorBounds).toEqual({ ...INSPECTOR_BOUNDS, max: 408 });
    expect(panelGeometry([480, 320], [true, true], 1168, { which: 'inspector', size: 408 }).drawn).toEqual([280, 408]);
    // Stored as drawn at the commit ([280, 408]), the next mount — a view switch, a restart — draws the same.
    expect(panelGeometry([280, 408], [true, true], 1168).drawn).toEqual([280, 408]);
    // A keyboard step from there is drawn, not swallowed, and leaves the Run panel where it stood.
    expect(panelGeometry([280, 408], [true, true], 1168, { which: 'inspector', size: 392 }).drawn).toEqual([280, 392]);
    expect(panelGeometry([280, 392], [true, true], 1168).drawn).toEqual([280, 392]);
  });

  it('with no drag in flight the stored widths are drawn again once the window has room (a cancelled drag leaves no width behind)', () => {
    expect(panelGeometry([280, 560], [true, true], 1168).drawn).toEqual([280, 408]);
    expect(panelGeometry([280, 560], [true, true], 1600).drawn).toEqual([280, 560]);
  });

  it('a panel that is not docked bounds nothing and takes nothing', () => {
    const g = panelGeometry([480, 560], [true, false], 1000);
    expect(g.drawn).toEqual([480, 560]);
    expect(g.runBounds.max).toBe(480);
    // An undocked inspector still reports a bound; at 1000 px what is left (240) is under its minimum, so the minimum stands.
    expect(g.inspectorBounds.max).toBe(INSPECTOR_BOUNDS.min);
    expect(panelGeometry([480, 560], [true, false], 1200).inspectorBounds.max).toBe(1200 - WORK_COLUMN_MIN - RUN_PANEL_BOUNDS.min);
  });
});

const ok = async () => ({ ok: true as const });
const workspace = (panelWidths?: readonly [number, number]) => renderToStaticMarkup(createElement(WorkspaceView, { session: null, rows: [], onSubmit: ok, onStop: ok, ...(panelWidths ? { panelWidths } : {}) }));
const shell = (over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(AppShell, { version: '0.0.0', workspacePath: '/w', home: '/h', sessionName: null, onChooseWorkspace: () => undefined, statusItems: [], ...over }));

describe('the Workspace draws its panels at the stored widths, each with its divider (PD-SHELL-022 clause 2)', () => {
  it('applies the stored widths and draws both dividers', () => {
    const html = workspace([400, 480]);
    expect(html).toContain('--rt-run-panel-width:400px');
    expect(html).toContain('--rt-inspector-width:480px');
    expect(html).toContain(`aria-label="${RUN_PANEL_DIVIDER_NAME()}"`);
    expect(html).toContain(`aria-label="${INSPECTOR_DIVIDER_NAME()}"`);
    expect(html).toContain('aria-valuenow="400"');
    expect(html).toContain('aria-valuenow="480"');
  });

  it('opens at the declared defaults with nothing stored, and clamps a stored width over the maximum', () => {
    expect(workspace()).toContain('--rt-run-panel-width:280px');
    expect(workspace()).toContain('--rt-inspector-width:320px');
    expect(workspace([9000, 9000])).toContain('--rt-run-panel-width:480px');
    expect(workspace([9000, 9000])).toContain('--rt-inspector-width:560px');
  });

  it('a folded panel draws no divider', () => {
    const html = workspace([0, 400]);
    expect(html).not.toContain(`aria-label="${RUN_PANEL_DIVIDER_NAME()}"`);
    expect(html).toContain(`aria-label="${INSPECTOR_DIVIDER_NAME()}"`);
  });
});

describe('the open sidebar takes its stored width and offers its divider (PD-SHELL-022 clause 1)', () => {
  // A static render reads the shell state's initial snapshot, the open sidebar; the folded rail drawing no divider is
  // AppShell's `!folded` guard, driven in the built application.
  it('applies a stored width and draws the divider only where a store receives the result', () => {
    const stored = shell({ sidebarLayout: { version: 1, panes: 1, sizes: [340] }, onSidebarLayout: () => undefined });
    expect(stored).toContain('--rt-sidebar-width:340px');
    expect(stored).toContain(`aria-label="${SIDEBAR_DIVIDER_NAME()}"`);
    expect(stored).toContain('aria-valuenow="340"');
    expect(shell()).toContain('--rt-sidebar-width:232px');
    expect(shell()).not.toContain(`aria-label="${SIDEBAR_DIVIDER_NAME()}"`);
  });

  it('a stored layout of the wrong shape restores the default width', () => {
    expect(shell({ sidebarLayout: { version: 1, panes: 1, sizes: [] }, onSidebarLayout: () => undefined })).toContain('--rt-sidebar-width:232px');
    expect(shell({ sidebarLayout: { version: 1, panes: 1, sizes: [9000] }, onSidebarLayout: () => undefined })).toContain('--rt-sidebar-width:400px');
  });
});
