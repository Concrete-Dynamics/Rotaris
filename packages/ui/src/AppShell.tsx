import { t } from '@rotaris/i18n';
import { useWorded } from './i18n.js';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PRIMARY_VIEWS, VIEW_GROUPS, type NoticeAction, type NoticeEntry, type PaneLayout, type ViewId } from '@rotaris/contracts';
import type { AcknowledgementStore } from '@rotaris/ui-core';
import { NavRail, type NavRailSessions } from './NavRail.js';
import { WorkspaceChip } from './WorkspaceChip.js';
import { StatusStripItem } from './StatusStripItem.js';
import { useShellState } from './shell-state.js';
import { Acknowledgements } from './Acknowledgements.js';
import { NotificationBell } from './NotificationBell.js';
import { ImprovementActivity } from './ImprovementActivity.js';
import { UpdateIndicator } from './UpdateIndicator.js';
import { WindowControls } from './WindowControls.js';
import { CommandPalette } from './commands/CommandPalette.js';
import { KeyboardHelp } from './commands/KeyboardHelp.js';
import { commandById, detectPlatform, type CommandContext } from './commands/registry.js';
import { useCommandShortcuts } from './commands/useCommandShortcuts.js';
import { Button as DesignButton, PaneDivider, layoutContractAttributes, type UiLayoutContract } from './design-system/index.js';
import { SIDEBAR_DIVIDER_NAME, SIDEBAR_WIDTH, storedPaneWidth } from './panel-widths.js';
import type { StripItem } from './composer.js';

const SHELL_LAYOUT = {
  root: { id: 'shell-root', relations: [{ kind: 'containment' }, { kind: 'viewport-scroll', axis: 'both', expected: false }] },
  title: { id: 'shell-title', relations: [{ kind: 'containment', target: 'shell-root' }] },
  body: { id: 'shell-body', relations: [{ kind: 'containment', target: 'shell-root' }] },
  view: { id: 'shell-primary-view', relations: [{ kind: 'containment', target: 'shell-body' }] },
  status: { id: 'shell-status', relations: [{ kind: 'containment', target: 'shell-root' }, { kind: 'align-x', target: 'shell-title', edge: 'left' }, { kind: 'equal-width', target: 'shell-title' }] },
} satisfies Record<string, UiLayoutContract>;

/**
 * REQ-SHELL-024 as PD-NOTIFY-002 narrows it — vertical layout, top to bottom: title bar; the navigation sidebar beside the active view
 * (PD-SHELL-016: the views under their groups, the workspace's sessions, Settings
 * at the foot; folded, it is the rail); status strip. REQ-SHELL-048/049 (Part W): the ONE shortcut handler is
 * `useCommandShortcuts` over the command registry — Ctrl+1..6 (PD-SHELL-015, in PD-SHELL-016's order), Ctrl+K, Ctrl+,,
 * Ctrl+L, Ctrl+Return, F1 — and the two application-modal dialogs (the
 * palette, the keyboard help) are mounted here, once per main window.
 *
 * PD-NOTIFY-002: notices are the title bar's bell (`NotificationBell.tsx`) and the acknowledgements that announce them; no
 * notice moves a view. A view body is supplied by the caller through `views`.
 */
/**
 * REQ-SHELL-038/039: a strip item, built by `stripItems` (`composer.ts`) — inert text with its accessible name and its
 * tooltip as its accessible description, the one link (the workspace path), or the spacer between the branch and the flags.
 */
export type StatusItem = StripItem;

export interface AppShellProps {
  readonly version: string;
  /**
   * Stage B — the ABSOLUTE workspace path, as main resolved it, not a label: REQ-WORKSPACE-149's
   * rules 1 and 2 are display rules, and the tooltip, the accessible description and anything handed
   * to the platform must carry the full path, so the collapsing and the shortening happen at the
   * surface that draws them rather than before they get here.
   */
  readonly workspacePath: string;
  /** The user's home directory, from `shell.hello` — rule 1's `~`; absent means no collapsing. */
  readonly home?: string | undefined;
  /** PD-WORKSPACE-011: the window stands on the general workspace. */
  readonly generalWorkspace?: boolean | undefined;
  /** REQ-WORKSPACE-017's session half; `—` is drawn for its absence, which is all this product has. */
  readonly sessionName?: string | null | undefined;
  /**
   * REQ-SHELL-035: activating the chip opens the chooser flow of REQ-SHELL-021 (`workspace.choose`).
   * `newWindow` is `PD-SHELL-001`'s add route, true when the secondary-activation modifier was held.
   */
  readonly onChooseWorkspace?: ((newWindow: boolean) => void) | undefined;
  readonly statusItems: readonly StatusItem[];
  readonly views?: Partial<Record<ViewId, ReactNode>>;
  /** PD-NOTIFY-002: the entries of this window's bell, mirrored from main's store, newest first. */
  readonly notices?: readonly NoticeEntry[] | undefined;
  /** What the user did to them: read them (clause 8), removed them (clause 9), closed one's acknowledgement (clause 7). */
  readonly onNoticesRead?: ((noticeIds: readonly number[]) => void) | undefined;
  readonly onNoticesRemove?: ((noticeIds: readonly number[]) => void) | undefined;
  readonly onNoticeClose?: ((noticeId: number) => void) | undefined;
  /** Clause 5: open the project of a notice announced here because no window holds it. */
  readonly onNoticeOpenProject?: ((noticeId: number) => void) | undefined;
  /** REQ-NOTIFY-044: the closed action vocabulary; the renderer root dispatches a member. */
  readonly onAction?: ((action: NoticeAction) => void) | undefined;
  /** REQ-NOTIFY-013 / REQ-SHELL-112: this window's ONE transient stack. */
  readonly acknowledgements?: AcknowledgementStore | undefined;
  readonly onOpenSessions?: (() => void) | undefined;
  /** PD-SHELL-016 clause 3: the sidebar's sessions and its start control; absent, the sidebar draws its views alone. */
  readonly sidebarSessions?: NavRailSessions | undefined;
  /** ADR-0048 (Part W): the application-modal registration with main's window registry (`window.modality`). */
  readonly onModality?: ((active: boolean) => void) | undefined;
  /**
   * REQ-WORKSPACE-106 / ADR-0048: a non-modal, window-level dialog — the project setup consent dialog. Drawn in the
   * rail-and-view region, at its top corner, so it is shown in every view and stands below the title bar's controls;
   * until 2026-10-02 it was fixed at the window's corner, over them
   * (`docs/archive/defects/the-project-setup-dialog-is-drawn-over-the-title-bar-window-controls.md`). Where it may stand
   * over the view's own controls was OQ-187, ruled 2026-10-06 (R-071): this floating placement is accepted, lying over
   * the view's top corner while it is open.
   */
  readonly windowDialog?: ReactNode;
  /**
   * PD-SHELL-022 clause 1: the open sidebar's width as stored per user — a one-pane layout under `panels/sidebar/state`
   * (REQ-SHELL-069 as the directive extends it) — and the layout the user settled on, to be stored. Absent, the sidebar
   * stands at its declared default and has no divider.
   */
  readonly sidebarLayout?: PaneLayout | undefined;
  readonly onSidebarLayout?: ((layout: PaneLayout) => void) | undefined;
  /** PD-SHELL-003: the main window's product-drawn frame. */
  readonly windowControls?: {
    readonly maximized: boolean;
    readonly onMinimize: () => void;
    readonly onToggleMaximize: () => void;
    readonly onClose: () => void;
  } | undefined;
}

/**
 * PD-SHELL-016 clause 5: below this window width the sidebar is drawn as the rail unless the user opened it. The figure
 * is the width at which the open sidebar leaves the Workspace's transcript column what the rail left it at 1440: the
 * sidebar's 232, the agents pane's 260 and the inspector's 300 from 1600 leave 808 px, against 792 with the rail at 1440.
 * Below it the rail is the default, so the transcript and the composer never pay for the sidebar unless the user opens
 * it (the 2026-11-14 critique's C-01). Revisions 2 to 4 drew the agents pane in the sidebar and stood this at 1440;
 * revision 5 withdrew that dock and the figure with it.
 */
export const SIDEBAR_FOLD_BELOW = 1600;
const narrowQuery = `(max-width: ${SIDEBAR_FOLD_BELOW - 1}px)`;
function subscribeNarrow(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const media = window.matchMedia(narrowQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
function readNarrow(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(narrowQuery).matches;
}

/**
 * Runs `fn` now if it can do its work now, and otherwise two frames on, once a view switch has painted and the surface
 * it needs is mounted. The immediate attempt is not an optimisation: Ctrl+L and Ctrl+Return are usually pressed while
 * the Workspace view is already showing, and deferring them there would let the very next keystroke reach whatever
 * held focus before — the caret has to arrive within the same turn the chord did (REQ-CHAT-002).
 */
function nowOrAfterMount(fn: () => boolean): void {
  if (fn()) return;
  requestAnimationFrame(() => requestAnimationFrame(() => { fn(); }));
}

/** The composer's input, once the Workspace view holds it. */
function composerInput(): HTMLTextAreaElement | null {
  return document.querySelector<HTMLTextAreaElement>('.composer__input');
}

/**
 * The command context over the shell state — the registry's commands run against this. `focusComposer`, `submitRun`
 * and `openTranscriptSearch` wait for the Workspace view to mount (the views are mounted by name); `submitRun` submits
 * only while the composer's registration says its send control is enabled (REQ-SHELL-049), otherwise it does nothing;
 * `openTranscriptSearch` calls the opener the transcript pane registered (REQ-CHAT-074).
 */
export function useCommandContext(): CommandContext {
  const activeView = useShellState((s) => s.activeView);
  return useMemo<CommandContext>(() => ({
    activeView,
    switchView: (id) => useShellState.getState().switchView(id),
    openSettings: (category) => useShellState.getState().openSettings(category),
    openLibrary: (tab) => useShellState.getState().openLibrary(tab),
    openPalette: () => useShellState.getState().openPalette(),
    openKeyboardHelp: () => useShellState.getState().openKeyboardHelp(),
    openNotifications: () => useShellState.getState().setNotificationsOpen(true),
    focusComposer: () => nowOrAfterMount(() => { const input = composerInput(); if (!input) return false; input.focus(); return true; }),
    submitRun: () => nowOrAfterMount(() => { const composer = useShellState.getState().composer; if (!composer) return false; if (composer.enabled) composer.submit(); return true; }),
    openTranscriptSearch: () => nowOrAfterMount(() => { const open = useShellState.getState().transcriptSearch; if (!open) return false; open(); return true; }),
  }), [activeView]);
}

const NO_NOTICES: readonly NoticeEntry[] = [];

export function AppShell({ version, workspacePath, home, generalWorkspace, sessionName, onChooseWorkspace, statusItems, views = {}, notices = NO_NOTICES, onNoticesRead, onNoticesRemove, onNoticeClose, onNoticeOpenProject, onAction, acknowledgements, onOpenSessions, sidebarSessions, onModality, windowControls, windowDialog, sidebarLayout, onSidebarLayout }: AppShellProps) {
  const activeView = useShellState((s) => s.activeView);
  const switchView = useShellState((s) => s.switchView);
  const sidebarFolded = useShellState((s) => s.sidebarFolded);
  const toggleSidebar = useShellState((s) => s.toggleSidebar);
  const narrow = useSyncExternalStore(subscribeNarrow, readNarrow, () => false);
  const folded = sidebarFolded ?? narrow;
  // PD-SHELL-022 clause 1: the open sidebar's width, the user's; the drag's width while one is in flight.
  const stored = storedPaneWidth(sidebarLayout?.sizes[0], SIDEBAR_WIDTH);
  const onLayout = onSidebarLayout;
  const [dragged, setDragged] = useState<number | null>(null);
  const width = dragged ?? stored;
  const paletteOpen = useShellState((s) => s.paletteOpen);
  const helpOpen = useShellState((s) => s.helpOpen);
  const improvementAnalysis = useShellState((s) => s.improvementAnalysis);
  const updateState = useShellState((s) => s.updateState);
  const closePalette = useShellState((s) => s.closePalette);
  const closeKeyboardHelp = useShellState((s) => s.closeKeyboardHelp);
  const notificationsOpen = useShellState((s) => s.notificationsOpen);
  // Clause 8: closing the panel reads what it listed; opening it takes this window's announcements down.
  const showNotifications = useCallback((open: boolean) => {
    if (!open && useShellState.getState().notificationsOpen) {
      const unread = notices.filter((e) => !e.read).map((e) => e.id);
      if (unread.length > 0) onNoticesRead?.(unread);
    }
    useShellState.getState().setNotificationsOpen(open);
  }, [notices, onNoticesRead]);
  useEffect(() => { acknowledgements?.getState().setPanelOpen(notificationsOpen); }, [notificationsOpen, acknowledgements]);
  const ctx = useCommandContext();
  const platform = useMemo(() => detectPlatform(), []);
  useCommandShortcuts(ctx, platform);
  // REQ-SHELL-028 + REQ-SHELL-058: a view button's tooltip stays "Open {Label}"; its accessible description adds the chord.
  const railItems = useWorded(() => PRIMARY_VIEWS.map((v) => ({ ...v, shortcut: commandById(`view.${v.id}`)?.shortcut })), []);

  // REQ-NOTIFY-021: changing view performs the clear operation, so nothing from the previous view lingers over the new one.
  useEffect(() => { acknowledgements?.getState().clearAll(); }, [activeView, acknowledgements]);

  const active = PRIMARY_VIEWS.find((v) => v.id === activeView)!;
  const body = views[activeView];

  return (
    <div className="app-shell" data-view={activeView} {...layoutContractAttributes(SHELL_LAYOUT.root)}>
      <CommandPalette open={paletteOpen} ctx={ctx} onClose={closePalette} onModality={onModality} platform={platform} />
      <KeyboardHelp open={helpOpen} onClose={closeKeyboardHelp} onModality={onModality} platform={platform} />
      <header className="title-bar" {...layoutContractAttributes(SHELL_LAYOUT.title)}>
        <span className="brand-mark" aria-hidden="true" />
        <span className="title-bar__name">{t('ui.appShell.rotaris')}</span>
        <span className="title-bar__version mono">{version}</span>
        {/* REQ-SHELL-033's order — brand, wordmark, version, the workspace chip in a CENTRED region,
            then the session control. The slot is what the chip measures its label against; see
            `WorkspaceChip.tsx` and the `.title-bar__workspace-slot` rule for why it has a zero basis. */}
        <div className="title-bar__workspace-slot">
          <WorkspaceChip path={workspacePath} home={home} general={generalWorkspace} sessionName={sessionName} onChoose={onChooseWorkspace} />
        </div>
        {/* REQ-LIBRARY-125: the title-bar indicator, present only while an analysis runs. REQ-SHELL-033's order is
            kept — the session control stays last — and no control is disabled while it shows. */}
        <ImprovementActivity active={improvementAnalysis.active} pass={improvementAnalysis.pass} placement="title-bar" />
        {/* PD-SHELL-018 (R-117): the update indicator, after the improvement-analysis indicator and before the Sessions
            control and the window controls (the title-bar brief §3), present while a download runs and while a verified
            update waits, whatever the bell lists (UD-10). Its action is the notice's own member, dispatched by
            the same root. */}
        <UpdateIndicator state={updateState} onAction={onAction} workspacePath={workspacePath} />
        {onOpenSessions && <DesignButton type="button" className="btn btn-ghost title-bar__sessions" onClick={onOpenSessions}>{t('ui.appShell.sessions')}</DesignButton>}
        <NotificationBell entries={notices} open={notificationsOpen} onOpenChange={showNotifications} onAction={onAction} onRemove={onNoticesRemove}
          sessionLabel={(sessionId) => sidebarSessions?.rows.find((row) => row.sessionId === sessionId)?.label ?? null} />
        {windowControls && <WindowControls {...windowControls} />}
      </header>
      <div className="body" style={{ ['--rt-sidebar-width' as string]: `${width}px` }} {...layoutContractAttributes(SHELL_LAYOUT.body)}>
        <NavRail items={railItems} groups={VIEW_GROUPS} active={activeView} onSelect={(id: ViewId) => switchView(id)} platform={platform} sessions={sidebarSessions} folded={folded} onToggleFold={toggleSidebar} />
        {!folded && onLayout && (
          <PaneDivider className="sidebar-divider" label={SIDEBAR_DIVIDER_NAME()} size={width} bounds={SIDEBAR_WIDTH} side="before" testId="sidebar-divider"
            onPreview={setDragged} onCancel={() => setDragged(null)} onCommit={(size) => { setDragged(null); onLayout({ version: 1, panes: 1, sizes: [size] }); }} />
        )}
        <main className="view" aria-label={active.label} {...layoutContractAttributes(SHELL_LAYOUT.view)}>
          {body ?? (
            <div className="view__empty">
              <h1 className="display">{active.label}</h1>
              <p className="text-secondary">{t('ui.appShell.notDrawnYetStructureFromREQ')}</p>
            </div>
          )}
        </main>
        {windowDialog}
      </div>
      <footer className="status-strip" aria-label={t('common.status')} aria-description={t('ui.appShell.anItemTooLongForThe')} tabIndex={0} {...layoutContractAttributes(SHELL_LAYOUT.status)}>
        {/* REQ-SHELL-038: an item that elides keeps its full text in the tooltip — so every item carries one (UIR-001).
            REQ-SHELL-039: the workspace path is the one link (its own focus stop, click or Return); every other item is inert
            text exposed with its accessible name and its tooltip sentence as its description (REQ-SHELL-058). The path link and the
            branch item are shortened from the middle against their measured width (REQ-WORKSPACE-149 rule 2, StatusStripItem.tsx). */}
        {statusItems.map((s, i) => (s.kind === 'spacer'
          ? <span key={`spacer-${i}`} className="status-strip__spacer" aria-hidden="true" />
          : <StatusStripItem key={s.testId} item={s} />
        ))}
      </footer>
      {acknowledgements && <Acknowledgements store={acknowledgements} beside={notificationsOpen} onAction={onAction} onOpenProject={onNoticeOpenProject} onCloseNotice={onNoticeClose} />}
    </div>
  );
}
