import { t } from '@rotaris/i18n';
import type { AcknowledgementAction, CommandOutcome } from '@rotaris/contracts';
import type { HandOver } from '@rotaris/platform';
import type { BrowserWindow, BrowserWindowConstructorOptions, OpenDialogOptions } from 'electron';
import { PersonaWindows, TerminalWindows } from './windows.js';
import { onConsoleWarning } from './capture/console-relay.js';
import { integrationDeclinesWorkspaceOpen, type WorktreeIntegrationRunning } from './integration-guard.js';
import { secureWebPreferences } from './secure-web-preferences.js'; // R-091: one set of web preferences for every window
import { commandWindowFor } from './command-sender.js'; // R-091: a dialog speaks for the window it was raised over

export type MainWindowOrigin = 'launch' | 'open-request' | 'hand-over';

export interface MainWindowTimer {
  cancel(): void;
}

export interface MainWindowAdapter<TWindow, TPersonaWindows, TTerminalWindows> {
  readonly create: (input: { readonly workspace: string; readonly origin: MainWindowOrigin }) => Promise<{
    readonly win: TWindow;
    readonly wcId: number;
    readonly personaWindows: TPersonaWindows;
    readonly terminalWindows: TTerminalWindows;
    readonly load: () => Promise<void>;
  }>;
  readonly isDestroyed: (win: TWindow) => boolean;
  readonly isMinimized: (win: TWindow) => boolean;
  readonly isVisible: (win: TWindow) => boolean;
  readonly show: (win: TWindow) => void;
  readonly focus: (win: TWindow) => void;
  readonly restore: (win: TWindow) => void;
  readonly close: (win: TWindow) => Promise<boolean>;
  readonly destroy: (win: TWindow) => void;
  readonly onFocus: (win: TWindow, listener: () => void) => void;
  readonly onClosed: (win: TWindow, listener: () => void) => void;
  /** Fires once, when the window becomes visible — the moment REQ-STARTUP-043's post-show activation may begin. */
  readonly onShown: (win: TWindow, listener: () => void) => void;
  /**
   * Fires each time the window's main frame starts loading a new document — a reload or a navigation, never a same-document
   * one — after which nothing its renderer registered is listening until the new document registers again.
   */
  readonly onNavigated: (win: TWindow, listener: () => void) => void;
  /**
   * R-091 (hardening §3.2 row 5): fires each time the window's renderer process is gone (`render-process-gone`), with
   * Electron's reason and exit code. The adapter has already shed the dead sink from the relay when it fires.
   */
  readonly onRendererGone: (win: TWindow, listener: (loss: RendererLoss) => void) => void;
  /**
   * R-091 (hardening §3.2 row 5): Chromium's `unresponsive` and `responsive` for the window's renderer, OUTSIDE a close-guard
   * question — while one is out, the guard's own liveness probe hears `unresponsive` and says so itself (PD-SHELL-010).
   */
  readonly onResponsiveness: (win: TWindow, listener: (state: 'unresponsive' | 'responsive') => void) => void;
  /** Loads the window's page again in a new renderer, the window's relay sink attached first; rejects when the load fails. */
  readonly reload: (win: TWindow) => Promise<void>;
  readonly ownsAuxiliary: (personaWindows: TPersonaWindows, terminalWindows: TTerminalWindows, senderId: number) => boolean;
  readonly disposeResources: (win: TWindow, wcId: number, personaWindows: TPersonaWindows, terminalWindows: TTerminalWindows) => void;
}

export interface MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> {
  readonly win: TWindow;
  readonly wcId: number;
  readonly workspace: string;
  readonly workspaceId: string | undefined;
  readonly followedSessionId: string | null;
  readonly personaWindows: TPersonaWindows;
  readonly terminalWindows: TTerminalWindows;
}

/**
 * A request main sends ONE main window's renderer on its own account, after a notice action reached that window: focus a
 * session (channel 16, PD-SHELL-001 revision 3, OQ-292) or open Settings › Project (channel 15, PD-WORKSPACE-005). A window
 * the reach has just added may not have registered its listener yet, so the request is held on the window's record until its
 * renderer says it listens (`sessionFocusReady`, `projectInitReady`), and is then delivered once.
 */
export type WindowRequest =
  | { readonly kind: 'session-focus'; readonly sessionId: string }
  | { readonly kind: 'project-init' };
type WindowRequestKind = WindowRequest['kind'];
/** What became of a window request: sent to a listening renderer, held for one still loading, or no such window. */
export type WindowRequestOutcome = 'sent' | 'held' | 'gone';

/** R-091 (hardening §3.2 row 5): Electron's reason and exit code for a renderer process gone (`render-process-gone`). */
export interface RendererLoss {
  readonly reason: string;
  readonly exitCode: number;
}
/**
 * What main did about a lost renderer: loaded the window again (`reloaded`), left it as it is because its renderer was lost
 * again within `RENDERER_RELOAD_BOUND_MS` of the last reload (`left`), or tried and failed (`reload-failed`).
 */
export type RendererLossOutcome = 'reloaded' | 'left' | 'reload-failed';
/**
 * R-091 (hardening §3.2 row 5; REQ-STARTUP-161, REQ-SHELL-020, ADR-0055): how long after main reloads a window whose renderer was
 * lost a second loss leaves the window as it is. One reload per bound, so a renderer that dies as it loads is not reloaded in a
 * loop. Counted on the main-window timers port (`rotaris/no-bare-timers`).
 */
export const RENDERER_RELOAD_BOUND_MS = 60_000;
/**
 * Electron's reasons that are no loss to recover from: an orderly end alone (OQ-476, ruled 2026-11-04 under the owner's
 * delegation, R-072; REQ-NOTIFY-001, REQ-NOTIFY-003, REQ-STARTUP-161, ADR-0055). Every other reason, `killed` among them, is
 * reloaded once within `RENDERER_RELOAD_BOUND_MS` and told.
 *
 * Falsified reason, kept beside its replacement (the standing rule on first executions): until 2026-11-05 this set was
 * `['clean-exit', 'killed']`, read as "an orderly end, and a renderer something ended on purpose". The code cannot know a
 * purpose: `killed` is Chromium's reading of `TerminateProcess` with an ordinary status on Windows — Task Manager's End task
 * and Node's `process.kill` alike, exit 1, measured by `exit-trace-proof` on 2026-10-20 and 2026-11-04 — and of a `SIGKILL`
 * on Linux, the out-of-memory killer's among them (not measured here); main never ends its own renderers. Such a window was
 * left open and blank with nothing said.
 */
export const RENDERER_ENDS_NOT_RELOADED: ReadonlySet<string> = new Set(['clean-exit']);

type WorkspaceGate =
  | { readonly ok: true }
  | { readonly ok: false; readonly outcome: CommandOutcome };

export interface MainWindowsDependencies<TWindow, TPersonaWindows, TTerminalWindows, TApproval = never> {
  readonly adapter: MainWindowAdapter<TWindow, TPersonaWindows, TTerminalWindows>;
  readonly timers: { readonly after: (delayMs: number, callback: () => void) => MainWindowTimer };
  /** The folder the application was started in. Since PD-WORKSPACE-011 only the setup's offer reads it (`chooseForSetup`). */
  readonly currentDirectory: () => string;
  /**
   * PD-WORKSPACE-011: the general workspace. `path` is canonical; `ensure` makes the folder before a window is built for
   * it. It is what a launch that carries no folder and remembers none opens on, and what `choose` takes when asked for no
   * project.
   */
  readonly generalWorkspace: { readonly path: string; readonly ensure: () => void };
  readonly rememberedWorkspace: () => string | undefined;
  readonly isDirectory: (path: string) => boolean;
  readonly canonicalPath: (path: string) => string;
  readonly samePath: (left: string, right: string) => boolean;
  readonly chooseProjectFolder: (win: TWindow, startAt: string | undefined) => Promise<string | null>;
  readonly openWorkspace: (
    workspace: string,
    owner: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>,
  ) => Promise<{ readonly workspaceId: string; readonly storeFile: string } | undefined>;
  readonly closeGuard: (owner: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>) => Promise<boolean>;
  /**
   * REQ-SHELL-021 gate 2 / REQ-STARTUP-053 gate 2 / REQ-WORKSPACE-012: whether main records a worktree integration running
   * for the requesting window's own workspace (`integration-guard.ts`; OQ-361, ruled 2026-10-20, `PD-SHELL-009` revision
   * 3). A window that holds no workspace is not asked about and passes; a rejection goes on to gate 3 with a `warn` line.
   * Main reads `noWorktreeIntegration` until integration is built.
   */
  readonly integrationRunning: WorktreeIntegrationRunning;
  readonly activeRunCount: (workspaceId: string) => Promise<number | null>;
  readonly persistWorkspace: (workspace: string) => Promise<void>;
  /**
   * PD-WORKSPACE-010: true while the first-launch setup is owed. The setup's first step asks for the project, so a launch
   * that would have scheduled REQ-SHELL-011's deferred chooser schedules none. Absent reads as false.
   */
  readonly setupOwed?: () => boolean;
  readonly raiseTransient: (
    windowId: number,
    kind: 'info' | 'ok' | 'warn' | 'fail',
    title: string,
    body?: string,
    action?: AcknowledgementAction,
  ) => void;
  readonly reportFailure: (windowId: number, title: string, audience: 'window' | 'application') => void;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
  /**
   * R-091 (hardening §3.2 row 5; REQ-NOTIFY-023): a main window's renderer was lost, and what main did about it. Main raises the
   * persistent notice here (`rendererLossNotice`, `renderer-loss-notice.ts`); `error` is the reload's failure, when it failed.
   */
  readonly rendererLost?: (window: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>, loss: RendererLoss, outcome: RendererLossOutcome, error?: string) => void;
  /**
   * OQ-476: whether the application's quit has begun (`QuitState.ending`: the immediate exit, or the orderly shutdown). A
   * renderer lost then is left to the quit — neither reloaded nor told — as OQ-462 rules for a child. Absent: never quitting.
   */
  readonly quitting?: () => boolean;
  /**
   * REQ-TOOLS-063/064: the requests still queued for a window's dialog when the window closes. Each was acknowledged as
   * queued (`approval.queued`), so the run host no longer bounds its wait: main must say it was never shown, or it hangs.
   */
  readonly unshownApprovals?: (approvals: readonly TApproval[]) => void;
  /**
   * REQ-STARTUP-043 / REQ-STARTUP-114 / REQ-STARTUP-047: the post-show activation of ONE main window — where the update
   * check is initiated, and the only place it is. Called once per window, after that window is shown and never during
   * its construction, for every main window built here: the launch's, a replacement's, an added one's, a hand-over's.
   */
  readonly postShowActivation?: (window: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>) => void;
  /**
   * REQ-WORKSPACE-013: the last live main window holding `workspace` has closed — a switch's outgoing window, a vetoed
   * replacement, or one of several windows. Main cancels that workspace's initialization run here; nothing else did.
   */
  readonly workspaceClosed?: (workspace: string) => void;
  /**
   * ADR-0037 Tier B / REQ-CONFIG-262: a main window's DOCUMENT is gone — it closed, or its renderer was lost — so any
   * live state its Settings screen published is a snapshot of a form nobody can look at any more and must not outrank
   * the file at the next run start. Main's arbiter decides whether it was the last holder (`live-state.ts`). Distinct
   * from the renderer's own cleanup, which a window's close never runs: destroying the window destroys the document
   * without unmounting React.
   */
  readonly liveStateLost?: (wcId: number) => void;
  /**
   * PD-LIBRARY-002 revision 2, clause (e) (OQ-236): a main window now holds a workspace it opened — a launch's, an added
   * window's, a replacement's, a hand-over's, or a reopen of the same one. Called after the window has loaded (every path
   * builds and loads it first) and its workspace id is set, so main can send it the state it would otherwise learn only at
   * the next publication — the improvement activity, its own workspace's pending retrospective among it.
   */
  readonly workspaceOpened?: (window: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>) => void;
  /** Sends a window request to the window's renderer on its channel (`WindowRequest`); called only once it listens. */
  readonly deliver?: (window: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>, request: WindowRequest) => void;
}

interface WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog> {
  readonly win: TWindow;
  readonly wcId: number;
  workspace: string;
  workspaceId: string | undefined;
  followedSessionId: string | null;
  /** REQ-NOTIFY-032: the session this window asked to start and has not yet subscribed to (`beginStart`), or null. */
  startingSessionId: string | null;
  readonly personaWindows: TPersonaWindows;
  readonly terminalWindows: TTerminalWindows;
  readonly approvals: TApproval[];
  openDialog: TDialog | null;
  mintedSessionId: string | null;
  /**
   * Settles once the window's workspace open has settled. Pending from `build` — every path that builds a window opens its
   * workspace next or destroys it — so a reach meeting a window still opening its workspace waits for that open rather than
   * answering with no workspace id (docs/archive/defects/a-notice-action-reaching-a-window-still-opening-its-workspace-is-refused.md).
   */
  workspaceReady: Promise<unknown>;
  /** Settles the readiness `build` set; called when the first open settles and when the window is forgotten. */
  settleReady: () => void;
  questionAnswered: boolean;
  deferredOffer: MainWindowTimer | null;
  /** The window requests its renderer has registered for; none at `build`, so a request to a loading window is held. */
  readonly listening: Set<WindowRequestKind>;
  /** At most one request of each kind held for a renderer not yet listening; the later of two replaces the earlier. */
  readonly pending: Map<WindowRequestKind, WindowRequest>;
  /** R-091: running from a reload after a lost renderer until `RENDERER_RELOAD_BOUND_MS` has passed; a loss meanwhile is not reloaded. */
  reloadBound: MainWindowTimer | null;
  /** R-091: whether main has written that the renderer is unresponsive and not yet that it answers again. */
  unresponsive: boolean;
}

export class MainWindows<TWindow, TPersonaWindows, TTerminalWindows, TApproval = never, TDialog = never> {
  readonly #records = new Map<number, WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog>>();
  readonly #focusOrder: number[] = [];

  constructor(private readonly dependencies: MainWindowsDependencies<TWindow, TPersonaWindows, TTerminalWindows, TApproval>) {}

  async build(input: { readonly workspace: string; readonly origin: MainWindowOrigin }): Promise<MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>> {
    const built = await this.dependencies.adapter.create(input);
    let settleReady: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => { settleReady = resolve; });
    const record: WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog> = {
      win: built.win,
      wcId: built.wcId,
      personaWindows: built.personaWindows,
      terminalWindows: built.terminalWindows,
      workspace: input.workspace,
      workspaceId: undefined,
      followedSessionId: null,
      startingSessionId: null,
      approvals: [],
      openDialog: null,
      mintedSessionId: null,
      workspaceReady: ready,
      settleReady,
      questionAnswered: false,
      deferredOffer: null,
      listening: new Set(),
      pending: new Map(),
      reloadBound: null,
      unresponsive: false,
    };
    this.#records.set(record.wcId, record);
    this.#rememberFocus(record.wcId);
    this.dependencies.adapter.onFocus(record.win, () => this.#rememberFocus(record.wcId));
    this.dependencies.adapter.onClosed(record.win, () => this.#forget(record.wcId));
    // A renderer that reloads or navigates registers its window requests again from its new document (`sessionFocusReady`,
    // `projectInitReady`); until it does, a request is held, not sent to a document with no listener and lost. A held request
    // stays held across the load. Until 2026-10-14 `listening` was never cleared (fin44's review of `fin44-notice-reach`).
    this.dependencies.adapter.onNavigated(record.win, () => {
      if (record.listening.size > 0) this.dependencies.log(`window ${record.wcId} started a new document; its window requests are held until it listens again`);
      record.listening.clear();
      /*
       * ADR-0037 Tier B / REQ-CONFIG-262: the document that published the live state is GONE, replaced by one that
       * boots on the startup view and mounts no Settings screen (REQ-SHELL-026) — so the form that published can never
       * be looked at again, and neither React's cleanup nor the close/renderer-gone paths run for an ordinary reload.
       * Without this the departed form's values keep outranking the file at the next run start.
       */
      this.dependencies.liveStateLost?.(record.wcId);
    });
    // R-091 (hardening §3.2 row 5): a renderer lost is reloaded once within a bound, and the person is told; a renderer that
    // stops answering, or answers again, outside a close guard's question is written to the log.
    this.dependencies.adapter.onRendererGone(record.win, (loss) => { this.#rendererGone(record, loss); });
    this.dependencies.adapter.onResponsiveness(record.win, (state) => {
      if (state === 'unresponsive') {
        if (record.unresponsive) return;
        record.unresponsive = true;
        this.dependencies.log(`main window ${record.wcId}: its renderer is unresponsive (Chromium); the window is left to recover on its own`, 'warn');
      } else if (record.unresponsive) {
        record.unresponsive = false;
        this.dependencies.log(`main window ${record.wcId}: its renderer is responsive again`);
      }
    });
    // REQ-STARTUP-043: the update check is initiated from the post-show activation and never during construction —
    // registered here, fired by the adapter when the window is shown, once for this window.
    let activated = false;
    this.dependencies.adapter.onShown(record.win, () => {
      if (activated || this.dependencies.adapter.isDestroyed(record.win)) return;
      activated = true;
      this.dependencies.postShowActivation?.(this.#view(record));
    });
    try {
      await built.load();
    } catch (error) {
      this.#forget(record.wcId);
      this.dependencies.adapter.destroy(record.win);
      throw error;
    }
    return this.#view(record);
  }

  forSender(senderId: number): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> | undefined {
    return this.#live(senderId);
  }

  active(): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> | undefined {
    for (const id of this.#focusOrder) {
      const record = this.#liveRecord(id);
      if (record) return this.#view(record);
    }
    for (const record of this.#records.values()) {
      if (!this.dependencies.adapter.isDestroyed(record.win)) return this.#view(record);
    }
    return undefined;
  }

  /**
   * The live main windows holding `workspace` (REQ-STARTUP-163 keeps it to one; a switch's two windows hold two roots).
   * A message about one workspace's state goes to these and to no other window (REQ-WORKSPACE-105, PD-SHELL-001).
   */
  holding(workspace: string): readonly MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>[] {
    const holders: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>[] = [];
    for (const record of this.#records.values()) {
      if (this.dependencies.adapter.isDestroyed(record.win) || record.workspace === '(no workspace)') continue;
      if (this.dependencies.samePath(workspace, record.workspace)) holders.push(this.#view(record));
    }
    return holders;
  }

  ordered(): readonly MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>[] {
    const ordered: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>[] = [];
    const seen = new Set<number>();
    for (const id of this.#focusOrder) {
      const record = this.#liveRecord(id);
      if (record) { ordered.push(this.#view(record)); seen.add(id); }
    }
    for (const [id, record] of this.#records) {
      if (!seen.has(id) && !this.dependencies.adapter.isDestroyed(record.win)) ordered.push(this.#view(record));
    }
    return ordered;
  }

  /**
   * Restores, shows and focuses the main window `wcId`, if it still stands: the window a question is about to be asked in
   * (OQ-311's unsaved-settings guard, `askUnsavedInTurn`). True when the window stands.
   */
  surface(wcId: number): boolean {
    const record = this.#liveRecord(wcId);
    if (!record) return false;
    this.#surface(record);
    return true;
  }

  ownerOfAuxiliary(senderId: number): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> | undefined {
    for (const record of this.#records.values()) {
      if (this.dependencies.adapter.ownsAuxiliary(record.personaWindows, record.terminalWindows, senderId)) return this.#view(record);
    }
    return undefined;
  }

  /**
   * The main window that stands behind a sender (REQ-SHELL-020: the window that raised it). A main window answers for itself; a
   * persona or terminal window answers for the main window that owns it (ADR-0048 B, REQ-SHELL-072), so its configuration,
   * session list and artifacts are its owner's workspace and not the active window's when two main windows hold two
   * workspaces (REQ-STARTUP-163; REQ-MONITOR-069's "the same resolved set the inspector shows"); a dialog main presented —
   * built with `parent` — answers for the window up its chain of parents that one of those is (`parentOf`; R-091). Undefined
   * for a sender no window of the application stands behind: the IPC handler refuses such a sender in a packaged build
   * (`command-sender.ts`).
   */
  standingBehind(senderId: number, parentOf: (id: number) => number | undefined = () => undefined): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> | undefined {
    return commandWindowFor(senderId, (id) => this.forSender(id) ?? this.ownerOfAuxiliary(id), parentOf);
  }

  /**
   * The main window a command speaks for: `standingBehind`, else the active window. That last answer is for the verification
   * seams and the driver, which call `runCommand` directly and speak for no window by design; until 2026-11-01 it also
   * answered every dialog, which with two main windows could be the other window's workspace.
   */
  forCommand(senderId: number, parentOf?: (id: number) => number | undefined): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> | undefined {
    return this.standingBehind(senderId, parentOf) ?? this.active();
  }

  ownerOfSession(sessionId: string, subscriberIds: readonly number[]): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> | undefined {
    return this.followerOfSession(sessionId, subscriberIds) ?? this.active();
  }

  /**
   * REQ-NOTIFY-030/032: the main window following the session — the session is on screen there — or undefined where none
   * does. Unlike `ownerOfSession` there is no fallback to the active window: a session no main window follows is not focused.
   */
  followerOfSession(sessionId: string, subscriberIds: readonly number[]): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> | undefined {
    for (const id of subscriberIds) {
      const record = this.#liveRecord(id);
      if (record?.followedSessionId === sessionId) return this.#view(record);
    }
    return undefined;
  }

  /**
   * REQ-NOTIFY-030/032 — the focus test of a run's ending (`RunFailurePublisher`): the main window the session is on screen
   * in. That is the window following it among its subscribers (`followerOfSession`), else the window that is starting it and
   * has not subscribed yet (`beginStart`); undefined where neither holds — the session is not focused.
   */
  showingSession(sessionId: string, subscriberIds: readonly number[]): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> | undefined {
    const follower = this.followerOfSession(sessionId, subscriberIds);
    if (follower !== undefined) return follower;
    for (const record of this.#records.values()) {
      if (record.startingSessionId === sessionId && !this.dependencies.adapter.isDestroyed(record.win)) return this.#view(record);
    }
    return undefined;
  }

  /**
   * REQ-NOTIFY-030/032: the window that starts a session follows it from the moment it asks the run host for it. The renderer
   * follows every session it starts (`session-actions.ts`), but its `session.subscribe` reaches main only after the start has
   * answered, and until 2026-10-06 a run that failed in between — 30 ms after the start in resilience-proof's
   * `auth-fallback-plan` — was read as another session's failure and raised REQ-NOTIFY-032's warning about the session on
   * screen (docs/archive/defects/a-run-that-fails-before-its-window-subscribes-raises-the-background-failure-warning-about-the-session-on-screen.md).
   * Until the window's subscription arrives (`setFollowedSession`), it stops following the session
   * (`clearFollowedSession`) or the start is refused (`endStart`), `showingSession` names it for that session whatever the
   * session's subscribers.
   */
  beginStart(senderId: number, sessionId: string): void {
    const record = this.#liveRecord(senderId);
    if (record) record.startingSessionId = sessionId;
  }

  /** The start `beginStart` marked was refused: the window does not follow that session. */
  endStart(senderId: number, sessionId: string): void {
    const record = this.#liveRecord(senderId);
    if (record?.startingSessionId === sessionId) record.startingSessionId = null;
  }

  setFollowedSession(senderId: number, sessionId: string): void {
    const record = this.#liveRecord(senderId);
    if (!record) return;
    record.followedSessionId = sessionId;
    // The window subscribed (to its started session, or to another it switched to): the ordinary rule holds from here.
    record.startingSessionId = null;
  }

  clearFollowedSession(senderId: number, sessionId: string): void {
    const record = this.#liveRecord(senderId);
    if (record?.followedSessionId === sessionId) record.followedSessionId = null;
    if (record?.startingSessionId === sessionId) record.startingSessionId = null;
  }

  setWorkspaceId(senderId: number, workspaceId: string | undefined): void {
    const record = this.#liveRecord(senderId);
    if (record) record.workspaceId = workspaceId;
  }

  setWorkspace(senderId: number, workspace: string): void {
    const record = this.#liveRecord(senderId);
    if (record) record.workspace = workspace;
  }

  setMintedSession(senderId: number, sessionId: string | null): void {
    const record = this.#liveRecord(senderId);
    if (record) record.mintedSessionId = sessionId;
  }

  takeMintedSession(senderId: number): string | null {
    const record = this.#liveRecord(senderId);
    if (!record) return null;
    const sessionId = record.mintedSessionId;
    record.mintedSessionId = null;
    return sessionId;
  }

  /**
   * REQ-TOOLS-063: queue a request for this window's one dialog. Answers whether it waits behind another: a dialog is
   * open, or requests are queued ahead of it. Main tells the run host so (`approval.queued`), which then stops bounding
   * the wait for `approval.shown`. Otherwise a request left queued past that bound was denied unshown.
   */
  enqueueApproval(senderId: number, approval: TApproval): boolean {
    const record = this.#liveRecord(senderId);
    if (!record) return false;
    const waits = record.openDialog !== null || record.approvals.length > 0;
    record.approvals.push(approval);
    return waits;
  }

  approvalQueue(senderId: number): readonly TApproval[] {
    return this.#liveRecord(senderId)?.approvals ?? [];
  }

  takeApproval(senderId: number, compare: (left: TApproval, right: TApproval) => number): TApproval | undefined {
    const record = this.#liveRecord(senderId);
    if (!record) return undefined;
    record.approvals.sort(compare);
    return record.approvals.shift();
  }

  removeApproval(predicate: (approval: TApproval) => boolean): void {
    for (const record of this.#records.values()) {
      const index = record.approvals.findIndex(predicate);
      if (index >= 0) record.approvals.splice(index, 1);
    }
  }

  openDialog(senderId: number): TDialog | null {
    return this.#liveRecord(senderId)?.openDialog ?? null;
  }

  setOpenDialog(senderId: number, dialog: TDialog | null): void {
    const record = this.#liveRecord(senderId);
    if (record) record.openDialog = dialog;
  }

  forEach(visitor: (window: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>) => void): void {
    for (const record of this.#records.values()) if (!this.dependencies.adapter.isDestroyed(record.win)) visitor(this.#view(record));
  }

  async open(senderId: number, workspace: string): Promise<{ readonly workspaceId: string; readonly storeFile: string } | undefined> {
    const record = this.#liveRecord(senderId);
    if (!record) return undefined;
    const opening = this.dependencies.openWorkspace(workspace, this.#view(record));
    record.workspaceReady = opening.catch(() => undefined);
    let opened: Awaited<typeof opening>;
    try {
      opened = await opening;
    } finally {
      // A waiter that read the build-time readiness (a reach, a view's start-time read) is released whatever the outcome.
      record.settleReady();
    }
    if (opened) {
      record.workspace = workspace;
      record.workspaceId = opened.workspaceId;
      if (!this.dependencies.adapter.isDestroyed(record.win)) this.dependencies.workspaceOpened?.(this.#view(record));
    }
    return opened;
  }

  async awaitWorkspace(senderId: number): Promise<void> {
    const record = this.#liveRecord(senderId);
    if (!record) return;
    let timeout: MainWindowTimer | undefined;
    const timedOut = new Promise<void>((resolve) => { timeout = this.dependencies.timers.after(30_000, resolve); });
    await Promise.race([record.workspaceReady, timedOut]);
    timeout?.cancel();
  }

  resolveStartup(explicitWorkspace?: string): { readonly workspace: string; readonly prompt: boolean; readonly persist: boolean } {
    if (explicitWorkspace) return { workspace: this.dependencies.canonicalPath(explicitWorkspace), prompt: false, persist: true };
    const remembered = this.dependencies.rememberedWorkspace();
    if (remembered) {
      if (this.dependencies.isDirectory(remembered)) return { workspace: this.dependencies.canonicalPath(remembered), prompt: false, persist: false };
      this.dependencies.log(`the remembered workspace ${remembered} cannot be opened; leaving the stored value alone (REQ-WORKSPACE-007)`);
    }
    // PD-WORKSPACE-011 narrows REQ-SHELL-010 (c): the general workspace, where the clause opened the folder the application
    // was started in. The first-launch chooser is scheduled as before.
    return { workspace: this.#takeGeneralWorkspace(), prompt: true, persist: false };
  }

  /** PD-WORKSPACE-011: whether `workspace` is the general workspace, on REQ-STARTUP-163's terms for one directory. */
  isGeneral(workspace: string): boolean {
    return workspace !== '(no workspace)' && this.dependencies.samePath(workspace, this.dependencies.generalWorkspace.path);
  }

  /** The folder the application was started in, canonical: what the setup may offer as the project (PD-WORKSPACE-010 clause 3). */
  startedIn(): string {
    return this.dependencies.canonicalPath(this.dependencies.currentDirectory());
  }

  #takeGeneralWorkspace(): string {
    this.dependencies.generalWorkspace.ensure();
    return this.dependencies.generalWorkspace.path;
  }

  async launch(explicitWorkspace?: string, origin: MainWindowOrigin = 'launch'): Promise<MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>> {
    const startup = this.resolveStartup(explicitWorkspace);
    const built = await this.build({ workspace: startup.workspace, origin });
    // Main's start-up awaits this launch, so an open that rejects (a request to a child process that got no reply within its
    // bound) would end the start-up as an unhandled rejection, with nothing after the launch run
    // (docs/archive/defects/a-workspace-opened-timeout-is-an-unhandled-main-rejection.md). It is logged, and the window stands
    // with no workspace open, as one whose open was refused does (OQ-386 asks what else a missed reply owes).
    await this.open(built.wcId, startup.workspace).catch((cause: unknown) => {
      this.dependencies.log(`the workspace open of ${startup.workspace} failed: ${String(cause)}; the window stands with no workspace open`);
      return undefined;
    });
    if (startup.persist) await this.dependencies.persistWorkspace(startup.workspace);
    if (startup.prompt) {
      if (this.dependencies.setupOwed?.()) this.dependencies.log(`the first-launch project chooser for window ${built.wcId} is not scheduled: the setup asks for the project (PD-WORKSPACE-010)`);
      else this.deferProjectOffer(built.wcId, 650);
    }
    return this.forSender(built.wcId)!;
  }

  deferProjectOffer(senderId: number, delayMs: number): void {
    const record = this.#liveRecord(senderId);
    if (!record) return;
    record.deferredOffer?.cancel();
    record.deferredOffer = this.dependencies.timers.after(delayMs, () => {
      record.deferredOffer = null;
      if (record.questionAnswered || this.dependencies.adapter.isDestroyed(record.win)) {
        this.dependencies.log(`the first-launch project chooser for window ${record.wcId} was abandoned unshown (REQ-SHELL-011)`);
        return;
      }
      this.dependencies.log(`offering the first-launch project chooser for window ${record.wcId}`);
      void this.choose(record.wcId, { newWindow: false });
    });
  }

  /**
   * PD-WORKSPACE-011: `general` takes the general workspace as the chosen folder and shows no chooser. Everything else is
   * the flow as it stands: the gates of a replacement, the window that already holds the folder surfaced, the add route.
   */
  async choose(senderId: number, options: { readonly newWindow: boolean; readonly general?: boolean }): Promise<CommandOutcome> {
    const requester = this.#liveRecord(senderId);
    if (!requester) return { ok: false, code: 'window.notMain', headline: t('main.commandDispatch.noMainWindowIsOpen') };
    requester.questionAnswered = true;
    requester.deferredOffer?.cancel();
    requester.deferredOffer = null;

    if (options.general && this.isGeneral(requester.workspace)) {
      // Already here, and now asked for by name: it is remembered, so the next launch reopens it under REQ-SHELL-010 (b)
      // and offers no chooser. Nothing is replaced, so no gate is asked.
      await this.dependencies.persistWorkspace(requester.workspace);
      return { ok: true, value: { unchanged: true, workspace: requester.workspace } };
    }
    if (!options.newWindow) {
      const gated = await this.#workspaceOpenGates(requester);
      if (!gated.ok) return gated.outcome;
    }
    const chosen = options.general
      ? this.#takeGeneralWorkspace()
      : await this.dependencies.chooseProjectFolder(
        requester.win,
        // A chooser opened from the general workspace starts at home: its own folder is nowhere a project is.
        requester.workspace === '(no workspace)' || this.isGeneral(requester.workspace) ? undefined : requester.workspace,
      );
    if (chosen === null) {
      this.dependencies.raiseTransient(
        requester.wcId,
        'info',
        t('main.mainWindows.openAProjectFolderWhenYoure'),
      );
      return { ok: true, value: { cancelled: true } };
    }
    const holder = this.#windowHolding(chosen);
    if (holder?.wcId === requester.wcId) return this.#offerNewSession(requester, chosen);
    if (holder) {
      this.dependencies.log(`the chosen folder ${chosen} is already open in window ${holder.wcId}; surfacing it and building nothing (REQ-STARTUP-163)`);
      this.#surface(holder);
      return { ok: true, value: { unchanged: true, workspace: holder.workspace, surfaced: holder.wcId } };
    }
    return options.newWindow
      ? this.#addWindow(requester, chosen, 'open-request')
      : this.#replace(requester, chosen);
  }

  /**
   * PD-WORKSPACE-010 — the setup's project step. It is `choose` for the window that asked, with the three differences the
   * setup needs: the folder the application started in may be taken without a chooser (`useCurrent`); a folder that is
   * already this window's workspace is REMEMBERED and answered as chosen, where `choose` offers a new session and stores
   * nothing; and a dismissed chooser raises no reminder, because the setup stays on screen and says what it waits for.
   * A different folder replaces the window exactly as `choose` does (REQ-SHELL-017), gates included.
   */
  async chooseForSetup(senderId: number, options: { readonly useCurrent: boolean; readonly general?: boolean }): Promise<CommandOutcome> {
    const requester = this.#liveRecord(senderId);
    if (!requester) return { ok: false, code: 'window.notMain', headline: t('main.commandDispatch.noMainWindowIsOpen') };
    requester.questionAnswered = true;
    requester.deferredOffer?.cancel();
    requester.deferredOffer = null;
    const gated = await this.#workspaceOpenGates(requester);
    if (!gated.ok) return gated.outcome;
    // PD-WORKSPACE-011: the window stands on the general workspace, so "the folder the application started in" is read
    // from the launch itself, and working without a project is the setup's third answer.
    const startedIn = this.startedIn();
    if (options.useCurrent && !this.dependencies.isDirectory(startedIn)) return { ok: false, code: 'workspace.none', headline: t('main.mainWindows.theFolderRotarisWasStartedIn') };
    const chosen = options.general
      ? this.#takeGeneralWorkspace()
      : options.useCurrent ? startedIn : await this.dependencies.chooseProjectFolder(requester.win, undefined);
    if (chosen === null) return { ok: true, value: { cancelled: true } };
    const holder = this.#windowHolding(chosen);
    if (holder?.wcId === requester.wcId) {
      await this.dependencies.persistWorkspace(chosen);
      this.dependencies.log(`the setup took ${chosen}, already open in window ${requester.wcId}, as the project (PD-WORKSPACE-010)`);
      return { ok: true, value: { workspace: chosen, wcId: requester.wcId, kept: true } };
    }
    if (holder) {
      this.#surface(holder);
      return { ok: true, value: { unchanged: true, workspace: holder.workspace, surfaced: holder.wcId } };
    }
    return this.#replace(requester, chosen);
  }

  /**
   * PD-WORKSPACE-012 clause 2 — a workspace change an agent asked for and the user approved, carried out once the
   * agent's run has ended. It is `choose` with the folder already named: the window holding `from`, the workspace the
   * agent's session lives in, is replaced through the same three gates (REQ-SHELL-021, REQ-SHELL-017), and a window that
   * already holds the folder is surfaced instead (REQ-STARTUP-163). Where no window holds `from` any more (it was closed
   * or switched while the run went on), nothing the user has open is replaced: a window is added on PD-SHELL-001's
   * route. An answer that opened or reached the folder carries the window's `wcId`.
   */
  async switchFrom(from: string, target: string): Promise<CommandOutcome> {
    const chosen = this.dependencies.canonicalPath(target);
    const holder = this.#windowHolding(chosen);
    if (holder) {
      this.dependencies.log(`the folder an agent asked for, ${chosen}, is already open in window ${holder.wcId}; surfacing it and building nothing (REQ-STARTUP-163)`);
      this.#surface(holder);
      return { ok: true, value: { unchanged: true, workspace: holder.workspace, surfaced: holder.wcId, wcId: holder.wcId } };
    }
    const requester = this.#windowHolding(this.dependencies.canonicalPath(from));
    if (!requester) {
      const active = this.#activeRecord();
      if (!active) return { ok: false, code: 'window.notMain', headline: t('main.commandDispatch.noMainWindowIsOpen') };
      this.dependencies.log(`no window holds ${from} any more; adding a window for ${chosen} and replacing none (PD-WORKSPACE-012, PD-SHELL-001)`);
      return this.#addWindow(active, chosen, 'open-request');
    }
    requester.questionAnswered = true;
    requester.deferredOffer?.cancel();
    requester.deferredOffer = null;
    const gated = await this.#workspaceOpenGates(requester);
    if (!gated.ok) return gated.outcome;
    return this.#replace(requester, chosen);
  }

  async handOver(handOver: HandOver): Promise<void> {
    const workspace = handOver.workspace === undefined ? undefined : this.dependencies.canonicalPath(handOver.workspace);
    if (workspace) {
      const holder = this.#windowHolding(workspace);
      if (holder) {
        this.#surface(holder);
        this.dependencies.log(`hand-over surfaced window ${holder.wcId} for ${workspace} (REQ-STARTUP-162/163)`);
        return;
      }
      const active = this.#activeRecord();
      if (active) {
        await this.#addWindow(active, workspace, 'hand-over');
        return;
      }
      await this.launch(workspace, 'hand-over');
      return;
    }
    const active = this.#activeRecord();
    if (active) {
      this.#surface(active);
      this.dependencies.log(`hand-over surfaced window ${active.wcId} (REQ-STARTUP-162)`);
      return;
    }
    await this.launch(undefined, 'hand-over');
  }

  /**
   * ESC-34 / REQ-NOTIFY-044: a notice action naming a workspace reaches THAT workspace "without asking the user anything
   * further". The action may be activated in a
   * window holding another workspace (a notice of no project, a desktop notification), or after the window that raised it switched away. The window holding the workspace
   * is surfaced (REQ-STARTUP-163's rule, as the chooser and the hand-over take it); where none holds it, a window is added
   * for it on PD-SHELL-001's add route — no gate evaluated and no window closed, so nothing is asked and nothing the user
   * has open is lost. Replacing the activating window instead would run REQ-SHELL-021's gates, whose unsaved-settings
   * guard asks. That is PD-SHELL-001 revision 2's reach (OQ-267, ruled 2026-10-13 under R-072), which binds every
   * REQ-NOTIFY-044 member naming a workspace: the hook review, the project-setup action (PD-WORKSPACE-005 revision 3, OQ-294,
   * which replaced revision 2's `surfaceHolding` and its "not open in any window" notice) and `focus-session` (PD-SHELL-001
   * revision 3, OQ-292). The caller then opens the action's surface in the reached window.
   */
  async reach(workspace: string): Promise<
    | { readonly ok: true; readonly window: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>; readonly added: boolean }
    | { readonly ok: false; readonly outcome: CommandOutcome }
  > {
    const target = this.dependencies.canonicalPath(workspace);
    const holder = this.#windowHolding(target);
    if (holder) {
      this.#surface(holder);
      this.dependencies.log(`notice action reached ${target}: surfaced window ${holder.wcId} (ESC-34, REQ-STARTUP-163)`);
      if (holder.workspaceId === undefined) {
        /*
         * The holder names the workspace from `build`, but its open has not settled — a second press while the window the
         * first press added is still loading. The action acts on the workspace (REQ-NOTIFY-044), so it waits, bounded, for the
         * open rather than answering with no workspace id. Until 2026-10-14 it answered at once, and the hook review said
         * "Open a workspace before reviewing its hooks"
         * (docs/archive/defects/a-notice-action-reaching-a-window-still-opening-its-workspace-is-refused.md).
         *
         * After the wait, only a window that is GONE is refused: an open that failed in a window `reach` itself added destroyed
         * it, and `#addWindow` reported the failure under REQ-SHELL-019. A window that stands with no workspace id — the
         * launch's, whose store the workspace service refused (OQ-281 keeps it open so Settings › Project can resolve the
         * place) — is reached like any holder, and the caller opens the action's surface in it, which says what it can act on.
         * Until 2026-10-14 that window was refused too, in REQ-SHELL-019's words though nothing was reported, and the
         * project-setup action never opened Settings › Project there
         * (docs/archive/defects/a-notice-action-reaching-a-window-whose-store-was-refused-answers-an-unreported-failure.md).
         */
        this.dependencies.log(`notice action reached ${target}: window ${holder.wcId} is still opening it; waiting for the open`);
        await this.awaitWorkspace(holder.wcId);
        if (this.#liveRecord(holder.wcId) === undefined) {
          return { ok: false, outcome: { ok: false, code: 'workspace.openFailed', headline: t('main.mainWindows.couldNotOpenTheSelectedProject', { target }) } };
        }
        if (holder.workspaceId === undefined) this.dependencies.log(`notice action reached ${target}: window ${holder.wcId} stands with no workspace open; its surface answers the action`);
      }
      return { ok: true, window: this.#view(holder), added: false };
    }
    const requester = this.#activeRecord();
    if (!requester) return { ok: false, outcome: { ok: false, code: 'window.notMain', headline: t('main.commandDispatch.noMainWindowIsOpen') } };
    const outcome = await this.#addWindow(requester, target, 'open-request');
    const wcId = outcome.ok ? (outcome.value as { wcId?: number } | undefined)?.wcId : undefined;
    const added = wcId === undefined ? undefined : this.#liveRecord(wcId);
    if (!added) return { ok: false, outcome };
    this.dependencies.log(`notice action reached ${target}: added window ${added.wcId} for it (ESC-34, PD-SHELL-001)`);
    return { ok: true, window: this.#view(added), added: true };
  }

  /**
   * PD-SHELL-001 revision 3 (OQ-292): ask the main window `wcId` to focus `sessionId` through its own load (channel 16). Sent
   * at once to a renderer listening for it; held for one still loading — a window the reach added — until `sessionFocusReady`.
   */
  focusSession(wcId: number, sessionId: string): WindowRequestOutcome {
    return this.#request(wcId, { kind: 'session-focus', sessionId });
  }

  /** The main window `wcId`'s renderer listens on channel 16 from now on: the session focus held for it, delivered once, or null. */
  sessionFocusReady(wcId: number): string | null {
    const held = this.#ready(wcId, 'session-focus');
    return held?.kind === 'session-focus' ? held.sessionId : null;
  }

  /**
   * PD-WORKSPACE-005 revision 3 (OQ-294): ask the main window `wcId` to open Settings › Project (channel 15). Sent at once to a
   * renderer listening for it; held for one still loading until `projectInitReady`. A second press while held sets nothing new.
   */
  openProjectInit(wcId: number): WindowRequestOutcome {
    return this.#request(wcId, { kind: 'project-init' });
  }

  /** The main window `wcId`'s renderer listens on channel 15 from now on; true when an open was held for it (delivered once). */
  projectInitReady(wcId: number): boolean {
    return this.#ready(wcId, 'project-init') !== undefined;
  }

  /**
   * R-091 (hardening §3.2 rows 4 and 5): loads the main window `wcId`'s page again in a new renderer — the render-failure
   * boundary's "Reload this window" (`window.reload`) for a main window — and hands the reloaded renderer the session the
   * window followed, which is main's state (REQ-SHELL-020), as a held session focus (channel 16). False when no such window.
   */
  reload(wcId: number, why: string): boolean {
    const record = this.#liveRecord(wcId);
    if (!record) return false;
    void this.#reload(record, why).catch((error: unknown) => {
      this.dependencies.log(`main window ${wcId}: the reload failed (${error instanceof Error ? error.message : String(error)})`, 'error');
    });
    return true;
  }

  dispose(): void {
    for (const record of [...this.#records.values()]) {
      record.reloadBound?.cancel();
      record.deferredOffer?.cancel();
      if (!this.dependencies.adapter.isDestroyed(record.win)) this.dependencies.adapter.destroy(record.win);
      else this.#forget(record.wcId);
    }
  }

  async #addWindow(
    requester: WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog>,
    chosen: string,
    origin: 'open-request' | 'hand-over',
  ): Promise<CommandOutcome> {
    let added: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>;
    try {
      added = await this.build({ workspace: chosen, origin });
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      this.dependencies.reportFailure(requester.wcId, t('main.mainWindows.couldNotOpenTheSelectedProject2', { reason }), 'window');
      return { ok: false, code: 'workspace.buildFailed', headline: t('main.mainWindows.couldNotOpenTheSelectedProject2', { reason }) };
    }
    const opened = await this.open(added.wcId, chosen).catch(() => undefined);
    if (!opened) {
      const reason = t('main.mainWindows.couldNotBeOpenedAsA', { chosen });
      this.dependencies.reportFailure(requester.wcId, t('main.mainWindows.couldNotOpenTheSelectedProject2', { reason }), 'window');
      const record = this.#liveRecord(added.wcId);
      if (record) this.dependencies.adapter.destroy(record.win);
      return { ok: false, code: 'workspace.openFailed', headline: t('main.mainWindows.couldNotOpenTheSelectedProject2', { reason }) };
    }
    const record = this.#liveRecord(added.wcId)!;
    this.#surface(record);
    await this.dependencies.persistWorkspace(chosen);
    this.dependencies.log(`added main window ${record.wcId} on ${chosen}; ${this.#records.size} main windows open (PD-SHELL-001)`);
    return { ok: true, value: { workspace: chosen, wcId: record.wcId, added: true } };
  }

  async #replace(
    outgoing: WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog>,
    chosen: string,
  ): Promise<CommandOutcome> {
    let replacement: MainWindowView<TWindow, TPersonaWindows, TTerminalWindows>;
    try {
      replacement = await this.build({ workspace: chosen, origin: 'open-request' });
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      this.dependencies.reportFailure(outgoing.wcId, t('main.mainWindows.couldNotOpenTheSelectedProject2', { reason }), 'application');
      return { ok: false, code: 'workspace.buildFailed', headline: t('main.mainWindows.couldNotOpenTheSelectedProject2', { reason }) };
    }
    const opened = await this.open(replacement.wcId, chosen).catch(() => undefined);
    if (!opened) {
      const reason = t('main.mainWindows.couldNotBeOpenedAsA', { chosen });
      this.dependencies.reportFailure(outgoing.wcId, t('main.mainWindows.couldNotOpenTheSelectedProject2', { reason }), 'application');
      const record = this.#liveRecord(replacement.wcId);
      if (record) this.dependencies.adapter.destroy(record.win);
      return { ok: false, code: 'workspace.openFailed', headline: t('main.mainWindows.couldNotOpenTheSelectedProject2', { reason }) };
    }
    const replacementRecord = this.#liveRecord(replacement.wcId)!;
    this.dependencies.adapter.show(replacementRecord.win);
    const closed = await this.dependencies.adapter.close(outgoing.win);
    if (!closed) {
      this.dependencies.log('the outgoing window vetoed its close; discarding the replacement and changing nothing (REQ-SHELL-018)');
      this.dependencies.adapter.destroy(replacementRecord.win);
      return { ok: true, value: { cancelled: true, vetoed: true } };
    }
    await this.dependencies.persistWorkspace(chosen);
    if (!this.dependencies.adapter.isDestroyed(replacementRecord.win)) this.dependencies.adapter.focus(replacementRecord.win);
    this.dependencies.log(`workspace switched to ${chosen} in window ${replacementRecord.wcId} (REQ-SHELL-017)`);
    return { ok: true, value: { workspace: chosen, wcId: replacementRecord.wcId } };
  }

  #offerNewSession(
    requester: WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog>,
    chosen: string,
  ): CommandOutcome {
    this.dependencies.log(`the chosen folder ${chosen} is already open in window ${requester.wcId}; offering a new session (PD-WORKSPACE-001)`);
    this.dependencies.raiseTransient(
      requester.wcId,
      'info',
      t('main.mainWindows.thatProjectFolderIsAlreadyOpen'),
      undefined,
      { kind: 'start-session', label: t('main.mainWindows.startANewSession') },
    );
    return { ok: true, value: { unchanged: true, workspace: requester.workspace, offered: 'start-session' } };
  }

  async #workspaceOpenGates(
    requester: WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog>,
  ): Promise<WorkspaceGate> {
    if (!await this.dependencies.closeGuard(this.#view(requester))) {
      this.dependencies.log('workspace open ended by the unsaved-settings guard (REQ-SHELL-021 gate 1)');
      return { ok: false, outcome: { ok: true, value: { cancelled: true } } };
    }
    const integrating = await integrationDeclinesWorkspaceOpen(this.dependencies.integrationRunning, requester.workspaceId, (m) => this.dependencies.log(m));
    if (integrating !== null) {
      this.dependencies.raiseTransient(requester.wcId, 'fail', integrating);
      this.dependencies.log(`workspace open declined: ${integrating} (REQ-SHELL-021 gate 2)`);
      return { ok: false, outcome: { ok: true, value: { cancelled: true, declined: integrating } } };
    }
    if (requester.workspaceId) {
      const count = await this.dependencies.activeRunCount(requester.workspaceId);
      if (count !== null && count > 0) {
        const headline = 'Finish the active run before opening another project.';
        this.dependencies.raiseTransient(requester.wcId, 'fail', headline);
        this.dependencies.log(`workspace open declined: ${headline} (REQ-SHELL-021 gate 3)`);
        return { ok: false, outcome: { ok: true, value: { cancelled: true, declined: headline } } };
      }
    }
    return { ok: true };
  }

  /**
   * R-091 (hardening §3.2 row 5; REQ-STARTUP-161, REQ-SHELL-020, ADR-0055): the window's renderer is gone. An orderly end
   * (`RENDERER_ENDS_NOT_RELOADED`, `clean-exit` alone since OQ-476) is left as it is, and so is a loss once the application's
   * quit has begun (`quitting`), which is the quit's. Any other loss, `killed` included, is reloaded ONCE: a second loss
   * within `RENDERER_RELOAD_BOUND_MS` of the reload leaves the window as it is, so a renderer that dies as it loads is not
   * reloaded in a loop. Either way the person is told by a persistent error notice naming the reason and the exit code. The
   * window, its workspace, the session it follows and its presenter registration are main's and outlive the renderer; nothing
   * here touches the run host — a renderer's loss is not a run's.
   */
  #rendererGone(record: WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog>, loss: RendererLoss): void {
    if (this.dependencies.adapter.isDestroyed(record.win)) return;
    const label = `main window ${record.wcId}`;
    const what = `${loss.reason}, exit ${loss.exitCode}`;
    /*
     * ADR-0037 Tier B / REQ-CONFIG-262: the document that published the live state is gone. A reloaded renderer starts
     * on the startup view rather than on Settings (`shell-state.ts`, REQ-SHELL-026), so the form that published is not
     * coming back and its values must not outrank a durable write at the next run start. Told here, before every early
     * return below, because every one of them leaves the same document dead.
     */
    this.dependencies.liveStateLost?.(record.wcId);
    // The dead document listened for nothing any more; a reloaded one registers again (`sessionFocusReady`).
    record.listening.clear();
    record.unresponsive = false;
    if (RENDERER_ENDS_NOT_RELOADED.has(loss.reason)) {
      this.dependencies.log(`${label}: its renderer ended (${what}); an orderly end is not reloaded`);
      return;
    }
    if (this.dependencies.quitting?.() === true) {
      this.dependencies.log(`${label}: its renderer is gone (${what}) while the application quits; left to the quit, not reloaded (OQ-476)`);
      return;
    }
    if (record.reloadBound !== null) {
      this.dependencies.log(`${label}: its renderer is gone again (${what}) within ${RENDERER_RELOAD_BOUND_MS} ms of its reload; the window is left as it is, not reloaded again`, 'warn');
      this.dependencies.rendererLost?.(this.#view(record), loss, 'left');
      return;
    }
    record.reloadBound = this.dependencies.timers.after(RENDERER_RELOAD_BOUND_MS, () => { record.reloadBound = null; });
    this.dependencies.log(`${label}: its renderer is gone (${what}); reloading the window once (R-091)`);
    this.dependencies.rendererLost?.(this.#view(record), loss, 'reloaded');
    void this.#reload(record, `its renderer was lost (${what})`).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      this.dependencies.log(`${label}: the reload after its renderer was lost failed (${message}); the window is left as it is`, 'error');
      this.dependencies.rendererLost?.(this.#view(record), loss, 'reload-failed', message);
    });
  }

  async #reload(record: WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog>, why: string): Promise<void> {
    record.listening.clear();
    await this.dependencies.adapter.reload(record.win);
    if (this.dependencies.adapter.isDestroyed(record.win)) return;
    const followed = record.followedSessionId;
    this.dependencies.log(`main window ${record.wcId} reloaded: ${why}${followed === null ? '' : `; it is handed back session ${followed}, which it followed`}`);
    if (followed !== null) this.#request(record.wcId, { kind: 'session-focus', sessionId: followed });
  }

  #request(wcId: number, request: WindowRequest): WindowRequestOutcome {
    const record = this.#liveRecord(wcId);
    if (!record) return 'gone';
    if (record.listening.has(request.kind) && this.dependencies.deliver) {
      this.dependencies.deliver(this.#view(record), request);
      return 'sent';
    }
    record.pending.set(request.kind, request);
    this.dependencies.log(`window ${wcId} is not listening for ${request.kind} yet; the request is held until its renderer is ready`);
    return 'held';
  }

  #ready(wcId: number, kind: WindowRequestKind): WindowRequest | undefined {
    const record = this.#liveRecord(wcId);
    if (!record) return undefined;
    record.listening.add(kind);
    const held = record.pending.get(kind);
    record.pending.delete(kind);
    if (held) this.dependencies.log(`window ${wcId} is ready for ${kind}; the held request is delivered`);
    return held;
  }

  #windowHolding(workspace: string): WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog> | undefined {
    for (const record of this.#records.values()) {
      if (this.dependencies.adapter.isDestroyed(record.win) || record.workspace === '(no workspace)') continue;
      if (this.dependencies.samePath(workspace, record.workspace)) return record;
    }
    return undefined;
  }

  #surface(record: WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog>): void {
    if (this.dependencies.adapter.isDestroyed(record.win)) return;
    if (this.dependencies.adapter.isMinimized(record.win)) this.dependencies.adapter.restore(record.win);
    this.dependencies.adapter.show(record.win);
    this.dependencies.adapter.focus(record.win);
  }

  #activeRecord(): WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog> | undefined {
    const active = this.active();
    return active ? this.#liveRecord(active.wcId) : undefined;
  }

  #live(senderId: number): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> | undefined {
    const record = this.#liveRecord(senderId);
    return record ? this.#view(record) : undefined;
  }

  #liveRecord(senderId: number): WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog> | undefined {
    const record = this.#records.get(senderId);
    return record && !this.dependencies.adapter.isDestroyed(record.win) ? record : undefined;
  }

  #view(record: WindowRecord<TWindow, TPersonaWindows, TTerminalWindows, TApproval, TDialog>): MainWindowView<TWindow, TPersonaWindows, TTerminalWindows> {
    const lookup = (wcId: number) => this.#records.get(wcId);
    return {
      win: record.win,
      wcId: record.wcId,
      get workspace() { return lookup(record.wcId)?.workspace ?? record.workspace; },
      get workspaceId() { return lookup(record.wcId)?.workspaceId; },
      get followedSessionId() { return lookup(record.wcId)?.followedSessionId ?? null; },
      personaWindows: record.personaWindows,
      terminalWindows: record.terminalWindows,
    };
  }

  #rememberFocus(id: number): void {
    const index = this.#focusOrder.indexOf(id);
    if (index >= 0) this.#focusOrder.splice(index, 1);
    this.#focusOrder.unshift(id);
  }

  #forget(id: number): void {
    const record = this.#records.get(id);
    if (!record) return;
    record.deferredOffer?.cancel();
    record.reloadBound?.cancel();
    record.settleReady();
    this.#records.delete(id);
    const index = this.#focusOrder.indexOf(id);
    if (index >= 0) this.#focusOrder.splice(index, 1);
    this.dependencies.adapter.disposeResources(record.win, record.wcId, record.personaWindows, record.terminalWindows);
    const unshown = record.approvals.splice(0);
    if (unshown.length > 0) this.dependencies.unshownApprovals?.(unshown);
    if (record.workspace !== '(no workspace)' && this.#windowHolding(record.workspace) === undefined) this.dependencies.workspaceClosed?.(record.workspace);
    // The document is gone, so a Settings screen it had open can never be looked at again; its published live state must
    // not outrank a durable write at the next run start (ADR-0037 Tier B, REQ-CONFIG-262).
    this.dependencies.liveStateLost?.(id);
  }
}

export interface ElectronMainWindowAdapterDependencies {
  readonly createWindow: (options: BrowserWindowConstructorOptions) => BrowserWindow;
  readonly themeBackground: () => string;
  readonly capturing: boolean;
  readonly timers: { readonly after: (delayMs: number, callback: () => void) => MainWindowTimer };
  readonly loadMainWindow: (win: BrowserWindow) => Promise<void>;
  readonly loadPersonaWindow: (win: BrowserWindow, persona: string) => Promise<void>;
  readonly loadTerminalWindow: (win: BrowserWindow) => Promise<void>;
  readonly relayAttach: (win: BrowserWindow) => void;
  readonly relayDetach: (wcId: number) => void;
  readonly registerPresenter: (wcId: number) => void;
  readonly revokePresenter: (wcId: number) => void;
  readonly forgetTerminalFrames: (wcId: number) => void;
  /** A main window's close was confirmed and is now under way: what an application quit is recognised by (`exit.ts`). */
  readonly closeConfirmed?: ((wcId: number) => void) | undefined;
  /**
   * REQ-SHELL-119 guard 2: a person's close of this window, asked once the renderer's guard allows and before guard 3;
   * false refuses the close ("Integration in progress", `integrationAllowsClose`, `integration-guard.ts`). Under OQ-361
   * (ruled 2026-10-20, `PD-SHELL-009` revision 3) it counts the closing window's own workspace while another main window
   * stays, and the instance at the last; a record that cannot be read allows, and so does a rejection here.
   */
  readonly integrationAllowsClose?: ((wcId: number, win: BrowserWindow) => Promise<boolean>) | undefined;
  /** REQ-STARTUP-046 / REQ-SHELL-119 guard 3: a person's close of this window, asked once guards 1 and 2 allow. */
  readonly confirmRunsAtClose?: ((wcId: number, win: BrowserWindow) => Promise<boolean>) | undefined;
  /** Each main window's close guard as it is built, and `null` once the window has closed. */
  readonly closeGuard?: ((wcId: number, guard: CloseGuard | null) => void) | undefined;
  readonly log: (message: string) => void;
  /** Main's log at `warn`: which signal said a renderer cannot answer its close guard (PD-SHELL-010). */
  readonly warn?: ((message: string) => void) | undefined;
}

/** PD-SHELL-003: auto-hide is not removal — null is what suppresses Electron's default app menu on every host. */
export function removeApplicationMenu(menu: { setApplicationMenu: (value: null) => void }): void {
  menu.setApplicationMenu(null);
}

/** PD-SHELL-003: only the main window replaces the host frame, consistently on every supported desktop. */
export function mainWindowOptions(backgroundColor: string): BrowserWindowConstructorOptions {
  return {
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    backgroundColor,
    title: 'Rotaris',
    autoHideMenuBar: true,
    frame: false,
    webPreferences: { ...secureWebPreferences() },
  };
}

/** The part of a main window its close guard needs. */
export interface GuardedWindow {
  on(event: 'close', listener: (event: { preventDefault(): void }) => void): unknown;
  isDestroyed(): boolean;
  close(): void;
}

/** A main window's close guard, as the application's quit drives it (`exit.ts`, `closeThroughGuards`). */
export interface CloseGuard {
  /** Asks the renderer's guard; a guard that cannot answer allows. Nothing closes. */
  ask(): Promise<boolean>;
  /** Marks the close as confirmed and reports it; the next close of the window passes. */
  confirm(): void;
  close(): void;
}

/**
 * The main window's close guard. The first close is held while the renderer's guard is asked; a close it allows — or
 * one it cannot answer — is reported as confirmed and then made, and that second close passes. Reporting before closing
 * is what lets main tell the application's quit from a person closing a dialog (PD-ORCH-005 clause 9, `exit.ts`): the
 * window's modal dialogs close as the window does, after the report. The guard is returned so the application's quit
 * can ask every window's guard before confirming any.
 *
 * A person's close asks REQ-SHELL-119's guards in their order: the renderer's (unsaved settings, guard 1), then, once
 * that allows, `integrationAllows` (a worktree integration running refuses the close unconditionally, guard 2;
 * `integration-guard.ts`), then `confirmRuns` (the active-run confirmation, guard 3; REQ-STARTUP-046,
 * `close-confirmation.ts`). Guard 3 declines when it cannot answer; guard 2 allows and the close goes on to guard 3, since a
 * record of an integration that cannot be read refuses no close (OQ-361, ruled 2026-10-20, `PD-SHELL-009` revision 3). A
 * declined close changes nothing. A close attempted while the guards are still being
 * asked is held and adds no second question. The application's quit asks none of the three: it is not a person's close of the window
 * (PD-SHELL-009), and since OQ-298's ruling (2026-10-14, R-072) it takes only this guard's `confirm` and `close`
 * (`quitGuardsOutsideAnyWindow`, `exit.ts`), so the renderer's unsaved-settings guard is never asked and the edits stay unsaved. Under PD-SHELL-009 a `confirmRuns` that allows the close of one of several
 * windows has already stopped the window's own runs, so the stop precedes `confirmed` and the presenter's revoke.
 */
export function guardClose(
  win: GuardedWindow,
  ask: () => Promise<unknown>,
  confirmed: () => void,
  confirmRuns?: () => Promise<boolean>,
  integrationAllows?: () => Promise<boolean>,
): CloseGuard {
  let closeConfirmed = false;
  let asking = false;
  const guard: CloseGuard = {
    ask: () => ask().then((proceed) => proceed !== false, () => true),
    confirm: () => { if (closeConfirmed) return; closeConfirmed = true; confirmed(); },
    close: () => { if (!win.isDestroyed()) win.close(); },
  };
  win.on('close', (event) => {
    if (closeConfirmed || win.isDestroyed()) return;
    event.preventDefault();
    if (asking) return;
    asking = true;
    void guard.ask()
      .then((allowed) => (allowed && integrationAllows ? integrationAllows().catch(() => true) : allowed))
      .then((allowed) => (allowed && confirmRuns ? confirmRuns().catch(() => false) : allowed))
      .then((allowed) => { asking = false; if (allowed) { guard.confirm(); guard.close(); } });
  });
  return guard;
}

/** The renderer's own guard, asked through `executeJavaScript` (the renderer's unsaved-settings guard, REQ-SHELL-119 guard 1). */
export const RENDERER_CLOSE_GUARD_SCRIPT = 'typeof window.__rotarisCloseGuard === "function" ? window.__rotarisCloseGuard() : true';

/**
 * Whether the renderer holds unsaved settings, asked without asking the guard: the renderer installs
 * `__rotarisCloseGuard` only while its Settings form is dirty (`renderer/main.tsx`). OQ-311's sequence asks it first, so a
 * clean window is neither surfaced nor asked.
 */
export const RENDERER_UNSAVED_PROBE_SCRIPT = 'typeof window.__rotarisCloseGuard === "function"';

/** One main window as OQ-311's sequence asks it (`askUnsavedInTurn`). */
export interface UnsavedGuardWindow {
  readonly wcId: number;
  readonly isDestroyed: () => boolean;
  /**
   * Whether the window holds unsaved settings; false skips it, unsurfaced and unasked. A rejection is PD-SHELL-010's
   * "cannot answer", which allows. Absent, every window is surfaced and asked.
   */
  readonly unsaved?: () => Promise<boolean>;
  /** Restores, shows and focuses the window, so the question it is about to show is in front (REQ-SHELL-124). */
  readonly focus: () => void;
  /** The renderer's guard (`askRendererGuard`): `false` is Cancel or a failed Save; a rejection is "cannot answer". */
  readonly ask: () => Promise<unknown>;
}

/** What one window answered in OQ-311's sequence, for main's log line. */
export type UnsavedGuardAnswer = 'gone' | 'clean' | 'cannot-answer' | 'allowed' | 'declined';

/**
 * OQ-311 (ruled 2026-10-14 under R-072): the update's `Restart now`, and `Update now` / `Try again` on the installer flavour,
 * are user-initiated closes of every main window, so each asks REQ-SHELL-124's Save/Discard/Cancel of every open main window,
 * one window at a time (REQ-SHELL-119 guard (1)). The active window is asked first, then the rest in `windows`' order
 * (`MainWindows.ordered()`). A destroyed window is skipped; a window holding no unsaved settings is skipped unsurfaced; each
 * other window is focused, then asked. The sequence stops at the first `false` (Cancel, or a Save that failed) and answers
 * false; a window whose renderer cannot answer (a rejection, PD-SHELL-010) allows. True when every window allowed.
 */
export async function askUnsavedInTurn(
  windows: readonly UnsavedGuardWindow[],
  activeWcId: number | undefined,
  answered?: (wcId: number, answer: UnsavedGuardAnswer) => void,
): Promise<boolean> {
  const active = windows.find((window) => window.wcId === activeWcId);
  const order = active === undefined ? [...windows] : [active, ...windows.filter((window) => window !== active)];
  for (const window of order) {
    if (window.isDestroyed()) { answered?.(window.wcId, 'gone'); continue; }
    if (window.unsaved !== undefined) {
      const unsaved = await window.unsaved().catch(() => null);
      if (unsaved === null) { answered?.(window.wcId, 'cannot-answer'); continue; }
      if (!unsaved) { answered?.(window.wcId, 'clean'); continue; }
      if (window.isDestroyed()) { answered?.(window.wcId, 'gone'); continue; }
    }
    window.focus();
    let proceed: boolean;
    try {
      proceed = (await window.ask()) !== false;
      answered?.(window.wcId, proceed ? 'allowed' : 'declined');
    } catch {
      proceed = true;
      answered?.(window.wcId, 'cannot-answer');
    }
    if (!proceed) return false;
  }
  return true;
}

/**
 * PD-SHELL-010: how long main waits for its liveness probe's answer before a renderer that is alive "cannot answer" its
 * close guard. The probe is a question of main's own, which needs no person; the guard's question gets no bound, because its
 * answer may be a person's Save/Discard/Cancel (REQ-SHELL-124).
 */
export const RENDERER_LIVENESS_BOUND_MS = 5_000;

/** The liveness probe: a trivial question any renderer whose main thread runs answers at once. */
export const RENDERER_LIVENESS_PROBE = 'true';

/** The part of a main window's `webContents` its close guard's question needs. */
export interface GuardedContents {
  executeJavaScript(code: string): Promise<unknown>;
  isCrashed(): boolean;
  isDestroyed(): boolean;
  once(event: 'render-process-gone', listener: () => void): unknown;
  once(event: 'destroyed', listener: () => void): unknown;
  once(event: 'unresponsive', listener: () => void): unknown;
  removeListener(event: 'render-process-gone', listener: () => void): unknown;
  removeListener(event: 'destroyed', listener: () => void): unknown;
  removeListener(event: 'unresponsive', listener: () => void): unknown;
}

export interface RendererGuardDependencies {
  /** The main-window timers port (`rotaris/no-bare-timers`): the liveness probe's bound. */
  readonly timers: { readonly after: (delayMs: number, callback: () => void) => MainWindowTimer };
  /** Where main writes, at `warn`, which signal said the renderer cannot answer. */
  readonly warn?: ((message: string) => void) | undefined;
}

/**
 * Asks a main window's renderer its close guard (REQ-SHELL-119 guard 1). A renderer that cannot answer allows (`guardClose`),
 * so the question rejects, with "cannot answer: <signal>", when (PD-SHELL-010, OQ-297):
 *
 * - **gone** — at once when the renderer has crashed or its contents are destroyed, and the moment either happens while the
 *   question is out. Electron's `executeJavaScript` on a renderer that is gone neither resolves nor rejects, so until
 *   2026-10-14 the question asked of a crashed renderer never answered
 *   (`docs/archive/defects/a-main-window-whose-renderer-crashed-holds-the-applications-quit-forever.md`);
 * - **unresponsive** — main's liveness probe, a trivial question sent beside the guard's and again each time
 *   `RENDERER_LIVENESS_BOUND_MS` elapses with the last one answered, is still unanswered at its bound; or Chromium emits
 *   `unresponsive` for the contents. A renderer that was alive but hung held its window's close and the application's quit
 *   with no bound until 2026-10-14 (`docs/archive/defects/a-main-window-whose-renderer-hangs-holds-the-applications-quit.md`).
 *
 * A renderer that answers its probes is waited for without a bound of its own: its guard may be a person deciding. Every
 * listener and timer is removed once the question settles, whichever way, and an answer or a signal after that is ignored.
 * `script` is the question; the guard's by default, or OQ-311's `RENDERER_UNSAVED_PROBE_SCRIPT`, asked on the same terms.
 */
export function askRendererGuard(contents: GuardedContents, dependencies: RendererGuardDependencies, script: string = RENDERER_CLOSE_GUARD_SCRIPT): Promise<unknown> {
  const cannotAnswer = (signal: 'gone' | 'unresponsive', why: string): Error => {
    const reason = `cannot answer: ${signal} (${why})`;
    dependencies.warn?.(`close guard: the renderer ${reason}; its guard allows (PD-SHELL-010)`);
    return new Error(`the renderer ${reason}`);
  };
  if (contents.isDestroyed() || contents.isCrashed()) {
    return Promise.reject(cannotAnswer('gone', contents.isDestroyed() ? 'its contents are destroyed' : 'it has crashed'));
  }
  return new Promise<unknown>((resolve, reject) => {
    let settled = false;
    let bound: MainWindowTimer | null = null;
    questionsOut.set(contents, (questionsOut.get(contents) ?? 0) + 1);
    const finish = (settle: () => void): void => {
      if (settled) return;
      settled = true;
      questionsOut.set(contents, Math.max(0, (questionsOut.get(contents) ?? 1) - 1));
      bound?.cancel();
      bound = null;
      contents.removeListener('render-process-gone', gone);
      contents.removeListener('destroyed', destroyed);
      contents.removeListener('unresponsive', unresponsive);
      settle();
    };
    const gone = (): void => finish(() => reject(cannotAnswer('gone', 'its process went while the question was out')));
    const destroyed = (): void => finish(() => reject(cannotAnswer('gone', 'its contents were destroyed while the question was out')));
    const unresponsive = (): void => finish(() => reject(cannotAnswer('unresponsive', 'Chromium reported it unresponsive')));
    const probe = (): void => {
      let answered = false;
      let sent: Promise<unknown>;
      try { sent = contents.executeJavaScript(RENDERER_LIVENESS_PROBE); } catch (error) { sent = Promise.reject(error); }
      sent.then(() => { answered = true; }, () => undefined);
      bound = dependencies.timers.after(RENDERER_LIVENESS_BOUND_MS, () => {
        bound = null;
        if (settled) return;
        if (answered) probe();
        else finish(() => reject(cannotAnswer('unresponsive', `no answer to the liveness probe within ${RENDERER_LIVENESS_BOUND_MS} ms`)));
      });
    };
    contents.once('render-process-gone', gone);
    contents.once('destroyed', destroyed);
    contents.once('unresponsive', unresponsive);
    let asked: Promise<unknown>;
    try { asked = contents.executeJavaScript(script); } catch (error) { asked = Promise.reject(error); }
    asked.then((answer) => finish(() => resolve(answer)), (error: unknown) => finish(() => reject(error)));
    probe();
  });
}

/** How many close-guard questions are out to each renderer (`askRendererGuard`), so its own `unresponsive` is not said twice. */
const questionsOut = new WeakMap<object, number>();

/** Whether a close-guard question is out to this renderer now: its liveness probe hears `unresponsive` and says so itself. */
export function rendererQuestionOut(contents: object): boolean {
  return (questionsOut.get(contents) ?? 0) > 0;
}

/** The part of a main window's `webContents` its lifecycle watch needs (R-091, hardening §3.2 row 5). */
export interface WatchedContents {
  on(event: 'render-process-gone', listener: (event: unknown, details: { readonly reason: string; readonly exitCode: number }) => void): unknown;
  on(event: 'unresponsive' | 'responsive', listener: () => void): unknown;
}

/**
 * R-091 (hardening §3.2 row 5): Chromium's `unresponsive` and `responsive` for a renderer, as `MainWindowAdapter.onResponsiveness`
 * hands them on — `unresponsive` only while no close-guard question is out, since the guard's own probe hears it then and writes
 * PD-SHELL-010's line itself (`askRendererGuard`). Until 2026-11-04 `unresponsive` was heard only inside that question.
 */
export function watchResponsiveness(contents: WatchedContents, listener: (state: 'unresponsive' | 'responsive') => void): void {
  contents.on('unresponsive', () => { if (!rendererQuestionOut(contents)) listener('unresponsive'); });
  contents.on('responsive', () => { listener('responsive'); });
}

/** Electron's concrete half of the lifecycle seam. Tests use an in-memory adapter with the same ordering. */
export function createElectronMainWindowAdapter(
  dependencies: ElectronMainWindowAdapterDependencies,
): MainWindowAdapter<BrowserWindow, PersonaWindows, TerminalWindows> {
  const createChildWindow = (options: BrowserWindowConstructorOptions): BrowserWindow => {
    const win = dependencies.createWindow(options);
    win.setMenuBarVisibility(false);
    if (dependencies.capturing) win.webContents.setBackgroundThrottling(false);
    return win;
  };

  return {
    create: async ({ workspace, origin }) => {
      const win = dependencies.createWindow(mainWindowOptions(dependencies.themeBackground()));
      win.setMenuBarVisibility(false);
      const wcId = win.webContents.id;
      if (dependencies.capturing) win.webContents.setBackgroundThrottling(false);
      dependencies.relayAttach(win);
      dependencies.registerPresenter(wcId);

      const personaWindows = new PersonaWindows({
        create: (persona) => createChildWindow({
          width: 820,
          height: 620,
          minWidth: 560,
          minHeight: 420,
          show: false,
          title: t('main.mainWindows.rotaris2', { persona }),
          backgroundColor: dependencies.themeBackground(),
          webPreferences: { ...secureWebPreferences() },
        }),
        load: dependencies.loadPersonaWindow,
        select: (personaWin, agentId, focusSteer) => personaWin.webContents
          .executeJavaScript(`typeof window.__rotarisPersonaSelect === 'function' ? window.__rotarisPersonaSelect(${JSON.stringify(agentId)}, ${focusSteer ? 'true' : 'false'}) : false`)
          .then(() => undefined),
        onCreated: (personaWin, persona) => {
          dependencies.relayAttach(personaWin);
          if (dependencies.capturing) onConsoleWarning(personaWin.webContents, ({ message, sourceId, lineNumber }) => dependencies.log(`capture: persona "${persona}" renderer console: ${message} (${sourceId}:${lineNumber})`));
        },
        onDestroyed: dependencies.relayDetach,
        log: dependencies.log,
      });

      const releaseModality = (why: string): void => {
        if (!personaWindows.isFamilyModal()) return;
        const count = personaWindows.setFamilyModal(false);
        dependencies.log(`application modality released: ${why} (${count} persona window(s) enabled; ADR-0048)`);
      };
      win.webContents.on('did-start-navigation', (details) => {
        if (details.isMainFrame) releaseModality('the main window navigated');
      });
      win.webContents.on('render-process-gone', (_event, details) => {
        releaseModality(`the main window's renderer is gone (${details.reason})`);
        // The renderer is gone but the window is not closed, so `disposeResources` never runs:
        // shed the dead sink now so the next publication does not throw on a disposed frame
        // (REQ-MONITOR-226's intent on the delivery path — drop the vanished view, keep the run).
        dependencies.relayDetach(wcId);
        dependencies.forgetTerminalFrames(wcId);
        dependencies.log(`main window ${wcId} detached from the relay: the renderer is gone (${details.reason})`);
      });

      const terminalWindows = new TerminalWindows({
        create: () => createChildWindow({
          width: 900,
          height: 620,
          minWidth: 560,
          minHeight: 360,
          show: false,
          title: t('main.mainWindows.rotarisTerminal'),
          backgroundColor: dependencies.themeBackground(),
          webPreferences: { ...secureWebPreferences() },
        }),
        load: dependencies.loadTerminalWindow,
        focusStream: (terminalWin, streamId) => terminalWin.webContents
          .executeJavaScript(`typeof window.__rotarisTerminalFocus === 'function' ? window.__rotarisTerminalFocus(${JSON.stringify(streamId)}) : false`)
          .then(() => undefined),
        onCreated: dependencies.relayAttach,
        onDestroyed: (id) => {
          dependencies.relayDetach(id);
          dependencies.forgetTerminalFrames(id);
        },
        log: dependencies.log,
      });

      const guard = guardClose(
        win,
        () => askRendererGuard(win.webContents, { timers: dependencies.timers, warn: (m) => (dependencies.warn ?? dependencies.log)(`main window ${wcId}: ${m}`) }),
        () => dependencies.closeConfirmed?.(wcId),
        dependencies.confirmRunsAtClose === undefined ? undefined : () => dependencies.confirmRunsAtClose!(wcId, win),
        dependencies.integrationAllowsClose === undefined ? undefined : () => dependencies.integrationAllowsClose!(wcId, win),
      );
      dependencies.closeGuard?.(wcId, guard);
      win.once('closed', () => dependencies.closeGuard?.(wcId, null));
      win.once('ready-to-show', () => win.show());

      if (__ROTARIS_SEAMS__ && dependencies.capturing && process.env['ROTARIS_CAPTURE_NET'] === '1') {
        win.webContents.session.webRequest.onBeforeRequest((details, callback) => {
          dependencies.log(`capture: net ${details.method} ${details.resourceType} ${details.url}`);
          callback({});
        });
      }
      return {
        win,
        wcId,
        personaWindows,
        terminalWindows,
        load: async () => {
          await dependencies.loadMainWindow(win);
          dependencies.log(`main window ${wcId} loaded for ${workspace} (origin ${origin})`);
        },
      };
    },
    isDestroyed: (win) => win.isDestroyed(),
    isMinimized: (win) => win.isMinimized(),
    isVisible: (win) => win.isVisible(),
    show: (win) => win.show(),
    focus: (win) => win.focus(),
    restore: (win) => win.restore(),
    close: (win) => new Promise<boolean>((resolve) => {
      if (win.isDestroyed()) { resolve(true); return; }
      let settled = false;
      const timeout = dependencies.timers.after(30_000, () => {
        if (settled) return;
        settled = true;
        resolve(win.isDestroyed());
      });
      win.once('closed', () => {
        if (settled) return;
        settled = true;
        timeout.cancel();
        resolve(true);
      });
      win.close();
    }),
    destroy: (win) => win.destroy(),
    onFocus: (win, listener) => { win.on('focus', listener); },
    onClosed: (win, listener) => { win.on('closed', listener); },
    // The window's own `show` event: fired by the `ready-to-show` show above and by `#replace`'s explicit show alike, once.
    onShown: (win, listener) => { win.once('show', listener); },
    onNavigated: (win, listener) => { win.webContents.on('did-start-navigation', (details) => { if (details.isMainFrame && !details.isSameDocument) listener(); }); },
    // R-091 (hardening §3.2 row 5): registered after `create`'s own handler, which has shed the dead sink by the time this fires.
    onRendererGone: (win, listener) => { win.webContents.on('render-process-gone', (_event, details) => { listener({ reason: details.reason, exitCode: details.exitCode }); }); },
    onResponsiveness: (win, listener) => { watchResponsiveness(win.webContents, listener); },
    // The sink is attached again before the page loads, so the new document misses no publication made while it loads; a
    // sink still attached (a reload asked by a live renderer) is replaced by the same one.
    reload: async (win) => {
      if (win.isDestroyed()) return;
      dependencies.relayAttach(win);
      await dependencies.loadMainWindow(win);
    },
    ownsAuxiliary: (personaWindows, terminalWindows, senderId) => Boolean(
      personaWindows.bySender(senderId) ?? terminalWindows.bySender(senderId),
    ),
    disposeResources: (_win, _wcId, personaWindows, terminalWindows) => {
      personaWindows.destroyAll('the main window closed');
      terminalWindows.destroyWithOwner();
      dependencies.relayDetach(_wcId);
      dependencies.revokePresenter(_wcId);
    },
  };
}

export interface ElectronProjectFolderChooserDependencies {
  readonly forcedAnswers?: string | undefined;
  readonly homeDirectory: () => string;
  readonly canonicalPath: (path: string) => string;
  readonly showOpenDialog: (parent: BrowserWindow, options: OpenDialogOptions) => Promise<{ readonly canceled: boolean; readonly filePaths: string[] }>;
  readonly log: (message: string) => void;
}

/** REQ-WORKSPACE-009 / REQ-SHELL-164: one asynchronous native directory chooser, including its proof queue. */
export function createElectronProjectFolderChooser(dependencies: ElectronProjectFolderChooserDependencies) {
  const answers = (dependencies.forcedAnswers ?? '').split(';;').filter((answer) => answer !== '');
  return async (parent: BrowserWindow, startAt: string | undefined): Promise<string | null> => {
    if (answers.length > 0) {
      const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
      dependencies.log(`capture: project folder chooser → ${answer}`);
      return answer === '(cancel)' ? null : dependencies.canonicalPath(answer);
    }
    const result = await dependencies.showOpenDialog(parent, {
      title: t('main.mainWindows.openAProjectFolder'),
      properties: ['openDirectory'],
      defaultPath: startAt ?? dependencies.homeDirectory(),
    });
    return result.canceled || result.filePaths.length === 0 ? null : dependencies.canonicalPath(result.filePaths[0]!);
  };
}