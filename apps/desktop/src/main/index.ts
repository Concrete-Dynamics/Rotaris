// ADR-0035 (Part T): the pre-bootstrap branch is the FIRST import and must never be reordered — with the reserved token
// first on the command line it hands the process to the bundled runtime and exits before anything below is evaluated.
import './sentinel.js';
// PD-MCP-006 / ADR-0069 point 1: the ACP bridge's branch is the SECOND import and must never be reordered — with `--acp` on the
// command line it takes the process, and nothing below is evaluated (`acp-bridge.ts`).
import './acp-bridge.js';
import { t } from '@rotaris/i18n';
import type { PersonaWindows, TerminalWindows } from './windows.js'; // Part AL2: the terminal window's registry beside the persona windows'
import { integrationAllowsClose, integrationAllowsUpdate, noWorktreeIntegration } from './integration-guard.js';
import { askRendererGuard, askUnsavedInTurn, createElectronMainWindowAdapter, createElectronProjectFolderChooser, MainWindows, removeApplicationMenu, RENDERER_UNSAVED_PROBE_SCRIPT, type CloseGuard, type UnsavedGuardAnswer } from './main-windows.js';
import { createLiveStateArbiter } from './live-state.js';
import { APP_USER_MODEL_ID, createDesktopNotifications } from './desktop-notifications.js';
import { createNoticeHistory } from './notice-history.js';
import { createNoticeStore } from './notices.js';
import { createNoticeWindows } from './notice-windows.js';
import { AuthRecovery } from './auth-recovery.js'; // REQ-NOTIFY-072..080 (the 401 note's parts C and D)
import { createAuthFallback } from './auth-fallback.js'; // REQ-NOTIFY-070/071/078 (the 401 note's parts A and B)
import { RunFailurePublisher, runEndingPublication } from './run-failure-notice.js'; // REQ-NOTIFY-060/064 with REQ-NOTIFY-030/032
import { reauthCommands } from './commands/reauth.js';
import { createLibraryRevision } from './library.js';
// The driver seam (verification only; `ROTARIS_DRIVER` names its endpoint file). Never reached by a product surface.
import { everyHandlerThrows, startDriver, type AuxiliaryWindow } from './driver.js';
import { createFaceSeam } from './updater/face-seam.js';
// Part AK2 — the fold key's placeholder and its resolution (see `requirementsPreferenceKey`, which reads the window's workspace).
import { REQUIREMENT_FOLDS_PREFERENCE_KEY } from '@rotaris/contracts';
import { mintAcpToken, placeAcpEndpoint, releaseAcpPlacement, removeAcpEndpointRecord, writeAcpEndpointRecord } from '@rotaris/platform'; // ADR-0069 point 3
import { requirementColumnFoldsKey, type PreferenceKey, claimInstance, inheritInstance, dataLayout, takeArtifactVariables, inheritedChromiumSwitches, nodeClocks, readOrMintMachineId, resolveUserDirs, canonicalPath, samePath, PreferenceStore, resolvePreferenceRoot, createProtector, type HandOver, type InstanceRecord } from '@rotaris/platform';
// Part AP — the board's run coordinator (spec 08 §Runs Started from the Board; ADR-0041).
import { createRequirementsRuns } from './requirements-runs.js';
import { createImprovementCoordinator } from './improvements.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { homedir, tmpdir } from 'node:os';
import { FrameDeliveryLimiter } from './terminal.js';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, Notification, shell, utilityProcess, type UtilityProcess } from 'electron';
import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { millis, toIsoUtc } from '@rotaris/kernel';
import { ACP_ENABLED_PREFERENCE, ACP_ENDPOINT_SERVICE_NAME, AUTH_RECOVERY_DIALOG_WIDTH, defaultSessionBranch, type AuthRecoveryPayload, type AcknowledgementAction, CHANNEL, CONTRACT_SCHEMA_VERSION, INBOUND_START_BOUND_MS, oklchToSrgb, parseOklch, resolveTheme, srgbToHex, type Theme, type HooksSummary, type ImprovementActivity, type ApprovalPayload, type PausePayload, type CommandOutcome, type NoticeSeverity, type ProposalStatus, type ProviderDialogPayload, type ProviderSignInPrompt, type ProviderHealthPayload, type ProviderRow, type ProcessKind, type ProcessReply, type RunHostRequest, type WorkspaceServiceRequest, TERMINAL_WINDOW_ROLE, TERMINAL_AUTO_OPEN_PREFERENCE, type TerminalWindowCommand, type TerminalWindowOpened, type TerminalWindowPayload } from '@rotaris/contracts';
// The updater (first-release-plan.md §4.6, ADR-0054): the pure module, and the one file of it that touches Electron.
import { createUpdater, updateCloseBox } from './updater/updater.js';
import { createSuccessorWait } from './updater/successor.js';
import { openBounded } from './open-folder.js';
import { classifyThisInstallation, createUpdaterPorts, readConnectionCost, successorArguments, successorEndpointFromArgv } from './updater/electron.js';
import { updateCommands } from './commands/update.js';
import { diagnosticsCommands } from './commands/diagnostics.js'; // REQ-SHELL-163, REQ-STARTUP-129
import { DiagnosticsCaptures, isExistingDirectory } from './diagnostics.js'; // REQ-STARTUP-129..133, hardening D2, PD-STARTUP-011
import { productVersion } from './version.js';
import { ProcessLink, UpdateRelay, type MessagePortLike } from '@rotaris/shell';
import { claudeCodeTool } from './claude-code-tool.js';
import { CATALOGUE, CLAUDE_CODE_INSTRUCTION, CLAUDE_CODE_NOT_INSTALLED, CLOUD_SERVER_FILE, CloudServerStore, CredentialStore, destinationHint, METHOD_LABELS, ProjectSettingsStore, ProviderService, sharedQuotaCaps, validateCatalog } from '@rotaris/providers';
import { acpChoices } from './acp-choices.js'; // PD-CONFIG-021
import { chooseRunProfile, PROJECT_SETTINGS_FILE, scopeFiles } from '@rotaris/config';
import { deliverSetupCancel, InitializationCoordinator, serviceMarkerWriter } from './initialization.js'; // Part AS (ADR-0064)
import { runCapture } from './capture/index.js'; // the scripted launch that ends in a photograph (verification only)
import { approvalAnswerer, approvalButtonLabel } from './capture/approval-answers.js'; // the approval dialog's scripted answers (verification only)
import { settled, stepFailed } from './capture/host.js'; // a scripted answer's awaited step reports its failure (R-091)
import { authRecoveryCommands } from './commands/auth-recovery.js';
import { checkpointsCommands } from './commands/checkpoints.js';
import { configAnnouncer, configCommands } from './commands/config.js';
import { ConfigFatalNotices } from './config-fatal-notice.js';
import { dialogsCommands } from './commands/dialogs.js';
import { gitCommands } from './commands/git.js';
import { hooksCommands } from './commands/hooks.js';
import { improvementsCommands } from './commands/improvements.js';
import { initializationCommands, projectInitCommands } from './commands/initialization.js';
import { libraryCommands } from './commands/library.js';
import { mcpCommands } from './commands/mcp.js';
import { onboardingCommands } from './commands/onboarding.js';
import { permissionsCommands } from './commands/permissions.js'; // PD-CONFIG-015
import { createOnboarding } from './onboarding.js';
import { providersCommands } from './commands/providers.js';
import { requirementsCommands } from './commands/requirements.js';
import { sessionCommands, confinementRefusalNotice } from './commands/session.js';
import { bindWorktree, startSessionRun, type SessionStartDeps } from './session-start.js';
import { createInboundProjectChat, inboundAskRouter } from './inbound-project-chat.js';
import { createProjectChat } from './project-chat.js';
import { createAgentWorkspaceSwitch, type AgentWorkspaceSwitch } from './agent-workspace-switch.js';
import { createAgentWorktree, type AgentWorktree } from './agent-worktree.js';
import { createAgentSessions, type AgentSessions } from './agent-sessions.js';
import { projectChatCommands } from './commands/project-chat.js';
import { createInboundCoordinator, inboundRunEnded, inboundRunHostExited, InboundSurfaceRuns } from './inbound-runs.js';
import { createInboundStatusReader, stoppedSession } from './inbound-status.js';
import { InboundExposure, InboundListenerLink, INBOUND_LISTENER_SERVICE_NAME, inboundListenerGoneRefusal, newInboundToken, portOfChild } from './inbound-exposure.js';
import { createInboundEnableSequencer } from './inbound-enable.js';
import { inboundCommands } from './commands/inbound.js';
import { acpCommands } from './commands/acp.js'; // PD-MCP-006, ADR-0069
import { createAcpSurface } from './acp-surface.js'; // PD-MCP-006, ADR-0069
import { dictationCommands } from './commands/dictation.js';
import type { DictationCredentialDeps } from './dictation/credential.js';
import { installPermissionHandlers, type ApplicationPages, type PermissionSession } from './permissions.js';
import { installWebContentsGuard } from './web-contents-guard.js'; // R-091, OQ-466
import { rendererLossNotice } from './renderer-loss-notice.js'; // R-091, hardening §3.2 row 5
import { secureWebPreferences } from './secure-web-preferences.js'; // R-091: one set of web preferences for every window
import { commandRefusals, dispatchCommand } from './command-dispatch.js'; // R-091: nothing throws out of runCommand (ADR-0019); OQ-485
import { refuseCommandSender } from './command-sender.js'; // R-091: who may send a command (checklist 17)
import { adoptLanguage, shellCommands } from './commands/shell.js';
import { skillsCommands } from './commands/skills.js';
import { windowCommands, windowsCommands } from './commands/windows.js';
import { anotherMainWindowStays, confirmActiveRunClose } from './close-confirmation.js';
import { emptyArtifactNotice, passFailureDetail, passFailureTitle } from './improvement-notice.js';
import { answerUnderHeldRefusal, cutRestoreNotice, holdOpenRefusal, type HeldOpenRefusal } from './store-notice.js'; // REQ-SESSION-202, REQ-SESSION-197, OQ-266, OQ-281
import { handOffOpenedWorkspace } from './workspace-handoff.js'; // W-18, ADR-0002 consequence 11, OQ-386
import { establishFlow as establishStoreFlow, restoreFlow as restoreStoreFlow, type StoreFlowDeps } from './store-resolution.js'; // OQ-281
import { boundedReady, ChildLossReporter, readyAtFork, runHostGoneRefusal, RUN_HOST_READY_BOUND_MS, workspaceServiceGoneRefusal, WORKSPACE_SERVICE_READY_BOUND_MS } from './child-supervision.js'; // OQ-462, OQ-473
import { childExitReading, ChildrenEndedByMain, dialogCloseAnswersDeny, endBeforeMain, exitAfterChildWindows, QuitOutsideAnyWindow, QuitState, RUN_HOST_END_BOUND_MS, SessionEndShutdown, shutdownAtQuit, watchChildExit, type ChildExit } from './exit.js';
import { APP_LOG_LEVEL_VARIABLE, appLogThreshold, createAppLog, standardStreamWriter, type AppLogLevel } from './app-log.js'; // PD-MONITOR-002
import { workspaceCommands } from './commands/workspace.js';
import { withoutRuntimeRequests } from './runtime-requests.js'; // REQ-STARTUP-160
import { placeChromiumProfile } from './chromium-profile.js'; // REQ-STARTUP-145
import { preparationNotice, readPreparationFinding } from './preparation-notice.js'; // REQ-STARTUP-165 (c)
// The answer every command ends in, and the inventory the facets above are given (ADR-0019, REQ-SHELL-020).
import { hooksReviewOpenReport, resolveHooksReview } from './hooks-review-notice.js'; // OQ-293
import { recoveryFor } from './notice-recovery.js';
import { runNoticeReport } from './run-notice.js'; // Part V, OQ-293
import { refusal, type ApprovalDialogState, type CommandContext, type CommandHandlers, type MainWindowState, type Recovery } from './commands/context.js';

/**
 * MAIN — the composition root for the Electron main process (ADR-0002 #1).
 *
 * Phase 0 (ADR-0055): the instance claim runs BEFORE anything else — before
 * `app.whenReady()`, before any window, before any write — so a handed-over
 * launch writes nothing and shows nothing (REQ-STARTUP-162). Then: fork the
 * run host and the workspace service, open one window, relay.
 *
 * Main never opens the workspace store and never writes a session (W-01).
 * The walking skeleton does exactly what is listed here and no product
 * behaviour beyond it.
 */
/**
 * REQ-STARTUP-106 / REQ-STARTUP-147 (ADR-0054, "The updater"): the variables that name the artifact this launch started
 * from are read HERE, once, and taken out of main's own environment in the same step — before the run host or a
 * workspace service is forked, before anything is spawned. Every child of the product inherits its environment from
 * main's: `utilityProcess.fork` gives the run host and each workspace service main's environment as it is when they are
 * forked, and the run host hands its own to the confinement service, the terminals, the hooks, the MCP servers and the
 * code-intelligence branch. This is the one seam that reaches all of them, so none of them can carry this artifact's
 * path to a Rotaris started from inside it, which would otherwise classify itself from somebody else's file. The values
 * go to the updater's classification alone (`classifyThisInstallation(launchArtifact)` below).
 */
const launchArtifact = takeArtifactVariables(process.env);
const clocks = nodeClocks();
/** PD-ORCH-005 clause 9: what tells a surface the application's quit closed from one a person closed (`exit.ts`). */
const quit = new QuitState();
/** The run host's service name, which Electron reports it by (`child-process-gone`'s `name`). */
const RUN_HOST_SERVICE_NAME = 'rotaris-run-host';
/** PD-MONITOR-002 (live-run finding L13): the children main ends itself, whose `killed` report is not a loss (`exit.ts`). */
const endedByMain = new ChildrenEndedByMain();
/**
 * OQ-462 (ruled 2026-11-01): which child's end is a loss the person is told of, and the notices held until the notice store
 * exists (`child-supervision.ts`). Not main's own end of a child, and nothing once the application is ending.
 */
const childLoss = new ChildLossReporter({ endedByMain: (name) => endedByMain.ended(name), quitting: () => quit.ending(), log: (m, level) => { log(m, level); } });
/**
 * Main's end waits for the run host's (`endBeforeMain`, `exit.ts`): a run host that outlives main keeps every session it
 * held refused to the next launch until its pid stops answering. Nothing to wait for until the run host is forked.
 */
let endRunHost: () => Promise<void> = () => Promise.resolve();
/** REQ-SHELL-121 on Windows: built once the orderly shutdown exists (`main`), before the desktop session can end. */
let sessionEnd: SessionEndShutdown | null = null;
/** Every immediate exit goes through this: on Linux, `app.exit` over an open modal child segfaults (`exit.ts`). */
const exitCleanly = (code: number): void => { quit.exiting(); exitAfterChildWindows({ windows: () => BrowserWindow.getAllWindows(), exit: (c) => { void endRunHost().then(() => app.exit(c)); }, timers: clocks.timers, nextTurn: (fn) => setImmediate(fn) }, code); };
const dirs = resolveUserDirs();
const layout = dataLayout(dirs);
mkdirSync(dirs.data, { recursive: true });
// REQ-STARTUP-145: Chromium's own profile below the machine-local data directory, placed synchronously here because
// Chromium reads these paths while it starts — after main's first `await` it already has (`chromium-profile.ts`).
placeChromiumProfile(app, layout.chromiumProfile, (dir) => { mkdirSync(dir, { recursive: true }); });
const machineId = readOrMintMachineId(layout.machineId);
/**
 * PD-WORKSPACE-011: the general workspace, the folder a launch opens on when it carries none and remembers none, and the
 * one a window takes when asked for no project. `path` is its one spelling in this process; `ensure` makes it before a
 * window is built for it, so a folder the user removed while the application ran is there again when it is asked for.
 */
mkdirSync(layout.generalWorkspace, { recursive: true });
const generalWorkspace = { path: canonicalPath(layout.generalWorkspace), ensure: (): void => { mkdirSync(layout.generalWorkspace, { recursive: true }); } };

// ADR-0028: the catalogue's integrity is checked at process start as well as in the build's test (REQ-PROVIDER-003).
const catalogue = validateCatalog();
if (!catalogue.ok) throw new Error(`the provider catalogue is invalid: ${catalogue.error.join('; ')}`);

/**
 * The application log — main's standard output — and PD-MONITOR-002's threshold over it. `app-log.ts` holds the
 * level, the predicate and the line; this is the wiring. `ROTARIS_APP_LOG_LEVEL` is read here, once, before
 * anything is written, and never again: nothing a running application does moves the threshold, and no
 * configuration key or setting reaches it (`session_log_level` governs the per-session log alone).
 *
 * `logAt` is the one writer. The two forwarders pass a child's line through it with the level the child gave it,
 * so a run host `debug` line is filtered like one of main's; `log` is main's own line, `info` unless the caller
 * names a level — which a collaborator whose port distinguishes a warning (`improvements.ts`, `initialization.ts`,
 * the credential store, the settings store, the provider service) now does, rather than having its `warn` dropped.
 */
const appLogLevel = appLogThreshold(process.env[APP_LOG_LEVEL_VARIABLE]);
// A standard stream whose reader has gone must not turn the log into an endless uncaught EPIPE (`standardStreamWriter`).
standardStreamWriter(process.stderr);
/**
 * REQ-STARTUP-129's `light` level (hardening D2, R-091): every recorded line also reaches the diagnostics capture of each
 * main window built while `diagnostics/level` was not `off` (`diagnostics.ts`), so a packaged build, whose standard output
 * nobody reads, keeps its log in the window's run directory. At `off` no capture exists and `record` returns at once
 * (REQ-STARTUP-130). The registry's own two lines go back through `log`, which is defined below and is never asked for
 * before a window is built.
 */
const diagnostics = new DiagnosticsCaptures({
  now: () => clocks.wall.instant(),
  pid: process.pid,
  app: () => ({ name: 'Rotaris', version: productVersion() }),
  platform: { os: process.platform, arch: process.arch, runtime: `electron${process.versions.electron ?? ''}` },
  // PD-STARTUP-011 revision 2 (OQ-541): a window built with no workspace, or whose workspace default is not an existing
  // directory or cannot be created when it is built, and with no chosen folder, writes under the per-user data directory.
  perUserData: dirs.data,
  isDirectory: isExistingDirectory,
  warn: (m) => { log(m, 'warn'); },
  info: (m) => { log(m); },
});
const logAt = createAppLog({ threshold: appLogLevel.threshold, now: () => toIsoUtc(clocks.wall.instant()), write: standardStreamWriter(process.stdout), record: (r) => { diagnostics.record(r); } });
const log = (m: string, level: AppLogLevel = 'info'): void => { logAt(level, null, m); };
// ADR-0019's prohibition, from the other side: an uncaught exception in main would raise the platform's native
// error box — a synchronous modal that blocks the loop and every poll reply. Log it instead; nothing here may hang.
process.on('uncaughtException', (e) => { log(`UNCAUGHT in main: ${e.stack ?? String(e)}`, 'error'); });
process.on('unhandledRejection', (reason) => { log(`UNHANDLED rejection in main: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`, 'error'); });

/**
 * The application's own page (OQ-466): the built renderer's `index.html` every window loads, or the development server while
 * the application is not packaged. The session permission handlers, the web-contents guard and the dispatcher's sender check read it.
 */
const applicationPages: ApplicationPages = {
  rendererIndex: join(__dirname, '../renderer/index.html'),
  devServerUrl: app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'],
};

// REQ-STARTUP-160 / REQ-SHELL-005: the runtime makes no request of its own. Registered before `app.whenReady()` so the
// default session is reached while it is built — later is too late (`runtime-requests.ts` says what was measured).
app.on('session-created', (created) => {
  withoutRuntimeRequests(created, (m) => { log(m, 'error'); });
  // OQ-459 (ruled 2026-11-01): one default-deny policy on every session — the microphone for dictation and the clipboard write,
  // to the application's own pages alone; no device and no display capture to any page.
  installPermissionHandlers(created as unknown as PermissionSession, applicationPages);
});
// R-091 (Electron security checklist 12 to 14): no page navigates its window away from the application, opens a window or
// attaches a webview. Registered before `app.whenReady()`, so every web contents is guarded from its first navigation.
installWebContentsGuard(app, applicationPages, (m) => { log(m, 'warn'); });
// R-091 (Electron security checklist 4): every renderer is sandboxed by the application, not by each window's
// `webPreferences` alone; each window still states `sandbox: true` (`secureWebPreferences`). Only callable before the app is ready.
app.enableSandbox();

/*
 * Why the process is going away, written down while it still can be.
 *
 * Run `7bd9c19d` (2026-09-20) ended orderly in the store — `session.end`, a result, a final transcript row —
 * and afterwards there was no electron process, no dump directory, and nothing anywhere saying whether the
 * application had crashed or simply been closed. The owner reported "it crashed somehow" and the record could
 * neither confirm nor refute it, because a crash and a quiet quit left the same trace: none.
 *
 * These lines cost nothing and make the two distinguishable. An orderly close writes `quit:` and its status.
 * A renderer or a utility child that dies writes its reason and its exit code — `render-process-gone` carries
 * `crashed`, `oom`, `killed` and the rest, which is the vocabulary a reader actually wants. And
 * `process.on('exit')` is the last line the main process can write, so a log that ends with NONE of them is
 * itself the finding: the process went away without passing through its own shutdown.
 */
// PD-NOTIFY-004: Windows shows a notification only for an identity a Start Menu shortcut carries, which the installer's does.
if (process.platform === 'win32' && app.isPackaged) app.setAppUserModelId(APP_USER_MODEL_ID);
app.on('before-quit', () => { log('quit: requested (before-quit)'); });
app.on('quit', (_e, code) => { log(`quit: exiting with status ${code}`); });
// PD-MONITOR-002: a process lost for any reason but `clean-exit` is an `error`, so a log kept at `warning` or `error`
// still says a crash happened; `clean-exit` is the one reason in Electron's vocabulary that is not a loss — and a child
// main ended itself is not lost either (`ChildrenEndedByMain`, `exit.ts`; live-run finding L13).
app.on('render-process-gone', (_e, contents, details) => {
  log(`RENDERER GONE (${details.reason}, exit ${details.exitCode}) for ${contents.getURL() || 'a destroyed frame'}`, details.reason === 'clean-exit' ? 'info' : 'error');
});
app.on('child-process-gone', (_e, details) => {
  const gone = endedByMain.gone(details);
  log(gone.message, gone.level);
});
process.on('exit', (code) => { log(`main process exiting with status ${code}`); });

function workspaceFromArgv(argv: readonly string[]): string | undefined {
  // REQ-STARTUP-163: a directory the OS hands a launch. The product defines no argument vocabulary
  // of its own (P-13); a bare path is what a file manager passes.
  const candidate = argv.slice(app.isPackaged ? 1 : 2).find((a) => !a.startsWith('-'));
  return candidate ? canonicalPath(candidate) : undefined;
}

function portOf(child: UtilityProcess): MessagePortLike {
  return {
    postMessage: (m) => child.postMessage(m),
    onMessage: (fn) => { child.on('message', fn); return () => { child.off('message', fn); }; },
  };
}

async function main(): Promise<void> {
  const pendingHandOvers: HandOver[] = [];
  let surface: ((h: HandOver) => void) | undefined;
  /** REQ-STARTUP-121: armed by the updater's restart while it waits for the record to pass to the successor it started. */
  const successorWait = createSuccessorWait();

  /**
   * REQ-STARTUP-121 / ADR-0055 ("The update restart is a hand-over of the record"): a launch the running instance
   * started as its update successor carries the reserved token and the predecessor's endpoint. It is not an ordinary
   * launch — it performs no claim and no hand-over attempt — and it carries no workspace of its own.
   */
  const successorOf = successorEndpointFromArgv(process.argv, app.isPackaged ? 1 : 2);
  const argvWorkspace = successorOf === null ? workspaceFromArgv(process.argv) : undefined;
  const claimDeps = {
    recordFile: layout.instanceRecord, endpointDir: dirs.data, machineId, pid: process.pid,
    wall: clocks.wall, timers: clocks.timers, handOverIntervalMs: millis(5_000),
    onHandOver: (h: HandOver) => { if (surface) surface(h); else pendingHandOvers.push(h); },
    // ADR-0055 consequence 14: a hand-over reaching this process after the record moved on is not acted on — nothing is
    // surfaced for it — and is answered not-acknowledged, so its launch resolves to the process the record names. Said once
    // per hand-over, so a resumed primary's log shows that it stood down.
    onHandOverDeclined: (h: HandOver, holder: InstanceRecord | undefined) => {
      log(`hand-over declined${h.workspace === undefined ? '' : ` for ${h.workspace}`}: the instance record ${holder === undefined ? 'names no process' : `names pid ${holder.pid}`}, not this process (pid ${process.pid}), so it does not act as the instance (ADR-0055 consequence 14)`, 'warn');
    },
    onRecordPassed: () => { successorWait.passed(); },
    // REQ-STARTUP-121: an accepted successor the record could not be passed to fails the waiting restart, which then
    // surfaces `Update not installed` and clears the updater's in-flight guard, instead of waiting for ever.
    onRecordPassFailed: (_successor: InstanceRecord, reason: string) => {
      log(`update restart: the record could not be passed to the successor — ${reason} (REQ-STARTUP-121)`, 'warn');
      successorWait.failed(reason);
    },
    // REQ-STARTUP-161/121: the record passes only while a restart this instance started is waiting for its successor;
    // any other announcement is refused and leaves the record as it is. Not matched on the pid the restart spawned:
    // the portable's launcher (ADR-0054) stands between that process and the one that announces itself.
    acceptSuccessor: () => successorWait.accepting(),
  };
  const claim = successorOf === null
    ? await claimInstance(claimDeps, argvWorkspace ? { workspace: argvWorkspace } : {})
    : await inheritInstance(claimDeps, successorOf);

  if (claim.outcome === 'handed-over') {
    // REQ-STARTUP-162: show nothing, write nothing, end.
    app.exit(0);
    return;
  }
  if (claim.outcome === 'refused') {
    // An ordinary launch refused is the bounded end of PD-STARTUP-009's resolution of REQ-STARTUP-164: three claim attempts
    // lost, the last after a final reclaim, or no directory could hold the endpoint. A successor refused ends quietly and
    // starts no rival: the running instance keeps its record and its window, which is REQ-STARTUP-121's failure branch.
    log(`launch refused: ${claim.reason}`, 'error');
    app.exit(successorOf === null ? 2 : 0);
    return;
  }
  log(successorOf === null
    ? `instance claimed (pid ${process.pid}, host ${machineId})`
    : `instance record inherited from the predecessor at ${successorOf} (pid ${process.pid}, host ${machineId}; REQ-STARTUP-121)`);
  if (claim.reclaimedFrom !== undefined) {
    // PD-STARTUP-009: the final reclaim. Said at `warn`, because a holder that was live is a process that may still be running
    // beside this one — the brief second process REQ-STARTUP-164 admits, held apart by the session locks.
    const from = claim.reclaimedFrom.record;
    const named = from === undefined
      ? 'a record that could not be read'
      : `the record of pid ${from.pid} on ${from.host}${from.host === machineId ? (claim.reclaimedFrom.live ? ', which was running and answered neither hand-over within the interval' : ', whose process had ended') : ', which is another machine and could not be reached'}`;
    log(`instance claimed after the final reclaim: ${named}; this launch is the instance on its third claim attempt (PD-STARTUP-009, REQ-STARTUP-164)`, 'warn');
  }
  // A value the variable does not accept is said once, here: after the claim, so a handed-over launch still writes nothing.
  if (appLogLevel.warning !== null) log(appLogLevel.warning, 'warn');
  app.on('will-quit', () => { void claim.close(); });
  /*
   * REQ-STARTUP-165 (c): a portable run that could make no preparation is reported, and this is where main learns of it.
   * ADR-0054 ("How the application learns of it"): the stub records the outcome in the marker of the tree it placed, and
   * "the application reads it relative to its own image" — `process.execPath`, the executable the launch runs, sits in that
   * tree. ADR-0055 phase −1: read "during the pre-window phase, where it is one read of a file the fast path has already
   * touched", and the finding is held "until after the show" (the post-show activation below). Every launch without a
   * run-scoped marker beside its image — a source tree, an installed build, a portable run from its preparation — finds
   * nothing here and stays silent (REQ-STARTUP-150).
   */
  const preparationFinding = readPreparationFinding(process.execPath, (path) => readFileSync(path, 'utf8'));
  if (preparationFinding !== undefined) log(`launch preparation: none could be made (${preparationFinding.storage.kind === 'directory' ? preparationFinding.storage.path : preparationFinding.storage.kind}); the warning is held until a window is shown (REQ-STARTUP-165 (c))`, 'warn');

  const preferenceRoot = resolvePreferenceRoot();
  const preferences = new PreferenceStore(preferenceRoot);
  adoptLanguage(preferences.read('interface/language')); // PD-SHELL-024: before main raises or draws anything
  const onboarding = createOnboarding({
    readState: () => preferences.read('onboarding/state'),
    writeState: (state) => preferences.write('onboarding/state', state),
    log: (m) => log(m),
  });
  /*
   * Whether this launch is a capture. A packaged build still answers it (the packaged probe, `capture/probe.ts`), so it decides
   * nothing scriptable on its own: every seam main reads beside it — the dialogs' answers, the choosers' paths, the theme, the
   * scale — is read behind `__ROTARIS_SEAMS__` on the same line, which a packaged build compiles out with its variable's name
   * (docs/archive/defects/a-packaged-build-keeps-capture-seams-that-answer-mains-dialogs.md; `capture/seam-reads.test.ts`).
   */
  const capturing = Boolean(process.env['ROTARIS_CAPTURE_PNG']);
  /*
   * Verification seam: the approval dialog answered with a real click or Escape (`capture/approval-answers.ts`). Read behind
   * the build-time flag, so a packaged build compiles the reads out; behind `capturing` alone it shipped
   * (docs/archive/defects/the-approval-dialogs-scripted-answer-survives-a-packaged-build.md).
   */
  const scriptedApprovals = __ROTARIS_SEAMS__ && capturing ? approvalAnswerer(process.env['ROTARIS_CAPTURE_APPROVAL']) : null;
  const scriptedApprovalMs = __ROTARIS_SEAMS__ ? Number(process.env['ROTARIS_CAPTURE_APPROVAL_MS'] ?? 700) : 700;
  const scriptedDialogPng = __ROTARIS_SEAMS__ ? process.env['ROTARIS_CAPTURE_DIALOG_PNG'] : undefined;
  for (const problem of scriptedApprovals?.problems ?? []) log(`capture: approval answers: ${problem}`, 'warn');
  const capturedTheme = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_THEME'] : undefined;
  if (capturedTheme) preferences.writeThemeSync(capturedTheme);
  let currentTheme: Theme = resolveTheme(capturedTheme ?? preferences.read('appearance/theme'));
  const themeBackground = () => srgbToHex(oklchToSrgb(parseOklch(currentTheme.tokens.color['--rt-bg']!)));
  nativeTheme.themeSource = currentTheme.dark ? 'dark' : 'light';
  log(`preference root ${preferenceRoot}; theme ${currentTheme.name} (${currentTheme.dark ? 'dark' : 'light'})`);
  const captureScale = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_SCALE'] : undefined;
  if (captureScale) app.commandLine.appendSwitch('force-device-scale-factor', captureScale);

  await app.whenReady();
  removeApplicationMenu(Menu);

  // ADR-0029/0030: the credential store and the provider service live HERE, in main; the run host is leased bearers.
  const lockDeps = { pid: process.pid, startedAt: toIsoUtc(clocks.wall.instant()), timers: clocks.timers, monotonic: clocks.monotonic };
  const random = () => Math.random().toString(36).slice(2, 10);
  // REQ-PROVIDER-016's one protection path, shared by the credential store and PD-CONFIG-010's dictation credential.
  const protector = createProtector({ scratchDir: dirs.data });
  const credentials = new CredentialStore({ dir: layout.tokens, protector, lock: lockDeps, random, warn: (m) => log(`credential store: ${m}`, 'warn'), info: (m) => log(`credential store: ${m}`) });
  const dictationCredential: DictationCredentialDeps = { dir: layout.dictation, protector, warn: (m) => log(`dictation credential: ${m}`, 'warn') };
  const projectSettings = new ProjectSettingsStore({ path: join(dirs.config, PROJECT_SETTINGS_FILE), lock: lockDeps, timers: clocks.timers, warn: (m) => log(`project settings: ${m}`, 'warn') });
  /** PD-PROVIDER-002 / PD-PROVIDER-003: the Claude Code tool the user installed, as main asks about it. */
  // A driven launch is a check of the interface, never a reason to contact a model on the user's subscription.
  const claudeCode = claudeCodeTool({ cwd: dirs.data, readWindows: !(__ROTARIS_SEAMS__ && Boolean(process.env['ROTARIS_DRIVER'])) });
  const claudeCodeInstalled = (): boolean => claudeCode.installed();
  const cloudServer = new CloudServerStore({ path: join(dirs.config, CLOUD_SERVER_FILE), timers: clocks.timers, warn: (m) => log(`providers: ${m}`, 'warn') });
  const providers = new ProviderService({ credentials, settings: projectSettings, cloudServer, env: process.env, wall: clocks.wall, timers: clocks.timers, localTool: { installed: claudeCodeInstalled, state: () => claudeCode.state(), models: (known) => claudeCode.models(known) }, log: (m) => log(`providers: ${m}`), warn: (m) => log(`providers: ${m}`, 'warn') });

  /**
   * REQ-NOTIFY-076 as the two recovery surfaces act on it: a key-based provider gets its key field; a device-code or browser
   * provider, and the tool installed on the machine, start their own flow in place — the surface sends the authentication
   * window's own `provider.authenticate` and shows the prompt main holds — and are then confirmed.
   */
  const recoveryMethodOf = (id: string): { readonly method: 'api-key' | 'interactive' | 'unavailable' | 'configuration'; readonly message: string } => providers.reauthentication(id);

  // ADR-0002: one run host for the application's lifetime; one workspace service per open workspace.
  // REQ-MCP-033 / OQ-82: the run host builds the reserved token's launch of this executable, and that launch carries the
  // sandbox switch THIS process was started with (`--no-sandbox`, as root on Linux). A utility process's argv is what it
  // is forked with, not the parent's, so the switch is handed over here; the run host reads it back from its own argv.
  const runHostChild = utilityProcess.fork(join(__dirname, 'run-host.js'), [...inheritedChromiumSwitches(process.argv)], { serviceName: RUN_HOST_SERVICE_NAME });
  const runHostForkedAt = clocks.monotonic.now();
  // PD-MONITOR-002 (live-run finding L13): main's own end of the run host is recorded, so Electron's `killed` is not a loss.
  const runHostEndable = endedByMain.endable(RUN_HOST_SERVICE_NAME, runHostChild);
  // Watched from the fork so the quit can race its `shutdown` against it and never miss the event (`exit.ts`).
  const runHostExit = watchChildExit(runHostChild);
  const runHost = new ProcessLink<RunHostRequest>(portOf(runHostChild), clocks.timers, { boundary: 'run host', warn: (m) => { log(m, 'warn'); } }); // OQ-485: a refused message leaves one warning line
  // ADR-0030: the run host's one ask — the bearers for the providers a run names. Never logged.
  // ADR-0039 / ADR-0002 c.4: the run host's three checkpoint asks are relayed to the workspace service of that root and answered back.
  runHost.onAsk(async (a) => {
    // Part U: `checkpoint.deleteNamespace` is the delete's ref cleanup (REQ-SESSION-166 step 2), relayed like the other three.
    if (a.kind === 'checkpoint.capture' || a.kind === 'checkpoint.refs' || a.kind === 'checkpoint.prune' || a.kind === 'checkpoint.deleteNamespace' || a.kind === 'improvements.command') {
      const svc = services.get(canonicalPath(a.workspaceRoot));
      if (!svc) return { kind: 'refused', code: 'workspace.none', headline: `no workspace service is running for ${a.workspaceRoot}` };
      return svc.link.request(a, millis(a.kind === 'checkpoint.capture' ? 320_000 : 60_000));
    }
    /*
     * PD-CONFIG-014 clause 2: the `configure` tool's write. The run host never writes a configuration file, so main relays
     * it to the workspace service of that root — the one writer — and announces the reloaded snapshot as a Settings write
     * is announced (`config:changed`), so the screen shows the new value without a restart (clause 5).
     */
    if (a.kind === 'config.agentWrite') {
      const root = canonicalPath(a.workspaceRoot);
      const svc = services.get(root);
      if (!svc) return { kind: 'refused', code: 'workspace.none', headline: `no workspace service is running for ${a.workspaceRoot}` };
      const r = await svc.link.request({ ...a, workspaceRoot: root }, millis(30_000));
      if (r.kind === 'config.agentWritten') {
        void configAnnouncer(mainWindows, services, configFatal)(root, r.snapshot);
        log(`configuration key ${a.key} written by an agent for ${root}`);
      }
      return r;
    }
    // PD-WORKSPACE-012 clause 2: the `switch_workspace` tool's request. Main checks the folder and holds the switch for the run's end.
    if (a.kind === 'workspace.agentSwitch') return agentWorkspaceSwitch.held(a);
    // PD-GIT-004 clause 2: `enter_worktree` / `exit_worktree`. Main makes or checks the tree and holds the move for the run's end.
    if (a.kind === 'worktree.agentEnter' || a.kind === 'worktree.agentExit') return agentWorktree.held(a);
    // PD-ORCH-025 clause 2: `start_session`. Main starts the separate session through the one start coordinator.
    if (a.kind === 'session.agentStart') return agentSessions.started(a);
    if (a.kind !== 'credentials.lease') return { kind: 'refused', code: 'ask.unhandled', headline: `main does not answer ${a.kind} from the run host` };
    // REQ-PROVIDER-067: a credential within the refresh margin is renewed here, before its bearer is handed over.
    const { bearers, headers, renewable, report } = await providers.lease(a.providerIds);
    /**
     * REQ-PROVIDER-068: the lease's report is the run host's to write — `LeaseReportLog` (`run-host/launch.ts`) says
     * the opening report whole per workspace root, then only what changed. Main wrote its own "credentials leased: …"
     * beside it, so every lease reached the application log twice (PD-MONITOR-002, live-run finding a71-9).
     */
    return { kind: 'credentials.leased', bearers, headers, renewable, report: { authenticated: [...report.authenticated], renewed: [...report.renewed], unresolved: { ...report.unresolved } } };
  });
  // PD-MONITOR-002: 0 is an orderly end — main's own `shutdown` (`dispatch.ts`), or Electron tearing the process down at
  // quit, which also reports 0 (measured on a scratch Electron 44.1.1 app: `app.quit()`, `app.exit(0)` and
  // `utilityProcess.kill()` all report 0; an uncaught throw, `process.exit(3)`, SIGABRT, SIGKILL, SIGSEGV and SIGTERM
  // reported 1, 3, 6, 9, 11 and 15). Any other status is the process lost, and an `error`; 70 is the run host's own
  // last-resort handler, whose stack is its line before (R-091, `childExitReading`). A run host still running when
  // its `shutdown` bound elapses at quit is said on the quit path (`window-all-closed`, below).
  // OQ-462 (ruled 2026-11-01): a run host main did not end, while the application is not quitting, is raised as one error
  // notice ("did not start" for a missed `hello`, else "stopped"), and every request to it from then on is refused at once
  // (`child-supervision.ts`). It is never forked again (ADR-0002 consequence 1).
  let runHostPid: number | undefined;
  runHostChild.once('spawn', () => { runHostPid = runHostChild.pid; });
  runHostChild.on('exit', (code) => {
    const r = childExitReading(code);
    log(`run host exited (${code}), ${r.reading}; NOT re-forked — every in-flight run is lost and settles through stale detection (ADR-0002)`, r.level);
    const how = childLoss.exited(RUN_HOST_SERVICE_NAME, { process: 'run-host' }, { code, pid: runHostPid });
    runHost.end(runHostGoneRefusal(how ?? 'stopped'));
  });
  // PD-MONITOR-002: the run host's level, under the same threshold as main's own — its MCP children's stderr is `debug`.
  // Registered at the fork (R-091), so a line it writes before the handshake — its last-resort handler's among them — is kept.
  runHost.onEvent((e) => { if (e.kind === 'log') logAt(e.level, 'run host', e.message); });
  // A session lock ends with the application that held it: main is gone only after the run host (`endBeforeMain`).
  // An immediate exit asked nothing of the run host, so it is ended at once; the orderly quit below gives it the grace
  // its answered `shutdown` needs (a 0 ms timer) before ending it. Either way the next launch finds its pid dead.
  const runHostStillRunning = (): void => { log(`quit: the run host (pid ${runHostChild.pid ?? '?'}) was still running ${RUN_HOST_END_BOUND_MS} ms after it was ended; a session it held is refused to the next launch until it exits`, 'error'); };
  endRunHost = () => endBeforeMain(runHostEndable, runHostExit, clocks.timers, { graceMs: 0, boundMs: RUN_HOST_END_BOUND_MS }, runHostStillRunning);
  /*
   * PD-PROVIDER-001: the handshake hands the run host the shared-quota caps the provider catalogue declares.
   * OQ-473 (ruled 2026-11-04, R-072; revising OQ-462 (2)'s 5 s): the `hello` is asked HERE, at the fork, before main awaits
   * anything else, so its request deadline — RUN_HOST_READY_BOUND_MS, 20 s — is the bound counted from the run host's start;
   * and it is NOT awaited before the first main window (REQ-STARTUP-155: the paint budget is not spent on a child's answer).
   * The notice store and `MainWindows` are built while the run host starts, and every run-host request made before the
   * `hello` settles — `session.list`, `presenter.register`, `hooks.summary`, a submit — is held on it
   * (`ProcessLink.holdUntil`). A run host that misses it is ended through `endBeforeMain` and its link ended, so each held
   * request and every later one is refused `runHost.notStarted` at once, and its exit raises "The run host did not start"
   * (OQ-462 (1)). It is never forked again (ADR-0002 consequence 1, OQ-462 (4)). Until 2026-11-03 the miss rejected out of
   * `main()` (`docs/archive/defects/a-launch-whose-run-host-misses-the-hello-bound-ends-on-an-unhandled-main-rejection.md`);
   * until OQ-473 main awaited the `hello` here before it built anything, so a slow run host delayed the first paint.
   */
  const runHostReady = readyAtFork(runHost, { kind: 'hello', sharedQuotaCaps: sharedQuotaCaps() }, RUN_HOST_READY_BOUND_MS, async (cause) => {
    childLoss.missedReady(RUN_HOST_SERVICE_NAME, RUN_HOST_READY_BOUND_MS);
    log(`run host did not answer its hello within ${RUN_HOST_READY_BOUND_MS} ms (${cause}); main ends it, and no run can start until the application is restarted (OQ-462, OQ-473)`, 'error');
    runHost.end(runHostGoneRefusal('did-not-start'));
    await endBeforeMain(runHostChild, runHostExit, clocks.timers, { graceMs: 0, boundMs: RUN_HOST_END_BOUND_MS }, runHostStillRunning);
  });
  // Main's own line about the handshake: named `run host hello:` so it cannot be read as a line the run host forwarded,
  // which the log writes as `run host: …` (PD-MONITOR-002's source column). OQ-473: it carries the latency from the fork,
  // which the proofs read — a reading for the log only; the bound is the request's own deadline.
  /** OQ-473: whether the run host's `hello` has settled, read by the first window's show line below. */
  let runHostReadySettled = false;
  void runHostReady.then((hello) => {
    runHostReadySettled = true;
    if (hello !== null) log(`run host hello: ${JSON.stringify(hello)} (${Math.round(clocks.monotonic.now() - runHostForkedAt)} ms after the fork, bound ${RUN_HOST_READY_BOUND_MS} ms; OQ-473)`);
  });
  /** OQ-473 (3): the first main window's show is said once, with its time from the run host's fork — the paint the `hello` no longer delays. */
  let firstShowSaid = false;

  const services = new Map<string, { child: UtilityProcess; link: ProcessLink<WorkspaceServiceRequest>; exit: ChildExit }>();
  /**
   * REQ-SESSION-202 / OQ-266: each workspace whose store the last open refused rather than create over, by canonical root, with
   * the error notice it was raised as — withdrawn once an open succeeds (OQ-281: the restore or the new store resolved it).
   * REQ-SESSION-197: and each whose identifier the open could not read, or whose path is not a folder, withdrawn the same way
   * once that is put right — or as another condition replaces it (`holdOpenRefusal`).
   */
  const storeRefusals = new Map<string, HeldOpenRefusal>();
  let cancelImprovementWorkspace = (_workspaceRoot: string): void => undefined;
  /**
   * Step A1 of the window builder (ADR-0048's registry over main windows; ADR-0055 consequences 5 and 6).
   *
   * What belongs to ONE MAIN WINDOW rather than to the application, gathered into a record so that the
   * application-wide services around it — the notice store, the workspace open, the board's run coordinator —
   * read a window's state through a holder instead of through a variable that assumes there is only ever one.
   * The capacity is still exactly one and nothing here changes behaviour; lifting it is A3's job, and the
   * reason it is worth a step of its own is that `REQ-SHELL-017` needs two of these alive at once.
   */
  /**
   * A2 — the registry, and ADR-0055 consequence 5's ordering. Keyed by the window's `webContents` id, which is
   * what every message from a renderer carries, so "which window asked this" is a lookup rather than a guess.
   * `order` is most-recently-focused first and is maintained on FOCUS rather than on creation, because
   * `REQ-STARTUP-162` needs "the main window that most recently held keyboard focus, falling back to the one
   * built first" and that ordering "must survive a workspace switch in which two main windows are briefly
   * alive at once". Persona and terminal windows are deliberately absent: they are not main windows.
   *
   * The capacity is still one until A3. What this step buys is that nothing below asks "the main window" any
   * more — it asks for the ACTIVE one or for the SENDER's one, and those two questions have different answers
   * the moment there are two.
   */
  let mainWindows!: MainWindows<BrowserWindow, PersonaWindows, TerminalWindows, ApprovalPayload, ApprovalDialogState>;
  // PD-WORKSPACE-012: built below, once the start coordinator it starts the new workspace's session through exists.
  let agentWorkspaceSwitch!: AgentWorkspaceSwitch;
  let agentWorktree!: AgentWorktree;
  let agentSessions!: AgentSessions;
  /**
   * ADR-0037 Tier B / REQ-CONFIG-262 with REQ-SHELL-020: which main window's Settings screen owns a workspace's live
   * state, and when the run host must be told it holds none (`live-state.ts` states the whole rule). Declared
   * here rather than beside the command table because `MainWindows` reports a window's document going into it.
   */
  const liveState = createLiveStateArbiter({
    log: (m, level) => log(m, level),
    send: (workspaceRoot, state) => runHost.request({ kind: 'config.liveState', workspaceRoot, state }, millis(5_000)).then((r) => (r.kind === 'ack' ? { ok: true as const } : refusal(r, t('main.index.theLiveSettingsCouldNotBe'))), (cause: unknown) => ({ ok: false as const, code: 'run-host.unreachable', headline: t('main.index.theLiveSettingsCouldNotBe'), detail: cause instanceof Error ? cause.message : String(cause) })),
  });
  /** Each open main window's close guard, by its `webContents` id (`guardClose`, `main-windows.ts`). */
  const closeGuards = new Map<number, CloseGuard>();
  /** PD-ORCH-005 clause 9: whether the application is quitting (`QuitState`), over the main windows as they are now. */
  const quitting = (): boolean => quit.quitting(mainWindows.ordered().map((m) => ({ wcId: m.wcId, destroyed: m.win.isDestroyed() })));
  /** The window a message came from, when that sender is a main window at all (a dialog or a persona window is not). */
  const windowFor = (senderId: number): MainWindowState | undefined => mainWindows?.forSender(senderId);
  /**
   * REQ-STARTUP-162's ordering: most recently focused, else the one built first. Every application-wide service
   * that has to name *a* window — the notice store's focused session, the provider bootstrap, a notice's recovery
   * action — reads this one rather than a variable that assumed there was only ever one window to read.
   */
  const activeWindow = (): MainWindowState | undefined => mainWindows?.active();
  /**
   * The live main windows in REQ-STARTUP-162's order — most recently focused first, then the rest as built.
   * The driver seam reads this to address a window by index (A4); nothing in the product depends on it.
   */
  const orderedMainWindows = (): readonly MainWindowState[] => mainWindows?.ordered() ?? [];
  /**
   * REQ-TRACE-312's per-workspace fold key reads the active window's workspace, and the literal fallback key
   * when there is none — which is why it is a function and not a value: the answer changes with the window.
   */
  const foldsWorkspace = (): string | undefined => {
    const w = activeWindow();
    return w === undefined || w.workspace === '(no workspace)' ? undefined : w.workspace;
  };
  // The window paints BEFORE the workspace opens (REQ-STARTUP-156's first paint comes first), so a view's start-time
  // read — the Overview's session list and repository read (REQ-GIT-102: "beginning after the window has first been
  // drawn") — arrives while no workspace is open yet. Found on the Overview's first execution (ADR-0055 note): those
  // reads wait, bounded, for the open in flight instead of being refused with "no workspace".
  const openWorkspace = async (root: string, owner: MainWindowState): Promise<{ workspaceId: string; storeFile: string } | undefined> => {
    return mainWindows.open(owner.wcId, root);
  };
  const openWorkspaceInner = async (root: string): Promise<{ workspaceId: string; storeFile: string } | undefined> => {
    const key = canonicalPath(root);
    let svc = services.get(key);
    if (!svc) {
      const child = utilityProcess.fork(join(__dirname, 'workspace-service.js'), [], { serviceName: `rotaris-workspace:${key}` });
      svc = { child, link: new ProcessLink<WorkspaceServiceRequest>(portOf(child), clocks.timers, { boundary: `workspace service for ${key}`, warn: (m) => { log(m, 'warn'); } }) /* OQ-485 */, exit: watchChildExit(child) };
      services.set(key, svc);
      // PD-MONITOR-002: 0 is an orderly end — main's own `shutdown`, or Electron tearing the service down at quit (see the
      // run host's exit above); any other status is the service lost, and an `error`. OQ-462 (1): a service main did not
      // end, while the application is not quitting, is raised as one error notice naming its workspace — unless it was
      // ended for a missed `hello`, which its pending open reports instead (2). It is forked again at the next open (4).
      const serviceName = `rotaris-workspace:${key}`;
      const own = svc;
      let servicePid: number | undefined;
      child.once('spawn', () => { servicePid = child.pid; });
      child.on('exit', (code) => {
        const r = childExitReading(code);
        log(`workspace service for ${key} exited (${code}), ${r.reading}`, r.level);
        own.link.end(workspaceServiceGoneRefusal(key));
        childLoss.exited(serviceName, { process: 'workspace-service', workspace: key }, { code, pid: servicePid }, !childLoss.didNotStart(serviceName));
        // The entry is this child's only while no later open has forked another for the same workspace.
        if (services.get(key) === own) services.delete(key);
        cancelImprovementWorkspace(key);
      });
      // The service's log lines reach main's log too (Part P: the checkpoint capture, preview and restore lines the proof reads),
      // at the level the service gave them and under the same threshold as main's own (PD-MONITOR-002).
      svc.link.onEvent((e) => { if (e.kind === 'log') logAt(e.level, 'workspace service', e.message); });
      // PD-TRACE-002 clause 10: the service's watcher read the board again; every window hears the generation on channel 10,
      // exactly as it hears one a command moved (REQ-TRACE-334). The workspace named is the canonical one this instance opened.
      svc.link.onEvent((e) => {
        if (e.kind !== 'requirements.changed') return;
        // REQ-ADOPT-026 (R-123): a survey's progress report travels on channel 10's own `progress` field, at an unchanged generation.
        const payload = { v: CONTRACT_SCHEMA_VERSION, workspace: key, generation: e.generation, affected: null, ...(e.progress === undefined ? {} : { progress: e.progress }) };
        for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send(CHANNEL.requirementsChanged, payload);
      });
      // ADR-0002 c.7 / ADR-0058: the service's narrow requests back to main are forwarded to the run host, bounded.
      svc.link.onAsk((a) => {
        switch (a.kind) {
          case 'runHost.refuseRuns': return runHost.request({ kind: 'workspace.refuseRuns', workspaceId: a.workspaceId, leaseMs: a.leaseMs }, millis(5_000));
          case 'runHost.renewLease': return runHost.request({ kind: 'workspace.renewLease', workspaceId: a.workspaceId, leaseMs: a.leaseMs }, millis(5_000));
          case 'runHost.closeStore': return runHost.request({ kind: 'workspace.closeStore', workspaceId: a.workspaceId }, millis(5_000));
          case 'runHost.release': return runHost.request({ kind: 'workspace.release', workspaceId: a.workspaceId }, millis(5_000));
          case 'runHost.reopen': return runHost.request({ kind: 'workspace.release', workspaceId: a.workspaceId }, millis(5_000));
          // Domain 22 (PD-TRACE-001), REQ-ADOPT-012: the adoption run's one interpretation, on the host where the model resolves.
          // The service's root is replaced with the canonical one this instance opened it under, as the relay does for a command.
          case 'adoption.interpret': return runHost.request({ kind: 'adoption.interpret', workspaceRoot: key, detection: a.detection }, millis(195_000));
          // PD-TRACE-002 clause 3: one step of the survey, on the host where the model resolves; the root is the canonical one, as above.
          case 'survey.step': return runHost.request({ kind: 'survey.step', workspaceRoot: key, messages: a.messages }, millis(195_000));
          // Named so that a kind added to the ask union is routed or refused on purpose (R-091): main routes none of these from a workspace service.
          case 'checkpoint.capture': case 'checkpoint.refs': case 'checkpoint.prune': case 'checkpoint.deleteNamespace': case 'improvements.command': case 'credentials.lease': case 'config.agentWrite': case 'workspace.agentSwitch': case 'worktree.agentEnter': case 'worktree.agentExit': case 'session.agentStart':
          default: return Promise.resolve({ kind: 'refused', code: 'ask.unhandled', headline: `main does not answer ${a.kind} from a workspace service` } as ProcessReply);
        }
      });
      // OQ-462 (2): the service's first answer is bounded as the run host's is (20 s since OQ-473, asked here at its fork with
      // nothing awaited between); one that misses it is ended through
      // `endBeforeMain`, and this open is refused on its own surface (REQ-SHELL-112's transient), with no notice besides.
      const ready = await boundedReady(() => own.link.request({ kind: 'hello' }, WORKSPACE_SERVICE_READY_BOUND_MS), async (cause) => {
        childLoss.missedReady(serviceName, WORKSPACE_SERVICE_READY_BOUND_MS);
        log(`workspace service for ${key} did not answer its hello within ${WORKSPACE_SERVICE_READY_BOUND_MS} ms (${cause}); main ends it and refuses the open (OQ-462)`, 'error');
        if (services.get(key) === own) services.delete(key);
        own.link.end(workspaceServiceGoneRefusal(key));
        await endBeforeMain(child, own.exit, clocks.timers, { graceMs: 0, boundMs: RUN_HOST_END_BOUND_MS }, () => { log(`the workspace service for ${key} (pid ${servicePid ?? '?'}) was still running ${RUN_HOST_END_BOUND_MS} ms after main ended it`, 'error'); });
      });
      if (ready === null) {
        notices.acknowledge('fail', t('main.index.theProjectCouldNotBeOpened'), t('main.index.itsWorkspaceServiceDidNotStart', { workspaceServiceReadyBoundMs: WORKSPACE_SERVICE_READY_BOUND_MS / 1000 }));
        return undefined;
      }
    }
    const opened = await svc.link.request({ kind: 'workspace.open', workspaceRoot: key }, millis(10_000));
    if (opened.kind !== 'workspace.opened') {
      log(`workspace.open refused: ${JSON.stringify(opened)}`);
      // REQ-SESSION-202 / W-31, OQ-266: a store the open refused rather than create over is reported as what was found, and
      // the listing answers with the same condition instead of an empty list or "open a workspace" (`storeRefusals`).
      // REQ-SESSION-197: so is an identifier present but unreadable, which is never minted over, and a path that is not a
      // folder (`WORKSPACE_REFUSALS`). OQ-281: a store-missing notice opens Settings at Project, where the place is resolved;
      // its id is kept to withdraw it, here when another condition replaces it and below when an open succeeds.
      const raised = holdOpenRefusal(key, opened, storeRefusals, (n) => notices.report({ severity: n.severity, title: n.headline, project: key, condition: true, ...(n.detail === undefined ? {} : { detail: n.detail }), ...(n.action === undefined ? {} : { action: n.action }) })
        .then((r) => r.id).catch(() => null), (id) => notices.resolve(id));
      if (raised) log(`notice: ${raised.headline}`);
      return undefined;
    }
    // OQ-281: an open that succeeds resolves a held refusal — it is cleared, and its error notice reads `Resolved`
    // (PD-NOTIFY-002 clause 7).
    const resolved = storeRefusals.get(key);
    storeRefusals.delete(key);
    if (resolved) void resolved.noticeId.then((id) => { if (id !== null) { log(`store: the open of ${key} succeeded; the refusal "${resolved.held.headline}" is cleared and its notice #${id} resolved (OQ-281)`); return notices.resolve(id); } return undefined; }).catch(() => undefined);
    // OQ-266: a restore cut between its renames was reversed by this open, before anything was created; said once.
    if (opened.cutRestore) {
      const n = cutRestoreNotice(opened.cutRestore);
      raiseNotice(n.severity, n.headline, n.detail, undefined, undefined, key);
    }
    // W-18: the run host is HANDED the resolved path; it never reads the identifier file. A reply missed within the bound is a
    // warning and an unacknowledged hand-off, never a rejection out of the launch (`workspace-handoff.ts`, OQ-386).
    const handOff = await handOffOpenedWorkspace({ request: (r, b) => runHost.request(r, b), log }, { kind: 'workspace.opened', workspaceId: opened.workspaceId, storeFile: opened.storeFile, workspaceRoot: key }, millis(5_000));
    log(`workspace ${key} → ${opened.workspaceId} (schema v${opened.schemaVersion}); run host: ${handOff.reply?.kind ?? 'no reply'}`);
    // Stage B, as the A2 note here promised: the window this open was performed FOR is passed in. Reading
    // `activeWindow()` instead would, with two windows open, write one project's workspace identifier onto the
    // other project's window — and every workspace-scoped command resolves its window through that field.
    // REQ-NOTIFY-224 / REQ-SHELL-016: the unreviewed-hooks notice is raised after the window exists, never a dialog by itself.
    if (handOff.acknowledged) {
      // REQ-WORKSPACE-141: initialization resolution takes the same slot as the hook-review notice — once
      // the window is interactive, never during its construction and never as a dialog opened unbidden.
      // REQ-WORKSPACE-013/102: this workspace's own automatic resolution, whichever window is focused when the slot comes.
      initialization.open(key, scopeFiles(resolveUserDirs().config, key).workspace.agents, opened.workspaceId);
      clocks.timers.after(millis(__ROTARIS_SEAMS__ && process.env['ROTARIS_CAPTURE_RESUME'] ? 1_800 : 800), () => {
        void initialization.resolve(key, true).catch((cause: unknown) => log(`initialization: resolve failed (${String(cause)})`));
        // REQ-TRACE-476/482: the queue resumes where it stopped — an automatic queue picks a candidate up at the open
        // with no person acting. The kick is for THIS workspace, whichever window is focused when the slot comes; the
        // claim's parse runs in the workspace service, and a `manual` one with nothing armed answers without it.
        // PD-ORCH-024: the project chat's ledger is read at the open, so the sessions it started are known to this process
        // again and what was left queued starts with no person acting — for THIS workspace, as the kick below is.
        void projectChat.opened(opened.workspaceId).catch((cause: unknown) => log(`project chat: the open of ${key} could not read its ledger (${String(cause)})`, 'warn'));
        void requirementsRuns.opened(key, opened.workspaceId).then((r) => { if (r.started.length + r.abandoned.length > 0) log(`requirements: the open of ${key} dispatched ${r.started.length} run(s), ${r.abandoned.length} abandoned`); }).catch((cause: unknown) => log(`requirements: the dispatch at the open of ${key} failed (${String(cause)})`));
        // OQ-279: "a workspace opens" is its configuration loading (REQ-CONFIG-478); a fatal load is said now, as a persistent
        // error notice naming the file, its scope and the key, not first at the refusal of the first prompt. It is published
        // after this slot's other notices, so it stands on top.
        const configRead = svc.link.request({ kind: 'config.read', workspaceRoot: key }, millis(10_000))
          .then((r) => (r.kind === 'config.snapshot' ? r.snapshot : null))
          .catch((cause: unknown) => { log(`config: the read at the open of ${key} failed (${String(cause)})`); return null; });
        // OQ-462 (3): a run host that is gone refuses at once; a refusal is no summary read, so it raises nothing more here
        // — no "no model provider" notice beside the loss notice.
        const hooksSummary = runHost.request({ kind: 'hooks.summary', workspaceId: opened.workspaceId }, millis(10_000)).then((r) => (r.kind === 'refused' ? null : r)).catch(() => null);
        void Promise.all([configRead, hooksSummary]).then(([snapshot, r]) => {
          // OQ-293: named for its project, REQ-HOOKS-101's sentence in the message row, built as the run's own is (`hooks-review-notice.ts`);
          // `key` is the canonical root the windows hold. Once per workspace and hook set, by the store's key (REQ-NOTIFY-224).
          if (r?.kind === 'hooks.summary' && r.summary.status === 'review') void notices.report(hooksReviewOpenReport(key, r.summary));
          else if (r !== null) {
            // REQ-WORKSPACE-152 (3): once the window is interactive, never as a dialog; the only run-time consequence is REQ-WORKSPACE-137's refusal.
            // The consequence is the notice's MESSAGE row (REQ-NOTIFY-037), never its copyable detail (REQ-NOTIFY-038): until
            // 2026-11-03 it rode as `detail`, so the first launch showed the title alone over a closed "Details" holding one
            // sentence and a Copy control, and that sentence named a second route ("Settings → Models") beside the one notice
            // action that starts the flow (the Overview audit of 2026-11-02, item 1, `docs/design/briefs/overview.md`).
            const authenticated = providers.list().filter((row) => row.authenticated).map((row) => row.id);
            log(`providers: ${authenticated.length} authenticated${authenticated.length > 0 ? ` (${authenticated.join(', ')})` : ''}`);
            // PD-WORKSPACE-010: while the first-launch setup is owed it stands in the notice's place and asks for the provider
            // itself; the notice is published when the setup ends with none authenticated (`onboarding.finish`).
            if (authenticated.length === 0 && onboarding.owed()) log('notice: the no-provider notice is held back while the first-launch setup is owed (PD-WORKSPACE-010)');
            else raiseNoProviderNotice();
          }
          if (snapshot !== null) void configFatal.observe(key, snapshot);
        }).catch(() => undefined);
      });
    }
    return { workspaceId: opened.workspaceId, storeFile: opened.storeFile };
  };

  // OQ-473: the run host's `hello` was awaited here, before the notice store and the first window; it is asked at the fork
  // (`runHostReady`, above) and no longer awaited by the launch.

  const relay = new UpdateRelay();
  // Verification only: the capture may wait for the first terminal result (ROTARIS_CAPTURE_WAIT=result).
  let resultSeen = false;
  /** The project a main window holds, as the bell keys it; null for the window holding none. */
  const projectOfWindow = (w: { readonly workspace: string }): string | null => (w.workspace === '(no workspace)' ? null : w.workspace);
  /** The project of the window whose command is being answered: a notice the command raises later, after an await, is that window's. */
  const commandProject = new AsyncLocalStorage<string | null>();
  const noticeWindows = createNoticeWindows({
    windows: () => (mainWindows?.ordered() ?? []).filter((w) => !w.win.isDestroyed()).map((w) => ({
      wcId: w.wcId, project: projectOfWindow(w),
      send: (channel, payload) => { relay.count(channel); w.win.webContents.send(channel, payload); },
    })),
    samePath,
  });
  /**
   * PD-NOTIFY-002, ADR-0049: the ONE notice store of this process (`main/notices.ts`) — the ordered list every bell shows its
   * part of. Which window is told what is `notice-windows.ts`'s. The two entry points are `notices.report` and
   * `notices.acknowledge`, which is ADR-0049 decision 5's single entry point.
   *
   * REQ-NOTIFY-028: an unscoped notice belongs to the run the main window follows, which is the session its renderer
   * last subscribed to.
   */
  /** Held until pressed or closed: a collected `Notification` never reports its press. */
  const shownNotifications = new Set<Notification>();
  // A capture or a driven launch is nobody's desk: it logs what it would have shown, and no proof speaks on the desktop it runs on.
  const desktopQuiet = capturing || (__ROTARIS_SEAMS__ && Boolean(process.env['ROTARIS_DRIVER']));
  const desktopNotifications = createDesktopNotifications({
    enabled: () => preferences.read('notifications/desktop'),
    attended: () => BrowserWindow.getFocusedWindow() !== null || activeWindow() === undefined,
    sessionName: async (project, sessionId) => {
      const workspaceId = orderedMainWindows().find((w) => samePath(w.workspace, project))?.workspaceId;
      if (workspaceId === undefined || workspaceId === null) return null;
      const r = await runHost.request({ kind: 'session.list', workspaceId }, millis(2_000));
      return r?.kind === 'session.list' ? r.sessions.find((s) => s.sessionId === sessionId)?.label ?? null : null;
    },
    show: ({ title, body }, pressed) => {
      if (desktopQuiet) { log(`desktop notification (not shown under verification): "${title}" — ${body}`); return; }
      if (!Notification.isSupported()) return;
      const notification = new Notification({ title, body });
      const done = (): void => { shownNotifications.delete(notification); };
      shownNotifications.add(notification);
      notification.on('click', () => { done(); pressed(); });
      notification.on('close', done);
      notification.on('failed', (_event, error) => { done(); log(`desktop notification "${title}" was not shown (${error})`, 'warn'); });
      notification.show();
    },
    open: async ({ project, sessionId }) => {
      if (project === null) { const active = activeWindow(); if (active) mainWindows.surface(active.wcId); return; }
      const reached = await mainWindows.reach(project);
      if (!reached.ok) { log(`desktop notification: ${project} could not be reached (${reached.outcome.ok ? 'no window' : reached.outcome.headline})`, 'warn'); return; }
      if (sessionId !== null) mainWindows.focusSession(reached.window.wcId, sessionId);
    },
    log,
  });
  const notices = createNoticeStore({
    publish: (change) => { noticeWindows.publish(change); },
    announce: (entry) => { void desktopNotifications.notice(entry); return noticeWindows.announce(entry); },
    pushAcknowledgement: (a) => relay.broadcast(CHANNEL.acknowledgementPublish, a),
    // REQ-NOTIFY-268: the entry goes to the session's timeline, which the run host owns (ADR-0002); main never writes it.
    record: async (entry) => {
      const workspaceId = activeWindow()?.workspaceId;
      if (workspaceId === null || workspaceId === undefined) return false;
      // REQ-SESSION-134: the entry's severity is the record's own column. The notice vocabulary of REQ-NOTIFY-023 is
      // not the timeline's (it carries `success`, which no timeline entry may), so it is mapped rather than passed
      // through; only `warning` and `error` notices are recorded at all (REQ-NOTIFY-268), and the map is total anyway.
      const severity = entry.severity === 'error' ? 'error' : entry.severity === 'warning' ? 'warning' : 'info';
      const r = await runHost.request({ kind: 'timeline.append', workspaceId, sessionId: entry.sessionId, name: 'notice', actor: 'system', message: entry.title, severity, metadata: { notice_id: entry.noticeId, severity: entry.severity, message: entry.message, detail: entry.detail } }, millis(5_000)).catch(() => null);
      return r?.kind === 'timeline.appended';
    },
    log,
    focusedSession: () => activeWindow()?.followedSessionId ?? null,
    projectOf: (sessionId) => {
      const showing = sessionId === '' ? undefined : mainWindows?.showingSession(sessionId, relay.subscribersOf(sessionId).map((sink) => sink.id));
      if (showing !== undefined) return projectOfWindow(showing);
      const asking = commandProject.getStore();
      if (asking !== undefined) return asking;
      const active = activeWindow();
      return active === undefined ? null : projectOfWindow(active);
    },
    now: () => toIsoUtc(clocks.wall.instant()),
    history: createNoticeHistory({ file: layout.notices, log }),
  });
  // OQ-462 (1): a child's loss is told through this store; one raised before it existed is published now. Since OQ-473 the
  // store no longer waits on the run host's `hello`, so a miss at its 20 s bound normally finds it attached.
  childLoss.attach((notice) => { void notices.report(notice); });
  /**
   * THE UPDATER (first-release-plan.md §4.6, ADR-0054; ruled into the first release by O-10) — `main/updater/`.
   * Classified once from the artifact the launch started from (REQ-STARTUP-106); its check runs from `MainWindows`'
   * post-show activation below, once per window shown (REQ-STARTUP-043/114); its two notice actions arrive as the
   * `update.install` and `update.restart` commands; the offer's dismissal reaches it through `notice.acknowledge`
   * before the clear (REQ-STARTUP-116/117). `updater/electron.ts` is the one file of it that touches Electron, the
   * network, the disk or a process; everything else is decided in its tests.
   */
  const updaterPorts = createUpdaterPorts(layout.updates);
  /*
   * VERIFICATION ONLY (`updater-proof`'s link-only stage, PD-STARTUP-014): with the driver listening and
   * `ROTARIS_UPDATE_AS_PACKAGED=1`, the classification reads this launch as packaged, so the real classifier decides it — on
   * Linux with no `APPIMAGE`, the Debian package's link-only case — and the proof counts the requests that leave. It moves
   * no endpoint (REQ-STARTUP-111); a packaged bundle compiles the branch out (`__ROTARIS_SEAMS__`).
   */
  const classifyAsPackaged = __ROTARIS_SEAMS__ && Boolean(process.env['ROTARIS_DRIVER']) && process.env['ROTARIS_UPDATE_AS_PACKAGED'] === '1';
  const classification = await classifyThisInstallation(launchArtifact, classifyAsPackaged);
  if (classifyAsPackaged) log(`driver: the update classification reads this launch as packaged (ROTARIS_UPDATE_AS_PACKAGED) → ${classification.updatable ? classification.flavour : classification.notifiable ? 'link-only' : 'not updatable'}`, 'warn');
  const updater = createUpdater({
    classification,
    runningVersion: productVersion(),
    network: updaterPorts.network, updates: updaterPorts.updates, files: updaterPorts.files, spawn: updaterPorts.spawn, handOffRecord: updaterPorts.handOffRecord,
    dismissedVersion: { read: () => preferences.read('updates/dismissedVersion'), write: (version) => preferences.write('updates/dismissedVersion', version) },
    notices,
    // UD-1 (REQ-STARTUP-169): the platform's report of the connection's cost; `unknown` is not metered (`updater/electron.ts`).
    connectionCost: readConnectionCost,
    // PD-SHELL-018, channel 17: the title-bar indicator's phase, to every window on the relay, before the notice changes.
    publishState: (state) => { relay.broadcast(CHANNEL.updateState, { v: CONTRACT_SCHEMA_VERSION, ...state }); void desktopNotifications.update(state); },
    log: (level, message) => log(message, level),
    /*
     * PD-STARTUP-014 / OQ-556: the link-only offer's page, already checked by the updater, in the default browser — bounded
     * as every opener is (`open-folder.ts`: an opener that cannot be launched may never answer, REQ-SHELL-040).
     */
    openPage: (url) => openBounded(url, (u) => shell.openExternal(u).then(() => ''), clocks.timers, 'the default browser'),
    timers: clocks.timers,
    wall: clocks.wall,
    /**
     * REQ-STARTUP-121: the successor is the updated installation itself, started with the sentinel and this instance's
     * hand-over endpoint (`successorArguments`). The promise settles when `onRecordPassed` fires — the record has been
     * rewritten with the successor's fields and the successor told — and fails when the process cannot be started, or
     * when it started and was accepted but the record could not be passed to it (`onRecordPassFailed`; `successor.ts`).
     * It has no timeout of its own (ADR-0055): a successor that never signals leaves this instance as it is.
     */
    startSuccessor: (target) => successorWait.start(() => updaterPorts.spawn.spawnDetached(target, successorArguments(claim.record.endpoint))),
    // The window closes only after the successor has started, and the installer's hand-off closes it after its delay
    // (REQ-STARTUP-119/121): every main window is destroyed and the ordinary quit path follows.
    closeWindows: () => { mainWindows.dispose(); },
    /*
     * REQ-STARTUP-046 at the update's own close (OQ-86, ruled 2026-10-06 by R-071): the updater asks at the click and again
     * immediately before the installer or the successor starts (`mustAskAtHandOff`), never after, since afterwards
     * declining could not keep the window. The run host's count is instance-wide, as every window closes; a count that
     * cannot be read is `null`, which the updater asks about. The box is `updateCloseBox`: returning the default, and
     * Escape or the box's close control returning (`cancelId`, REQ-SHELL-055).
     */
    activeRuns: async () => {
      const active = await runHost.request({ kind: 'runs.active', workspaceId: '' }, millis(5_000)).catch(() => null);
      return active?.kind === 'runs.count' ? active.count : null;
    },
    confirmClose: async (closeAsk) => {
      const opts = updateCloseBox(closeAsk);
      const parent = mainWindows.active()?.win;
      const answer = await askBox(parent === undefined || parent.isDestroyed() ? null : parent, opts);
      log(`update ${closeAsk.action}: active-run confirmation at the ${closeAsk.moment} (${closeAsk.activeRuns === null ? 'run count unknown' : `${closeAsk.activeRuns} active`}) → ${answer === 1 ? 'close anyway' : 'return to the window'} (REQ-STARTUP-046, OQ-86)`);
      return answer === 1;
    },
    /*
     * REQ-SHELL-119 guard (1), REQ-SHELL-124 (OQ-311, ruled 2026-10-14 under R-072): `Restart now` and the installer's
     * `Update now` / `Try again` are user-initiated closes, so every open main window's renderer is asked its
     * Save/Discard/Cancel in turn — the active window first, a clean window neither surfaced nor asked, a renderer that
     * cannot answer allowing (PD-SHELL-010) — at the click and again at the hand-off (`askUnsavedInTurn`).
     */
    confirmUnsaved: async ({ action, moment }) => {
      const guardTimers = { after: (delayMs: number, callback: () => void) => clocks.timers.after(millis(delayMs), callback) };
      const answers: string[] = [];
      const proceed = await askUnsavedInTurn(
        mainWindows.ordered().map((window) => {
          const warn = (m: string) => log(`main window ${window.wcId}: ${m}`, 'warn');
          return {
            wcId: window.wcId,
            isDestroyed: () => window.win.isDestroyed(),
            unsaved: () => askRendererGuard(window.win.webContents, { timers: guardTimers, warn }, RENDERER_UNSAVED_PROBE_SCRIPT).then((answer) => answer === true),
            focus: () => { mainWindows.surface(window.wcId); },
            ask: () => askRendererGuard(window.win.webContents, { timers: guardTimers, warn }),
          };
        }),
        mainWindows.active()?.wcId,
        (wcId: number, answer: UnsavedGuardAnswer) => { answers.push(`${wcId} ${answer}`); },
      );
      log(`update ${action}: unsaved-settings guard at the ${moment} (${answers.length === 0 ? 'no main window' : answers.join(', ')}) → ${proceed ? 'go on' : 'cancelled; nothing is started'} (REQ-SHELL-119 (1), REQ-SHELL-124, OQ-311)`);
      return proceed;
    },
    /*
     * REQ-SHELL-119 guard (2), REQ-NOTIFY-056 (OQ-361, ruled 2026-10-20 under R-072, point (a)): the same clicks close every
     * main window, so the whole instance is asked — at the click and again at the hand-off, after the unsaved-settings guard
     * and before the run box. While main records an integration running, "Integration in progress" is shown over the active
     * main window and nothing is started; a record that cannot be read declines with a `warn` line and no box. Main reads
     * `noWorktreeIntegration` until integration is built, so this asks and allows.
     */
    integrationAllows: async ({ action, moment }) => {
      const proceed = await integrationAllowsUpdate({
        running: noWorktreeIntegration,
        show: (box) => {
          const parent = mainWindows.active()?.win;
          return askBox(parent === undefined || parent.isDestroyed() ? null : parent, box);
        },
        log,
        warn: (m) => log(m, 'warn'),
      });
      log(`update ${action}: guard (2) at the ${moment} → ${proceed ? 'no worktree integration is running; go on' : 'declined; nothing is started'} (REQ-SHELL-119 (2), REQ-NOTIFY-056, OQ-361)`);
      return proceed;
    },
  });
  /**
   * Part X (REQ-LIBRARY-105): the library revision, and the ONE place it is broadcast from. `bump` takes a member of
   * REQ-LIBRARY-105's closed four, so a settings write has no way to reach it (`main/library.ts` explains why the
   * argument is a type and not a convention). Every live window is told, whichever view it is showing, because "a
   * change that arrives while the Library is off screen MUST be visible the next time the Library is shown".
   */
  const libraryRevision = createLibraryRevision((revision, change) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(CHANNEL.libraryChanged, { v: CONTRACT_SCHEMA_VERSION, revision });
    }
    log(`library change (${change}) → revision ${revision}`);
  });
  const improvementUndo = new Map<string, { artifactId: string; proposalId: string; previous: ProposalStatus; current: ProposalStatus; summary: string }>();
  const improvementRuns = new Map<string, { artifactId: string; workspaceRoot: string }>();
  const raiseNotice = (severity: NoticeSeverity, headline: string, detail?: string, recovery?: Recovery, sessionId?: string, project?: string | null) => {
    void notices.report({ severity, title: headline, ...(project === undefined ? {} : { project }), ...(detail === undefined ? {} : { detail }), ...(recovery === undefined || recovery.length === 0 ? {} : { action: recovery[0]! }), ...(sessionId === undefined ? {} : { sessionId }) });
  };
  /**
   * OQ-279 (ruled 2026-10-13 under R-072): a workspace whose configuration fails to load opens, and the report is raised as
   * a persistent error notice at the open rather than first at the refusal of the first prompt; a later clean load of that
   * workspace clears it (`config-fatal-notice.ts`).
   */
  const configFatal = new ConfigFatalNotices({
    report: (input) => notices.report(input),
    resolve: (id) => notices.resolve(id),
    action: recoveryFor('config.fatal')[0],
    log,
  });
  /**
   * REQ-SHELL-155 / REQ-SESSION-062, OQ-46 (accepted 2026-09-06): the repair is ANNOUNCED, and the failure it
   * reports is plural. ADR-0002 accepts the run-host crash as a consequence, and it stales one session per
   * in-flight run — so three or five sessions needing repair at once is the realistic shape, and five notices
   * saying the same thing about five ids is not a report of it.
   *
   * One repaired session keeps the singular title REQ-SHELL-155 fixes, word for word. A batch is announced
   * ONCE: how many were repaired, their ids in the detail, and a route to the surface the affected-session list
   * is reached from — Overview, whose "List sessions" control opens it (REQ-SHELL-023's first view). The route
   * is deliberately an existing member of REQ-NOTIFY-044's closed vocabulary rather than a new one; widening
   * that vocabulary is the escalation OQ-46's own entry says this answer becomes if it needs one, and it does
   * not need one. Every repaired session still gets its own timeline entry (REQ-SESSION-062): this is what the
   * user is shown, not what is recorded.
   */
  const announceRepairs = (repaired: readonly { readonly sessionId: string; readonly from: string; readonly reason: string }[]): void => {
    if (repaired.length === 0) return;
    if (repaired.length === 1) {
      const one = repaired[0]!;
      raiseNotice('warning', t('main.index.sessionMarkedInterrupted'), t('main.index.thisSessionWasStillMarkedBut', { from: one.from, reason: one.reason }));
      log(`notice: Session marked interrupted (${one.sessionId}: was '${one.from}', ${one.reason})`);
      return;
    }
    raiseNotice(
      'warning', t('main.index.sessionsMarkedInterrupted'),
      t('main.index.sessionsWereStillMarkedAsRunning', { n: repaired.length, repaired: repaired.map((r) => r.sessionId).join(', ') }),
      [{ label: t('main.index.openOverview'), action: { kind: 'open-view', view: 'overview' } }],
    );
    log(`notice: Sessions marked interrupted (${repaired.length}: ${repaired.map((r) => r.sessionId).join(', ')})`);
  };
  /** REQ-WORKSPACE-152 (3): the first-launch notice — persistent, informational, dismissible, gating nothing. */
  const noProviderHeadline = (): string => t('main.index.noModelProviderIsAuthenticatedYet');
  /** The entry this launch raised, whatever language it was raised in; one an earlier launch kept is known by its words. */
  let noProviderTitle = noProviderHeadline();
  /** REQ-WORKSPACE-152 (3): the persistent INFO notice, published only while no provider is authenticated. */
  const raiseNoProviderNotice = (): void => {
    if (providers.list().some((row) => row.authenticated)) return;
    const recovery = recoveryFor('providers.add');
    noProviderTitle = noProviderHeadline();
    void notices.report({ severity: 'info', title: noProviderTitle, key: 'providers.none', project: null, condition: true, message: NO_PROVIDER_MESSAGE, ...(recovery.length === 0 ? {} : { action: recovery[0]! }) });
    log('notice: No model provider is authenticated yet');
  };
  /** REQ-WORKSPACE-152 (3)'s second clause, the message row under that title; it agrees with the one action and names no other route. */
  const NO_PROVIDER_MESSAGE = t('main.index.runsCannotStartUntilAModel');
  /**
   * ADR-0019 / REQ-TOOLS-063: main owns the per-window DIALOG QUEUE and nothing else — it never decides.
   * One approval dialog open per window, oldest first by the payload's sequence, the next within 100 ms
   * of the previous closing; a request answered or cancelled elsewhere closes its dialog; an
   * undeliverable answer leaves the dialog open with the buttons disabled. Every dialog is a modal
   * BrowserWindow painting the one renderer bundle with role=approval (ADR-0048, ADR-0056) — never a
   * synchronous native dialog (ADR-0019's prohibition).
   */
  const dialogs = new Map<number, { requestId: string; win: BrowserWindow; answered: boolean }>();
  // REQ-ORCH-086 / REQ-SESSION-109: one pause window per session; its payload read by the window's own command.
  const pauseWindows = new Map<string, BrowserWindow>();
  const pausePayloads = new Map<number, PausePayload>();
  const presentPause = async (payload: PausePayload): Promise<void> => {
    const existing = pauseWindows.get(payload.sessionId);
    if (existing && !existing.isDestroyed()) { existing.focus(); return; }
    const parent = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !dialogs.has(w.webContents.id) && !pausePayloads.has(w.webContents.id) && !authRecoveryPayloads.has(w.webContents.id));
    if (!parent) { log('pause: no main window to present the dialog over'); return; }
    const dlg = new BrowserWindow({
      parent, modal: true, width: 560, height: 360, minWidth: 560, minHeight: 360, show: false, title: t('main.index.runPaused'), backgroundColor: themeBackground(),
      resizable: true, minimizable: false, maximizable: false,
      webPreferences: { ...secureWebPreferences(join(__dirname, '../preload/index.cjs')) },
    });
    const wc = dlg.webContents.id;
    pauseWindows.set(payload.sessionId, dlg);
    pausePayloads.set(wc, payload);
    dlg.setMenuBarVisibility(false);
    dlg.on('closed', () => { pausePayloads.delete(wc); if (pauseWindows.get(payload.sessionId) === dlg) pauseWindows.delete(payload.sessionId); });
    const answer = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_PAUSE_ANSWER'] : undefined;
    const query = { role: 'pause', ...(answer ? { answer } : {}) };
    try {
      if (process.env['ELECTRON_RENDERER_URL']) await dlg.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${new URLSearchParams(query).toString()}`);
      else await dlg.loadFile(join(__dirname, '../renderer/index.html'), { query });
      dlg.show();
      dlg.focus();
    } catch (cause) {
      log(`pause dialog could not be shown: ${String(cause)}`, 'warn');
    }
  };

  /**
   * REQ-NOTIFY-072..075, REQ-NOTIFY-079/080 (the 401 note's part C): the authentication recovery dialog — a modal window
   * 560 px wide over the main window following the session (ADR-0048: window-modal, as the pause and provider dialogs are),
   * its payload read by its own command. REQ-NOTIFY-079: at most one is open; opening one closes any other first.
   */
  let authRecoveryWindow: { readonly sessionId: string; readonly win: BrowserWindow } | null = null;
  const authRecoveryPayloads = new Map<number, AuthRecoveryPayload>();
  const closeAuthRecovery = (sessionId?: string): void => {
    const open = authRecoveryWindow;
    if (open === null || (sessionId !== undefined && open.sessionId !== sessionId)) return;
    authRecoveryWindow = null;
    if (!open.win.isDestroyed()) open.win.close();
  };
  const presentAuthRecovery = async (payload: AuthRecoveryPayload): Promise<void> => {
    closeAuthRecovery();
    const owner = ownerOf(payload.sessionId)?.win;
    const parent = owner && !owner.isDestroyed() ? owner : BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !dialogs.has(w.webContents.id) && !pausePayloads.has(w.webContents.id) && !authRecoveryPayloads.has(w.webContents.id));
    if (!parent) { log('authentication recovery: no main window to present the dialog over'); return; }
    const dlg = new BrowserWindow({
      parent, modal: true, width: AUTH_RECOVERY_DIALOG_WIDTH, height: 600, minWidth: AUTH_RECOVERY_DIALOG_WIDTH, maxWidth: AUTH_RECOVERY_DIALOG_WIDTH, minHeight: 420, show: false, title: t('main.index.authenticationFailed'), backgroundColor: themeBackground(),
      resizable: true, minimizable: false, maximizable: false, fullscreenable: false,
      webPreferences: { ...secureWebPreferences(join(__dirname, '../preload/index.cjs')) },
    });
    const wc = dlg.webContents.id;
    authRecoveryWindow = { sessionId: payload.sessionId, win: dlg };
    authRecoveryPayloads.set(wc, payload);
    dlg.setMenuBarVisibility(false);
    // A sign-in the dialog started in place ends with the dialog, as the authentication window's does.
    dlg.on('closed', () => { providerSignIns.get(wc)?.abort.abort(); authRecoveryPayloads.delete(wc); if (authRecoveryWindow?.win === dlg) authRecoveryWindow = null; });
    const query = { role: 'auth-recovery' };
    try {
      if (process.env['ELECTRON_RENDERER_URL']) await dlg.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${new URLSearchParams(query).toString()}`);
      else await dlg.loadFile(join(__dirname, '../renderer/index.html'), { query });
      if (dlg.isDestroyed()) return;
      dlg.show();
      dlg.focus();
    } catch (cause) {
      log(`authentication recovery: the dialog could not be shown: ${String(cause)}`, 'warn');
    }
  };
  const authRecovery = new AuthRecovery({
    request: async (req) => await runHost.request(req, millis(30_000)),
    providerName: (id) => providers.displayName(id),
    present: (payload) => { void presentAuthRecovery(payload); },
    close: (sessionId) => closeAuthRecovery(sessionId),
    log: (message) => log(message),
    reauthentication: (id) => recoveryMethodOf(id),
    authenticated: (id) => providers.usable(id),
    reauthenticate: async (id, apiKey) => {
      const r = await providers.reauthenticateWithKey(id, apiKey);
      // `catalog`: the key is stored though its models were not recorded — what depends on the provider is refreshed too.
      if (r.ok || r.stage === 'catalog') { healthCache.delete(id); await afterProviderChange(); }
      return r;
    },
    acknowledge: (kind, title, body) => notices.acknowledge(kind, title, body),
    clearForRunStart: (sessionId) => { void notices.clearForRunStart(sessionId); },
  });
  /**
   * REQ-NOTIFY-069/070/071/078 (the 401 note's parts A and B, `auth-fallback.ts`): the session's first authentication failure
   * restarted on the configured fallback, and the non-modal re-authentication prompt beside the continuing run. The run
   * channel is the run host's link; the configuration service is the workspace service of the window that follows the
   * session (REQ-NOTIFY-069).
   */
  const authFallback = createAuthFallback({
    acknowledge: (kind, title, body) => notices.acknowledge(kind, title, body),
    restartOnFallback: async (sessionId) => {
      const r = await runHost.request({ kind: 'session.restartOnFallback', sessionId }, millis(10_000));
      if (r.kind === 'session.fallbackRestarted') return { ok: true, value: { failed: r.failed, fallback: r.fallback } };
      return r.kind === 'refused'
        ? { ok: false, code: r.code, reason: `${r.headline}${r.detail ? `: ${r.detail}` : ''}` }
        : { ok: false, code: 'unanswered', reason: `the run host answered ${r.kind}` };
    },
    configurationService: (sessionId) => {
      const owner = ownerOf(sessionId) ?? activeWindow();
      return owner !== undefined && owner.workspace !== '(no workspace)' && services.has(canonicalPath(owner.workspace));
    },
    /**
     * REQ-NOTIFY-071 / ADR-0048 with REQ-NOTIFY-030: the prompt is window-level and moves with the focused session, so its
     * opening and its closing go to every main window on channel 13; each holds the prompts by session and draws only the
     * one for the session it follows. A window that mounts later reads the open ones (`reauth.read`).
     */
    publishPrompt: (sessionId, prompt) => {
      const windows = orderedMainWindows().filter((w) => !w.win.isDestroyed());
      for (const w of windows) w.win.webContents.send(CHANNEL.reauthPrompt, { v: CONTRACT_SCHEMA_VERSION, sessionId, prompt });
      log(`authentication recovery: re-authentication prompt ${prompt === null ? 'closed' : 'opened'} for session ${sessionId} (sent to ${windows.length} main window(s))`);
    },
    /**
     * REQ-NOTIFY-076's method, as the recovery dialog reads it (`ProviderService.reauthentication`): a key-based provider gets
     * the key field; a device-code or browser provider starts its own flow in place and is confirmed with no key;
     * one whose key the model configuration carries (OQ-179) is offered switching back alone.
     */
    describeProvider: (id) => {
      const known = providers.allKnownIds().includes(id);
      const name = known ? providers.displayName(id) : id;
      const how = known ? recoveryMethodOf(id) : { method: 'configuration' as const, message: '' };
      if (how.method === 'api-key') return { provider: { id, name }, method: 'api-key' };
      if (how.method === 'configuration') return { provider: { id, name }, method: 'none' };
      if (how.method === 'interactive') return { provider: { id, name }, method: 'interactive' };
      return { provider: { id, name }, method: 'unavailable', unavailableReason: how.message };
    },
    /** REQ-NOTIFY-078 / REQ-NOTIFY-202: the dialog's key path (`reauthenticateWithKey`) — validated, stored, the refusing stage named. */
    signedIn: (providerId) => providers.usable(providerId),
    saveKey: async (providerId, apiKey) => {
      const r = await providers.reauthenticateWithKey(providerId, apiKey);
      // `catalog`: the key IS stored and only its discovered models were not recorded — the credentials changed.
      if (r.ok || r.stage === 'catalog') {
        if (!r.ok) log(`authentication recovery: ${r.message}`);
        healthCache.delete(providerId);
        await afterProviderChange();
        return { ok: true };
      }
      return { ok: false, stage: r.stage, message: r.message };
    },
    repinPrimary: async (sessionId, primary) => {
      const r = await runHost.request({ kind: 'session.repinPrimary', sessionId, provider: primary.provider, model: primary.model }, millis(10_000));
      if (r.kind === 'session.primaryRepinned') return { ok: true, applies: r.applies };
      return { ok: false, reason: r.kind === 'refused' ? `${r.headline}${r.detail ? `: ${r.detail}` : ''}` : `the run host answered ${r.kind}` };
    },
    refusePair: (sessionId, pair) => authRecovery.refuse(sessionId, pair),
    credentialsChanged: (providerId) => authRecovery.credentialsChanged(providerId),
    log: (m) => log(m),
  });
  /**
   * REQ-NOTIFY-060/064 with REQ-NOTIFY-030/032 (`run-failure-notice.ts`): a failed run's class publication, gated on its
   * session being on screen — followed by a main window, or being started by one (`MainWindows.showingSession`). A session no
   * main window follows gets REQ-NOTIFY-032's warning, and its class notice (and, for the authentication class, the recovery
   * dialog) waits for `session.subscribe` to follow it.
   */
  const sessionOnScreen = (sessionId: string): boolean => mainWindows.showingSession(sessionId, relay.subscribersOf(sessionId).map((sink) => sink.id)) !== undefined;
  const runFailures = new RunFailurePublisher({
    isFocused: sessionOnScreen,
    report: (notice) => { void notices.report(notice); },
    fallBack: async (sessionId, failure) => await authFallback.onAuthenticationFailure(sessionId, failure),
    recoverAuthentication: async (sessionId, failure) => await authRecovery.onAuthenticationFailure(sessionId, failure),
    closePrompts: () => { authFallback.closeAllPrompts('the recovery dialog opened, REQ-NOTIFY-079'); },
    clearForRunStart: (sessionId) => { void notices.clearForRunStart(sessionId); },
    closeBackgroundNotice: (sessionId) => { void notices.close((e) => e.sessionId === sessionId && !e.read && e.severity !== 'error'); },
    log: (message) => log(message),
  });

  // ADR-0030 / REQ-PROVIDER-116/117/142: the authentication window — one at a time, its payload read by its own command.
  let providerWindow: BrowserWindow | null = null;
  const providerPayloads = new Map<number, { mode: ProviderDialogPayload['mode']; providerId: string | null }>();
  const healthCache = new Map<string, ProviderHealthPayload>();
  // REQ-PROVIDER-116: each authentication window's pending interactive sign-in — closing the window cancels it.
  const providerSignIns = new Map<number, { readonly abort: AbortController; prompt: ProviderSignInPrompt | null }>();
  /** REQ-PROVIDER-116: the prompt opens the system browser. The address carries the flow's state, so only its host is logged. */
  const openSignInPage = (url: string): void => {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
    if (__ROTARIS_SEAMS__ && capturing && process.env['ROTARIS_CAPTURE_OPEN_EXTERNAL'] !== undefined) { log(`capture: sign-in page ${parsed.host}`); return; }
    shell.openExternal(parsed.href).then(() => log(`providers: opened the sign-in page at ${parsed.host}`), (cause: unknown) => log(`providers: the sign-in page at ${parsed.host} could not be opened (${cause instanceof Error ? cause.message : String(cause)})`, 'warn'));
  };
  /**
   * REQ-PROVIDER-117: the custom endpoint plus every built-in not yet authenticated. `include` is the provider a window was
   * opened for (REQ-PROVIDER-116/141): a re-authentication names one that IS authenticated, and it is listed all the same.
   */
  const providerChoices = (include: string | null = null): ProviderDialogPayload['choices'] => {
    const custom = CATALOGUE.find((c) => c.id === 'openai-compatible')!;
    const authenticated = new Set(providers.list().filter((r) => r.authenticated).map((r) => r.id));
    const builtIns = CATALOGUE.filter((c) => c.id !== 'openai-compatible' && (!authenticated.has(c.id) || c.id === include));
    // REQ-PROVIDER-036: sign-in surfaces brand the codex provider.
    const nameOf = (c: (typeof CATALOGUE)[number]): string => (c.id === 'codex' ? `${c.displayName} (Sign in with ChatGPT)` : c.displayName);
    return [
      { id: custom.id, displayName: t('main.index.openAICompatibleEndpointCustomURL'), method: custom.signInMethod, methodLabel: METHOD_LABELS[custom.signInMethod], hint: destinationHint(custom), defaultBaseUrl: custom.baseUrl, custom: true, available: true, unavailabilityReason: null },
      ...builtIns.map((c) => ({
        id: c.id, displayName: nameOf(c), method: c.signInMethod, methodLabel: METHOD_LABELS[c.signInMethod], hint: destinationHint(c), defaultBaseUrl: null, custom: false,
        // PD-PROVIDER-002: a local-sdk provider is unavailable exactly when its tool is not on the search path, and takes no key.
        available: c.available && (c.connectionMode !== 'local-sdk' || claudeCodeInstalled()), unavailabilityReason: c.connectionMode === 'local-sdk' && !claudeCodeInstalled() ? CLAUDE_CODE_NOT_INSTALLED : c.unavailabilityReason,
        ...(c.connectionMode === 'local-sdk' ? { localInstruction: CLAUDE_CODE_INSTRUCTION } : {}),
      })),
    ];
  };
  const providerRows = (): ProviderRow[] => providers.list().map((r) => ({
    id: r.id, displayName: r.displayName, method: r.method, methodLabel: r.methodLabel, authenticated: r.authenticated, status: r.status, displayMask: r.maskedKey, local: r.local,
    baseUrl: r.baseUrl, modelCount: r.modelCount, userDefined: r.userDefined, available: r.available, lastError: r.lastError, health: healthCache.get(r.id) ?? null,
  }));
  const presentProvider = async (mode: ProviderDialogPayload['mode'], providerId: string | null): Promise<void> => {
    if (providerWindow && !providerWindow.isDestroyed()) { providerWindow.focus(); return; }
    const parent = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !dialogs.has(w.webContents.id) && !pausePayloads.has(w.webContents.id) && !providerPayloads.has(w.webContents.id) && !authRecoveryPayloads.has(w.webContents.id));
    if (!parent) { log('providers: no main window to present the dialog over'); return; }
    const name = providerId ? providers.displayName(providerId) : null;
    const dlg = new BrowserWindow({
      parent, modal: true, width: 560, height: 560, minWidth: 500, minHeight: 420, show: false, title: mode === 'reauthenticate' ? t('main.index.reAuthenticate', { name }) : mode === 'authenticate' ? t('main.index.authenticate', { name }) : t('main.index.addProvider'), backgroundColor: themeBackground(),
      resizable: true, minimizable: false, maximizable: false,
      webPreferences: { ...secureWebPreferences(join(__dirname, '../preload/index.cjs')) },
    });
    const wc = dlg.webContents.id;
    providerWindow = dlg;
    providerPayloads.set(wc, { mode, providerId });
    dlg.setMenuBarVisibility(false);
    // REQ-PROVIDER-116: a window closed over a pending sign-in cancels it, so its wait ends early and the listener's port is released.
    dlg.on('closed', () => { providerSignIns.get(wc)?.abort.abort(); providerPayloads.delete(wc); if (providerWindow === dlg) providerWindow = null; });
    const query = { role: 'provider' };
    try {
      if (process.env['ELECTRON_RENDERER_URL']) await dlg.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${new URLSearchParams(query).toString()}`);
      else await dlg.loadFile(join(__dirname, '../renderer/index.html'), { query });
      dlg.show();
      dlg.focus();
      // ROTARIS_CAPTURE_PROVIDER_FILL="label>>url[>>key]": the proof fills the two visible fields; a THIRD segment
      // fills the key field too and presses the dialog's own button with a real click, so an unattended live run
      // (`pnpm live-run`, and `pnpm slice-proof` with the registry's stored key) signs in on the product's own path.
      // `slice-proof --paste-key` passes two segments and the paste stays the owner's. The key is never logged: the fill reports which fields it found, nothing of what it wrote.
      // ROTARIS_CAPTURE_PROVIDER_EMPTY_OK=1: an endpoint that answers discovery with no models leaves an unattended
      // run at the zero-model alert, so the seam takes that dialog's own "Continue anyway" (REQ-PROVIDER-133's
      // recovery) — polled, because discovery takes as long as the endpoint takes.
      const fill = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_PROVIDER_FILL'] : undefined;
      if (fill) {
        const [label, url, apiKey] = fill.split('>>');
        const centre = (selector: string, text: string | null): string => `(() => { const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => !x.disabled${text === null ? '' : ` && x.textContent.trim() === ${JSON.stringify(text)}`}); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`;
        const press = (what: string, script: string): void => {
          void dlg.webContents.executeJavaScript(script)
            .then((found: unknown) => {
              const at = found as { x: number; y: number } | null;
              if (at === null) return;
              dlg.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(at.x), y: Math.round(at.y), button: 'left', clickCount: 1 });
              dlg.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(at.x), y: Math.round(at.y), button: 'left', clickCount: 1 });
              log(`capture: provider dialog ${what} pressed`);
            }).catch((e) => log(`capture: provider ${what} failed: ${String(e)}`));
        };
        clocks.timers.after(millis(600), () => {
          void dlg.webContents.executeJavaScript(`(() => { const set = (id, v) => { const el = document.getElementById(id); if (!el) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); return true; }; const filled = [set('provider-label', ${JSON.stringify(label ?? '')}), set('provider-url', ${JSON.stringify(url ?? '')})]; ${apiKey ? `filled.push(set('provider-key', ${JSON.stringify(apiKey)}));` : ''} return filled; })()`)
            .then((r) => log(`capture: provider dialog filled ${JSON.stringify(r)}; ${apiKey ? "pressing the dialog's own button" : 'waiting for the key to be pasted and Authenticate pressed'}`)).catch((e) => log(`capture: provider fill failed: ${String(e)}`));
          if (apiKey !== undefined && apiKey !== '') {
            clocks.timers.after(millis(500), () => press('button', centre('[data-action="authenticate"]', null)));
            if (__ROTARIS_SEAMS__ && process.env['ROTARIS_CAPTURE_PROVIDER_EMPTY_OK']) {
              for (const at of [3_000, 6_000, 10_000, 16_000, 24_000]) clocks.timers.after(millis(at), () => press('"Continue anyway"', centre('[aria-label="No models discovered"] button', 'Continue anyway')));
            }
          }
        });
      }
    } catch (cause) {
      log(`provider dialog could not be shown: ${String(cause)}`, 'warn');
    }
  };
  /** After any change to the credential store or the snapshot: the workspace's starter file if absent, the load again, every window told. */
  const afterProviderChange = async (): Promise<void> => {
    // PD-NOTIFY-002 clause 7: a provider is authenticated, so the first-launch notice's condition has ended.
    if (providers.list().some((row) => row.authenticated)) void notices.resolve((e) => e.title === noProviderTitle || e.title === noProviderHeadline());
    const target = activeWindow();
    if (!target?.workspaceId || target.workspace === '(no workspace)') return;
    const root = canonicalPath(target.workspace);
    const svc = services.get(root);
    if (!svc) return;
    const r = await svc.link.request({ kind: 'config.bootstrap', workspaceRoot: root }, millis(30_000)).catch(() => null);
    // A credential reaches every workspace: the active one's reloaded snapshot to its window, each other window its own (`announceConfig`).
    if (r?.kind === 'config.snapshot') void configAnnouncer(mainWindows, services, configFatal)(root, r.snapshot);
    // ADR-0037 Tier B: the run host's next load folds the snapshot itself; nothing to hand over.
  };
  /**
   * PD-PROVIDER-003 — once per launch, after the first window is shown and never in its way: the Claude Code tool is
   * connected when it is found signed in and was never connected here (clause 2), and REQ-PROVIDER-118's health check
   * runs for every provider holding a credential, side by side (clause 3). Each row shows what its check found. One warning names every provider whose check ended
   * other than healthy.
   */
  let providerLaunchCheckStarted = false;
  const providerLaunchCheck = async (): Promise<void> => {
    if (providerLaunchCheckStarted) return;
    providerLaunchCheckStarted = true;
    try {
      const connected = await providers.connectLocalToolIfFound();
      if (connected?.outcome === 'signed-in') {
        authRecovery.credentialsChanged(connected.id);
        log(`providers: launch check connected ${connected.displayName}, found signed in on this computer`);
        raiseNotice('info', t('main.index.wasConnected', { displayName: connected.displayName }), t('main.index.claudeCodeIsInstalledAndSigned', { n: connected.discovered }), recoveryFor('config.models'), undefined, null);
      } else if (connected?.outcome === 'failed') {
        log(`providers: launch check could not connect the Claude Code tool: ${connected.message}`, 'warn');
      }
      for (const row of providers.list()) if (row.authenticated) healthCache.set(row.id, { state: 'checking', detail: '', available: true });
      const { health } = await providers.launchCheck();
      const failing: string[] = [];
      for (const [id, h] of health) {
        healthCache.set(id, h);
        log(`providers: launch check ${providers.displayName(id)}: ${h.state}${h.detail ? ` — ${h.detail}` : ''}`, h.state === 'healthy' || h.state === 'unknown' ? 'info' : 'warn');
        if (h.state !== 'healthy' && h.state !== 'unknown') failing.push(`${providers.displayName(id)}: ${h.detail || h.state}`);
      }
      // A check left at `checking` by a provider the store no longer lists is cleared rather than left spinning.
      for (const [id, h] of healthCache) if (h.state === 'checking' && !health.has(id)) healthCache.delete(id);
      if (connected?.outcome === 'signed-in' || health.size > 0) await afterProviderChange();
      if (failing.length > 0) {
        raiseNotice('warning', failing.length === 1 ? t('main.index.aModelProviderDidNotPass') : t('main.index.modelProvidersDidNotPassTheir', { n: failing.length }), failing.join(' · '), recoveryFor('config.models'), undefined, null);
      }
    } catch (cause) {
      log(`providers: launch check failed: ${String(cause)}`, 'warn');
    }
  };
  const parentWindowIds = new Set<string>();
  /**
   * A3 — which main window owns a session's approval. `REQ-TOOLS-063` ends "each presentation makes the dialog
   * the focused window of **its parent**", so the parent has to be the window the run is being watched in
   * rather than whichever window `getAllWindows()` happened to list first.
   *
   * The answer is derived, not chosen: a session belongs to one workspace, and at most one main window is open
   * on a workspace — `REQ-STARTUP-163` surfaces the existing window rather than building a second for a folder
   * already open, and the same-folder case offers a new session instead (the owner's decision recorded with
   * this part). `REQ-MONITOR-243`'s "one live session may be displayed in as many windows as the user has open"
   * is therefore about persona and terminal windows, not two main windows on one folder. So:
   *
   *   1. the MAIN window subscribed to that session, which the relay already knows (ADR-0043's subscription is
   *      bound to the sender, so this needs no second bookkeeping);
   *   2. else the active main window — where a background session's first approval lands.
   */
  const ownerOf = (sessionId: string): MainWindowState | undefined => {
    return mainWindows.ownerOfSession(sessionId, relay.subscribersOf(sessionId).map((sink) => sink.id));
  };
  /**
   * The main window that owns an AUXILIARY window, found by asking each window's own registries whether the
   * sender is theirs (ADR-0048: a persona or terminal window belongs to its main window). A payload command
   * from one of those windows arrives from the auxiliary window itself, so `windowFor` — which answers only for
   * main windows — cannot resolve it, and with two main windows alive "the main window" is not an answer.
   */
  const ownerOfAuxiliary = (senderId: number): MainWindowState | undefined => {
    return mainWindows.ownerOfAuxiliary(senderId);
  };
  const presentNext = async (w: MainWindowState): Promise<void> => {
    if (mainWindows.openDialog(w.wcId) || mainWindows.approvalQueue(w.wcId).length === 0) return;
    // REQ-TOOLS-061/063: oldest first by the published sequence, which ADR-0019 states orders presentation ACROSS windows.
    const payload = mainWindows.takeApproval(w.wcId, (a, b) => a.sequence - b.sequence)!;
    if (w.win.isDestroyed()) { await runHost.request({ kind: 'approval.shown', requestId: payload.request_id, ok: false, error: 'no main window is open' }, millis(5_000)).catch(() => undefined); return; }
    const dlg = new BrowserWindow({
      parent: w.win, modal: true, width: 560, height: 380, minWidth: 560, minHeight: 380, show: false, title: t('main.index.permissionRequired'), backgroundColor: themeBackground(),
      resizable: true, minimizable: false, maximizable: false,
      webPreferences: { ...secureWebPreferences(join(__dirname, '../preload/index.cjs')) },
    });
    const entry = { requestId: payload.request_id, win: dlg, answered: false };
    mainWindows.setOpenDialog(w.wcId, entry);
    // Read once, up front: `webContents` on a destroyed window throws, and a throw from a `closed` handler is an
    // uncaught exception that raises the platform's native error box and wedges main (found on first execution).
    const dlgWcId = dlg.webContents.id;
    dialogs.set(dlgWcId, entry);
    dialogPayloads.set(dlgWcId, { payload, othersWaiting: mainWindows.approvalQueue(w.wcId).length });
    dlg.setMenuBarVisibility(false);
    dlg.on('closed', () => {
      dialogs.delete(dlgWcId);
      dialogPayloads.delete(dlgWcId);
      if (mainWindows.openDialog(w.wcId) === entry) mainWindows.setOpenDialog(w.wcId, null);
      // REQ-TOOLS-063: closing the window answers Deny; a request already answered or cancelled asks nothing more.
      // PD-ORCH-005 clause 9: a dialog the application's quit closed answers nothing — the shutdown withdraws it; so does one
      // whose window's close stopped the run that asked it (PD-SHELL-009) — the stop withdraws it.
      if (dialogCloseAnswersDeny({ answered: entry.answered, quitting: quitting(), withdrawnByClose: quit.withdrawnByClose(payload.session_id) })) void runHost.request({ kind: 'session.control', request: { op: 'answerApproval', sessionId: payload.session_id, args: { requestId: payload.request_id, option: 'deny' } } }, millis(5_000)).catch(() => undefined);
      clocks.timers.after(millis(50), () => { void presentNext(w); });
    });
    try {
      if (process.env['ELECTRON_RENDERER_URL']) await dlg.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?role=approval`);
      else await dlg.loadFile(join(__dirname, '../renderer/index.html'), { query: { role: 'approval' } });
      dlg.show();
      dlg.focus();
      await runHost.request({ kind: 'approval.shown', requestId: payload.request_id, ok: true }, millis(5_000));
      log(`approval ${payload.request_id} presented (${payload.tool_name}, rule ${payload.rule_id}); ${mainWindows.approvalQueue(w.wcId).length} waiting`);
      // Verification seam (only with ROTARIS_CAPTURE_PNG, compiled out of a packaged build): answer the dialog with a real
      // click or Escape, or leave it to its timeout (`none`), by the tool the dialog asks for (`capture/approval-answers.ts`).
      const scripted = scriptedApprovals?.next(payload.tool_name) ?? null;
      if (scripted?.kind === 'none') log(`capture: approval dialog (${payload.tool_name}) left unanswered`);
      else if (scripted) {
        const kind = scripted.kind;
        clocks.timers.after(millis(scripted.afterMs ?? scriptedApprovalMs), settled(async () => {
          if (dlg.isDestroyed()) return;
          if (scriptedDialogPng) { const { writeFileSync } = await import('node:fs'); writeFileSync(scriptedDialogPng, (await dlg.webContents.capturePage()).toPNG()); log(`captured dialog ${scriptedDialogPng}`); }
          if (kind === 'escape') { dlg.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); dlg.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); log('capture: approval dialog → Escape'); return; }
          const label = approvalButtonLabel(kind);
          const rect = await dlg.webContents.executeJavaScript(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`) as { x: number; y: number } | null;
          if (!rect) { log(`capture: no "${label}" button in the approval dialog`); return; }
          dlg.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(rect.x), y: Math.round(rect.y), button: 'left', clickCount: 1 });
          dlg.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(rect.x), y: Math.round(rect.y), button: 'left', clickCount: 1 });
          log(`capture: approval dialog (${payload.tool_name}) → clicked "${label}"`);
        }, stepFailed((message) => { log(message, 'error'); })));
      }
    } catch (cause) {
      log(`approval ${payload.request_id} could not be presented: ${String(cause)}`, 'warn');
      entry.answered = true;
      await runHost.request({ kind: 'approval.shown', requestId: payload.request_id, ok: false, error: String(cause) }, millis(5_000)).catch(() => undefined);
      if (!dlg.isDestroyed()) dlg.close();
    }
  };
  const dialogPayloads = new Map<number, { payload: ApprovalPayload; othersWaiting: number }>();
  /**
   * REQ-HOOKS-106/107: the review dialog — a modal BrowserWindow painting the one bundle with role=hook-review,
   * at least 620×440 logical pixels, opened only when the user asks (REQ-HOOKS-104, REQ-SHELL-016). Leaving it
   * without choosing is a rejection, reported once: the first exit path taken reports.
   */
  const reviewPayloads = new Map<number, { workspace: string; workspaceId: string; entries: HooksSummary['review']; decided: boolean; win: BrowserWindow }>();
  /**
   * ESC-34 / REQ-NOTIFY-044: with `workspace` (a notice action's named workspace) the review is for THAT workspace,
   * whichever window the action was activated in: `MainWindows.reach` surfaces the window holding it, else adds one for it
   * without asking anything (PD-SHELL-001 revision 2, OQ-267 ruled 2026-10-13 under R-072), and the dialog is parented to
   * that window and decides for that workspace. Until
   * 2026-10-13 a notice naming another workspace opened nothing
   * (docs/archive/defects/a-hook-review-notice-for-another-workspace-opens-nothing.md). Without it, the asking window's own.
   */
  const openHookReview = async (asking: MainWindowState | undefined, workspace?: string): Promise<CommandOutcome> => {
    let target = asking;
    if (workspace !== undefined) {
      const reached = await mainWindows.reach(workspace);
      if (!reached.ok) return reached.outcome;
      target = reached.window;
    }
    const workspaceId = target?.workspaceId;
    if (!target || !workspaceId) return { ok: false, code: 'workspace.none', headline: t('main.index.openAWorkspaceBeforeReviewingIts') };
    const r = await runHost.request({ kind: 'hooks.summary', workspaceId }, millis(10_000));
    if (r.kind !== 'hooks.summary') return refusal(r, t('main.index.theHooksCouldNotBeRead'));
    if (r.summary.declaredCount === 0) return { ok: false, code: 'hooks.none', headline: t('main.index.thisWorkspaceDeclaresNoHooks') };
    const parent = target.win.isDestroyed() ? undefined : target.win;
    const dlg = new BrowserWindow({
      ...(parent ? { parent, modal: true } : {}), width: 720, height: 520, minWidth: 620, minHeight: 440, show: false, title: t('main.index.reviewThisWorkspacesHooks'), backgroundColor: themeBackground(),
      resizable: true, minimizable: false, maximizable: false,
      webPreferences: { ...secureWebPreferences(join(__dirname, '../preload/index.cjs')) },
    });
    const wc = dlg.webContents.id;
    const entry = { workspace: r.summary.workspace, workspaceId, entries: r.summary.review, decided: false, win: dlg };
    reviewPayloads.set(wc, entry);
    dlg.setMenuBarVisibility(false);
    dlg.on('closed', () => {
      reviewPayloads.delete(wc);
      if (!entry.decided) {
        entry.decided = true;
        void runHost.request({ kind: 'hooks.decide', workspaceId, trusted: false }, millis(10_000)).then((d) => { log(`hook review closed without a choice → refused (${d.kind})`); if (d.kind === 'ack') void resolveHooksReview(notices, entry.workspace); }).catch(() => undefined);
      }
    });
    try {
      if (process.env['ELECTRON_RENDERER_URL']) await dlg.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?role=hook-review`);
      else await dlg.loadFile(join(__dirname, '../renderer/index.html'), { query: { role: 'hook-review' } });
      dlg.show();
      dlg.focus();
      log(`hook review opened for ${entry.workspace} (${entry.entries.length} hook(s))`);
      // Verification seam (only with ROTARIS_CAPTURE_PNG): capture the dialog, then click Allow or Do-not-run.
      const scriptedReview = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_HOOK_REVIEW'] : undefined;
      if (scriptedReview) {
        clocks.timers.after(millis(__ROTARIS_SEAMS__ ? Number(process.env['ROTARIS_CAPTURE_HOOK_REVIEW_MS'] ?? 900) : 900), settled(async () => {
          if (dlg.isDestroyed()) return;
          const png = __ROTARIS_SEAMS__ ? process.env['ROTARIS_CAPTURE_REVIEW_PNG'] : undefined;
          if (png) { const { writeFileSync } = await import('node:fs'); writeFileSync(png, (await dlg.webContents.capturePage()).toPNG()); log(`captured review dialog ${png}`); }
          const label = scriptedReview === 'allow' ? t('main.index.allowTheseHooks') : t('main.index.doNotRunTheseHooks');
          const rect = await dlg.webContents.executeJavaScript(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`) as { x: number; y: number } | null;
          if (!rect) { log(`capture: no "${label}" button in the review dialog`); return; }
          dlg.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(rect.x), y: Math.round(rect.y), button: 'left', clickCount: 1 });
          dlg.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(rect.x), y: Math.round(rect.y), button: 'left', clickCount: 1 });
          log(`capture: review dialog → clicked "${label}"`);
        }, stepFailed((message) => { log(message, 'error'); })));
      }
      return { ok: true, value: { opened: true } };
    } catch (cause) {
      log(`the hook review could not be opened: ${String(cause)}`, 'warn');
      entry.decided = true;
      if (!dlg.isDestroyed()) dlg.close();
      return { ok: false, code: 'hooks.review', headline: t('main.index.theReviewDialogCouldNotBe'), detail: String(cause) };
    }
  };

  /** One window's copy of the improvement activity, its `retrospective_pending` that of the window's own workspace (none for an auxiliary window). */
  const sendImprovementActivity = (window: BrowserWindow, workspaceId: string | undefined, activity: ImprovementActivity): void => {
    if (window.isDestroyed()) return;
    const pending = workspaceId === undefined ? false : improvementCoordinator.retrospectivePending(workspaceId);
    window.webContents.send(CHANNEL.improvementActivity, { v: CONTRACT_SCHEMA_VERSION, ...activity, retrospective_pending: pending });
  };
  const improvementCoordinator = createImprovementCoordinator({
    analyze: (request, bound) => runHost.request(request, bound),
    cancel: (artifactId) => { void runHost.request({ kind: 'improvement.cancel', artifactId }, millis(1_000)).catch(() => undefined); },
    service: (workspaceRoot, request, bound) => services.get(canonicalPath(workspaceRoot))?.link.request(request, bound),
    activity: (activity) => {
      /*
       * PD-LIBRARY-002 revision 2, clause (e) (OQ-236): the rest of the publication is application-wide, but whether a
       * retrospective is pending is a fact about ONE workspace, so each main window is told about its own; any other
       * window (a persona or terminal window) has no gesture to rest and is told none is pending.
       */
      const mains = new Map(orderedMainWindows().map((main) => [main.win, main] as const));
      for (const window of BrowserWindow.getAllWindows()) sendImprovementActivity(window, mains.get(window)?.workspaceId, activity);
    },
    stored: (record, job) => {
      libraryRevision.bump('improvement-artifacts');
      /*
       * PD-LIBRARY-002: the same notice for both passes, saying which one produced the proposals. A
       * retrospective names no session — it looked at the workspace, not at one run — so the notice carries
       * none rather than a null one, and both open the Library at the tab the proposals landed on.
       */
      const count = record.artifact.proposals.length;
      const retrospective = record.artifact.source_kind === 'retrospective';
      const session = record.artifact.source_session_id ?? undefined;
      if (count === 0) {
        /*
         * REQ-LIBRARY-124: zero proposals is an informational notice with NO action — there is nothing to review. PD-CONFIG-003
         * revision 2 with REQ-NOTIFY-100: a post-run analysis that reached its limit says so in the detail. PD-LIBRARY-005
         * (OQ-285): an empty artifact whose collector crashed or whose answer could not be parsed is the pass's failure warning,
         * still with no action, its detail naming the reason and the artifact; the artifact is stored and the list re-read
         * above as for any other, and the failure is also logged as a warning, as `failed`'s is (REQ-LIBRARY-035(b)).
         */
        const notice = emptyArtifactNotice(record.artifact, session);
        if (notice.level === 'warning') log(`improvement analysis ${record.artifact.artifact_id} (${record.artifact.source_kind}) stored no proposals because its collector failed: ${record.artifact.notes ?? ''}`, 'warn');
        raiseNotice(notice.level, notice.title, notice.detail, undefined, session, job.workspace_root);
        return;
      }
      raiseNotice(
        'success',
        // REQ-LIBRARY-124 fixes the sibling's wording exactly; the retrospective says which pass proposed, per
        // PD-LIBRARY-002's "its own label", and both open the Library where the proposals landed. The retrospective's
        // three notices are PD-LIBRARY-002 revision 2's clause (c) (OQ-236), which narrows REQ-LIBRARY-124 for that pass.
        retrospective ? `${count} retrospective proposal${count === 1 ? '' : 's'} ready` : `${count} improvement proposal${count === 1 ? '' : 's'} ready`,
        retrospective ? t('main.index.collectedInFromThisWorkspacesOwn', { artifact_id: record.artifact.artifact_id }) : t('main.index.collectedIn', { artifact_id: record.artifact.artifact_id }),
        [{ label: t('main.index.reviewProposals'), action: { kind: 'open-library', tab: 'proposals' } }],
        session,
        job.workspace_root,
      );
    },
    /**
     * REQ-LIBRARY-124: a worker failure MUST NOT be silent. A job that ended without an artifact for any
     * reason other than cancellation (REQ-LIBRARY-127, which stays silent because the user asked for it)
     * raises a warning naming the run it belonged to and carrying the failure's reason, and offers NO
     * action — there is nothing to review. REQ-LIBRARY-035(b)'s application-log line stays in addition to
     * it, written by the coordinator beside this call. PD-LIBRARY-002: a retrospective names no session, so
     * it names the history it read instead, on the same terms as the completion notice above.
     */
    failed: (job, reason) => {
      // The title and detail are the ones an empty artifact of a failed collector shares (PD-LIBRARY-005, `improvement-notice.ts`).
      raiseNotice('warning', passFailureTitle(job.pass), passFailureDetail(job.pass, job.source_session_id, reason), undefined, job.source_session_id ?? undefined, job.workspace_root);
    },
    log,
  });
  cancelImprovementWorkspace = (workspaceRoot) => improvementCoordinator.cancelWorkspace(workspaceRoot);

  // ADR-0044: main RELAYS a publication unchanged; the number on it is the run host's.
  runHost.onEvent((e) => {
    // PD-SHELL-009: the notices of a session a window's close stopped are held back until its run's own end, whose outcome
    // notice is held too and ends the hold (`QuitState.holdsBack`).
    const heldBackByClose = quit.holdsBack(e);
    if (e.kind === 'publish.increment') relay.relaySequenced(CHANNEL.transcriptIncrement, e.payload);
    else if (e.kind === 'publish.snapshot') { relay.relaySequenced(CHANNEL.sessionSnapshot, e.payload); void desktopNotifications.session(e.payload.session); }
    else if (e.kind === 'improvement.job') improvementCoordinator.enqueue(e.job);
    else if (e.kind === 'presenter.poll') {
      // ADR-0019: the reply carries the windows main holds; answered at once, never from a blocked loop.
      void runHost.request({ kind: 'presenter.pollReply', seq: e.seq, windows: [...parentWindowIds] }, millis(5_000)).catch(() => undefined);
    }
    else if (e.kind === 'approval.present') {
      // A3: the request joins the queue of the window the run is being watched in, and only that window
      // presents it. With no main window at all there is nobody to ask, which REQ-TOOLS-064 answers through
      // the headless policy — main says "not shown" and decides nothing itself (ADR-0019).
      const owner = ownerOf(e.payload.session_id);
      // REQ-TOOLS-063: a request that waits behind the open dialog is acknowledged as queued, so the run host does not
      // read the wait as a presenter that failed to show it.
      if (owner) {
        if (mainWindows.enqueueApproval(owner.wcId, e.payload)) void runHost.request({ kind: 'approval.queued', requestId: e.payload.request_id }, millis(5_000)).catch(() => undefined);
        void presentNext(owner);
      }
      else void runHost.request({ kind: 'approval.shown', requestId: e.payload.request_id, ok: false, error: 'no main window is open' }, millis(5_000)).catch(() => undefined);
    }
    else if (e.kind === 'approval.close') {
      // Answered or cancelled elsewhere: the open dialog closes without asking again; a queued one is dropped
      // unshown. Every window is searched, because the request was queued against its owner rather than
      // against the active window, and the two need not be the same.
      mainWindows.removeApproval((approval) => approval.request_id === e.requestId);
      mainWindows.forEach((candidate) => {
        const open = mainWindows.openDialog(candidate.wcId);
        if (open && open.requestId === e.requestId) { open.answered = true; if (!open.win.isDestroyed()) open.win.close(); }
      });
    }
    else if (e.kind === 'notice.publish' && heldBackByClose) {
      // REQ-STARTUP-046's last sentence under PD-SHELL-009: no notice of a run its window's close stopped appears on the
      // window that stays while it comes to rest.
      log(`notice "${e.title}" for session ${e.sessionId} held back: its window's close stopped the run (REQ-STARTUP-046, PD-SHELL-009)`);
    }
    else if (e.kind === 'notice.publish') {
      // REQ-NOTIFY-028: the run host names the session its notice concerns, so a notice about one run survives the
      // start of another (REQ-NOTIFY-029).
      // PD-SHELL-001 revision 3 (OQ-292): the session's own action names the root the run host recorded it under; OQ-293: so
      // does the run's unreviewed-hooks notice, built by the open slot's composer (`run-notice.ts`).
      void notices.report(runNoticeReport(e, () => activeWindow()?.workspace));
      log(`notice from the run host: ${e.title}${e.action ? ` [${e.action}]` : ''}${e.sessionId === '' ? '' : ` (session ${e.sessionId})`}`);
    }
    else if (e.kind === 'acknowledgement.publish') {
      // REQ-NOTIFY-003's transient half, straight to the window's stack (REQ-MCP-044's warning arrives here since Part V).
      notices.acknowledge(e.kindOf, e.title, e.body);
      log(`acknowledgement from the run host: ${e.kindOf} "${e.title}"`);
    }
    else if (e.kind === 'run.paused') {
      // REQ-ORCH-085/086: the host is told; the dialog is a modal window over the main window.
      log(`run ${e.sessionId} paused at the message limit: ${e.count} of ${e.limit ?? 'no limit'}`);
      void presentPause({ sessionId: e.sessionId, count: e.count, limit: e.limit, tokens: e.tokens });
    }
    else if (e.kind === 'run.result') {
      const improvement = improvementRuns.get(e.sessionId);
      if (improvement) {
        improvementRuns.delete(e.sessionId);
        const svc = services.get(improvement.workspaceRoot);
        if (svc) void svc.link.request({ kind: 'improvements.command', workspaceRoot: improvement.workspaceRoot, command: { action: 'record-applied', artifact_id: improvement.artifactId } }, millis(320_000)).then((reply) => {
          if (reply.kind === 'improvements.result') {
            libraryRevision.bump('improvement-artifacts');
            log(`improvement ${improvement.artifactId}: applied checkpoint recorded after session ${e.sessionId}`);
          } else {
            raiseNotice('warning', t('main.index.improvementCompletedWithoutAPostRun', { artifactId: improvement.artifactId }), reply.kind === 'refused' ? [reply.headline, reply.detail].filter(Boolean).join(': ') : `unexpected reply ${reply.kind}`, undefined, e.sessionId, improvement.workspaceRoot);
          }
        }).catch((cause: Error) => raiseNotice('warning', t('main.index.improvementCompletedWithoutAPostRun', { artifactId: improvement.artifactId }), cause.message, undefined, e.sessionId, improvement.workspaceRoot));
      }
      // REQ-SESSION-186 / REQ-NOTIFY-003: the terminal outcome, presented once, at the severity summarisation assigned.
      // REQ-NOTIFY-060: a FAILED run's failure is matched against four classes in order (`failure-class.ts`), the first match
      // handling it, and published through the focus gate (`RunFailurePublisher`, REQ-NOTIFY-030/032). (1) Authentication
      // (REQ-NOTIFY-067's markers): the session's FIRST authentication failure tries the automatic fallback
      // (`auth-fallback.ts`, REQ-NOTIFY-070): the configured fallback pinned, an acknowledgement naming both models, the run
      // restarted, and the non-modal re-authentication prompt opened beside it (REQ-NOTIFY-071). A second failure, or a
      // first with no usable fallback, opens the recovery dialog of REQ-NOTIFY-072..077 over the session (`auth-recovery.ts`)
      // beside the class's error notice, closing any prompt open (REQ-NOTIFY-079); where REQ-NOTIFY-069's preconditions do
      // not hold, or the restart cannot begin, the generic notice. (2) The sandbox class (REQ-NOTIFY-061) never reaches this
      // handler: a refused confinement mode is refused before a session or a run exists, and its notice is raised where the
      // start, the prompt or the continue is refused (`confinementRefusalNotice`, `commands/session.ts`). (3) Part Q
      // (REQ-NOTIFY-063/093): a rate-limit or quota condition — the provider limit was reached, the session is preserved, the
      // action opening model settings; a run that ENDED otherwise on a limit (a cancelled quota wait) raises it too,
      // unclassified. (REQ-NOTIFY-062's hosted-credit branch is not built: no hosted provider exists.) (4) REQ-NOTIFY-064's
      // generic notice: the run failed, the session and the draft were kept, the failure text (else the run's summary) as
      // detail, the action returning to the workspace view. Every word and action is `run-failure-notice.ts`'s, pinned by
      // `run-failure-notice.test.ts`.
      /**
       * REQ-EVENTS-088 (OQ-42): a run whose terminal persistence could not be confirmed has ALREADY been
       * reported — the run host published one failure notice carrying the last durable ordinal and the reopen
       * action, which is the "exactly one failure notification per affected run" that requirement allows. A
       * second notice here would be the same failure told twice, so this outcome is logged and not raised.
       * The condition is read from the structured field rather than from the summary sentence, so the
       * suppression cannot be lost by rewording.
       */
      runFailures.ended(e.sessionId);
      const publication = runEndingPublication(e.sessionId, e.result);
      if (heldBackByClose) {
        // REQ-STARTUP-046's last sentence under PD-SHELL-009: the outcome of a run its window's close stopped is the rest's
        // own notice, and it does not appear on the window that stays (`docs/archive/defects/a-stopped-session-that-is-never-continued-keeps-its-notices-held.md`).
        log(`run ${e.sessionId}: its outcome "${e.result.summary}" held back: its window's close stopped the run (REQ-STARTUP-046, PD-SHELL-009)`);
      } else if (publication.kind === 'reported') {
        log(`run ${e.sessionId}: completion unconfirmed, last durable event ordinal ${e.result.persistence?.last_event_ordinal} — the recording-failure notice already carries it (REQ-EVENTS-088)`);
      } else if (publication.kind === 'failure') {
        // PD-SHELL-001 revision 3 (OQ-292): the root the run host recorded the session under names "Open the session"'s workspace.
        void runFailures.failed(e.sessionId, publication.failureClass, publication.failure, e.workspaceRoot);
      } else {
        // REQ-NOTIFY-031: through the same focus test — a session not on screen raises the notice naming it instead, and
        // one that ended on a provider limit holds REQ-NOTIFY-063's notice for its focus (REQ-NOTIFY-093/030).
        runFailures.endedOtherwise(e.sessionId, publication.notice, e.result.execution_status, publication.quota, e.workspaceRoot);
      }
      if (!heldBackByClose) void desktopNotifications.ended(e.sessionId, e.workspaceRoot, e.result.execution_status, publication, sessionOnScreen(e.sessionId));
      resultSeen = true;
      log(`run ${e.sessionId} ended ${e.result.status} (${e.result.stop_reason}) → ${e.result.execution_status}`);
    }
    // The run host's `log` lines are forwarded by the listener registered at its fork (R-091).
  });
  // Part AL — channel 3 (ADR-0021 first executed): a terminal frame is delivered to each subscribed window under
  // REQ-MONITOR-306's per-window bound, merged into larger steps rather than dropped (REQ-SHELL-103) — `main/terminal.ts`.
  const terminalFrames = new FrameDeliveryLimiter({ relay, clocks, log });
  runHost.onEvent((e) => { if (e.kind === 'publish.terminal') terminalFrames.deliver(e.payload); });
  /**
   * Part AS — ADR-0064's project-initialization coordinator. It lives here because the marker's one
   * writer is the workspace service and the one task's work runs in the run host, and neither may
   * import the other (REQ-WORKSPACE-085; `eslint.config.js`). Channel 12 carries a workspace's nine values of
   * REQ-WORKSPACE-105 to the main windows holding that workspace, whichever view each is showing, and to no other.
   * The setup port addresses the run host by the run's own workspace, never by the focused window's (PD-SHELL-001;
   * `docs/archive/defects/initialization-answers-for-the-last-opened-workspace-not-the-asking-window.md`).
   */
  const initialization = new InitializationCoordinator({
    clocks,
    log,
    holdsRepository: (root) => existsSync(join(root, '.git')),
    // REQ-WORKSPACE-040: the starter first when the file is missing, then the record (`serviceMarkerWriter`).
    writeMarker: serviceMarkerWriter(async (root, request) => {
      const svc = services.get(root);
      return svc ? await svc.link.request(request, millis(30_000)) : null;
    }),
    setup: {
      start: async (id) => {
        const r = await runHost.request({ kind: 'mcp.setup', workspaceId: id, action: 'start' }, millis(15_000));
        // The refusal's code travels with its words, so the coordinator can tell a busy slot from REQ-WORKSPACE-094's case.
        if (r.kind === 'mcp.setup') return { ok: true, status: r.status };
        return r.kind === 'refused' ? { ok: false, code: r.code, reason: r.headline } : { ok: false, code: r.kind, reason: `the run host answered ${r.kind}` };
      },
      // Rejects unless the run host took it, so an undelivered cancellation reaches the log (REQ-WORKSPACE-092).
      cancel: async (id) => await deliverSetupCancel(id, async (to) => await runHost.request({ kind: 'mcp.setup', workspaceId: to, action: 'cancel' }, millis(15_000))),
      status: async (id) => {
        const r = await runHost.request({ kind: 'mcp.setup', workspaceId: id, action: 'status' }, millis(15_000));
        return r.kind === 'mcp.setup' ? r.status : null;
      },
    },
    publish: (root, state) => {
      for (const holder of mainWindows.holding(root)) holder.win.webContents.send(CHANNEL.initializationState, { v: CONTRACT_SCHEMA_VERSION, ...state });
    },
    // PD-WORKSPACE-005 revision 2 (OQ-262): the banner's `open-project-init` action travels with it.
    banner: (headline, message, detail, action) => { void notices.report({ severity: 'error', title: headline, message, ...(action?.action.kind === 'open-project-init' ? { project: action.action.workspace } : {}), ...(detail === '' ? {} : { detail }), ...(action === undefined ? {} : { action }) }); },
    modelReachable: () => providers.list().some((row) => row.authenticated),
    quitting,
  });
  runHost.onEvent((e) => { if (e.kind === 'mcp.setupStatus') initialization.onSetupStatus(e.status); });
  // REQ-WORKSPACE-084/109: the run host is never forked again, so a setup it held can never send its finished status; the
  // coordinator ends that follow as a failure, or every later setup would wait behind it for the life of the process.
  runHostChild.on('exit', (code) => { initialization.onRunHostExit(code ?? -1); });
  /*
   * Verification only — `ROTARIS_INIT_TEST_TASK=consent|fail`, and compiled out of a packaged build (a block comment, not a
   * doc comment, which the bundle would keep for the seam check to find). REQ-WORKSPACE-080's last sentence is what
   * this exercises and it is the only way to exercise it: "a setup task added after the fact SHALL
   * participate in the prompt and in the setup UI under exactly the rules stated here, with no additional
   * behavior of its own". The product's own default set requires no consent (REQ-WORKSPACE-088), so
   * REQ-WORKSPACE-104 is exactly right that a fresh workspace prompts for nothing — and the consent dialog
   * and the composer gate would therefore be unreachable by any launch of the shipped product. This seam
   * registers an ordinary task through the ordinary registry; it adds no code path of its own.
   */
  const testTask = __ROTARIS_SEAMS__ ? process.env['ROTARIS_INIT_TEST_TASK'] : undefined; // compiled out of a packaged build
  if (testTask === 'consent' || testTask === 'fail') {
    initialization.registry.register({
      id: `verification-${testTask}`,
      label: testTask === 'consent' ? 'Verification consent task' : 'Verification failing task',
      description: 'Registered by ROTARIS_INIT_TEST_TASK for the initialization proof; not part of the product.',
      requiresConsent: testTask === 'consent',
      applicable: () => true,
      run: async (ctx) => {
        ctx.onStep({ name: 'Verification step', status: testTask === 'fail' ? 'failed' : 'success', detail: 'the seam reporting a step' });
        return testTask === 'fail'
          ? { status: 'failure', steps: [], classification: null, error: 'The verification task failed on purpose.', retryable: true, summary: 'Nothing was recorded; it can be run again.' }
          : { status: 'success', steps: [], classification: null, error: '', retryable: false, summary: 'The verification task finished.' };
      },
    });
    log(`initialization: verification task 'verification-${testTask}' registered (ROTARIS_INIT_TEST_TASK)`);
  }
  const processes: ProcessKind[] = ['run-host'];
  // A1: the resolved workspace is a field of the window record built below. Nothing outside a window may
  // assume there is one, so every reader above that point goes through `mainWindow`.
  // Part AK2 — REQ-TRACE-312 (spec 08 §Persisted state): the board's column folds are keyed by the workspace this
  // instance has open, and the renderer names them by the ONE placeholder `contracts` registers; main resolves it
  // here, as `composer.readDraft` resolves the draft's key, so a window can only ever read or write its own
  // workspace's folds. Every other key of the `prefs.*` enum passes through unchanged; with no workspace open the
  // literal fallback key applies (`requirementColumnFoldsKey(undefined)`). The two `prefs.*` call sites below use it.
  const requirementsPreferenceKey = (key: PreferenceKey | typeof REQUIREMENT_FOLDS_PREFERENCE_KEY): PreferenceKey =>
    (key === REQUIREMENT_FOLDS_PREFERENCE_KEY ? requirementColumnFoldsKey(foldsWorkspace()) : key);
  // Part AP — the board's run coordinator (REQ-TRACE-463..477): the SYSTEM actor of the `requirements.run.*` family. It claims
  // the scheduler's dispatches from the workspace service, starts each through the run host's `session.start` with the
  // elevation confined to that start (REQ-TRACE-470/471; the residues are stated in `requirements-runs.ts`), records the session
  // id on the run row the moment the host answers (REQ-TRACE-464), settles the row from the host's `run.result` (REQ-TRACE-477),
  // marks a run waiting on a person from its snapshots (REQ-TRACE-466), reaps after the host's exit (REQ-TRACE-476) and cancels
  // the board's runs when the last window closes (REQ-TRACE-464). Channel 10 is broadcast only after the service's committed reply.
  const requirementsRuns = createRequirementsRuns({
    currentWorkspace: () => { const w = activeWindow(); return w?.workspaceId && w.workspace !== '(no workspace)' ? canonicalPath(w.workspace) : undefined; },
    currentWorkspaceId: () => activeWindow()?.workspaceId,
    service: (root, r, bound) => services.get(root)?.link.request(r, bound),
    runHost: { request: (r, bound) => runHost.request(r, bound), onEvent: (fn) => runHost.onEvent(fn) },
    onRunHostExit: (fn) => { runHostChild.on('exit', (code) => fn(code ?? -1)); },
    preferences: { read: (key) => preferences.read(key), write: (key, value) => preferences.write(key, value) },
    mintSessionId: () => randomUUID(),
    broadcast: (payload) => { for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send(CHANNEL.requirementsChanged, payload); },
    log,
  });
  app.on('window-all-closed', () => { void requirementsRuns.quitAll('the last window closed'); });

  // A3: hoisted out of the builder below — `runCommand` calls this for whichever window opened the persona
  // window, and it closes over nothing per window (the window it measures is its argument).
  /**
   * Verification only: after a show, poll the window for the instant its renderer painted the first frame that carried a
   * whole-session update (`__rotarisPersonaPainted`, set after the snapshot's paint), and log the time from the show request.
   */
  const measurePersonaPaint = (persona: string, dlg: BrowserWindow, shownAt: number): void => {
    if (!capturing) return;
    let done = false;
    const poll = clocks.timers.every(millis(20), () => {
      if (dlg.isDestroyed() || done) { poll.cancel(); return; }
      void dlg.webContents.executeJavaScript('window.__rotarisPersonaPainted ?? null').then((v: unknown) => {
        if (done) return;
        const painted = v as { at: number; seq: number; agents: number } | null;
        if (painted && painted.at >= shownAt - 1) { done = true; poll.cancel(); log(`capture: persona "${persona}" first paint after show: ${Math.round(painted.at - shownAt)} ms (seq ${painted.seq}, ${painted.agents} agents)`); }
        else if (Date.now() - shownAt > 5_000) { done = true; poll.cancel(); log(`capture: persona "${persona}" first paint after show: not observed within 5 s`); }
      }).catch(() => { poll.cancel(); });
    });
  };

  const electronMainWindowAdapter = createElectronMainWindowAdapter({
    createWindow: (options) => {
      // R-091: the adapter's options say the window's size and chrome; its renderer is always built with the secure set and the
      // preload, whatever `options.webPreferences` carries (`mainWindowOptions` and the persona and terminal windows write the
      // same set, which is what lets `main-window-options.test.ts` read it without Electron).
      const win = new BrowserWindow({
        ...options,
        webPreferences: { ...secureWebPreferences(join(__dirname, '../preload/index.cjs')) },
      });
      // REQ-SHELL-121 on Windows: the desktop session's end emits no `before-quit`; each main window's `session-end` starts
      // the orderly shutdown, once (`SessionEndShutdown`, `exit.ts`).
      win.on('session-end', (event) => { void sessionEnd?.sessionEnding(event.reasons); });
      return win;
    },
    themeBackground,
    capturing,
    timers: { after: (delayMs, callback) => clocks.timers.after(millis(delayMs), callback) },
    loadMainWindow: async (win) => {
      const rowsProof = __ROTARIS_SEAMS__ && capturing && process.env['ROTARIS_ROWS_PROOF'] === '1';
      if (process.env['ELECTRON_RENDERER_URL']) await win.loadURL(rowsProof ? `${process.env['ELECTRON_RENDERER_URL']}?role=rows-proof` : process.env['ELECTRON_RENDERER_URL']);
      else await win.loadFile(join(__dirname, '../renderer/index.html'), rowsProof ? { query: { role: 'rows-proof' } } : undefined);
    },
    loadPersonaWindow: async (win, persona) => {
      const query = { role: 'persona', persona };
      if (process.env['ELECTRON_RENDERER_URL']) await win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${new URLSearchParams(query).toString()}`);
      else await win.loadFile(join(__dirname, '../renderer/index.html'), { query });
    },
    loadTerminalWindow: async (win) => {
      const query = { role: TERMINAL_WINDOW_ROLE };
      if (process.env['ELECTRON_RENDERER_URL']) await win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${new URLSearchParams(query).toString()}`);
      else await win.loadFile(join(__dirname, '../renderer/index.html'), { query });
    },
    relayAttach: (win) => relay.attach({ id: win.webContents.id, send: (channel, payload) => { if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload); } }),
    relayDetach: (wcId) => { relay.detach(wcId); },
    registerPresenter: (wcId) => {
      parentWindowIds.add(String(wcId));
      void runHost.request({ kind: 'presenter.register', windowId: String(wcId) }, millis(5_000)).catch(() => undefined);
    },
    revokePresenter: (wcId) => {
      parentWindowIds.delete(String(wcId));
      // PD-ORCH-005 clause 9: the run host's shutdown follows only after `window-all-closed` has waited on the checkpoint
      // operation (REQ-GIT-101). A revoke the quit causes says so, and what an agent asks in that gap waits for the quit
      // to withdraw it instead of meeting no presenter and being denied.
      void runHost.request({ kind: 'presenter.revoke', windowId: String(wcId), quitting: quitting() }, millis(5_000)).catch(() => undefined);
    },
    forgetTerminalFrames: (wcId) => terminalFrames.forget(wcId),
    closeConfirmed: (wcId) => { quit.closeConfirmed(wcId); },
    closeGuard: (wcId, guard) => { if (guard) closeGuards.set(wcId, guard); else closeGuards.delete(wcId); },
    /*
     * REQ-SHELL-119 guard 2 under OQ-361 (ruled 2026-10-20, PD-SHELL-009 revision 3): while main records a worktree
     * integration running, a person's close is refused by the informational "Integration in progress" box over the closing
     * window — for the closing window's own workspace while another main window stays (none asked for a window that holds
     * no workspace), and for the whole instance at the last window. A record that cannot be read allows with a `warn` line,
     * and the close goes on to guard 3. Main reads `noWorktreeIntegration` — it admits no integration while worktree
     * integration is deferred (REQ-GIT-083, REQ-GIT-125..135) — so the guard holds its place and refuses nothing yet.
     */
    integrationAllowsClose: (wcId, win) => integrationAllowsClose({
      othersStaying: () => anotherMainWindowStays(mainWindows.ordered(), wcId, (id) => quit.isClosing(id)),
      workspaceId: mainWindows.ordered().find((m) => m.wcId === wcId)?.workspaceId,
      running: noWorktreeIntegration,
      show: (box) => askBox(win.isDestroyed() ? null : win, box),
      log,
      warn: (m) => log(m, 'warn'),
    }),
    /*
     * REQ-STARTUP-046 / REQ-SHELL-119 guard 3 under PD-SHELL-009: a person's close of the last main window staying asks while
     * the run host counts a run active anywhere in the instance (`activeRunCloseBox`); the close of one of several asks while
     * the window's own workspace has a run active (`windowCloseBox`), and its Yes stops those runs before the close is
     * confirmed, so the stop reaches the run host before the window's presenter is revoked. The sessions it stopped are kept
     * (`QuitState.stoppedByClose`): their waits are the stop's to withdraw and their notices are held back. The box is shown
     * over the closing window.
     */
    confirmRunsAtClose: (wcId, win) => {
      const workspaceId = mainWindows.ordered().find((m) => m.wcId === wcId)?.workspaceId;
      return confirmActiveRunClose({
        othersStaying: () => anotherMainWindowStays(mainWindows.ordered(), wcId, (id) => quit.isClosing(id)),
        activeRuns: async () => {
          const active = await runHost.request({ kind: 'runs.active', workspaceId: '' }, millis(5_000)).catch(() => null);
          return active?.kind === 'runs.count' ? active.count : null;
        },
        workspaceRuns: workspaceId ? async () => {
          // The runs the Yes stops, counted with the stop's own predicate (`scope: 'stoppable'`).
          const active = await runHost.request({ kind: 'runs.active', workspaceId, scope: 'stoppable' }, millis(5_000)).catch(() => null);
          return active?.kind === 'runs.count' ? active.count : null;
        } : undefined,
        stopWorkspaceRuns: workspaceId ? async () => {
          const asked = quit.stopAsked();
          const r = await runHost.request({ kind: 'runs.stopWorkspace', workspaceId }, millis(5_000));
          if (r.kind !== 'runs.stopped') throw new Error(`the run host answered ${r.kind}`);
          quit.stoppedByClose(r.sessionIds, asked);
          log(`close: window ${wcId}'s close stopped ${r.sessionIds.length === 0 ? 'no run' : `session(s) ${r.sessionIds.join(', ')}`} before it closed (PD-SHELL-009)`);
        } : undefined,
        ask: (box) => askBox(win.isDestroyed() ? null : win, box),
        log,
      });
    },
    log,
    warn: (m) => log(m, 'warn'),
  });

  mainWindows = new MainWindows({
    /*
     * REQ-STARTUP-129/131 (hardening D2): a main window's diagnostics capture starts as the preference store stands when the
     * window is built, so a later choice reaches the windows built afterwards and never this one's (REQ-SHELL-163), and stops
     * when the window is gone.
     */
    adapter: {
      ...electronMainWindowAdapter,
      create: async (input) => {
        const built = await electronMainWindowAdapter.create(input);
        diagnostics.open(built.wcId, { level: preferences.read('diagnostics/level'), outputDir: preferences.read('diagnostics/outputDir'), workspace: input.workspace === '(no workspace)' ? null : input.workspace });
        return built;
      },
      disposeResources: (win, wcId, personaWindows, terminalWindows) => {
        diagnostics.close(wcId);
        electronMainWindowAdapter.disposeResources(win, wcId, personaWindows, terminalWindows);
      },
    },
    timers: { after: (delayMs, callback) => clocks.timers.after(millis(delayMs), callback) },
    currentDirectory: () => canonicalPath(process.cwd()),
    generalWorkspace,
    rememberedWorkspace: () => {
      const remembered = preferences.read('workspace/lastOpened');
      return typeof remembered === 'string' && remembered !== '' ? remembered : undefined;
    },
    isDirectory: (path) => { try { return statSync(path).isDirectory(); } catch { return false; } },
    canonicalPath,
    samePath,
    chooseProjectFolder: (win, startAt) => chooseProjectFolder(win, startAt),
    openWorkspace: (workspace) => openWorkspaceInner(workspace),
    // REQ-SHELL-021 gate 1 through the window's own question: a renderer that cannot answer it allows (PD-SHELL-010).
    closeGuard: (owner) => askRendererGuard(owner.win.webContents, {
      timers: { after: (delayMs, callback) => clocks.timers.after(millis(delayMs), callback) },
      warn: (m) => log(`main window ${owner.wcId}: ${m}`, 'warn'),
    })
      .then((proceed: unknown) => proceed !== false)
      .catch(() => true),
    // REQ-SHELL-021 gate 2 / REQ-STARTUP-053 gate 2 / REQ-WORKSPACE-012, asked for the requesting window's own workspace
    // (OQ-361, ruled 2026-10-20, PD-SHELL-009 revision 3; an unreadable record goes on to gate 3): no integration can run
    // until one is built (`integration-guard.ts`).
    integrationRunning: noWorktreeIntegration,
    activeRunCount: async (workspaceId) => {
      const active = await runHost.request({ kind: 'runs.active', workspaceId }, millis(5_000)).catch(() => null);
      return active?.kind === 'runs.count' ? active.count : null;
    },
    persistWorkspace: (workspace) => preferences.write('workspace/lastOpened', workspace),
    setupOwed: () => onboarding.owed(),
    raiseTransient: (windowId, kind, title, body, action) => {
      const owner = windowFor(windowId);
      if (owner) raiseTransient(owner, kind, title, body, action);
    },
    reportFailure: (windowId, title, audience) => {
      const owner = windowFor(windowId);
      if (audience === 'window' && owner) raiseTransient(owner, 'fail', title);
      else raiseNotice('error', title, undefined, undefined, undefined, null);
    },
    log,
    // R-091 (hardening §3.2 row 5): a main window's renderer lost — reloaded once, or left after a second loss within the bound,
    // or a reload that failed — is told by ONE persistent error notice per loss, its words in `renderer-loss-notice.ts`.
    rendererLost: (window, loss, outcome, error) => {
      void notices.report({ ...rendererLossNotice(loss, outcome, window, error), project: projectOfWindow(window) });
    },
    // OQ-476 (ruled 2026-11-04): `killed` is reloaded and told like a crash now, so a renderer lost once the quit has begun
    // is left to the quit, as OQ-462 rules for a child (`QuitState.ending`).
    quitting: () => quit.ending(),
    // REQ-TOOLS-063/064: a request queued behind a closing window's dialog is never shown there, and the run host no
    // longer bounds its wait, so main says so — REQ-TOOLS-058's presenter-error denial — rather than leave it to hang.
    // PD-ORCH-005 clause 9: a quit's closing windows answer nothing; the run host's shutdown withdraws the request.
    unshownApprovals: (approvals) => {
      // PD-SHELL-009: one its window's close stopped the run of is the stop's to withdraw, as the quit's is.
      for (const approval of quit.unshownToReport(approvals, quitting())) void runHost.request({ kind: 'approval.shown', requestId: approval.request_id, ok: false, error: 'its main window closed before it was shown' }, millis(5_000)).catch(() => undefined);
    },
    // REQ-STARTUP-043/114: the update check, initiated from the post-show activation of every main window and nowhere else.
    // REQ-STARTUP-165 (c): the finding held from the pre-window phase is raised here, after the window is painted, on the
    // update offer's surface at warning severity — once per run, which its key holds however many windows are shown.
    postShowActivation: (window) => {
      if (!firstShowSaid) {
        firstShowSaid = true;
        const helloState = !runHostReadySettled ? 'still awaited' : runHost.endedWith === null ? 'answered' : 'missed or lost';
        log(`main window ${window.wcId} shown ${Math.round(clocks.monotonic.now() - runHostForkedAt)} ms after the run host's fork; its hello ${helloState} (OQ-473)`);
      }
      if (preparationFinding !== undefined) {
        void notices.report({ ...preparationNotice(preparationFinding), project: null }).then((r) => { if (r.shown) log(`launch preparation: warning notice #${r.id} raised after the show (REQ-STARTUP-165 (c))`); });
      }
      void updater.activate({ windowId: window.wcId });
      void providerLaunchCheck();
    },
    // REQ-WORKSPACE-013: a workspace no window holds any more has its initialization run cancelled, and nothing recorded.
    workspaceClosed: (workspace) => { initialization.close(canonicalPath(workspace)); },
    // ADR-0037 Tier B / REQ-CONFIG-262: the window's DOCUMENT is gone — it closed, or its renderer was lost. A close
    // runs no React cleanup, so a Settings form the window had open would otherwise keep outranking the file at the
    // next run start. The arbiter decides whether this was the last holder (`live-state.ts`).
    // PD-NOTIFY-002 clause 5: nothing is announced to a document that is going; its successor asks for the list again.
    liveStateLost: (wcId) => { liveState.gone(wcId); noticeWindows.deaf(wcId); },
    // PD-LIBRARY-002 revision 2 (e): a window that opens a workspace is told the activity as it stands, its own pending
    // retrospective among it, rather than waiting for the next publication.
    workspaceOpened: (window) => { sendImprovementActivity(window.win, window.workspaceId, improvementCoordinator.current()); },
    // A request main asks ONE main window's renderer, once it listens for it (`MainWindows.focusSession`/`openProjectInit`):
    // channel 16 focuses a notice's session there (PD-SHELL-001 revision 3, OQ-292), channel 15 opens Settings › Project
    // (PD-WORKSPACE-005).
    deliver: (window, request) => {
      if (window.win.isDestroyed()) return;
      if (request.kind === 'session-focus') {
        relay.count(CHANNEL.sessionFocus);
        window.win.webContents.send(CHANNEL.sessionFocus, { v: CONTRACT_SCHEMA_VERSION, sessionId: request.sessionId });
      } else {
        relay.count(CHANNEL.projectInitOpen);
        window.win.webContents.send(CHANNEL.projectInitOpen, { v: CONTRACT_SCHEMA_VERSION, workspace: window.workspace });
      }
    },
  });
  /**
   * REQ-SHELL-109: "when a stream changes while the window is closed, the preference is on, and that stream is running,
   * the terminal window opens without taking keyboard focus. The window is never auto-opened for a stream that has
   * already exited." A stream's changes are its `meta` frames (REQ-SHELL-105); the running flag on the frame is what
   * decides, and only the followed session's streams count — a frame of another session's stream is not this window's.
   */
  runHost.onEvent((e) => {
    if (e.kind !== 'publish.terminal' || e.payload.kind !== 'meta' || e.payload.meta?.running !== true) return;
    // A3: the frame belongs to a session, and the window that auto-opens for it is the window watching that
    // session — never "the" main window, which with two open would auto-open a terminal over the wrong project.
    const owner = ownerOf(e.payload.sessionId);
    if (!owner) return;
    if (owner.terminalWindows.isOpen() || e.payload.sessionId !== (owner.terminalWindows.followed() ?? owner.followedSessionId)) return;
    if (preferences.read(TERMINAL_AUTO_OPEN_PREFERENCE) !== true) return;
    log(`terminal window auto-opening for ${e.payload.streamId} (REQ-SHELL-109)`);
    void owner.terminalWindows.open({ automatic: true, streamId: e.payload.streamId }).catch((cause: unknown) => log(`terminal window auto-open failed: ${String(cause)}`));
  });
  /** The five `window.*` commands of the terminal window (contracts `terminal.ts`); dispatched from `runCommand`'s terminal case block. */
  const terminalWindowCommand = async (req: TerminalWindowCommand, senderId: number): Promise<CommandOutcome> => {
    switch (req.kind) {
      case 'window.openTerminal': {
        // REQ-SHELL-080/081/085: open or raise, as a request (REQ-SHELL-161); the stream is brought forward when retained.
        // A3: the asking main window's own terminal window — REQ-SHELL-081 is "exactly one per main window".
        const asking = windowFor(senderId) ?? activeWindow();
        if (!asking) return { ok: false, code: 'window.notMain', headline: t('main.commandDispatch.noMainWindowIsOpen') };
        const r = await asking.terminalWindows.open({ automatic: false, streamId: req.streamId ?? null });
        const value: TerminalWindowOpened = { opened: true, reused: r.reused };
        return { ok: true, value };
      }
      case 'window.terminalPayload': {
        // A3: this command comes FROM the terminal window, so its owner is found through the registries.
        const owner = ownerOfAuxiliary(senderId);
        if (!owner?.terminalWindows.bySender(senderId)) return { ok: false, code: 'window.unknown', headline: t('main.index.thisWindowIsNotTheTerminal') };
        const value: TerminalWindowPayload = { sessionId: owner.terminalWindows.followed() ?? owner.followedSessionId, focusStream: owner.terminalWindows.takeFocus(senderId), autoOpen: preferences.read(TERMINAL_AUTO_OPEN_PREFERENCE) === true };
        return { ok: true, value };
      }
      case 'window.terminalSession': {
        // Only the main window follows a session; a terminal or persona window reporting one is refused.
        const reporting = windowFor(senderId);
        if (reporting === undefined) return { ok: false, code: 'window.notMain', headline: t('main.index.onlyTheMainWindowReportsTheSession') };
        const reopened = await reporting.terminalWindows.onSessionChange(req.sessionId);
        return { ok: true, value: { reopened } };
      }
      case 'window.terminalAutoOpen': {
        await preferences.write(TERMINAL_AUTO_OPEN_PREFERENCE, req.value);
        log(`terminal auto-open preference ${req.value ? 'on' : 'off'} (REQ-SHELL-109)`);
        return { ok: true };
      }
      case 'window.showWorkspace': {
        // REQ-SHELL-083's "Go to Workspace": the main window switches to the Workspace view and is surfaced, as a request (REQ-SHELL-161).
        // A3: the command comes FROM a terminal window, so the window to surface is the one that owns it. With two
        // open, "the main window" would raise the other project's window over the one the user asked from.
        const home = ownerOfAuxiliary(senderId) ?? windowFor(senderId) ?? activeWindow();
        if (!home) return { ok: false, code: 'window.notMain', headline: t('main.commandDispatch.noMainWindowIsOpen') };
        void home.win.webContents.executeJavaScript('typeof window.__rotarisShowWorkspace === "function" ? window.__rotarisShowWorkspace() : false').catch(() => undefined);
        if (home.win.isMinimized()) home.win.restore();
        if (!home.win.isVisible()) home.win.show(); else home.win.focus();
        return { ok: true };
      }
    }
  };

  /*
   * Verification seams for an unattended run (only with ROTARIS_CAPTURE_PNG set, and compiled out of a packaged build): the
   * save and open dialogs answer from the environment and every message box is logged with its text and answered from
   * ROTARIS_CAPTURE_ANSWERS in order. A user-driven run never enters these branches. A block comment, not a doc comment:
   * the bundle keeps a doc comment, and the seam check reads the bundle's text.
   */
  const scriptedAnswers = (__ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_ANSWERS'] ?? '' : '').split(',').filter((s) => s.length > 0).map(Number);
  /**
   * A3 — every one of these takes the window it is to be shown over. They had all closed over the one main
   * window, which is invisible as a bug until there are two: a modal parented onto the other window blocks a
   * window the user is not looking at, and `REQ-SHELL-164` holds the product answerable for what it hands the
   * host dialog. The parent is the window whose command asked, which `runCommand` now resolves (REQ-SHELL-020).
   *
   * All five use the ASYNCHRONOUS form, which ADR-0019 makes an application-wide prohibition rather than a
   * preference: a `…Sync` dialog on main stops every timer and every IPC reply for as long as it is open,
   * which lapses the presenter registration and silently denies the user's own agent's tool calls.
   */
  const chooseSave = async (parent: BrowserWindow, opts: Electron.SaveDialogOptions): Promise<string | null> => {
    const forced = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_BACKUP_TO'] : undefined;
    if (forced) { log(`capture: save dialog "${opts.title}" → ${forced}`); return forced; }
    const r = await dialog.showSaveDialog(parent, opts);
    return r.canceled || !r.filePath ? null : r.filePath;
  };
  // Part U: ROTARIS_CAPTURE_SAVE_PATH answers the EXPORT save dialogs (REQ-SESSION-189/199) in a scripted launch — a
  // separate seam from the backup's, so a proof can exercise both in one launch; verification only.
  // The seam takes `;;`-separated paths, consumed in order, so one launch can take several exports.
  const scriptedSavePaths = (__ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_SAVE_PATH'] ?? '' : '').split(';;').map((s) => s.trim()).filter((s) => s !== '');
  const chooseExportPath = async (parent: BrowserWindow, opts: Electron.SaveDialogOptions): Promise<string | null> => {
    const forced = scriptedSavePaths.shift();
    if (forced) { log(`capture: save dialog "${opts.title}" → ${forced}`); return forced; }
    const r = await dialog.showSaveDialog(parent, opts);
    return r.canceled || !r.filePath ? null : r.filePath;
  };
  const chooseOpen = async (parent: BrowserWindow, opts: Electron.OpenDialogOptions): Promise<string | null> => {
    const forced = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_RESTORE_FROM'] : undefined;
    if (forced) { log(`capture: open dialog "${opts.title}" → ${forced}`); return forced; }
    const r = await dialog.showOpenDialog(parent, opts);
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]!;
  };
  // ROTARIS_CAPTURE_DIRECTORY: the folder chooser's answer; verification only.
  const chooseDirectory = async (parent: BrowserWindow, opts: Electron.OpenDialogOptions): Promise<string | null> => {
    const forced = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_DIRECTORY'] : undefined;
    if (forced) { log(`capture: folder chooser "${opts.title}" → ${forced}`); return forced; }
    const r = await dialog.showOpenDialog(parent, opts);
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]!;
  };
  /*
   * REQ-WORKSPACE-151 (ADR-0063) — the "Load skill file…" chooser. The product is answerable for what it hands
   * the host (REQ-SHELL-164): the title, the initial location, the restriction, and interpreting every answer
   * the dialog can return; a dismissal by any host-offered means returns no selection and changes nothing.
   *
   * **`openFile` on win32 and linux, both properties on darwin.** The requirement asks for a chooser restricted
   * to "a SKILL.md file **or** a directory containing one", and Electron's two properties are mutually exclusive
   * on those two hosts — only macOS honours both at once. Logged as OQ-59. Nothing the specification states is
   * unreachable: the directory form of REQ-WORKSPACE-057 is still accepted through the typed `/skill <path>`
   * command, which needs no dialog at all.
   *
   * `ROTARIS_CAPTURE_SKILL_FILE` takes `;;`-separated answers consumed in order, so one launch can exercise a
   * selection and a dismissal; the literal `(cancel)` is a dismissal. Verification only.
   */
  const scriptedSkillFiles = (__ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_SKILL_FILE'] ?? '' : '').split(';;').map((s) => s.trim()).filter((s) => s !== '');
  const chooseSkillFile = async (parent: BrowserWindow, startAt: string): Promise<string | null> => {
    const forced = scriptedSkillFiles.shift();
    if (forced) { log(`capture: skill file chooser → ${forced}`); return forced === '(cancel)' ? null : forced; }
    const r = await dialog.showOpenDialog(parent, {
      title: t('main.index.loadASkillFile'),
      defaultPath: startAt,
      properties: process.platform === 'darwin' ? ['openFile', 'openDirectory'] : ['openFile'],
      filters: [{ name: t('main.index.skillDocument'), extensions: ['md'] }],
    });
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]!;
  };
  // A3: the id `session.newId` last minted (PD-SHELL-019) is a field of the window record — a second window's
  // `/new worktree` must not consume the first window's minted id.
  const askBox = async (parent: BrowserWindow | null, opts: Electron.MessageBoxOptions): Promise<number> => {
    if (capturing && scriptedAnswers.length > 0) {
      const answer = scriptedAnswers.shift()!;
      log(`capture: message box "${opts.title}" | ${opts.message} | ${opts.detail ?? ''} | buttons ${JSON.stringify(opts.buttons)} default ${opts.defaultId} → answered ${answer} (${opts.buttons?.[answer]})`);
      return answer;
    }
    return (parent === null ? await dialog.showMessageBox(opts) : await dialog.showMessageBox(parent, opts)).response;
  };

  /**
   * Stage B — REQ-NOTIFY-013 / REQ-SHELL-112: a transient belongs to ONE window's stack, so it is sent to that
   * window's renderer rather than through `relay.broadcast`. The store's broadcast is right for a PERSISTENT
   * notice (ADR-0049 makes that one per process), but a reminder about a chooser THIS window showed, or the
   * decline of a request this window raised, must not appear over another project's window.
   *
   * ADR-0052's per-channel counter is kept honest through `relay.count`, which exists for exactly this case — a
   * delivery made outside `relaySequenced` and `broadcast`, as `main/terminal.ts` does for channel 3.
   */
  const raiseTransient = (w: MainWindowState, kind: 'info' | 'ok' | 'warn' | 'fail', title: string, body?: string, action?: AcknowledgementAction): void => {
    if (w.win.isDestroyed()) return;
    relay.count(CHANNEL.acknowledgementPublish);
    w.win.webContents.send(CHANNEL.acknowledgementPublish, { v: CONTRACT_SCHEMA_VERSION, kind, title, ...(body === undefined ? {} : { body }), ...(action === undefined ? {} : { action }) });
  };

  /**
   * REQ-WORKSPACE-009 / REQ-SHELL-011: the platform's own folder chooser, titled "Open a project folder",
   * restricted to directories, pointed at the current workspace or else the user's home directory.
   *
   * ADR-0019's prohibition applies here as everywhere — the ASYNCHRONOUS form only. REQ-SHELL-164 fixes what the
   * product is answerable for (the title, the restriction to directories, the initial location, and the reading of
   * every answer the dialog can return) and makes a dismissal by ANY means the host offers — Cancel, Escape, the
   * window close control, a platform gesture — the identical answer, which `showOpenDialog` reports as `canceled`.
   *
   * What comes back is CANONICAL (REQ-STARTUP-163's rule, through `canonicalPath`): every later comparison and the
   * stored preference must be the resolved form, never the spelling the host dialog happened to hand back.
   */
  const chooseProjectFolder = createElectronProjectFolderChooser({
    forcedAnswers: __ROTARIS_SEAMS__ ? process.env['ROTARIS_CAPTURE_PROJECT_FOLDER'] : undefined,
    homeDirectory: homedir,
    canonicalPath,
    showOpenDialog: (parent, options) => dialog.showOpenDialog(parent, options),
    log,
  });

  /**
   * REQ-SESSION-201's restore and OQ-281's deliberate new store, as main conducts them (`store-resolution.ts`): every question
   * before anything is changed, cancel the default everywhere, and the work in the workspace service. ADR-0058's identifier
   * cases and ESC-26's confirmation; D9's foreign rows as one condition with the risk stated. Both are admitted while the
   * window's open holds `workspace.store-missing` (OQ-281, ruled 2026-10-14 under R-072).
   */
  const storeFlowDeps: StoreFlowDeps<MainWindowState> = {
    canonicalPath,
    service: (root) => services.get(root)?.link,
    runHost,
    heldRefusal: (root) => storeRefusals.get(root)?.held,
    chooseArtifact: (w) => chooseOpen(w.win, { title: t('main.index.restoreASessionStoreBackup'), properties: ['openFile'], filters: [{ name: t('main.index.rotarisSessionStoreBackup'), extensions: ['tar'] }] }),
    ask: (w, box) => askBox(w.win, box),
    raiseNotice: (severity, headline, detail) => raiseNotice(severity, headline, detail),
    reopen: (root, w) => openWorkspace(root, w),
  };
  const restoreFlow = (w: MainWindowState): Promise<CommandOutcome> => restoreStoreFlow(w, storeFlowDeps);
  const establishFlow = (w: MainWindowState): Promise<CommandOutcome> => establishStoreFlow(w, storeFlowDeps);

  /**
   * ADR-0039's desktop flow (REQ-GIT-091..100), conducted here: the rows and the liveness verdict from the run host, the
   * Git from the workspace service, the outcome recorded through the run host. ONE desktop checkpoint operation is in
   * flight at a time (REQ-GIT-091) — a second is declined with code `checkpoint.busy` and the renderer shows the toast
   * or retries a listing once after 150 ms (REQ-GIT-095). Every refusal is a returned value (REQ-GIT-052).
   */

  /**
   * A4 — the inventory `main()` hands the command facets (`./commands/`). It was the closure this
   * function was written inside; naming it is what lets a facet declare the slice it needs and a test
   * stand in for the rest. Nothing is copied: every member is the same object main itself holds.
   */
  /** REQ-GIT-101: written by the checkpoint commands, read by the quit path below and by nothing else. */
  const checkpointOp: { current: Promise<unknown> | null } = { current: null };
  const commandContext: CommandContext = {
    log, clocks, capturing, layout, processes,
    runHost, services, relay,
    mainWindows, windowFor, ownerOfAuxiliary, dialogs, dialogPayloads, liveState,
    pauseWindows, pausePayloads, presentPause, reviewPayloads, authRecovery, authRecoveryPayloads, runFailures,
    measurePersonaPaint, terminalWindowCommand, surface,
    notices, noticeWindows, raiseNotice, recoveryFor, configFatal, raiseTransient: (w, kind, title, body) => raiseTransient(w, kind, title, body), announceRepairs, updater,
    providers, healthCache, providerPayloads, providerChoices, providerSignIns, openSignInPage, providerRows, presentProvider, afterProviderChange, dictationCredential,
    firstLaunchSetup: onboarding, raiseNoProviderNotice,
    preferences, diagnostics, currentTheme: () => currentTheme, setTheme: (name) => (currentTheme = resolveTheme(name)), themeBackground, requirementsPreferenceKey, userDirs: dirs,
    initialization, libraryRevision, requirementsRuns, improvementUndo, improvementRuns,
    enqueueImprovement: (job) => improvementCoordinator.enqueue(job),
    retrospectivePending: (workspaceId) => improvementCoordinator.retrospectivePending(workspaceId),
    improvementActivity: () => improvementCoordinator.current(),
    chooseSave, chooseExportPath, chooseDirectory, chooseSkillFile,
    openHookReview, restoreFlow, establishFlow, checkpointOp, quitting, authFallback,
    withdrawnByClose: (sessionId) => quit.withdrawnByClose(sessionId),
    storeRefusal: (workspace) => storeRefusals.get(canonicalPath(workspace))?.held,
    /**
     * REQ-MCP-124 (ADR-0067), the shared fence's read: the workspace open RIGHT NOW — the named window's, else the active
     * window's (the surface speaks for no window). The desktop `session.start` and the MCP surface's `rotaris_start_run`
     * both read it through `startSessionRun`, so a workspace switched between validation and admission refuses the start.
     */
    openWorkspaceRead: async (wcId) => {
      const view = wcId === null ? activeWindow() : mainWindows.forSender(wcId);
      if (view === undefined || view.workspaceId === undefined || view.workspace === '(no workspace)') return null;
      return { workspaceId: view.workspaceId, workspace: view.workspace };
    },
    // R-091 (hardening §3.2 row 4): `window.reload`, the render-failure boundary's one action — the sender's own page, loaded again.
    reloadWindow: (senderId) => {
      // A main window reloads through `MainWindows`, which hands the reloaded renderer the session it followed (REQ-SHELL-020).
      if (mainWindows.forSender(senderId) !== undefined) return mainWindows.reload(senderId, 'its renderer asked ("Reload this window", R-091)');
      const target = BrowserWindow.getAllWindows().find((b) => !b.isDestroyed() && b.webContents.id === senderId);
      if (target === undefined || target.webContents.isDestroyed()) return false;
      log(`window ${senderId} reloaded at its renderer's request ("Reload this window", R-091)`);
      target.webContents.reload();
      return true;
    },
  };
  /**
   * ADR-0067 / REQ-MCP-127: the inbound listener's own `utilityProcess`, forked from the one shipped binary as the run host
   * is. It is forked ONCE, at the first enable (`inbound.enable`), and lives until the application ends: main holds the
   * exposure, and the process holds the socket bound to loopback on an ephemeral port (REQ-MCP-119).
   */
  let inboundChild: UtilityProcess | null = null;
  let inboundLink: InboundListenerLink | null = null;
  const inboundExposure = new InboundExposure();
  const inboundRuns = new InboundSurfaceRuns();
  const inboundLog = (m: string, level: 'info' | 'warn') => log(m, level);
  /**
   * REQ-MCP-123/125/128 (BLOCKER C/D of the review, 2026-11-25): the surface's status read. The run host's `session.list`
   * carries the state and the waiting-on-a-person fact; the STOP REASON is not held in a map of its own (a per-session map
   * counted every run's result against one cap and let a desktop run evict or displace a live handle's reason) — it lives
   * with the handle and is fed from the product's own publications, below.
   */
  const inboundStatus = createInboundStatusReader({ request: (req, bound) => runHost.request(req, bound), log: (m) => log(m, 'warn') });

  /**
   * REQ-MCP-123/124: the surface's four run tools (PD-MCP-005, PD-MCP-007), answered in main (where the trusted desktop state and the run slot live).
   * `readStatus` reads the run's state from the run host's listing for its workspace — the product's own read, in the
   * product's own vocabulary (REQ-MCP-123/130).
   */
  const runHostProjection: SessionStartDeps = {
    log, runHost, services, mainWindows, notices, raiseNotice, recoveryFor, configFatal,
    storeRefusal: (workspace) => storeRefusals.get(canonicalPath(workspace))?.held,
    openWorkspaceRead: async (wcId) => {
      const view = wcId === null ? activeWindow() : mainWindows.forSender(wcId);
      if (view === undefined || view.workspaceId === undefined || view.workspace === '(no workspace)') return null;
      return { workspaceId: view.workspaceId, workspace: view.workspace };
    },
    confinementNotice: confinementRefusalNotice,
  };
  /*
   * PD-ORCH-024 (R-137) — the project chat's main-side coordinator (`project-chat.ts`). It starts what the run host's
   * ledger queued through the SAME start coordinator the composer and the external surface use, as a background start
   * for the window holding the ask's workspace (clause 3); it records a `run.result` for a session the chat started as
   * that session's report (clause 5); and it tells every window the ledger moved, by a revision each re-reads on (channel
   * 18). The bound on a start is the external surface's, above the run host's own credential lease, so a healthy host
   * that leases slowly is not read as a no-reply.
   */
  const windowHolding = (workspaceId: string): MainWindowState | undefined => mainWindows.ordered().find((view) => view.workspaceId === workspaceId && view.workspace !== '(no workspace)');
  let projectChatRevision = 0;
  const projectChat = createProjectChat({
    runHost: { request: (r, bound) => runHost.request(r, bound) },
    rootOf: (workspaceId) => { const view = windowHolding(workspaceId); return view === undefined ? undefined : canonicalPath(view.workspace); },
    start: ({ workspaceId, prompt, sessionId }) => {
      const view = windowHolding(workspaceId);
      if (view === undefined) return undefined;
      return startSessionRun(runHostProjection, { workspaceId, workspaceRoot: view.workspace, prompt, sessionId, window: view, background: true, hostStartBoundMs: INBOUND_START_BOUND_MS });
    },
    mintSessionId: () => randomUUID(),
    changed: () => { projectChatRevision += 1; relay.broadcast(CHANNEL.projectChatChanged, { v: CONTRACT_SCHEMA_VERSION, revision: projectChatRevision }); },
    log: (m, level) => log(m, level ?? 'info'),
  });
  runHost.onEvent((e) => { if (e.kind === 'run.result') void projectChat.runEnded(e.sessionId, e.result).catch((cause: unknown) => log(`project chat: a run's end could not be reported (${String(cause)})`, 'warn')); });

  /*
   * PD-WORKSPACE-012 (R-140) — the workspace change an agent asked for (`agent-workspace-switch.ts`). The ask is held
   * while the run goes on and carried out at the run's own terminal `run.result`: the window holding the session's
   * workspace is replaced through REQ-SHELL-021's gates, and the session the agent asked for is started there through
   * the same start coordinator every other start uses, as a start made for the window, which is then asked to follow
   * it (channel 16, held while the new window loads).
   */
  agentWorkspaceSwitch = createAgentWorkspaceSwitch({
    canonicalPath,
    isDirectory: (path) => { try { return statSync(path).isDirectory(); } catch { return false; } },
    switchFrom: (from, target) => mainWindows.switchFrom(from, target),
    start: async (wcId, prompt, profileName) => {
      const view = mainWindows.forSender(wcId);
      if (view === undefined || view.workspaceId === undefined || view.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.index.theNewProjectsWindowHoldsNo') };
      const outcome = await startSessionRun(runHostProjection, { workspaceId: view.workspaceId, workspaceRoot: view.workspace, prompt, profileName, window: view, background: true, hostStartBoundMs: INBOUND_START_BOUND_MS });
      const sessionId = outcome.ok ? (outcome.value as { sessionId?: string } | undefined)?.sessionId : undefined;
      if (sessionId !== undefined) log(`the session an agent asked for in ${view.workspace} is ${sessionId}; window ${wcId}'s focus was ${mainWindows.focusSession(wcId, sessionId)} (PD-WORKSPACE-012)`);
      return outcome;
    },
    raiseNotice: (severity, headline, detail, project) => { raiseNotice(severity, headline, detail, undefined, undefined, project); },
    log: (m, level) => log(m, level ?? 'info'),
  });
  runHost.onEvent((e) => { if (e.kind === 'run.result') void agentWorkspaceSwitch.runEnded(e.sessionId, e.result.execution_status).catch((cause: unknown) => log(`an agent's workspace change could not be carried out (${String(cause)})`, 'warn')); });

  /*
   * PD-GIT-004 (R-143) — the worktree moves an agent asked for (`agent-worktree.ts`). The tree is made or checked through
   * the same `bindWorktree` the start coordinator uses, held while the run goes on, and the session is moved at its run's
   * own terminal `run.result` by the run host, which owns the record; the session then continues with the agent's prompt.
   */
  const serviceOf = (root: string) => services.get(canonicalPath(root));
  const noService = (root: string): ProcessReply => ({ kind: 'refused', code: 'workspace.none', headline: `no workspace service is running for ${root}` });
  agentWorktree = createAgentWorktree({
    canonicalPath,
    bind: async (root, request) => {
      const svc = serviceOf(root);
      if (!svc) return { ok: false, code: 'workspace.none', headline: `no workspace service is running for ${root}` };
      return bindWorktree(svc.link, root, request);
    },
    remove: async (root, path) => { const svc = serviceOf(root); return svc ? svc.link.request({ kind: 'worktree.remove', workspaceRoot: root, path, force: false }, millis(60_000)) : noService(root); },
    rebind: (sessionId, worktree) => runHost.request({ kind: 'session.rebindWorktree', sessionId, worktree }, millis(10_000)),
    continueSession: (sessionId, prompt) => runHost.request({ kind: 'session.prompt', sessionId, prompt }, millis(INBOUND_START_BOUND_MS)),
    raiseNotice: (severity, headline, detail, session) => { raiseNotice(severity, headline, detail, undefined, session.id, session.project); },
    log: (m, level) => log(m, level ?? 'info'),
  });
  runHost.onEvent((e) => { if (e.kind === 'run.result') void agentWorktree.runEnded(e.sessionId, e.result.execution_status).catch((cause: unknown) => log(`an agent's worktree move could not be carried out (${String(cause)})`, 'warn')); });

  /*
   * PD-ORCH-025 (R-143) — the separate session an agent asked for (`agent-sessions.ts`): a background start, as the project
   * chat's, for the window holding the asking session's workspace, always in a worktree of its own.
   */
  agentSessions = createAgentSessions({
    canonicalPath,
    start: async (workspaceRoot, prompt, branch, profileName) => {
      const view = mainWindows.ordered().find((w) => w.workspace !== '(no workspace)' && canonicalPath(w.workspace) === workspaceRoot);
      if (view === undefined || view.workspaceId === undefined) return { ok: false, code: 'workspace.none', headline: t('main.index.noWindowHoldsThisProjectAny') };
      const sessionId = randomUUID();
      const isolation = { branch: branch ?? defaultSessionBranch(sessionId) };
      const outcome = await startSessionRun(runHostProjection, { workspaceId: view.workspaceId, workspaceRoot: view.workspace, prompt, profileName, sessionId, isolation, window: view, background: true, hostStartBoundMs: INBOUND_START_BOUND_MS });
      return outcome.ok ? { ok: true, value: { ...(outcome.value as { sessionId: string }), branch: isolation.branch } } : outcome;
    },
    log: (m, level) => log(m, level ?? 'info'),
  });
  runHost.onEvent((e) => { if (e.kind === 'run.result') agentSessions.runEnded(e.sessionId); });

  /**
   * REQ-MCP-124/126 (REWORK 4, 2026-11-25): the workspace open RIGHT NOW, read SYNCHRONOUSLY. The admission reserves the
   * slot (handle, session id, workspace) in ONE synchronous step before any `await`, so a start that is refused for want
   * of a workspace leaves no work and no reservation behind. The inbound path has no window of its own, so this reads the
   * active window's workspace exactly as the shared fence's `openWorkspaceRead(null)` does.
   */
  const openWorkspaceNow = (): { readonly workspaceId: string; readonly workspace: string } | null => {
    const view = activeWindow();
    if (view === undefined || view.workspaceId === undefined || view.workspace === '(no workspace)') return null;
    return { workspaceId: view.workspaceId, workspace: view.workspace };
  };
  const inboundCoordinator = createInboundCoordinator({
    resolveProfile: (root, requested) => chooseRunProfile(dirs.config, root, requested),
    start: runHostProjection,
    runs: inboundRuns,
    closePause: (sessionId) => {
      const dialog = pauseWindows.get(sessionId);
      if (dialog && !dialog.isDestroyed()) dialog.close();
    },
    openWorkspaceNow,
    readStatus: (workspaceId, sessionId) => inboundStatus.readStatus(workspaceId, sessionId),
    // MAJOR (REWORK 4, 2026-11-25): the ONE bounded reconcile, re-armed while the run is live, ends a run whose terminal
    // write failed (its durable image stays busy with nothing running it) on a DEFINITE reading and never on a clock.
    schedule: (fn, after) => { clocks.timers.after(after, fn); },
  });
  /**
   * REQ-MCP-126: the run's own end releases the single-run slot, whether it ended on its own or was stopped, and its
   * reason is kept with the handle (BLOCKER D).
   *
   * REQ-MCP-123/126 (BLOCKER B/C, 2026-11-25): the product's own state (`publish.snapshot`, whose record carries
   * `executionStatus` and `stopReason`) settles the slot and the reason for the two cases a `run.result` does not cover:
   * a held attempt whose host answered late (the session appears), and a run that left the busy set WITHOUT a terminal
   * result — a desktop cancel at the plan gate or the message limit (`execution_status: 'paused'`, `stop_reason:
   * 'user_cancelled'`). `inbound-status.ts`'s `stoppedSession` reads exactly those two fields off the published record.
   *
   * MAJOR (REQ-MCP-126): the run host's `exit` releases the slot too (a crash takes the externally started run with it),
   * exactly as the board's coordinator reaps on the same event (`requirements-runs.ts`).
   */
  runHost.onEvent((e) => {
    if (e.kind === 'run.result') inboundRunEnded(inboundRuns, e.sessionId, e.result.stop_reason, e.result.execution_status, e.result.answer ?? null);
    // MAJOR 2(a) (REQ-MCP-123/126, 2026-11-25): through the coordinator's own entry point, so a snapshot that CONFIRMS a
    // start whose reply was lost also arms the one reconcile (a failed terminal write then still frees the slot).
    else if (e.kind === 'publish.snapshot') { const o = stoppedSession(e.payload); inboundCoordinator.observeSnapshot(o.sessionId, o.state); }
  });
  runHostChild.on('exit', () => { inboundRunHostExited(inboundRuns); });

  /*
   * PD-MCP-006 / ADR-0069 — the ACP surface: the persisted switch, the endpoint utility process (forked on the first
   * switch-on), the owner-only endpoint record a `rotaris --acp` bridge reads, and the coordinator that holds every rule
   * (`acp-surface.ts`, `acp-sessions.ts`). A first prompt is a background start for the window holding the session's
   * workspace through the one start coordinator, as the project chat's is; every later act is the desktop's own request.
   */
  const acpRunHost = (request: RunHostRequest, late?: (reply: ProcessReply) => void): Promise<ProcessReply> => {
    const bound = request.kind === 'session.prompt' || request.kind === 'session.resume' ? INBOUND_START_BOUND_MS : 10_000;
    return runHost.request(request, millis(bound), late).catch((cause: Error) => ({ kind: 'refused' as const, code: 'run-host.unreachable', headline: t('main.authRecovery.theRunHostDidNotAnswer'), detail: cause.message }));
  };
  const acpSurface = createAcpSurface({
    log: (m, level) => log(m, level ?? 'info'),
    timers: clocks.timers,
    pid: process.pid,
    now: () => toIsoUtc(clocks.wall.instant()),
    preference: { get: () => preferences.read(ACP_ENABLED_PREFERENCE), set: (on) => { void preferences.write(ACP_ENABLED_PREFERENCE, on); } },
    fork: () => {
      const child = utilityProcess.fork(join(__dirname, 'acp-endpoint.js'), [], { serviceName: ACP_ENDPOINT_SERVICE_NAME });
      child.once('spawn', () => log(`acp endpoint forked (pid ${child.pid ?? '?'}); ADR-0069 point 5`));
      return { port: portOfChild(child), onExit: (fn) => { child.on('exit', fn); }, kill: () => { child.kill(); } };
    },
    place: () => placeAcpEndpoint({ platform: process.platform, pid: process.pid, dataDir: dirs.data, tempDir: tmpdir(), runtimeDir: process.env['XDG_RUNTIME_DIR'] }),
    release: releaseAcpPlacement,
    mintToken: () => mintAcpToken(),
    writeRecord: (record, recordProtector) => writeAcpEndpointRecord(dirs.data, record, recordProtector),
    removeRecord: () => { removeAcpEndpointRecord(dirs.data); },
    protector,
    coordinator: {
      openWorkspaces: () => mainWindows.ordered().filter((view) => view.workspaceId !== undefined && view.workspace !== '(no workspace)').map((view) => ({ workspaceId: view.workspaceId!, root: canonicalPath(view.workspace), wcId: view.wcId })),
      checkAttach: async (root, path) => {
        const svc = services.get(root);
        if (svc === undefined) return { ok: false, message: 'the workspace service is not running' };
        const r = await svc.link.request({ kind: 'worktree.checkAttach', workspaceRoot: root, path }, millis(60_000)).catch((cause: Error) => ({ kind: 'refused' as const, code: 'link.unreachable', headline: cause.message }));
        return r.kind === 'worktree.attachable' ? { ok: true, path: canonicalPath(r.path) } : { ok: false, message: r.kind === 'refused' ? r.headline : `unexpected reply ${r.kind}` };
      },
      choices: (root, at) => acpChoices({
        preview: (own, asked) => {
          const workspaceId = mainWindows.ordered().find((view) => view.workspaceId !== undefined && canonicalPath(view.workspace) === own)?.workspaceId;
          if (workspaceId === undefined) return Promise.resolve({ kind: 'refused', code: 'workspace.not-open', headline: t('main.index.theWorkspaceIsNotOpenIn') });
          return acpRunHost({ kind: 'config.preview', workspaceId, ...asked });
        },
        choose: (own, requested) => chooseRunProfile(dirs.config, own, requested),
      }, root, at),
      start: (input) => {
        const view = mainWindows.forSender(input.wcId);
        if (view === undefined || view.workspaceId !== input.workspaceId) return Promise.resolve({ ok: false, code: 'session.workspace-changed', headline: t('main.index.theWorkspaceIsNoLongerOpen') });
        return startSessionRun(runHostProjection, {
          workspaceId: input.workspaceId, workspaceRoot: view.workspace, prompt: input.prompt, sessionId: input.sessionId, window: view, background: true, hostStartBoundMs: INBOUND_START_BOUND_MS,
          ...(input.attach === null ? {} : { attach: input.attach }),
          ...(input.profileName === undefined ? {} : { profileName: input.profileName }),
          ...(input.goal === null ? {} : { goal: input.goal }),
          ...(input.permissionMode === null ? {} : { permissionMode: input.permissionMode }),
          ...(input.entryModel === null ? {} : { entryModel: input.entryModel }),
          // The run host's answer after the bound is still a proof, read by the coordinator (`acp-sessions.ts`).
          onLateOutcome: input.late,
        });
      },
      runHost: acpRunHost,
      audit: (workspaceId, sessionId, message, metadata) => {
        void runHost.request({ kind: 'timeline.append', workspaceId, sessionId, name: 'notice', actor: 'acp', message, severity: 'info', metadata }, millis(5_000)).catch(() => undefined);
      },
      mintSessionId: () => randomUUID(),
      canonical: canonicalPath,
    },
  });
  runHost.onEvent((e) => { acpSurface.observe(e); });
  runHostChild.on('exit', () => { acpSurface.runHostExited(); });
  void acpSurface.restore();

  /**
   * REQ-MCP-127/120/121: fork the listener at the first enable and answer the port it chose; the token is handed over on
   * the `enable` ask alone and never logged. MAJOR (2026-11-25): the two gestures share ONE serialized path (`createInboundEnableSequencer`).
   * `enable` forks the listener on the first press and asks it to bind; a second press while the first binds JOINS it,
   * and a press while the surface is already on is idempotent (no fresh token, no rebind). `disable` revokes the exposure
   * at once and asks the listener to unbind; a disable the listener did NOT confirm is not treated as done, so the next
   * disable asks it again. The token is shown ONCE, on the enabling press's answer, and never logged.
   */
  const inboundEnable = createInboundEnableSequencer({
    exposure: inboundExposure,
    mintToken: () => newInboundToken(),
    askEnable: async (token): Promise<{ readonly ok: true; readonly port: number } | { readonly ok: false; readonly outcome: CommandOutcome; readonly definite: boolean }> => {
      if (inboundChild === null) {
        const child = utilityProcess.fork(join(__dirname, 'inbound-listener.js'), [], { serviceName: INBOUND_LISTENER_SERVICE_NAME });
        const link = new InboundListenerLink(portOfChild(child), clocks.timers, inboundLog);
        link.onAsk(inboundAskRouter(inboundCoordinator.ask, createInboundProjectChat({ openWorkspaceNow, chat: projectChat })));
        child.once('spawn', () => log(`inbound listener forked (pid ${child.pid ?? '?'}); REQ-MCP-127`));
        child.on('exit', (code) => {
          log(`inbound listener exited (${code}); the surface is off and no run is admitted until it is forked again`, code === 0 ? 'info' : 'warn');
          link.end(inboundListenerGoneRefusal());
          inboundExposure.turnOff();
          inboundEnable.listenerGone();
          if (inboundChild === child) { inboundChild = null; inboundLink = null; }
        });
        inboundChild = child;
        inboundLink = link;
      }
      const link = inboundLink;
      if (link === null) return { ok: false, outcome: { ok: false, code: 'inbound.fork-failed', headline: t('main.index.theInboundListenerCouldNotBeStarted') }, definite: true };
      /*
       * MINOR (REWORK 7, 2026-11-25): a request that times out here is NOT removed in the listener. `ProcessLink` discards
       * the reply at its bound, but there is no cancel across this boundary — the listener still holds the work and will
       * still run it (it may yet bind). Main therefore reads a timeout as `inbound.unreachable` (the bind question stays
       * OPEN, MAJOR 3) and does NOT treat the surface as off. The abandoned work is bounded on the LISTENER's side
       * (`MAX_QUEUED_LISTENER_REQUESTS`): past that cap a further request is refused rather than queued, so a caller
       * driving enable in a loop cannot grow the listener's queue without end. Nothing is "cleaned up" here because
       * nothing CAN be: the honest reading is that the request may still land.
       */
      const reply = await link.request({ kind: 'inbound.enable', token }, 25_000).catch((cause: Error) => ({ kind: 'refused' as const, code: 'inbound.unreachable', headline: t('main.index.theInboundListenerDidNotAnswer'), detail: cause.message }));
      if (reply.kind !== 'inbound.state' || reply.state.port === null) {
        /*
         * MAJOR 3 (REQ-MCP-120/121, 2026-11-25): whether the bind question is CLOSED depends on who decided it. A
         * `bindFailed` refusal is the listener's OWN verdict — nothing is bound — so the question closes, and so does an
         * `inbound.state` answer that says the surface is not listening. A TIMEOUT or an unreachable listener says nothing
         * about the listener's bind, so the question stays OPEN: the sequencer then does not claim the surface is off,
         * keeps the token it handed over, and the next enable reads the listener's state rather than minting a new token
         * out from under a bind that may still land.
         *
         * MAJOR C (REWORK 6, 2026-11-25): `inbound.gone` is the link's own answer that the listener PROCESS is gone.
         * Nothing of it holds a socket, so the question is CLOSED by it exactly as by a `bindFailed` — the next enable
         * forks a fresh listener; without this the dying listener's question stayed open and every following enable ran
         * into `askState → null`.
         */
        const definite = reply.kind === 'inbound.state' ? !reply.state.listening : reply.kind === 'refused' && (reply.code === 'inbound.bindFailed' || reply.code === 'inbound.gone');
        return { ok: false, outcome: reply.kind === 'refused' ? { ok: false, code: reply.code, headline: reply.headline, ...(reply.detail === undefined ? {} : { detail: reply.detail }) } : { ok: false, code: 'inbound.not-bound', headline: t('main.index.theInboundListenerDidNotBindTo') }, definite };
      }
      log(`inbound surface enabled for this session on 127.0.0.1:${reply.state.port} (loopback, ephemeral; REQ-MCP-119/120)`);
      return { ok: true, port: reply.state.port };
    },
    // MAJOR 3 (REQ-MCP-120/121, 2026-11-25): the listener's OWN state, read to resolve a bind question left open by an
    // enable that was not answered in time. `null` when the listener does not answer, which keeps the question open.
    askState: async () => {
      if (inboundLink === null) return null;
      const reply = await inboundLink.request({ kind: 'inbound.state' }, 10_000).catch(() => null);
      return reply === null || reply.kind !== 'inbound.state' ? null : { listening: reply.state.listening, port: reply.state.port };
    },
    askDisable: async () => {
      if (inboundLink === null) return true;
      const reply = await inboundLink.request({ kind: 'inbound.disable' }, 10_000).catch(() => null);
      const confirmed = reply !== null && reply.kind === 'inbound.state' && !reply.state.listening;
      if (!confirmed) log('inbound surface: the listener did not confirm the disable; the exposure is revoked in main and the next disable asks it again', 'warn');
      else log('inbound surface disabled; the token is invalidated with the exposure (REQ-MCP-120/121)');
      return confirmed;
    },
  });
  const enableInbound = (): Promise<CommandOutcome> => inboundEnable.enable();
  const disableInbound = (): Promise<CommandOutcome> => inboundEnable.disable();

  const handlers: CommandHandlers = {
    ...authRecoveryCommands(commandContext),
    ...checkpointsCommands(commandContext),
    ...configCommands(commandContext),
    ...dialogsCommands(commandContext),
    ...diagnosticsCommands(commandContext),
    ...dictationCommands(commandContext),
    ...gitCommands(commandContext),
    ...hooksCommands(commandContext),
    ...improvementsCommands(commandContext),
    ...initializationCommands(commandContext),
    ...projectInitCommands(commandContext),
    ...libraryCommands(commandContext),
    ...mcpCommands(commandContext),
    ...onboardingCommands(commandContext),
    ...permissionsCommands(commandContext),
    ...providersCommands(commandContext),
    ...requirementsCommands(commandContext),
    ...sessionCommands(commandContext),
    ...inboundCommands({ state: (includeToken) => inboundExposure.view(includeToken), enable: enableInbound, disable: disableInbound }),
    ...acpCommands({ state: () => acpSurface.state(), enable: () => acpSurface.enable(), disable: () => acpSurface.disable() }),
    ...projectChatCommands(projectChat),
    // PD-CHAT-020. Only this window's workspace supplies the model.
    'sideChat.ask': async (req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId) return { ok: false, code: 'workspace.none', headline: t('main.index.openAWorkspaceToUseSide') };
      const reply = await runHost.request({ kind: 'sideChat.ask', workspaceRoot: canonicalPath(w.workspace), messages: req.messages }, millis(130_000));
      if (reply.kind === 'sideChat.answer') return { ok: true, value: reply.text };
      return { ok: false, code: 'sideChat.failed', headline: reply.kind === 'refused' ? reply.headline : t('main.index.noAnswerReceived') };
    },
    'sideChat.popOut': async ({ channel }, { w }) => {
      const child = new BrowserWindow({
        parent: w.win, width: 460, height: 640, minWidth: 350, minHeight: 340, show: false,
        title: t('main.index.sideChat'), backgroundColor: themeBackground(),
        webPreferences: { ...secureWebPreferences(join(__dirname, '../preload/index.cjs')) },
      });
      const query = { role: 'side-chat', channel };
      try {
        child.setMenuBarVisibility(false);
        if (process.env['ELECTRON_RENDERER_URL']) await child.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${new URLSearchParams(query).toString()}`);
        else await child.loadFile(join(__dirname, '../renderer/index.html'), { query });
        child.show();
        return { ok: true };
      } catch (cause) {
        child.destroy();
        throw cause;
      }
    },
    ...shellCommands(commandContext),
    ...skillsCommands(commandContext),
    ...updateCommands(commandContext),
    ...reauthCommands(commandContext),
    ...windowCommands(commandContext),
    ...windowsCommands(commandContext),
    ...workspaceCommands(commandContext),
  };
  /** A dialog's parent window, by web contents id (R-091): what `MainWindows.standingBehind` walks for a dialog's commands. */
  const parentOf = (id: number): number | undefined => {
    const parent = BrowserWindow.getAllWindows().find((b) => !b.isDestroyed() && b.webContents.id === id)?.getParentWindow();
    return parent && !parent.isDestroyed() ? parent.webContents.id : undefined;
  };
  // OQ-485: one fold for the application's malformed-command lines, shared by both dispatch tables, so a sender's burst is bounded across them.
  const commandRefusalLines = commandRefusals(clocks.timers, log);
  /**
   * R-091 (hardening F3): the dispatch over a handler table — the product's own table for `runCommand`, and, for the driver
   * seam's `commandThrowing` alone, a table in which every handler throws (`everyHandlerThrows`), so the built app's
   * `command.failed` path is measured with main's own window resolution, settling and log.
   */
  const dispatchOver = (table: typeof handlers) => {
    const dispatch = dispatchIn(table);
    return (raw: unknown, senderId = activeWindow()?.wcId ?? -1): Promise<CommandOutcome> => {
      const asking = mainWindows.forCommand(senderId, parentOf);
      return asking === undefined ? dispatch(raw, senderId) : commandProject.run(projectOfWindow(asking), () => dispatch(raw, senderId));
    };
  };
  const dispatchIn = (table: typeof handlers) => (raw: unknown, senderId: number): Promise<CommandOutcome> => dispatchCommand(raw, senderId, {
    /**
     * A2 — REQ-SHELL-020: a command is answered for the window that RAISED it, so every workspace-scoped read
     * resolves against the sender rather than against "the main window". `MainWindows.forCommand` holds the
     * rule: a main window answers for itself, a persona or terminal window for the main window that OWNS it (ADR-0048
     * B; REQ-MONITOR-069, REQ-STARTUP-163 — with two main windows on two workspaces a persona window's `config.read`,
     * a terminal window's `session.list` and a persona window's `artifacts.body`/`artifacts.save` are its owner's
     * workspace), a dialog for the window it was raised over (since 2026-11-01, R-091; until then the active window),
     * and a verification seam or the driver the active window. This comment once said a non-main sender fell back to
     * the active window "which while the capacity is one is the same object either way"; that reason predates
     * REQ-STARTUP-163's several main windows and was falsified by it (2026-10-03). Handlers that key on `senderId`
     * itself (session.subscribe's relay and follow) are unaffected.
     *
     * A3: the default sender is the ACTIVE window's id (ADR-0055 c.5) — a verification seam and the driver speak
     * for no window, and what they mean is the window the user is looking at. It has to be a real id and not a
     * sentinel, because a subscription is keyed by the sender (Part R's twenty-seventh defect, noted below at
     * `session.follow`). With no main window open at all the command is refused rather than answered for a
     * window that is gone.
     *
     * A4: `dispatchCommand` reads the request, calls the handler the table names and catches what it throws
     * (`command.failed`, ADR-0019): nothing throws out of here.
     */
    handlers: table,
    forCommand: (id) => mainWindows.forCommand(id, parentOf),
    awaitWorkspace: (wcId) => mainWindows.awaitWorkspace(wcId),
    // OQ-281 / REQ-SESSION-202: in a window whose store the open refused, "no workspace" is said as the condition held.
    settle: (outcome, w) => (w.workspaceId !== undefined || w.workspace === '(no workspace)' ? outcome : answerUnderHeldRefusal(outcome, w, storeRefusals.get(canonicalPath(w.workspace))?.held)),
    log: (m, level) => { log(m, level); },
    refusals: commandRefusalLines,
  });
  const runCommand = dispatchOver(handlers);
  /**
   * R-091 (Electron security checklist 17; ADR-0044): the channel answers only the application's own page, in a window the
   * application opened (`command-sender.ts`). A frame that is any other page is refused in every build; a sender no window
   * of the application stands behind is refused in a packaged build, and keeps the active-window answer only where the
   * verification seams are built in.
   */
  const commandAdmission = {
    standingBehind: (id: number) => mainWindows.standingBehind(id, parentOf),
    own: applicationPages,
    admitUnknown: __ROTARIS_SEAMS__,
    warn: (m: string) => { log(m, 'warn'); },
  };
  ipcMain.handle(CHANNEL.command, (e, raw) => refuseCommandSender(e, commandAdmission) ?? runCommand(raw, e.sender.id));

  /**
   * A3: the one call today. REQ-SHELL-010's resolution — the remembered folder, the working directory and the
   * deferred chooser — is Stage B's; until then a launch either carries a folder or the window opens on the
   * sentinel, which is the interval ADR-0055 requires to exist at all because the first paint precedes the
   * workspace read.
   */
  /**
   * Stage B — REQ-SHELL-010's resolution, evaluated BEFORE the window is built, because a window is built for a
   * workspace and its first paint happens on that workspace. The `'(no workspace)'` sentinel leaves the ordinary
   * paths entirely: (a), (b) and (c) all resolve to a real folder, and the sentinel now stands only for a window
   * built with none at all, which ADR-0055 still requires to be a state the shell can render.
   */
  // PD-WORKSPACE-010: decided before the first window is built, on the same reading that schedules the deferred chooser.
  // Verification seam: `ROTARIS_CAPTURE_ONBOARDING=off` is a launch whose profile is a scratch one made for a proof, which
  // measures the chooser, the notice and the shell as they stand once the setup has ended; every proof launch names it
  // (`proofIsolationEnv`) and the proof of the setup itself names `on`. Compiled out of a packaged build.
  const setupHeldOff = __ROTARIS_SEAMS__ && process.env['ROTARIS_CAPTURE_ONBOARDING'] === 'off';
  onboarding.begin(mainWindows.resolveStartup(argvWorkspace).prompt && !setupHeldOff);
  const mainWin = await mainWindows.launch(argvWorkspace);
  /**
   * The verification seams at the end of this function drive the FIRST main window on purpose — a capture is a
   * photograph of one window — so they go on reading `win`. A proof that wants the second window addresses it
   * through the driver seam (`useWindow`), and every product path resolves its own window.
   */
  const win = mainWin.win;

  surface = (h) => { void mainWindows.handOver(h).catch((cause) => log(`hand-over failed: ${String(cause)}`, 'error')); };
  for (const h of pendingHandOvers.splice(0)) surface(h);

  /**
   * The driver seam (verification only). `ROTARIS_DRIVER=<path>` starts a loopback listener and writes the port
   * and this launch's secret to that path; with the variable unset nothing listens and nothing is written.
   *
   * It sits OUTSIDE the `ROTARIS_CAPTURE_PNG` block on purpose: the capture seams are a scripted launch that
   * ends in a photograph, and this is the opposite — a window that stays up and answers questions. A proof may
   * use both, and `pnpm app:drive` uses only this one.
   */
  // The same shape as the theme proof's read above: behind the flag, so a packaged bundle holds neither the
  // listener, nor `driver.ts` at all, nor the name of the variable that would have started it.
  const driverEndpoint = __ROTARIS_SEAMS__ ? process.env['ROTARIS_DRIVER'] : undefined;
  if (driverEndpoint) {
    const updateFaceSeam = createFaceSeam({ notices, publishState: (state) => { relay.broadcast(CHANNEL.updateState, { v: CONTRACT_SCHEMA_VERSION, ...state }); } });
    const driver = startDriver(driverEndpoint, {
      /**
       * A4: the seam addresses a window instead of assuming there is one. `which` is an index into the
       * most-recently-focused ordering, or a suffix of a window's workspace path so a proof can say which
       * project it means; absent is the active window, which is what every proof written before two windows
       * existed already meant. A selector that matches nothing returns null and the driver refuses. A role
       * selector (`persona:<name>`, `approval`, `terminal`) never reaches here: the driver resolves it over
       * `auxiliary` below.
       */
      window: (which) => {
        const ordered = orderedMainWindows();
        const picked = which === undefined
          ? activeWindow()
          : /^\d+$/.test(which)
            ? ordered[Number(which)]
            : ordered.find((candidate) => candidate.workspace.toLowerCase().endsWith(which.toLowerCase()));
        return picked && !picked.win.isDestroyed() ? picked.win : null;
      },
      windows: () => orderedMainWindows().map((candidate, index) => ({ index, workspace: candidate.workspace, wcId: candidate.wcId })),
      /**
       * The auxiliary windows a drive can address by role (`driver.ts`, `AuxiliaryWindow`): each main window's persona
       * windows, the approval dialog it holds open, and its terminal window, in the main windows' order.
       */
      auxiliary: () => orderedMainWindows().flatMap((candidate, owner): AuxiliaryWindow[] => {
        const found: AuxiliaryWindow[] = [];
        for (const listed of candidate.personaWindows.list()) {
          const entry = candidate.personaWindows.entry(listed.persona);
          if (entry) found.push({ selector: `persona:${listed.persona}`, role: 'persona', owner, wcId: entry.wcId, visible: listed.visible, win: entry.win });
        }
        const dialog = mainWindows.openDialog(candidate.wcId);
        if (dialog && !dialog.win.isDestroyed()) found.push({ selector: 'approval', role: 'approval', owner, wcId: dialog.win.webContents.id, visible: dialog.win.isVisible(), win: dialog.win });
        const terminal = candidate.terminalWindows.current();
        if (terminal) found.push({ selector: 'terminal', role: 'terminal', owner, wcId: terminal.wcId, visible: terminal.win.isVisible(), win: terminal.win });
        // REQ-NOTIFY-072: the authentication recovery dialog, under the main window it was presented over.
        const recovery = authRecoveryWindow;
        if (recovery && !recovery.win.isDestroyed() && recovery.win.getParentWindow() === candidate.win) found.push({ selector: 'auth-recovery', role: 'auth-recovery', owner, wcId: recovery.win.webContents.id, visible: recovery.win.isVisible(), win: recovery.win });
        // REQ-PROVIDER-116: the provider authentication window, over the main window it was presented from.
        if (providerWindow && !providerWindow.isDestroyed() && providerWindow.getParentWindow() === candidate.win) found.push({ selector: 'provider', role: 'provider', owner, wcId: providerWindow.webContents.id, visible: providerWindow.isVisible(), win: providerWindow });
        return found;
      }),
      timers: clocks.timers,
      monotonic: clocks.monotonic,
      log,
      command: (request, selectedWindow) => runCommand(request, selectedWindow.webContents.id),
      commandThrowing: (request, selectedWindow, cause) => dispatchOver(everyHandlerThrows(handlers, cause))(request, selectedWindow.webContents.id),
      deferProjectOffer: (selectedWindow, delayMs) => mainWindows.deferProjectOffer(selectedWindow.webContents.id, delayMs),
      // R-117: the update's faces — the updater's own — published into the notice store and channel 17, nothing else.
      updateFace: (face, version) => updateFaceSeam.show(face, version),
      // The application's quit is the default (`driver.ts`, `quit`); the immediate exit is asked for by name.
      quit: () => { log('driver: quitting through the application\'s quit'); app.quit(); },
      exit: () => exitCleanly(0),
    });
    app.on('will-quit', () => driver.close());
  }

  /**
   * A verification hook for the walking skeleton and the release gate's first-paint check
   * (REQ-STARTUP-156): capture the painted window to a file and exit. Not a user-facing surface.
   *
   * The script, its grammar and the packaging gate that keeps the scriptable half out of a shipped
   * build are `./capture/`; `capture/host.ts` states what each member below is for and which module
   * may name which environment variable. Main's part is to say what the capture may reach.
   */
  await runCapture({
    win,
    personaWindows: mainWin.personaWindows,
    followedSessionId: () => mainWin.followedSessionId,
    clocks,
    log,
    command: (request) => runCommand(request),
    notices,
    libraryRevision,
    runHost,
    themeName: () => currentTheme.name,
    resultSeen: () => resultSeen,
    exit: (code) => { exitCleanly(code); },
    quit: () => { app.quit(); },
  });

  /*
   * PD-ORCH-005 clause 9: a quit Electron starts on its own account — SIGTERM, the desktop's logout where Electron emits
   * `before-quit` (on Windows it emits none at a logout or shutdown; a main window's `session-end` starts the orderly shutdown
   * there, `SessionEndShutdown`: `docs/archive/defects/a-windows-logout-skips-the-orderly-shutdown.md`), `app.quit()` —
   * closes every window at once, an approval dialog before its main window's close guard has answered, and the dialog's
   * close would be sent as the person's Deny. Such a quit is turned into the main windows' close, all or none
   * (`closeThroughGuards`): every close is confirmed, and only then does any window close, so a dialog only ever closes once
   * every main window's close is confirmed. The last close reaches `window-all-closed`, which shuts the children down and
   * quits; that quit finds no main window open and goes ahead. Since OQ-298's ruling (2026-10-14, R-072) no close guard puts a
   * question: such a quit is no user-initiated close (REQ-SHELL-119 guard (1), REQ-CONFIG-287), so unsaved settings stay unsaved
   * and nothing is written (`quitGuardsOutsideAnyWindow`, `exit.ts`). Until then each renderer's unsaved-settings guard was
   * asked and its Save/Discard/Cancel waited for with no bound. The handler is `QuitOutsideAnyWindow` (`exit.ts`), whose unit
   * cases in `exit.test.ts` also pin this wiring.
   */
  const quitOutsideAnyWindow = new QuitOutsideAnyWindow({
    open: () => mainWindows.ordered()
      .filter((m) => !m.win.isDestroyed() && !quit.isClosing(m.wcId))
      .map((m) => ({ wcId: m.wcId, confirm: () => quit.closeConfirmed(m.wcId), close: () => m.win.close() })),
    closeGuards,
    log,
  });
  app.on('before-quit', (event) => { if (quitOutsideAnyWindow.beforeQuit()) event.preventDefault(); });

  /*
   * ADR-0014: quit is main-driven, run-host-executed. The skeleton asks and waits, bounded. Run once, whichever starts it:
   * the last main window's close (`window-all-closed`, below), or on Windows the desktop session's end, which emits no
   * `before-quit` (`SessionEndShutdown`, `exit.ts`; REQ-SHELL-121).
   */
  let shutdownRun: Promise<void> | null = null;
  const orderlyShutdown = (): Promise<void> => {
    if (shutdownRun !== null) return shutdownRun;
    // OQ-462 (1): from here a child's end is the application's, not a loss to tell the person of.
    quit.shuttingDown();
    improvementCoordinator.shutdown();
    shutdownRun = (async () => {
      // PD-MCP-006 / ADR-0069 point 3: first, every ACP connection is closed and the endpoint record deleted, so no bridge
      // finds an endpoint that is going and no client starts work the quit would cut off; the switch persists. The
      // endpoint's unbind is awaited at the end, beside everything else, so it never delays stopping the runs.
      // A throw of its own (the record's removal) never stops the quit: the runs below must still be stopped.
      let acpQuitting: Promise<void>;
      try { acpQuitting = acpSurface.quit().catch((cause: unknown) => { log(`quit: the ACP surface did not close cleanly (${String(cause)})`, 'warn'); }); }
      catch (cause) { log(`quit: the ACP surface did not close cleanly (${String(cause)})`, 'warn'); acpQuitting = Promise.resolve(); }
      // REQ-STARTUP-046 / REQ-SHELL-121: an update check, download or install still in flight is waited for at most
      // 5000 ms; past that the download is abandoned and its partial file discarded, and the close completes.
      await updater.quiesce(millis(5_000));
      // PD-NOTIFY-003: every write starts as its entry changes; one still under way ends here, while the run host answers.
      await notices.kept();
      // REQ-GIT-101: a desktop checkpoint operation in flight finishes first — bounded only by REQ-GIT-033's limits.
      if (checkpointOp.current) { log('quit: waiting for the in-flight checkpoint operation (REQ-GIT-101)'); await checkpointOp.current.catch(() => undefined); }
      // PD-MONITOR-002: each `shutdown` is raced against its child's own exit (`shutdownAtQuit`, `exit.ts`). A child that
      // exits has ended, whether or not its answer arrived; one still running when the bound elapses is said at `error`,
      // and the quit goes on. Electron then tears it down, and its exit — when it is reported before main is gone — reads
      // 0, so this line is the only record that the work was cut off.
      await shutdownAtQuit(() => runHost.request({ kind: 'shutdown', deadlineMs: 30_000 }, millis(30_000)), runHostExit, (cause) => { log(`quit: the run host did not complete its shutdown (${String(cause)}); its in-flight runs may be lost`, 'error'); });
      // REQ-GIT-101 again, one process down: each workspace service finishes its in-flight checkpoint Git before it exits.
      await Promise.all([...services].map(([key, s]) => shutdownAtQuit(() => s.link.request({ kind: 'shutdown', deadlineMs: 30_000 }, millis(330_000)), s.exit, (cause) => { log(`quit: the workspace service for ${key} did not complete its shutdown (${String(cause)}); its in-flight work may be lost`, 'error'); })));
      // The run host is gone before main is, so no session lock it held outlives this instance (`endBeforeMain`).
      await endBeforeMain(runHostEndable, runHostExit, clocks.timers, { graceMs: RUN_HOST_END_BOUND_MS, boundMs: RUN_HOST_END_BOUND_MS }, runHostStillRunning);
      // REQ-MCP-120/121: quitting the application revokes the inbound exposure, and the token dies with it. The listener
      // gets a `disable` (bounded) so it unbinds, then the process ends with the application; nothing of it persists a choice.
      inboundExposure.turnOff();
      if (inboundLink !== null) await inboundLink.request({ kind: 'inbound.disable' }, 5_000).catch(() => undefined);
      await acpQuitting;
    })();
    return shutdownRun;
  };
  sessionEnd = new SessionEndShutdown({ quit, shutdown: orderlyShutdown, exit: () => { exitCleanly(0); }, log });
  app.on('window-all-closed', () => { void orderlyShutdown().then(() => { app.quit(); }); });
}

void main();
