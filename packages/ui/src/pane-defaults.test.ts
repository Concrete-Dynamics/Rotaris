import { describe, expect, it } from 'vitest';
import { GIT_PANE_MIN, GIT_RIGHT_DEFAULT } from './GitView.js';
import { OVERVIEW_LEFT_MIN, OVERVIEW_RIGHT_DEFAULT } from './OverviewView.js';
import { PROMPT_COLUMN_MIN } from './library/PromptsTab.js';
import { COMPOSER_DEFAULT_HEIGHT, TRANSCRIPT_MIN_HEIGHT } from './composer.js';
import { INSPECTOR_WIDTH, RUN_PANEL_WIDTH } from './WorkspaceView.js';
import { SIDEBAR_WIDTH } from './panel-widths.js';
import { DECLARED_PANE_LAYOUTS, declaredPaneLayouts, type PaneLayoutView, type PaneResetWrite } from './pane-defaults.js';

/** The record a reset writes for one view; a case that finds none is told which views it wrote instead. */
const written = (writes: readonly PaneResetWrite[], view: PaneLayoutView) => {
  const found = writes.find((write) => write.view === view);
  if (found === undefined) throw new Error('the reset wrote ' + writes.map((write) => write.view).join(', ') + ' and not ' + view);
  return found.layout;
};

/**
 * REQ-SHELL-070 (PD-SHELL-021, and PD-SHELL-022's sidebar): what "Reset panel sizes" writes over the stored records,
 * and which keys it may write at all. A case fails if a figure stops being the one the view itself declares — a copy
 * that drifted would restore a size no view calls its default — or if the reset writes the Workspace's key from a
 * record it never read.
 */
describe('the declared pane layouts a reset writes (REQ-SHELL-070)', () => {
  it('holds each view\'s own declared figure, and one finite size per registered pane', () => {
    expect(DECLARED_PANE_LAYOUTS.overview).toEqual({ version: 1, panes: 2, sizes: [OVERVIEW_LEFT_MIN, OVERVIEW_RIGHT_DEFAULT] });
    expect(DECLARED_PANE_LAYOUTS.git).toEqual({ version: 1, panes: 2, sizes: [GIT_PANE_MIN, GIT_RIGHT_DEFAULT] });
    expect(DECLARED_PANE_LAYOUTS.library).toEqual({ version: 1, panes: 2, sizes: [PROMPT_COLUMN_MIN * 2, PROMPT_COLUMN_MIN] });
    expect(DECLARED_PANE_LAYOUTS.workspace).toEqual({ version: 1, panes: 4, sizes: [TRANSCRIPT_MIN_HEIGHT, COMPOSER_DEFAULT_HEIGHT, RUN_PANEL_WIDTH, INSPECTOR_WIDTH] });
    expect(DECLARED_PANE_LAYOUTS.sidebar).toEqual({ version: 1, panes: 1, sizes: [SIDEBAR_WIDTH.defaultSize] });
    for (const layout of Object.values(DECLARED_PANE_LAYOUTS)) expect(layout.sizes).toHaveLength(layout.panes);
  });

  it('declares the sidebar\'s figure as the constant its own divider reads, so a drifted copy fails here (PD-SHELL-022)', () => {
    // `AppShell` draws the sidebar's divider with `SIDEBAR_WIDTH` and restores that constant's `defaultSize` on Home
    // and on a double-click, so the reset's record must carry the same constant and not a transcribed figure that
    // stopped being the width the sidebar calls its declared default.
    const declared = { version: 1 as const, panes: 1, sizes: [SIDEBAR_WIDTH.defaultSize] };
    expect(DECLARED_PANE_LAYOUTS.sidebar).toEqual(declared);
    expect(written(declaredPaneLayouts(), 'sidebar')).toEqual(declared);
  });

  it('keeps a collapsed side panel collapsed, and gives an open one its declared width', () => {
    const open = declaredPaneLayouts({ read: true, layout: { version: 1, panes: 4, sizes: [700, 150, RUN_PANEL_WIDTH, INSPECTOR_WIDTH] } });
    expect(written(open, 'workspace').sizes).toEqual([TRANSCRIPT_MIN_HEIGHT, COMPOSER_DEFAULT_HEIGHT, RUN_PANEL_WIDTH, INSPECTOR_WIDTH]);
    const collapsed = declaredPaneLayouts({ read: true, layout: { version: 1, panes: 4, sizes: [700, 150, 0, INSPECTOR_WIDTH] } });
    expect(written(collapsed, 'workspace').sizes).toEqual([TRANSCRIPT_MIN_HEIGHT, COMPOSER_DEFAULT_HEIGHT, 0, INSPECTOR_WIDTH]);
    // Nothing stored, or nothing the store could apply: every view is at the declared defaults.
    expect(written(declaredPaneLayouts({ read: true, layout: undefined }), 'workspace')).toEqual(DECLARED_PANE_LAYOUTS.workspace);
    expect(written(declaredPaneLayouts(), 'workspace')).toEqual(DECLARED_PANE_LAYOUTS.workspace);
  });

  it('leaves the Workspace out where the store refused the read, so a stored collapsed panel survives', () => {
    const refused = declaredPaneLayouts({ read: false });
    // A refused read is not "nothing is stored": the record may hold a side panel's zero, and the reset writes the
    // other layouts only rather than guess a width that would expand it. The sidebar carries no such state and, like
    // them, is written either way (PD-SHELL-022).
    expect(refused.map((write) => write.view)).toEqual(['overview', 'git', 'library', 'sidebar']);
    expect(refused.map((write) => write.layout)).toEqual([DECLARED_PANE_LAYOUTS.overview, DECLARED_PANE_LAYOUTS.git, DECLARED_PANE_LAYOUTS.library, DECLARED_PANE_LAYOUTS.sidebar]);
    // The layouts other than the Workspace's carry no state a read could inform, so they are written either way.
    expect(declaredPaneLayouts().map((write) => write.view)).toEqual(['overview', 'git', 'library', 'sidebar', 'workspace']);
  });
});
