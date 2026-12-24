import { CONTRACT_SCHEMA_VERSION, contextSizeInForce, isActiveStatus, isMoneyStop, runOverrideOfChoice, type MoneyStop, type ProcessMessage, type ProcessReply, type ServiceAsk, type ServiceAskEnvelope } from '@rotaris/contracts';
import { asSessionId, millis, toIsoUtc, type Millis } from '@rotaris/kernel';
import { dataLayout, environmentWithout, installedProductVersion, nodeClocks, probePid, readOrMintMachineId, resolveUserDirs } from '@rotaris/platform';
import type { PromptLists, StoreDal, StoreHandle } from '@rotaris/store';
import { checkGoal, chooseStrategy, meteredBackend, RefusalLease, LOOP_ACTIVATION_BUDGET_MS, resumedPersona, RungMemory, Sessions, SUPERVISOR_DEFAULTS } from '@rotaris/engine';
import type { ModelClient, ModelRef, ThinkingLevel } from '@rotaris/model';
import { ConfinementService, PresenterRegistry, renderUnavailability, spawnTrial, type AvailabilityVerdict, STREAM_SETTINGS_DEFAULTS, withheldUnderPlanGate, type FileToolState, type TerminalManager } from '@rotaris/agent-tools';
import { createToolPort, fileAppender, implementationRole, RunHostPresenter, terminalManagerFromHost } from './tools.js';
import { createTerminalHost } from './terminal.js';
import { createHookPort } from './hooks.js';
import { runPreflight } from './intent.js';
import { createLoopClassifier } from './loop.js';
import { createCheckpointPort } from './checkpoints.js';
import { McpHost } from './mcp.js';
import { CHECKPOINTS_DEFAULTS, inheritedProfileName, loadConfiguration, renderFatal, RUNTIME_DEFAULTS, type LiveState } from '@rotaris/config';
import { codeIntelligenceLaunchFor } from './code-intelligence-launch.js';
import { SkillHost } from './skills.js'; // ADR-0063
import { captureAfterRun, dalWhileOpen } from './improvement-capture.js';
import { heldRunProfile, lapsedChoice, NextRunOverrides } from './next-run.js';
import { classifierSlotsOf, configureRun, egressReader, improvementCollectorOf, modelRefOf, postRunAnalystOf, restingCatalogueOf, type ConfiguredRun, type PrepareOptions } from './configuration.js';
import { reloadWorkspaceConfiguration } from './mcp-reload.js';
import { configurationPort } from './configure-port.js';
import { workspaceSwitchPort } from './workspace-switch-port.js';
import { sessionStartPort, worktreeMovePort } from './agent-session-ports.js';
import { leasedSetup, leaseForContinuation, LeaseReportLog, type LeasedSetup } from './launch.js';
import { LeasedCredentials, LEASE_ASK_MS } from './leased-credentials.js';
import { ClaudeCliModelClient } from './claude-cli/client.js';
import { launchClaudeCli, readClaudeUserSettings, sessionFiles } from './claude-cli/launch.js';
import { LoopbackToolBridge } from './claude-cli/tool-bridge.js';
import { randomUUID } from 'node:crypto';
import { appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
// The step-driven stand-in every proof runs against (`scripted-client.ts`); no provider, no key, no network. Reached only behind
// `__ROTARIS_SEAMS__` below, so a packaged build's bundle carries none of it (OQ-312).
import { fileLedger, scriptedClient, type ScriptedCallRecord } from './scripted-client.js';
import { throwOnAbortNames } from './throw-on-abort.js';
import { reportNoticeEvent, runNoticeEvent, runResultEvent } from './session-roots.js';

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
 * a built-in scripted client for every model (verification only), and an entry naming the `scripted` provider selects it
 * for that entry, only where the seams are compiled in (OQ-312). A fatal file or an unreachable entry model refuses
 * the run before it starts (REQ-EVENTS-021, REQ-CONFIG-478).
 */

/**
 * THE RUN HOST ITSELF — everything one live session's process holds, built once and handed to the dispatch.
 *
 * It was thirty-six module-scope bindings in `index.ts`, which meant that IMPORTING the run host started it: the
 * MCP host, the confinement service, the terminal manager and the code-intelligence launch all came up as a side
 * effect of the module being loaded, so nothing in this process could be reached from a test at all. They are a
 * function now. Importing this file starts nothing; calling `createRunHost` starts everything, and the dispatch
 * beside it takes what it needs as an argument (`dispatch.ts`).
 *
 * The order below is load-bearing — the presenters before the presenter that registers with them, the
 * configuration dependencies before the sessions that read them — so it is kept exactly as it stood.
 */
export function createRunHost() {
  const port = process.parentPort;
  const clocks = nodeClocks();
  const lease = new RefusalLease(clocks.monotonic);
  const stores = new Map<string, { file: string; root: string; db: StoreHandle | null; dal: StoreDal | null }>();
  const host = readOrMintMachineId(dataLayout(resolveUserDirs()).machineId);

  function send(m: ProcessMessage | ServiceAskEnvelope): void {
    port.postMessage(m);
  }

  /** The child's side of ADR-0002 c.7: a bounded request back to main, correlated by `ask` (the credential lease, ADR-0030). */
  let nextAsk = 1;
  const pendingAsks = new Map<number, { resolve: (r: ProcessReply) => void; reject: (e: Error) => void; cancel: () => void }>();
  function ask(request: ServiceAsk, boundMs: Millis): Promise<ProcessReply> {
    const n = nextAsk++;
    return new Promise<ProcessReply>((resolve, reject) => {
      const h = clocks.timers.after(boundMs, () => { pendingAsks.delete(n); reject(new Error(`main did not answer ${request.kind} within ${boundMs} ms`)); });
      pendingAsks.set(n, { resolve, reject, cancel: () => h.cancel() });
      send({ v: CONTRACT_SCHEMA_VERSION, ask: n, request });
    });
  }
  function reply(id: number, r: ProcessReply): void {
    send({ v: CONTRACT_SCHEMA_VERSION, id, reply: r });
  }
  function log(message: string, level: 'info' | 'warn' | 'debug' = 'info'): void {
    send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'log', level, message } });
  }
  /** Part X: the DAL's readonly lists as the wire carries them (REQ-LIBRARY-138); the schema wants mutable arrays. */
  function asState(lists: PromptLists): { history: string[]; stash: string[] } {
    return { history: [...lists.history], stash: [...lists.stash] };
  }


  /**
   * ADR-0019: attendedness is a boolean THIS process maintains — true while main holds a live presenter
   * registration and the liveness poll has not lapsed. A lapse cancels every waiting approval (they
   * resolve `cancelled`); the next reply clears it. Decision 5 of the plan: 250 ms poll, 3,000 ms lapse.
   */
  const presenters = new PresenterRegistry({
    monotonic: clocks.monotonic, timers: clocks.timers,
    poll: (seq) => send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'presenter.poll', seq } }),
    onLapse: () => {
      const n = sessions.cancelAllPending();
      log(`presenter liveness lapsed (> ${presenters.lapseMs} ms without a reply): ${n} waiting approval(s) cancelled; the application is unattended until main answers (ADR-0019)`, 'warn');
    },
  });
  const presenter = new RunHostPresenter({
    post: (payload) => send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'approval.present', payload } }),
    close: (requestId) => send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'approval.close', requestId } }),
    clocks, shownBoundMs: 10_000,
  });
  const fileStates = new Map<string, FileToolState>();
  let approvalSequence = 0;
  // ADR-0020 / REQ-TOOLS-104: the terminal backend is decided once, by presence; the sessions live for the application.
  const terminalReady: Promise<TerminalManager | null> = terminalManagerFromHost(clocks, (m) => log(m, 'warn'), RUNTIME_DEFAULTS.shell_command_timeout)
    .then((t) => { log(t ? `terminal: PowerShell backend present (single-session)` : 'terminal: no shell found on PATH; the tool is removed from every persona (REQ-TOOLS-104)', t ? 'info' : 'warn'); return t; })
    .catch((e) => { log(`terminal: the PTY could not be loaded: ${String(e)}; the tool is removed`, 'warn'); return null; });
  let terminal: TerminalManager | null = null;
  void terminalReady.then((t) => { terminal = t; });

  // REQ-HOOKS-032: a hook inherits exactly the environment this process was started with; the desktop supplies no override.
  const hostEnv: Record<string, string> = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string'));
  const configDir = resolveUserDirs().config;
  // REQ-ORCH-010: a rung a model rejected is remembered for the session — this process's lifetime.
  const rungMemory = new RungMemory();
  // ADR-0037 Tier B: the settings store's current values, as main last told this process; empty until it does.
  /** ADR-0037 Tier B: what each workspace's Settings page holds unsaved, by the root main handed at its open (PD-CONFIG-022). */
  const liveStates = new Map<string, LiveState>();
  /** PD-PROVIDER-001: the shared-quota cap each provider's catalogue entry declares, by id; set by main's `hello`. */
  let sharedQuotaCaps: Readonly<Record<string, number>> = {};
  // Latest workspace configuration for workspace-scoped controls and continuation loads.
  const configured = new Map<string, ConfiguredRun>();
  // ADR-0030: latest workspace lease for continuation loads. Active launches capture their own lease.
  const leased = new Map<string, Readonly<Record<string, string>>>();
  // REQ-PROVIDER-068 / 070 / 076: main's latest answer per sign-in provider — renewed bearers and the headers its API needs.
  const leasedCredentials = new LeasedCredentials();
  // PD-PROVIDER-002: the Claude Code tool installed on this machine, started per turn; its tools are the product's, over the bridge.
  const claudeCliDir = join(tmpdir(), `rotaris-claude-code-${process.pid}`);
  const claudeCliFiles = sessionFiles(claudeCliDir);
  const claudeCliBridge = new LoopbackToolBridge((m) => log(m, 'warn'));
  const claudeCli = new ClaudeCliModelClient({
    timers: clocks.timers, bridge: claudeCliBridge, launch: launchClaudeCli, env: process.env, cwd: claudeCliDir, readUserSettings: readClaudeUserSettings,
    writeSessionFile: (kind, text) => claudeCliFiles.write(kind, text), removeFile: (path) => claudeCliFiles.remove(path), log: (m) => log(m), warn: (m) => log(m, 'warn'),
  });
  const endClaudeCli = async (): Promise<void> => { claudeCli.shutdown(); await claudeCliBridge.close(); rmSync(claudeCliDir, { recursive: true, force: true }); };
  // The workspace root a session was started or resumed under — the key a continuation's lease refresh reads.
  const sessionRoots = new Map<string, string>();
  // Each active run retains its setup through deferred preflight and tool creation.
  const configuredRuns = new Map<string, ConfiguredRun>();
  const runBearers = new Map<string, Readonly<Record<string, string>>>();
  // `analyst`: the post-run pass's model as the session's overrides left it at capture (OQ-189, PD-MONITOR-007).
  const improvementContexts = new Map<string, { run: ConfiguredRun; analyst?: { readonly model: ModelRef; readonly thinking: ThinkingLevel } }>();
  const missingCollectorNotified = new Set<string>();
  const improvementControllers = new Map<string, AbortController>();
  // ADR-0034 (Part S): the one MCP holder of the application — discovery memo, probes, session connections, the override, the sink.
  const mcp = new McpHost({
    clocks, log: (m, level) => log(m, level ?? 'info'), parentEnv: hostEnv,
    // REQ-STARTUP-158: this bundle sits in out/main beside main's, so this is the one file main's About reads too.
    productVersion: installedProductVersion(import.meta.dirname),
    // Part V: REQ-MCP-044's warning is a transient on the acknowledgement channel (no notice leaves on a timer, PD-NOTIFY-002) — and the issue record it also writes.
    acknowledge: (a) => send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'acknowledgement.publish', kindOf: a.kind, title: a.title, ...(a.body === undefined ? {} : { body: a.body }) } }),
    // Part AS (ADR-0064): every step and the end, pushed — what ADR-0064's task runner follows instead of a cadence.
    publishSetup: (status) => send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'mcp.setupStatus', status } }),
  });
  // REQ-MCP-033 / ADR-0035 (Part T): what the reserved token launches — this application's own executable, built in
  // `code-intelligence-launch.ts`; the sandbox switch main forked this process with rides along (OQ-82's reading, confirmed 2026-10-06 by R-071).
  const { packaged, ...codeIntelligenceLaunch } = codeIntelligenceLaunchFor({ execPath: process.execPath, bundleDir: import.meta.dirname, argv: process.argv });
  log(`mcp: the reserved token launches ${codeIntelligenceLaunch.command} ${codeIntelligenceLaunch.args.join(' ')} (${packaged ? 'packaged' : 'development'})`);
  /**
   * ADR-0022's availability service, owned at application lifetime (REQ-SANDBOX-067): one probe per
   * process, cached, cleared only by REQ-SANDBOX-129's explicit re-check. It lives in the RUN HOST and
   * not in main because this is the process that executes commands — the verdict that gates a session
   * and the mechanism that would confine its commands are then one reading, and no message between
   * processes can land between them (REQ-SANDBOX-094).
   */
  const confinement = new ConfinementService({
    platform: process.platform,
    env: process.env,
    clocks,
    runTrial: spawnTrial(clocks, environmentWithout([], process.env)),
  });
  /**
   * REQ-SANDBOX-071 names the application log as one of the surfaces that presents the verdict's own
   * text, on the same terms as the settings label, the launch dialog and the run-refusal record.
   *
   * ADR-0022's first execution found this logged from the LAUNCH path only, so on a machine where the
   * user opened Settings and never started a run — which on this platform is the machine of anyone who
   * read the disclosure and left confinement alone — the log recorded nothing about why confinement was
   * unavailable. The falsified reason, kept beside its replacement: "the launch is where the verdict
   * first matters". It is where it first *gates* something; it is not where it is first *taken*.
   * Every path that settles the verdict now comes through here, and the line is written once.
   */
  const settleConfinement = async (): Promise<AvailabilityVerdict> => {
    const first = confinement.peek() === null;
    const verdict = await confinement.verdict();
    if (first) log(`confinement: ${verdict.available ? `available (${verdict.backend})` : `unavailable — ${renderUnavailability(verdict).replace(/\n/g, ' ')}`}`);
    return verdict;
  };
  /*
   * Verification only, and compiled out of a packaged build (`__ROTARIS_SEAMS__`): `ROTARIS_CAPTURE_MODEL_REQUESTS`
   * names a file the scripted client appends one JSON line to per call — what the model port RECEIVED, system text
   * included — which is how the injection proof reads the merged context an agent was actually given rather than a
   * log line saying it was built. The scripted client is the only writer, so no real provider's traffic can reach it.
   */
  // `ROTARIS_CAPTURE_THROW_ON_ABORT`: the tools whose executor rejects on its call's abort (`throw-on-abort.ts`, N51).
  const throwOnAbortTools = throwOnAbortNames(__ROTARIS_SEAMS__ ? process.env['ROTARIS_CAPTURE_THROW_ON_ABORT'] : undefined);
  const modelCallFile = __ROTARIS_SEAMS__ ? process.env['ROTARIS_CAPTURE_MODEL_REQUESTS'] : undefined;
  const recordModelCall = modelCallFile === undefined || modelCallFile === '' ? undefined : (call: ScriptedCallRecord): void => {
    try { appendFileSync(modelCallFile, `${JSON.stringify(call)}\n`); } catch (cause) { log(`capture: the model call could not be recorded (${String(cause)})`, 'warn'); }
  };
  /*
   * Verification only, and compiled out of a packaged build: where the scripted client keeps each agent's place between
   * the client of one run and the next — a continue in this process, or after a relaunch — for the call that ends with
   * no message and so leaves no mark in the record (`StandingLedger`; the repair of
   * `docs/archive/defects/the-scripted-client-places-a-root-resumed-before-its-first-reply-as-a-fresh-agent.md`). It sits in
   * the data directory, which a proof's root isolates; a real provider's client never reads or writes it.
   */
  const standing = __ROTARIS_SEAMS__ ? fileLedger(join(resolveUserDirs().data, 'scripted-standing.json'), (m) => log(m, 'warn')) : undefined;
  /*
   * OQ-312 (ruled 2026-10-14 under R-072): the scripted client exists only behind the build-time flag. Off it, no configuration
   * reaches it (`isScriptedProvider` and `scriptedDialect` are false), so the stand-in below is unreachable and throws if that
   * ever changes; with the client referenced nowhere else, rollup drops `scripted-client.ts` from the packaged `run-host.js`.
   */
  const scripted: () => ModelClient = __ROTARIS_SEAMS__
    ? () => scriptedClient(clocks, log, recordModelCall, standing)
    : () => { throw new Error('a packaged build carries no scripted model client (OQ-312)'); };
  const configurationDeps = {
    clocks, globalDir: configDir, env: process.env, scriptedClient: scripted, codeIntelligenceLaunch,
    onRequest: (i: { method: string; url: string; headers: Record<string, string> }) => log(`model request ${i.method} ${i.url}${i.headers['authorization'] ? '' : ' (no authorization header)'}`),
    log: (m: string) => log(m), liveState: (root: string) => liveStates.get(root) ?? {}, bearers: (root: string) => leased.get(root) ?? {}, leasedCredentials, claudeCli,
    confinement: () => confinement.peek(),
    // PD-PROVIDER-001: the caps the provider catalogue declares, as main handed them at the handshake (`hello`).
    sharedQuotaCaps: () => sharedQuotaCaps,
  };
  /**
   * ADR-0063 — the portable-skill catalog. The run host owns it because REQ-WORKSPACE-058 clears it at
   * SESSION creation, a lifetime only the process that creates sessions can honour, and because the units it
   * feeds are composed at agent construction, which is also here.
   *
   * The `skills:` section is read from the SAVED configuration at each ask rather than from a run's captured
   * Tier B snapshot: REQ-WORKSPACE-073 gates a user gesture happening now, not a run that started earlier, and
   * the `fetch` tool's per-call policy read (REQ-SANDBOX-038) is the existing precedent for that. A load that
   * fails leaves the shipped defaults standing — a broken configuration must not silently switch skills off.
   */
  const machineDir = __ROTARIS_SEAMS__ ? process.env['ROTARIS_CAPTURE_SKILLS_MACHINE'] ?? process.env['ROTARIS_CAPTURE_INSTRUCTIONS_MACHINE'] : undefined;
  const captureHome = __ROTARIS_SEAMS__ ? process.env['ROTARIS_CAPTURE_SKILLS_HOME'] ?? process.env['ROTARIS_CAPTURE_INSTRUCTIONS_HOME'] : undefined;
  const skills = new SkillHost({
    log: (m, level) => log(m, level ?? 'info'),
    monotonic: clocks.monotonic,
    timers: clocks.timers,
    /*
     * Verification only — `ROTARIS_CAPTURE_SKILLS_HOME` points user-scope discovery at a scratch tree, so a proof
     * exercises `~/.agents/skills` and the OpenHands manifest without reading the operator's own skills.
     *
     * It is a seam rather than an override of `HOME`/`USERPROFILE` because overriding those **kills the Electron
     * process before it paints** on Windows (measured on this proof's first run, 2026-09-14). A user-driven launch
     * never sets it and takes `homedir()`.
     *
     * `ROTARIS_CAPTURE_INSTRUCTIONS_HOME` is the same seam for `PD-WORKSPACE-002`'s home-relative instruction
     * bases, and it is read here as well as in the workspace service: one `home` serves both discoveries, and a
     * proof that isolated the inventory but not the injection would put the operator's own `~/.agents/AGENTS.md`
     * into a driven run's agent context.
     *
     * Both are read behind `__ROTARIS_SEAMS__` (`captureHome`, above), so a packaged build carries neither and always
     * takes `homedir()`; until 2026-10-14 they were read with no test at all, and either one set redirected a shipped
     * build's discovery and injected what it found into an agent's context
     * (docs/archive/defects/a-packaged-build-still-answers-capture-variables-beyond-the-probes-three.md).
     */
    ...(captureHome ? { home: captureHome } : {}),
    /*
     * `ROTARIS_CAPTURE_SKILLS_MACHINE` and `ROTARIS_CAPTURE_INSTRUCTIONS_MACHINE` are the same seam for the machine-wide
     * directory (`/etc/codex`): the skill search's fourth user-scope root is its `skills` child and the instruction
     * base is the directory itself, so one value moves both, as one `home` serves both discoveries above. The
     * instructions variable is read in the workspace service as well, for the reason above: a proof that lays a file
     * down at every base must not write into the machine's own `/etc`, and one that isolated only the inventory would
     * still inject whatever is there — an instruction file or a skill. Unlike the two above they are compiled out of a
     * packaged build.
     */
    ...(machineDir === undefined || machineDir === '' ? {} : { machineDir }),
    // OQ-279 / REQ-CONFIG-478: a fatal load is answered as the report, never as the shipped defaults (`SavedRead`); the
    // skill host says what it does instead, and the run host's `skills.*` requests refuse with it.
    section: (workspaceRoot) => {
      const loaded = loadConfiguration({ globalDir: configDir, workspaceRoot });
      return loaded.ok ? { ok: true, value: loaded.value.skills } : { ok: false, fault: renderFatal(loaded.error) };
    },
    /*
     * PD-WORKSPACE-002 / REQ-WORKSPACE-048 — the master switch and the per-file instruction policy, read
     * from the SAVED configuration on the same argument the `skills:` section is: a switch saved now gates
     * the next session, and a run already under way keeps what it was given. FALSIFIED 2026-10-14, kept beside its
     * replacement: "A configuration that cannot be read leaves the shipped defaults standing — injection on, no file
     * switched off — because a broken file must not silently take an agent's standing instructions away." REQ-CONFIG-478
     * says the load fails as a whole rather than falling back to a default, and OQ-279's ruling refuses every run on it;
     * a run already under way keeps the policy it was started with (`configured` below), and nothing else reads one.
     */
    instructions: (workspaceRoot) => {
      const loaded = loadConfiguration({ globalDir: configDir, workspaceRoot });
      return loaded.ok
        ? { ok: true, value: { section: loaded.value.instructions, master: loaded.value.injectAgentsMd, globalDir: configDir } }
        : { ok: false, fault: renderFatal(loaded.error) };
    },
    // OQ-279: what a run under way was configured with, for an agent it builds after the file stopped loading.
    configured: (sessionId) => {
      const cfg = configuredRuns.get(sessionId)?.cfg;
      return cfg === undefined ? undefined : { skills: cfg.skills, instructions: { section: cfg.instructions, master: cfg.injectAgentsMd, globalDir: configDir } };
    },
  });

  const configure = (workspaceRoot: string, attended: boolean, entryPersona?: string, moneyStop?: MoneyStop, held: Pick<PrepareOptions, 'runProfile' | 'overrides' | 'entryPersona' | 'moneyStop' | 'entryModel'> = {}) => {
    const r = configureRun(workspaceRoot, attended, configurationDeps, { ...held, ...(entryPersona === undefined ? {} : { entryPersona }), ...(moneyStop === undefined ? {} : { moneyStop }) });
    if (r.ok) { configured.set(workspaceRoot, r.value); mcp.newConfiguration(r.value.cfg); }
    return r;
  };
  /**
   * ADR-0030 / REQ-PROVIDER-066 for the continuation paths: a paused or resumed session's run reads
   * the bearers of the LAST launch's lease (`leased`), which an application restart empties — the
   * 401 recorded in a defect note (removed once repaired). Every continuation
   * launch therefore re-asks main first (`leaseForContinuation`), publishes the fresh map under the
   * workspace root, and only then lets the engine resolve the setup. The user notices nothing; the
   * one refusal is an entry provider main cannot resolve, the same sentence a launch gives. A
   * session this process never started or resumed has no root to lease under — nothing is known
   * about it here, and the engine's own refusals (`not-live`, `no-session`) answer it instead.
   */
  const leaseReports = new LeaseReportLog();
  /**
   * The lease by workspace root. PD-LIBRARY-002's retrospective has no session and no run, so it cannot be
   * leased through one; it is the same path `leaseForContinuation` already walks, keyed by the only thing a
   * user-started pass knows about itself (ADR-0030, ADR-0065 decision 5).
   */
  const leaseDepsFor = (workspaceRoot: string) => ({
    workspaceRoot, attended: presenters.attended, configuration: configurationDeps,
    // REQ-SANDBOX-097: the continuation's lease prepares through the start-time gate, so it settles first; `leasedSetup` does not.
    settleConfinement,
    leaseCredentials: async (providers: readonly string[]) => {
      const answer = await ask({ kind: 'credentials.lease', providerIds: [...providers] }, millis(LEASE_ASK_MS)).catch((e: Error) => { log(`credential lease: main did not answer the lease (${e.message})`, 'warn'); return null; });
      const bearers = answer?.kind === 'credentials.leased' ? answer.bearers : {};
      leasedCredentials.absorb(providers, answer?.kind === 'credentials.leased' ? answer : null);
      // The re-lease itself stays: it is what fixed the continuation's 401. Only the report is quieted.
      leaseReports.report(workspaceRoot, answer?.kind === 'credentials.leased' ? answer.report : null, (m) => log(m));
      return bearers;
    },
  });
  const nextRun = new NextRunOverrides(); // PD-CONFIG-021 clause 1
  /** PD-CONFIG-021 clause 2: what each session's person was last told it goes on without, so the same loss is said once. */
  const saidWithdrawn = new Map<string, string>();
  const sayWithdrawn = (sessionId: string, lines: readonly string[]): void => {
    const detail = lines.join('\n');
    if ((saidWithdrawn.get(sessionId) ?? '') === detail) return;
    saidWithdrawn.set(sessionId, detail);
    if (detail === '') return;
    // After the reply that says the run started: main clears the session's standing notices on it (REQ-NOTIFY-029).
    clocks.timers.after(millis(0), () => { send({ v: CONTRACT_SCHEMA_VERSION, event: runNoticeEvent({ severity: 'warning', headline: 'The session goes on without some of its run profile', detail, key: `run-profile.withdrawn:${sessionId}`, sessionId }, sessionRoots) }); });
  };
  /** A run came to rest: its choices are settled, and one the open iteration cannot take is told, after main has the run's end. */
  const settleChoices = (id: string, status: string, goesOnAs: string | undefined): void => {
    const lapsed = nextRun.ended(id, status, goesOnAs);
    if (lapsed === null || goesOnAs === undefined) return;
    clocks.timers.after(millis(0), () => { send({ v: CONTRACT_SCHEMA_VERSION, event: runNoticeEvent({ severity: 'warning', ...lapsedChoice(lapsed, goesOnAs), key: `run-profile.lapsed:${id}`, sessionId: id }, sessionRoots) }); });
  };
  const dalOf = (root: string): StoreDal | null | undefined => [...stores.values()].find((store) => store.root === root && store.dal)?.dal;
  /**
   * What a later run of the session starts from: the profile on its own row (null on Standard), the choices held for it, and the
   * persona its open iteration goes on as. The preview, a choice, the lease and the start all read it here, so none can differ. A
   * run parked at its message limit or plan gate reports no result, so the store's word that it rests settles its choices too.
   */
  const heldBy = (root: string, id: string): Pick<PrepareOptions, 'runProfile' | 'overrides' | 'entryPersona' | 'moneyStop'> => {
    const dal = dalOf(root);
    const sessionId = asSessionId(id);
    const runProfile = heldRunProfile(dal, sessionId);
    const row = dal?.getSession(sessionId);
    if (!dal || !row || runProfile === null || runProfile === 'unreadable') return { runProfile, overrides: nextRun.of(id) };
    // The session's own stop too: it can move a role the profile left open onto a model that needs a login of its own.
    const moneyStop = isMoneyStop(row.money_stop) ? { moneyStop: row.money_stop } : {};
    if (isActiveStatus(row.execution_status) && sessions.liveness(dal, sessionId) !== 'not-live') return { runProfile, overrides: nextRun.of(id), ...moneyStop };
    const entryPersona = resumedPersona(dal, sessionId, false);
    settleChoices(id, row.execution_status, entryPersona);
    return { runProfile, overrides: nextRun.of(id), entryPersona, ...moneyStop };
  };
  /** PD-CONFIG-021 clause 2: what a session this one's agent asks for runs on; undefined where this one's profile cannot be read. */
  const handedOn = (root: string, id: string) => (): string | null | undefined => {
    const { runProfile } = heldBy(root, id);
    return runProfile === undefined || runProfile === 'unreadable' ? undefined : inheritedProfileName(configDir, runProfile);
  };
  const leaseForWorkspace = async (workspaceRoot: string, held?: Pick<PrepareOptions, 'runProfile' | 'overrides' | 'entryPersona' | 'moneyStop'>): Promise<ProcessReply | null> => {
    const r = await leaseForContinuation(workspaceRoot, leaseDepsFor(workspaceRoot), held);
    if (r.kind === 'refused') return r.reply;
    leased.set(workspaceRoot, r.bearers);
    return null;
  };
  /**
   * PD-LIBRARY-002 with ADR-0030: the retrospective's setup, leased and completed as a run's is (`leasedSetup`), at its capture
   * and again at its analysis — never the workspace's cached `configuredFor`, which may have been completed over no lease
   * (the live run at `ce5f952`, F2). It is not cached: a run start's `configure` owns `configured` and the MCP reload.
   * The setup it returns may be completed on a stand-in entry — the retrospective's own model in place of an entry role with no
   * usable model or a `default_persona` naming no known role, with no role's system text (PD-LIBRARY-002 revision 6, OQ-363) —
   * so it is never cached into `configured` nor handed to a run; only the pass reads it.
   */
  const retrospectiveSetup = async (workspaceRoot: string): Promise<LeasedSetup> => {
    const r = await leasedSetup(workspaceRoot, leaseDepsFor(workspaceRoot));
    if (r.kind === 'configured') leased.set(workspaceRoot, r.bearers);
    return r;
  };
  const continuationLeaseForSession = async (sessionId: string): Promise<ProcessReply | null> => {
    const workspaceRoot = sessionRoots.get(sessionId);
    if (workspaceRoot === undefined) return null;
    return leaseForWorkspace(workspaceRoot, heldBy(workspaceRoot, sessionId));
  };
  /** Only a tool port built outside a run start reaches this; the run path always configures first. */
  const configureRunFallback = () => {
    throw new Error('a tool port was requested for a workspace no run has configured');
  };
  const configuredFor = (workspaceRoot: string): ConfiguredRun | null => {
    const known = configured.get(workspaceRoot);
    if (known) return known;
    const r = configure(workspaceRoot, presenters.attended);
    if (!r.ok) log(r.error.reason, 'warn');
    return r.ok ? r.value : null;
  };
  /**
   * PD-CONFIG-006: after main persists `mcp_servers.<name>.enabled` through the scoped per-field write path, the
   * workspace's cached resolution (`configured`) still holds the value the process read before the write, so the
   * next `mcp.list` — and the next run start, which configures anyway — would read it. This drops that one entry and
   * configures that workspace again (`mcp.newConfiguration` included), so the listing and the probe reflect the file.
   * The run host itself never writes a file; main asks for this only after its own write succeeded.
   */
  const reloadConfiguration = (workspaceRoot: string): { readonly ok: true } | { readonly ok: false; readonly reason: string } => {
    const r = reloadWorkspaceConfiguration(configured, (root) => configure(root, presenters.attended), workspaceRoot);
    if (!r.ok) log(`the configuration of ${workspaceRoot} did not load on the reload a tool-server write asked for: ${r.reason}`, 'warn');
    return r;
  };
  const sessions = new Sessions({
    clocks,
    pid: process.pid,
    host,
    // REQ-CONFIG-473: the loaded `event_retention_per_session` per run; this is the shipped default behind it.
    retentionCap: RUNTIME_DEFAULTS.event_retention_per_session,
    warn: (m) => log(m, 'warn'),
    // REQ-HOOKS-138 / PD-MONITOR-002: the hook port's `log` — a `log` event at `info`, which main's default threshold keeps.
    log: (m) => log(m),
    mintSessionId: () => randomUUID(),
    model: null,
    /*
     * REQ-CHAT-006 / REQ-SESSION-026: a resting session's record reads its workspace's catalogue here, never through
     * `configure` below — that is a run start's, and called for a read it wrote `configuredRuns`/`runBearers` for a session
     * with no run, replaced the workspace's `configured` entry and reloaded the MCP configuration (`mcp.newConfiguration`:
     * a dropped discovery memo, its load-scope diagnostics raised again). Found by fin8's verifier.
     */
    restingCatalogue: (workspaceRoot) => restingCatalogueOf(workspaceRoot, configurationDeps),
    // ADR-0036/0037: the files, the live state, the loader's passes — once per run start.
    configure: (workspaceRoot, ctx) => {
      const r = configure(workspaceRoot, ctx.attended, ctx.entryPersona, ctx.moneyStop, { ...heldBy(workspaceRoot, ctx.sessionId), ...(ctx.entryModel === undefined ? {} : { entryModel: ctx.entryModel }) });
      if (r.ok) { configuredRuns.set(ctx.sessionId, r.value); runBearers.set(ctx.sessionId, leased.get(workspaceRoot) ?? {}); }
      if (r.ok) { sayWithdrawn(ctx.sessionId, r.value.profileWithdrawals ?? []); }
      // REQ-WORKSPACE-060: the units as a GETTER, read at every agent construction, so a skill invoked between
      // prompts reaches the next agent built and never retracts one already running (REQ-CONFIG-166).
      // REQ-WORKSPACE-050: the catalog from the BASE workspace, which is what `configure` is called with; the
      // context files from the run's EXECUTION root, which the session carries and which differs only for an
      // isolated session. The two halves of one sentence, and the second was the recorded defect.
      // REQ-NOTIFY-061: a refused confinement mode keeps its class through the engine, so a continuation's refusal is
      // reported as a start's is.
      return r.ok ? { ok: true as const, value: { ...r.value, contextUnits: () => skills.contextUnits(workspaceRoot, ctx.sessionId, ctx.executionRoot, r.value.profileInstructions) } } : { ok: false as const, error: { reason: r.error.reason, ...(r.error.code === 'confinement' ? { code: 'confinement' as const } : {}) } };
    },
    /**
     * REQ-MONITOR-049 / PD-MONITOR-014 clause 5: a model's context size in force, from the configuration
     * the last run of any open workspace resolved. Part R declared this lookup and left it unfilled, so every
     * agent's meter read REQ-MONITOR-080's default whatever the model; REQ-MONITOR-078's capacity ladder needs
     * the same figure, so it is filled here rather than a second time inside the compressor.
     */
    contextLimitFor: (modelKey, contextSize) => { for (const c of configured.values()) { const m = c.modelContext?.[modelKey]; if (m !== undefined) return contextSizeInForce(m, contextSize); } return null; },
    isProcessAlive: (pid) => probePid(pid) === 'alive',
    sessionFilesDir: (dal, sid) => join(dirname(dal.db.name), 'sessions', sid),
    publisher: {
      increment: (payload) => send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'publish.increment', payload } }),
      snapshot: (payload) => send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'publish.snapshot', payload } }),
    },
    onRunLaunched: (sessionId) => { nextRun.started(sessionId); },
    onRunResult: (sessionId, result, helperModel) => {
      const run = configuredRuns.get(sessionId);
      configuredRuns.delete(sessionId);
      runBearers.delete(sessionId);
      const dal = dalOf(sessionRoots.get(sessionId) ?? '');
      settleChoices(sessionId, result.execution_status, dal ? resumedPersona(dal, sessionId, false) : undefined);
      send({ v: CONTRACT_SCHEMA_VERSION, event: runResultEvent(sessionId, result, sessionRoots) });
      if (!run || !run.cfg.runtime.improvement_collector_enabled) return;
      const collector = improvementCollectorOf(run.cfg, run.scripted);
      if (collector === null) {
        if (!missingCollectorNotified.has(run.cfg.workspaceRoot)) {
          missingCollectorNotified.add(run.cfg.workspaceRoot);
          send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'notice.publish', severity: 'info', title: 'Improvement analysis needs a model', message: 'Improvement analysis is switched on. Choose an improvement collector or medium model to produce proposals.', detail: '', action: 'config.models', key: `improvement-model:${run.cfg.workspaceRoot}`, sessionId, persistent: true } });
        }
        return;
      }
      // OQ-189's ruling (R-071, PD-MONITOR-007): the analyst's model with the session's overrides followed; where that pair
      // is held out of quota the analysis is skipped — no job captured, no call made — and the log says why. Until
      // 2026-10-06 the configured model was called, and a provider that had refused it reported the analysis failed.
      const analyst = postRunAnalystOf(collector, helperModel);
      if (!analyst.ok) { log(`improvement analysis: skipped for session ${sessionId}: the analyst's model ${analyst.reason} (PD-MONITOR-007)`, 'warn'); return; }
      const locatedStore = [...stores.entries()].find(([, candidate]) => candidate.root === run.cfg.workspaceRoot && candidate.dal !== null);
      if (!locatedStore?.[1].dal) return;
      const [workspaceId, store] = locatedStore;
      // REQ-ORCH-137 / REQ-LIBRARY-032: detached, and it never rejects — the store is read again after the history's
      // await, which a quit may have closed it under (`improvement-capture.ts`).
      void captureAfterRun({
        stopReason: result.stop_reason,
        input: { workspaceId, workspaceRoot: run.cfg.workspaceRoot, sessionId, generatedAt: toIsoUtc(clocks.wall.instant()), timeoutSeconds: run.cfg.runtime.improvement_collector_timeout, collectorModel: analyst.key },
        history: () => ask({ kind: 'improvements.command', workspaceRoot: run.cfg.workspaceRoot, command: { action: 'list' } }, millis(10_000)),
        currentDal: () => dalWhileOpen(stores.get(workspaceId), store),
        log,
      }).then((job) => {
        if (job === null) return;
        improvementContexts.set(job.artifact_id, { run, analyst: { model: analyst.model, thinking: analyst.thinking } });
        send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'improvement.job', job } });
      });
    },
    // REQ-ORCH-085: the host told the run paused at the message limit.
    onRunPaused: (sessionId, info) => send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'run.paused', sessionId, count: info.count, limit: info.limit, tokens: info.tokens } }),
    // REQ-ORCH-153 (ADR-0062): the registry predicate the plan gate's child-admission check reads; the engine holds
    // no copy of the tool declarations (ADR-0002's boundaries).
    planWithholds: withheldUnderPlanGate,
    // PD-TOOLS-006 revision 6 (OQ-220) with REQ-ORCH-028: which delegations are implementation delegations, read from the
    // grant `delegate`'s description states, for the todo-item refusals at admission.
    implementationRole,
    tools: (ctx) => createToolPort(ctx, {
      clocks, presenter, nextSequence: () => ++approvalSequence, fileStates, terminal, mcp, configured: () => configuredRuns.get(ctx.sessionId) ?? null,
      // PD-ORCH-005 clause 9: the quit closed the last window and its shutdown is still to come (`PresenterRegistry.quitting`).
      quitting: () => presenters.quitting,
      // Verification only, compiled out of a packaged build: PD-TOOLS-013 revision 2 (a) through the run host (`throw-on-abort.ts`).
      throwOnAbort: throwOnAbortTools,
      // PD-CONFIG-014: the global configuration directory is closed to the file tools, and `configure` is the way in.
      globalConfigDir: configDir,
      configuration: (workspaceRoot) => configurationPort({ globalDir: configDir, workspaceRoot, ask, reload: (root) => { reloadConfiguration(root); }, log }),
      workspaceSwitch: (workspaceRoot, sessionId) => workspaceSwitchPort({ workspaceRoot, sessionId, ask, log, runProfile: handedOn(workspaceRoot, sessionId) }),
      // PD-GIT-004 / PD-ORCH-025: the worktree moves and the separate session are main's to carry out.
      worktreeMove: (workspaceRoot, sessionId) => worktreeMovePort({ workspaceRoot, sessionId, ask, log }),
      sessionStart: (workspaceRoot, sessionId) => sessionStartPort({ workspaceRoot, sessionId, ask, log, runProfile: handedOn(workspaceRoot, sessionId) }),
      runtime: () => configuredRuns.get(ctx.sessionId)?.runtime ?? configureRunFallback(),
      personas: () => configuredRuns.get(ctx.sessionId)?.personas ?? null,
      // REQ-WORKSPACE-059 (ADR-0063): the cataloged skill directories as additional READ roots, so an agent can
      // read a SKILL.md and its siblings even outside the workspace; writes stay refused by the fence itself.
      // REQ-WORKSPACE-050: from the BASE workspace, never a worktree's effective root.
      skillReadRoots: () => skills.readRoots(ctx.workspaceRoot, ctx.sessionId),
      // PD-CHAT-016: which catalogued skill, if any, a settled read loaded — from the same BASE-workspace catalog.
      skillAt: (path) => skills.skillAt(ctx.workspaceRoot, ctx.sessionId, path),
      // ADR-0023 / REQ-SANDBOX-038: the saved files at each fetch call, never the live state; the read's cost logged.
      egress: (workspaceRoot) => {
        const read = egressReader(configDir, workspaceRoot, clocks);
        return async () => {
          const r = await read();
          log(`fetch: egress policy read from the saved configuration in ${r.loadMs.toFixed(1)} ms${r.ok ? ` (default ${r.policy.defaultDisposition}, ${r.policy.allowed.length} allowed, ${r.policy.denied.length} denied, tool_call_timeout ${r.toolCallTimeoutS} s)` : ` — the load failed: ${r.reason}`}`, r.ok ? 'info' : 'warn');
          return r;
        };
      },
    }),
    backgroundSessions: () => terminal?.runningBackground ?? 0,
    // PD-ORCH-005 clause 10: the background sessions a session's agents started, as this process holds them, and ending
    // them (REQ-TOOLS-109's end). Read through `terminal` at each call, since the manager arrives after the host starts.
    terminals: (sessionId) => ({
      list: () => (terminal?.backgroundOwnedBy(sessionId) ?? []).map((b) => ({ id: b.id, taskId: b.owner?.taskId ?? '', command: b.command, startedAt: b.startedAt, status: b.status, exitCode: b.exitCode, tail: b.tail() })),
      end: async (ids) => {
        const wanted = new Set(ids);
        await Promise.all((terminal?.backgroundOwnedBy(sessionId) ?? []).filter((b) => wanted.has(b.id)).map((b) => b.end('killed')));
      },
    }),
    attended: () => presenters.attended,
    // PD-SESSION-004: one file of at most 32 MiB, its marker stamped from the wall-clock port; a failed compaction is a warning in the application log.
    sessionLogAppender: (dal, sid) => fileAppender(join(dirname(dal.db.name), 'sessions', sid, 'session.log'), { wall: clocks.wall, warn: (m) => log(m, 'warn') }),
    // ADR-0015: the hook set per run from the two file scopes; the hook process inherits this process's environment (REQ-HOOKS-032).
    hooks: (ctx) => createHookPort(ctx, { clocks, globalDir: configDir, env: hostEnv }),
    // ADR-0039: the capture at iteration close — Git through main to the workspace service, the row through the writer.
    checkpoints: (ctx) => createCheckpointPort(ctx, { clocks, ask, section: configuredRuns.get(ctx.sessionId)?.cfg.checkpoints ?? CHECKPOINTS_DEFAULTS, log: (m) => log(m) }),
    // Part V: the engine's headline is the title and its prose the message body (REQ-NOTIFY-005: the detail block is for diagnostic output, which none of the three run notices carries); every run notice is dismissible.
    // PD-SHELL-001 revision 3 (OQ-292): stamped with the session's recorded root, so main names where it lives (`runNoticeEvent`).
    notice: (n) => send({ v: CONTRACT_SCHEMA_VERSION, event: runNoticeEvent(n, sessionRoots) }),
    // Part AO — the two control arms' channels: the completion toast (REQ-CHAT-080/084) on the window's stack, and the two
    // failure notices with a COPYABLE detail block (REQ-MONITOR-094, REQ-NOTIFY-037/038) through main's one persistent slot.
    acknowledge: (kind, title, body) => send({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'acknowledgement.publish', kindOf: kind, title, ...(body === undefined ? {} : { body }) } }),
    report: (n) => send({ v: CONTRACT_SCHEMA_VERSION, event: reportNoticeEvent(n, sessionRoots) }),
    supervisor: (_workspaceRoot, sessionId, countUsage, helperModel) => {
      const run = configuredRuns.get(sessionId);
      if (!run) return null;
      const cb = run.cfg.circuitBreaker;
      if (!cb.enabled || process.env['ROTARIS_CIRCUIT_BREAKER'] === 'off') return null;
      // REQ-CONFIG-467: the configured value is an upper bound only, never more than REQ-NOTIFY-106's activation budget — the
      // model request's own timeout is given that ceiling, and the supervisor's timer cuts the call at what remains of the
      // budget when it is dispatched.
      const timeoutMs = Math.min(Math.round(run.runtime.loopClassificationTimeoutS * 1_000), LOOP_ACTIVATION_BUDGET_MS);
      // PD-ORCH-018 clause 6 (narrowing REQ-CONFIG-467): a periodic review is bounded by the key alone, with no budget over it.
      const reviewTimeoutMs = Math.round(run.runtime.loopClassificationTimeoutS * 1_000);
      const classifier = createLoopClassifier({
        // REQ-EVENTS-053: each classification is a request of the run, counted against it.
        backend: meteredBackend(run.model.backend, countUsage), runModel: run.model.config.model, thinking: run.model.config.thinking, credentialFor: run.model.config.credentialFor,
        memory: rungMemory, configuredModel: modelRefOf(run.cfg, cb.model, run.scripted), slots: classifierSlotsOf(run.cfg, run.scripted, runBearers.get(sessionId), (m) => log(m, 'warn')), modelTimeoutMs: timeoutMs, reviewTimeoutMs,
        // OQ-189 (PD-MONITOR-007): the session's overrides followed at each classification; none made on a pair out of quota.
        helperModel,
      });
      return classifier ? {
        config: {
          ...SUPERVISOR_DEFAULTS, activationMode: cb.activation_mode, classificationTimeoutMs: timeoutMs,
          toolThreshold: cb.tool_call_threshold, messageThreshold: cb.message_count_threshold, toolWeight: cb.tool_weight, messageWeight: cb.message_weight, targetScore: cb.target_score,
          eventWindow: cb.max_recent_events, excerptCap: cb.max_transcript_chars, repetitionThreshold: cb.repetition_threshold, cycleThreshold: cb.cycle_threshold,
          // PD-ORCH-018 clauses 1, 2, 6 and 7.
          reviewMode: cb.review_mode, reviewIntervalTools: cb.review_interval_tool_calls, reviewIntervalMessages: cb.review_interval_messages, reviewTimeoutMs, maxRedirects: cb.max_redirects, escalation: cb.escalation,
        },
        classifier,
      } : null;
    },
    /*
     * PD-ORCH-020: an `intelligent` run's strategy, chosen by the small model from the request. The choice becomes the
     * override of this run's configuration, here, before the run's pre-flight and its tool ports read it (both read
     * `configuredRuns`), so every reader of the override sees the chosen strategy and none sees `intelligent`.
     */
    chooseStrategy: async (ctx) => {
      const run = configuredRuns.get(ctx.sessionId);
      if (!run) throw new Error('the run has no configuration');
      const choice = await chooseStrategy(ctx.prompt, classifierSlotsOf(run.cfg, run.scripted, runBearers.get(ctx.sessionId), (m) => ctx.warn(m)), {
        backend: ctx.countUsage ? meteredBackend(run.model.backend, ctx.countUsage) : run.model.backend, timers: clocks.timers, credentialFor: run.model.config.credentialFor,
        modelTimeoutMs: run.model.config.modelTimeoutMs, memory: rungMemory, warn: (m) => ctx.warn(m), helperModel: ctx.helperModel,
      }, ctx.signal);
      configuredRuns.set(ctx.sessionId, { ...run, runtime: { ...run.runtime, runOverride: runOverrideOfChoice(choice.strategy) } });
      log(`strategy: ${choice.strategy}${choice.fallback ? ` (fallback: ${choice.reason})` : ''}`);
      return choice;
    },
    /*
     * PD-ORCH-023 clause 5: the goal check, on the slot the intent classifier and the strategy choice use, with the run's
     * credentials, its rung memory and its usage counter. A session with no configured run (none started in this process)
     * has nothing to check with, and the answer stands.
     */
    judgeGoal: async (ctx) => {
      const run = configuredRuns.get(ctx.sessionId);
      if (!run) return { kind: 'undecided', reason: 'the run has no configuration' };
      const verdict = await checkGoal({ goal: ctx.goal, request: ctx.request, answer: ctx.answer }, classifierSlotsOf(run.cfg, run.scripted, runBearers.get(ctx.sessionId), (m) => ctx.warn(m)), {
        backend: ctx.countUsage ? meteredBackend(run.model.backend, ctx.countUsage) : run.model.backend, timers: clocks.timers, credentialFor: run.model.config.credentialFor,
        modelTimeoutMs: run.model.config.modelTimeoutMs, memory: rungMemory, warn: (m) => ctx.warn(m), helperModel: ctx.helperModel,
      }, ctx.signal);
      log(`goal check: ${verdict.kind}${verdict.kind === 'undecided' ? ` (${verdict.reason})` : ''}`);
      return verdict;
    },
    // REQ-ORCH-005: the pre-flight before the coordinator exists; the slots, the strategy and the tier from the run's configuration.
    preflight: (ctx) => {
      const run = configuredRuns.get(ctx.sessionId);
      if (!run) throw new Error('the run has no configuration');
      return runPreflight(ctx, {
        clocks, backend: run.model.backend, runModel: run.model.config.model, credentialFor: run.model.config.credentialFor, modelTimeoutMs: run.model.config.modelTimeoutMs,
        globalDir: configDir, tier: run.tier, slots: classifierSlotsOf(run.cfg, run.scripted, runBearers.get(ctx.sessionId), (m) => ctx.warn(m)), runOverride: run.runtime.runOverride, memory: rungMemory, log: (m) => log(m),
        // The persona the root turn runs on (the engine's `config.persona`): its cell is the root's, audited and clamping.
        entryRole: run.model.config.persona,
      });
    },
  });
  presenters.start();
  // Part U: the browser's actions over this registry, the clock ports and the ask channel.
  const sessionActions = { sessions, clocks, ask, log: (m: string, level?: 'info' | 'warn') => log(m, level ?? 'info') };
  // REQ-PROVIDER-068: while a run lasts, a leased credential that carries an expiry is asked about again every 60 seconds.
  leasedCredentials.keepFresh(
    clocks.timers,
    () => sessions.activeRunCount() > 0,
    async (providers) => { const answer = await ask({ kind: 'credentials.lease', providerIds: [...providers] }, millis(LEASE_ASK_MS)); return answer.kind === 'credentials.leased' ? answer : null; },
    (m) => log(m, 'warn'),
  );

  // Part AL — the live terminal (ADR-0021 first executed): the stream publisher over the terminal manager, the run's
  // `runtime.terminal_stream_*` settings (REQ-TOOLS-126), and the seven `terminal.*` requests (`run-host/terminal.ts`).
  // The tool hands the registry its EFFECTIVE root, which an isolated run keys nowhere; the base workspace's run is the
  // fallback, then the defaults.
  const terminalHost = createTerminalHost({
    ready: terminalReady, send, sessions, clocks, log: (m, level) => log(m, level ?? 'info'),
    settings: (workspaceRoot) => {
      const run = configured.get(workspaceRoot) ?? [...configured.values()].at(-1) ?? null;
      const r = run?.cfg.runtime;
      return r ? { enabled: r.terminal_stream_enabled, intervalMs: r.terminal_stream_interval_ms, bufferKb: r.terminal_stream_buffer_kb } : STREAM_SETTINGS_DEFAULTS;
    },
  });


  return {
    port,
    clocks,
    lease,
    stores,
    host,
    ask,
    reply,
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
    send,
    pendingAsks,
    // The terminal manager arrives asynchronously, so it is read through the host every time rather than copied out of it
    // once, which a destructuring would silently do.
    get terminal() { return terminal; },
    liveStates,
    get sharedQuotaCaps() { return sharedQuotaCaps; },
    set sharedQuotaCaps(next: Readonly<Record<string, number>>) { sharedQuotaCaps = next; },
  };
}

/** What one run-host process holds — inferred from the composition itself, so the two can never drift. */
export type RunHost = ReturnType<typeof createRunHost>;
