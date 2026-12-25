import { t } from '@rotaris/i18n';
import { SideChatWindow, useSideChat, useWorded } from '@rotaris/ui';
import { captureSupport, startCapture } from './dictation-capture.js';
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createReportingRoot, RenderFaultSeam } from './render-failure.js';
import { useStore } from 'zustand';
import { isBusy, isViewId, LIBRARY_TABS, THEMES, type AnalysisPass, type NoticeAction, type CommandOutcome, type PromptList, type PromptState, type RepairReportPayload, type CheckpointListPayload, type CheckpointPreviewPayload, type CheckpointRestoreOutcomePayload, type GitViewState, type PaneLayout, type RepositoryState, type Theme, type ThemeName, type ConfigSnapshot, type ConfinementVerdict, type ModeComparison, type InitializationStateView, type HookAgentId, type HooksSummary, type ImprovementArtifactRecord, type ImprovementRollbackPreview, type ImprovementRollbackResult, type ProposalStatus, type McpHealth, type McpListing, type McpSecretsView, type PlaybookCatalogue, type ProviderRow, type SessionListItemPayload, type ProjectChatEntry, type ProjectChatState, type TranscriptRow, RUN_AGENT_ID, type AgentRecord, type McpSetupStatus, type ArtifactRowPayload, type ReauthPrompt as ReauthPromptState, type ReauthSubmitResult, EMPTY_SKILLS_STATE, SKILLS_DISCOVERING_CODE, SKILLS_DISCOVERING_NOTE, SKILLS_DISCOVERY_STALLED, SKILLS_DISCOVERY_STALLED_CODE, type InstructionStateName, type SkillInvocationModeName, type SkillListingOutcome, type SkillLoadModeName, type SkillsState, type PromptsRootsResult, type CommandRequest, type DiagnosticsCardState, type ModelSlotName, type OnboardingOutcome, type OnboardingView, type PermissionPreset, type ProviderSignInPrompt, type ProviderSignInResult, type InboundExposure, type AcpSurfaceState, defaultSessionBranch, TERMINAL_WINDOW_ROLE, UpdateAboutStateSchema, UpdateStateSchema, validateBranchName, type UpdateAboutState, StoreStatusSchema, type StoreStatus, type DesktopSavePayload, type RunOverrides } from '@rotaris/contracts';
// Part AL2 — the terminal in this window (REQ-SHELL-079..111): the role the terminal window is opened under, and the
// provider that carries this window's preview registry down to every transcript surface (ADR-0047).
import { clearable } from '@rotaris/ui-core';
import { type InPlaceSignInHost, FirstRunSetup, type FirstRunConfig, type ProjectTake, bindGeneralWorkspaceOpener, bindNotificationClearer, workspaceDisplayLabel, dictationSaveProblem, storeSaveProblem, type SessionStoreDiscoverySummary, DictationCredentialField, type ModeComparisonRead, type DictationCredentialFieldProps, insertTranscript, TerminalHostProvider, type DictationHost, type DraftWriteOutcome, Acknowledgements, type AboutInfo, applyChange, AppShell, SETTINGS_CATEGORIES, settingsPageFor, bindWebSearchSetup, branchStripItem, artifactMatches, countPromptMatches, countProposalMatches, foldLibraryQuery, GitView, LibraryView, OverviewView, PromptsTab, ProposalsTab, adoptSnapshot, isDirty, liveStateOf, motionReduced, pendingFrom, savePayload, SessionBrowser, setStoredMotionPreference, StashDialog, type DeleteOutcome, type ExportOutcome, SettingsView, UnsavedGuardDialog, useShellState, WorkspaceView, bindNewSessionOpener, bindProjectFolderOpener, bindReasoningPreference, bindRetrospectiveStarter, type LaunchChoices, type NewSessionOptions, type McpSettingsProps, type PendingChange, type SettingsForm, type ProvidersCardProps, type StatusItem, restingView, statusStripModeItem, statusStripSandboxItem, stripCircuitBreakerArmed, stripItems, stripWidthBand, stripModelItem, modelChipLabel, ArtifactsTab, ArtifactInspector, type ArtifactLoaded, type ImprovementHistoryPayload, type ProposalMutationResult, type ProposalReviewResult, RowProof, type TrailerRow, WorktreeDialog, ProjectSetupDialog, ReauthPrompt, type ReauthPrompts, applyReauthPublish, seedReauthPrompts, reauthPromptFor, setupPromptDue, type SlashHost, RequirementsBoard, bindPromptRootsReader, askUntilDiscovered, bindSkillsReader, readWhileMounted, RUN_PANEL_WIDTH, INSPECTOR_WIDTH, COMPOSER_DEFAULT_HEIGHT, declaredPaneLayouts, type ProfileDraft } from '@rotaris/ui';
import { pressMcpToggle } from './mcp-toggle.js';
// Part AO — the prompt roots' reader (REQ-CHAT-160) the composer's binder calls (`bindPromptRootsReader`, in the `@rotaris/ui` import above), and the shape it answers.
// ADR-0063 — portable skills: the catalog reader (`askUntilDiscovered`, `bindSkillsReader`, `readWhileMounted`, in the `@rotaris/ui` import above), the Settings tab's props and the composer's commands.
import './design.css';
// The mockup loads these two stylesheets from @phosphor-icons/web@2.1.1; the design assets
// carry the same two fonts byte for byte (REQ-SHELL-027, a distinct icon per view).
import '@phosphor-icons/web/regular';
import '@phosphor-icons/web/fill';

// The window itself: the bridge, the replica and the two stacks, the terminal registry, the display preferences and
// the theme — everything this window has before a surface mounts (`shell.ts`).
import { acknowledge, acknowledgements, answerQuestions, bridge, cancelAgent, cancelQuestions, cancelRun, composerDraft, continueSession, control, displayPrefs, notices, openLink, overrideNextRun, pendingDisplay, planDecision, planEdit, readDisplayPrefs, refreshStats, reloadThisWindow, replica, retryRun, setDelegationStrategy, setGoal, setMode, setContextSize, setMoneyStop, setNextModel, setRunStartMode, settingsUnsaved, stopRun, submitPrompt, terminalHost, windowLanguage, windowTheme, writeDisplayPref } from './shell.js';
import { joinOrAsk, settleGuard, type CloseGuardHost, type PendingGuardQuestion } from './guard-question.js';
import { openWorkspaceFolder, useWindowWidth, useWorkspaceUsage } from './strip-facts.js';
import { reportNoticeActionRefusal } from './notice-action-refusal.js';
// What a transcript surface reads about the session it is following, shared with the persona window (`session-view.ts`).
import { entryOf, openPersona, personasOf, useConfigSnapshot, useElapsedTick, useNeedsRecovery, useNextRun, useShownSession } from './session-view.js';
import { chooseForNextRun, expiredChoices, nextEntryOf } from './next-run.js'; // PD-CONFIG-021
// The other windows this same bundle is the root of, each one a role on the route (`windows.tsx`, ADR-0056).
import { bootApproval, bootAuthRecovery, bootHookReview, bootPause, bootPersona, bootProvider, bootTerminal } from './windows.js';
import { textOf } from '@rotaris/kernel';
/**
 * THE RENDERER'S ROOT. One bundle for every window; the window's role arrives by route (ADR-0056), and `boot` at the
 * bottom is the only place that reads it. Sandboxed: no Node, no filesystem, no store handle — everything this bundle
 * knows arrives over the five channels through the one frozen namespace the preload exposes (ADR-0044).
 *
 * What the window HAS is `shell.ts` — the bridge, the replica, the two stacks, the terminal registry, the display
 * preferences, the theme and the gestures against the followed session. What the other windows ARE is `windows.tsx`.
 * What is left here is the MAIN window: its six views, the state they share, the notice dispatcher, and `boot`.
 */

/**
 * Opening a session is the App component's own callback (it owns the replica and the browser state), so the root registers it
 * here for callers outside it — an improvement run's start focuses the session it started. Null until the window has booted.
 * (A `focus-session` notice no longer goes through it: main reaches the window holding the session's workspace and sends it
 * channel 16, PD-SHELL-001 revision 3.)
 */
let focusSession: ((sessionId: string) => void) | null = null;

/**
 * Part X — the workspace's saved prompts (REQ-LIBRARY-137/138/139), held ABOVE the views. That placement is
 * REQ-LIBRARY-105's: "A change that arrives while the Library is off screen MUST be visible the next time the
 * Library is shown, with no manual refresh." Only the active view is mounted, so a hook inside the Library would
 * miss every change made from the composer; here, the composer's live count and the Library's two lists are one
 * state, and the `library:changed` revision re-reads it wherever the window happens to be.
 */
interface PromptsApi {
  readonly history: readonly string[];
  readonly stash: readonly string[];
  readonly revision: number;
  /** REQ-LIBRARY-137: front-insert into one list; the DAL suppresses an adjacent duplicate and enforces the cap. */
  push: (list: PromptList, text: string) => void;
  /** REQ-LIBRARY-107: the entry's text; `remove` decides whether it survives. Empty for an index naming no entry. */
  take: (list: PromptList, index: number, remove: boolean) => Promise<string>;
}
function usePrompts(workspace: string): PromptsApi {
  const [state, setState] = useState<{ history: readonly string[]; stash: readonly string[] }>({ history: [], stash: [] });
  const [revision, setRevision] = useState(0);
  const hasWorkspace = workspace !== '(no workspace)';
  const read = useCallback(async () => {
    if (!hasWorkspace) return;
    const r = await bridge.command({ kind: 'prompts.read' });
    if (r.ok) setState((r.value as { state: PromptState }).state);
  }, [hasWorkspace]);
  // On mount, and again whenever the revision moves — a library change, and nothing else, is what moves it.
  useEffect(() => { queueMicrotask(() => { void read(); }); }, [read, revision]);
  useEffect(() => bridge.onLibraryChanged((p) => setRevision((p as { revision?: number }).revision ?? 0)), []);
  const push = useCallback((list: PromptList, text: string) => {
    // REQ-LIBRARY-138: the window's own lists move FIRST, so a persistence failure leaves prompts usable in this
    // window exactly as the notice's detail promises; the store's answer replaces them when it arrives. The
    // adjacent-duplicate rule is applied here too so the optimistic list matches what the DAL will store.
    setState((s) => (text.trim() === '' || s[list][0] === text ? s : { ...s, [list]: [text, ...s[list]] }));
    void bridge.command({ kind: 'prompts.push', list, text }).then((r) => { if (r.ok) setState((r.value as { state: PromptState }).state); });
  }, []);
  const take = useCallback(async (list: PromptList, index: number, remove: boolean): Promise<string> => {
    const r = await bridge.command({ kind: 'prompts.take', list, index, remove });
    if (!r.ok) return '';
    const value = r.value as { text: string; state: PromptState };
    setState(value.state);
    return value.text;
  }, []);
  return { history: state.history, stash: state.stash, revision, push, take };
}

/**
 * REQ-LIBRARY-107: load the prompt into the composer, switch to the Workspace view, focus the composer. The
 * composer registers itself when it mounts, so after a view switch it may not exist for another frame — the same
 * two-frame wait the shell uses for Ctrl+L (`AppShell.nowOrAfterMount`), for the same reason.
 */
function loadIntoComposer(text: string): void {
  if (text === '') return;
  useShellState.getState().switchView('workspace');
  const load = (): boolean => { const composer = useShellState.getState().composer; if (!composer) return false; composer.setText(text); return true; };
  if (!load()) requestAnimationFrame(() => requestAnimationFrame(() => { load(); }));
}

/**
 * REQ-CHAT-165 (Part Z): the next older span, through the `session.pageOlder` command and the replica's
 * `prependOlder` action — both of which have existed since the walking skeleton and neither of which anything
 * called. It runs off the interface thread (a command round trip through main to the run host) and returns false
 * when the load FAILED, which is what makes a failure distinguishable from having reached the oldest row.
 */
async function pageOlder(beforeIndex: number): Promise<boolean> {
  const sessionId = replica.getState().sessionId;
  if (!sessionId) return false;
  const r = await bridge.command({ kind: 'session.pageOlder', sessionId, beforeIndex });
  if (!r.ok) return false;
  const page = r.value as { rows?: TranscriptRow[]; oldest?: boolean };
  replica.getState().prependOlder(page.rows ?? [], page.oldest === true);
  return true;
}

/**
 * Part AB — REQ-CHAT-014 (200 ms to application state) and REQ-SHELL-159 (400 ms to the preference store). The
 * view owns both timers over the keystroke stream; this holds the published value and performs the store write,
 * which main keys by the workspace it has open (REQ-CHAT-015: a draft never reaches another workspace's composer).
 */
function useDraft(workspace: string): { draft: string | undefined; publish: (t: string) => void; write: (t: string) => Promise<DraftWriteOutcome> } {
  const [stored, setStored] = useState<string | undefined>(undefined);
  const [, setPublished] = useState('');
  useEffect(() => {
    if (workspace === '(no workspace)') return;
    let live = true;
    // REQ-NOTIFY-045: a workspace's draft is its own; the retry reads none from the workspace before.
    composerDraft.current = null;
    void bridge.command({ kind: 'composer.readDraft' }).then((r) => {
      if (!live || !r.ok) return;
      const text = (r.value as { text: string }).text;
      setStored(text);
      if (composerDraft.current === null) composerDraft.current = text;
    });
    return () => { live = false; };
  }, [workspace]);
  return {
    draft: stored,
    publish: (text: string) => { composerDraft.current = text; setPublished(text); },
    // PD-CHAT-011 (OQ-467): a draft past the contract's bound is refused by main and not stored; the answer goes back to the
    // composer, which raises it in its error line. A channel that is gone answers nothing, as it always has.
    write: (text: string) => bridge.command({ kind: 'composer.writeDraft', text }).then(
      (r): DraftWriteOutcome => (r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline }),
      (): DraftWriteOutcome => null,
    ),
  };
}

// Part AO — REQ-CHAT-160: the prompt roots are read through the bridge (main relays to the workspace service); the
// composer's binder calls this on focus and on a configuration change. Bound once for the window.
bindPromptRootsReader(async () => {
  const r = await bridge.command({ kind: 'prompts.roots.read' });
  return r.ok ? (r.value as PromptsRootsResult) : { files: [], skipped: [{ path: '', reason: r.detail ?? r.headline }] };
});

// ADR-0063 — REQ-CHAT-034 / REQ-WORKSPACE-072: the skill catalog, read through the bridge (main names the open
// workspace and the followed session and relays to the run host, which owns it). Bound once for the window, on the
// prompt roots' terms; a window with no workspace gets an empty catalog and registers no skill command. OQ-386 point 1: a
// warm-up in flight is not an answer, so it is never kept as one (`lastSkills`): the read goes on until the catalogue is there.
bindSkillsReader(async () => {
  const r = await askUntilDiscovered(() => bridge.command({ kind: 'skills.read' }));
  return r?.ok ? (r.value as SkillsState) : EMPTY_SKILLS_STATE;
});

// Stage C — PD-SHELL-001's palette entry ("Open project folder in a new window") acts through this. The registry
// runs against a `CommandContext` that carries no command channel, and `packages/ui` never holds the bridge, so
// the window binds the opener once at module scope. The command carries no folder: main opens the chooser,
// evaluates no gate on this route, and adds a window rather than displacing one.
bindProjectFolderOpener(() => { void bridge.command({ kind: 'workspace.choose', newWindow: true }); });
bindGeneralWorkspaceOpener(() => { void bridge.command({ kind: 'workspace.choose', general: true }); }); // PD-WORKSPACE-011
/** PD-NOTIFY-002: what the user did to the bell's entries. Main owns them; the change comes back on channel 4. */
const readNotices = (noticeIds: readonly number[]): void => { void bridge.command({ kind: 'notice.read', noticeIds: [...noticeIds] }); };
const removeNotices = (noticeIds: readonly number[]): void => { void bridge.command({ kind: 'notice.remove', noticeIds: [...noticeIds] }); };
bindNotificationClearer(() => { const ids = clearable(notices.getState().entries); if (ids.length > 0) removeNotices(ids); });

// Part AT — PD-LIBRARY-002: the retrospective's one route, bound once for the three surfaces that raise it. Main
// answers the refusals with the notices the directive fixes (no model configured, nothing to look back over), so
// nothing is reported here; a window that never binds it is an auxiliary window with no workspace of its own.
bindRetrospectiveStarter(() => { void bridge.command({ kind: 'improvements.retrospective' }); });

// REQ-CHAT-167 (N71, 2026-10-13): the palette's "Toggle reasoning bodies" and its slash mirror flip
// `display/showReasoning` through this binding — the same write Settings → Display makes — and report the state it
// now holds on this window's acknowledgement stack. Main stores the value first; the store, and so every reasoning row
// already on screen, follows only once it has.
bindReasoningPreference({
  current: () => displayPrefs.getState().showReasoning,
  write: (value) => writeDisplayPref('display/showReasoning', value),
  acknowledge,
});

// Part AN — the two openers the slash catalogue needs from App's own state: the new session (PD-SHELL-019, `/new`)
// and the session browser (REQ-SHELL-126, `/resume` and `/sessions`). App registers them once mounted; Workspace calls
// through them, so neither `Workspace`'s props nor App's view map changes for the catalogue's sake.
const slashOpeners: { sideChat?: (question: string) => void; newSession?: (options?: NewSessionOptions) => Promise<{ ok: true } | { ok: false; reason: string }>; openSessions?: () => void } = {};

function Workspace({ models, modelsLoaded, workspace, popOut, prompts, onOpenStash, groupTools, layout, onLayout, onOpenTrailer, reauthPrompt }: { models: readonly string[]; modelsLoaded: boolean; workspace: string; popOut: boolean; prompts: PromptsApi; onOpenStash: () => void; groupTools: boolean; layout: PaneLayout | undefined; onLayout: (l: PaneLayout) => void; onOpenTrailer: (trailer: TrailerRow) => void; reauthPrompt: ReactNode }) {
  // REQ-MONITOR-128 / REQ-MONITOR-296: the record under this window's optimistic cancels of one agent.
  const session = useShownSession();
  const rows: readonly TranscriptRow[] = useStore(replica, (s) => s.rows);
  const reachedOldest = useStore(replica, (s) => s.reachedOldest);
  const snapshot = useConfigSnapshot(workspace);
  // PD-ORCH-021 clause 9: the stop the chip holds for a session not yet started.
  const pendingProfile = useShellState((st) => st.pendingProfile);
  const pendingMoneyStop = useShellState((st) => st.pendingMoneyStop);
  const pendingContextSize = useShellState((st) => st.pendingContextSize);
  // PD-ORCH-023 clause 3: the goal `/goal` holds for a session not yet started; a followed session shows its own.
  const pendingGoal = useShellState((st) => st.pendingGoal);
  const sessionGoal = session ? session.goal ?? null : pendingGoal;
  // REQ-CONFIG-472: what the settings screen currently holds wins over what the file says, until Save says otherwise.
  const pendingCaps = useStore(pendingDisplay, (s) => s.caps);
  // PD-CONFIG-021 clause 2: under a run profile the agents and the next run are its, not the workspace snapshot's.
  const nextRun = useNextRun(snapshot, session);
  const effective = nextRun.snapshot;
  const personas = useMemo(() => personasOf(effective), [effective]);
  const entry = useMemo(() => entryOf(effective, rows, session), [effective, rows, session]);
  const nextEntry = useMemo(() => (nextRun.refusal !== null || (nextRun.underProfile && !effective) ? null : nextRun.underProfile && effective ? nextEntryOf(effective, session) : undefined), [nextRun.refusal, nextRun.underProfile, effective, session]);
  const nowIso = useElapsedTick(session);
  const display = useStore(displayPrefs, (s) => s);
  const needsRecovery = useNeedsRecovery(session?.id ?? null, session?.executionStatus ?? null);
  const drafts = useDraft(workspace);
  /**
   * REQ-CHAT-006/009: the three chips choose what the NEXT run starts with, and in this architecture that is Tier A
   * configuration — the same scoped per-field write (REQ-CONFIG-441/463) the permission-mode chip already takes, so
   * "the next run starts from it" is the configuration load's own rule rather than a second mechanism beside it.
   * The persona is the run's default role (`default_persona`); the model and the reasoning are that role's own,
   * which is what `entryOf` reads back, so the chip shows the value it just wrote. Until 2026-11-08 that reading held
   * only once a run existed: with no session and no transcript `entryOf` fell back to the literal `orchestrator`, so at
   * rest the chip named a role no run would start as and appeared to jump to the real one when a run began. The
   * fallback is now the configured default role (`ConfigSnapshot.defaultPersona`, `entryOf`), which is the value the
   * write below lands on and the value the next run starts from.
   */
  const setField = useCallback(async (patch: Record<string, unknown>): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const r = await bridge.command({ kind: 'config.setField', patch });
    return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
  }, []);
  const entryPersona = entry.persona;
  const choose = (choice: RunOverrides, write: () => Promise<{ ok: true } | { ok: false; reason: string }>) => chooseForNextRun(nextRun, choice, { override: overrideNextRun, write });
  // PD-CONFIG-021 clause 1: choices made over a profile end with it, and the person who made them is told.
  const pendingOverrides = useShellState((st) => st.pendingOverrides);
  const expired = expiredChoices(pendingOverrides, nextRun.start);
  useEffect(() => {
    if (expired === null || useShellState.getState().pendingOverrides === null) return;
    useShellState.getState().dropPendingOverrides();
    acknowledge('info', t('renderer.main.yourChoicesForTheNextRun'), expired);
  }, [expired]);
  /*
   * Part AN — REQ-CHAT-028..033, REQ-CHAT-159, REQ-SHELL-048/056: what the slash catalogue needs that `WorkspaceView`
   * cannot reach through its other props. The theme setter does what the Settings category's `changeTheme` does; the
   * provider list and the sign-out are the Providers card's own commands; the two control ops go through `control` and
   * surface the run host's answer as `failed` (no arm until Part AO); the launch dialog and the session browser are App's,
   * reached through `slashOpeners`; the worktree dialog is the Git view's component drawn here over the same commands
   * (REQ-GIT-074's template); `hasGit` is the repository read's verdict. `raiseNotice` is left unset on purpose: no
   * `notice.report` command exists (ADR-0049 defect fifty-seven), so the composer draws REQ-CHAT-021's notice itself.
   */
  const providerRows = useProviders().rows;
  const git = useGitState(workspace);
  const [worktreeOpen, setWorktreeOpen] = useState(false);
  // ADR-0063: the Settings Skills tab bumps this after a rescan or a hand-loaded skill (REQ-CHAT-034).
  const skillsRevision = useShellState((s) => s.skillsRevision);
  const slashHost = useWorded<SlashHost>(() => ({
    sideChat: (question) => slashOpeners.sideChat?.(question),
    themes: THEMES.map((t) => t.name),
    setTheme: (name) => windowTheme.change(name as ThemeName),
    providers: providerRows.map((row) => row.id),
    logout: async (id) => {
      const r = await bridge.command({ kind: 'providers.signOut', id });
      if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
      const outcome = r.value as { ok: boolean; message: string };
      return outcome.ok ? { ok: true } : { ok: false, reason: outcome.message };
    },
    control: (op) => control(op, {}, t('renderer.main.theRunHostDoesNotSupport', { op })),
    // PD-ORCH-023: `/goal` reads and writes the goal of the session this window follows, or the one held for its next start.
    goal: sessionGoal,
    setGoal: (goal) => setGoal(goal),
    newSession: (options) => (slashOpeners.newSession ? slashOpeners.newSession(options) : Promise.resolve({ ok: false as const, reason: t('renderer.main.aNewSessionCannotBeStarted') })),
    openSessions: () => { slashOpeners.openSessions?.(); },
    openWorktree: () => setWorktreeOpen(true),
    hasGit: git.state?.gitAvailable === true && git.state.isRepository,
    // Part AO — REQ-CHAT-021's notice through main's store (`notice.report`, ADR-0049 defect fifty-seven).
    raiseNotice: (n) => { void bridge.command({ kind: 'notice.report', severity: 'warning', title: n.title, message: n.message, persistent: true }); },
    /*
     * ADR-0063 — REQ-WORKSPACE-073: the typed skill command's effect. Main names the open workspace and the
     * followed session; the run host reads the SAVED configuration and answers the refusal, so "Skills are
     * disabled. Enable them in Settings." reaches the composer from the process that can tell.
     */
    forceLoadSkill: async (name) => {
      const r = await bridge.command({ kind: 'skills.forceLoad', name });
      // PD-CHAT-016 clause 4: `marked` — the load wrote its marker into the followed session, so no toast follows.
      return r.ok ? { ok: true as const, marked: (r.value as { marked?: boolean } | undefined)?.marked === true } : { ok: false as const, reason: r.detail ?? r.headline };
    },
    /*
     * REQ-CHAT-162 — `/skill <path>`. The same command main answers for the Settings action, with the path
     * supplied rather than chosen, so no dialog opens and REQ-WORKSPACE-057's directory form stays reachable
     * on every platform (OQ-59).
     */
    loadSkillFile: async (path) => {
      const r = await bridge.command({ kind: 'skills.loadFile', path });
      if (!r.ok) return { ok: false as const, reason: r.detail ?? r.headline };
      const outcome = r.value as { cancelled: boolean; name?: string; marked?: boolean };
      return outcome.name === undefined ? { ok: false as const, reason: t('renderer.main.theSkillWasNotLoaded') } : { ok: true as const, name: outcome.name, marked: outcome.marked === true };
    },
    /*
     * REQ-CHAT-162 — `/skills`. Main names the followed session (a window following none is refused there, OQ-67);
     * the run host writes the listing through that session's own writer, and the row reaches this window the way
     * every other row does — on the session's transcript channel — so nothing is drawn from this answer.
     */
    listSkills: async () => {
      const r = await bridge.command({ kind: 'skills.list' });
      if (!r.ok) return { ok: false as const, reason: r.detail ?? r.headline };
      return { ok: true as const, count: (r.value as SkillListingOutcome).count };
    },
    // REQ-CHAT-034: a rescan or a hand-loaded skill in Settings re-registers the typeable commands.
    skillsRevision,
  }), [providerRows, git.state, skillsRevision, sessionGoal]);
  const worktrees = git.state?.worktrees ?? [];
  /*
   * Part AS — ADR-0064. The gate is REQ-WORKSPACE-112's and it is a COMPOSER gate only: no other view is
   * blocked, and the dialog beside it is non-modal, so the rest of the application stays navigable
   * (REQ-WORKSPACE-106, REQ-WORKSPACE-142). The dialog opens by itself **at most once per workspace open**
   * (REQ-WORKSPACE-105) and otherwise only when the user asks for it from the sidebar's Project section.
   */
  const init = useInitialization();
  // REQ-WORKSPACE-105/112: a background run in progress does not lift the gate (OQ-123; `setupPromptDue`).
  const promptDue = setupPromptDue(init.state);
  const openProjectSetup = useShellState((s) => s.openProjectSetup);
  // OQ-455, OQ-457: the reason names the saved setting, so saving a model lifts it without a reload; the press re-reads the file in main.
  const backend = snapshot?.dictation.backend ?? 'off';
  const dictation: DictationHost = useWorded(() => ({
    unavailable: captureSupport() ?? (backend === 'off' ? t('renderer.main.chooseADictationModelInSettings') : null),
    start: startCapture,
    transcribe: async (audioBase64, mimeType) => {
      const r = await bridge.command({ kind: 'dictation.transcribe', audioBase64, mimeType });
      return r.ok ? { ok: true, text: (r.value as { text: string }).text } : { ok: false, reason: r.headline };
    },
    appendToDraft: (text) => {
      const current = composerDraft.current ?? '';
      const next = insertTranscript(current, current.length, current.length, text).value;
      drafts.publish(next);
      // The write answers and never rejects (a gone channel answers null). This append runs only once the composer has
      // unmounted (DictationControl), so no error line is there to raise a refusal in (PD-CHAT-011); nothing awaits it.
      void drafts.write(next);
    },
     
  }), [backend]);
  return <>
    {worktreeOpen && (
      <WorktreeDialog workspaceRoot={workspace} existingBranches={worktrees.flatMap((r) => (r.branch === null ? [] : [r.branch]))} existingPaths={worktrees.map((r) => r.path)}
        probePath={async (path) => { const r = await bridge.command({ kind: 'worktree.probePath', path }); return r.ok ? (r.value as { exists: boolean; nonEmpty: boolean }) : null; }}
        onCreate={async (branch, path) => { const r = await bridge.command({ kind: 'worktree.create', branch, path }); if (r.ok) git.refresh(); return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline }; }}
        onClose={() => setWorktreeOpen(false)} />
    )}
    <WorkspaceView slash={slashHost} reauthPrompt={reauthPrompt}
    onOpenLink={openLink} onReadAttachment={async (attachment) => { if (!session) return null; const r = await bridge.command({ kind: 'session.readAttachment', sessionId: session.id, path: attachment.path, digest: attachment.digest }); return r.ok ? `data:${attachment.mediaType};base64,${(r.value as { base64: string }).base64}` : null; }} onAcknowledge={acknowledge} showReasoning={display.showReasoning} autoCollapseTools={display.autoCollapseTools}
    needsRecovery={needsRecovery} modelsLoaded={modelsLoaded} history={prompts.history} configuredMode={effective?.runtime.permission_mode}
    projectSetupPending={promptDue} initialization={init.state} onOpenProjectSetup={openProjectSetup}
    draft={drafts.draft} onPublishDraft={drafts.publish} onWriteDraft={drafts.write}
    /* PD-SHELL-017 revision 2 / REQ-SHELL-069: the view's four panes — the transcript's and the composer's heights, then the Run panel's and the inspector's widths, 0 for a folded panel. */
    composerHeight={layout?.sizes[1]} onComposerHeight={(sizes) => onLayout({ version: 1, panes: 4, sizes: [...sizes, layout?.sizes[2] ?? RUN_PANEL_WIDTH, layout?.sizes[3] ?? INSPECTOR_WIDTH] })}
    panelWidths={layout ? [layout.sizes[2] ?? RUN_PANEL_WIDTH, layout.sizes[3] ?? INSPECTOR_WIDTH] : undefined} onPanelWidths={(widths) => onLayout({ version: 1, panes: 4, sizes: [layout?.sizes[0] ?? 0, layout?.sizes[1] ?? COMPOSER_DEFAULT_HEIGHT, ...widths] })}
    nextEntry={nextEntry} nextRunReason={nextRun.reason} nextRunRefusal={nextRun.refusal}
    onSetNextPersona={(persona) => choose({ persona }, () => setField({ default_persona: persona }))}
    onSetNextModel={(model) => choose({ model }, () => setNextModel(entryPersona, model))}
    onSetNextReasoning={(level) => choose({ reasoning: level as RunOverrides['reasoning'] }, () => setField({ personas: { [entryPersona]: { thinking: level } } }))}
    onOpenTrailer={onOpenTrailer}
    /* PD-CONFIG-014 revision 3: the Undo on a `configure` set's row, written by main through the workspace service. */
    /* PD-ORCH-019 clause 9: the workflow row's Stop, a control on the live run. */
    onStopWorkflow={async (agent, workflowId) => { const r = await control('stopWorkflow', { agent, workflowId }, t('renderer.main.theWorkflowCouldNotBeStopped')); return r.ok ? { ok: true } : { ok: false, message: r.reason }; }}
    onUndoConfigChange={async (change) => { const r = await bridge.command({ kind: 'config.undoAgentChange', setting: change.setting, scope: change.scope, stated: change.stated, ...(change.stated ? { before: change.before } : {}), after: change.after }); return r.ok ? { ok: true as const } : { ok: false as const, message: r.headline }; }}
    onAnswerQuestions={answerQuestions}
    onCancelQuestions={cancelQuestions}
    session={session} rows={rows} onSubmit={(text, attachments) => submitPrompt(text, attachments, nextRun.start)} onStop={stopRun} onCancelRun={cancelRun} onSetMode={setMode} onCancelAgent={cancelAgent} nowIso={nowIso}
    onPageOlder={pageOlder} reachedOldest={reachedOldest} groupTools={groupTools} displayCaps={pendingCaps ?? snapshot?.display}
    onStash={(text) => prompts.push('stash', text)} stashCount={prompts.stash.length} onOpenStash={onOpenStash}
    onRecordPrompt={(text) => prompts.push('history', text)}
    personas={personas} entry={entry} compressionThresholdPercent={snapshot?.compressorThresholdPercentage ?? 60}
    onSelectAgent={(id, source) => { if (source === 'click' && popOut && id !== null && id !== RUN_AGENT_ID) { const agent = session?.agents.find((a) => a.id === id); if (agent) void openPersona(agent, false); } }}
    onOpenPersona={(agent, focusSteer) => { void openPersona(agent, focusSteer); }}
    models={models} modelReasoning={effective?.modelReasoning ?? {}} imageInputModels={effective?.imageInputModels ?? []}
    dictation={dictation}
    onQueue={(text) => control('createQueuedPrompt', { text }, t('renderer.main.theRunNoLongerAcceptsPrompts'))}
    onEditQueued={(promptId, text) => control('editQueuedPrompt', { promptId, text }, t('renderer.main.queuedMessageWasAlreadyPickedUp'))}
      onRemoveQueued={(promptId) => control('removeQueuedPrompt', { promptId }, t('renderer.main.queuedMessageWasAlreadyPickedUp2'))}
      onEditTodo={(edit) => control('editTodo', {
        op: edit.op,
        source: edit.source,
        ...(edit.id === undefined ? {} : { id: edit.id }),
        ...(edit.text === undefined ? {} : { text: edit.text }),
        ...(edit.phaseId === undefined ? {} : { phaseId: edit.phaseId }),
        ...(edit.ownerId === null ? {} : { ownerId: edit.ownerId }),
      }, t('renderer.main.todoEditingIsNotReadyFor'))}
    onPause={() => control('pause', {}, t('renderer.main.pauseIsUnavailableBecauseNoActive'))}
    onContinue={(opts) => continueSession('continue', opts)}
    /* REQ-ORCH-153/154 (ADR-0062): the plan gate's two entries, addressed to the focused session. */
    onPlanEdit={(text) => planEdit(text)}
    onPlanDecision={(decision, changes) => planDecision(decision, changes)}
    /* REQ-ORCH-152 / REQ-CONFIG-476: the composer's half of the run-start mode; the start dialog writes the same key. */
    runStartMode={snapshot?.runtime.run_start_mode ?? 'auto'}
    onSetRunStartMode={(mode) => setRunStartMode(mode)}
    /* PD-ORCH-019 clause 10: the composer's half of the delegation strategy; Settings writes the same key. */
    delegationStrategy={effective?.delegationStrategy ?? 'orchestrator'}
    onSetDelegationStrategy={(strategy) => choose({ strategy }, () => setDelegationStrategy(strategy))}
    /* PD-ORCH-021 clause 9: the session's own stop, else the one held for the session the next prompt starts, else the default. */
    profile={snapshot?.profileError || snapshot?.runProfiles?.names.length || session?.profileName || pendingProfile !== undefined ? {
      names: snapshot?.runProfiles?.names ?? [], inherited: snapshot?.runProfiles?.activeDefault ?? null,
      choice: pendingProfile, choose: useShellState.getState().setPendingProfile,
    } : undefined}
    money={snapshot && effective ? {
      stop: session?.moneyStop ?? (session ? null : pendingMoneyStop) ?? snapshot.moneySlider.stop,
      following: (session?.moneyStop ?? (session ? null : pendingMoneyStop)) == null,
      defaultStop: snapshot.moneySlider.stop, levers: effective.moneyLevers,
      onChoose: (stop) => setMoneyStop(stop), onOpenDefault: () => useShellState.getState().openSettings('runs'),
    } : undefined}
    /* PD-MONITOR-014 clause 3: the session's own context size, else the one held for the session the next prompt starts. */
    contextSize={{
      chosen: session ? session.contextSize ?? null : pendingContextSize, configured: effective?.contextSize?.size, models: effective?.modelContext ?? {},
      onChoose: (size) => setContextSize(size),
    }}
    onSteer={(agentId, text) => control('submitSteeringPrompt', { agentId, text }, t('renderer.main.steeringIsUnavailableForThisRun'))}
    onSetModel={(model) => control('setModel', { model }, t('renderer.main.theRunDidNotAcceptThat'))}
    /* OQ-188's ruling (PD-MONITOR-004 revision 2): keep waiting is `setModel` marked as a retry of the wait it names, never a switch. */
    onKeepWaiting={(retry) => control('setModel', { model: retry.model, keepWaiting: true, agent: retry.agent, attempt: retry.attempt }, t('renderer.main.theWaitCouldNotBeRetried'))}
    onSetReasoning={(level) => control('setReasoning', { level }, t('renderer.main.theRunDidNotAcceptThat2'))}
  /></>; // Part AN: the fragment closes the worktree dialog + view pair opened above.
}

/**
 * REQ-SHELL-026: the startup view. Mounted only while shown, so nothing here runs while it is hidden
 * (REQ-MONITOR-174); the session list and the repository are read on mount and again whenever the followed
 * run reaches a terminal state; the configured caps come from the configuration snapshot (REQ-MONITOR-169).
 *
 * PD-MONITOR-009: it is the one monitoring view, so it also hands the view the delegation graph's and the agent table's
 * facts, which the Mission root handed its view until PD-SHELL-015 (Part R; REQ-MONITOR-274..276): the shared selection
 * (REQ-MONITOR-042), the run-level agent and the resting fact from `restingView`, the one call the Workspace makes too;
 * pause is the existing `pause` control, and cancel is `cancelAgent` — for the run row the reserved run id, final
 * (`cancelRun`, PD-ORCH-005 clause 15). Being mounted only while shown is also what REQ-MONITOR-039 and REQ-MONITOR-275 ask
 * of the table: a hidden surface refreshes nothing and runs no timer. The strategy is read from the configuration snapshot
 * and never written here (clause 6): its editor is the Settings view's Runtime category.
 */
const UNREAD_REPOSITORY: RepositoryState = { gitAvailable: false, isRepository: false, branch: null, base: null, ahead: 0, behind: 0, touched: 0, uncommitted: 0, failed: ['request'], readMs: 0 };
function Overview({ workspace, popOut, layout, onLayout, reducedMotion, onListSessions, onOpenSession, onNewSession, libraryRevision }: { workspace: string; popOut: boolean; layout: PaneLayout | undefined; onLayout: (l: PaneLayout) => void; reducedMotion: boolean; onListSessions: () => void; onOpenSession: (id: string) => Promise<{ ok: true } | { ok: false; reason: string }>; onNewSession: () => Promise<{ ok: true } | { ok: false; reason: string }>; libraryRevision: number }) {
  // REQ-MONITOR-128 / REQ-MONITOR-296: the record under this window's optimistic cancels of one agent.
  const session = useShownSession();
  // PD-MONITOR-009: the delegation cards' facts (the Mission root's, until PD-SHELL-015).
  const rows: readonly TranscriptRow[] = useStore(replica, (s) => s.rows);
  const selectedAgentId = useShellState((st) => st.selectedAgentId);
  const selectAgent = useShellState((st) => st.selectAgent);
  const snapshot = useConfigSnapshot(workspace);
  const refreshed = useStore(refreshStats, (st) => st);
  // PD-CONFIG-021 clause 2: the entry role and the strategy the next run takes are the profile's where it is under one.
  const effective = useNextRun(snapshot, session).snapshot;
  const entry = useMemo(() => entryOf(effective, rows, session), [effective, rows, session]);
  // PD-ORCH-005 clauses 13 and 16 (OQ-100, OQ-101): in REQ-CHAT-008's recovery state the run-level agent presents `paused`,
  // as its agents do, and a paused child offers "Cancel selection" while its session rests — both from `restingView`,
  // the one call the Workspace makes too.
  const needsRecovery = useNeedsRecovery(session?.id ?? null, session?.executionStatus ?? null);
  const { runLevel, resting } = useMemo(() => restingView(session, entry, needsRecovery), [session, entry, needsRecovery]);
  const agentClock = useElapsedTick(session);
  const openAgent = (agent: AgentRecord) => {
    // REQ-MONITOR-072 / REQ-SHELL-073: the preference decides; the Workspace inspector shows the agent pinned otherwise.
    if (popOut && agent.id !== RUN_AGENT_ID) { void openPersona(agent, false); return; }
    selectAgent(agent.id);
    useShellState.getState().switchView('workspace');
  };
  const [sessions, setSessions] = useState<readonly SessionListItemPayload[]>([]);
  // The list starts as pending, not idle: at `idle` with nothing listed the view drew the onboarding empty state before the first
  // read began, then the nine-card grid with zero figures for the read's length, then the empty state again, on every switch to
  // the view (the Overview audit of 2026-11-02, P3, confirmed by `pnpm app:drive` on 2026-11-03: the zero grid painted for
  // about 950 ms). A window with no workspace settles to `idle` in `refresh`, so the empty state is never withheld there.
  const [sessionsState, setSessionsState] = useState<'idle' | 'loading' | 'error'>('loading');
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [repository, setRepository] = useState<RepositoryState | null>(null);
  const [improvements, setImprovements] = useState<readonly ImprovementArtifactRecord[]>([]);
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  // OQ-537: the onboarding empty state keys its hint and control to the provider precondition by main's own predicate for
  // REQ-WORKSPACE-152 (3)'s notice (any provider row authenticated), read on mount and again whenever a configuration snapshot is
  // announced, which main does after every provider change (`afterProviderChange`). A refused read keeps the first-use copy: the
  // view states no fact it could not read, and REQ-WORKSPACE-137's refusal still stands at the run.
  const [providerAuthenticated, setProviderAuthenticated] = useState<boolean | null>(null);
  const readProviders = useCallback(async () => {
    const r = await bridge.command({ kind: 'providers.list' });
    setProviderAuthenticated(r.ok ? (r.value as readonly ProviderRow[]).some((row) => row.authenticated) : true);
  }, []);
  useEffect(() => { queueMicrotask(() => { void readProviders(); }); }, [readProviders]);
  useEffect(() => bridge.onConfigChanged(() => { void readProviders(); }), [readProviders]);
  const hasWorkspace = workspace !== '(no workspace)';
  const status = session?.executionStatus ?? null;
  // Changes when a session is followed, and when the followed run stops being busy — the refresh triggers of REQ-MONITOR-174.
  const refreshKey = session ? (isBusy(session.executionStatus) ? `${session.id}:busy` : `${session.id}:${status}`) : 'none';
  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      if (!hasWorkspace) { setImprovements([]); return; }
      void bridge.command({ kind: 'improvements', command: { action: 'list' } }).then((result) => { if (live) setImprovements(result.ok ? result.value as ImprovementArtifactRecord[] : []); });
    });
    return () => { live = false; };
  }, [hasWorkspace, libraryRevision]);
  const refresh = useCallback(async () => {
    if (!hasWorkspace) { setRepository(UNREAD_REPOSITORY); setSessionsState('idle'); return; }
    setSessionsState('loading');
    const [list, repo] = await Promise.all([bridge.command({ kind: 'session.list' }), bridge.command({ kind: 'repository.read' })]);
    if (list.ok) { setSessions((list.value as { sessions: SessionListItemPayload[] }).sessions); setSessionsState('idle'); }
    else { setSessionsState('error'); setSessionsError(list.detail ?? list.headline); }
    setRepository(repo.ok ? (repo.value as RepositoryState) : UNREAD_REPOSITORY);
  }, [hasWorkspace]);
  useEffect(() => { queueMicrotask(() => { void refresh(); }); }, [refresh, refreshKey]);
  // PD-ORCH-024 clause 6: the project chat's ledger, read on mount and again whenever channel 18's revision moves. A moved
  // revision is also when a session the chat started appears or ends, so the session list is read again beside it.
  const [chat, setChat] = useState<{ entries: readonly ProjectChatEntry[]; state: 'idle' | 'loading' | 'error'; error: string | null }>({ entries: [], state: 'loading', error: null });
  const [chatRevision, setChatRevision] = useState(0);
  const readChat = useCallback(async () => {
    if (!hasWorkspace) { setChat({ entries: [], state: 'idle', error: null }); return; }
    const r = await bridge.command({ kind: 'projectChat.read' });
    if (r.ok) setChat({ entries: (r.value as { state: ProjectChatState }).state.entries, state: 'idle', error: null });
    else setChat((held) => ({ entries: held.entries, state: 'error', error: r.detail ?? r.headline }));
  }, [hasWorkspace]);
  useEffect(() => { queueMicrotask(() => { void readChat(); if (chatRevision > 0) void refresh(); }); }, [readChat, refresh, chatRevision]);
  useEffect(() => bridge.onProjectChatChanged((p) => setChatRevision((p as { revision?: number }).revision ?? 0)), []);
  const postChat = useCallback(async (text: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const r = await bridge.command({ kind: 'projectChat.post', text });
    if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
    setChat({ entries: (r.value as { state: ProjectChatState }).state.entries, state: 'idle', error: null });
    return { ok: true };
  }, []);
  // REQ-MONITOR-169: the configured delegation caps, from the one configuration snapshot the delegation cards read too
  // (until 2026-11-11 a second `config.read` of this root's own).
  const caps = useMemo(() => (snapshot === null ? null : { depth: snapshot.runtime.max_depth, fanOut: snapshot.runtime.max_active_children }), [snapshot]);
  useEffect(() => {
    if (!session || !isBusy(session.executionStatus)) return;
    const t = setInterval(() => setNowIso(new Date().toISOString()), 1000);
    return () => clearInterval(t);
  }, [session]);
  return <OverviewView
    session={session} sessions={sessions} sessionsState={sessionsState} sessionsError={sessionsError} repository={repository} caps={caps}
    layout={layout} onLayout={onLayout} nowIso={session && isBusy(session.executionStatus) ? nowIso : session?.updatedAt ?? null} reducedMotion={reducedMotion}
    onListSessions={onListSessions} onNewSession={onNewSession} onRefresh={() => { void refresh(); }}
    onOpenSession={(id) => { void onOpenSession(id); }} onContinueSession={(id) => { void onOpenSession(id); }}
    onGoTo={(view) => useShellState.getState().switchView(view)}
    providerAuthenticated={providerAuthenticated} onOpenSettings={(category) => useShellState.getState().openSettings(category)}
    delegation={{
      session, runLevel, resting, recovery: needsRecovery, selectedAgentId, nowIso: agentClock, refresh: refreshed,
      onSelect: (id, source) => { selectAgent(id); if (source === 'click' && popOut && id !== null && id !== RUN_AGENT_ID) { const agent = session?.agents.find((a) => a.id === id); if (agent) void openPersona(agent, false); } },
      strategy: effective?.delegationStrategy ?? null, onOpenRuntimeSettings: () => useShellState.getState().openSettings('runtime'),
      onPause: () => control('pause', {}, t('renderer.main.pauseIsUnavailableBecauseNoActive')),
      onCancelAgent: cancelAgent, onCancelRun: cancelRun,
      onOpen: openAgent, onPopOut: (agent) => { void openPersona(agent, false); },
    }}
    projectChat={hasWorkspace ? { entries: chat.entries, state: chat.state, error: chat.error, onPost: postChat, onRefresh: () => { void readChat(); } } : undefined}
    improvements={improvements}
    onOpenProposal={(proposalId) => useShellState.getState().openLibrary('proposals', proposalId)}
    onReviewProposal={async (artifactId, proposalId, proposalStatus, expectedVersionsDue) => {
      const result = await bridge.command({ kind: 'improvements', command: { action: 'review', request: { artifact_id: artifactId, proposal_id: proposalId, status: proposalStatus, expected_versions_due: expectedVersionsDue } } });
      return result.ok ? { ok: true } : { ok: false, reason: result.detail ?? result.headline };
    }}
  />;
}

/**
 * REQ-SHELL-023's Library view (Part X). The shell, the one search field and the three tabs are the view's; the
 * Prompts tab is built here from the state `usePrompts` holds above every view.
 *
 * The Artifacts tab is Part Y's, built against `LibraryTabProps` and mounted here since the merge, along with the
 * inspectors it opens. The PROPOSALS tab is `ProposalsTab` over the improvement artifact store ADR-0061 owns (OQ-45,
 * closed 2026-09-11; the store built 2026-09-14 and its review lifecycle 2026-09-15): its review, edit and delete reach
 * the workspace service through the `improvements` command below. Until 2026-10-13 this comment still called that body a
 * placeholder awaiting OQ-45
 * (docs/archive/defects/accept-proposal-and-accept-change-work-refuse-citing-oq-45-which-closed-on-2026-09-11.md).
 */
function Library({ prompts, layout, onLayout }: { prompts: PromptsApi; layout: PaneLayout | undefined; onLayout: (l: PaneLayout) => void }) {
  // REQ-LIBRARY-105: the query lives above the tabs, so a refresh replaces the lists and never the typed text.
  const [query, setQuery] = useState('');
  // PD-LIBRARY-006: per-tab snapshots held for exact cross-tab match counts while a query applies.
  const [countedArtifacts, setCountedArtifacts] = useState<readonly ArtifactRowPayload[] | null>(null);
  const [countedImprovements, setCountedImprovements] = useState<readonly ImprovementArtifactRecord[] | null>(null);
  // REQ-LIBRARY-131: the open inspectors, per window. `raised` moves when an already-open id is opened again.
  const [open, setOpen] = useState<readonly { id: string; raised: number }[]>([]);
  const read = useCallback(async () => {
    const r = await bridge.command({ kind: 'artifacts.list' });
    if (!r.ok) return { ok: false as const, reason: r.detail ?? r.headline };
    const v = r.value as { sessionId: string | null; artifacts: ArtifactRowPayload[]; warnings: string[] };
    return { ok: true as const, sessionId: v.sessionId, artifacts: v.artifacts, warnings: v.warnings };
  }, []);
  const load = useCallback(async (id: string) => {
    const r = await bridge.command({ kind: 'artifacts.body', ref: id });
    return r.ok ? { ok: true as const, artifact: r.value as ArtifactLoaded } : { ok: false as const, reason: r.detail ?? r.headline };
  }, []);
  // REQ-LIBRARY-105: an artifact write IS a library change, so main bumps `session-artifacts` and the revision
  // that arrives on `library:changed` re-reads the table — the same counter the Prompts tab moves on.
  const save = useCallback(async (id: string, body: string) => {
    const r = await bridge.command({ kind: 'artifacts.save', ref: id, body });
    return r.ok ? { ok: true as const, editedAt: (r.value as { editedAt: string }).editedAt } : { ok: false as const, reason: r.detail ?? r.headline };
  }, []);
  // REQ-LIBRARY-131: opening an id that is already open RE-RAISES the visible dialog instead of duplicating it.
  const inspect = useCallback((id: string) => {
    setOpen((current) => (current.some((x) => x.id === id)
      ? current.map((x) => (x.id === id ? { id, raised: x.raised + 1 } : x))
      : [...current, { id, raised: 1 }]));
  }, []);
  const focusedProposalId = useShellState((state) => state.libraryProposalId);
  // REQ-LIBRARY-102 / REQ-MONITOR-052 (live-run finding K1): an agent surface's artifact link deep-links here — the Artifacts
  // tab, and the inspector opened (or re-raised, REQ-LIBRARY-131) for that artifact. Derived during render when the request
  // arrives, then consumed, so the same link followed again opens it again.
  const focusedArtifactId = useShellState((state) => state.libraryArtifactId);
  const [seenArtifactFocus, setSeenArtifactFocus] = useState<string | null>(null);
  if (focusedArtifactId !== seenArtifactFocus) { setSeenArtifactFocus(focusedArtifactId); if (focusedArtifactId !== null) inspect(focusedArtifactId); }
  useEffect(() => { if (focusedArtifactId !== null) useShellState.getState().takeLibraryArtifactId(); }, [focusedArtifactId]);
  const readImprovements = useCallback(async () => {
    const result = await bridge.command({ kind: 'improvements', command: { action: 'list' } });
    return result.ok ? { ok: true as const, records: result.value as ImprovementArtifactRecord[] } : { ok: false as const, reason: result.detail ?? result.headline };
  }, []);
  const readImprovementHistory = useCallback(async (artifactId: string) => {
    const result = await bridge.command({ kind: 'improvements', command: { action: 'history', artifact_id: artifactId } });
    return result.ok ? { ok: true as const, history: result.value as ImprovementHistoryPayload } : { ok: false as const, reason: result.detail ?? result.headline };
  }, []);
  const reviewProposal = useCallback(async (artifactId: string, proposalId: string, status: ProposalStatus, expectedVersionsDue: number) => {
    const result = await bridge.command({ kind: 'improvements', command: { action: 'review', request: { artifact_id: artifactId, proposal_id: proposalId, status, expected_versions_due: expectedVersionsDue } } });
    return result.ok ? { ok: true as const, result: result.value as ProposalReviewResult } : { ok: false as const, reason: result.detail ?? result.headline };
  }, []);
  const editProposal = useCallback(async (artifactId: string, proposalId: string, summary: string, recommendedAction: string, expectedVersionsDue: number) => {
    const result = await bridge.command({ kind: 'improvements', command: { action: 'edit', request: { artifact_id: artifactId, proposal_id: proposalId, summary, recommended_action: recommendedAction, expected_versions_due: expectedVersionsDue } } });
    return result.ok ? { ok: true as const, result: result.value as ProposalMutationResult } : { ok: false as const, reason: result.detail ?? result.headline };
  }, []);
  const deleteProposal = useCallback(async (artifactId: string, proposalId: string, expectedVersionsDue: number) => {
    const result = await bridge.command({ kind: 'improvements', command: { action: 'delete', request: { artifact_id: artifactId, proposal_id: proposalId, expected_versions_due: expectedVersionsDue } } });
    return result.ok ? { ok: true as const, result: result.value as ProposalMutationResult } : { ok: false as const, reason: result.detail ?? result.headline };
  }, []);
  const exportImprovements = useCallback(async (artifactId?: string) => {
    const result = await bridge.command({ kind: 'improvements.export', ...(artifactId === undefined ? {} : { artifactId }) });
    if (!result.ok) return { ok: false as const, reason: result.detail ?? result.headline };
    const value = result.value as { cancelled: boolean; destination?: string };
    return { ok: true as const, ...value };
  }, []);
  const startImprovement = useCallback(async (artifactId: string) => {
    const result = await bridge.command({ kind: 'improvements.start', artifactId });
    if (!result.ok) return { ok: false as const, reason: result.detail ?? result.headline };
    const sessionId = (result.value as { sessionId: string | null }).sessionId;
    if (sessionId !== null) focusSession?.(sessionId);
    return { ok: true as const };
  }, []);
  const previewImprovementRollback = useCallback(async (artifactId: string) => {
    const result = await bridge.command({ kind: 'improvements.rollbackPreview', artifactId });
    return result.ok ? { ok: true as const, preview: result.value as ImprovementRollbackPreview } : { ok: false as const, reason: result.detail ?? result.headline };
  }, []);
  const rollbackImprovement = useCallback(async (artifactId: string, force: boolean) => {
    const result = await bridge.command({ kind: 'improvements.rollback', artifactId, force });
    return result.ok ? { ok: true as const, result: result.value as ImprovementRollbackResult } : { ok: false as const, reason: result.detail ?? result.headline };
  }, []);
  // PD-LIBRARY-006: when a query applies, read the two unloaded lists too so all three tabs report exact match counts,
  // and re-read whenever a settled library revision arrives (REQ-LIBRARY-105).
  const hasQuery = query !== '';
  useEffect(() => {
    if (!hasQuery) return;
    let live = true;
    void read().then((r) => { if (live && r.ok) setCountedArtifacts(r.artifacts); });
    void readImprovements().then((r) => { if (live && r.ok) setCountedImprovements(r.records); });
    return () => { live = false; };
  }, [hasQuery, prompts.revision, read, readImprovements]);
  const foldedQuery = foldLibraryQuery(query);
  const tabCounts = useMemo(() => {
    if (foldedQuery === '' || countedArtifacts === null || countedImprovements === null) return undefined;
    return {
      prompts: countPromptMatches(prompts.stash, prompts.history, foldedQuery),
      artifacts: countedArtifacts.filter((row) => artifactMatches(row, foldedQuery)).length,
      proposals: countProposalMatches(countedImprovements, foldedQuery),
    };
  }, [foldedQuery, prompts.stash, prompts.history, countedArtifacts, countedImprovements]);
  return (<>
    <LibraryView
      query={query}
      onQuery={setQuery}
      counts={tabCounts}
      prompts={<PromptsTab query={foldedQuery} revision={prompts.revision} history={prompts.history} stash={prompts.stash} layout={layout} onLayout={onLayout}
        onUse={(list, index, remove) => { void prompts.take(list, index, remove).then(loadIntoComposer); }} />}
      artifacts={<ArtifactsTab query={foldedQuery} revision={prompts.revision} onRead={read} onInspect={inspect} onLoaded={setCountedArtifacts} />}
      proposals={<ProposalsTab query={foldedQuery} revision={prompts.revision} focusedProposalId={focusedProposalId} onConsumeFocusedProposal={() => useShellState.getState().takeLibraryProposalId()}
        onRead={readImprovements} onLoaded={setCountedImprovements} onHistory={readImprovementHistory} onReview={reviewProposal} onEdit={editProposal} onDelete={deleteProposal} onExport={exportImprovements}
        onStart={startImprovement} onRollbackPreview={previewImprovementRollback} onRollback={rollbackImprovement} />}
    />
    {open.map((entry) => (
      // ADR-0051 decision 4: a link in the Preview requests an external open THROUGH THE COMMAND CHANNEL — the window's
      // shared `openLink` (`shell.openExternal`, acknowledged, a failure reported), as the transcript's links do. Without it
      // `Markdown` draws every link disabled, which is how they stood until 2026-10-13
      // (docs/archive/defects/every-link-in-the-library-artifact-inspectors-preview-is-drawn-disabled.md).
      <ArtifactInspector key={entry.id} id={entry.id} raised={entry.raised} onLoad={load} onSave={save} onOpenLink={openLink}
        onClose={(id) => setOpen((current) => current.filter((x) => x.id !== id))} />
    ))}
  </>);
}

/**
 * REQ-GIT-082/102: the Git view's state, held above the view so the status strip reads it too. Rebuilds are coalesced
 * with a 120 ms trailing debounce; a result naming a workspace no longer open is discarded; exactly one refresh runs
 * at application start (after the window painted; main awaits the workspace open in flight).
 */
function useGitState(workspace: string) {
  const [state, setState] = useState<GitViewState | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const again = useRef(false);
  const hasWorkspace = workspace !== '(no workspace)';
  const read = useCallback(async function readOnce(): Promise<void> {
    if (!hasWorkspace) return;
    if (inFlight.current) { again.current = true; return; }
    inFlight.current = true;
    setRefreshing(true);
    const r = await bridge.command({ kind: 'git.read' });
    inFlight.current = false;
    if (r.ok) {
      const next = r.value as GitViewState;
      // REQ-GIT-082: applied only when it still names the open workspace.
      if (next.workspaceRoot.replace(/\\/g, '/').toLowerCase() === workspace.replace(/\\/g, '/').toLowerCase()) setState(next);
    }
    setRefreshing(false);
    if (again.current) { again.current = false; void readOnce(); }
  }, [hasWorkspace, workspace]);
  const refresh = useCallback(() => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(() => { pending.current = null; void read(); }, 120);
  }, [read]);
  useEffect(() => () => { if (pending.current) clearTimeout(pending.current); }, []);
  // The one start-time refresh (REQ-GIT-102).
  useEffect(() => { refresh(); }, [refresh]);
  return { state, refreshing, refresh };
}

/** REQ-SHELL-023's Git view. Mounted only while shown, so a hidden view rebuilds nothing; shown, it reads (REQ-GIT-082). */
function Git({ workspace, git, layout, onLayout }: { workspace: string; git: ReturnType<typeof useGitState>; layout: PaneLayout | undefined; onLayout: (l: PaneLayout) => void }) {
  const session = useStore(replica, (s) => s.session);
  const [sessions, setSessions] = useState<readonly SessionListItemPayload[]>([]);
  const status = session?.executionStatus ?? null;
  const refreshKey = session ? (isBusy(session.executionStatus) ? `${session.id}:busy` : `${session.id}:${status}`) : 'none';
  const { refresh } = git;
  const listSessions = useCallback(async () => {
    if (workspace === '(no workspace)') return;
    const r = await bridge.command({ kind: 'session.list' });
    if (r.ok) setSessions((r.value as { sessions: SessionListItemPayload[] }).sessions);
  }, [workspace]);
  // On show, and on a session terminal (the refresh key changes when the followed run stops being busy).
  useEffect(() => { refresh(); queueMicrotask(() => { void listSessions(); }); }, [refresh, listSessions, refreshKey]);
  const after = async () => { refresh(); await listSessions(); };
  // ADR-0039 (Part P): the three checkpoint commands; a refusal is a value the view renders (REQ-GIT-052), `checkpoint.busy` its toast or retry.
  const failure = (r: { ok: false; code: string; headline: string; detail?: string | undefined }) => ({ ok: false as const, code: r.code, reason: r.detail ?? r.headline });
  const checkpointOps = useMemo(() => ({
    list: async (sessionId: string) => { const r = await bridge.command({ kind: 'checkpoints.list', sessionId }); return r.ok ? { ok: true as const, listing: r.value as CheckpointListPayload } : failure(r); },
    preview: async (sessionId: string, sequence: number) => { const r = await bridge.command({ kind: 'checkpoints.preview', sessionId, sequence }); return r.ok ? { ok: true as const, preview: r.value as CheckpointPreviewPayload } : failure(r); },
    restore: async (sessionId: string, sequence: number, force: boolean) => { const r = await bridge.command({ kind: 'checkpoints.restore', sessionId, sequence, force }); return r.ok ? { ok: true as const, outcome: r.value as CheckpointRestoreOutcomePayload } : failure(r); },
  }), []);
  return <GitView
    workspaceRoot={workspace} state={git.state} refreshing={git.refreshing} sessions={sessions} layout={layout} onLayout={onLayout}
    checkpoints={checkpointOps} onRestored={() => { void after(); }} focusedSessionId={session?.id ?? null}
    onRefresh={() => { void after(); }}
    onCreateWorktree={async (branch, path) => { const r = await bridge.command({ kind: 'worktree.create', branch, path }); if (r.ok) void after(); return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline }; }}
    onDeleteWorktree={async (path, force) => { const r = await bridge.command({ kind: 'worktree.remove', path, force }); if (r.ok) void after(); return r.ok ? { ok: true } : { ok: false, reason: r.headline, needsForce: r.code === 'worktree.needs-force' }; }}
    onAcknowledge={(message) => { acknowledgements.getState().publish({ kind: 'info', title: message }); }}
    probePath={async (path) => { const r = await bridge.command({ kind: 'worktree.probePath', path }); return r.ok ? (r.value as { exists: boolean; nonEmpty: boolean }) : null; }}
  />;
}

/** REQ-SESSION-201's two actions, and OQ-281's new store beside them: main supplies the dialogs, the workspace service the work. */
async function workspaceAction(kind: 'workspace.backup' | 'workspace.restore' | 'workspace.establishStore'): Promise<{ ok: true } | { ok: false; reason: string }> {
  const r = await bridge.command({ kind });
  return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
}

interface AppearanceProps {
  readonly theme: Theme;
  readonly reducedMotion: boolean;
  readonly settingsCategory: string;
  readonly onTheme: (name: ThemeName) => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly onMotion: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** PD-SHELL-021 (R-150): the two Interface toggles of REQ-CONFIG-400 and REQ-SHELL-070's panel reset, for Settings › Appearance. */
  readonly terminalPopout: boolean;
  readonly onTerminalPopout: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly worktreeCleanupPrompt: boolean;
  readonly onWorktreeCleanupPrompt: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly desktopNotifications: { readonly on: boolean; readonly supported: boolean; readonly onChange: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }> };
  readonly onResetPanels: () => Promise<{ ok: true } | { ok: false; reason: string }>;
}

/** ADR-0037: the pending settings state (destination 1), the save, the discard, the guard, and the live state handed to the run host. */
function useConfiguration(workspace: string | null) {
  const [snapshot, setSnapshot] = useState<ConfigSnapshot | null>(null);
  // The saved and pending halves move in one update (`adoptSnapshot`), so a reload is rebased against the saved values the
  // reload before it left, however close behind it arrives (REQ-CONFIG-419; `docs/archive/defects/two-quick-configuration-reloads-mark-settings-unsaved.md`).
  const [form, setForm] = useState<SettingsForm | null>(null);
  const saved = form?.saved ?? null;
  const pending = form?.pending ?? null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guarding, setGuarding] = useState<{ resolve: (proceed: boolean) => void } | null>(null);
  const [profileDraft, setProfileDraft] = useState<ProfileDraft | null>(null);
  const baseDirty = saved !== null && pending !== null && isDirty(saved, pending);
  const dirty = profileDraft !== null || baseDirty;
  // REQ-SHELL-041: the strip's `unsaved settings` flag, shown only while this screen holds unsaved edits.
  useEffect(() => { settingsUnsaved.setState({ dirty }); }, [dirty]);
  useEffect(() => () => { settingsUnsaved.setState({ dirty: false }); }, []);
  // Save reads both halves from one form, so the saved values it diffs against are the ones its pending values were
  // rebased on (the pair an effect refreshes together; two refs refreshed apart are the shape REQ-CONFIG-419's repair removed).
  const formRef = useRef<SettingsForm | null>(null);
  useEffect(() => { formRef.current = form; }, [form]);
  // REQ-CONFIG-472: publish the pending caps for the transcript, and take them back down when the screen goes.
  useEffect(() => { pendingDisplay.setState({ caps: pending?.display ?? null }); }, [pending]);
  useEffect(() => () => { pendingDisplay.setState({ caps: null }); }, []);
  // REQ-CONFIG-419/425: a read repopulates from the file's values and marks the form clean; a change made elsewhere (the composer's write) lands in the pending state (decision 4 of the plan, REQ-CONFIG-423).
  const adopt = useCallback((next: ConfigSnapshot, keepPending: boolean) => {
    setSnapshot(next);
    const fresh = pendingFrom(next);
    // A reload from elsewhere keeps only the fields the user changed (REQ-CONFIG-419/423); every other field takes the file's new value.
    setForm((current) => adoptSnapshot(current, fresh, keepPending));
  }, []);
  const read = useCallback(async () => {
    if (workspace === null) { setSnapshot(null); setForm(null); return; }
    setLoading(true);
    const r = await bridge.command({ kind: 'config.read' });
    setLoading(false);
    if (r.ok) { adopt(r.value as ConfigSnapshot, false); setError(null); } else setError(r.detail ?? r.headline);
  }, [workspace, adopt]);
  useEffect(() => { queueMicrotask(() => { void read(); }); }, [read]);
  useEffect(() => bridge.onConfigChanged((p) => { const payload = p as { snapshot: ConfigSnapshot }; adopt(payload.snapshot, true); }), [adopt]);
  // ADR-0037 Tier B: what the screen changed and did not save reaches the run host on every change (REQ-CONFIG-262), a value it
  // merely shows never does (PD-CONFIG-022: that is the file's to say, whatever became of it since), and the screen
  // LETS GO with an EMPTY state when it unmounts, so a form nobody is looking at cannot outrank a durable write made
  // after it. Whose workspace it is, which window owns its live state, and what a window's DOCUMENT going means (a close runs
  // no React cleanup), are main's to decide — `commands/config.ts` with `live-state.ts`, where every window's write
  // passes (REQ-SHELL-020).
  useEffect(() => { void bridge.command({ kind: 'config.liveState', state: form ? liveStateOf(form) : {} }); }, [form]);
  useEffect(() => () => { void bridge.command({ kind: 'config.liveState', state: {} }); }, []);
  const onChange = useCallback((change: PendingChange) => {
    setForm((current) => { if (!current) return current; const next = applyChange(current.pending, change); return next === current.pending ? current : { saved: current.saved, pending: next }; });
  }, []);
  const saveProfile = useCallback(async (profileChange: NonNullable<DesktopSavePayload['profileChange']>) => {
    const result = await bridge.command({ kind: 'config.save', save: { profileChange } });
    if (!result.ok) return result.detail ?? result.headline;
    adopt(result.value as ConfigSnapshot, true);
    return null;
  }, [adopt]);
  const onSave = useCallback(async (): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const current = formRef.current;
    if (!current) return { ok: false, reason: t('renderer.main.noConfigurationIsLoaded') };
    if (profileDraft) {
      const problem = await saveProfile({ stamp: profileDraft.stamp, operation: { kind: 'put', portable: profileDraft.text, ...(profileDraft.original ? { original: profileDraft.original } : {}) } });
      if (problem) return { ok: false, reason: problem };
      setProfileDraft(null);
      if (!baseDirty) return { ok: true };
    }
    // PD-CONFIG-005: said in the Save bar, where it is seen, rather than as the channel's unreadable request.
    const dictationProblem = dictationSaveProblem(current.pending);
    if (dictationProblem !== null) return { ok: false, reason: dictationProblem };
    const storeProblem = storeSaveProblem(current.pending);
    if (storeProblem !== null) return { ok: false, reason: storeProblem };
    const r = await bridge.command({ kind: 'config.save', save: savePayload(current.saved, current.pending) });
    if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
    adopt(r.value as ConfigSnapshot, false);
    return { ok: true };
  }, [adopt, baseDirty, profileDraft, saveProfile]);
  const onDiscard = useCallback(() => { setProfileDraft(null); setForm((current) => (current ? { saved: current.saved, pending: current.saved } : current)); }, []);
  const onSetField = useCallback(async (scope: 'workspace' | 'global', patch: Record<string, unknown>): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const r = await bridge.command({ kind: 'config.setField', scope, patch });
    return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
  }, []);
  // REQ-CONFIG-286/287: the guard — Save (default), Discard, Cancel — on a view switch away and on a user-initiated close,
  // the update's `Restart now` and the installer's `Update now` among them (OQ-311). An asking while the question is open
  // joins it and settles with its one answer; it never replaces `guarding`, which would strand the first asker.
  const openQuestion = useRef<PendingGuardQuestion>({ current: null });
  const guard = useCallback((): Promise<boolean> => {
    if (!dirty && openQuestion.current.current === null) return Promise.resolve(true);
    return joinOrAsk(openQuestion.current, (answer) => setGuarding({ resolve: answer }));
  }, [dirty]);
  useEffect(() => {
    useShellState.getState().setNavigationGuard(dirty ? () => guard() : null);
    (window as unknown as { __rotarisCloseGuard?: (() => Promise<boolean>) | undefined }).__rotarisCloseGuard = dirty ? guard : undefined;
    return () => { useShellState.getState().setNavigationGuard(null); (window as unknown as { __rotarisCloseGuard?: (() => Promise<boolean>) | undefined }).__rotarisCloseGuard = undefined; };
  }, [dirty, guard]);
  const guardDialog = guarding ? (
    <UnsavedGuardDialog
      onSave={() => { void onSave().then((r) => { const g = guarding; setGuarding(null); settleGuard(window as unknown as CloseGuardHost, g.resolve, r.ok); }); }}
      onDiscard={() => { onDiscard(); const g = guarding; setGuarding(null); settleGuard(window as unknown as CloseGuardHost, g.resolve, true); }}
      onCancel={() => { const g = guarding; setGuarding(null); settleGuard(window as unknown as CloseGuardHost, g.resolve, false); }}
    />
  ) : null;
  return { config: { profileDraft: [profileDraft, setProfileDraft] as const, saveProfile, snapshot, pending, dirty, loading, error, serviceAvailable: workspace !== null, onChange, onSave, onDiscard, onSetField }, guardDialog };
}

/**
 * ADR-0022 (Part AR) / REQ-SANDBOX-116, REQ-SANDBOX-129: the availability verdict, read once and
 * re-read only on the explicit re-check. The probe runs in the run host, off this thread, so nothing
 * here blocks for the up-to-5.0-second trial (REQ-SANDBOX-069). No workspace is required: whether
 * this HOST can confine anything is a property of the machine, and REQ-SANDBOX-130's disclosure is
 * owed before any workspace question is settled.
 */
function useConfinement() {
  const [verdict, setVerdict] = useState<ConfinementVerdict | null>(null);
  const ask = useCallback(async (recheck: boolean) => {
    const r = await bridge.command({ kind: 'confinement.status', ...(recheck ? { recheck: true } : {}) });
    if (r.ok) setVerdict(r.value as ConfinementVerdict);
  }, []);
  useEffect(() => { queueMicrotask(() => { void ask(false); }); }, [ask]);
  const onRecheck = useCallback(() => ask(true), [ask]);
  return { verdict, onRecheck };
}

/**
 * PD-CONFIG-015 revision 2 §1: the gate's verdicts for the six calls Settings › Permissions compares the modes on. The
 * answer depends on nothing a window changes, so it is asked once per window; a refusal is asked again the next time
 * the page opens.
 */
let permissionModesHeld: ModeComparison | null = null;
function usePermissionModes() {
  const [read, setRead] = useState<ModeComparisonRead>(() => (permissionModesHeld === null ? { state: 'reading' } : { state: 'read', comparison: permissionModesHeld }));
  const asking = useRef(false);
  const onRead = useCallback(() => {
    if (permissionModesHeld !== null || asking.current) return;
    asking.current = true;
    setRead({ state: 'reading' });
    void bridge.command({ kind: 'permissions.modes' }).then(
      (r) => {
        if (r.ok) permissionModesHeld = r.value as ModeComparison;
        setRead(r.ok ? { state: 'read', comparison: r.value as ModeComparison } : { state: 'refused', reason: r.detail ?? r.headline });
      },
      (cause: unknown) => setRead({ state: 'refused', reason: cause instanceof Error ? cause.message : String(cause) }),
    ).finally(() => { asking.current = false; });
  }, []);
  return { read, onRead };
}

/**
 * ADR-0064 (Part AS) — the initialization state, read once and then PUSHED on channel 12. Nothing here
 * asks on a cadence: REQ-WORKSPACE-109 wants a step visible at the moment it finishes, and main and this
 * window can talk, which is exactly where SR-3 withdrew polling. The four commands answer with the whole
 * state too, so a surface that acts is never a frame behind the one that listens.
 */
/**
 * REQ-NOTIFY-071 / REQ-NOTIFY-078 (the 401 note's part B) — the non-modal re-authentication prompts, PUSHED by main on
 * channel 13 to every main window as each opens and closes (and read once at mount, `reauth.read`). The window holds them
 * by session and draws the followed session's alone (REQ-NOTIFY-030). The two answers are main's to apply: the window names
 * the session the drawn prompt was opened for and nothing else, and the key travels once, to the credential store.
 */
function useReauthPrompt() {
  // REQ-NOTIFY-030: held by session, drawn for the followed one only — a focus change moves the prompt with it.
  const [prompts, setPrompts] = useState<ReauthPrompts>(() => new Map());
  useEffect(() => bridge.onReauthPrompt((p) => {
    const { sessionId, prompt } = p as { sessionId: string; prompt: ReauthPromptState | null };
    setPrompts((held) => applyReauthPublish(held, sessionId, prompt));
  }), []);
  // A reload or a new window draws the prompts that opened before it mounted.
  useEffect(() => { queueMicrotask(() => { void bridge.command({ kind: 'reauth.read' }).then((r) => { if (r.ok) setPrompts((held) => seedReauthPrompts(held, (r.value as { prompts: ReauthPromptState[] }).prompts)); }); }); }, []);
  const followed = useStore(replica, (s) => s.sessionId);
  const prompt = reauthPromptFor(prompts, followed);
  const onSubmit = useCallback(async (apiKey: string): Promise<ReauthSubmitResult> => {
    if (prompt === null) return { ok: false, message: t('renderer.main.noReAuthenticationPromptIsOpen') };
    const r = await bridge.command({ kind: 'reauth.submit', sessionId: prompt.sessionId, apiKey });
    return r.ok ? r.value as ReauthSubmitResult : { ok: false, message: r.detail ? `${r.headline} ${r.detail}` : r.headline };
  }, [prompt]);
  const onDismiss = useCallback(async (): Promise<void> => {
    if (prompt === null) return;
    const r = await bridge.command({ kind: 'reauth.dismiss', sessionId: prompt.sessionId });
    // A prompt main no longer holds is closed here too, so a stale one never stands on screen.
    if (!r.ok) setPrompts((held) => applyReauthPublish(held, prompt.sessionId, null));
  }, [prompt]);
  // REQ-NOTIFY-076: the provider's own sign-in, started in place by the prompt with the authentication window's commands.
  const providerId = prompt?.provider.id ?? null;
  const signIn = useMemo((): InPlaceSignInHost | undefined => (providerId === null ? undefined : {
    onAuthenticate: async () => {
      const r = await bridge.command({ kind: 'provider.authenticate', providerId, reauthenticate: true, allowEmpty: true, quiet: true });
      return r.ok ? r.value as ProviderSignInResult : { outcome: 'error', message: r.detail ?? r.headline };
    },
    onSignInPrompt: async () => {
      const r = await bridge.command({ kind: 'provider.authPrompt' });
      return r.ok ? (r.value as { prompt: ProviderSignInPrompt | null }).prompt : null;
    },
    onCancelSignIn: () => { void bridge.command({ kind: 'provider.authCancel' }); },
    onOpenLink: (url: string) => { void bridge.command({ kind: 'shell.openExternal', url }); },
  }), [providerId]);
  return { prompt, onSubmit, onDismiss, signIn };
}

/** A refused command's words, as a page states them. */
const refusal = (r: { readonly headline: string; readonly detail?: string | undefined }): string => (r.detail ? `${r.headline} ${r.detail}` : r.headline);

function useInitialization() {
  const [state, setState] = useState<InitializationStateView | null>(null);
  // The refusal the first read met: Settings › Initialization says it rather than reading forever.
  const [error, setError] = useState<string | null>(null);
  useEffect(() => bridge.onInitializationState((p) => setState(p as InitializationStateView)), []);
  useEffect(() => { queueMicrotask(() => { void bridge.command({ kind: 'initialization.read' }).then((r) => { if (r.ok) setState(r.value as InitializationStateView); else setError(refusal(r)); }); }); }, []);
  const send = useCallback(async (req: Parameters<typeof bridge.command>[0]) => {
    const r = await bridge.command(req);
    if (r.ok) { setState(r.value as InitializationStateView); return { ok: true as const }; }
    return { ok: false as const, message: refusal(r) };
  }, []);
  return {
    state,
    error,
    onInitialize: useCallback(() => send({ kind: 'initialization.start' }), [send]),
    onSkip: useCallback((ids: readonly string[]) => send({ kind: 'initialization.skip', ids: [...ids] }), [send]),
    onRefresh: useCallback(() => send({ kind: 'initialization.read' }), [send]),
    onCheckAgain: useCallback(() => send({ kind: 'initialization.resolve' }), [send]),
  };
}

function Settings({ workspace, home, theme, reducedMotion, settingsCategory, onTheme, onMotion, terminalPopout, onTerminalPopout, worktreeCleanupPrompt, onWorktreeCleanupPrompt, desktopNotifications, onResetPanels, popOut, onPopOut }: { workspace: string | null; home: string | undefined; popOut: boolean; onPopOut: (value: boolean) => void } & AppearanceProps) {
  const storedLanguage = useSyncExternalStore(windowLanguage.subscribe, windowLanguage.stored);
  const session = useStore(replica, (s) => s.session);
  const sessionId = useStore(replica, (s) => s.sessionId);
  const { config, guardDialog } = useConfiguration(workspace);
  const confinement = useConfinement();
  const permissionModes = usePermissionModes();
  const providers = useProviders();
  // Part AS — REQ-WORKSPACE-114/115: the Project category's initialization card and its two controls.
  const init = useInitialization();
  const mcp = useMcp(init.state?.view.running === true);
  const dictationCredentialProps = useDictationCredential();
  const dictationCredential = <DictationCredentialField {...dictationCredentialProps} />;
  // REQ-CONFIG-403 (Part AG): the two transcript preferences the Display category owns, from their one home.
  const display = useStore(displayPrefs, (s) => s);
  /**
   * REQ-SHELL-140 / REQ-CONFIG-398 (Part AG): the About page's four local facts, asked for once when Settings
   * mounts. `shell.hello` answers with no workspace, no provider and no authentication, which is what lets the
   * palette's "About & Legal" entry reach a complete page at any time (REQ-SHELL-138), and nothing here leaves
   * the machine (REQ-SHELL-139).
   */
  const [about, setAbout] = useState<AboutInfo | null>(null);
  /**
   * OQ-281 (ruled 2026-10-14 under R-072), OQ-477 (ruled 2026-11-04): which store refusal this window's open holds —
   * `workspace.store-missing` or `workspace.store-corrupt` — learnt from the listing's own refusal (REQ-SESSION-043: the
   * condition, not an empty list), read when Settings mounts and again after the restore or the new store, either of which
   * resolves it. It decides whether "Start a new session store…" or "Set the damaged store aside and start a new one…" is offered.
   */
  const [storeHeld, setStoreHeld] = useState<'missing' | 'corrupt' | null>(null);
  const [storeStatus, setStoreStatus] = useState<StoreStatus | null>(null);
  const readStoreStatus = useCallback(() => {
    void bridge.command({ kind: 'workspace.storeStatus' }).then((r) => {
      if (!r.ok) return;
      const parsed = StoreStatusSchema.safeParse(r.value);
      if (parsed.success) setStoreStatus(parsed.data);
    });
  }, []);
  useEffect(() => { queueMicrotask(readStoreStatus); }, [readStoreStatus, workspace, config.snapshot, session?.executionStatus]);
  const discoverySummary: SessionStoreDiscoverySummary | null = useWorded(() => {
    if (providers.loading || providers.error !== null) return null;
    const signedIn = providers.rows.filter((row) => row.authenticated).length;
    const snap = config.snapshot;
    const models = snap !== null ? snap.models.length : 0;
    const slots = snap !== null ? snap.slots : [];
    const assignedSlots = slots.filter((slot) => slot.value !== null && slot.value !== '').length;
    return { signedIn, models, assignedSlots, totalSlots: slots.length };
  }, [providers.loading, providers.error, providers.rows, config.snapshot]);
  const readStoreHeld = useCallback(() => {
    void bridge.command({ kind: 'session.list' }).then((r) => setStoreHeld(r.ok ? null : r.code === 'workspace.store-missing' ? 'missing' : r.code === 'workspace.store-corrupt' ? 'corrupt' : null));
  }, []);
  useEffect(() => { queueMicrotask(readStoreHeld); }, [readStoreHeld]);
  const storeBackup = useCallback(async (kind: 'workspace.backup') => {
    const r = await workspaceAction(kind);
    readStoreHeld();
    readStoreStatus();

    return r;
  }, [readStoreHeld, readStoreStatus]);
  const storeAction = useCallback(async (kind: 'workspace.restore' | 'workspace.establishStore') => {
    const r = await workspaceAction(kind);
    readStoreHeld();
    readStoreStatus();
    return r;
  }, [readStoreHeld, readStoreStatus]);
  useEffect(() => {
    queueMicrotask(() => {
      void bridge.command({ kind: 'shell.hello' }).then((r) => {
        if (!r.ok) return;
        const v = r.value as { version?: string; build?: string | null; standalone?: boolean; thirdPartyLicenses?: boolean };
        setAbout({ version: v.version ?? '?', build: v.build ?? null, standalone: v.standalone === true, thirdPartyLicenses: v.thirdPartyLicenses === true });
      });
    });
  }, []);
  const openExternal = useCallback(async (url: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const r = await bridge.command({ kind: 'shell.openExternal', url });
    return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
  }, []);
  const openThirdPartyLicenses = useCallback(async (): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const r = await bridge.command({ kind: 'shell.openThirdPartyLicenses' });
    return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
  }, []);
  /**
   * REQ-SHELL-163 / REQ-STARTUP-129: the About page's diagnostics card — this window's capture and the stored choices, read
   * when Settings mounts and replaced by each gesture's answer. The renderer names no path: main opens the chooser and the
   * window's own run directory.
   */
  const [diagnosticsCard, setDiagnosticsCard] = useState<DiagnosticsCardState | null>(null);
  const diagnosticsCommand = useCallback(async (req: Extract<CommandRequest, { kind: `diagnostics.${string}` }>): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const r = await bridge.command(req);
    if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
    if (req.kind !== 'diagnostics.openRunDirectory') setDiagnosticsCard(r.value as DiagnosticsCardState);
    return { ok: true };
  }, []);
  useEffect(() => { queueMicrotask(() => { void diagnosticsCommand({ kind: 'diagnostics.state' }); }); }, [diagnosticsCommand]);
  /**
   * PD-SHELL-020 (R-147): Settings › About's Updates region reads the updater's already-held local state from main
   * (`update.about`, zero network requests per REQ-SHELL-139) at mount and whenever channel 17 moves.
   */
  const shellUpdateState = useShellState((s) => s.updateState);
  const [updateAbout, setUpdateAbout] = useState<UpdateAboutState | null>(null);
  const refreshUpdateAbout = useCallback(() => {
    void bridge.command({ kind: 'update.about' }).then((r) => {
      if (!r.ok) return;
      const parsed = UpdateAboutStateSchema.safeParse(r.value);
      if (parsed.success) setUpdateAbout(parsed.data);
    });
  }, []);
  useEffect(() => { queueMicrotask(refreshUpdateAbout); }, [refreshUpdateAbout, shellUpdateState]);
  const updateAction = useCallback(async (kind: 'update.restart' | 'update.install' | 'update.cancel' | 'update.openReleasePage'): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const r = await bridge.command({ kind });
    refreshUpdateAbout();
    return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
  }, [refreshUpdateAbout]);
  const shownUpdateAbout: UpdateAboutState | null = useWorded(() => {
    if (updateAbout === null) return null;
    if (updateAbout.status === 'ready' || updateAbout.status === 'downloading' || shellUpdateState.phase === 'none') return updateAbout;
    if (shellUpdateState.phase === 'ready') {
      return { ...updateAbout, status: 'ready', version: shellUpdateState.version ?? updateAbout.version, latestVersion: shellUpdateState.version ?? updateAbout.latestVersion, inPlace: shellUpdateState.inPlace === true };
    }
    return { ...updateAbout, status: 'downloading', version: shellUpdateState.version ?? updateAbout.version, latestVersion: shellUpdateState.version ?? updateAbout.latestVersion, measured: shellUpdateState.measured ?? updateAbout.measured };
  }, [updateAbout, shellUpdateState]);
  // ADR-0015: the Hooks category's data — re-read from the sources on every refresh (REQ-CONFIG-014); the tab starts no hook.
  const [summary, setSummary] = useState<HooksSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    if (workspace === null) { setSummary(null); return; }
    setLoading(true);
    const r = await bridge.command({ kind: 'hooks.summary', ...(sessionId ? { sessionId } : {}) });
    setLoading(false);
    if (r.ok) { setSummary(r.value as HooksSummary); setError(null); } else setError(r.detail ?? r.headline);
  }, [workspace, sessionId]);
  useEffect(() => { queueMicrotask(() => { void refresh(); }); }, [refresh]);
  // REQ-ORCH-026: the catalogue is static for the build; read once per Settings mount.
  const [playbooks, setPlaybooks] = useState<PlaybookCatalogue | null>(null);
  // A refused read is said with its reason, not left reading forever (PD-CONFIG-017 revision 2 §1).
  const [playbooksError, setPlaybooksError] = useState<string | null>(null);
  useEffect(() => { queueMicrotask(() => {
    void bridge.command({ kind: 'playbooks.catalogue' }).then(
      (r) => { if (r.ok) setPlaybooks(r.value as PlaybookCatalogue); else setPlaybooksError(r.detail ?? r.headline); },
      (cause: unknown) => { setPlaybooksError(String(cause)); },
    );
  }); }, []);
  const act = async (req: Parameters<typeof bridge.command>[0]) => {
    const r = await bridge.command(req);
    if (!r.ok) setError(r.detail ?? r.headline);
    await refresh();
  };
  const hooks = {
    summary, loading, error,
    onRefresh: () => { void refresh(); },
    onReview: () => { void act({ kind: 'hooks.review' }); },
    onClear: () => { void act({ kind: 'hooks.clearDecision' }); },
    onToggle: (agent: HookAgentId, hookId: string | null, on: boolean) => { void act({ kind: 'hooks.setToggle', agent, hookId, on }); },
  };
  // Part AJ2 — REQ-TRACE-508..511 from the Project category's traceability card, through the board's command family
  // (`requirements.operation` / `requirements.cancel`, REQ-TRACE-512): main replaces the workspace with the open root
  // and stamps the actor; the reply is the service's `traceability.result` value, which the card maps to §1481's sentences.
  const traceability = useWorded(() => ({
    workspace,
    onOperate: async (operation: 'check' | 'regenerate' | 'baselines' | 'compare', base?: string) => {
      const r = await bridge.command({ kind: 'requirements', command: { name: 'requirements.operation', workspace: workspace ?? '', operation, ...(base === undefined ? {} : { base }) } });
      return r.ok ? { ok: true as const, reply: r.value } : { ok: false as const, reason: r.detail ?? r.headline };
    },
    onCancel: async (operation: 'check' | 'regenerate' | 'baselines' | 'compare') => {
      const r = await bridge.command({ kind: 'requirements', command: { name: 'requirements.cancel', workspace: workspace ?? '', operation } });
      return r.ok ? { ok: true as const, cancelled: (r.value as { cancelled?: boolean } | null)?.cancelled === true } : { ok: false as const, reason: r.detail ?? r.headline };
    },
  }), [workspace]);
  /*
   * PD-WORKSPACE-013 revision 2: below that card stand this workspace's tasks and the last code-intelligence setup, read
   * from the setup's own status (`mcp.setup` with `action: 'status'`, the MCP servers page's reading). The page starts no
   * setup; its link opens MCP servers.
   */
  const setupStatus = mcp.setup;
  const { onRefresh: readRecord } = init;
  const { readSetup, setupError } = mcp;
  const projectInit = useWorded(() => ({
    state: init.state, error: init.error, onInitialize: init.onInitialize, onCheckAgain: init.onCheckAgain, setup: setupStatus, setupError,
    // Refresh reads the record and the setup's status together, and answers with the record's read.
    onRefresh: async () => { const [read] = await Promise.all([readRecord(), readSetup()]); return read; },
  }), [init.state, init.error, init.onInitialize, init.onCheckAgain, setupStatus, setupError, readRecord, readSetup]);
  /*
   * ADR-0063 — the Skills category. The catalog is the run host's (`skills.read`); the POLICY is configuration
   * and joins the pending settings like every other destination-1 value, so Save writes it through Tier A
   * (REQ-CONFIG-256/258) and the save bar governs it. Rescan and Load-file are neither: REQ-WORKSPACE-069 and
   * REQ-WORKSPACE-151 both say they change no policy and mark nothing dirty, so they call the run host directly
   * and bump the shell's `skillsRevision` so the composer re-registers its commands (REQ-CHAT-034).
   */
  const [skillsState, setSkillsState] = useState<SkillsState | null>(null);
  const skillsChanged = useShellState((s) => s.skillsChanged);
  const refusalLine = (refused: { readonly headline: string; readonly detail?: string | undefined }): string => (refused.detail === undefined ? refused.headline : `${refused.headline}: ${refused.detail}`);
  // OQ-386 point 1: what the list says while it has no answer. Only a null here lets an empty list claim nothing was discovered.
  const [skillsListNote, setSkillsListNote] = useState<string | null>(SKILLS_DISCOVERING_NOTE());
  // The read that may still land: a newer read, a rescan or a hand-loaded skill retires the ones before it.
  const skillsRead = useRef(0);
  const readSkillsState = useCallback(async () => {
    const read = ++skillsRead.current;
    if (workspace === null) { setSkillsState(null); setSkillsListNote(null); return; }
    setSkillsListNote(SKILLS_DISCOVERING_NOTE());
    const r = await askUntilDiscovered(
      // A closed link rejects, and no asking again answers it: it is said where the list stands rather than left as "discovering".
      () => bridge.command({ kind: 'skills.read' }).catch((cause: unknown) => ({ ok: false as const, code: 'skills.read-failed', headline: t('renderer.main.thePortableSkillsCouldNotBe'), detail: String(cause) })),
      (refused) => {
        if (refused.ok) return;
        // A catalogue on its way leaves nothing to show from a read before it, which may have been of another workspace.
        setSkillsState(null);
        setSkillsListNote(refused.code === SKILLS_DISCOVERING_CODE ? SKILLS_DISCOVERING_NOTE() : refused.code === SKILLS_DISCOVERY_STALLED_CODE ? SKILLS_DISCOVERY_STALLED() : refusalLine(refused));
      },
      () => skillsRead.current !== read,
    );
    if (r === null) return;
    // OQ-279: a refusal (the configuration did not load) leaves no projection standing — never the last one read.
    setSkillsState(r.ok ? (r.value as SkillsState) : null);
    setSkillsListNote(r.ok ? null : refusalLine(r));
  }, [workspace]);
  // Re-read on a configuration change too: `skills.enabled` and both override maps are configuration, so a Save
  // must put the resolved policy back on the rows rather than leaving the screen's own copy standing.
  // Leaving Settings unmounts it (AppShell draws the active view alone), so the cleanup retires the read: a wedged walk would otherwise keep one more asker for each visit.
  useEffect(() => readWhileMounted(() => { void readSkillsState(); }, () => { skillsRead.current += 1; }), [readSkillsState, config.snapshot]);
  const skills = useMemo(() => ({
    state: skillsState,
    listNote: skillsListNote,
    home,
    // OQ-279 / REQ-CONFIG-478: an unloaded configuration draws no row, switch or action; the Instructions page draws its report once, at the top.
    ...(config.snapshot && !config.snapshot.loadOk ? { fatal: config.snapshot } : {}),
    // REQ-CONFIG-279: the selectors show what the SCREEN holds, so an unsaved choice does not snap back.
    ...(config.pending ? { pending: config.pending.skills } : {}),
    onEnabled: (value: boolean) => config.onChange({ kind: 'skillsEnabled', value }),
    onLoadMode: (name: string, value: SkillLoadModeName) => config.onChange({ kind: 'skillLoad', name, value }),
    onInvocationMode: (name: string, value: SkillInvocationModeName) => config.onChange({ kind: 'skillInvocation', name, value }),
    onRescan: async () => {
      const r = await bridge.command({ kind: 'skills.rescan' });
      if (!r.ok) return { ok: false as const, reason: r.detail ?? r.headline };
      const state = r.value as SkillsState;
      skillsRead.current += 1;
      setSkillsState(state);
      setSkillsListNote(null);
      skillsChanged();
      return { ok: true as const, count: state.skills.length, skipped: state.skipped.length };
    },
    onLoadFile: async () => {
      const r = await bridge.command({ kind: 'skills.loadFile' });
      if (!r.ok) return { ok: false as const, reason: r.detail ?? r.headline };
      const outcome = r.value as { cancelled: boolean; name?: string; state?: SkillsState };
      // REQ-WORKSPACE-151: a dismissal returns no selection and changes nothing — not the list, not the commands.
      if (outcome.cancelled) return { ok: true as const, cancelled: true };
      if (outcome.state) { skillsRead.current += 1; setSkillsState(outcome.state); setSkillsListNote(null); }
      skillsChanged();
      return { ok: true as const, cancelled: false, ...(outcome.name === undefined ? {} : { name: outcome.name }) };
    },
  }), [skillsState, skillsListNote, home, config, skillsChanged]);
  /*
   * PD-WORKSPACE-002 / PD-CONFIG-017 — the Instructions page. The inventory is the configuration snapshot's; the
   * per-file POLICY and the role prompt fields both join the pending settings like every other destination-1 value, so
   * Save writes them through Tier A and the save bar governs them. The role edits go through the page's own onChange,
   * the same callback the Models, Personas and Runtime pages use (REQ-CONFIG-259/341).
   */
  const instructions = useMemo(() => ({
    // The switches show what the SCREEN holds, so an unsaved choice does not snap back.
    ...(config.pending ? { pending: config.pending.instructions.overrides, settings: config.pending } : {}),
    onToggle: (id: string, value: InstructionStateName) => config.onChange({ kind: 'instructionToggle', id, value }),
    onChange: config.onChange,
    // REQ-CONFIG-424: with no configuration service the flow's editor is drawn and disabled.
    disabled: !config.serviceAvailable,
  }), [config]);
  // PD-CONFIG-012: the stored value is a page, or one of REQ-CONFIG-269's categories from before the pages, which opens the page that holds it.
  const initialCategory = settingsPageFor(settingsCategory) ?? 'setup';
  return (<>
    <SettingsView
      session={session}
      workspace={workspace}
      onBackup={() => storeBackup('workspace.backup')}
      onRestore={() => storeAction('workspace.restore')}
      storeHeld={storeHeld}
      storeStatus={storeStatus}
      discoverySummary={discoverySummary}








      onEstablishStore={() => storeAction('workspace.establishStore')}
      hooks={hooks}
      playbooks={playbooks}
      playbooksError={playbooksError}
      initialCategory={initialCategory}
      providerSignedIn={providers.loading || providers.error !== null ? null : providers.rows.some((row) => row.authenticated)}
      /*
       * PD-SHELL-021 (R-150): Settings › Appearance's own preferences, each owned here — the theme registry and the
       * running theme (the palette and the first-launch setup's theme group set the same state), the motion setting, the agent
       * pop-out, the two Interface toggles and REQ-SHELL-070's reset, which acts on the four pane layouts this window
       * holds beside their stored records.
       */
      appearance={{
        themes: THEMES,
        activeTheme: theme.name,
        onTheme,
        reducedMotion,
        onReducedMotion: onMotion,
        language: { offered: windowLanguage.offered, stored: storedLanguage, onChange: windowLanguage.change },
        agentPopout: popOut,
        onAgentPopout: onPopOut,
        terminalPopout,
        onTerminalPopout,
        worktreeCleanupPrompt,
        onWorktreeCleanupPrompt,
        desktopNotifications,
        onResetPanels,
      }}
      onCategory={(id) => { void bridge.command({ kind: 'prefs.set', key: 'interface/settingsTab', value: id }); }}
      config={{ ...config, providers, dictationCredential, confinement: confinement.verdict, onRecheckConfinement: confinement.onRecheck, permissionModes: permissionModes.read, onReadPermissionModes: permissionModes.onRead, planReleased: session?.planReleased === true }}
      mcp={{ ...mcp, ...(config.snapshot && !config.snapshot.loadOk ? { fatal: config.snapshot } : {}) }}
      display={{
        autoCollapseTools: display.autoCollapseTools,
        groupTools: display.groupTools,
        onAutoCollapseTools: (v) => writeDisplayPref('display/autoCollapseTools', v),
        onGroupTools: (v) => writeDisplayPref('display/groupToolCalls', v),
        showReasoning: display.showReasoning,
        onShowReasoning: (v) => writeDisplayPref('display/showReasoning', v),
      }}
      about={{
        info: about, onOpenExternal: openExternal, onOpenThirdPartyLicenses: openThirdPartyLicenses,
        updates: {
          state: shownUpdateAbout,
          onRestart: () => updateAction('update.restart'),
          onInstall: () => updateAction('update.install'),
          onCancel: () => updateAction('update.cancel'),
          onOpenReleasePage: () => updateAction('update.openReleasePage'),
        },
        diagnostics: {
          state: diagnosticsCard,
          onLevel: (level) => diagnosticsCommand({ kind: 'diagnostics.setLevel', level }),
          onChooseFolder: () => diagnosticsCommand({ kind: 'diagnostics.chooseOutputDir' }),
          onCapture: () => diagnosticsCommand({ kind: 'diagnostics.capture' }),
          onOpenRunDirectory: () => diagnosticsCommand({ kind: 'diagnostics.openRunDirectory' }),
        },
      }}
      traceability={traceability /* Part AJ2 */}
      projectInit={workspace === null ? undefined : projectInit /* Part AS */}
      skills={skills /* ADR-0063 */}
      instructions={instructions /* PD-WORKSPACE-002 */}
    />
    {guardDialog}
  </>);
}

/**
 * REQ-NOTIFY-044 / REQ-SHELL-115 — the closed action vocabulary, dispatched here and nowhere else. Each member
 * carries its object's identity, so the handler acts without a further lookup, and an action naming a view, a settings
 * category or a library tab outside the owning domain's vocabulary is NOT dispatched (ADR-0049's sixth decision).
 * Those vocabularies are imported from the domains that own them rather than restated, so neither can drift.
 *
 * No member writes into the user's project: the project action navigates only (REQ-NOTIFY-047).
 */
function dispatchNoticeAction(action: NoticeAction): void {
  const shell = useShellState.getState();
  switch (action.kind) {
    case 'open-view':
      // REQ-SHELL-023's seven ids, imported; an unknown id is a silent no-op inside `switchView` (REQ-SHELL-025).
      if (!isViewId(action.view)) { console.warn(`notice action named a view outside REQ-SHELL-023: ${textOf(action.view)}`); return; }
      shell.switchView(action.view);
      return;
    case 'open-settings':
      // REQ-CONFIG-269's categories, imported from the Settings view that owns the list.
      if (!SETTINGS_CATEGORIES.some((c) => c.id === action.category)) { console.warn(`notice action named a settings category outside REQ-CONFIG-269: ${action.category}`); return; }
      shell.openSettings(action.category);
      return;
    case 'open-hook-review':
      // ESC-34: the action names the workspace whose hooks it concerns, and the review is for THAT workspace. Notices are
      // application-wide, so this window may hold another one (a second window, or a switch since the notice was raised):
      // main reaches the named workspace — the window holding it surfaced, else one added for it, asking nothing
      // (PD-SHELL-001 revision 2, OQ-267 ruled 2026-10-13 under R-072) — and opens its review there. Until 2026-10-13 this case compared the name with this window's workspace and
      // opened nothing on a mismatch (docs/archive/defects/a-hook-review-notice-for-another-workspace-opens-nothing.md).
      // A refusal — "Open a workspace before reviewing its hooks", "This workspace declares no hooks" — is published as a
      // persistent notice in main's words (REQ-NOTIFY-254, REQ-NOTIFY-003). Until 2026-10-14 it reached the console alone
      // (docs/archive/defects/a-refused-hook-review-notice-action-is-reported-only-to-the-renderer-console.md).
      void reportNoticeActionRefusal(bridge, 'open-hook-review', bridge.command({ kind: 'hooks.review', workspace: action.workspace }));
      return;
    case 'open-provider-sign-in':
      // REQ-WORKSPACE-152: clause (3)'s notice starts the flow at the catalog step, which is `add`. Clause (1)'s
      // re-authenticate entry names a provider and is reached from the Settings surface, not from a notice; no notice
      // in this build names one, so that branch has no caller and is recorded rather than guessed at.
      if (action.provider !== undefined) {
        console.warn(`notice action "open-provider-sign-in" named ${action.provider}: re-authenticate from a notice is not built`);
        return;
      }
      void bridge.command({ kind: 'providers.open', mode: 'add' });
      return;
    case 'focus-session':
      // PD-SHELL-001 revision 3 (OQ-292, ruled 2026-10-14 under R-072): the action names the session AND the workspace the run
      // host recorded it under, and the notice is every window's. Main reaches that workspace — the window holding it surfaced,
      // else one added for it, asking nothing — and asks THAT window, on channel 16, to focus the session through its own load
      // (the `onSessionFocus` listener in `App`). This window focuses nothing itself unless it is the one reached. From
      // 2026-10-14 until this revision a press here for a session another workspace holds was not dispatched
      // (docs/archive/defects/a-focus-session-notice-action-acts-in-a-window-holding-another-workspace.md).
      // A refusal — "The window holding the session closed before it could focus it", "No main window is open" — is published
      // as a persistent notice in main's words (REQ-NOTIFY-254, REQ-NOTIFY-003), a refused reach REQ-SHELL-019 already reported
      // only logged. Until 2026-10-15 it reached the console alone
      // (docs/archive/defects/a-refused-focus-session-or-project-setup-notice-action-is-reported-only-to-the-renderer-console.md).
      void reportNoticeActionRefusal(bridge, 'focus-session', bridge.command({ kind: 'session.focusFromNotice', sessionId: action.sessionId, workspace: action.workspace }));
      return;
    case 'open-library':
      // REQ-LIBRARY-103's three tab names, imported from the domain that owns the list — the same discipline the
      // view and the settings category take. An action naming a tab outside it is not dispatched (ADR-0049's
      // sixth decision), and `openLibrary` ignores an unknown name a second time on the way in.
      if (!(LIBRARY_TABS as readonly string[]).includes(action.tab)) { console.warn(`notice action named a Library tab outside REQ-LIBRARY-103: ${action.tab}`); return; }
      shell.openLibrary(action.tab);
      return;
    case 'revert-proposal-review':
      void bridge.command({ kind: 'improvements.undoReview', id: action.id });
      return;
    case 'install-update':
      // The updater (first-release-plan.md §4.6, 2026-09-28): `Update now` on the offer notice and `Try again` on the
      // failure notice (REQ-STARTUP-116/120). Main holds the offer and runs REQ-STARTUP-122's sequence; this window
      // names no version, no asset and no URL.
      void bridge.command({ kind: 'update.install' });
      return;
    case 'restart':
      // `Restart now`, on the `Update installed` notice and on the title-bar indicator's ready state (REQ-STARTUP-121,
      // PD-SHELL-018): the hand-over to the updated installation is main's, behind REQ-STARTUP-174's guards, which main asks.
      void bridge.command({ kind: 'update.restart' });
      return;
    case 'cancel-update':
      // REQ-STARTUP-170 (PD-STARTUP-008 item 1, PD-SHELL-005 revision 2; R-117): the download notice's `Cancel download` and the
      // title-bar indicator's cancel, one member and one result from either place (REQ-SHELL-115). Main holds the one download;
      // it ends it, removes what it wrote, and changes the notice by OQ-554's rule.
      void bridge.command({ kind: 'update.cancel' });
      return;
    case 'open-release-page':
      // PD-SHELL-018 revision 2 (OQ-556), PD-STARTUP-014 (R-117, the plan's Stage 3): the link-only offer's action. Main holds
      // the release's page beside the offer, checks it at the press and opens it in the default browser; this window names no
      // address. A press with no offer held is main's log line; a failed opening is main's transient error (REQ-SHELL-040).
      void bridge.command({ kind: 'update.openReleasePage' });
      return;
    case 'retry-run':
      // REQ-NOTIFY-045 (OQ-178): the draft as the window last published it, else as stored (REQ-NOTIFY-066), else the
      // followed session's last submitted prompt — `retryRun` decides, and a refusal is said rather than swallowed.
      void (async () => {
        let draft = composerDraft.current;
        if (draft === null) {
          const stored = await bridge.command({ kind: 'composer.readDraft' });
          draft = stored.ok ? (stored.value as { text: string }).text : '';
        }
        const r = await retryRun(draft);
        if (!r.ok) void bridge.command({ kind: 'notice.report', severity: 'warning', title: t('renderer.main.nothingWasRetried'), message: r.reason, persistent: true });
      })();
      return;
    case 'open-project-init':
      // PD-WORKSPACE-005 revision 3 (OQ-294, ruled 2026-10-14 under R-072): both project-setup banners carry this action,
      // naming their project's folder. Notices are application-wide, so this window may hold another workspace: main reaches
      // the named one by PD-SHELL-001 revision 2's reach — the window holding it surfaced, else one added for it, asking
      // nothing — and opens Settings › Project there (channel 15). Revision 2 (OQ-262) had a press for a project no window
      // held say "Project <name> is not open in any window." here and do nothing else. Until 2026-10-14 this arm dispatched
      // nothing, and no notice raised the action. A refusal — "The window holding the project closed before Settings › Project
      // could open" — is published as the focus-session arm's is (REQ-NOTIFY-254, REQ-NOTIFY-003); until 2026-10-15 it reached
      // the console alone.
      void reportNoticeActionRefusal(bridge, 'open-project-init', bridge.command({ kind: 'projectInit.open', workspace: action.workspace }));
      return;
    case 'open-cloud-account':
    case 'save-settings':
      // Members REQ-NOTIFY-044 fixes that this arm does not dispatch; the attempt is recorded. Neither has a target in this
      // build (no hosted cloud, no proposal store). (`open-project-init` was among them until 2026-10-14, OQ-262;
      // `retry-run` until 2026-10-02, its target `retryRun` above.)
      console.warn(`notice action "${action.kind}" has no target in this build`);
      return;
  }
}

/** REQ-SHELL-069's pane-layout keys — one per registered view, and PD-SHELL-022's `sidebar` beside them: REQ-SHELL-070's reset (PD-SHELL-021) writes them by name. */
const PANE_LAYOUT_KEYS = { overview: 'panels/overview/state', git: 'panels/git/state', library: 'panels/library/state', workspace: 'panels/workspace/state', sidebar: 'panels/sidebar/state' } as const;

function App({ initialOnboarding, version, workspace, home, generalWorkspace, initialTheme, initialReducedMotion, settingsCategory, circuitBreakerAtBoot, circuitBreakerHostOff, initialLayout, initialGitLayout, initialLibraryLayout, initialWorkspaceLayout, initialSidebarLayout, initialPopOut, initialTerminalPopout, initialWorktreeCleanupPrompt, initialDesktopNotifications }: { initialDesktopNotifications: { readonly on: boolean; readonly supported: boolean }; generalWorkspace: boolean; initialOnboarding: OnboardingView | null; initialLayout: PaneLayout | undefined; initialGitLayout: PaneLayout | undefined; initialLibraryLayout: PaneLayout | undefined; initialWorkspaceLayout: PaneLayout | undefined; initialSidebarLayout: PaneLayout | undefined; version: string; workspace: string; home: string | undefined; initialTheme: Theme; initialReducedMotion: boolean | undefined; settingsCategory: string; circuitBreakerAtBoot: boolean; circuitBreakerHostOff: boolean; initialPopOut: boolean; initialTerminalPopout: boolean; initialWorktreeCleanupPrompt: boolean }) {
  // REQ-SHELL-073: the "agent pop-out" preference, persisted through the preference command; default off.
  const [popOut, setPopOut] = useState(initialPopOut);
  // REQ-CHAT-067 (Part Z): the tool-grouping display preference, default ON, in the desktop preference store;
  // owned by `displayPrefs` since Part AG, so the Display settings category and the transcript read one value.
  const groupTools = useStore(displayPrefs, (s) => s.groupTools);
  const changePopOut = useCallback((value: boolean) => { setPopOut(value); void bridge.command({ kind: 'prefs.set', key: 'interface/agentPopout', value }); }, []);
  // PD-SHELL-021: REQ-SHELL-109's terminal auto-open and REQ-GIT-135's post-merge prompt, the two Interface toggles of
  // REQ-CONFIG-400 that had no control before Settings › Appearance drew one. Each is written at once, outside Save
  // (ADR-0042), and the outcome is handed back so the page can state a refusal.
  const [terminalPopout, setTerminalPopout] = useState(initialTerminalPopout);
  const changeTerminalPopout = useCallback(async (value: boolean) => {
    setTerminalPopout(value);
    const r = await bridge.command({ kind: 'prefs.set', key: 'interface/terminalPopout', value });
    return r.ok ? { ok: true as const } : { ok: false as const, reason: r.detail ?? r.headline };
  }, []);
  const [worktreeCleanupPrompt, setWorktreeCleanupPrompt] = useState(initialWorktreeCleanupPrompt);
  const changeWorktreeCleanupPrompt = useCallback(async (value: boolean) => {
    setWorktreeCleanupPrompt(value);
    const r = await bridge.command({ kind: 'prefs.set', key: 'interface/worktreeCleanupPrompt', value });
    return r.ok ? { ok: true as const } : { ok: false as const, reason: r.detail ?? r.headline };
  }, []);
  const [desktopNotifications, setDesktopNotifications] = useState(initialDesktopNotifications.on);
  const changeDesktopNotifications = useCallback(async (value: boolean) => {
    setDesktopNotifications(value);
    const r = await bridge.command({ kind: 'prefs.set', key: 'notifications/desktop', value });
    return r.ok ? { ok: true as const } : { ok: false as const, reason: r.detail ?? r.headline };
  }, []);
  const session = useStore(replica, (s) => s.session);
  const noticeEntries = useStore(notices, (s) => s.entries);
  const [theme, setTheme] = useState(initialTheme);
  const [reducedMotion, setReducedMotion] = useState(() => initialReducedMotion ?? motionReduced());
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserSessions, setBrowserSessions] = useState<readonly SessionListItemPayload[]>([]);
  const [browserLoading, setBrowserLoading] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [models, setModels] = useState<readonly string[]>([]);
  // REQ-CHAT-009: whether the options have ARRIVED, which is not the same as there being any — a workspace that
  // configures none is loaded with nothing to offer, and the chip says so rather than staying on a loading label.
  const [modelsLoaded, setModelsLoaded] = useState(false);
  // REQ-SHELL-069: the Overview's pane split, per user, under panels/.
  const [layout, setLayout] = useState<PaneLayout | undefined>(initialLayout);
  const onLayout = useCallback((l: PaneLayout) => { setLayout(l); void bridge.command({ kind: 'prefs.set', key: 'panels/overview/state', value: l }); }, []);
  // REQ-GIT-076/153: the Git view's split, keyed `git` (REQ-SHELL-069), per user.
  const [gitLayout, setGitLayout] = useState<PaneLayout | undefined>(initialGitLayout);
  const onGitLayout = useCallback((l: PaneLayout) => { setGitLayout(l); void bridge.command({ kind: 'prefs.set', key: 'panels/git/state', value: l }); }, []);
  // REQ-LIBRARY-106 / REQ-SHELL-069 (Part X): the Prompts tab's split, keyed `library`, per user.
  const [libraryLayout, setLibraryLayout] = useState<PaneLayout | undefined>(initialLibraryLayout);
  const onLibraryLayout = useCallback((l: PaneLayout) => { setLibraryLayout(l); void bridge.command({ kind: 'prefs.set', key: 'panels/library/state', value: l }); }, []);
  // Part AB — REQ-CHAT-010 / REQ-SHELL-069: the Workspace's transcript/composer divider, keyed `workspace`, per user.
  const [workspaceLayout, setWorkspaceLayout] = useState<PaneLayout | undefined>(initialWorkspaceLayout);
  const onWorkspaceLayout = useCallback((l: PaneLayout) => { setWorkspaceLayout(l); void bridge.command({ kind: 'prefs.set', key: 'panels/workspace/state', value: l }); }, []);
  // PD-SHELL-022 clause 1: the open sidebar's width, keyed `sidebar`, per user (REQ-SHELL-069 as the directive extends it).
  const [sidebarLayout, setSidebarLayout] = useState<PaneLayout | undefined>(initialSidebarLayout);
  const onSidebarLayout = useCallback((l: PaneLayout) => { setSidebarLayout(l); void bridge.command({ kind: 'prefs.set', key: 'panels/sidebar/state', value: l }); }, []);
  /**
   * REQ-SHELL-070 (PD-SHELL-021): "Reset panel sizes" restores every registered divider to its declared default —
   * including the views not on screen — and asks for no confirmation. `declaredPaneLayouts` holds the figures
   * themselves (each view's own constant, the sidebar's included) and keeps a side panel that is collapsed
   * collapsed, and its caller here is the STORE: the Workspace's record is read again at this press rather than
   * taken from the boot copy above, because a boot whose read answered nothing would have the reset write declared
   * widths over a stored collapsed panel's `0`. Where that read is refused the plan leaves the Workspace out and its
   * view does not move: the reset cannot tell a collapsed panel from an open one, and either figure would take a
   * state the user set away. The sidebar carries no such state (PD-SHELL-022) and is written and moved with the
   * other layouts.
   */
  const onResetPanels = useCallback(async () => {
    const stored = await bridge.command({ kind: 'prefs.get', key: PANE_LAYOUT_KEYS.workspace });
    const plan = declaredPaneLayouts(stored.ok
      ? { read: true as const, layout: (stored.value as { value?: PaneLayout }).value ?? undefined }
      : { read: false as const });
    // The five in-memory values move with the writes, so the views already mounted are at the declared defaults
    // before the store's answer arrives. The setters are the five above (`workspace` last, as the plan orders the
    // layouts); a view the plan leaves out does not move (above).
    for (const { view, layout } of plan) {
      if (view === 'overview') setLayout(layout);
      else if (view === 'git') setGitLayout(layout);
      else if (view === 'library') setLibraryLayout(layout);
      else if (view === 'sidebar') setSidebarLayout(layout);
      else setWorkspaceLayout(layout);
    }
    const written = await Promise.all(plan.map(({ view, layout }) => bridge.command({ kind: 'prefs.set', key: PANE_LAYOUT_KEYS[view], value: layout })));
    const refused = written.find((r) => !r.ok);
    return refused === undefined ? { ok: true as const } : { ok: false as const, reason: refused.detail ?? refused.headline };
  }, []);
  // Part X: the saved prompts, above every view (REQ-LIBRARY-105), and the stash dialog they open (REQ-LIBRARY-141).
  const prompts = usePrompts(workspace);
  /*
   * Channel 15 — PD-WORKSPACE-005 revision 3 (OQ-294): main reached THIS window — surfaced it, or added it — because it holds the
   * workspace a project-setup banner named, and this window opens Settings › Project, where REQ-WORKSPACE-103 puts the
   * recorded outcome and its retry. A Settings-to-Settings move is free (REQ-CONFIG-287), so an unsaved edit in another
   * category stays pending. Once listening, the window tells main so (`projectInit.ready`), and an open main held for it
   * while it loaded — a window the press added, or a second press during that load — arrives as the answer, once.
   */
  useEffect(() => {
    const open = (workspace: string | undefined) => {
      console.info(`project-setup action: opening Settings › Project for ${workspace ?? 'this workspace'}`);
      useShellState.getState().openSettings('initialization'); // PD-CONFIG-012: the page that holds the initialization card
    };
    const off = bridge.onProjectInitOpen((p) => { open((p as { workspace?: string }).workspace); });
    void bridge.command({ kind: 'projectInit.ready' }).then((outcome) => {
      if (outcome.ok && (outcome.value as { owed?: boolean } | undefined)?.owed === true) open(undefined);
    });
    return off;
  }, []);
  const [stashOpen, setStashOpen] = useState(false);
  const git = useGitState(workspace);
  /**
   * PD-SHELL-019 (R-143), over REQ-SHELL-125 / REQ-SESSION-184: "New session" opens no dialog. It releases the followed
   * session, empties the composer and shows Workspace, and the next message starts the new session — the previous run
   * carries on in the background. The run-start mode stays the composer's control (REQ-ORCH-152) and the sandbox mode
   * the configured one; a run that shares the workspace's tree still forces a worktree at the start (PD-GIT-001), and
   * `/new worktree [branch]` asks for one (clause 2). An existing worktree is the entry agent's to enter (PD-GIT-004).
   * Clause 3: a start from this window is attended at launch — the window holds a presenter (REQ-TOOLS-053,
   * REQ-SANDBOX-101) — so the unattended advisory of REQ-TOOLS-192 and REQ-SANDBOX-107 is empty and nothing is shown (OQ-239).
   */
  const startNewSession = useCallback(async (options: NewSessionOptions = {}): Promise<{ ok: true } | { ok: false; reason: string }> => {
    let held: LaunchChoices | null = null;
    if (options.worktree !== undefined) {
      // The default branch is derived from an id main mints and keeps for this window's next start (REQ-GIT-007).
      const id = await bridge.command({ kind: 'session.newId' });
      if (!id.ok) return { ok: false, reason: id.detail ?? id.headline };
      const branch = options.worktree.branch ?? defaultSessionBranch((id.value as { sessionId: string }).sessionId);
      const checked = validateBranchName(branch, { derived: options.worktree.branch === undefined });
      if (!checked.ok) return { ok: false, reason: checked.error };
      held = { isolation: { branch: checked.name } };
    }
    useShellState.getState().setLaunchOptions(held);
    // REQ-MONITOR-249/252: multi-session host — the previous run carries on in the background. Its relay
    // subscription is kept so background notices and terminal frames still reach this window; the replica
    // simply follows nothing until the next prompt starts the new session. REQ-NOTIFY-031/032: main is told the window
    // no longer shows it, so its ending names it (`session.release`) rather than reading as the focused run's.
    const released = replica.getState().sessionId;
    if (released !== null) void bridge.command({ kind: 'session.release', sessionId: released }).catch(() => undefined);
    replica.getState().follow(null);
    useShellState.getState().switchView('workspace');
    requestAnimationFrame(() => requestAnimationFrame(() => { const input = document.querySelector<HTMLTextAreaElement>('.composer__input'); if (input) { input.value = ''; input.focus(); } }));
    return { ok: true };
  }, []);
  useEffect(() => windowTheme.subscribe(setTheme), []);
  // REQ-MONITOR-144: the run header's model selector offers the configured models.
  useEffect(() => {
    if (workspace === '(no workspace)') return;
    queueMicrotask(() => { void bridge.command({ kind: 'config.read' }).then((r) => { if (r.ok) { setModels((r.value as ConfigSnapshot).models); setModelsLoaded(true); } }); });
    return bridge.onConfigChanged((p) => { setModels((p as { snapshot: ConfigSnapshot }).snapshot.models); setModelsLoaded(true); });
  }, [workspace]);
  // REQ-SESSION-109: a session found paused at the message limit presents the dialog at once, once per pause.
  const presentedPause = useRef<string | null>(null);
  useEffect(() => {
    if (!session || session.executionStatus !== 'paused_message_limit') { if (session && session.executionStatus !== 'paused_message_limit') presentedPause.current = null; return; }
    const key = `${session.id}:${session.pausedAtCount ?? ''}`;
    if (presentedPause.current === key) return;
    presentedPause.current = key;
    void bridge.command({ kind: 'pause.present', payload: { sessionId: session.id, count: session.pausedAtCount ?? session.iterationsCompleted, limit: session.messageLimit, tokens: session.tokenUsage } });
  }, [session]);
  const changeTheme = useCallback((name: ThemeName) => windowTheme.change(name), []);
  const changeMotion = useCallback(async (value: boolean) => {
    const r = await bridge.command({ kind: 'prefs.set', key: 'ui/reduced_motion', value });
    if (!r.ok) return { ok: false as const, reason: r.detail ?? r.headline };
    setStoredMotionPreference(value);
    setReducedMotion(value);
    return { ok: true as const };
  }, []);
  // PD-SHELL-016 clause 3: the sidebar's sessions — this workspace's `session.list`, read when the window opens, when the
  // followed session changes or stops being busy (the Overview's own triggers, REQ-MONITOR-174), and after every act of the
  // session browser. A refused read says so in the sidebar and leaves the browser to state the reason.
  const [sidebarRows, setSidebarRows] = useState<readonly SessionListItemPayload[]>([]);
  const [sidebarState, setSidebarState] = useState<'idle' | 'loading' | 'error'>('loading');
  const readSidebarSessions = useCallback(async (): Promise<void> => {
    if (workspace === '(no workspace)') { setSidebarRows([]); setSidebarState('idle'); return; }
    const result = await bridge.command({ kind: 'session.list' });
    if (result.ok) { setSidebarRows((result.value as { sessions: SessionListItemPayload[] }).sessions); setSidebarState('idle'); }
    else setSidebarState('error');
  }, [workspace]);
  const sidebarKey = session ? `${session.id}:${isBusy(session.executionStatus) ? 'busy' : session.executionStatus}` : 'none';
  useEffect(() => { queueMicrotask(() => { void readSidebarSessions(); }); }, [readSidebarSessions, sidebarKey]);
  const loadSessions = useCallback(async (): Promise<readonly SessionListItemPayload[]> => {
    setBrowserOpen(true);
    setBrowserLoading(true);
    setBrowserError(null);
    const result = await bridge.command({ kind: 'session.list' });
    setBrowserLoading(false);
    if (!result.ok) {
      setBrowserError(result.detail ?? result.headline);
      return [];
    }
    const rows = (result.value as { sessions: SessionListItemPayload[] }).sessions;
    setBrowserSessions(rows);
    return rows;
  }, []);
  // PD-CHAT-020: keep the exchange in this window while other views are active.
  const side = useSideChat(bridge.command, openLink, async (prompt) => {
    if (useShellState.getState().composer?.hasDraft) return t('renderer.main.sendOrStashTheMainDraft');
    await startNewSession();
    // The New session transition clears its input on the second frame. Load after that reset.
    requestAnimationFrame(() => requestAnimationFrame(() => loadIntoComposer(prompt)));
    return null;
  });
  useEffect(() => {
    slashOpeners.sideChat = side.open;
    return () => { delete slashOpeners.sideChat; };
  }, [side.open]);
  // Part AN — see `slashOpeners`: the launch dialog and the session browser, reachable from the composer's catalogue.
  useEffect(() => {
    slashOpeners.newSession = startNewSession;
    slashOpeners.openSessions = () => { void loadSessions(); };
    // Stage C — PD-WORKSPACE-001: the transient offer's action opens THIS window's own start-session surface,
    // the same REQ-SHELL-125 dialog `/new` and the Overview's control open. `Acknowledgements.tsx` is a leaf
    // with no bridge and no access to App's state, so it reads this binding at the moment it is activated.
    bindNewSessionOpener(() => { void startNewSession(); });
    return () => { delete slashOpeners.newSession; delete slashOpeners.openSessions; bindNewSessionOpener(null); };
  }, [startNewSession, loadSessions]);
  /** Part U: the browser's actions. Each is a command answered with a value or a reason; the list is read again afterwards. */
  const refreshSessions = useCallback(async (): Promise<void> => {
    const result = await bridge.command({ kind: 'session.list' });
    if (result.ok) { const rows = (result.value as { sessions: SessionListItemPayload[] }).sessions; setBrowserSessions(rows); setSidebarRows(rows); setSidebarState('idle'); }
  }, []);
  const outcomeOf = <T,>(r: CommandOutcome): { ok: true; value?: T } | { ok: false; reason: string } => (r.ok ? { ok: true, value: r.value as T } : { ok: false, reason: r.detail ?? r.headline });
  const deleteSession = useCallback(async (sessionId: string) => {
    const r = await bridge.command({ kind: 'session.delete', sessionId });
    // The relay subscription is per window per session: drop it whether the deleted session was
    // focused or running in the background, so no further frames for it reach this window.
    void bridge.command({ kind: 'session.unsubscribe', sessionId }).catch(() => undefined);
    if (r.ok && replica.getState().sessionId === sessionId) {
      // The window followed the session that is now gone: stop following it rather than render a record that no longer exists.
      replica.getState().follow(null);
    }
    return outcomeOf<DeleteOutcome>(r);
  }, []);
  const openSession = useCallback(async (sessionId: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const result = await bridge.command({ kind: 'session.resume', sessionId });
    if (!result.ok) {
      // REQ-MONITOR-249/252: focusing a background run that is already live is not a resume — the
      // engine reports that session as already active, and following it is the correct outcome.
      const alreadyLive = result.code === 'session.run-active'
        || /already active in this application/i.test(`${result.detail ?? ''} ${result.headline ?? ''}`);
      if (!alreadyLive) return { ok: false, reason: result.detail ?? result.headline };
    }
    // Multi-session focus switch: keep the previous session's relay subscription so its background
    // notices and terminal frames keep reaching this window; the replica follows only the focused one.
    replica.getState().follow(sessionId);
    const subscribed = await bridge.command({ kind: 'session.subscribe', sessionId });
    if (!subscribed.ok) return { ok: false, reason: subscribed.detail ?? subscribed.headline };
    useShellState.getState().switchView('workspace');
    setBrowserOpen(false);
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.composer__input')?.focus()));
    return { ok: true };
  }, []);

  /*
   * Channel 16 — PD-SHELL-001 revision 3 (OQ-292): main reached THIS window because it holds the workspace a `focus-session`
   * notice names, and this window focuses the session through its own load, as its session browser would; a refusal (a
   * deleted session) is raised by main as the ordinary load error. Once listening, the window tells main so, and a focus main
   * held for it while it loaded — a window the reach added — arrives as the answer, once.
   */
  useEffect(() => {
    const focus = (sessionId: string) => { void openSession(sessionId).then((r) => { if (!r.ok) console.warn(`notice action "focus-session": session ${sessionId} could not be focused here: ${r.reason}`); }); };
    const off = bridge.onSessionFocus((p) => {
      const sessionId = (p as { sessionId?: unknown }).sessionId;
      if (typeof sessionId === 'string' && sessionId !== '') focus(sessionId);
    });
    void bridge.command({ kind: 'session.focusReady' }).then((outcome) => {
      const held = outcome.ok ? (outcome.value as { sessionId?: string | null } | undefined)?.sessionId : null;
      if (typeof held === 'string' && held !== '') focus(held);
    });
    focusSession = focus;
    return () => { off(); focusSession = null; };
  }, [openSession]);

  /*
   * REQ-LIBRARY-125/126 (PD-LIBRARY-002): the improvement analysis activity, which main has published on its own
   * channel since Part V with nothing reading it. It is application-wide rather than this session's — one FIFO
   * orders every pass — so it lands in the shell store, where the title bar and the run header each read it
   * without owning the other. The last publication a shutdown makes carries `active: false`, which is what
   * REQ-LIBRARY-127's "the indicators MUST end hidden" comes to here.
   */
  useEffect(() => {
    // PD-LIBRARY-002 revision 2 (e): `retrospective_pending` is this window's own workspace's, which main sends per window.
    const apply = (p: unknown): void => {
      const payload = p as { active?: boolean; pass?: AnalysisPass; retrospective_pending?: boolean };
      useShellState.getState().setImprovementAnalysis({ active: payload.active === true, pass: payload.pass ?? 'post_run', retrospectivePending: payload.retrospective_pending === true });
    };
    const unsubscribe = bridge.onImprovementActivity(apply);
    // Read once, after subscribing, as the initialization state and the re-authentication prompts are: a publication main sent
    // before this window subscribed never reached it, so a window opened while its workspace's retrospective is pending would
    // draw the gesture available until the next one. A later publication arrives after this answer on the same pipe.
    queueMicrotask(() => { void bridge.command({ kind: 'improvements.activity' }).then((r) => { if (r.ok) apply(r.value); }); });
    return unsubscribe;
  }, []);

  /*
   * PD-SHELL-018 (R-117): the updater's phase on channel 17, the title-bar indicator's whole input. Application-wide — one
   * download, one pending update (REQ-STARTUP-177) — so it lands in the shell store the title bar reads. Read once after
   * subscribing, as the improvement activity is, so a window opened while a download runs draws the indicator at once.
   */
  useEffect(() => {
    const apply = (p: unknown): void => {
      const parsed = UpdateStateSchema.safeParse(p);
      if (parsed.success) useShellState.getState().setUpdateState(parsed.data);
      else console.warn('update:state publication did not parse; the indicator keeps its last state');
    };
    const unsubscribe = bridge.onUpdateState(apply);
    queueMicrotask(() => { void bridge.command({ kind: 'update.state' }).then((r) => { if (r.ok) apply(r.value); }); });
    return unsubscribe;
  }, []);

  /*
   * PD-CHAT-002 (superseding REQ-CHAT-098/099): question prompts auto-open docked at the bottom of the transcript.
   * Approval prompts retain their own window dialog (ADR-0019/ADR-0048).
   */
  const openTrailer = useCallback((trailer: TrailerRow) => {
    if (trailer.sort === 'question') {
      document.querySelector<HTMLElement>('[data-testid="question-stepper"]')?.focus();
      return;
    }
    void bridge.command({ kind: 'approval.raise', requestId: trailer.requestId });
  }, []);
  const branchItem = useWorded(() => branchStripItem(git.state, session?.worktreeBranch ?? null), [git.state, session]);
  // REQ-TOOLS-184 / REQ-TOOLS-131: the configured preset (the strip's mode with no session focused) and the file-access
  // opt-out, re-read on every configuration change. The saved values, which are what runs use.
  const stripConfig = useConfigSnapshot(workspace);
  // PD-CONFIG-021 clause 2: under a run profile the model and the mode the strip names are the profile's, as the composer's are.
  const stripRun = useNextRun(stripConfig, session);
  const configuredMode = stripRun.snapshot?.runtime.permission_mode ?? null;
  const outsideWorkspace = stripConfig?.runtime.allow_outside_workspace === true;
  // REQ-SHELL-041: `● CB armed` from the same saved snapshot, the boot answer standing until it arrives and the host override
  // (`ROTARIS_CIRCUIT_BREAKER=off`) disarming it as it disarms every run's supervisor.
  const circuitBreakerArmed = stripCircuitBreakerArmed(stripConfig?.circuitBreakerEnabled, circuitBreakerAtBoot, circuitBreakerHostOff);
  // REQ-SANDBOX-121 / REQ-MONITOR-257: the focused session's confinement backend, re-bound with focus; absent unless confined.
  const sandboxFlag = session ? session.sandboxed : null;
  const sandboxBackend = session?.sandboxBackend ?? '';
  const sandboxItem = useWorded(() => statusStripSandboxItem(sandboxFlag === null ? null : { sandboxed: sandboxFlag, sandboxBackend }), [sandboxFlag, sandboxBackend]);
  // REQ-SHELL-041: the Settings view's unsaved edits.
  const unsavedSettings = useStore(settingsUnsaved, (s) => s.dirty);
  // REQ-SHELL-043: the model a run started from this window uses — the entry role's, as the composer's model chip names it.
  // Selected as the one string, so the window root re-renders when the model changes and not on every transcript row.
  // PD-CONFIG-021 clause 2: null while the model can be named; otherwise why not, which the strip says in its place.
  const stripUnnamed = stripRun.refusal ?? (stripRun.underProfile && !stripRun.snapshot ? stripRun.reason : null);
  const stripModel = useStore(replica, (s) => (stripRun.underProfile ? (stripRun.snapshot ? nextEntryOf(stripRun.snapshot, s.session).model : '') : entryOf(stripConfig, s.rows, s.session).model));
  // REQ-SHELL-044/045: this workspace's tokens and cost, re-read as the focused session's own usage moves.
  const usagePulse = session ? `${session.id}:${session.tokenUsage.input + session.tokenUsage.output}:${session.cost}` : 'none';
  const usage = useWorkspaceUsage(workspace, usagePulse);
  // REQ-SHELL-047: the window's width decides which items are shown — read as its band, so a resize that crosses no
  // threshold rebuilds nothing (REQ-TOOLS-184).
  const windowWidth = stripWidthBand(useWindowWidth());
  // REQ-TOOLS-184: the memo depends on the two primitives of the focused session it shows, never the whole record, so a
  // replica update that changes nothing the strip displays rebuilds nothing.
  const focusedMode = session?.permissionMode ?? null;
  const backgroundSessions = session?.backgroundSessions ?? 0;
  const status = useWorded<readonly StatusItem[]>(
    () => stripItems(windowWidth, {
      // REQ-SHELL-038/039/040: the workspace path, as the title-bar chip shortens it, a link to the folder.
      workspace: workspace === '(no workspace)' ? null : { label: workspaceDisplayLabel(workspace, home, generalWorkspace), path: workspace, open: () => { openWorkspaceFolder(workspace); } },
      // REQ-SHELL-038 / REQ-GIT-122/161: the checked-out branch, the focused session's worktree branch first.
      branch: { text: branchItem.text, suffix: branchItem.suffix, title: branchItem.title, description: branchItem.description, state: branchItem.state },
      // REQ-SHELL-041 / REQ-TOOLS-184: text, never colour alone. With no session focused the mode is the configured preset
      // the next run starts from, never a literal (live-run finding L7).
      safety: { circuitBreakerArmed, unsavedSettings, outsideWorkspace, mode: statusStripModeItem(focusedMode, configuredMode) },
      // REQ-SANDBOX-121: beside the file-access flag, the OS confinement the focused session's run had (OQ-184).
      sandbox: sandboxItem,
      // REQ-SHELL-043: the composer's model chip's own words, and the model it names in the tooltip, so the two never differ.
      model: stripModelItem(modelChipLabel(modelsLoaded, models, stripModel || null, stripUnnamed === null), stripUnnamed),
      tokens: usage.tokens,
      cost: usage.cost,
      backgroundSessions,
    }),
    [windowWidth, workspace, home, generalWorkspace, branchItem, circuitBreakerArmed, unsavedSettings, outsideWorkspace, focusedMode, backgroundSessions, configuredMode, sandboxItem, stripModel, stripUnnamed, modelsLoaded, models, usage],
  );
  // Part W: Ctrl+L (REQ-CHAT-002) and every other chord of REQ-SHELL-049 are the command registry's, bound once by the
  // shell's `useCommandShortcuts`; the Ctrl+L effect that lived here is gone. ADR-0048's application modality: the palette
  // and the keyboard help register with main's window registry through `window.modality`, and main disables input in the
  // persona windows for the duration.
  const onModality = useCallback((active: boolean) => { void bridge.command({ kind: 'window.modality', active }); }, []);
  // PD-SHELL-003: state is re-read after every toggle and whenever the host resizes the window (snap/maximize included).
  const [windowMaximized, setWindowMaximized] = useState(false);
  const readWindowState = useCallback(() => {
    void bridge.command({ kind: 'window.state' }).then((r) => {
      if (r.ok) setWindowMaximized((r.value as { maximized: boolean }).maximized);
    });
  }, []);
  useEffect(() => {
    readWindowState();
    window.addEventListener('resize', readWindowState);
    return () => window.removeEventListener('resize', readWindowState);
  }, [readWindowState]);
  const toggleWindowMaximize = useCallback(() => {
    void bridge.command({ kind: 'window.toggleMaximize' }).then(readWindowState);
  }, [readWindowState]);
  /**
   * Stage B — REQ-SHELL-035: the chip asks, and main decides. The command carries NO folder: main
   * evaluates REQ-SHELL-021's three gates, opens the native chooser and interprets the answer, so no
   * surface can skip a gate or name a folder it was not given (REQ-SHELL-020 attributes the request
   * to this window by its sender). The outcome reaches this window as a notice or a new window, never
   * as a return value worth reading here.
   */
  const chooseWorkspace = useCallback((newWindow: boolean) => { void bridge.command({ kind: 'workspace.choose', ...(newWindow ? { newWindow: true } : {}) }); }, []);
  const openRequirementSession = useCallback((id: string) => { void openSession(id); }, [openSession]); // Part AK2 — REQ-TRACE-266/269: the board's session opener is the window's own, memoised so the host is built once.
  /*
   * Part AS — ADR-0064. The window owns the setup dialog, and the automatic opening is made HERE so it
   * happens once per workspace open whichever view the user is on (REQ-WORKSPACE-105: "the dialog SHALL be
   * opened automatically at most once per workspace open"). The composer gate keeps its own reading of the
   * same pushed state; both read, neither invents.
   */
  /*
   * PD-WORKSPACE-010 — the first-launch setup. Main holds whether it is owed and answers the facts its steps are derived
   * from (`onboarding.read`); this root re-reads them after each act and when the configuration changes, and sends every
   * act on the path the rest of the window uses: the provider's sign-in, the configuration's writes, the composer's start.
   */
  const [onboarding, setOnboarding] = useState<OnboardingView | null>(initialOnboarding);
  const refreshOnboarding = useCallback(async () => {
    const r = await bridge.command({ kind: 'onboarding.read' });
    if (r.ok) setOnboarding((current) => (current === null ? null : r.value as OnboardingView));
  }, []);
  const onboardingShown = onboarding !== null;
  // The read is asked for, never made, inside the effect: its answer sets state from a callback, as `useConfigSnapshot`'s does.
  useEffect(() => { if (onboardingShown) queueMicrotask(() => { void refreshOnboarding(); }); }, [onboardingShown, stripConfig, refreshOnboarding]);
  const firstRunConfig = useMemo<FirstRunConfig | null>(() => (stripConfig === null ? null : { slots: Object.fromEntries(stripConfig.slots.map((slot) => [slot.slot, slot.value])), models: stripConfig.models }), [stripConfig]);
  const chooseSetupProject = useCallback(async (take: ProjectTake) => {
    const r = await bridge.command({ kind: 'onboarding.chooseProject', ...(take === 'started-in' ? { useCurrent: true } : {}), ...(take === 'general' ? { general: true } : {}) });
    if (!r.ok) return { ok: false as const, reason: r.detail ?? r.headline };
    if ((r.value as { cancelled?: boolean } | undefined)?.cancelled === true) return { ok: true as const, cancelled: true as const };
    await refreshOnboarding();
    return { ok: true as const };
  }, [refreshOnboarding]);
  const signInForSetup = useCallback(async (req: { providerId: string; label: string; baseUrl: string; apiKey: string; replace: boolean; allowEmpty: boolean }): Promise<ProviderSignInResult | { outcome: 'error'; message: string }> => {
    const r = await bridge.command({ kind: 'provider.signIn', providerId: req.providerId, ...(req.label === '' ? {} : { label: req.label }), ...(req.baseUrl === '' ? {} : { baseUrl: req.baseUrl }), apiKey: req.apiKey, ...(req.replace ? { replace: true } : {}), ...(req.allowEmpty ? { allowEmpty: true } : {}), quiet: true });
    if (!r.ok) return { outcome: 'error', message: r.detail ?? r.headline };
    await refreshOnboarding();
    return r.value as ProviderSignInResult;
  }, [refreshOnboarding]);
  // PD-WORKSPACE-010 clause 3 with REQ-PROVIDER-096: a provider's own sign-in, started from the setup's model step.
  const authenticateForSetup = useCallback(async (req: { providerId: string; allowEmpty: boolean }): Promise<ProviderSignInResult | { outcome: 'error'; message: string }> => {
    const r = await bridge.command({ kind: 'provider.authenticate', providerId: req.providerId, ...(req.allowEmpty ? { allowEmpty: true } : {}), quiet: true });
    if (!r.ok) return { outcome: 'error', message: r.detail ?? r.headline };
    await refreshOnboarding();
    return r.value as ProviderSignInResult;
  }, [refreshOnboarding]);
  const signInPromptForSetup = useCallback(async (): Promise<ProviderSignInPrompt | null> => {
    const r = await bridge.command({ kind: 'provider.authPrompt' });
    return r.ok ? (r.value as { prompt: ProviderSignInPrompt | null }).prompt : null;
  }, []);
  const cancelSetupSignIn = useCallback((): void => { void bridge.command({ kind: 'provider.authCancel' }); }, []);
  const openSetupLink = useCallback((url: string): void => { void bridge.command({ kind: 'shell.openExternal', url }); }, []);
  const assignSetupSlot = useCallback(async (slot: ModelSlotName, model: string) => {
    const r = await bridge.command({ kind: 'config.save', save: { slots: { [slot]: model } } });
    return r.ok ? { ok: true as const } : { ok: false as const, reason: r.detail ?? r.headline };
  }, []);
  const setSetupMode = useCallback((mode: PermissionPreset) => setMode(mode), []);
  const submitFirstPrompt = useCallback(async (text: string) => {
    const r = await submitPrompt(text, []);
    if (r.ok) useShellState.getState().switchView('workspace');
    return r;
  }, []);
  const finishOnboarding = useCallback((outcome: OnboardingOutcome) => {
    setOnboarding(null);
    void bridge.command({ kind: 'onboarding.finish', outcome });
  }, []);
  const initialization = useInitialization();
  const reauth = useReauthPrompt();
  const projectSetup = useShellState((s) => s.projectSetup);
  const autoOpenProjectSetup = useShellState((s) => s.autoOpenProjectSetup);
  const closeProjectSetup = useShellState((s) => s.closeProjectSetup);
  // REQ-WORKSPACE-105: due on the same reading as the composer gate, so a background run in progress does not hold the
  // automatic opening back until it ends (OQ-123).
  const promptDueNow = setupPromptDue(initialization.state);
  const autoOpened = useRef(false);
  useEffect(() => {
    if (promptDueNow && !autoOpened.current) { autoOpened.current = true; autoOpenProjectSetup(); }
  }, [promptDueNow, autoOpenProjectSetup]);
  return (<>
    <AppShell
      onModality={onModality}
      windowControls={{
        maximized: windowMaximized,
        onMinimize: () => { void bridge.command({ kind: 'window.minimize' }); },
        onToggleMaximize: toggleWindowMaximize,
        onClose: () => { void bridge.command({ kind: 'window.close' }); },
      }}
      version={version}
      workspacePath={workspace}
      generalWorkspace={generalWorkspace}
      home={home}
      // PD-SHELL-016 clause 5: the followed session is named in the title bar at every width (REQ-WORKSPACE-017's session half),
      // so the folded rail never leaves the operator without it; the label is the session list's own.
      sessionName={session ? sidebarRows.find((row) => row.sessionId === session.id)?.label ?? null : null}
      onChooseWorkspace={chooseWorkspace}
      statusItems={status}
      views={{
        overview: <Overview workspace={workspace} popOut={popOut} layout={layout} onLayout={onLayout} reducedMotion={reducedMotion} onListSessions={() => { void loadSessions(); }} onOpenSession={openSession} onNewSession={() => startNewSession()} libraryRevision={prompts.revision} />,
        // Part AL2: the terminal host around the Workspace — the row previews, the pop-out click and the toolbar control read it (REQ-SHELL-079/080/108).
        workspace: <TerminalHostProvider host={terminalHost}><Workspace models={models} modelsLoaded={modelsLoaded} workspace={workspace} popOut={popOut} prompts={prompts} onOpenStash={() => setStashOpen(true)} groupTools={groupTools} layout={workspaceLayout} onLayout={onWorkspaceLayout} onOpenTrailer={openTrailer}
          // REQ-NOTIFY-071 / ADR-0048: the followed session's re-authentication prompt (REQ-NOTIFY-030), drawn by the Workspace
          // view in its own row beside the continuing run (OQ-181) — in flow, so no control of the window or the view is under it.
          reauthPrompt={reauth.prompt !== null ? <ReauthPrompt key={reauth.prompt.sessionId} prompt={reauth.prompt} onSubmit={reauth.onSubmit} onDismiss={reauth.onDismiss} signIn={reauth.signIn} /> : null} />{side.panel}</TerminalHostProvider>,
        git: <Git workspace={workspace} git={git} layout={gitLayout} onLayout={onGitLayout} />,
        library: <Library prompts={prompts} layout={libraryLayout} onLayout={onLibraryLayout} />,
        requirements: <RequirementsBoard bridge={bridge} workspace={workspace} onOpenSession={openRequirementSession} />, // Part AK2 — the Requirements view, the third since PD-SHELL-015 (REQ-TRACE-230/381): the board over the bridge; the host lives in `ui/requirements/host.tsx`.
        settings: <Settings workspace={workspace === '(no workspace)' ? null : workspace} home={home} theme={theme} reducedMotion={reducedMotion} settingsCategory={settingsCategory} onTheme={changeTheme} onMotion={changeMotion} terminalPopout={terminalPopout} onTerminalPopout={changeTerminalPopout} worktreeCleanupPrompt={worktreeCleanupPrompt} onWorktreeCleanupPrompt={changeWorktreeCleanupPrompt} desktopNotifications={{ on: desktopNotifications, supported: initialDesktopNotifications.supported, onChange: changeDesktopNotifications }} onResetPanels={onResetPanels} popOut={popOut} onPopOut={changePopOut} />,
      }}
      notices={noticeEntries}
      onNoticesRead={readNotices}
      onNoticesRemove={removeNotices}
      onNoticeClose={(noticeId) => { void bridge.command({ kind: 'notice.close', noticeId }); }}
      onNoticeOpenProject={(noticeId) => { void reportNoticeActionRefusal(bridge, 'open-project', bridge.command({ kind: 'notice.openProject', noticeId })); }}
      onAction={dispatchNoticeAction}
      acknowledgements={acknowledgements}
      onOpenSessions={() => { void loadSessions(); }}
      sidebarSessions={{
        rows: sidebarRows, state: sidebarState, currentId: session?.id ?? null,
        // A row focuses its session and shows the Workspace; a refusal is the browser's to state, so it opens with the list.
        onOpen: (sessionId) => { void openSession(sessionId).then((r) => { if (r.ok) useShellState.getState().switchView('workspace'); else void loadSessions(); }); },
        onBrowse: () => { void loadSessions(); },
        onNew: () => { void startNewSession(); },
      }}
      /*
       * Part AS — ADR-0064 / REQ-WORKSPACE-106: a WINDOW-level dialog, drawn by the shell rather than inside a view, so
       * navigating elsewhere does not dismiss a decision the product is waiting on and the rest of the application stays
       * navigable while it is open. It opens by itself at most once per workspace open (REQ-WORKSPACE-105), and otherwise
       * only when the user asks — from the Workspace sidebar's Project section or from Settings › Project
       * (REQ-WORKSPACE-113). The shell's `windowDialog` slot stands it below the title bar.
       */
      sidebarLayout={sidebarLayout}
      onSidebarLayout={onSidebarLayout}
      windowDialog={projectSetup !== null && initialization.state !== null
        ? <ProjectSetupDialog state={initialization.state} auto={projectSetup === 'auto'} onInitialize={initialization.onInitialize} onSkip={initialization.onSkip} onClose={closeProjectSetup} />
        : undefined}
    />
    {/* PD-WORKSPACE-010 clause 7 (revision 3): the theme is chosen in the setup's project step, with the setter Settings
        uses; no theme dialog opens by itself, after the setup or at any launch. */}
    {onboarding !== null && (
      <FirstRunSetup version={version} home={home} view={onboarding} config={firstRunConfig}
        windowControls={{ maximized: windowMaximized, onMinimize: () => { void bridge.command({ kind: 'window.minimize' }); }, onToggleMaximize: toggleWindowMaximize, onClose: () => { void bridge.command({ kind: 'window.close' }); } }}
        onChooseProject={chooseSetupProject} onSignIn={signInForSetup} onAuthenticate={authenticateForSetup} onSignInPrompt={signInPromptForSetup} onCancelSignIn={cancelSetupSignIn} onOpenLink={openSetupLink} onAssignSlot={assignSetupSlot} onSetMode={setSetupMode} onSubmit={submitFirstPrompt} onFinish={finishOnboarding}
        themes={THEMES} activeTheme={theme.name} onTheme={changeTheme} />
    )}
    {browserOpen && (
      <SessionBrowser sessions={browserSessions} loading={browserLoading} error={browserError} onOpen={openSession} onDismiss={() => setBrowserOpen(false)}
        onRefresh={refreshSessions}
        onRepair={async (sessionId) => outcomeOf<{ report: RepairReportPayload }>(await bridge.command({ kind: 'session.repair', ...(sessionId === null ? {} : { sessionId }) }))}
        onDelete={deleteSession}
        onExportRecords={async (sessionId) => outcomeOf<ExportOutcome>(await bridge.command({ kind: 'session.export', sessionId }))}
        onExportTrajectory={async (sessionIds) => outcomeOf<ExportOutcome>(await bridge.command({ kind: 'session.exportTrajectory', sessionIds: [...sessionIds] }))}
        onOpenLog={async (sessionId) => outcomeOf(await bridge.command({ kind: 'session.openLog', sessionId }))}
        onRevealFiles={async (sessionId) => outcomeOf(await bridge.command({ kind: 'session.revealFiles', sessionId }))}
        onBackup={() => workspaceAction('workspace.backup')}






        onRestore={() => workspaceAction('workspace.restore')}
      />
    )}
    {/* REQ-LIBRARY-141: the stash dialog, opened from the transcript toolbar (and, once the slash catalogue exists, by `/pop`). */}
    {stashOpen && (
      <StashDialog stash={prompts.stash} onClose={() => setStashOpen(false)}
        onTake={(index, remove) => { void prompts.take('stash', index, remove).then(loadIntoComposer); }} />
    )}
  </>);
}

/** REQ-CONFIG-329 / REQ-PROVIDER-140/141: the provider list and its actions, answered by main. */
/** ADR-0034 (Part S): the MCP category's data and actions — every read answered by the run host through main; probes one server at a time (REQ-MCP-092). */
function useMcp(initRunning: boolean): McpSettingsProps & { readonly setupError: string | null; readonly readSetup: () => Promise<void> } {
  const [listing, setListing] = useState<McpListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<Record<string, McpHealth>>({});
  const [probing, setProbing] = useState(false);
  const [secrets, setSecrets] = useState<McpSecretsView | null>(null);
  const [secretsServer, setSecretsServer] = useState<string | null>(null);
  // Minor 2 (rework round 1, 2026-11-09): the guided card's OWN view, read with `server: 'web_search'` — kept apart
  // from the chooser's `secrets` (which may be filtered to another server), so the card's stored-key state and its
  // delete action never blank when the user filters the stored-secrets table elsewhere.
  const [webSearchSecrets, setWebSearchSecrets] = useState<McpSecretsView | null>(null);
  const read = useCallback(async () => {
    setLoading(true);
    const r = await bridge.command({ kind: 'mcp.list' });
    setLoading(false);
    if (r.ok) { setListing(r.value as McpListing); setError(null); } else setError(r.detail ?? r.headline);
    // Round-3 Minor: the reads ANSWER their outcome — a refused command resolves in this codebase, so a caller that
    // needs to know (`readAfterWebSearchWrite`) must be told, not left to read a swallowed refusal as success.
    return r.ok ? { ok: true as const } : { ok: false as const, message: r.detail ?? r.headline };
  }, []);
  const readSecrets = useCallback(async (server: string | null) => {
    const r = await bridge.command({ kind: 'mcp.secrets', ...(server === null ? {} : { server }) });
    if (r.ok) setSecrets(r.value as McpSecretsView);
    return r.ok ? { ok: true as const } : { ok: false as const, message: r.detail ?? r.headline };
  }, []);
  const readWebSearchSecrets = useCallback(async () => {
    const r = await bridge.command({ kind: 'mcp.secrets', server: 'web_search' });
    if (r.ok) setWebSearchSecrets(r.value as McpSecretsView);
    return r.ok ? { ok: true as const } : { ok: false as const, message: r.detail ?? r.headline };
  }, []);
  /**
   * Round-3 Minor: the guided card's post-write re-read, reporting its OUTCOME. The three reads above set state only
   * on `r.ok`, so a refused command used to resolve as if the refresh had happened: the card then showed a stale view
   * with `refreshFailure: null` — the stale view round-2 Major 2 was meant to prevent. The first refusal's own words
   * travel back; every read is still attempted (the sets that succeed are the freshest the window can show).
   */
  const readAfterWebSearchWrite = useCallback(async () => {
    const answers = [await read(), await readSecrets(secretsServer), await readWebSearchSecrets()];
    for (const r of answers) if (!r.ok) return { ok: false as const, message: r.message };
    return { ok: true as const };
  }, [read, readSecrets, secretsServer, readWebSearchSecrets]);
  useEffect(() => { queueMicrotask(() => { void read(); void readSecrets(secretsServer); void readWebSearchSecrets(); }); }, [read, readSecrets, secretsServer, readWebSearchSecrets]);
  useEffect(() => bridge.onConfigChanged(() => { void read(); void readSecrets(secretsServer); void readWebSearchSecrets(); }), [read, readSecrets, secretsServer, readWebSearchSecrets]);
  // ADR-0035 (Part T) / REQ-MCP-112: the project-setup action's status, read at mount and polled every 500 ms while a run is under way.
  const [setup, setSetup] = useState<McpSetupStatus | null>(null);
  /**
   * ADR-0067 / REQ-MCP-120: the inbound surface's exposure, read at mount (a window that mounts while the surface is on
   * shows the port); the token is present ONLY on the enabling press's own answer (REQ-MCP-121: shown once), so a read
   * never carries it and this state remembers it for the session's display.
   */
  const [inbound, setInbound] = useState<InboundExposure | null>(null);
  const readInbound = useCallback(async () => {
    const r = await bridge.command({ kind: 'inbound.status' });
    if (r.ok) setInbound((prev) => { const v = r.value as InboundExposure; return prev?.token !== undefined && v.enabled ? { ...v, token: prev.token } : v; });
  }, []);
  useEffect(() => { queueMicrotask(() => { void readInbound(); }); }, [readInbound]);
  /** PD-MCP-006 / ADR-0069 point 4: the ACP surface's state, read at mount and after each press. It carries no token. */
  const [acp, setAcp] = useState<AcpSurfaceState | null>(null);
  const readAcp = useCallback(async () => {
    const r = await bridge.command({ kind: 'acp.status' });
    if (r.ok) setAcp(r.value as AcpSurfaceState);
  }, []);
  useEffect(() => { queueMicrotask(() => { void readAcp(); }); }, [readAcp]);
  // A refused status read is kept, so Settings › Initialization says it instead of reading forever.
  const [setupError, setSetupError] = useState<string | null>(null);
  const readSetup = useCallback(async () => {
    const r = await bridge.command({ kind: 'mcp.setup', action: 'status' });
    if (r.ok) { setSetup(r.value as McpSetupStatus); setSetupError(null); }
    else setSetupError(refusal(r));
  }, []);
  // PD-WORKSPACE-013 revision 2: read at mount and again whenever an initialization run starts or ends, since that run
  // performs the setup and nothing else would make this window read its outcome.
  useEffect(() => { queueMicrotask(() => { void readSetup(); }); }, [readSetup, initRunning]);
  useEffect(() => {
    if (setup?.state !== 'running') return undefined;
    const timer = setInterval(() => { void readSetup(); }, 500);
    return () => clearInterval(timer);
  }, [setup?.state, readSetup]);
  return {
    listing, loading, error, health, probing, secrets, webSearchSecrets,
    onRefresh: () => { void read(); void readSecrets(secretsServer); void readWebSearchSecrets(); },
    onSecretsServer: (server) => { setSecretsServer(server); },
    setup, setupError, readSetup,
    // The web search panel's presses (R-119), bound to this window's bridge. The re-read after a write is the listing
    // and BOTH secrets views together (B1's write fires main's existing `mcp.reload`, so the row refreshes without a
    // restart), answering its outcome so a refused read reaches the panel as `refreshFailure`. `enable` is the row
    // switch's own durable ON press (PD-CONFIG-006 revision 2): Save and test hands it the freshly listed row.
    webSearchSetup: bindWebSearchSetup({ command: (req) => bridge.command(req), read: readAfterWebSearchWrite, enable: (row) => pressMcpToggle({ command: (req) => bridge.command(req), read: async () => { await read(); } }, row, true) }),
    onSetupStart: async () => {
      const r = await bridge.command({ kind: 'mcp.setup', action: 'start' });
      if (r.ok) { setSetup(r.value as McpSetupStatus); return { ok: true, message: '' }; }
      // Open-time initialization may have started the same workspace's setup before this card was opened.
      // Follow that run instead of leaving stale "Not started" steps behind a refusal.
      if (r.code === 'mcp.setup.running') {
        const current = await bridge.command({ kind: 'mcp.setup', action: 'status' });
        if (!current.ok) return { ok: false, message: current.detail ?? current.headline };
        setSetup(current.value as McpSetupStatus);
        return { ok: true, message: '' };
      }
      return { ok: false, message: r.detail ?? r.headline };
    },
    onSetupCancel: async () => {
      const r = await bridge.command({ kind: 'mcp.setup', action: 'cancel' });
      if (r.ok) setSetup(r.value as McpSetupStatus);
    },
    onProbeAll: async () => {
      if (probing || !listing) return;
      setProbing(true);
      for (const row of listing.rows) {
        setHealth((h) => ({ ...h, [row.name]: { state: 'checking' } }));
        const r = await bridge.command({ kind: 'mcp.probe', name: row.name });
        const result = r.ok ? (r.value as { name: string; health: McpHealth }[])[0]?.health ?? { state: 'unreachable', detail: t('renderer.main.noAnswer') } : { state: 'unreachable' as const, detail: r.detail ?? r.headline };
        setHealth((h) => ({ ...h, [row.name]: result }));
      }
      setProbing(false);
    },
    onToggle: async (name, enabled) => {
      // PD-CONFIG-006: the decision — durable write vs session override — and the order (write → override clear →
      // re-read) live in `mcp-toggle.ts`, where a test drives them without a window.
      const row = (listing?.rows ?? []).find((r) => r.name === name);
      if (!row) {
        const r = await bridge.command({ kind: 'mcp.setEnabled', name, enabled });
        await read();
        return r.ok ? { ok: true, message: enabled ? t('renderer.main.enabledForThisSession', { name }) : t('renderer.main.disabledForThisSession', { name }) } : { ok: false, message: r.detail ?? r.headline };
      }
      return pressMcpToggle({ command: (req) => bridge.command(req), read: async () => { await read(); } }, row, enabled);
    },
    // ADR-0067 / REQ-MCP-120/121: the inbound surface's switch. The enabling press's answer carries the token ONCE — it is
    // remembered here for the card to show and is never re-read (so a later `inbound.status` cannot leak it).
    inbound: {
      exposure: inbound,
      onToggle: async (enabled) => {
        const r = await bridge.command({ kind: 'inbound.setEnabled', enabled });
        if (!r.ok) return { ok: false, message: r.detail ?? r.headline };
        const value = r.value as InboundExposure;
        setInbound(value);
        // REQ-MCP-121: the FRESH exposure rides back with the press, so the card shows the token the enabling answer
        // carries without reading a stale prop (BLOCKER of the review, 2026-11-25).
        return { ok: true, message: enabled ? t('renderer.main.theSurfaceIsOnForThis') : t('renderer.main.theSurfaceIsOffItsToken'), exposure: value };
      },
    },
    // PD-MCP-006 / ADR-0069 point 4: the ACP surface's switch, persisted by main until it is switched off.
    acp: {
      state: acp,
      onToggle: async (enabled) => {
        const r = await bridge.command({ kind: 'acp.setEnabled', enabled });
        if (!r.ok) { void readAcp(); return { ok: false, message: r.detail ?? r.headline }; }
        const value = r.value as AcpSurfaceState;
        setAcp(value);
        return { ok: true, message: enabled ? t('renderer.main.aCPIsOn') : t('renderer.main.aCPIsOff'), state: value };
      },
    },
  };
}

function useProviders(): ProvidersCardProps {
  const [rows, setRows] = useState<readonly ProviderRow[]>([]);
  // Reading from the first paint: the read starts on mount, and a list not yet read is not an empty list (REQ-CONFIG-388's
  // state stood for one frame under "No providers were discovered." before the first answer).
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(async () => {
    setLoading(true);
    const r = await bridge.command({ kind: 'providers.list' });
    setLoading(false);
    if (r.ok) { setRows(r.value as ProviderRow[]); setError(null); } else setError(r.detail ?? r.headline);
  }, []);
  useEffect(() => { queueMicrotask(() => { void read(); }); }, [read]);
  useEffect(() => bridge.onConfigChanged(() => { void read(); }), [read]);
  const outcome = async (req: Parameters<typeof bridge.command>[0]): Promise<{ ok: boolean; message: string }> => {
    const r = await bridge.command(req);
    await read();
    if (!r.ok) return { ok: false, message: r.detail ?? r.headline };
    return r.value as { ok: boolean; message: string };
  };
  return {
    rows, loading, error,
    onAdd: () => { void bridge.command({ kind: 'providers.open', mode: 'add' }); },
    onReauthenticate: (id) => { void bridge.command({ kind: 'providers.open', mode: 'reauthenticate', providerId: id }); },
    onCheck: async (id) => { await bridge.command({ kind: 'providers.health', id }); await read(); },
    onSave: (id, edit) => outcome({ kind: 'providers.save', id, apiKey: edit.apiKey, baseUrl: edit.baseUrl, validate: edit.validate }),
    onValidate: (id) => outcome({ kind: 'providers.validate', id }),
    onSignOut: (id) => outcome({ kind: 'providers.signOut', id }),
    onDelete: (id) => outcome({ kind: 'providers.delete', id }),
    onRefreshAll: () => outcome({ kind: 'providers.refresh', ids: 'all' }),
  };
}

/**
 * PD-CONFIG-010: the dictation endpoint's stored bearer, as the Settings field holds it. The read answers the masked value
 * alone and the two writes answer it again, so the field never receives the credential it stored. The write is immediate and
 * outside Save (REQ-CONFIG-417's destination 4), which the field's hint says in words.
 */
function useDictationCredential(): DictationCredentialFieldProps {
  const [masked, setMasked] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const read = useCallback(async () => {
    const r = await bridge.command({ kind: 'dictation.credential' });
    if (r.ok) setMasked((r.value as { masked: string | null }).masked);
  }, []);
  useEffect(() => { queueMicrotask(() => { void read(); }); }, [read]);
  const act = async (req: Parameters<typeof bridge.command>[0], done: string) => {
    setBusy(true);
    setMessage(null);
    const r = await bridge.command(req);
    setBusy(false);
    if (!r.ok) { setMessage(r.detail ?? r.headline); return; }
    setMasked((r.value as { masked: string | null }).masked);
    setMessage(done);
  };
  return {
    masked, busy, message,
    onStore: (value) => { void act({ kind: 'dictation.setCredential', value }, t('renderer.main.theCredentialWasStored')); },
    onClear: () => { void act({ kind: 'dictation.clearCredential' }, t('renderer.main.theStoredCredentialWasRemoved')); },
  };
}

async function boot(): Promise<void> {
  // PD-SHELL-024: before the first paint, in every window role, so nothing is drawn in another language first.
  const languageReply = await bridge.command({ kind: 'prefs.get', key: 'interface/language' });
  windowLanguage.adopt(languageReply.ok ? (languageReply.value as { value?: string }).value : undefined);
  const [themeReply, motionReply, categoryReply, layoutReply, gitLayoutReply, libraryLayoutReply, popOutReply, workspaceLayoutReply, sidebarLayoutReply, terminalPopoutReply, worktreePromptReply, desktopNotificationsReply] = await Promise.all([
    bridge.command({ kind: 'theme.get' }),
    bridge.command({ kind: 'prefs.get', key: 'ui/reduced_motion' }),
    bridge.command({ kind: 'prefs.get', key: 'interface/settingsTab' }),
    bridge.command({ kind: 'prefs.get', key: 'panels/overview/state' }),
    bridge.command({ kind: 'prefs.get', key: 'panels/git/state' }),
    bridge.command({ kind: 'prefs.get', key: 'panels/library/state' }),
    bridge.command({ kind: 'prefs.get', key: 'interface/agentPopout' }),
    bridge.command({ kind: 'prefs.get', key: 'panels/workspace/state' }),
    bridge.command({ kind: 'prefs.get', key: 'panels/sidebar/state' }),
    bridge.command({ kind: 'prefs.get', key: 'interface/terminalPopout' }),
    bridge.command({ kind: 'prefs.get', key: 'interface/worktreeCleanupPrompt' }),
    bridge.command({ kind: 'prefs.get', key: 'notifications/desktop' }),
  ]);
  const initialPopOut = popOutReply.ok ? (popOutReply.value as { value?: boolean }).value === true : false;
  // PD-SHELL-021: the two Interface toggles' stored values, read before the first paint like every other Settings value.
  // With nothing stored each answers its declared default (REQ-CONFIG-405), which is what `read` does in main.
  const initialTerminalPopout = terminalPopoutReply.ok ? (terminalPopoutReply.value as { value?: boolean }).value === true : false;
  const initialWorktreeCleanupPrompt = worktreePromptReply.ok ? (worktreePromptReply.value as { value?: boolean }).value !== false : true;
  const desktopNotificationsOn = desktopNotificationsReply.ok ? (desktopNotificationsReply.value as { value?: boolean }).value !== false : true;
  const initialLayout = layoutReply.ok ? ((layoutReply.value as { value?: PaneLayout }).value ?? undefined) : undefined;
  const initialGitLayout = gitLayoutReply.ok ? ((gitLayoutReply.value as { value?: PaneLayout }).value ?? undefined) : undefined;
  const initialLibraryLayout = libraryLayoutReply.ok ? ((libraryLayoutReply.value as { value?: PaneLayout }).value ?? undefined) : undefined;
  // Part AB — REQ-CHAT-010 / REQ-SHELL-069: the Workspace's transcript/composer split, read before the first paint.
  const initialWorkspaceLayout = workspaceLayoutReply.ok ? ((workspaceLayoutReply.value as { value?: PaneLayout }).value ?? undefined) : undefined;
  // PD-SHELL-022: the open sidebar's width, read before the first paint so the sidebar never jumps.
  const initialSidebarLayout = sidebarLayoutReply.ok ? ((sidebarLayoutReply.value as { value?: PaneLayout }).value ?? undefined) : undefined;
  const bootTheme = windowTheme.adopt(themeReply.ok ? (themeReply.value as { name?: string }).name : undefined);
  const motionSetting = motionReply.ok ? (motionReply.value as { value?: boolean }).value : undefined;
  setStoredMotionPreference(motionSetting);
  const settingsCategory = categoryReply.ok ? String((categoryReply.value as { value?: string }).value ?? 'setup') : 'setup';
  // Part AA: REQ-CHAT-167 and REQ-CHAT-067's two display preferences, read once before the first paint so no row is
  // drawn against a default the user has already changed.
  await readDisplayPrefs();
  const role = new URLSearchParams(window.location.search).get('role');
  if (role === 'side-chat') {
    const channel = new URLSearchParams(window.location.search).get('channel');
    if (channel) createReportingRoot(document.getElementById('root')!, 'side-chat', bridge.command, reloadThisWindow).render(<SideChatWindow channel={channel} onOpenLink={openLink} />);
    return;
  }
  if (role === 'approval') { await bootApproval(); return; }
  if (role === 'pause') { await bootPause(); return; }
  if (role === 'auth-recovery') { await bootAuthRecovery(); return; } // REQ-NOTIFY-072
  if (role === 'provider') { await bootProvider(); return; }
  if (role === 'hook-review') { await bootHookReview(); return; }
  if (role === 'persona') { await bootPersona(); return; }
  if (role === TERMINAL_WINDOW_ROLE) { await bootTerminal(); return; } // Part AL2 — the terminal window (REQ-SHELL-079..111)
  // Part AA's proof harness (verification only; main serves this role only under ROTARIS_CAPTURE_PNG + ROTARIS_ROWS_PROOF).
  if (role === 'rows-proof') {
    createReportingRoot(document.getElementById('root')!, 'rows-proof', bridge.command, reloadThisWindow).render(<StrictMode><RowProof onOpenLink={openLink} onAcknowledge={acknowledge} /><Acknowledgements store={acknowledgements} /></StrictMode>);
    return;
  }
  const hello = await bridge.command({ kind: 'shell.hello' });
  // Stage B — `home` rides the hello reply because REQ-WORKSPACE-149 rule 1 is a display rule and a
  // sandboxed renderer has no `node:os` (ADR-0051). It is optional on the way in: a reply from an
  // older main, or the fallback below, simply collapses nothing and draws the absolute path.
  const info = hello.ok ? (hello.value as { version: string; workspace: string; home: string | undefined; general?: boolean; processes: string[]; circuitBreakerArmed: boolean; circuitBreakerHostOff: boolean; desktopNotifications?: boolean }) : { version: '?', workspace: '(no workspace)', home: undefined, processes: [], circuitBreakerArmed: false, circuitBreakerHostOff: false };
  // R-091 (hardening §3.2 row 4): the boundary around the whole shell and the root's error options that report through
  // `notice.report` (`render-failure.tsx`); the fault seam is verification only, compiled out of a packaged build.
  // PD-WORKSPACE-010: read before the first paint, so a first launch opens on the setup and never flashes the shell first.
  const onboardingReply = await bridge.command({ kind: 'onboarding.read' });
  const initialOnboarding = onboardingReply.ok && (onboardingReply.value as OnboardingView).owed ? onboardingReply.value as OnboardingView : null;
  createReportingRoot(document.getElementById('root')!, 'main', bridge.command, reloadThisWindow).render(
    <StrictMode>
      {__ROTARIS_SEAMS__ ? <RenderFaultSeam /> : null}
      <App initialOnboarding={initialOnboarding} version={info.version} workspace={info.workspace} home={info.home} generalWorkspace={info.general === true} initialTheme={bootTheme} initialReducedMotion={motionSetting} initialLayout={initialLayout} initialGitLayout={initialGitLayout} initialLibraryLayout={initialLibraryLayout} initialWorkspaceLayout={initialWorkspaceLayout} initialSidebarLayout={initialSidebarLayout} settingsCategory={settingsCategory} circuitBreakerAtBoot={info.circuitBreakerArmed} circuitBreakerHostOff={info.circuitBreakerHostOff} initialPopOut={initialPopOut} initialTerminalPopout={initialTerminalPopout} initialWorktreeCleanupPrompt={initialWorktreeCleanupPrompt} initialDesktopNotifications={{ on: desktopNotificationsOn, supported: info.desktopNotifications !== false }} />
    </StrictMode>,
  );
}

void boot();
