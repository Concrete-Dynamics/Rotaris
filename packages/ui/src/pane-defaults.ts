import type { PaneLayout } from '@rotaris/contracts';
import { GIT_PANE_MIN, GIT_RIGHT_DEFAULT } from './GitView.js';
import { OVERVIEW_LEFT_MIN, OVERVIEW_RIGHT_DEFAULT } from './OverviewView.js';
import { PROMPT_COLUMN_MIN } from './library/PromptsTab.js';
import { COMPOSER_DEFAULT_HEIGHT, TRANSCRIPT_MIN_HEIGHT } from './composer.js';
import { INSPECTOR_WIDTH, RUN_PANEL_WIDTH } from './WorkspaceView.js';
import { SIDEBAR_WIDTH } from './panel-widths.js';

/** The five layouts REQ-SHELL-069 registers, keyed by the name of each `panels/{view}/state` key: the four views of REQ-SHELL-023, and since PD-SHELL-022 the sidebar's, which belongs to no view. */
export type PaneLayoutView = 'overview' | 'git' | 'library' | 'workspace' | 'sidebar';

/**
 * REQ-SHELL-070: the record each registered divider sits at when it is at its **declared default** — the figures
 * the views themselves fall back to when nothing is stored (each is that view's own exported constant, not a copy
 * of it, the sidebar's included: `SIDEBAR_WIDTH.defaultSize` from `panel-widths.ts`). Settings' "Reset panel
 * sizes" writes these over whatever was stored, which is why the result outlives the process: after a relaunch
 * the store still holds the declared defaults.
 *
 * The figure a view READS is its declared default — the Overview's right column, the Git view's right column, the
 * Prompts tab's left column, the Workspace's composer height and its two side-panel widths, and the sidebar's own
 * width (PD-SHELL-022). The other figures are the panes on the window's remainder, which no view reads and which
 * must still be one finite size per pane (`PaneLayoutSchema`), so each is written as that pane's own declared
 * minimum.
 *
 * The pane counts are REQ-SHELL-069's (`platform`'s `PANE_LAYOUT_PANES`: two for every view but the Workspace's
 * four, and one for the sidebar). A count that disagreed with it would make `readLayout` answer `undefined` — the
 * store ignores such a record — and the views would fall back to the same declared defaults, so a drift here
 * cannot mis-size a pane; `pane-defaults.test.ts` holds the figures themselves to the constants the views use.
 */
export const DECLARED_PANE_LAYOUTS: Readonly<Record<PaneLayoutView, PaneLayout>> = {
  overview: { version: 1, panes: 2, sizes: [OVERVIEW_LEFT_MIN, OVERVIEW_RIGHT_DEFAULT] },
  git: { version: 1, panes: 2, sizes: [GIT_PANE_MIN, GIT_RIGHT_DEFAULT] },
  library: { version: 1, panes: 2, sizes: [PROMPT_COLUMN_MIN * 2, PROMPT_COLUMN_MIN] },
  workspace: { version: 1, panes: 4, sizes: [TRANSCRIPT_MIN_HEIGHT, COMPOSER_DEFAULT_HEIGHT, RUN_PANEL_WIDTH, INSPECTOR_WIDTH] },
  // PD-SHELL-022 clause 1: the open sidebar's width, one pane; the figure is the constant its own divider reads
  // (`AppShell` passes `SIDEBAR_WIDTH` to `PaneDivider`, whose Home restores its `defaultSize`). The reset left it
  // out until docs/archive/defects/the-panel-reset-leaves-the-sidebars-stored-width-in-place.md was repaired.
  sidebar: { version: 1, panes: 1, sizes: [SIDEBAR_WIDTH.defaultSize] },
};

/**
 * The store's answer for the Workspace's record when the reset asks (`prefs.get` on `panels/workspace/state`).
 * `read: false` is a read that was **refused**, where the record is unknown, and not "nothing is stored": a store that
 * holds no record, or one it cannot apply, answers `read: true` with no `layout`, exactly as `readLayout` does.
 */
export type HeldWorkspaceLayout =
  | { readonly read: true; readonly layout: PaneLayout | undefined }
  | { readonly read: false };

/** One key REQ-SHELL-070's reset writes: the view whose `panels/{view}/state` key it is, and the record it takes. */
export interface PaneResetWrite {
  readonly view: PaneLayoutView;
  readonly layout: PaneLayout;
}

/**
 * REQ-SHELL-070's reset, per layout: the declared defaults, except that the Workspace's two side panels keep the
 * state they are in — a width of `0` is REQ-SHELL-097's collapsed panel, and the reset restores **sizes**, not which
 * panels are drawn (`WorkspaceView`'s panel toggles own that). A collapsed panel stays collapsed; an open one takes
 * its declared width. The other four carry no such state — the sidebar among them (PD-SHELL-022) — so they are
 * always written, in this list's order.
 *
 * `held` is the Workspace's record as the store answers it **at the press**, not this window's boot copy: a boot whose
 * read answered nothing would otherwise have the reset write declared widths over a stored collapsed panel's `0`
 * (`main.tsx` asks again for exactly this reason). Where that read is itself refused the Workspace is left out of the
 * list altogether — the reset cannot tell a collapsed panel from an open one, and either figure would take a state the
 * user set away. The caller writes exactly what this returns and moves exactly these views.
 */
export function declaredPaneLayouts(held: HeldWorkspaceLayout = { read: true, layout: undefined }): readonly PaneResetWrite[] {
  const writes: PaneResetWrite[] = [
    { view: 'overview', layout: DECLARED_PANE_LAYOUTS.overview },
    { view: 'git', layout: DECLARED_PANE_LAYOUTS.git },
    { view: 'library', layout: DECLARED_PANE_LAYOUTS.library },
    { view: 'sidebar', layout: DECLARED_PANE_LAYOUTS.sidebar },
  ];
  if (!held.read) return writes;
  const layout = held.layout;
  const side = (at: number, declared: number): number => (layout?.sizes[at] === 0 ? 0 : declared);
  const declared = DECLARED_PANE_LAYOUTS.workspace;
  writes.push({
    view: 'workspace',
    layout: { ...declared, sizes: [declared.sizes[0]!, COMPOSER_DEFAULT_HEIGHT, side(2, RUN_PANEL_WIDTH), side(3, INSPECTOR_WIDTH)] },
  });
  return writes;
}
