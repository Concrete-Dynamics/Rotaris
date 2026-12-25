import { PROJECT_CHAT_ENTRY_CAP, SKILLS_DISABLED_MESSAGE, type ImprovementArtifactRecord, type ProcessReply, type RunHostRequest } from '@rotaris/contracts';
import { asSessionId, millis, sessionContentInLog, toIsoUtc, type WorkspaceId } from '@rotaris/kernel';
import { openStore, StoreDal, forgetSpelling } from '@rotaris/store';
import { ADOPTION_ROLE, analyzeImprovement, captureRetrospectiveJob, CATALOGUE, interpretAdoption, projectChatFallbackRouting as fallbackRoutingOf, relativeTime, routeProjectAsk, surveyStep, timelineId, workspaceUsage, type ProjectChatRouting } from '@rotaris/engine';
import { modeComparison, renderUnavailability } from '@rotaris/agent-tools';
import { clearHooksDecision, decideHooks, hooksSummaryFor, setHookToggle } from './hooks.js';
import { REFS_ASK_BOUND } from './checkpoints.js';
import { configurationForExecutionRoot, type McpHost } from './mcp.js';
import { deleteSession, exportRecords, exportTrajectories, repairSessions, sessionFiles } from './session-actions.js';
import { CHECKPOINTS_DEFAULTS, liveStateProblems, type LiveState } from '@rotaris/config';
import { classifierSlotsOf, improvementCollectorOf, modelRefOf, previewRun, retrospectiveOf, thinkingOf } from './configuration.js';
import { entriesOfRouting, routeInputOf, rowOfInput, stateOfRows } from './project-chat.js'; // PD-ORCH-024
import { launchSession } from './launch.js';
import { SIDE_CHAT_LIMIT, SKILLS_DISCOVERING_CODE, SKILLS_DISCOVERY_STALLED, SKILLS_DISCOVERY_STALLED_CODE, SKILLS_STILL_DISCOVERING } from '@rotaris/contracts'; // OQ-386 point 1
import { SKILLS_CONFIGURATION_UNLOADED, SkillsUnloaded, writeSkillListing, writeSkillLoadMarker, type SkillHost, type SkillsWaiter } from './skills.js'; // REQ-CHAT-162, OQ-279, PD-CHAT-016
import { randomUUID } from 'node:crypto';
// The step-driven stand-in every proof runs against (`scripted-client.ts`); no provider, no key, no network.

/**
 * RUN HOST — one utilityProcess, forked after `app.ready`, living exactly as
 * long as the application (ADR-0002 #2). It holds every session lock this
 * application takes, and therefore everything that writes a session: the
 * session writers, the projection owners they feed, and the runs
 * (ADR-0008, ADR-0013, ADR-0043).
 *
 * It is HANDED a resolved store path and never reads the identifier file
 * (W-18). A publication leaves here already stamped; main relays it.
 *
 * ADR-0058 step 3b: the refusal of new runs is a lease this process expires
 * itself, so a workspace service that died releases the workspace by doing
 * nothing.
 *
 * WHERE THE MODEL AND THE RUNTIME COME FROM — the configuration files, loaded
 * per run start with the live state on top (ADR-0036/0037, `configuration.ts`).
 * The dialect switch (`scriptedDialect`, compiled out of a packaged build) selects
 * a built-in scripted client for every model (verification only). A fatal file or an unreachable entry model refuses
 * the run before it starts (REQ-EVENTS-021, REQ-CONFIG-478).
 */
import { type RunHost } from './host.js';
import { LEASE_ASK_MS } from './leased-credentials.js';

/**
 * THE RUN HOST'S DISPATCH — one request in, one reply out, over everything `createRunHost` built.
 *
 * It answers `RunHostRequest` and nothing else, and it is total over that union by the same discipline main's
 * command table follows: a kind the contract declares and this file does not answer refuses rather than throwing,
 * because the reply is what the caller is waiting on.
 *
 * The host arrives as an argument rather than as a closure over module scope, which is the whole point: this file
 * can be imported without starting a run host, and a caller can hand it one that was built for a test.
 */
export async function dispatch(req: RunHostRequest, h: RunHost): Promise<ProcessReply> {
  const {
    clocks,
    lease,
    stores,
    ask,
    log,
    asState,
    presenters,
    presenter,
    hostEnv,
    configDir,
    configured,
    leased,
    sessionRoots,
    configuredRuns,
    heldBy,
    nextRun,
    runBearers,
    improvementContexts,
    improvementControllers,
    mcp,
    confinement,
    settleConfinement,
    configurationDeps,
    skills,
    configure,
    leaseReports,
    leasedCredentials,
    endClaudeCli,
    continuationLeaseForSession,
    retrospectiveSetup,
    rungMemory,
    configuredFor,
    reloadConfiguration,
    sessions,
    sessionActions,
    terminalHost,
  } = h;
  /**
   * PD-CHAT-016 — the user's force-load (a skill's command, `/skill <path>`, Settings' "Load skill file…"), marked in the
   * session the window follows through that session's own writer. False when no session is followed or loaded: the
   * composer then shows REQ-WORKSPACE-073's toast as before (clause 4).
   */
  const markUserLoad = (sessionId: string | undefined, skill: string): boolean => {
    if (sessionId === undefined || sessionId === '') return false;
    const marked = writeSkillLoadMarker(sessions.writer(asSessionId(sessionId)), skill, { kind: 'user' });
    if (marked) log(`skills: '${skill}' force-load marked in session ${sessionId}'s transcript`);
    return marked;
  };
  /*
   * REQ-SANDBOX-097 for every run-launching continuation (`session.continue`, `session.prompt`, `session.planDecision`,
   * `session.retry`, and the restarts of REQ-NOTIFY-070 and REQ-NOTIFY-074): the availability decision is settled before the
   * run does anything else — before the continuation lease (REQ-PROVIDER-066) and before the engine's `configure`, whose
   * ADR-0022 gate reads the cached verdict synchronously — exactly as `launchSession` settles it for a run start. One probe
   * per process, cached (REQ-SANDBOX-067), so a settled verdict costs nothing here. A refusal then carries the backend's
   * reason and remediation (REQ-SANDBOX-095/071). Until 2026-10-20 no continuation settled it: one reached before a run start
   * or a `confinement.status` read was refused "No OS-level confinement can be used on this host." even where confinement
   * was available (docs/archive/defects/a-continuation-before-the-confinement-verdict-settles-is-refused-as-confinement-unavailable.md).
   */
  const settledContinuationLease = async (sessionId: string): Promise<ProcessReply | null> => {
    await settleConfinement();
    return continuationLeaseForSession(sessionId);
  };
  switch (req.kind) {
    case 'hello':
      // PD-PROVIDER-001: main reads the provider catalogue, which this process cannot; the caps arrive with the handshake.
      if (req.sharedQuotaCaps !== undefined) h.sharedQuotaCaps = req.sharedQuotaCaps;
      return { kind: 'hello', process: 'run-host', pid: process.pid };
    case 'ping':
      return { kind: 'pong' };
    case 'workspace.opened': {
      if (lease.isRefusing(req.workspaceId as WorkspaceId)) return { kind: 'refused', code: 'workspace.refusing', headline: 'New runs are refused for this workspace while a restore is under way' };
      const db = openStore(req.storeFile);
      const dal = new StoreDal(db);
      stores.set(req.workspaceId, { file: req.storeFile, root: req.workspaceRoot, db, dal });
      const t = dal.totals();
      log(`opened ${req.storeFile} (${t.sessions} sessions, ${t.rows} rows)`);
      /*
       * REQ-WORKSPACE-058 (ADR-0063): "discovery runs automatically on workspace open with no user action".
       * FALSIFIED 2026-10-20, kept beside its replacement: "Warmed off the reply so it cannot delay the open; a failure here
       * is logged and costs nothing, because the next ask discovers on a cold cache anyway." The warm-up was a
       * `queueMicrotask`, and the microtask ran before the reaction `index.ts` attaches to this promise to post the reply, so
       * the synchronous walk ran first and held the loop while it did: 8,201.5 ms beside the full suite, against main's
       * 5,000 ms bound (docs/archive/defects/the-run-hosts-skill-discovery-at-a-workspace-open-runs-before-its-workspace-opened-reply.md).
       * OQ-386 point 1 (ruled 2026-10-21): the warm-up starts from a zero-delay timer on the clock port, which runs after the
       * reply is posted, and reads the tree asynchronously, a few reads at a time (`SkillHost.warm`). A failure is still
       * logged and still costs nothing; the `skills.*` requests below wait for a warm-up in flight rather than walk again.
       */
      clocks.timers.after(millis(0), () => { void skills.warm(req.workspaceRoot); });
      return { kind: 'workspace.ack', workspaceId: req.workspaceId };
    }
    /*
     * ADR-0063 — portable skills. The first four answer with the same `skills.state` shape, so no caller has to
     * ask again to redraw, and `loaded` names the skill for the toast. None persists anything: REQ-WORKSPACE-073
     * and REQ-WORKSPACE-151 both scope their effect to the session and leave `skills.overrides` exactly as it
     * was, which is why the row a surface draws keeps showing the PERSISTED policy. The fifth, `skills.list`
     * (REQ-CHAT-162), persists exactly one thing — a transcript row — and changes no policy either.
     *
     * OQ-386 point 1: `skills.read`, `skills.forceLoad`, `skills.loadFile` and `skills.list` first wait for the warm-up a
     * workspace open started (`SkillHost.settled`, at once when none is in flight, and bounded), so the tree is read once
     * rather than a second time beside it. `skills.rescan` does not: it is the request that discards what the warm-up would
     * store. OQ-279's refusal is not queued behind that wait: the saved configuration's fault is read first and refused at
     * once (`skillsAnswerSettled`); only a request it does not refuse waits.
     */
    case 'skills.read':
      return skillsAnswerSettled(skills, req.workspaceRoot, 'read', () => ({ kind: 'skills.state', state: skills.state(req.workspaceRoot, req.sessionId) }));
    case 'skills.rescan':
      return skillsAnswer(skills, req.workspaceRoot, () => {
        // REQ-WORKSPACE-069: re-read from disk, re-project, change no policy, mark nothing dirty.
        const before = skills.state(req.workspaceRoot, req.sessionId).skills.length;
        skills.rescan(req.workspaceRoot);
        const state = skills.state(req.workspaceRoot, req.sessionId);
        log(`skills: rescanned ${req.workspaceRoot} — ${before} → ${state.skills.length}`);
        return { kind: 'skills.state', state };
      });
    case 'skills.forceLoad':
      return skillsAnswerSettled(skills, req.workspaceRoot, 'gesture', () => {
        const r = skills.forceLoad(req.workspaceRoot, req.sessionId, req.name);
        if (!r.ok) return { kind: 'refused', code: r.reason === 'disabled' ? 'skills.disabled' : 'skills.unknown', headline: r.reason === 'disabled' ? SKILLS_DISABLED_MESSAGE() : r.reason };
        // PD-CHAT-016 clause 4: the force-load's marker, in the followed session's transcript; the toast only when none could be written.
        return { kind: 'skills.state', state: skills.state(req.workspaceRoot, req.sessionId), loaded: r.name, marked: markUserLoad(req.sessionId, r.name) };
      });
    case 'skills.loadFile':
      return skillsAnswerSettled(skills, req.workspaceRoot, 'gesture', () => {
        const r = skills.loadFile(req.workspaceRoot, req.sessionId, req.path);
        // REQ-WORKSPACE-151: a failure is reported with the reason REQ-WORKSPACE-057 gives and leaves the catalog unchanged.
        if (!r.ok) return { kind: 'refused', code: 'skills.load-failed', headline: r.reason };
        return { kind: 'skills.state', state: skills.state(req.workspaceRoot, req.sessionId), loaded: r.name, marked: markUserLoad(req.sessionId, r.name) };
      });
    case 'skills.list':
      return skillsAnswerSettled(skills, req.workspaceRoot, 'gesture', () => {
        // REQ-CHAT-162: one saved system row, through the followed session's own writer (`writeSkillListing` says why).
        const r = writeSkillListing(sessions.writer(asSessionId(req.sessionId)), skills.state(req.workspaceRoot, req.sessionId));
        if (!r.ok) return { kind: 'refused', code: r.code, headline: 'The skills could not be listed in the transcript', detail: r.reason };
        log(`skills: listed ${r.count} skill(s) into session ${req.sessionId} as transcript row ${r.index}`);
        return { kind: 'skills.listed', count: r.count, index: r.index };
      });
    case 'workspace.refuseRuns':
      lease.refuse(req.workspaceId as WorkspaceId, millis(req.leaseMs));
      return { kind: 'workspace.ack', workspaceId: req.workspaceId };
    case 'workspace.renewLease':
      lease.renew(req.workspaceId as WorkspaceId, millis(req.leaseMs));
      return { kind: 'workspace.ack', workspaceId: req.workspaceId };
    case 'workspace.closeStore': {
      const s = stores.get(req.workspaceId);
      if (s?.db) { s.db.close(); forgetSpelling(s.file); s.db = null; s.dal = null; }
      return { kind: 'workspace.ack', workspaceId: req.workspaceId };
    }
    case 'workspace.release': {
      lease.release(req.workspaceId as WorkspaceId);
      const s = stores.get(req.workspaceId);
      if (s && !s.db) { s.db = openStore(s.file); s.dal = new StoreDal(s.db); }
      return { kind: 'workspace.ack', workspaceId: req.workspaceId };
    }
    case 'workspace.closing': {
      const s = stores.get(req.workspaceId);
      if (s) for (const [artifactId, context] of improvementContexts) {
        if (context.run.cfg.workspaceRoot !== s.root) continue;
        improvementControllers.get(artifactId)?.abort();
        improvementControllers.delete(artifactId);
        improvementContexts.delete(artifactId);
      }
      if (s?.db) { s.db.close(); forgetSpelling(s.file); }
      stores.delete(req.workspaceId);
      return { kind: 'workspace.ack', workspaceId: req.workspaceId };
    }
    case 'circuit_breaker.status': {
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.unknown', headline: 'That workspace is not open in the run host' };
      const run = configuredFor(s.root);
      return { kind: 'circuit_breaker.status', enabled: (run?.cfg.circuitBreaker.enabled ?? false) && process.env['ROTARIS_CIRCUIT_BREAKER'] !== 'off' };
    }
    case 'config.liveState': {
      // ADR-0037 Tier B: main hands over what a workspace's Settings page holds unsaved; the next run start there reads it. REQ-CONFIG-111:
      // a value the load's schema rejects is refused at the handover and the state held before stays, so the run start never
      // meets it in a scope file's name (docs/archive/defects/a-live-setting-the-load-schema-rejects-is-reported-in-a-scope-file-that-does-not-hold-it.md).
      const state = req.state as LiveState;
      const problems = liveStateProblems(state);
      if (problems.length > 0) {
        const detail = problems.map((p) => `${p.path}: ${p.message}`).join('; ');
        log(`config: the live settings were refused, the ones held before stay — ${detail}`, 'warn');
        return { kind: 'refused', code: 'config.live-state-invalid', headline: 'The live settings were refused', detail };
      }
      if (Object.keys(state).length === 0) h.liveStates.delete(req.workspaceRoot);
      else h.liveStates.set(req.workspaceRoot, state);
      return { kind: 'ack' };
    }
    case 'session.list': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      return { kind: 'session.list', sessions: sessions.list(s.dal, s.root) };
    }
    case 'workspace.usage': {
      // REQ-SHELL-044/045: the status strip's tokens and cost, from the stored sessions' own aggregates.
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      return { kind: 'workspace.usage', ...workspaceUsage(s.dal.listSessions(), s.root) };
    }
    case 'session.resume': {
      // REQ-MONITOR-249/252/258: multi-session host — loading/focusing another session stays available
      // while a run is active. Only the target session itself is guarded, inside Sessions.resume
      // (already-live → run-active, lock held elsewhere → lock-held); a blanket activeRunCount gate
      // here would forbid every focus switch and every 2nd concurrent start.
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      const resumed = sessions.resume(s.dal, s.root, asSessionId(req.sessionId));
      if (!resumed.ok) return { kind: 'refused', code: `session.${resumed.error.code}`, headline: 'The session could not be loaded', detail: resumed.error.reason };
      // Recorded only once the engine has loaded the session from THIS workspace's store: a `focus-session` notice pressed in
      // a window holding another workspace asks for a session this store does not hold, and recording it first moved a session
      // live elsewhere onto this workspace's continuation lease (REQ-NOTIFY-044, PD-SHELL-001;
      // docs/archive/defects/a-focus-session-notice-action-acts-in-a-window-holding-another-workspace.md).
      sessionRoots.set(req.sessionId, s.root);
      return { kind: 'session.resumed', sessionId: resumed.value.sessionId };
    }
    case 'session.start': {
      if (lease.isRefusing(req.workspaceId as WorkspaceId)) return { kind: 'refused', code: 'workspace.refusing', headline: 'New runs are refused for this workspace while a restore is under way' };
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      return launchSession(req, {
        instructionsFor: (text) => skills.profileContext(s.root, req.worktree?.worktree_path ?? req.effectiveRoot ?? s.root, text),
        workspaceRoot: s.root, attended: presenters.attended, configuration: configurationDeps, settleConfinement,
        leaseCredentials: async (providers) => {
          const answer = await ask({ kind: 'credentials.lease', providerIds: [...providers] }, millis(LEASE_ASK_MS)).catch((e: Error) => { log(`credential lease: main did not answer the lease (${e.message})`, 'warn'); return null; });
          const bearers = answer?.kind === 'credentials.leased' ? answer.bearers : {};
          leasedCredentials.absorb(providers, answer?.kind === 'credentials.leased' ? answer : null);
          // REQ-PROVIDER-068's opening report, said once per workspace root and then only when it changes.
          leaseReports.report(s.root, answer?.kind === 'credentials.leased' ? answer.report : null, (m) => log(m));
          return bearers;
        },
        start: (setup, bearers) => {
          // Publish the setup only when its credential lease has settled. Deferred run ports use the session key.
          const sessionId = req.sessionId ?? randomUUID();
          sessionRoots.set(sessionId, s.root);
          const previousSetup = configuredRuns.get(sessionId);
          const previousBearers = runBearers.get(sessionId);
          const restore = () => {
            if (previousSetup) configuredRuns.set(sessionId, previousSetup); else configuredRuns.delete(sessionId);
            if (previousBearers) runBearers.set(sessionId, previousBearers); else runBearers.delete(sessionId);
          };
          configuredRuns.set(sessionId, setup);
          runBearers.set(sessionId, bearers);
          configured.set(s.root, setup);
          leased.set(s.root, bearers);
          /*
           * REQ-WORKSPACE-058 (ADR-0063): **session creation** clears the catalog cache, so skills are
           * re-discovered from disk at each new session, and adopts any gesture the user made before this
           * session existed (OQ-58's pending bucket). It sits HERE and not in `configure`, which also runs for
           * every continuation: a continuation is a further run of an existing session, not a new one, and
           * clearing the cache there would re-read the tree on every prompt for no rule that asks for it.
           */
          skills.onSessionCreated(s.root, sessionId);
          mcp.newConfiguration(setup.cfg);
          const executionRoot = req.worktree?.worktree_path ?? req.effectiveRoot ?? s.root;
          // REQ-MCP-034/050: discovery ahead of the run launches what the run will — against the tree it executes in.
          void mcp.prepare(configurationForExecutionRoot(setup.cfg, executionRoot), executionRoot).catch((e: unknown) => log(`mcp: discovery ahead of the run failed: ${String(e)}`, 'warn'));
          if (req.effectiveRoot !== undefined && req.effectiveRoot !== s.root) log(`session ${sessionId} is isolated: the run works in ${req.effectiveRoot}${req.worktree ? ` on branch ${req.worktree.branch}` : ''}; the record stays under ${s.root}`);
          try {
            // REQ-WORKSPACE-060 (ADR-0063): the session's context units reach the launch as a getter, read at every
            // agent construction. REQ-WORKSPACE-050: the catalog from the BASE workspace, the context files from the
            // root the run EXECUTES in — the worktree's own `AGENTS.md` where the branch changed it.
            const r = sessions.start(s.dal!, s.root, req.prompt, { setup: { ...setup, contextUnits: () => skills.contextUnits(s.root, sessionId, executionRoot, setup.profileInstructions) }, sessionId, runType: req.runType ?? 'task_run', ...(req.worktree === undefined ? {} : { worktree: req.worktree }), ...(req.sandboxMode === undefined ? {} : { sandboxMode: req.sandboxMode }), ...(req.attachments === undefined ? {} : { attachments: req.attachments }), ...(req.initialTodo === undefined ? {} : { initialTodo: req.initialTodo }), ...(req.moneyStop === undefined ? {} : { moneyStop: req.moneyStop }), ...(req.contextSize === undefined ? {} : { contextSize: req.contextSize }), ...(req.goal === undefined ? {} : { goal: req.goal }), ...(req.permissionMode === undefined ? {} : { permissionMode: req.permissionMode }), ...(req.entryModel === undefined ? {} : { entryModel: req.entryModel }) });
            if (r.ok) log(`session ${r.value} started; row 0 recorded; the run is executing`);
            else restore();
            return r;
          } catch (cause) {
            restore();
            throw cause;
          }
        },
      });
    }
    /**
     * PD-LIBRARY-002 (ADR-0065 decision 5): the pass a person started. It has no run to inherit a model, a
     * credential or a store handle from, so it resolves each by the run-free paths this host already owns —
     * `retrospectiveSetup` for the configuration completed over the bearers it leased — and captures against the
     * store main already opened for the workspace. Nothing is written here: the job goes back to main, which
     * enqueues it on the one coordinator both passes share.
     */
    case 'retrospective.capture': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      // F2 (the live run at ce5f952): leased first and completed over the bearers it leased, as a run's setup is.
      const leased = await retrospectiveSetup(s.root);
      if (leased.kind === 'refused') return leased.reply;
      // PD-LIBRARY-002: "A workspace with no resolvable retrospective model captures no pass" — said as the configured case below
      // says it. An entry role with no usable model no longer reaches here while the retrospective's own model resolves
      // (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-the-entry-role-has-no-usable-model.md).
      if (leased.kind === 'no-model') {
        log(`retrospective: ${leased.reason}`);
        return { kind: 'refused', code: 'retrospective.no-model', headline: 'No retrospective analyst is configured' };
      }
      /*
       * Only a configuration that did not load reaches here (`LeasedSetup`); one that loaded and refused the pass comes back as
       * `refused` with its own reason above. REQ-NOTIFY-254: the loader's reason travels as the detail, not in the log alone
       * (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-confinement-is-requested.md).
       */
      if (leased.kind === 'unconfigured') {
        log(leased.reason, 'warn');
        return { kind: 'refused', code: 'retrospective.no-configuration', headline: 'The workspace configuration could not be loaded', detail: leased.reason };
      }
      const setup = leased.setup;
      /*
       * PD-LIBRARY-002 revision 6 (OQ-363, ruled 2026-10-20 under R-072): "The configuration's load warnings and referential
       * messages are written to the application log when the pass is captured, one warning line each." The setup reads no
       * attendedness, so its referential messages are among its warnings whatever the presenter. Only a run's start and
       * continuation wrote a setup's warnings before; no retrospective path did. The analysis repeats this preparation and
       * writes none, so each line is written once per pass.
       */
      for (const warning of setup.warnings ?? []) log(`retrospective: ${warning}`, 'warn');
      const collector = retrospectiveOf(setup.cfg, setup.scripted);
      if (collector === null) return { kind: 'refused', code: 'retrospective.no-model', headline: 'No retrospective analyst is configured' };
      // REQ-LIBRARY-019/030: the prior proposals are evidence, and a history that could not be read is a source
      // reported unavailable rather than one silently missing.
      const historyReply = await ask({ kind: 'improvements.command', workspaceRoot: s.root, command: { action: 'list' } }, millis(10_000)).catch((cause: Error) => {
        log(`retrospective: the proposal history could not be read (${cause.message})`, 'warn');
        return null;
      });
      const prior = historyReply?.kind === 'improvements.result' ? (historyReply.value as ImprovementArtifactRecord[]).map((record) => record.artifact) : [];
      const job = captureRetrospectiveJob(s.dal, {
        workspaceId: req.workspaceId, workspaceRoot: s.root, generatedAt: toIsoUtc(clocks.wall.instant()),
        timeoutSeconds: setup.cfg.runtime.retrospective_timeout, collectorModel: collector.key,
        priorArtifactsAvailable: historyReply?.kind === 'improvements.result', priorArtifacts: prior,
        // PD-LIBRARY-002 pointed this read at REQ-WORKSPACE-041's discovery BY NAME, and `PD-WORKSPACE-002`
        // has since widened that rule and put a switch on every file. The run host owns the policy, so it
        // decides the set here and the engine reads what it is handed — the switches decided by the one
        // computation injection uses (OQ-65), and of that set only the files at the workspace root:
        // PD-LIBRARY-002 revision 2 keeps the global, home-relative and machine-wide bases out of the analysis
        // (OQ-235, ruled under R-072). Until 2026-10-13 this passed `skills.instructionFiles` whole.
        instructionFiles: skills.retrospectiveInstructionFiles(s.root),
      });
      if (job === null) return { kind: 'refused', code: 'retrospective.no-evidence', headline: 'This workspace has no history to look back over yet' };
      log(`retrospective: captured ${job.artifact_id} over ${job.considered_session_ids.length} session(s) for ${s.root}`);
      return { kind: 'retrospective.captured', job };
    }
    case 'improvement.analyze': {
      /*
       * Both passes analyse through one function (ADR-0065 decision 1). A post-run job carries the run that
       * captured it; a retrospective has none, so it resolves the workspace's configuration afresh — and its
       * model comes from its own slot, never the sibling's.
       */
      const context = improvementContexts.get(req.job.artifact_id);
      let run = context?.run ?? null;
      if (run === null && req.job.pass === 'retrospective') {
        // PD-LIBRARY-002 with ADR-0030: the analysis leases again and runs on the setup completed over that lease (F2).
        const leased = await retrospectiveSetup(req.job.workspace_root);
        if (leased.kind === 'refused') return leased.reply;
        if (leased.kind === 'no-model') return { kind: 'refused', code: 'improvement.no-model', headline: 'No improvement analyst is configured' };
        // REQ-NOTIFY-254: an unloadable configuration is said as one, with the loader's reason — never as an expired job, which
        // it read until 2026-10-15 (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-confinement-is-requested.md).
        if (leased.kind === 'unconfigured') {
          log(leased.reason, 'warn');
          return { kind: 'refused', code: 'improvement.no-configuration', headline: 'The workspace configuration could not be loaded', detail: leased.reason };
        }
        run = leased.setup;
      }
      if (!run) return { kind: 'refused', code: 'improvement.expired', headline: 'The captured improvement job is no longer available' };
      const collector = req.job.pass === 'retrospective' ? retrospectiveOf(run.cfg, run.scripted) : improvementCollectorOf(run.cfg, run.scripted);
      if (collector === null) return { kind: 'refused', code: 'improvement.no-model', headline: 'No improvement analyst is configured' };
      const controller = new AbortController();
      improvementControllers.set(req.job.artifact_id, controller);
      try {
        // OQ-189 (PD-MONITOR-007): a post-run job runs on the model resolved at its capture, the session's overrides followed.
        const chosen = req.job.pass === 'retrospective' ? collector : context?.analyst ?? collector;
        const artifact = await analyzeImprovement(req.job, { backend: run.model.backend, model: chosen.model, thinking: chosen.thinking, timers: clocks.timers, credentialFor: run.model.config.credentialFor, warn: (message) => log(message, 'warn') }, controller.signal);
        return { kind: 'improvement.analyzed', artifact };
      } finally {
        improvementControllers.delete(req.job.artifact_id);
        improvementContexts.delete(req.job.artifact_id);
      }
    }
    case 'adoption.interpret': {
      /*
       * Domain 22 (PD-TRACE-001), REQ-ADOPT-012: the adoption assistant's one interpretation, on the model the
       * `requirements-engineer` role resolves to — the configuration loaded and leased afresh, as a retrospective's is,
       * since no run carries it. The answer goes back as text; the workspace service validates it (REQ-ADOPT-013).
       */
      const leased = await retrospectiveSetup(req.workspaceRoot);
      if (leased.kind === 'refused') return leased.reply;
      if (leased.kind === 'unconfigured') {
        log(leased.reason, 'warn');
        return { kind: 'refused', code: 'adoption.no-configuration', headline: 'The workspace configuration could not be loaded', detail: leased.reason };
      }
      if (leased.kind === 'no-model') return { kind: 'refused', code: 'adoption.no-model', headline: `No model is configured for the ${ADOPTION_ROLE} role` };
      const run = leased.setup;
      const name = run.cfg.personas[ADOPTION_ROLE]?.model ?? null;
      const model = modelRefOf(run.cfg, name, run.scripted);
      if (model === null || name === null) return { kind: 'refused', code: 'adoption.no-model', headline: `No model is configured for the ${ADOPTION_ROLE} role` };
      const answer = await interpretAdoption(req.detection, { backend: run.model.backend, model, thinking: thinkingOf(run.cfg.models[name]), timers: clocks.timers, credentialFor: run.model.config.credentialFor }, new AbortController().signal);
      // PD-STARTUP-011 / REQ-STARTUP-134: the interpretation is model output — its source, kind and byte length, never its text.
      log(`adoption: interpretation for ${req.workspaceRoot} on ${model.providerId}/${model.modelId}: ${answer.ok ? sessionContentInLog('model output', `the ${ADOPTION_ROLE} role's model`, answer.text) : answer.reason}`, answer.ok ? 'info' : 'warn');
      return answer.ok ? { kind: 'adoption.interpreted', text: answer.text, model: `${model.providerId}/${model.modelId}` } : { kind: 'refused', code: 'adoption.interpretation', headline: 'The model gave no usable interpretation', detail: answer.reason };
    }
    // PD-CHAT-020. One ordinary model turn, with neither session state nor tools.
    case 'sideChat.ask': {
      const leased = await retrospectiveSetup(req.workspaceRoot);
      if (leased.kind === 'refused') return leased.reply;
      if (leased.kind !== 'configured') return { kind: 'refused', code: 'sideChat.model', headline: 'Configure a workspace model before asking a side question.' };
      const { backend, config } = leased.setup.model;
      const timeoutMs = Math.min(config.modelTimeoutMs, 120_000);
      const controller = new AbortController();
      const timer = clocks.timers.after(millis(timeoutMs), () => controller.abort());
      try {
        const answer = await backend.runTurn({
          persona: 'side-chat', systemPrompt: 'You are answering a side question. You can only see this conversation. Give a concise answer. You cannot run tools or change files.',
          messages: req.messages.map(({ role, text }) => ({ role, content: [{ kind: 'text', text }] })),
          tools: [], model: config.model, thinking: config.thinking, timeoutMs, retries: 0,
          resolveCredential: config.credentialFor(config.model),
        }, { delta: () => undefined, reasoning: () => undefined, usage: () => undefined }, controller.signal);
        if (answer.status === 'failed') return { kind: 'refused', code: 'sideChat.failed', headline: answer.error.headline };
        const text = answer.text.trim();
        if (!text) return { kind: 'refused', code: 'sideChat.empty', headline: 'The model returned an empty answer. Try again.' };
        return { kind: 'sideChat.answer', text: text.length > SIDE_CHAT_LIMIT ? text.slice(0, SIDE_CHAT_LIMIT - 1) + '…' : text };
      } finally { timer.cancel(); }
    }
    case 'survey.step': {
      /*
       * PD-TRACE-002 clause 3: one step of the survey, on the model the `requirements-engineer` role resolves to — the
       * configuration loaded and leased afresh, as the interpretation's is, since no run carries it. No tool is offered:
       * the answer is one JSON action the workspace service, which can only read, carries out.
       */
      const leased = await retrospectiveSetup(req.workspaceRoot);
      if (leased.kind === 'refused') return leased.reply;
      if (leased.kind === 'unconfigured') {
        log(leased.reason, 'warn');
        return { kind: 'refused', code: 'adoption.no-configuration', headline: 'The workspace configuration could not be loaded', detail: leased.reason };
      }
      if (leased.kind === 'no-model') return { kind: 'refused', code: 'adoption.no-model', headline: `No model is configured for the ${ADOPTION_ROLE} role` };
      const run = leased.setup;
      const name = run.cfg.personas[ADOPTION_ROLE]?.model ?? null;
      const model = modelRefOf(run.cfg, name, run.scripted);
      if (model === null || name === null) return { kind: 'refused', code: 'adoption.no-model', headline: `No model is configured for the ${ADOPTION_ROLE} role` };
      const answer = await surveyStep(req.messages, { backend: run.model.backend, model, thinking: thinkingOf(run.cfg.models[name]), timers: clocks.timers, credentialFor: run.model.config.credentialFor }, new AbortController().signal);
      // PD-STARTUP-011 / REQ-STARTUP-134: a step's answer is model output — its source, kind and byte length, never its text.
      log(`survey: step ${Math.ceil(req.messages.length / 2)} for ${req.workspaceRoot} on ${model.providerId}/${model.modelId}: ${answer.ok ? sessionContentInLog('model output', `the ${ADOPTION_ROLE} role's model`, answer.text) : answer.reason}`, answer.ok ? 'info' : 'warn');
      return answer.ok ? { kind: 'survey.stepped', text: answer.text, model: `${model.providerId}/${model.modelId}` } : { kind: 'refused', code: 'adoption.interpretation', headline: 'The model gave no usable answer', detail: answer.reason };
    }
    case 'improvement.cancel': {
      improvementControllers.get(req.artifactId)?.abort();
      improvementControllers.delete(req.artifactId);
      improvementContexts.delete(req.artifactId);
      return { kind: 'ack' };
    }
    case 'session.continue': {
      // REQ-SESSION-110 / REQ-MONITOR-125: resolve a pause, or continue a paused session or one a crash left
      // (PD-ORCH-005 clause 18); no user row is appended. `continueSession` decides the todo: a session with nothing
      // open whose last request finished — crash-left, `paused` by a pause, a stop or the application's quit accepted
      // after its iteration closed, `paused` by a plan Cancel, a stop or a quit of the plan cycle held after a resumed
      // iteration (PD-ORCH-003 revision 2, OQ-104), or `paused_message_limit` by a limit reached as the iteration that
      // finished it closed — takes that request up again as a task (OQ-103).
      // REQ-PROVIDER-066 (the continuation lease): refresh the bearers before the run resolves its setup.
      const leaseRefusal = await settledContinuationLease(req.sessionId);
      if (leaseRefusal) return leaseRefusal;
      // PD-ORCH-005 clause 6: resuming the open iteration is the default; `withoutPaused` declines it.
      const r = sessions.continueSession(asSessionId(req.sessionId), req.action, { withoutPaused: req.withoutPaused === true, ...(req.inbound ? { inbound: true } : {}) });
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: r.error.code === 'confinement' ? 'The run was refused before it started' : 'The session could not be continued', detail: r.error.reason };
      log(`session ${req.sessionId} ${req.action}: ${r.value.resumed ? 'a continuation run is executing' : 'left paused'}${r.value.messageLimit === null ? '' : ` (message limit ${r.value.messageLimit})`}`);
      return { kind: 'session.continued', sessionId: req.sessionId, resumed: r.value.resumed, messageLimit: r.value.messageLimit };
    }
    case 'session.restartOnFallback': {
      // REQ-NOTIFY-070: the restart launches a run — refresh the bearers first (REQ-PROVIDER-066's continuation lease).
      const leaseRefusal = await settledContinuationLease(req.sessionId);
      if (leaseRefusal) return leaseRefusal;
      const r = sessions.restartOnFallback(asSessionId(req.sessionId));
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'The run could not restart on the fallback model', detail: r.error.reason };
      log(`session ${req.sessionId}: authentication failed on ${r.value.failed.provider}/${r.value.failed.model}; restarted on the fallback ${r.value.fallback.key} (${r.value.fallback.provider}/${r.value.fallback.model})`);
      return { kind: 'session.fallbackRestarted', sessionId: req.sessionId, failed: r.value.failed, fallback: r.value.fallback };
    }
    case 'session.repinPrimary': {
      const r = sessions.repinPrimary(asSessionId(req.sessionId), { provider: req.provider, model: req.model });
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'The primary model could not be re-pinned', detail: r.error.reason };
      log(`session ${req.sessionId}: re-authenticated; ${req.provider}/${req.model} re-pinned (${r.value.applies})`);
      return { kind: 'session.primaryRepinned', sessionId: req.sessionId, applies: r.value.applies };
    }
    case 'session.authRecovery': {
      // REQ-NOTIFY-069/072/074: what the authentication recovery dialog is drawn from; a refusal sends main down the generic path.
      const r = sessions.authRecoveryFacts(asSessionId(req.sessionId));
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'The session cannot be recovered here', detail: r.error.reason };
      return { kind: 'session.authRecovery', sessionId: req.sessionId, failed: r.value.failed, active: r.value.active, models: [...r.value.models], lastPrompt: r.value.lastPrompt };
    }
    case 'session.authRestart': {
      // REQ-NOTIFY-074/076: the restart launches a run — refresh the bearers first (REQ-PROVIDER-066's continuation lease),
      // which is also how a key just stored by a re-authentication reaches the restarted run (REQ-NOTIFY-068: new credentials).
      const leaseRefusal = await settledContinuationLease(req.sessionId);
      if (leaseRefusal) return leaseRefusal;
      const r = sessions.restartAfterAuthFailure(asSessionId(req.sessionId), req.modelKey);
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'The run could not be restarted', detail: r.error.reason };
      const pinned = r.value.pinned;
      log(`session ${req.sessionId}: authentication recovery restarted the run${pinned === null ? ' after a re-authentication' : ` on ${pinned.to.key} (${pinned.to.provider}/${pinned.to.model}), pinned for ${pinned.from.provider}/${pinned.from.model}`}`);
      return { kind: 'session.authRestarted', sessionId: req.sessionId, pinned: pinned === null ? null : { from: { provider: pinned.from.provider, model: pinned.from.model }, to: pinned.to } };
    }
    case 'session.planEdit': {
      // REQ-ORCH-154: the edit is recorded and nothing else moves — the gate stays held on the same cycle.
      const r = sessions.planEdit(asSessionId(req.sessionId), req.text);
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'The plan could not be edited', detail: r.error.reason };
      return { kind: 'ack' };
    }
    case 'session.planDecision': {
      // REQ-ORCH-153: the three answers, exactly; approve and revise launch the next segment, cancel launches nothing.
      // REQ-PROVIDER-066 (the continuation lease): an approve or revise launches a segment — refresh first.
      const leaseRefusal = await settledContinuationLease(req.sessionId);
      if (leaseRefusal) return leaseRefusal;
      const r = sessions.planDecision(asSessionId(req.sessionId), req.decision, req.changes ?? '');
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'The plan decision could not be applied', detail: r.error.reason };
      log(`session ${req.sessionId} plan cycle ${r.value.cycle}: ${req.decision}${r.value.relaunched ? ' — a further segment is executing' : ' — the run came to rest'}`);
      return { kind: 'session.planResolved', sessionId: req.sessionId, cycle: r.value.cycle, relaunched: r.value.relaunched };
    }
    case 'session.planRearm': {
      // PD-ORCH-003: the release is dropped and nothing else moves. No run is launched and no gate opens here —
      // the next prompt in this session is the run the mode governs again.
      const r = sessions.planRearm(asSessionId(req.sessionId));
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'The plan gate could not be re-armed', detail: r.error.reason };
      log(`session ${req.sessionId}: the plan gate is re-armed — the next run is held`);
      return { kind: 'ack' };
    }
    case 'session.chooseNextModel': {
      // REQ-MONITOR-194 / REQ-MONITOR-146: the composer's explicit choice clears the pair's exclusion; nothing is launched.
      const r = sessions.chooseNextModel(asSessionId(req.sessionId), req.modelKey);
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'The model for the next run could not be applied to the session', detail: r.error.reason };
      if (r.value.cleared) log(`session ${req.sessionId}: ${req.modelKey} chosen for the next run; its pair is no longer excluded as out of quota`);
      return { kind: 'ack' };
    }
    case 'session.overrideNextRun': {
      // PD-CONFIG-021 clause 1: held here, beside the session's profile, so every way of continuing it reads the same choice.
      const root = sessionRoots.get(req.sessionId);
      if (root === undefined) return { kind: 'refused', code: 'session.unknown', headline: 'That session is not open' };
      // On Standard the configuration is the choice's place, and one held here would be over a profile there is none of.
      const held = heldBy(root, req.sessionId);
      if (held.runProfile === null) return { kind: 'refused', code: 'session.no-profile', headline: 'This session runs on Standard', detail: 'A choice for its next run is saved in the configuration.' };
      // Clause 1: an open iteration goes on as its own persona, so another one is refused here rather than held and not taken.
      const shown = req.runOverrides.persona === undefined ? null : previewRun(root, configurationDeps, held);
      if (shown?.ok === false && held.entryPersona !== undefined) return { kind: 'refused', code: 'config.profile', headline: 'The next run’s settings cannot be shown', detail: shown.error.reason };
      const persona = shown?.ok ? shown.value.defaultPersona : undefined;
      if (persona !== undefined && persona === held.entryPersona && req.runOverrides.persona !== persona) return { kind: 'refused', code: 'session.open-iteration', headline: 'The persona cannot change yet', detail: `This session goes on as “${persona}” until the work it left open is finished. Choose another persona after that, or start a new session.` };
      nextRun.choose(req.sessionId, req.runOverrides, persona);
      return { kind: 'ack' };
    }
    case 'config.preview': {
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      const r = previewRun(s.root, configurationDeps, req.sessionId === undefined ? { launch: true, profileName: req.profileName, overrides: req.runOverrides } : heldBy(s.root, req.sessionId));
      return r.ok ? { kind: 'config.snapshot', snapshot: r.value } : { kind: 'refused', code: 'config.profile', headline: 'The next run’s settings cannot be shown', detail: r.error.reason };
    }
    case 'session.prompt': {
      // REQ-PROVIDER-066 (the continuation lease): a prompt on a resumed session launches a run — refresh first.
      const leaseRefusal = await settledContinuationLease(req.sessionId);
      if (leaseRefusal) return leaseRefusal;
      // PD-MCP-006 clause 8: an ACP client's model and mode for the run this prompt launches, when it chose them.
      const r = sessions.prompt(asSessionId(req.sessionId), req.prompt, req.attachments ?? [], { ...(req.permissionMode === undefined ? {} : { permissionMode: req.permissionMode }), ...(req.entryModel === undefined ? {} : { entryModel: req.entryModel }) });
      // REQ-SANDBOX-120 / REQ-NOTIFY-061: a refused confinement mode reads as a start's refusal does.
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: r.error.code === 'run-active' ? r.error.reason : r.error.code === 'confinement' ? 'The run was refused before it started' : 'The prompt could not be recorded', detail: r.error.reason };
      return { kind: 'ack' };
    }
    case 'session.rebindWorktree': {
      // PD-GIT-004 clause 3: the move an agent asked for, made by main between the session's runs.
      const r = sessions.rebindWorktree(asSessionId(req.sessionId), req.worktree);
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'The session did not move', detail: r.error.reason };
      log(`session ${req.sessionId} moved to ${req.worktree === null ? 'its workspace folder' : `${req.worktree.worktree_path} on ${req.worktree.branch}`} (PD-GIT-004)`);
      return { kind: 'session.worktreeRebound', previous: r.value.previous };
    }
    case 'session.retry': {
      // REQ-NOTIFY-045 (OQ-178): a retry launches a run as a prompt does, so the continuation lease is refreshed first.
      const leaseRefusal = await settledContinuationLease(req.sessionId);
      if (leaseRefusal) return leaseRefusal;
      const r = sessions.retry(asSessionId(req.sessionId));
      if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: r.error.code === 'run-active' ? r.error.reason : r.error.code === 'confinement' ? 'The run was refused before it started' : 'The prompt could not be retried', detail: r.error.reason };
      return { kind: 'ack' };
    }
    case 'session.readAttachment': {
      const r = sessions.readAttachment(asSessionId(req.sessionId), req.path, req.digest);
      return r.ok ? { kind: 'session.attachment', base64: r.base64 } : { kind: 'refused', code: 'session.attachment-unavailable', headline: r.reason };
    }
    case 'session.control':
      // Part AO: `forceCompression` settles once every live conversation has (REQ-MONITOR-092), so the control is awaited.
      return { kind: 'control.result', result: await sessions.controlAsync(req.request, req.inbound ? { inbound: true } : {}) };
    // Part U — the session browser's actions (REQ-SESSION-182); `session-actions.ts` holds the mechanism.
    case 'session.repair': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      return repairSessions(sessionActions, s.dal, s.root, req.sessionId);
    }
    case 'session.delete': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      return deleteSession(sessionActions, s.dal, s.root, req.sessionId);
    }
    case 'session.export': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      return exportRecords(sessionActions, s.dal, s.root, req.sessionId, req.destination);
    }
    case 'session.exportTrajectory': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      return exportTrajectories(sessionActions, s.dal, s.root, req.sessionIds, req.destination);
    }
    case 'session.files': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      return sessionFiles(sessionActions, s.dal, s.root, req.sessionId);
    }
    case 'timeline.append': {
      // Part V / REQ-NOTIFY-268: through the live writer where the session is live (its ordinal counter), else one transaction under the store.
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      const sid = asSessionId(req.sessionId);
      const live = sessions.writer(sid);
      if (live) {
        const r = live.appendTimeline(req.name, req.actor, req.message, req.metadata, req.severity ?? 'info');
        return r.ok ? { kind: 'timeline.appended', sessionId: req.sessionId, ordinal: r.value } : { kind: 'refused', code: `timeline.${r.error.code}`, headline: 'The timeline entry could not be written', detail: 'reason' in r.error ? r.error.reason : r.error.code };
      }
      const dal = s.dal;
      if (!dal.getSession(sid)) return { kind: 'refused', code: 'session.unknown', headline: 'No session with that id exists in this workspace' };
      try {
        const at = toIsoUtc(clocks.wall.instant());
        const ordinal = dal.transaction(() => { const o = dal.nextTimelineOrdinal(sid); dal.insertTimeline(sid, o, at, req.name, req.actor, req.message, JSON.stringify(req.metadata), timelineId(), req.severity ?? 'info'); return o; });
        return { kind: 'timeline.appended', sessionId: req.sessionId, ordinal };
      } catch (cause) {
        return { kind: 'refused', code: 'timeline.write', headline: 'The timeline entry could not be written', detail: String(cause) };
      }
    }
    // Part X — the saved prompts (REQ-LIBRARY-137/138/139). Session-less, like `session.list`: the run host owns the
    // workspace's store, and the two lists belong to the workspace rather than to any session. Every rule about an
    // entry is the DAL's; this case is the boundary and nothing else. A store failure comes back as a refusal, which
    // main turns into REQ-LIBRARY-138's persistent notice while the window keeps its lists in memory.
    case 'prompts.read':
    case 'prompts.push':
    case 'prompts.take': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      const dal = s.dal;
      try {
        if (req.kind === 'prompts.read') return { kind: 'prompts.state', state: asState(dal.readPrompts()) };
        if (req.kind === 'prompts.push') return { kind: 'prompts.state', state: asState(dal.pushPrompt(req.list, req.text, toIsoUtc(clocks.wall.instant())).lists) };
        // REQ-LIBRARY-107: `remove` decides, and it is the caller's explicit choice — "Use" keeps, "Use and remove" pops.
        const text = req.remove ? dal.popPrompt(req.list, req.index) : dal.promptAt(req.list, req.index);
        return { kind: 'prompts.taken', text, state: asState(dal.readPrompts()) };
      } catch (cause) {
        return { kind: 'refused', code: 'prompts.write', headline: 'Could not save prompt history', detail: String(cause) };
      }
    }
    /*
     * PD-ORCH-024 (R-137) — the project chat's ledger. This case is the boundary and nothing else: the rules about an
     * entry are the DAL's (the cap, a spawn leaving `queued` once), what the coordinator is told and what a routing is
     * recorded as are `project-chat.ts`'s, and the routing itself is the engine's one bounded request (`routeProjectAsk`).
     */
    case 'projectChat.read':
    case 'projectChat.append':
    case 'projectChat.settle':
    case 'projectChat.route': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      const dal = s.dal;
      const now = (): string => toIsoUtc(clocks.wall.instant());
      const state = () => stateOfRows(dal.readProjectChat(PROJECT_CHAT_ENTRY_CAP));
      try {
        if (req.kind === 'projectChat.read') return { kind: 'projectChat.state', state: state() };
        if (req.kind === 'projectChat.append') {
          const appended = dal.appendProjectChat(req.entries.map(rowOfInput), now(), PROJECT_CHAT_ENTRY_CAP);
          return { kind: 'projectChat.state', state: state(), appended };
        }
        if (req.kind === 'projectChat.settle') {
          // Clause 4: one queued spawn leaves `queued` once; a second settle of the same entry writes nothing and says so.
          if (!dal.settleProjectChatSpawn(req.seq, req.spawnState, req.spawnState === 'started' ? req.sessionId ?? null : null)) return { kind: 'projectChat.unsettled', seq: req.seq };
          return { kind: 'projectChat.state', state: state() };
        }
        // Clause 2: the routing. The configuration is loaded and leased afresh, as a retrospective's is, since no run carries
        // it; where it cannot be, the ask is carried out under the fallback and the ledger says why. It never fails the ask.
        const before = state();
        const leasedRun = await retrospectiveSetup(req.workspaceRoot).catch((cause: unknown) => ({ kind: 'unconfigured' as const, reason: cause instanceof Error ? cause.message : String(cause) }));
        let routing: ProjectChatRouting;
        if (leasedRun.kind !== 'configured') {
          const why = leasedRun.kind === 'unconfigured' ? 'the workspace configuration could not be loaded' : leasedRun.kind === 'no-model' ? 'no model is configured' : 'the credentials could not be leased';
          routing = { actions: fallbackRoutingOf(req.text), model: null, fallback: why };
        } else {
          const run = leasedRun.setup;
          routing = await routeProjectAsk(routeInputOf(before.entries, req.askSeq, req.text, sessions.list(dal, s.root)), classifierSlotsOf(run.cfg, run.scripted, leasedRun.bearers, (m) => log(m, 'warn')), {
            backend: run.model.backend, timers: clocks.timers, credentialFor: run.model.config.credentialFor, modelTimeoutMs: run.model.config.modelTimeoutMs, memory: rungMemory, warn: (m) => log(m, 'warn'),
          }, new AbortController().signal);
        }
        // PD-STARTUP-011 / REQ-STARTUP-134: what was routed is session content — its shape, never its words.
        log(`project chat: ask ${req.askSeq} routed ${routing.fallback === null ? `on ${routing.model ?? 'a model'}` : `under the fallback (${routing.fallback})`}: ${routing.actions.filter((a) => a.action === 'spawn').length} spawn(s), ${routing.actions.filter((a) => a.action === 'reply').length} reply`);
        // The waiting set is read again here, after the model call: a spawn settled meanwhile is not counted against the queue.
        const queuedNow = dal.readProjectChat(PROJECT_CHAT_ENTRY_CAP).filter((r) => r.kind === 'spawn' && r.spawn_state === 'queued').length;
        const recorded = entriesOfRouting(req.askSeq, routing, queuedNow);
        if (recorded.length > 0) dal.appendProjectChat(recorded, now(), PROJECT_CHAT_ENTRY_CAP);
        return { kind: 'projectChat.state', state: state(), routed: { model: routing.model, fallback: routing.fallback } };
      } catch (cause) {
        return { kind: 'refused', code: 'project-chat.store', headline: 'The project chat could not be read or written', detail: String(cause) };
      }
    }
    // Part Y — the Library's Artifacts tab (REQ-LIBRARY-108/131..136). The store and the session's files are this
    // process's (ADR-0002, ADR-0058); the tab reads the LOADED session and nothing else (REQ-LIBRARY-136).
    case 'artifacts.list': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      const loaded = sessions.loadedSessionId();
      const store = loaded ? sessions.artifactsOf(loaded) : null;
      if (!loaded || !store) return { kind: 'artifacts.state', state: { sessionId: null, artifacts: [], warnings: [] } };
      const hydrated = store.hydrate();
      const now = clocks.wall.instant();
      return {
        kind: 'artifacts.state',
        state: {
          sessionId: loaded,
          // REQ-LIBRARY-136: superseded artifacts are hidden from the Library table.
          artifacts: hydrated.records.filter((r) => r.supersededBy === null).map((r) => ({
            id: r.id, slug: r.slug, title: r.title, kind: r.kind, status: r.status,
            persona: r.sourcePersona ?? '', producer: r.createdBy || r.canonicalName || '', summary: r.summary,
            createdAt: r.createdAt, createdLabel: relativeTime(r.createdAt, now), edited: r.editedAt !== null,
            tags: [...r.tags], importance: r.importance, supersededBy: r.supersededBy,
          })),
          warnings: [...hydrated.warnings],
        },
      };
    }
    case 'artifacts.body': {
      const loaded = sessions.loadedSessionId();
      const store = loaded ? sessions.artifactsOf(loaded) : null;
      // REQ-LIBRARY-136: opening an artifact from the Library requires it to belong to the loaded session.
      if (!store) return { kind: 'refused', code: 'artifacts.no-session', headline: 'Artifact not found in the loaded session.' };
      const record = store.lookup(req.ref);
      if (!record) return { kind: 'refused', code: 'artifacts.unknown', headline: `Unknown artifact: '${req.ref}'` };
      const body = store.body(record.id);
      // REQ-LIBRARY-134: a load failure leaves the editor read-only with the stated message; the record stays listed.
      if (!body.ok) return { kind: 'refused', code: 'artifacts.body', headline: body.error.reason };
      return {
        kind: 'artifacts.body', id: record.id, slug: record.slug, title: record.title, kind_: record.kind, status: record.status,
        producer: record.createdBy || record.canonicalName || '', persona: record.sourcePersona ?? '', edited: record.editedAt !== null,
        body: body.value.text, fallback: body.value.fallback,
      };
    }
    case 'artifacts.save': {
      const loaded = sessions.loadedSessionId();
      const store = loaded ? sessions.artifactsOf(loaded) : null;
      if (!store) return { kind: 'refused', code: 'artifacts.no-session', headline: 'Artifact not found in the loaded session.' };
      const r = store.editBody(req.ref, req.body);
      // REQ-LIBRARY-133: the footer shows `Save failed: <err>` on failure; the reason travels as the refusal's headline.
      if (!r.ok) return { kind: 'refused', code: `artifacts.${r.error.code}`, headline: r.error.reason };
      log(`artifact ${r.value.id} edited by hand at ${r.value.editedAt} (REQ-LIBRARY-094)`);
      return { kind: 'artifacts.saved', id: r.value.id, editedAt: r.value.editedAt };
    }
    case 'hooks.summary': {
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.unknown', headline: 'That workspace is not open in the run host' };
      return { kind: 'hooks.summary', summary: hooksSummaryFor({ workspaceRoot: s.root, globalDir: configDir, env: hostEnv, dal: s.dal, sessionId: req.sessionId }) };
    }
    case 'hooks.decide': {
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.unknown', headline: 'That workspace is not open in the run host' };
      const r = await decideHooks(s.root, configDir, req.trusted, toIsoUtc(clocks.wall.instant()));
      if (!r.ok) return { kind: 'refused', code: 'hooks.decision', headline: 'The decision could not be recorded', detail: r.error.reason };
      log(`hooks: workspace ${s.root} ${req.trusted ? 'allowed' : 'refused'} (${r.value.fingerprint.slice(0, 12)}…)`);
      return { kind: 'ack' };
    }
    case 'hooks.clearDecision': {
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.unknown', headline: 'That workspace is not open in the run host' };
      const r = clearHooksDecision(s.root);
      return r.ok ? { kind: 'ack' } : { kind: 'refused', code: 'hooks.clear', headline: 'The stored decision could not be removed', detail: r.error.reason };
    }
    case 'playbooks.catalogue':
      // REQ-ORCH-026: the built-in catalogue, user-inspectable — every slot, every variant, the built-in text.
      return { kind: 'playbooks.catalogue', catalogue: CATALOGUE };
    case 'hooks.setToggle': {
      const r = await setHookToggle(hostEnv, configDir, req.agent, req.hookId, req.on);
      return r.ok ? { kind: 'ack' } : { kind: 'refused', code: 'hooks.policy', headline: 'The hook policy could not be saved', detail: r.error.reason };
    }
    case 'runs.active': {
      // ADR-0013: the registry's predicate. PD-SHELL-009: a workspace's id counts that workspace's runs (REQ-SHELL-021's gate
      // 3, the close of one of several main windows, the restore's refusal); the empty id counts the instance's (the last
      // window's close, the update's close). A workspace this run host does not hold has no run here.
      // `scope: 'stoppable'` counts with `runs.stopWorkspace`'s own predicate (the window close's box, PD-SHELL-009).
      if (req.workspaceId === '') return { kind: 'runs.count', workspaceId: '', count: sessions.activeRunCount() };
      const s = stores.get(req.workspaceId);
      // `scope: 'sharing'` counts the runs a launch there would share a tree with (PD-GIT-001: the launch dialog, `session.start`).
      const count = !s ? 0 : req.scope === 'stoppable' ? sessions.stoppableRunCount(s.root) : req.scope === 'sharing' ? sessions.activeRunsSharing(s.root) : sessions.activeRunCount(s.root);
      return { kind: 'runs.count', workspaceId: req.workspaceId, count };
    }
    case 'runs.stopWorkspace': {
      // PD-SHELL-009: the stop control's graceful stop, applied to the workspace's active runs alone (PD-ORCH-005 clauses 3, 9, 10, 21).
      const s = stores.get(req.workspaceId);
      const stopped = s ? sessions.stopActiveIn(s.root) : [];
      log(`runs: the close of a window on ${s?.root ?? req.workspaceId} stopped ${stopped.length === 0 ? 'no run' : stopped.join(', ')} (PD-SHELL-009)`);
      return { kind: 'runs.stopped', workspaceId: req.workspaceId, sessionIds: stopped };
    }
    case 'checkpoint.list': {
      // REQ-GIT-050: rows only, no Git; REQ-GIT-092/093's verdict stamped on; REQ-GIT-094's repair on this open.
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      const r = sessions.checkpointListing(s.dal, s.root, asSessionId(req.sessionId));
      if (!r.ok) return { kind: 'refused', code: `checkpoint.${r.error.code}`, headline: r.error.reason };
      if (r.value.repaired) log(`session ${req.sessionId} was still marked '${r.value.repaired.previous}', but ${r.value.repaired.reason}; marked interrupted (REQ-GIT-094)`, 'warn');
      return { kind: 'checkpoint.list', listing: { ...r.value, includeUntracked: configuredFor(s.root)?.cfg.checkpoints.include_untracked ?? CHECKPOINTS_DEFAULTS.include_untracked } };
    }
    case 'checkpoint.recordSafety': {
      // REQ-GIT-058 gate 5: the pre-restore row through the one transaction; rows first, then the trimmed refs, then the event.
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      const keep = Math.max(1, configuredFor(s.root)?.cfg.checkpoints.max_per_session ?? CHECKPOINTS_DEFAULTS.max_per_session);
      const listing = sessions.checkpointListing(s.dal, s.root, asSessionId(req.sessionId));
      if (!listing.ok) return { kind: 'refused', code: `checkpoint.${listing.error.code}`, headline: listing.error.reason };
      const r = sessions.recordSafetyCheckpoint(s.dal, asSessionId(req.sessionId), { sequence: req.sequence, ref: req.ref, commit: req.commit, iteration: 0, childName: '', files: req.files, kind: 'pre_restore' }, keep);
      if (!r.ok) return { kind: 'refused', code: `checkpoint.${r.error.code}`, headline: r.error.reason };
      if (r.value.trimmed.length > 0) {
        const pruned = await ask({ kind: 'checkpoint.prune', workspaceRoot: s.root, treeRoot: listing.value.treeRoot, sessionId: req.sessionId, refs: [...r.value.trimmed] }, REFS_ASK_BOUND).catch((e: Error) => ({ kind: 'refused' as const, code: 'ask', headline: e.message }));
        log(`checkpoints: the safety checkpoint trimmed ${r.value.trimmed.length} row(s) to ${keep}; ${pruned.kind === 'checkpoint.pruned' ? `${pruned.deleted} ref(s) deleted` : `their refs could not be deleted (${pruned.kind === 'refused' ? pruned.headline : pruned.kind})`}`);
      }
      r.value.publish();
      log(`checkpoints: safety checkpoint ${req.sequence} recorded for session ${req.sessionId} (${req.files.length} file(s))`);
      return { kind: 'checkpoint.recorded', sequence: req.sequence, trimmed: [...r.value.trimmed] };
    }
    case 'checkpoint.recordRestore': {
      const s = stores.get(req.workspaceId);
      if (!s?.dal) return { kind: 'refused', code: 'workspace.not-open', headline: 'No store is open for this workspace' };
      const r = sessions.recordRestore(s.dal, asSessionId(req.sessionId), { sequence: req.sequence, restored: req.restored, safetySequence: req.safetySequence, changedPaths: req.changedPaths, blockedReason: req.blockedReason, forced: req.forced, treeRoot: req.treeRoot, dirtyPaths: req.dirtyPaths, ref: req.ref, commit: req.commit });
      if (!r.ok) return { kind: 'refused', code: `checkpoint.${r.error.code}`, headline: r.error.reason };
      log(`checkpoints: restore of checkpoint ${req.sequence} on session ${req.sessionId} recorded as ${req.restored ? `restored (${req.changedPaths} file(s), safety ${req.safetySequence ?? 'none'})` : `refused: ${req.blockedReason}`}`);
      return { kind: 'ack' };
    }
    case 'presenter.register':
      presenters.register(req.windowId);
      return { kind: 'ack' };
    case 'presenter.revoke':
      presenters.revoke(req.windowId, req.quitting === true);
      return { kind: 'ack' };
    case 'presenter.pollReply':
      presenters.pollReplied(req.windows);
      return { kind: 'ack' };
    case 'approval.shown':
      return presenter.shown(req.requestId, req.ok, req.error) ? { kind: 'ack' } : { kind: 'refused', code: 'approval.unknown', headline: 'No present-request waits for that id' };
    case 'approval.queued':
      return presenter.queued(req.requestId) ? { kind: 'ack' } : { kind: 'refused', code: 'approval.unknown', headline: 'No present-request waits for that id' };
    case 'session.attach':
      return sessions.attach(asSessionId(req.sessionId)) ? { kind: 'ack' } : { kind: 'refused', code: 'session.not-live', headline: 'That session is not live' };
    case 'session.detach':
      return { kind: 'ack' };
    case 'session.reconcile':
      return sessions.reconcile(asSessionId(req.sessionId)) ? { kind: 'ack' } : { kind: 'refused', code: 'session.not-live', headline: 'That session is not live' };
    case 'session.pageOlder': {
      const page = sessions.pageOlder(asSessionId(req.sessionId), req.beforeIndex);
      if (!page) return { kind: 'refused', code: 'session.not-live', headline: 'That session is not live' };
      return { kind: 'session.page', sessionId: req.sessionId, rows: page.rows, oldest: page.oldest };
    }
    case 'mcp.list': {
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.unknown', headline: 'That workspace is not open in the run host' };
      const run = configuredFor(s.root);
      if (!run) return { kind: 'refused', code: 'mcp.configuration', headline: 'The configuration could not be loaded' };
      return { kind: 'mcp.list', listing: mcp.list(run.cfg) };
    }
    case 'mcp.probe': {
      // REQ-MCP-092: one server per request, so the category probes sequentially and every request stays under main's bound.
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.unknown', headline: 'That workspace is not open in the run host' };
      const run = configuredFor(s.root);
      if (!run) return { kind: 'refused', code: 'mcp.configuration', headline: 'The configuration could not be loaded' };
      const names = req.name === undefined ? Object.keys(run.cfg.mcp.servers) : [req.name];
      const results: { name: string; health: Awaited<ReturnType<McpHost['probeOne']>> }[] = [];
      for (const name of names) { const health = await mcp.probeOne(run.cfg, name); log(`mcp: probe of '${name}' → ${health.state}${health.state === 'healthy' ? ` (${health.toolCount} tools)` : health.detail ? ` (${health.detail})` : ''} in ${(health.elapsedMs ?? 0).toFixed(0)} ms`); results.push({ name, health }); }
      return { kind: 'mcp.probe', results };
    }
    case 'mcp.setEnabled':
      mcp.setEnabled(req.name, req.enabled);
      return { kind: 'ack' };
    // PD-CONFIG-006: main wrote `mcp_servers.<name>.enabled` through the scoped per-field path and the cached
    // resolution above is stale; drop it and read the file again, so the next listing and the next run see the write.
    case 'mcp.reload': {
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.unknown', headline: 'That workspace is not open in the run host' };
      const r = reloadConfiguration(s.root);
      if (!r.ok) return { kind: 'refused', code: 'mcp.configuration', headline: 'The configuration could not be loaded', detail: r.reason };
      log(`mcp: reloaded the configuration of ${s.root} after a tool-server write (PD-CONFIG-006)`);
      return { kind: 'ack' };
    }
    case 'mcp.secrets': {
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.unknown', headline: 'That workspace is not open in the run host' };
      const run = configuredFor(s.root);
      if (!run) return { kind: 'refused', code: 'mcp.configuration', headline: 'The configuration could not be loaded' };
      return { kind: 'mcp.secrets', view: mcp.secrets(run.cfg, req.server ?? null) };
    }
    /**
     * ADR-0022 / REQ-SANDBOX-129: the settings label's read, and its re-check. The probe runs here,
     * in the run host, off every interface thread; the label enters its checking state the moment
     * the request is sent and shows the new verdict when this reply arrives, so neither the settings
     * surface nor any other view blocks for the up-to-5.0-second trial. A fresh verdict governs
     * sessions started AFTERWARDS and never changes the confinement fact recorded for a session
     * already running (REQ-SANDBOX-094, REQ-SANDBOX-096).
     */
    case 'confinement.status': {
      if (req.recheck !== true) return { kind: 'confinement.status', verdict: await settleConfinement() };
      const verdict = await confinement.recheck();
      log(`confinement: re-checked — ${verdict.available ? `available (${verdict.backend})` : `unavailable — ${renderUnavailability(verdict).replace(/\n/g, ' ')}`}`);
      return { kind: 'confinement.status', verdict };
    }
    // PD-CONFIG-015 revision 2 §§1, 6: the Permissions page's comparison, each cell the gate's own verdict.
    case 'permissions.modes':
      return { kind: 'permissions.modes', comparison: modeComparison() };
    // ADR-0035 (Part T) / REQ-MCP-099/112: the project setup — the steps run here; the reply is the status as it stands.
    case 'mcp.setup': {
      const s = stores.get(req.workspaceId);
      if (!s) return { kind: 'refused', code: 'workspace.unknown', headline: 'That workspace is not open in the run host' };
      const run = configuredFor(s.root) ?? (configure(s.root, true).ok ? configuredFor(s.root) : null);
      // Part AS: `applicable` (REQ-WORKSPACE-090) is read off the same resolution every other answer is.
      if (req.action === 'status') return { kind: 'mcp.setup', status: mcp.setupStatus(run?.cfg ?? null, s.root) };
      if (req.action === 'cancel') return { kind: 'mcp.setup', status: mcp.cancelSetup(s.root, run?.cfg ?? null) };
      if (!run) return { kind: 'refused', code: 'mcp.configuration', headline: 'The configuration could not be loaded' };
      const started = mcp.startSetup(run.cfg, s.root);
      if (!started.ok) return { kind: 'refused', code: 'mcp.setup.running', headline: started.reason };
      return { kind: 'mcp.setup', status: started.status };
    }
    // Part AL — the live h.terminal's requests (ADR-0021, REQ-TOOLS-128, REQ-SHELL-106/107); the mechanism is `run-host/h.terminal.ts`.
    case 'terminal.streams':
    case 'terminal.sendKeys':
    case 'terminal.resize':
    case 'terminal.interrupt':
    case 'terminal.endInput':
    case 'terminal.kill':
    case 'terminal.audit':
      return terminalHost.handle(req);
    case 'shutdown': {
      // REQ-WORKSPACE-092/109: the code-intelligence setup's step, and what it started, ended before the host exits — asked
      // first, so its short grace runs beside the rest of the shutdown, and waited for before the exit below.
      const setupEnded = mcp.endSetup();
      // PD-PROVIDER-002: no Claude Code process this host started outlives it.
      void endClaudeCli().catch(() => undefined);
      // ADR-0014 / REQ-MONITOR-255: every run asked to stop before any is waited on; the reply follows their h.terminal results.
      for (const controller of improvementControllers.values()) controller.abort();
      improvementControllers.clear();
      improvementContexts.clear();
      presenters.stop();
      // REQ-MCP-053: an outstanding discovery never delays exit — its children are killed first, so a port waiting on it proceeds at once.
      void mcp.discovery.closeAll();
      await sessions.closeAll();
      // REQ-MCP-066: the session connections closed at exit, within the budget.
      await mcp.closeAll();
      // REQ-TOOLS-111: every background session ended and every h.terminal resource closed before the host goes.
      await h.terminal?.dispose();
      await setupEnded;
      for (const s of stores.values()) { try { s.db?.close(); } catch { /* */ } }
      stores.clear();
      clocks.timers.after(millis(0), () => process.exit(0));
      return { kind: 'ack' };
    }
  }
}

/**
 * OQ-279 (ruled 2026-10-13 under R-072) read with REQ-CONFIG-478: the five `skills.*` requests project or act on the saved
 * `skills:` policy, and a fatal load leaves none — the configuration is unloaded, not defaulted — so each is refused with the
 * fatal report as its detail, as a run is. Until 2026-10-14 they answered from the shipped defaults
 * (docs/archive/defects/the-skills-instructions-and-queue-readers-fall-back-to-defaults-on-a-fatal-load.md).
 */
export function skillsUnloaded(skills: Pick<SkillHost, 'fault'>, workspaceRoot: string): Extract<ProcessReply, { kind: 'refused' }> | undefined {
  const fault = skills.fault(workspaceRoot);
  return fault === undefined ? undefined : unloadedRefusal(fault);
}

function unloadedRefusal(fault: string): Extract<ProcessReply, { kind: 'refused' }> {
  return { kind: 'refused', code: 'config.fatal', headline: SKILLS_CONFIGURATION_UNLOADED, detail: fault };
}

/**
 * A `skills.*` request's answer: refused at once while the saved configuration does not load (`skillsUnloaded`), else `answer`
 * — and refused the same way when a read `answer` makes finds it unloaded (`SkillsUnloaded`): the file can be saved with a fault
 * between the first read and the next, and the request then answers OQ-279's refusal from that read rather than throwing, or
 * answering a force-load as a skill not found
 * (docs/archive/defects/a-skills-request-throws-when-the-configuration-stops-loading-between-its-two-reads.md).
 */
export function skillsAnswer(skills: Pick<SkillHost, 'fault'>, workspaceRoot: string, answer: () => ProcessReply): ProcessReply {
  const unloaded = skillsUnloaded(skills, workspaceRoot);
  if (unloaded) return unloaded;
  return answeredUnlessUnloaded(answer);
}

/**
 * `skillsAnswer` with OQ-386 point 1's wait for a warm-up in flight (`SkillHost.settled`) between the refusal and the answer.
 * OQ-279's refusal is read FIRST and answered at once: the ruling lets a request wait for the warm-up, and does not put a
 * refusal behind it. The configuration is read as often as `skillsAnswer` reads it — a file saved with a fault during the
 * wait is still met by the answer's own read (`SkillsUnloaded`). A wait that reaches its bound is refused rather than answered
 * from a walk on the loop: "nothing proceeds on an expiry", and the walk it waited for goes on (`warmUpWaitBound`).
 */
export async function skillsAnswerSettled(skills: Pick<SkillHost, 'fault' | 'settled'>, workspaceRoot: string, waiter: SkillsWaiter, answer: () => ProcessReply): Promise<ProcessReply> {
  const unloaded = skillsUnloaded(skills, workspaceRoot);
  if (unloaded) return unloaded;
  const waited = await skills.settled(workspaceRoot, waiter);
  if (waited === 'discovering') return { kind: 'refused', code: SKILLS_DISCOVERING_CODE, headline: SKILLS_STILL_DISCOVERING() };
  if (waited === 'stalled') return { kind: 'refused', code: SKILLS_DISCOVERY_STALLED_CODE, headline: SKILLS_DISCOVERY_STALLED() };
  return answeredUnlessUnloaded(answer);
}

function answeredUnlessUnloaded(answer: () => ProcessReply): ProcessReply {
  try {
    return answer();
  } catch (cause) {
    if (cause instanceof SkillsUnloaded) return unloadedRefusal(cause.fault);
    throw cause;
  }
}
