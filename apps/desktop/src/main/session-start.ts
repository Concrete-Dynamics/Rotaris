import { t } from '@rotaris/i18n';
import { defaultSessionBranch, ISOLATION_REQUIRED_HINT, SANDBOX_MODE_NAMES, type CommandOutcome, type PermissionPreset, type ImageAttachmentInput, type MoneyStop, type ProcessReply, type RunHostRequest, type RunOverrides, type SandboxModeName, type WorktreeBinding } from '@rotaris/contracts';
import { canonicalPath } from '@rotaris/platform';
import { millis } from '@rotaris/kernel';
import { randomUUID } from 'node:crypto';
import type { CommandContext, MainWindowState } from './commands/context.js';
import { isDefiniteStartRefusal } from './start-refusal.js';
import type { ReportInput } from './notices.js';

/**
 * THE ONE MAIN-SIDE START COORDINATOR (REQ-MCP-124, ADR-0067; the authority map of 2026-11-10 named this the highest
 * hazard of the inbound surface). Every way a run is started in main — the desktop composer's `session.start` and the
 * MCP surface's `rotaris_start_run` — goes through `startSessionRun` here, so the workspace binding, the workspace
 * fence and the run-host admission a desktop start meets are the ones an external caller meets, unchanged.
 *
 * Three things this module fixes that a second, parallel start path would get wrong:
 *
 * 1. **The request is built from the trusted desktop state, never from a caller.** `startSessionRun` takes a
 *    `SessionStartInput` that a caller may not fill in: the workspace (`workspaceId`, `workspaceRoot`) is the OPEN one,
 *    and the authority-bearing fields (`sandboxMode`, `isolation`, `attach`, `boardPermissions`) are supplied by the
 *    desktop path alone. The inbound path fills none of them (REQ-MCP-124: no permission, approval or sandbox model of
 *    its own).
 * 2. **The workspace is re-checked at the shared fence.** `openWorkspace` is read TWICE — once when the coordinator
 *    takes the request, once immediately before the run host is asked. A workspace switched in between (a `REQ-SHELL-017`
 *    replacement, or a second window's open) means the run would execute against a root the caller did not name, so the
 *    start is REFUSED with `session.workspace-changed` rather than launched (the advisor's "stale workspace state").
 * 3. **An inconsistent internal request is refused, not launched.** `checkStartInput` holds the input to the invariants
 *    the run host's own schema states (a non-empty workspace id, a prompt or an attachment, a sandbox mode of the closed
 *    set); a request that does not hold is refused before anything is created, so a hand-built request cannot reach the
 *    host as a stronger run.
 */

/** What the run host records: `contracts`' own closed set of sandbox mode names (REQ-SHELL-125), read rather than restated. */
export type SessionStartSandboxMode = SandboxModeName;

export const SESSION_START_SANDBOX_MODES: readonly SessionStartSandboxMode[] = SANDBOX_MODE_NAMES;

/**
 * The START INPUT the coordinator accepts. Every field a caller might be tempted to fill is optional and filled by the
 * desktop path; the inbound path passes `prompt` alone, with `workspaceId`/`workspaceRoot` from the open desktop session.
 */
export interface SessionStartInput {
  /** The open workspace's id (`REQ-SESSION`); the coordinator re-checks it before the host is asked. */
  readonly workspaceId: string;
  /** The open workspace's root, canonical. */
  readonly workspaceRoot: string;
  readonly prompt: string;
  /**
   * REQ-MCP-124/126: a session id the CALLER has already minted, so the surface's single-run slot can be tied to the very
   * session this start will take before the run host has answered (BLOCKER 2, 2026-11-25). The desktop path leaves it
   * unset and takes the dialog's minted id or a fresh one; the inbound path names it, because a run whose reply is lost
   * must still be releaseable by its own `run.result` (see `InboundSurfaceRuns.ended`).
   */
  readonly sessionId?: string | undefined;
  readonly attachments?: readonly ImageAttachmentInput[] | undefined;
  /** REQ-GIT-022: an isolated worktree the DESKTOP asked for; the inbound path states none (REQ-MCP-124). */
  readonly isolation?: { readonly branch: string } | undefined;
  /** REQ-GIT-021: an existing worktree to attach; never from the inbound path. */
  readonly attach?: { readonly path: string } | undefined;
  /**
   * BLOCKER B (2026-11-25, the lead's decision): the bound THIS start waits for the run host's `session.start`. The
   * desktop path leaves it unset and takes `DEFAULT_START_BOUND_MS`; the inbound path sets it above the run host's own
   * credential lease (`LEASE_ASK_MS` = 45 s, `INBOUND_START_BOUND_MS`), so a healthy-but-slow host is not read as a
   * no-reply and the surface's one-run slot is not held on a wrong reading.
   */
  readonly hostStartBoundMs?: number | undefined;
  /** REQ-SHELL-125: the desktop's sandbox choice; never from the inbound path. */
  readonly sandboxMode?: SessionStartSandboxMode | undefined;
  /** PD-CONFIG-021: the run profile chosen for this start (null: Standard; absent: the defaults), and the composer's choices over it. */
  readonly profileName?: string | null | undefined;
  readonly runOverrides?: RunOverrides | undefined;
  /**
   * PD-ORCH-021 clause 9: the session's money-slider stop, chosen in the composer; the desktop path supplies it (the
   * inbound path states none, REQ-MCP-124). Carried on the run host's `session.start` so the run starts at the stop the
   * composer showed.
   */
  readonly moneyStop?: MoneyStop | undefined;
  /** PD-MONITOR-014 clause 3: the context size chosen before the session existed. */
  readonly contextSize?: number | undefined;
  /**
   * PD-ORCH-023 clause 3: the session goal a start brings — the one `/goal` held before the session existed, or the one an
   * inbound caller named (clause 8). Carried on the run host's `session.start` and recorded as the session's own.
   */
  readonly goal?: string | undefined;
  /**
   * PD-MCP-006 clause 8: an ACP client's permission mode for the run, already admitted by the ACP coordinator as no more
   * permissive than the workspace's configured one; the desktop and the MCP surface state none.
   */
  readonly permissionMode?: PermissionPreset | undefined;
  /** PD-MCP-006 clause 8: an ACP client's configured model key for the run's entry role; the desktop states none here. */
  readonly entryModel?: string | undefined;
  /** The window the desktop start belongs to; absent for a start with no window (the surface's). */
  readonly window?: MainWindowState | undefined;
  /**
   * PD-ORCH-024 clause 3: a start made FOR a window's workspace and not BY the window — the project chat's. `window`
   * then names the workspace the shared fence re-reads (so a start for a window that is not the active one is fenced
   * against its own workspace, never the active window's) and nothing else: the window does not come to follow the
   * session (`beginStart`), its minted session id is not taken, its persona windows stay, and the forced-isolation
   * hint is not raised as a notice, since the chat's own entry names the session. Absent or false: the desktop's start.
   */
  readonly background?: boolean | undefined;
  /**
   * BLOCKER (REQ-MCP-126, 2026-11-25): the run host CONFIRMED the start (`session.started`). It is reported the instant
   * that reply is read — BEFORE `clearForRunStart`/`configFatal.loaded` and every other piece of post-work — so a caller
   * that holds a resource for this execution (the inbound surface's one-run slot) records it before anything that could
   * still throw. The post-work is cosmetic thereafter: it may fail, and the run exists all the same. The desktop path
   * leaves it unset.
   */
  readonly onStarted?: ((sessionId: string) => void) | undefined;
  /**
   * MAJOR 1 (REQ-MCP-123/126, 2026-11-25): a reply to this start that arrived AFTER its bound. `ProcessLink` discards
   * such a reply (ADR-0002 c.11), so a start the host really did answer — confirmation or refusal — would leave the
   * caller with a no-reply alone. The link hands the late reply here instead, so the outcome is not lost with the ask.
   */
  readonly onLateOutcome?: ((reply: ProcessReply) => void) | undefined;
}

/** What the coordinator needs: the run-host link, the workspace services, the notices, the window registry and the log. */
export interface SessionStartDeps {
  readonly log: (message: string, level?: 'info' | 'warn' | 'error' | 'debug') => void;
  readonly runHost: Pick<CommandContext['runHost'], 'request'>;
  readonly services: CommandContext['services'];
  readonly mainWindows: Pick<CommandContext['mainWindows'], 'takeMintedSession' | 'beginStart' | 'endStart'>;
  readonly notices: Pick<CommandContext['notices'], 'report' | 'clearForRunStart'>;
  readonly raiseNotice: CommandContext['raiseNotice'];
  readonly recoveryFor: CommandContext['recoveryFor'];
  readonly configFatal?: Pick<NonNullable<CommandContext['configFatal']>, 'loaded'> | undefined;
  /**
   * REQ-SESSION-089 / REQ-SESSION-202 / OQ-281: the condition the last open of `workspace` refused its store for, so a
   * start in that workspace is said as the store that could not be opened rather than as "no workspace".
   */
  readonly storeRefusal?: CommandContext['storeRefusal'];
  /**
   * Point 2 — the shared fence's read (`CommandContext.openWorkspaceRead`): the workspace open RIGHT NOW for `wcId`.
   */
  readonly openWorkspaceRead: CommandContext['openWorkspaceRead'];
  /** REQ-NOTIFY-060/061: the confinement refusal notice, built where it stands (the command facet owns it). */
  readonly confinementNotice: (r: { readonly headline: string; readonly detail?: string | undefined }) => ReportInput;
}

/** The outcome of a validated start attempt, before any process is asked: what to launch, and the session id it will take. */
export interface ValidatedStart {
  readonly binding: WorktreeBinding | undefined;
  readonly sessionId: string;
  /** The worktree placement main forced because another run shares the tree (`REQ-MONITOR-251`, `PD-GIT-001`); undefined when none was forced. */
  readonly forcedSessionId: string | undefined;
}

/** A refusal with the code and wording the surface shows, in the coordinator's own words. */
export interface StartRefusal {
  readonly ok: false;
  readonly code: string;
  readonly headline: string;
  readonly detail?: string;
}

/**
 * The invariants the run host's own `session.start` schema states, checked before the host sees them (point 3 above).
 * A refusal names the field, never a value.
 */
export function checkStartInput(input: Pick<SessionStartInput, 'workspaceId' | 'workspaceRoot' | 'prompt' | 'attachments' | 'sandboxMode'>): StartRefusal | null {
  if (input.workspaceId.trim() === '') return { ok: false, code: 'session.workspace-none', headline: t('main.sessionStart.noWorkspaceIsOpen') };
  if (input.workspaceRoot.trim() === '') return { ok: false, code: 'session.workspace-none', headline: t('main.sessionStart.noWorkspaceIsOpen') };
  const hasPrompt = input.prompt.trim() !== '';
  const hasAttachments = (input.attachments?.length ?? 0) > 0;
  if (!hasPrompt && !hasAttachments) return { ok: false, code: 'session.empty', headline: t('main.sessionStart.aPromptOrAnAttachmentIs') };
  if (input.sandboxMode !== undefined && !SESSION_START_SANDBOX_MODES.includes(input.sandboxMode)) {
    return { ok: false, code: 'session.sandbox-mode', headline: t('main.sessionStart.theSandboxModeIsNotOne') };
  }
  return null;
}

/**
 * REQ-MCP-124 / ADR-0002 c.11: the bound the DESKTOP start waits for the run host's `session.start`. The inbound path
 * overrides it (`SessionStartInput.hostStartBoundMs`), because the host may spend up to `LEASE_ASK_MS` (45 s) on its own
 * credential lease before it answers (BLOCKER B, 2026-11-25).
 */
export const DEFAULT_START_BOUND_MS = millis(10_000);

/** REQ-MONITOR-251 / PD-GIT-001: the runs a launch in this workspace would share a working tree with, or null when the count cannot be read. */
async function sharingRunCount(deps: SessionStartDeps, workspaceId: string): Promise<number | null> {
  const active = await deps.runHost.request({ kind: 'runs.active', workspaceId, scope: 'sharing' }, millis(5_000)).catch(() => null);
  return active?.kind === 'runs.count' ? active.count : null;
}

/**
 * The coordinator's second read of the open workspace (point 2 above): immediately before the host is asked, the
 * workspace the coordinator was handed must still be the one open. `openWorkspace()` answers the open workspace as main
 * holds it now; a different id, or a root that no longer matches, refuses the start.
 */
export interface OpenWorkspaceRead {
  readonly workspaceId: string;
  readonly workspace: string;
}

/**
 * Starts a run through the one main-side coordinator. Answers the same `CommandOutcome` every command does, so neither
 * caller has a second failure shape to read: `{ok:true, value:{sessionId}}` on a start, a refusal otherwise.
 */
export async function startSessionRun(deps: SessionStartDeps, input: SessionStartInput): Promise<CommandOutcome> {
  const { log, runHost, services, mainWindows, notices } = deps;
  // Point 3: the run host's own invariants, checked before anything is created.
  const inconsistent = checkStartInput(input);
  if (inconsistent !== null) {
    log(`run refused before start: the request was inconsistent (${inconsistent.code})`);
    return inconsistent;
  }
  // REQ-SESSION-089 / REQ-SESSION-202 (OQ-281): a store the open refused is said as that, and nothing was started.
  const held = input.workspaceRoot === '(no workspace)' ? undefined : deps.storeRefusal?.(input.workspaceRoot);
  if (held) {
    log(`run refused before start: the session store could not be opened (${held.code}); nothing was started`);
    return { ok: false, code: held.code, headline: t('main.sessionStart.nothingWasStartedTheSessionStore'), ...(held.detail === undefined ? {} : { detail: held.detail }) };
  }
  const root = canonicalPath(input.workspaceRoot);
  const svc = services.get(root);
  const window = input.window;
  const wcId = window?.wcId ?? null;
  // PD-ORCH-024 clause 3: the window that comes to FOLLOW the session — none for a background start, whose `wcId` is the fence's alone.
  const followerId = input.background === true ? null : wcId;

  // REQ-GIT-021: the two conflicting choices, refused before anything is created (no surface of the product sends both).
  if (input.isolation && input.attach) {
    log('run refused before start: isolation and attach together');
    return { ok: false, code: 'session.worktree-options', headline: t('main.sessionStart.chooseEitherAnIsolatedWorktreeOr') };
  }

  let binding: WorktreeBinding | undefined;
  let sessionId: string | undefined;
  let effectiveIsolation = input.isolation;
  const effectiveAttach = input.attach;
  let forcedSessionId: string | undefined;
  if (!effectiveIsolation && !effectiveAttach) {
    const sharing = await sharingRunCount(deps, input.workspaceId);
    if (sharing === null || sharing > 0) {
      forcedSessionId = input.sessionId ?? (followerId === null ? undefined : mainWindows.takeMintedSession(followerId)) ?? randomUUID();
      effectiveIsolation = { branch: defaultSessionBranch(forcedSessionId) };
      log(`concurrent start while ${sharing === null ? 'the active-run count could not be read' : `${sharing} run(s) share this workspace's tree`}: force-creating isolated worktree ${effectiveIsolation.branch} (REQ-MONITOR-251, PD-GIT-001)`);
    }
  }
  const isolationBranch = effectiveIsolation?.branch;
  if (isolationBranch !== undefined || effectiveAttach) {
    if (!svc) { log('run refused before start: the workspace service is not running'); return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') }; }
    const key = input.sessionId ?? forcedSessionId ?? (followerId === null ? undefined : mainWindows.takeMintedSession(followerId)) ?? randomUUID();
    sessionId = key;
    const made = await bindWorktree(svc.link, root, isolationBranch !== undefined ? { isolation: { branch: isolationBranch, key } } : { attach: { path: effectiveAttach?.path ?? '' } });
    if (!made.ok) {
      if (made.code === 'session.configuration') {
        deps.raiseNotice('error', made.headline, made.detail, undefined, undefined, root);
        log(`run refused before start: the configuration did not load, so no worktree was created — ${(made.detail ?? '').split('\n')[0]}`);
        return { ok: false, code: made.code, headline: made.headline, ...(made.detail === undefined ? {} : { detail: made.detail }) };
      }
      const failed = t('main.sessionStart.errorCouldNotCreateOrAttach');
      const headline = `${failed}: ${made.detail ?? made.headline}`;
      deps.raiseNotice('error', failed, made.detail ?? made.headline, undefined, undefined, root);
      log(`run refused before start: ${headline}`);
      return { ok: false, code: 'session.worktree', headline, detail: made.detail ?? made.headline };
    }
    binding = made.binding;
  }
  sessionId ??= input.sessionId ?? randomUUID();
  if (followerId !== null) mainWindows.beginStart(followerId, sessionId);

  /**
   * Point 2 — THE SHARED FENCE. Between the caller's validation above and the run host's admission, main may have
   * switched the open workspace (a `REQ-SHELL-017` replacement, or another window's open). Launching now would start a
   * run against a root no one asked for, so the fence re-reads the open workspace and refuses on any disagreement:
   * a different id, a different root, or no open workspace at all.
   */
  const stillOpen = await deps.openWorkspaceRead(wcId);
  if (stillOpen === null || stillOpen.workspaceId !== input.workspaceId || canonicalPath(stillOpen.workspace) !== root) {
    if (followerId !== null) mainWindows.endStart(followerId, sessionId);
    // The tree this request created is taken away again, since no session came to exist (REQ-GIT-023).
    if (binding?.created_by_session && svc) {
      const path = binding.worktree_path;
      void svc.link.request({ kind: 'worktree.remove', workspaceRoot: root, path, force: true }, millis(60_000)).then((x) => log(`worktree ${path} removed after the refused start (${x.kind})`)).catch(() => undefined);
    }
    log('run refused before start: the open workspace changed between the request and admission (REQ-MCP-124, the shared fence)');
    return { ok: false, code: 'session.workspace-changed', headline: t('main.sessionStart.theWorkspaceChangedBeforeTheRun') };
  }

  const runHostRequest: Extract<RunHostRequest, { kind: 'session.start' }> = {
    kind: 'session.start', workspaceId: input.workspaceId, prompt: input.prompt,
    ...(input.attachments === undefined ? {} : { attachments: [...input.attachments] }),
    sessionId,
    ...(binding === undefined ? {} : { effectiveRoot: binding.worktree_path, worktree: binding }),
    ...(input.sandboxMode === undefined ? {} : { sandboxMode: input.sandboxMode }),
    ...(input.profileName === undefined ? {} : { profileName: input.profileName }),
    ...(input.runOverrides === undefined ? {} : { runOverrides: input.runOverrides }),
    ...(input.moneyStop === undefined ? {} : { moneyStop: input.moneyStop }),
    ...(input.contextSize === undefined ? {} : { contextSize: input.contextSize }),
    ...(input.goal === undefined ? {} : { goal: input.goal }),
    ...(input.permissionMode === undefined ? {} : { permissionMode: input.permissionMode }),
    ...(input.entryModel === undefined ? {} : { entryModel: input.entryModel }),
  };
  const r = await runHost.request(runHostRequest, input.hostStartBoundMs === undefined ? DEFAULT_START_BOUND_MS : (input.hostStartBoundMs as ReturnType<typeof millis>), input.onLateOutcome).catch((cause: Error) => ({ kind: 'refused' as const, code: 'run-host.unreachable', headline: t('main.authRecovery.theRunHostDidNotAnswer'), detail: cause.message }));
  /*
   * BLOCKER (REQ-MCP-126, 2026-11-25): the confirmation is reported as the FIRST thing the reply does. Everything below
   * may throw — `clearForRunStart` is the case the review named — and a caller that recorded this moment can no longer
   * mistake such a throw for a start that never happened.
   */
  if (r.kind === 'session.started') input.onStarted?.(r.sessionId);
  if (r.kind !== 'session.started') {
    /*
     * MAJOR (REQ-MCP-124, 2026-11-25): a NO-REPLY is not a definite refusal. `run-host.unreachable` is this
     * coordinator's own reading of a host that did not answer within the bound — the bound may simply have been shorter
     * than the host's work (its credential lease is bounded at 45 s), and the host may still start the run WITH EXACTLY
     * this working directory. Taking the worktree away here would then remove the tree out from under a run that is being
     * born. So the worktree is removed only on a DEFINITE refusal (`r.kind === 'refused'`, the host's own answer that no
     * run exists) — where the caller that hit the no-reply is responsible for the tree, or leaves it to session open.
     */
    if (followerId !== null) mainWindows.endStart(followerId, sessionId);
    /*
     * MAJOR D (REQ-MCP-124, 2026-11-25): the SAME conservative rule the surface's slot uses — the tree is taken away only
     * on a DEFINITE refusal, the host's own answer that no run exists (`isDefiniteStartRefusal`). Round 6 tested one code
     * by hand and so removed the tree on `request.failed`/`request.malformed`/`reply.unexpected` too, none of which
     * proves the throw sat BEFORE the dispatch: a `request.failed` raised AFTER the run started would then delete the
     * working tree of a run that is running.
     */
    if (r.kind === 'refused' && isDefiniteStartRefusal(r.code) && binding?.created_by_session && svc) {
      const path = binding.worktree_path;
      void svc.link.request({ kind: 'worktree.remove', workspaceRoot: root, path, force: true }, millis(60_000)).then((x) => log(`worktree ${path} removed after the refused start (${x.kind})`)).catch(() => undefined);
    }
    /*
     * BLOCKER (REQ-MCP-124, REWORK 8, 2026-11-25): the observation-based removal is GONE ENTIRELY. Round 7 kept the tree
     * on a no-reply but took it away after two EMPTY listings over the host worst case. That is unfalsifiable false: the
     * bound ends only MAIN's wait (`process-link.ts`), not the host's work. A `session.start` the host accepted is
     * processed LATE and waits on its credential lease FIRST (`run-host/dispatch.ts`, `launch.ts`), while `session.list`
     * answers independently and can return ANY number of empty readings BEFORE the session row is written (the review's
     * counter-probe measured the removal at 110 s and the session appearing at 112 s). NO finite number of readings over
     * ANY window proves "no run". A tree left behind by a lost reply is an ORPHAN for worktree hygiene — never a tree
     * deleted out from under a run that is being born.
     *
     * The tree is therefore removed at exactly TWO positive places and nowhere else: (a) the DEFINITE refusal just above
     * (`isDefiniteStartRefusal`), and (b) the worktree cleanup at session open. The caller that hit the no-reply is
     * responsible for the tree, or leaves it to session open.
     */
    if (r.kind === 'refused') {
      if (r.code === 'session.confinement') void notices.report({ ...deps.confinementNotice(r), project: root });
      else deps.raiseNotice('error', r.headline, r.detail, r.code === 'session.no-model' || r.code === 'session.provider-auth' ? deps.recoveryFor('config.models') : undefined, undefined, root);
      log(`run refused: ${r.headline}${r.detail ? ` — ${r.detail}` : ''}`);
    }
    return { ok: false, code: r.kind === 'refused' ? r.code : 'reply.unexpected', headline: t('main.sessionStart.theSessionCouldNotBeStarted'), detail: r.kind === 'refused' ? [r.headline, r.detail].filter(Boolean).join(': ') : `unexpected reply ${r.kind}` };
  }
  if (binding) log(`session ${r.sessionId} bound to ${binding.worktree_path} on ${binding.branch} (${binding.created_by_session ? 'created by the session' : 'attached'})`);
  /*
   * BLOCKER (REQ-MCP-126, 2026-11-25): everything below is POST-work on a run that ALREADY EXISTS — the notice cleanup,
   * the configuration's fatal notice, the isolation hint, the persona windows. The confirmation was reported above, so a
   * failure here is reported and does not travel out as if the start had not happened: a caller that freed a resource on
   * such a throw would free it for a run the host did start, which is how two runs come to exist. The start is still
   * `ok: true` — it did start — and the failure is logged as what it is.
   */
  try {
    await notices.clearForRunStart(r.sessionId);
    if (deps.configFatal) await deps.configFatal.loaded(root);
    if (forcedSessionId !== undefined && binding && input.background !== true) deps.raiseNotice('info', ISOLATION_REQUIRED_HINT(), t('main.sessionStart.thisSessionRunsOnBranch', { branch: binding.branch }), undefined, r.sessionId, root);
    if (input.background !== true) window?.personaWindows.destroyAll('a new session started');
  } catch (cause) {
    log(`session ${r.sessionId} started, but the post-start work failed: ${cause instanceof Error ? cause.message : String(cause)}`, 'warn');
  }
  return { ok: true, value: { sessionId: r.sessionId } };
}

/** The link to a workspace service, as `bindWorktree` uses it. */
type ServiceLink = CommandContext['services'] extends Map<string, infer S> ? S extends { readonly link: infer L } ? L : never : never;

/** What `bindWorktree` is asked: a new worktree on `branch` (its folder named by `key`), or a check of an existing one. */
export type WorktreeBindRequest = { readonly isolation: { readonly branch: string; readonly key: string } } | { readonly attach: { readonly path: string } };
export type WorktreeBindOutcome = { readonly ok: true; readonly binding: WorktreeBinding } | { readonly ok: false; readonly code: string; readonly headline: string; readonly detail?: string };

/**
 * REQ-GIT-010 / REQ-GIT-011, and PD-GIT-004: the ONE way main turns a worktree choice into a session's binding — a new
 * worktree created under the workspace's worktree storage (the configuration read first, so a configuration that does
 * not load creates nothing), or an existing worktree of the repository checked for an attach. The start coordinator and
 * the agent's `enter_worktree` (`agent-worktree.ts`) both bind through it; each says a refusal in its own words.
 */
export async function bindWorktree(link: ServiceLink, root: string, request: WorktreeBindRequest): Promise<WorktreeBindOutcome> {
  const unreachable = (cause: Error) => ({ kind: 'refused' as const, code: 'link.unreachable', headline: t('main.sessionStart.theWorkspaceServiceDidNotAnswer'), detail: cause.message });
  const failure = (r: ProcessReply): WorktreeBindOutcome => r.kind === 'refused'
    ? { ok: false, code: r.code, headline: r.headline, detail: [r.headline, r.detail].filter(Boolean).join(': ') }
    : { ok: false, code: 'reply.unexpected', headline: `unexpected reply ${r.kind}`, detail: `unexpected reply ${r.kind}` };
  if ('attach' in request) {
    const checked = await link.request({ kind: 'worktree.checkAttach', workspaceRoot: root, path: request.attach.path }, millis(60_000)).catch(unreachable);
    if (checked.kind !== 'worktree.attachable') return failure(checked);
    return { ok: true, binding: { worktree_path: checked.path, branch: checked.branch, base_branch: checked.baseBranch, base_revision: checked.baseRevision, created_by_session: false, merge_status: 'ready', integration_session_id: null } };
  }
  const config = await link.request({ kind: 'config.read', workspaceRoot: root }, millis(10_000)).catch(unreachable);
  if (config.kind !== 'config.snapshot') return failure(config);
  if (!config.snapshot.loadOk) return { ok: false, code: 'session.configuration', headline: t('main.sessionStart.theRunWasRefusedBeforeIt'), detail: config.snapshot.fatal ?? t('main.sessionStart.theConfigurationCouldNotBeLoaded') };
  const made = await link.request({ kind: 'worktree.create', workspaceRoot: root, branch: request.isolation.branch, collisionSafe: true, target: { kind: 'session', sessionId: request.isolation.key, subpath: config.snapshot.worktreeStorageSubpath } }, millis(120_000)).catch(unreachable);
  if (made.kind !== 'worktree.created') return failure(made);
  return { ok: true, binding: { worktree_path: made.path, branch: made.branch, base_branch: made.baseBranch, base_revision: made.baseRevision, created_by_session: true, merge_status: 'ready', integration_session_id: null } };
}
