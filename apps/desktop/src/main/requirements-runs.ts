import { t } from '@rotaris/i18n';
import type { CommandOutcome, DispatchReport, LaunchPreview, LiveBoardRun, ProcessEvent, ProcessReply, ReqId, RequirementsChanged, RequirementsCommandPayload, RequirementsRunsCommand, RunClaim, RunLaunchPreview, RunOutcome, RunPermissions, RunHostRequest, StandingDisclosure, WorkspaceServiceRequest, WorktreeBinding } from '@rotaris/contracts';
import { CONTRACT_SCHEMA_VERSION } from '@rotaris/contracts';
import { millis, type Millis } from '@rotaris/kernel';

/**
 * Part AP — main's run coordinator for the board (spec 08 §Runs Started from the Board, §Delivery Queue; ADR-0041's
 * second execution; REQ-TRACE-463..477). It is the SYSTEM actor of the `requirements.run.*` family: it claims the
 * scheduler's next dispatch from the workspace service, starts the session through the run host's existing
 * `session.start` — the same coordinator that drives a session the user starts by hand (REQ-TRACE-464) — records the
 * session id onto the run row the moment the run host answers (the row is written in the service's one transaction,
 * ADR-0041), and settles the row from the run host's own terminal event (REQ-TRACE-477). It also owns the two desktop
 * preferences of the elevation (REQ-TRACE-472/473) and answers the renderer's `requirements.runs` command, which is how a
 * surface asks for a launch preview, kicks a dispatch after an act or a queue change, suppresses the disclosure
 * permanently, or lists the board runs this process owns (REQ-TRACE-475).
 *
 * REQ-TRACE-470/471: the authorized board grant travels on this run's session.start.
 * The run host applies both permission fields to its captured configuration.
 */
export interface RequirementsRunsDeps {
  /** The workspace this instance has open, canonical, or undefined; and its run-host id. */
  readonly currentWorkspace: () => string | undefined;
  readonly currentWorkspaceId: () => string | undefined;
  /** Sends to the workspace service of `workspaceRoot`; undefined when none is running. */
  readonly service: (workspaceRoot: string, req: WorkspaceServiceRequest, bound: Millis) => Promise<ProcessReply> | undefined;
  readonly runHost: { request(req: RunHostRequest, bound: Millis): Promise<ProcessReply>; onEvent(fn: (e: ProcessEvent) => void): () => void };
  /** The run host process's exit: every board run it held is gone, and the reap runs with an empty live set (REQ-TRACE-476, SR-2). */
  readonly onRunHostExit: (fn: (code: number) => void) => void;
  readonly preferences: { read(key: 'requirements/fullPermissionRuns' | 'requirements/fullPermissionNoticeSuppressed'): boolean; write(key: 'requirements/fullPermissionRuns' | 'requirements/fullPermissionNoticeSuppressed', value: boolean): Promise<void> };
  readonly mintSessionId: () => string;
  /** Channel 10 to every live window (persist before publish: the service committed before it answered `changed`). */
  readonly broadcast: (payload: RequirementsChanged & { readonly v: typeof CONTRACT_SCHEMA_VERSION }) => void;
  readonly log: (message: string) => void;
}
export interface RequirementsRuns {
  handle(command: RequirementsRunsCommand): Promise<CommandOutcome>;
  /** Claims and starts every dispatch the scheduler offers now, for the focused window's workspace; serialised per workspace, so two kicks never start one claim twice. */
  dispatch(): Promise<DispatchReport>;
  /**
   * REQ-TRACE-476/482: the kick of a workspace open — the same dispatch, for THE WORKSPACE JUST OPENED rather than the
   * focused window's, so an automatic queue resumes where it stopped with no person acting. Main's post-open slot calls
   * it once per open, after the window is interactive; the claim's parse runs in the workspace service, off main's
   * thread, and a `manual` workspace with nothing armed is answered without one.
   */
  opened(workspaceRoot: string, workspaceId: string): Promise<DispatchReport>;
  live(): readonly LiveBoardRun[];
  /** REQ-TRACE-472: what the two preferences make of a launch nobody disclosed; stamped on every requirements command main sends the service (this coordinator's and the relay's). */
  standingDisclosure(): StandingDisclosure;
  /**
   * REQ-TRACE-464: closing the application ends the board's runs rather than orphaning them — as the application's quit,
   * which brings each to rest by `quit` (PD-ORCH-005 clauses 3 and 15). Best effort, bounded.
   * REQ-TRACE-469: this same request is what releases an unlimited approval wait — see the note on the implementation.
   */
  quitAll(reason: string): Promise<void>;
}

const BOUND_SERVICE = millis(60_000);
const BOUND_START = millis(30_000);
const BOUND_SHORT = millis(5_000);

/**
 * REQ-TRACE-477: the run host's terminal `execution_status`, classified for the row. `stopped` is the status a run that
 * reached its iteration limit persists (REQ-MONITOR-029's `max_iterations`, which its time limit shares): since OQ-180's
 * ruling (2026-10-06, R-071) it is a failure, so the card rests in Blocked with a run-failure blocker — as a user's stop,
 * which persists `paused`, already does — and a person decides when to resume it. Until then it was `cancelled`, which
 * rested the card in Ready, and under automatic scheduling the dispatch after every run's end started its next unit at
 * once, without bound. Only an explicit cancel (`cancelling`) still rests it in Ready.
 */
export function outcomeOf(executionStatus: string): RunOutcome {
  if (executionStatus === 'completed') return 'completed';
  if (executionStatus === 'cancelling') return 'cancelled';
  return 'failed';
}

/** REQ-TRACE-468: an unlimited wait is rendered as one, never as "0 seconds". */
export function approvalWaitOf(seconds: number): LaunchPreview['approvalWait'] {
  return { seconds, unlimited: seconds <= 0 };
}

export function createRequirementsRuns(deps: RequirementsRunsDeps): RequirementsRuns {
  /**
   * A board run this process owns, with the workspace it was started for. Its ending, its waiting-on-a-person fact, the
   * dispatch after it and the run host's exit reap address THAT workspace's service, never the focused window's (defect
   * note `a-board-run-is-settled-against-the-focused-windows-workspace-not-its-own.md`, REQ-TRACE-477/466/476).
   */
  interface Live { readonly id: ReqId; readonly unit: string; readonly permissions: RunPermissions; readonly root: string; readonly workspaceId: string; waiting: boolean }
  const runs = new Map<string, Live>();
  /**
   * REQ-TRACE-472: "Accepting SHALL suppress the disclosure for the remainder of that launch". The launch is the
   * application's — "subsequent launches" are what the permanent acceptance reaches — and main's lifetime is that launch,
   * so the plain acceptance is held here, in memory, and the next launch reads `due` again. The board tells main of it
   * through `requirements.runs {op: 'accept'}` (defect note
   * `accepting-the-disclosure-once-does-not-suppress-it-for-the-rest-of-the-launch.md`).
   */
  let acceptedThisLaunch = false;
  /** One dispatch in flight per workspace root: two kicks for one workspace share it, and a kick for another is not swallowed by it. */
  const dispatching = new Map<string, Promise<DispatchReport>>();

  const ask = async (root: string, command: RequirementsCommandPayload, bound: Millis = BOUND_SERVICE): Promise<{ readonly value: unknown; readonly changed?: { readonly generation: number; readonly affected: readonly ReqId[] | null } } | { readonly refused: string }> => {
    const pending = deps.service(root, { kind: 'requirements.command', workspaceRoot: root, command: { ...command, workspace: root }, actor: { kind: 'system' }, disclosure: standingDisclosure() }, bound);
    if (pending === undefined) return { refused: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
    let r: ProcessReply;
    try { r = await pending; } catch (e) { return { refused: e instanceof Error ? e.message : String(e) }; }
    if (r.kind !== 'requirements.result') return { refused: r.kind === 'refused' ? [r.headline, r.detail].filter(Boolean).join(': ') : `unexpected reply ${r.kind}` };
    if (r.changed !== undefined) {
      deps.broadcast({ v: CONTRACT_SCHEMA_VERSION, workspace: root, generation: r.changed.generation, affected: r.changed.affected });
      deps.log(`requirements: generation ${r.changed.generation} (${r.changed.affected === null ? 'whole board' : r.changed.affected.join(', ')}) after ${command.name} by the run coordinator`);
    }
    return { value: r.value, ...(r.changed === undefined ? {} : { changed: r.changed }) };
  };

  /**
   * REQ-TRACE-472: what the two preferences make of a launch nobody disclosed — `off` with the elevation switched off,
   * `suppressed` once accepted permanently, else `due`. Stamped on every command main sends the service, because the
   * service cannot read them, a launch it recovered after a restart is recorded undisclosed, and the queue it publishes
   * must read the same value its claim does (REQ-TRACE-478). `accepted` once a person accepted it, not permanently,
   * earlier in this launch (below).
   */
  const standingDisclosure = (): StandingDisclosure => (!deps.preferences.read('requirements/fullPermissionRuns') ? 'off' : deps.preferences.read('requirements/fullPermissionNoticeSuppressed') ? 'suppressed' : acceptedThisLaunch ? 'accepted' : 'due');

  const preview = async (root: string, id: ReqId, action: RunLaunchPreview['action']): Promise<CommandOutcome> => {
    const a = await ask(root, { name: 'requirements.run.preview', workspace: root, id, action });
    if ('refused' in a) return { ok: false, code: 'requirements.preview', headline: t('main.requirementsRuns.theLaunchCouldNotBePreviewed'), detail: a.refused };
    const facts = a.value as RunLaunchPreview | { ok: false; error: { reason: string } };
    if ('ok' in facts && facts.ok === false) return { ok: false, code: 'requirements.preview', headline: t('main.requirementsRuns.theLaunchCouldNotBePreviewed'), detail: facts.error.reason };
    const f = facts as RunLaunchPreview;
    // REQ-TRACE-472/473/474: on by default; suppressed permanently by acceptance; off in settings; silent where the workspace already opted in.
    const elevationOn = deps.preferences.read('requirements/fullPermissionRuns');
    const suppressed = deps.preferences.read('requirements/fullPermissionNoticeSuppressed');
    const disclosure: LaunchPreview['disclosure'] = !elevationOn ? 'off' : f.workspaceUnattended ? 'unattended' : suppressed ? 'suppressed' : acceptedThisLaunch ? 'accepted' : 'due';
    const permissions: RunPermissions = elevationOn && !f.workspaceUnattended ? 'permissive' : 'workspace';
    const value: LaunchPreview = { ...f, disclosure, permissions, approvalWait: approvalWaitOf(f.approvalTimeoutSeconds) };
    return { ok: true, value };
  };

  /** One claim → one `session.start`; the row is written the moment the run host answers, or the launch is abandoned with the reason (REQ-TRACE-463). */
  const startOne = async (workspaceId: string, claim: RunClaim): Promise<{ readonly started: true; readonly sessionId: string } | { readonly started: false; readonly reason: string }> => {
    const sessionId = deps.mintSessionId();
    const binding: WorktreeBinding = { worktree_path: claim.worktree.path, branch: claim.worktree.branch, base_branch: claim.worktree.baseBranch, base_revision: claim.worktree.baseRevision, created_by_session: false, merge_status: 'ready', integration_session_id: null };
    const elevate = claim.permissions === 'permissive';
    try {
      const r = await deps.runHost.request({ kind: 'session.start', workspaceId, prompt: claim.prompt, sessionId, effectiveRoot: claim.worktree.path, worktree: binding, ...(elevate ? { boardPermissions: 'permissive' as const } : {}) }, BOUND_START);
      if (r.kind !== 'session.started') return { started: false, reason: r.kind === 'refused' ? [r.headline, r.detail].filter(Boolean).join(': ') : `unexpected reply ${r.kind}` };
      if (r.sessionId !== sessionId) deps.log(`requirements: the run host minted ${r.sessionId} for the start that named ${sessionId}; the row carries the host's id`);
      return { started: true, sessionId: r.sessionId };
    } catch (e) {
      return { started: false, reason: e instanceof Error ? e.message : String(e) };
    }
  };

  const dispatchFor = (root: string, workspaceId: string): Promise<DispatchReport> => {
    const inFlight = dispatching.get(root);
    if (inFlight) return inFlight;
    const run = (async (): Promise<DispatchReport> => {
      const started: { id: ReqId; unit: string; sessionId: string }[] = [];
      const abandoned: { id: ReqId; unit: string; reason: string }[] = [];
      // Bounded by the scheduler: a claim comes back only while a slot is free and a disclosed launch is next (REQ-TRACE-478/481/483).
      for (let guard = 0; guard < 64; guard += 1) {
        const c = await ask(root, { name: 'requirements.run.claim', workspace: root });
        if ('refused' in c) { deps.log(`requirements: no claim (${c.refused})`); break; }
        const claim = c.value as RunClaim | null;
        if (claim === null) break;
        const s = await startOne(workspaceId, claim);
        if (s.started) {
          runs.set(s.sessionId, { id: claim.id, unit: claim.unit, permissions: claim.permissions, root, workspaceId, waiting: false });
          // REQ-TRACE-464: the session id onto the run row while the run executes, in the service's one transaction.
          const rec = await ask(root, { name: 'requirements.run.started', workspace: root, id: claim.id, unit: claim.unit, sessionId: s.sessionId, permissions: claim.permissions });
          if ('refused' in rec) deps.log(`requirements: ${claim.id} unit ${claim.unit} started as ${s.sessionId} but the row was not written (${rec.refused})`);
          deps.log(`requirements: ${claim.id} unit ${claim.unit} started as session ${s.sessionId} in ${claim.worktree.path} with ${claim.permissions} permissions`);
          started.push({ id: claim.id, unit: claim.unit, sessionId: s.sessionId });
        } else {
          await ask(root, { name: 'requirements.run.abandon', workspace: root, id: claim.id, unit: claim.unit, reason: s.reason });
          deps.log(`requirements: the start of ${claim.id} unit ${claim.unit} did not begin: ${s.reason}`);
          abandoned.push({ id: claim.id, unit: claim.unit, reason: s.reason });
        }
      }
      return { started, abandoned };
    })().finally(() => { dispatching.delete(root); });
    dispatching.set(root, run);
    return run;
  };
  const dispatch = (): Promise<DispatchReport> => {
    const root = deps.currentWorkspace();
    const workspaceId = deps.currentWorkspaceId();
    if (root === undefined || workspaceId === undefined) return Promise.resolve({ started: [], abandoned: [] });
    return dispatchFor(root, workspaceId);
  };

  // REQ-TRACE-477: a flow that terminates on its worker delivers its ending to the surface that was told it began; the next candidate follows under the scheduler.
  deps.runHost.onEvent((e) => {
    if (e.kind === 'run.result') {
      const live = runs.get(e.sessionId);
      if (live === undefined) return;
      runs.delete(e.sessionId);
      const root = live.root;
      const outcome = outcomeOf(e.result.execution_status);
      const detail = `${e.result.summary}${e.result.error ? ` — ${e.result.error}` : ''}`.trim() || `the run ended ${e.result.execution_status}`;
      void ask(root, { name: 'requirements.run.ended', workspace: root, sessionId: e.sessionId, outcome, detail }).then(() => dispatchFor(root, live.workspaceId)).catch((x: unknown) => deps.log(`requirements: the ending of ${e.sessionId} was not recorded (${String(x)})`));
    } else if (e.kind === 'publish.snapshot') {
      // REQ-TRACE-466: waiting on a person = a pending approval or question on the live run; the fact rides the run row's stage.
      const live = runs.get(e.payload.sessionId);
      if (live === undefined) return;
      const waiting = e.payload.session.pendingApprovals.length > 0 || e.payload.session.pendingQuestions.length > 0;
      if (waiting === live.waiting) return;
      live.waiting = waiting;
      const root = live.root;
      void ask(root, { name: 'requirements.run.waiting', workspace: root, sessionId: e.payload.sessionId, waiting }, BOUND_SHORT).catch(() => undefined);
    }
  });
  // REQ-TRACE-476 under SR-2: a run host that exited owned every board run; nothing is alive, and the reap settles the rows as interrupted with their work retained.
  deps.onRunHostExit((code) => {
    // Every workspace that held a board run is reaped, beside the focused window's as before.
    const roots = new Set([...runs.values()].map((l) => l.root));
    const focused = deps.currentWorkspace();
    if (focused !== undefined) roots.add(focused);
    const held = runs.size;
    runs.clear();
    deps.log(`requirements: the run host exited (${code}) holding ${held} board run(s); reaping ${roots.size} workspace(s) with an empty live set`);
    for (const root of roots) void ask(root, { name: 'requirements.run.reap', workspace: root, live: [] }).catch((x: unknown) => deps.log(`requirements: the reap of ${root} after the run host's exit failed (${String(x)})`));
  });

  return {
    async handle(command) {
      const root = deps.currentWorkspace();
      if (root === undefined) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.openAWorkspaceBeforeStartingIts') };
      switch (command.op) {
        case 'preview': {
          if (command.id === undefined || command.action === undefined) return { ok: false, code: 'requirements.preview', headline: 'A launch preview names the requirement and the action' };
          return preview(root, command.id, command.action);
        }
        case 'dispatch':
          return { ok: true, value: await dispatch() };
        case 'accept': {
          // REQ-TRACE-472: a plain acceptance suppresses the disclosure for the rest of this launch. The service is told at
          // once (a board read carries the new standing value, REQ-TRACE-478), so a launch it recovered undisclosed is
          // claimable and the queue stops asking for the disclosure, as after a permanent acceptance.
          const was = standingDisclosure();
          acceptedThisLaunch = true;
          if (standingDisclosure() !== was) {
            const told = await ask(root, { name: 'requirements.board', workspace: root });
            if ('refused' in told) deps.log(`requirements: the service was not told the disclosure is now ${standingDisclosure()} (${told.refused})`);
          }
          return { ok: true, value: { accepted: true } };
        }
        case 'suppress': {
          // REQ-TRACE-472: accepting permanently suppresses the disclosure in subsequent launches; settings can switch the behaviour off (`fullPermissionRuns`).
          await deps.preferences.write('requirements/fullPermissionNoticeSuppressed', command.suppressed ?? true);
          // REQ-TRACE-478: the queue the service published was computed under the standing disclosure before this
          // acceptance; a board read carries the new one, and the service answers it with the move for channel 10.
          const told = await ask(root, { name: 'requirements.board', workspace: root });
          if ('refused' in told) deps.log(`requirements: the service was not told the disclosure is now ${standingDisclosure()} (${told.refused})`);
          return { ok: true, value: { suppressed: command.suppressed ?? true } };
        }
        case 'live':
          return { ok: true, value: [...runs.entries()].map(([sessionId, l]) => ({ sessionId, id: l.id, unit: l.unit, waitingOnPerson: l.waiting, permissions: l.permissions }) satisfies LiveBoardRun) };
      }
    },
    dispatch,
    opened: (workspaceRoot, workspaceId) => dispatchFor(workspaceRoot, workspaceId),
    standingDisclosure,
    live: () => [...runs.entries()].map(([sessionId, l]) => ({ sessionId, id: l.id, unit: l.unit, waitingOnPerson: l.waiting, permissions: l.permissions })),
    /**
     * REQ-TRACE-464 ("Closing the application SHALL cancel the run rather than leave it orphaned") and REQ-TRACE-469
     * (an unlimited wait stays cancellable). The run is ended, never orphaned, but by clause 3's quit and not the
     * explicit cancel: no directive names REQ-TRACE-464 yet, so its word "cancel" is read through the quit and recorded
     * in OQ-108. The request is the run host's existing `session.control {op: 'announceShutdown'}` — the application's
     * quit (REQ-MONITOR-131), one per board run this process owns, issued at once and bounded. It is never gated on
     * what the run is doing, so a run blocked on an approval with no limit (`runtime.approval_timeout_seconds` = 0,
     * REQ-TRACE-467/468) is stopped without sitting out a budget that has no end. PD-ORCH-005 clauses 3 and 15: a quit
     * brings the run to rest by `quit`, as it does a session the user started by hand. The stop control's `cancel`
     * would rest it by `stop`, and since a stop request keeps its first reason, the run host's `shutdown` behind it
     * could not correct that (`docs/archive/defects/a-board-run-caught-by-a-quit-rests-as-a-stop.md`). The release itself
     * is the engine's: at a rest, what waits on a person is withdrawn by the quit (clause 9), never answered, which is
     * REQ-TOOLS-055's "only an answer or a cancellation releases the wait" as clause 9 narrows it. What this branch
     * measures is the coordinator's half (`requirements-runs.test.ts`); what it does NOT offer is the button a person
     * presses, which is REQ-TRACE-465's stop control on a board this branch does not host — stated as not built in the
     * ADR note and the handoff.
     */
    async quitAll(reason) {
      const ids = [...runs.keys()];
      if (ids.length === 0) return;
      deps.log(`requirements: ending ${ids.length} board run(s) for the quit: ${reason}`);
      await Promise.all(ids.map((sessionId) => deps.runHost.request({ kind: 'session.control', request: { op: 'announceShutdown', sessionId, args: {} } }, BOUND_SHORT).catch(() => undefined)));
    },
  };
}
