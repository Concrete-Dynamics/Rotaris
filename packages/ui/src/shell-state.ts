import { create } from 'zustand';
import { isViewId, LIBRARY_TABS, STARTUP_VIEW, UPDATE_STATE_NONE, withRunOverride, type AnalysisPass, type MoneyStop, type RunOverrides, type UpdateState, type ViewId } from '@rotaris/contracts';

/**
 * Local-only interface state (ADR-0043, ADR-0057): the active view, and later
 * the scroll anchor, expansion map, composer text, search query, drawer
 * state. A SEPARATE store from the replica so a snapshot replacement cannot
 * clear it.
 *
 * REQ-SHELL-025: switching to an unknown view identifier is a silent no-op.
 * REQ-SHELL-026 as PD-SHELL-016 narrows it: the startup view is the Workspace.
 */
export interface ShellState {
  readonly activeView: ViewId;
  switchView: (id: string) => void;
  /**
   * PD-SHELL-016 clause 5: whether the user folded the sidebar to its icon column. `null` is "not asked": the sidebar
   * then follows the window's width alone. Local to the window and not persisted.
   */
  readonly sidebarFolded: boolean | null;
  toggleSidebar: (foldedNow: boolean) => void;
  /** A category the Settings view should select next (a notice action, REQ-NOTIFY-223); consumed once. */
  readonly settingsCategory: string | null;
  openSettings: (category: string) => void;
  takeSettingsCategory: () => void;
  /**
   * Part AS — ADR-0064 / REQ-WORKSPACE-106: the project setup dialog is a WINDOW-level surface, so its
   * open state lives here rather than inside a view; navigating away does not dismiss a decision the
   * product is waiting on. `auto` marks the one automatic opening a workspace open may make
   * (REQ-WORKSPACE-105); `manual` is whenever the user asked, and REQ-WORKSPACE-107 turns on the
   * difference — a manually opened dialog is never auto-closed.
   */
  readonly projectSetup: 'auto' | 'manual' | null;
  openProjectSetup: () => void;
  autoOpenProjectSetup: () => void;
  closeProjectSetup: () => void;
  /**
   * REQ-LIBRARY-102 / REQ-SHELL-115 (Part X): a Library tab a notice action asked for, consumed once — the same
   * shape `settingsCategory` takes for REQ-NOTIFY-223. REQ-LIBRARY-103 closes the tab names and says activating
   * an unknown one is ignored, so `openLibrary` switches the view but records no tab it does not recognise.
   */
  readonly libraryTab: string | null;
  readonly libraryProposalId: string | null;
  /**
   * REQ-LIBRARY-102 / REQ-MONITOR-052 (live-run finding K1): an artifact an agent surface's link asked to open — the Library
   * opens on its Artifacts tab and opens the artifact inspector for it (REQ-LIBRARY-131), consumed once like the proposal.
   */
  readonly libraryArtifactId: string | null;
  /** `focusId` names the proposal to focus on the proposals tab, or the artifact to inspect on the artifacts tab. */
  openLibrary: (tab: string, focusId?: string) => void;
  takeLibraryTab: () => void;
  takeLibraryProposalId: () => void;
  takeLibraryArtifactId: () => void;
  /** REQ-CONFIG-286/287: the unsaved-settings guard; asked before a view switch away from Settings while dirty. */
  readonly navigationGuard: ((next: ViewId) => Promise<boolean>) | null;
  setNavigationGuard: (guard: ((next: ViewId) => Promise<boolean>) | null) => void;
  /** PD-SHELL-019 clause 2: `/new worktree`'s choice, held for the composer's NEXT submission and consumed by it. */
  readonly launchOptions: LaunchChoices | null;
  setLaunchOptions: (options: LaunchChoices | null) => void;
  takeLaunchOptions: () => LaunchChoices | null;
  /**
   * PD-CONFIG-021 clauses 1 and 2: the run profile chosen for a session not yet started (undefined: the defaults decide, null:
   * Standard), and the composer's choices over it. They hold for the profile they were made under and no other, so each reader
   * compares that name with the one the run would start with (`nextStart` in the renderer).
   */
  readonly pendingProfile: string | null | undefined;
  readonly pendingOverrides: PendingOverrides | null;
  readonly setPendingProfile: (value: string | null | undefined) => void;
  readonly choosePendingOverride: (profile: string, choice: RunOverrides) => void;
  readonly dropPendingOverrides: () => void;
  /**
   * PD-ORCH-021 clause 9: the stop the composer chip holds for a session not yet started, recorded as that session's own when
   * it starts and consumed by the start; null where the chip follows the default.
   */
  readonly pendingMoneyStop: MoneyStop | null;
  /** PD-MONITOR-014 clause 3: the context size held for a session not yet started; null follows the default. Spent by the start. */
  readonly pendingContextSize: number | null;
  setPendingContextSize: (size: number | null) => void;
  setPendingMoneyStop: (stop: MoneyStop | null) => void;
  takePendingMoneyStop: () => MoneyStop | null;
  /**
   * PD-ORCH-023 clause 3: the goal `/goal` set while this window followed no session, recorded as the session's own when
   * the next prompt starts one and consumed by that start; null with none.
   */
  readonly pendingGoal: string | null;
  setPendingGoal: (goal: string | null) => void;
  takePendingGoal: () => string | null;
  /** REQ-MONITOR-042 (Part R): ONE selected agent for every surface — the Workspace sidebar tree, the Overview's delegation graph and agent table (PD-MONITOR-009), the inspector; `run` names the run-level selection (REQ-MONITOR-274), null nothing. */
  readonly selectedAgentId: string | null;
  selectAgent: (id: string | null) => void;
  /** REQ-SHELL-051 / REQ-SHELL-054 (Part W): the two application-modal dialogs; at most one is open, the other closes first. */
  readonly paletteOpen: boolean;
  readonly helpOpen: boolean;
  openPalette: () => void;
  closePalette: () => void;
  openKeyboardHelp: () => void;
  closeKeyboardHelp: () => void;
  /** PD-NOTIFY-002: whether the bell's panel is open. */
  readonly notificationsOpen: boolean;
  setNotificationsOpen: (open: boolean) => void;
  /** REQ-SHELL-049's Ctrl+Return: the composer registers its submit and whether its send control is enabled; null while unmounted. */
  readonly composer: ComposerRegistration | null;
  registerComposer: (registration: ComposerRegistration | null) => void;
  /**
   * REQ-SHELL-049's Ctrl+F (N71, 2026-10-13): the transcript pane registers the opener of its search panel (REQ-CHAT-074)
   * while it is mounted; null while unmounted. The panel's open state stays the pane's — this is the way in, the same
   * shape `composer` takes — so the registry's "Search transcript" reaches it after the switch to Workspace and the pane
   * no longer binds the chord itself.
   */
  readonly transcriptSearch: (() => void) | null;
  registerTranscriptSearch: (open: (() => void) | null) => void;
  /**
   * Window-level Escape on the Workspace view, in REQ-CHAT-002's fixed order: the slash suggestion popup (REQ-CHAT-002/026),
   * then the transcript search panel, then both compact overlay drawers. REQ-SHELL-055 names only the last two, in that order;
   * the popup's place in front of them is REQ-CHAT-002's. Each surface registers a
   * closer that returns whether it closed anything; an unregistered slot is skipped. The transcript pane registers the
   * search panel's closer while the panel is open (since 2026-10-14; until then nothing filled the slot,
   * `docs/archive/defects/window-level-escape-skips-the-open-transcript-search-panel.md`).
   */
  readonly overlays: Readonly<Record<OverlayKind, OverlayCloser | null>>;
  registerOverlay: (kind: OverlayKind, close: OverlayCloser | null) => void;
  /**
   * REQ-CHAT-034 (ADR-0063): a counter the Settings Skills tab bumps after a rescan or a hand-loaded skill, so
   * the composer's catalogue lists **exactly** the rescanned set. It lives in this store because the two
   * surfaces are siblings in the view map — Settings replaces Workspace among the primary views (six since PD-SHELL-015) —
   * and a counter is the smallest thing that can cross between them without one owning the other's data.
   *
   * It carries no payload by design: the composer re-reads the catalog itself, so a rescan and a hand-loaded
   * skill need no separate signal and nothing here can go stale against what the run host actually holds.
   */
  readonly skillsRevision: number;
  skillsChanged: () => void;
  /**
   * REQ-LIBRARY-125/126 with PD-LIBRARY-002: whether an improvement analysis is running anywhere, and which
   * pass it is. It lives here because the two indicators that show it sit in two different surfaces — the
   * title bar and the workspace run header — and neither owns the other. The coordinator is
   * application-wide and runs one pass at a time, so "at least one session's analysis is in progress"
   * (REQ-LIBRARY-126) is exactly `active`, and shutdown's last publication clears it (REQ-LIBRARY-127).
   */
  readonly improvementAnalysis: ImprovementAnalysisActivity;
  setImprovementAnalysis: (activity: ImprovementAnalysisActivity) => void;
  /**
   * PD-SHELL-018 (R-117): the updater's phase as channel 17 carries it — the title-bar indicator's whole input. Main owns
   * every fact in it; the window holds the last publication (or its `update.state` read at mount) and draws it.
   */
  readonly updateState: UpdateState;
  setUpdateState: (state: UpdateState) => void;
}

export interface ImprovementAnalysisActivity {
  readonly active: boolean;
  readonly pass: AnalysisPass;
  /**
   * PD-LIBRARY-002 revision 2, clause (e) (OQ-236): a retrospective is queued or running in THIS window's workspace — the
   * one state that makes the retrospective's start gesture unavailable. `active` alone never does: a press made while a
   * post-run analysis runs queues behind it. Absent is false.
   */
  readonly retrospectivePending?: boolean;
}

export interface ComposerRegistration {
  readonly hasDraft?: boolean; // PD-CHAT-020
  readonly submit: () => void;
  readonly enabled: boolean;
  /**
   * REQ-LIBRARY-107 (Part X): load a prompt into the composer from the Library or the stash dialog. It is on the
   * registration and not a DOM lookup so no surface reaches for the textarea; the composer owns its own text.
   *
   * What "load into the composer" means is REQ-CHAT-044's, and it is not a plain replacement: an entry going into
   * a NON-EMPTY composer is appended after one blank line (`<current>\n\n<incoming>`), into an empty one it
   * replaces the text, and the composer takes focus afterwards. REQ-CHAT-044 states that for the stash routes;
   * `REQ-LIBRARY-107` uses the same verb for the history routes and states no different rule, so one rule serves
   * all four and a user never loses text they had already typed. Recorded as a decision taken where the history
   * route is silent.
   */
  readonly setText: (text: string) => void;
}
export type OverlayKind = 'slashPopup' | 'searchPanel' | 'drawers';
export type OverlayCloser = () => boolean;
/** The order of resolution, fixed: REQ-CHAT-002's popup first, then REQ-SHELL-055's panel and drawers. */
export const OVERLAY_ORDER: readonly OverlayKind[] = ['slashPopup', 'searchPanel', 'drawers'];

/**
 * PD-SHELL-019: what a new session holds for its first message. The launch dialog that also held an attach and a sandbox
 * mode is gone: the sandbox mode is the configured one, and an existing worktree is the agent's `enter_worktree` (PD-GIT-004).
 */
/** PD-CONFIG-021 clause 1: the composer's choices for a session not yet started, with the run profile they were made over. */
export interface PendingOverrides { readonly profile: string; readonly choices: RunOverrides }
export interface LaunchChoices {
  readonly isolation: { readonly branch: string };
}

export const useShellState = create<ShellState>((set, get) => ({
  activeView: STARTUP_VIEW,
  sidebarFolded: null,
  toggleSidebar(foldedNow) { set({ sidebarFolded: !foldedNow }); },
  improvementAnalysis: { active: false, pass: 'post_run' },
  setImprovementAnalysis(activity) { set({ improvementAnalysis: activity }); },
  updateState: UPDATE_STATE_NONE,
  setUpdateState(updateState) { set({ updateState }); },
  switchView(id) {
    if (!isViewId(id)) return;
    const state = get();
    // REQ-CONFIG-287: the guard fires when leaving Settings for a different view; Settings-to-Settings is free.
    if (state.activeView === 'settings' && id !== 'settings' && state.navigationGuard) {
      void state.navigationGuard(id).then((proceed) => { if (proceed) set({ activeView: id }); });
      return;
    }
    set({ activeView: id });
  },
  navigationGuard: null,
  setNavigationGuard(guard) {
    set({ navigationGuard: guard });
  },
  settingsCategory: null,
  openSettings(category) {
    set({ activeView: 'settings', settingsCategory: category });
  },
  takeSettingsCategory() {
    set({ settingsCategory: null });
  },
  projectSetup: null,
  openProjectSetup() {
    set({ projectSetup: 'manual' });
  },
  autoOpenProjectSetup() {
    set({ projectSetup: 'auto' });
  },
  closeProjectSetup() {
    set({ projectSetup: null });
  },
  libraryTab: null,
  libraryProposalId: null,
  libraryArtifactId: null,
  openLibrary(tab, focusId) {
    // REQ-LIBRARY-103: an unknown tab name is ignored — the Library still opens, on whichever tab it was showing.
    const known = LIBRARY_TABS.includes(tab as (typeof LIBRARY_TABS)[number]);
    set({ activeView: 'library', ...(known ? { libraryTab: tab, libraryProposalId: tab === 'proposals' ? focusId ?? null : null, libraryArtifactId: tab === 'artifacts' ? focusId ?? null : null } : {}) });
  },
  takeLibraryArtifactId() {
    set({ libraryArtifactId: null });
  },
  takeLibraryTab() {
    set({ libraryTab: null });
  },
  takeLibraryProposalId() {
    set({ libraryProposalId: null });
  },
  launchOptions: null,
  setLaunchOptions(options) {
    set({ launchOptions: options });
  },
  takeLaunchOptions() {
    const options = get().launchOptions;
    if (options !== null) set({ launchOptions: null });
    return options;
  },
  pendingProfile: undefined,
  pendingOverrides: null,
  setPendingProfile: (pendingProfile) => set({ pendingProfile }),
  choosePendingOverride: (profile, choice) => set((s) => ({ pendingOverrides: { profile, choices: withRunOverride(s.pendingOverrides?.profile === profile ? s.pendingOverrides.choices : {}, choice) } })),
  dropPendingOverrides: () => set({ pendingOverrides: null }),
  pendingContextSize: null,
  setPendingContextSize: (pendingContextSize) => set({ pendingContextSize }),
  pendingMoneyStop: null,
  setPendingMoneyStop(stop) {
    set({ pendingMoneyStop: stop });
  },
  takePendingMoneyStop() {
    const stop = get().pendingMoneyStop;
    if (stop !== null) set({ pendingMoneyStop: null });
    return stop;
  },
  pendingGoal: null,
  setPendingGoal(goal) {
    set({ pendingGoal: goal });
  },
  takePendingGoal() {
    const goal = get().pendingGoal;
    if (goal !== null) set({ pendingGoal: null });
    return goal;
  },
  selectedAgentId: null,
  selectAgent(id) {
    if (get().selectedAgentId !== id) set({ selectedAgentId: id });
  },
  paletteOpen: false,
  helpOpen: false,
  openPalette() {
    set({ paletteOpen: true, helpOpen: false });
  },
  closePalette() {
    if (get().paletteOpen) set({ paletteOpen: false });
  },
  openKeyboardHelp() {
    set({ helpOpen: true, paletteOpen: false });
  },
  closeKeyboardHelp() {
    if (get().helpOpen) set({ helpOpen: false });
  },
  notificationsOpen: false,
  setNotificationsOpen(open) {
    if (get().notificationsOpen !== open) set({ notificationsOpen: open });
  },
  composer: null,
  registerComposer(registration) {
    set({ composer: registration });
  },
  transcriptSearch: null,
  registerTranscriptSearch(open) {
    set({ transcriptSearch: open });
  },
  overlays: { slashPopup: null, searchPanel: null, drawers: null },
  registerOverlay(kind, close) {
    set({ overlays: { ...get().overlays, [kind]: close } });
  },
  skillsRevision: 0,
  skillsChanged() {
    set({ skillsRevision: get().skillsRevision + 1 });
  },
}));
