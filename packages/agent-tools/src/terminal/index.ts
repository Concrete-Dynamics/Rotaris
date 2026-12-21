import { countNoun } from '@rotaris/kernel';
import { existsSync } from 'node:fs';
import { presentExecutable } from '@rotaris/platform';
import { join } from 'node:path';
import { z } from 'zod';
import type { Clocks } from '@rotaris/kernel';
import { errorObservation, INTERRUPTED_FAILURE_KIND, observation, type Observation, type ToolContext, type ToolExecutor } from '../tools/types.js';
import { BackgroundManager, DEFAULT_BACKGROUND_TIMEOUT_S, type BackgroundOwner, type BackgroundSession } from './background.js';
import { classifyOutcome, diagnosticBlock, outputSection, outputWarnings, renderAction, type FailureKind } from './classify.js';
import { ForegroundSession, keystroke, type PausedEnd, type PtyFactory, type RestoreOutcome, type ShellBackend } from './foreground.js';
import { backgroundStreamId, foregroundStreamId, streamDisplayName } from '@rotaris/contracts';
import { TerminalStreams } from './streams.js';
import { xtermEmulatorFactory, type EmulatorFactory } from './emulator.js';
import { outputIsLauncherOnly, SANDBOX_ERROR_CLASS, wrapForConfinement, type ConfinementPort } from '../confinement/index.js';

export * from './classify.js';
export * from './foreground.js';
export * from './background.js';
export * from './streams.js';
export * from './emulator.js';

/**
 * The `terminal` tool (REQ-TOOLS-095..113, REQ-TOOLS-179, REQ-TOOLS-187): one executor over a manager
 * that holds one foreground session per agent (sessions of different agents run concurrently) and the
 * background sessions. Backend name `single-session` on every observation (REQ-TOOLS-100). Availability
 * is decided SOLELY by the presence of `pwsh` or `powershell` on Windows (REQ-TOOLS-104), never by how
 * quickly anything responds; the tool loads identically whatever the host's own streams are attached to
 * (REQ-TOOLS-106): nothing here reads them.
 */
export const BACKEND_NAME = 'single-session';

export const terminalSchema = z.object({
  command: z.string().default(''),
  is_input: z.boolean().default(false),
  timeout: z.number().min(0).optional(),
  reset: z.boolean().default(false),
  background: z.boolean().default(false),
  session_id: z.string().regex(/^ts_[0-9a-f]{8}$/).optional(),
  session_action: z.enum(['query', 'kill', 'send_input', 'send_signal', 'list']).optional(),
  signal: z.enum(['SIGTERM', 'SIGINT', 'SIGKILL', 'SIGHUP']).optional(),
  input_data: z.string().optional(),
});
export type TerminalArgs = z.infer<typeof terminalSchema>;

/** REQ-TOOLS-104: presence on the host, and nothing else. */
export function findShell(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): ShellBackend | null {
  if (platform === 'win32') {
    // `;` by the branch, not `delimiter` by the host: a host-bound delimiter split a Windows PATH on `:`
    // whenever the host was not Windows, cutting every entry at its drive letter. `join` below stays the
    // host's — what is `stat`ed is the host's own filesystem however the PATH was spelled.
    const dirs = (env['PATH'] ?? env['Path'] ?? '').split(';').filter((d) => d.length > 0);
    for (const exe of ['pwsh.exe', 'powershell.exe']) {
      for (const d of dirs) {
        const f = join(d, exe);
        // `presentExecutable`, not `existsSync(f) && statSync(f).isFile()`: an App Execution Alias (an MSIX pwsh) answers
        // neither, and was passed over for Windows PowerShell 5.1 until 2026-10-15
        // (docs/archive/defects/the-terminal-never-finds-a-pwsh-installed-as-an-app-execution-alias.md).
        if (presentExecutable(f)) return { kind: 'powershell', file: f };
      }
    }
    return null;
  }
  const file = existsSync('/bin/sh') ? '/bin/sh' : env['SHELL'] ?? null;
  return file ? { kind: 'posix', file } : null;
}

export interface TerminalConfig {
  /** `runtime.shell_command_timeout`, seconds; default 100 (REQ-CONFIG-116). */
  readonly commandTimeoutS: number;
  readonly backgroundTimeoutS: number;
  readonly maxBackgroundSessions: number;
  readonly noOutputWindowMs?: number;
}
export const TERMINAL_DEFAULTS: TerminalConfig = { commandTimeoutS: 100, backgroundTimeoutS: DEFAULT_BACKGROUND_TIMEOUT_S, maxBackgroundSessions: 20 };

export interface TerminalManagerDeps {
  readonly factory: PtyFactory;
  readonly backend: ShellBackend;
  readonly clocks: Clocks;
  readonly config: TerminalConfig;
  readonly env: Record<string, string>;
  readonly warn: (m: string) => void;
  /** Part AL / ADR-0021: the headless emulator behind every live stream; the `@xterm/headless` adapter unless a test supplies one. */
  readonly emulator?: EmulatorFactory;
  /** The host, `process.platform` unless a test names another to pin OQ-168's ruled branch for it (`SessionDeps.platform`). */
  readonly platform?: NodeJS.Platform;
}

/** One foreground session per agent (REQ-TOOLS-187); the background sessions per workspace; the live streams (ADR-0021). */
export class TerminalManager {
  private readonly foreground = new Map<string, ForegroundSession>();
  private readonly background = new Map<string, BackgroundManager>();
  /** One tap per foreground session key, held across a soft pause until the command's final result arrives. */
  private readonly taps = new Map<string, () => void>();
  readonly streams: TerminalStreams;
  constructor(private readonly deps: TerminalManagerDeps) {
    this.streams = new TerminalStreams({ clocks: deps.clocks, emulator: deps.emulator ?? xtermEmulatorFactory, warn: deps.warn });
  }
  /** The shell every session of this manager runs — what the tool description names (live-run L1). */
  get backend(): ShellBackend {
    return this.deps.backend;
  }

  /**
   * Part AL: a foreground command begins on the agent's stream (`fg:<session>:<agent>`, REQ-TOOLS-127). The tap feeds the
   * registry what the command wrote, ahead of the capture: the session's `CommandRegion` span, from after the printed
   * start marker to before the end frame, and nothing between calls. The registry does nothing at all when streaming
   * is off (REQ-TOOLS-126). Returns false when no stream was opened.
   *
   * Falsified reading, kept beside its replacement (live-run L9, 2026-09-29): "the tap feeds the registry every byte
   * the PTY produces". Every byte included the shell's echo of the wrapper with both markers, the prompt, and the
   * PD-TOOLS-001 environment snapshot after each command, so the preview showed them above and below the output.
   */
  beginForeground(key: string, session: ForegroundSession, spec: { sessionId: string; agentId: string; persona: string; command: string; workspaceRoot: string }): boolean {
    const streamId = foregroundStreamId(spec.sessionId, spec.agentId);
    const opened = this.streams.begin({
      sessionId: spec.sessionId, streamId, kind: 'agent', agentId: spec.agentId, displayName: streamDisplayName(streamId, spec.persona), command: spec.command,
      cols: session.cols, rows: session.rows, workspaceRoot: spec.workspaceRoot,
      control: {
        write: (bytes) => { session.sendInput(bytes); return true; },
        resize: (cols, rows) => session.resize(cols, rows),
        interrupt: () => { session.interrupt(); return true; },
        endInput: () => { session.endInput(); return true; },
        // REQ-SHELL-092: the running command, or the soft-paused one; false when there was nothing to terminate.
        kill: () => session.killActive(),
      },
    });
    if (!opened) return false;
    if (!this.taps.has(key)) this.taps.set(key, session.onOutput((chunk) => this.streams.data(streamId, chunk)));
    return true;
  }
  /** The command's final result arrived (not a soft pause): the closing frame, the exit code, the tap released. */
  endForeground(key: string, streamId: string, outcome: { exitCode: number | null; finalText: string }): void {
    this.taps.get(key)?.();
    this.taps.delete(key);
    this.streams.end(streamId, outcome);
  }

  session(key: string, cwd: string): ForegroundSession {
    let s = this.foreground.get(key);
    if (!s) {
      s = new ForegroundSession({
        factory: this.deps.factory, backend: this.deps.backend, cwd, env: this.deps.env, monotonic: this.deps.clocks.monotonic, timers: this.deps.clocks.timers,
        ...(this.deps.config.noOutputWindowMs === undefined ? {} : { noOutputWindowMs: this.deps.config.noOutputWindowMs }),
        // ADR-0021: the agent's own capture is read off the same headless emulator the live stream runs.
        emulator: this.deps.emulator ?? xtermEmulatorFactory, warn: this.deps.warn,
        ...(this.deps.platform === undefined ? {} : { platform: this.deps.platform }),
      });
      this.foreground.set(key, s);
    }
    return s;
  }
  backgroundFor(cwd: string): BackgroundManager {
    let b = this.background.get(cwd);
    if (!b) {
      b = new BackgroundManager({ backend: this.deps.backend, cwd, env: this.deps.env, monotonic: this.deps.clocks.monotonic, wall: this.deps.clocks.wall, timers: this.deps.clocks.timers, maxSessions: this.backgroundLimits?.maxSessions ?? this.deps.config.maxBackgroundSessions, warn: this.deps.warn });
      this.background.set(cwd, b);
    }
    return b;
  }
  /**
   * Part AL — REQ-TOOLS-108 / REQ-CONFIG-116: the two registered background keys, `runtime.shell_max_background_sessions`
   * (default 20, minimum 1, no stated maximum) and `runtime.shell_background_timeout`, as the run's configuration set them.
   * The loader had validated and defaulted both since Part I and nothing read them (defect fifty-two in ADR-0021's
   * note): every manager took `TERMINAL_DEFAULTS`. Applied to every background manager already open and to the next.
   */
  private backgroundLimits: { readonly maxSessions: number; readonly timeoutS: number } | null = null;
  setBackgroundLimits(limits: { readonly maxSessions: number; readonly timeoutS: number }): void {
    this.backgroundLimits = { maxSessions: Math.max(1, Math.floor(limits.maxSessions)), timeoutS: Math.max(1, Math.floor(limits.timeoutS)) };
    for (const b of this.background.values()) b.setMax(this.backgroundLimits.maxSessions);
  }
  /** The configured background wall clock in seconds, or null when no run has configured one yet. */
  get backgroundTimeoutS(): number | null {
    return this.backgroundLimits?.timeoutS ?? null;
  }
  get maxBackgroundSessions(): number {
    return this.backgroundLimits?.maxSessions ?? this.deps.config.maxBackgroundSessions;
  }
  /** PD-ORCH-005 clause 10: every background session an agent of `sessionId` started, in any workspace, in start order. */
  backgroundOwnedBy(sessionId: string): BackgroundSession[] {
    const out: BackgroundSession[] = [];
    for (const b of this.background.values()) for (const s of b.list()) if (s.owner?.sessionId === sessionId) out.push(s);
    return out.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }
  /** REQ-TOOLS-184: background sessions in the running state, across the workspaces this host serves. */
  get runningBackground(): number {
    let n = 0;
    for (const b of this.background.values()) n += b.running;
    return n;
  }
  /** REQ-TOOLS-111: kill every background session and close every terminal resource held. */
  async dispose(): Promise<void> {
    for (const s of this.foreground.values()) s.dispose();
    this.foreground.clear();
    await Promise.all([...this.background.values()].map((b) => b.dispose()));
    this.background.clear();
    for (const untap of this.taps.values()) untap();
    this.taps.clear();
    this.streams.dispose();
  }
}

/**
 * A measured span as the observation states it: tenths of a second, and "under 0.1 seconds" below that (live-run L2).
 * Truncated to the tenth, never rounded, so what an observation says it waited is never more than was measured: the
 * verifier's live run of 2026-09-29 read "1.7 seconds" for 1,686 ms under rounding.
 */
/**
 * PD-TOOLS-001's sentence for what a restart re-applied, with a leading space: the directory and the variables restored and
 * the boundary that is not (aliases, functions, background jobs), a restore that failed, or nothing to restore.
 */
function restoreSentence(o: RestoreOutcome): string {
  return o.status === 'restored'
    ? ` The working directory and ${o.vars} exported variable${o.vars === 1 ? '' : 's'} were restored (${o.cwd}); aliases, functions and background jobs were not.`
    : o.status === 'failed'
      ? ' Restoring the working directory and variables failed; the session is at its defaults.'
      : ' There was no earlier shell state to restore.';
}

/**
 * OQ-164: the sentence an observation gives a soft-paused command other than its own subject (`ForegroundResult.earlier`) —
 * on a call, whether the call waited behind it and when it ended relative to the call's submission; on a poll, that it was
 * ahead of the polled command and how long ago it ended. OQ-164 as ruled (R-071, 2026-10-06): the reading built is the rule.
 */
export function earlierSentence(e: PausedEnd, polled: boolean): string {
  const name = `the soft-paused command \`${e.label}\``;
  const how = e.end === 'exit' ? `with exit code ${e.exitCode}`
    : e.end === 'no-status' ? 'with no exit status of its own (the shell abandoned the rest of its line, as an interrupt (C-c) makes it do)'
      : e.end === 'shell' ? 'by ending the session\'s shell, with no exit code'
        : e.end === 'killed' ? 'by a kill from the terminal window, with no exit code'
          : 'when the terminal session was reset, with no exit code';
  if (e.end === 'running') {
    return polled
      ? `${capital(name)} ahead of the polled one is still running, so the shell has not started the polled command yet.`
      : `This command was submitted while ${name} was still running, and that command is still running: the shell has not started this command yet, and runs it once that command ends.`;
  }
  // The verifier's finding on OQ-164's repair: a line the terminal discarded unread never ran — no status, no wait behind it.
  if (e.end === 'discarded') {
    return `${capital(name)}${polled ? ' ahead of the polled one' : ''} never ran, so it has no exit code: its line was gone before the shell reached it (an interrupt (C-c) discards a line the shell has not read yet, and a command that reads its input takes it).`;
  }
  // The same form for a line whose shell went first — the command ahead of it ended the shell, or the session was reset. It
  // was never "still running", and nothing it did ended it.
  // FALSIFIED, kept beside its replacement (OQ-164's second verification, 2026-10-01): the "waited behind it: that command
  // ended N seconds after …, without having run, the session's shell being gone before it" form. It called a command that
  // never ran "still running", and blamed the shell where the session's reset had ended it.
  if (e.end === 'never-ran' || e.end === 'reset-before') {
    const why = e.end === 'never-ran' ? 'the session\'s shell was gone before it reached that line' : 'the terminal session was reset before its shell reached that line';
    return `${capital(name)}${polled ? ' ahead of the polled one' : ''} never ran, so it has no exit code: ${why}.`;
  }
  if (polled || e.endedAfterSubmitMs === null) return `${capital(name)} ahead of the polled one ended ${seconds(e.endedAgoMs ?? 0)} ago, ${how}.`;
  if (e.endedAfterSubmitMs < 0) return `${capital(name)} had ended ${seconds(-e.endedAfterSubmitMs)} before this command was submitted, ${how}, and no poll had reported it.`;
  // Interrupted before this command was submitted: it may have ended at the interrupt, and the product learns of it only when
  // the shell starts a later line, so what is measured is when the shell was past it — never that this command waited.
  if (e.interruptedBefore) return `An interrupt (C-c) had been sent to ${name} before this command was submitted; that command ended ${how}, and the shell was past its line when it started this command, ${seconds(e.endedAfterSubmitMs)} after this command was submitted.`;
  return `This command was submitted while ${name} was still running, and waited behind it: that command ended ${seconds(e.endedAfterSubmitMs)} after this command was submitted, ${how}.`;
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function seconds(ms: number): string {
  return ms < 100 ? 'under 0.1 seconds' : `${(Math.floor(ms / 100) / 10).toFixed(1)} seconds`;
}

function invalid(message: string, a: { readonly command: string }): Observation {
  const diag = diagnosticBlock({ backend: BACKEND_NAME, command: a.command, detail: message, error_class: 'ValueError', exit_code: null, failure_kind: 'invalid_request', outcome_kind: 'invalid_request', outcome_severity: 'warning', warnings: [] });
  return errorObservation(`${message}\n${outputSection('', false)}\n${diag}`, { outcomeKind: 'invalid_request', failureKind: 'invalid_request', exitCode: null, warnings: [] });
}

/**
 * REQ-SANDBOX-083: wrap-time failure — unavailability, or ANY error raised while wrapping — means
 * the command is NOT executed: nothing reaches the shell or the background registry. The refusal
 * carries the fixed machine-readable pair (`sandbox_unavailable`, error severity), exit 126 — the
 * conventional code for a command that exists but could not be run, chosen so that outcome
 * classification cannot mistake a command that never executed for a successful one — and
 * `error_class` fixed to `SandboxUnavailableError`.
 *
 * REQ-SANDBOX-084: this must never be absorbed by general-purpose error or retry handling, which is
 * why it returns its own observation here rather than throwing into the executor's error path.
 */
function sandboxRefusal(command: string, cause: string): Observation {
  const detail = `This session requires OS-level confinement, confinement could not be applied, and the command was therefore not executed. ${cause}`;
  const diag = diagnosticBlock({
    backend: BACKEND_NAME, command, detail, error_class: SANDBOX_ERROR_CLASS, exit_code: 126,
    failure_kind: 'sandbox_unavailable', outcome_kind: 'sandbox_unavailable', outcome_severity: 'error', warnings: [],
  });
  return errorObservation(`${detail}\n${outputSection('', false)}\n${diag}`, { outcomeKind: 'sandbox_unavailable', failureKind: 'sandbox_unavailable', exitCode: 126, warnings: [] });
}

/**
 * REQ-SANDBOX-080/081/082: confine a NEW command string, once. Mode `off` — the port returning null
 * — passes the command through unchanged with no probing (REQ-SANDBOX-088). Wrapping happens at
 * exactly this one place per issuance, so wrappers never nest (REQ-SANDBOX-082).
 */
function confine(command: string, executionRoot: string, port: ConfinementPort | undefined): { readonly ok: true; readonly line: string; readonly confined: boolean } | { readonly ok: false; readonly refusal: Observation } {
  const request = port?.resolve(executionRoot) ?? null;
  if (request === null) return { ok: true, line: command, confined: false };
  try {
    return { ok: true, line: wrapForConfinement(request, command).line, confined: true };
  } catch (error) {
    return { ok: false, refusal: sandboxRefusal(command, error instanceof Error ? error.message : String(error)) };
  }
}

/**
 * REQ-SANDBOX-085: a command whose confining invocation was rendered but failed AT STARTUP is
 * relabelled, and only when all four hold — it was confined by this call; the exit status is
 * nonzero; no failure kind has been assigned yet, so a command stopped by the hard timeout stays
 * `timeout`; and every non-empty captured line begins with a launcher prefix.
 *
 * REQ-SANDBOX-128 is the other side of it: a denial that occurs INSIDE an active confinement is the
 * host's own and is an ordinary nonzero-exit command. It is never labelled `sandbox_unavailable`.
 */
function relabelIfLauncherFailed(confined: boolean, failureKind: FailureKind | null, exitCode: number | null, output: string): FailureKind | null {
  if (!confined || failureKind !== null) return failureKind;
  if (exitCode === null || exitCode === 0) return failureKind;
  return outputIsLauncherOnly(output) ? 'sandbox_unavailable' : failureKind;
}

/**
 * OQ-168 (ruled 2026-10-06, R-071): a poll after an interrupt on a host that cannot see whether the shell holds its terminal
 * again (Windows, macOS) writes nothing into the session, and says so ahead of REQ-TOOLS-098's soft-pause explanation, which
 * it keeps whole: the command may have ended, and the next command run in the session reports how it ended, beside its own
 * outcome (OQ-164's report of a paused command's end).
 */
export const INTERRUPT_UNSEEN_NOTE = 'An interrupt (C-c) was sent to this command, and on this system the terminal cannot show whether the command has ended without typing a line of its own into the session, which it does not do, so the command may have ended. The next command you run in this session reports how it ended, beside its own result.';
/** REQ-SANDBOX-085's detail: the cause lies in the host's configuration, not in the command. */
const LAUNCHER_FAILED_DETAIL = 'Confinement could not be started, so the command never executed. The cause lies in the host\'s configuration rather than in the command; neither retrying nor rewording the command changes the outcome.';

/**
 * PD-ORCH-005 clause 10: which agent's port this terminal executor serves, so each background session it starts is
 * attributed to that agent, and the two moments the run host records — the start, and an end the session reaches by
 * itself (its own exit, its timeout, the agent's kill).
 */
export interface BackgroundAttribution {
  readonly owner: BackgroundOwner;
  readonly onStarted?: ((session: BackgroundSession) => void) | undefined;
  readonly onEnded?: ((session: BackgroundSession) => void) | undefined;
}

/**
 * The tool description names the shell the host actually runs (REQ-TOOLS-104 for Windows; ADR-0020's `/bin/sh` else the
 * login shell elsewhere). Live-run finding L1: on Linux it named only Windows' shell, never that the POSIX shell is
 * `/bin/sh` — dash on the host of the run — so a model wrote bash (`${PIPESTATUS[0]}`, `<(…)`) for a shell without it.
 * With no backend known, both sentences stand.
 */
const POWERSHELL_SHELL = 'On Windows the shell is PowerShell, not bash: `&&`, `;`, `2>&1` and `$env:VAR` work; a bash heredoc never returns, and bash arrays, `[[ … ]]` and `source` are unavailable.';
/**
 * OQ-144: the consequence of `exec <program>` is stated as the host meets it. The watch that notices the replacement
 * reads `/proc` (`processIdentity`), so only on Linux does such a call fail and the shell come back; elsewhere the call
 * reads as still running and the program stays in the shell's place (acceptance round 1's verifier). "Normally", because
 * on Linux too the watch is off where the handshake went unanswered or a soft-paused command holds the shell (OQ-144).
 */
const posixShell = (file: string, platform: NodeJS.Platform): string => `The shell is \`${file}\`, a POSIX shell that may not be bash: write POSIX syntax — bash arrays, \`\${PIPESTATUS[…]}\`, \`[[ … ]]\`, process substitution \`<(…)\` and \`source\` may be unavailable, and a command that uses them fails with a nonzero exit code. Do not replace the shell with \`exec <program>\`: ${platform === 'linux' ? 'such a call normally fails, and the program is ended and the shell restarted.' : 'such a call reads as still running, and every later call runs in that program.'}`;
/**
 * PD-TOOLS-013 (OQ-226): the `error_class` of a call its run cancelled — the builder's reading, as the ruling allows; the
 * product's other classes name what failed (`TimeoutError`, `ExecutionError`), and this one names that nothing did.
 */
export const INTERRUPTED_ERROR_CLASS = 'InterruptedError';
const TERMINAL_USE = 'One command per call; use `&&` or `;` for sequences. `background=true` runs a command in its own process and returns a session id for later `query` / `kill`. A session action (`session_action`: `query`, `kill`, `send_input`, `send_signal`, or `list`, which needs no id) is sent with `session_id` and with `background` false or absent: `background=true` always starts a new command, so it needs one. A command that prints nothing for 30 s returns early with exit −1 while it keeps running; poll with an empty command, interrupt with `C-c` and `is_input=true`; a new command issued meanwhile waits behind it, and its result reports how the paused one ended; stdout and stderr share the captured terminal stream. failure_kind is one of `timeout`, `invalid_request`, `execution_error`, `sandbox_unavailable`, `interrupted`; `interrupted` means the run cancelled the call (a pause, a stop, a quit or a cancel) before the command completed, not that it timed out; `sandbox_unavailable` means the command never executed because this host could not apply the OS-level confinement the session requires — the cause is the host\'s configuration, neither a retry nor a reformulated command helps, and the detail and output should be relayed to the user.';
export function terminalDescription(backend: ShellBackend | null | undefined, platform: NodeJS.Platform = process.platform): string {
  const shell = backend?.kind === 'powershell' ? POWERSHELL_SHELL : backend?.kind === 'posix' ? posixShell(backend.file, platform) : `${POWERSHELL_SHELL} ${posixShell('/bin/sh', platform)}`;
  return `Run a command in a persistent shell session (working directory and variables persist across calls). ${shell} ${TERMINAL_USE}`;
}

export function terminalTool(manager: TerminalManager, config: TerminalConfig, confinement?: ConfinementPort, attribution?: BackgroundAttribution): ToolExecutor<TerminalArgs> {
  return {
    name: 'terminal',
    description: terminalDescription(manager.backend),
    schema: terminalSchema,
    validationError: (a, detail) => invalid(`Invalid terminal request: ${detail}`, { command: typeof a['command'] === 'string' ? a['command'] : '' }),
    label: (a) => renderAction({ command: a.command, timeout: a.timeout, reset: a.reset, background: a.background, session_id: a.session_id, session_action: a.session_action }),
    execute: async (a, ctx) => {
      // REQ-TOOLS-101: request validation.
      if (a.reset && a.is_input) return invalid('Cannot use reset=True with is_input=True in the same terminal call.', a);
      if (a.background && (a.is_input || a.reset)) return invalid('Cannot combine background=True with is_input=True or reset=True.', a);
      if (a.background && a.command === '') return invalid('A command is required when background=True.', a);
      if (a.session_action === 'send_input' && a.input_data === undefined) return invalid('send_input requires input_data.', a);
      if (!existsSync(ctx.workspaceRoot)) return invalid(`working_dir '${ctx.workspaceRoot}' is not a valid directory`, a);
      const cwd = ctx.workspaceRoot;

      // Session actions (REQ-TOOLS-110). `background` outranks `session_id` (REQ-TOOLS-120).
      // REQ-SANDBOX-081: a request to list, and a control call carrying only a session identifier,
      // are NOT new command strings and are not confined.
      if (!a.background && (a.session_action || a.session_id)) return sessionAction(a, manager.backgroundFor(cwd));
      // REQ-SANDBOX-080/081: a background spawn IS confined, on exactly the terms its foreground
      // equivalent would be — and a request carrying both a background flag and a session id counts
      // as a new spawn, which the `background` outranks `session_id` ordering above already makes so.
      if (a.background) return startBackground(a, manager, ctx, config, confinement, attribution);

      const key = `${ctx.sessionId}:${ctx.agentName}`;
      let session = manager.session(key, cwd);
      let resetNote = '';
      if (a.reset) {
        // A restore the window's kill of a paused command started is let finish first, so the reset does not cut it.
        await session.settled();
        session.resetNow();
        // PD-TOOLS-001: an explicit reset is a request for a clean shell — the snapshot goes with it.
        session.clearSnapshot();
        session = manager.session(key, cwd);
        resetNote = 'The terminal session has been reset; all previous environment variables and session state were cleared.';
        if (a.command === '') {
          const diag = diagnosticBlock({ backend: BACKEND_NAME, command: '[RESET]', detail: resetNote, exit_code: 0, outcome_kind: 'success', outcome_severity: 'info', session_reinitialized: true, warnings: [] });
          return observation(`${resetNote}\n${outputSection('', false)}\n${diag}`, { outcomeKind: 'success', exitCode: 0, warnings: [], label: '$ [RESET]' });
        }
      }
      if (a.is_input) {
        // REQ-SANDBOX-081: text directed at an already-running process as its input is excluded —
        // confining it would deliver the wrapper text into that process's input, whereas an
        // interrupt keystroke must arrive unaltered.
        session.sendInput(keystroke(a.command));
        // REQ-CONFIG-117 (OQ-38, ruled 2026-09-11): the agent's own keystroke does NOT arm the stream's flush. Part AL
        // armed it here "the same as the user's", which was the reading before the key was ruled; what the ruling fixes is
        // that the licence to frame sooner than the period exists for REQ-SHELL-166's echo budget, and that budget is a
        // person's gesture. An agent waits on the observation, not on a painted frame, so its input is framed at the period
        // like any other output, and the 50 frames/s licence is not spent on a stream nobody is watching for an echo.
        const diag = diagnosticBlock({ backend: BACKEND_NAME, command: a.command, detail: 'Input was written to the terminal session.', exit_code: 0, outcome_kind: 'success', outcome_severity: 'info', warnings: [] });
        return observation(`Sent input to the terminal session.\n${outputSection('', false)}\n${diag}`, { outcomeKind: 'success', exitCode: 0, warnings: [] });
      }
      // REQ-TOOLS-097 / REQ-CONFIG-116: the hard wall clock is the call's own `timeout` when it supplies one and
      // `runtime.shell_command_timeout` when it does not; the soft pause is only for a call that supplied none.
      // Both bounds are handed over and the session arms them together — `hardMs` had been passed here since
      // Part AL and nothing read it, which left the default path with no hard cap (ADR-0020's note, 2026-09-12).
      const timeoutMs = a.timeout !== undefined ? a.timeout * 1000 : config.commandTimeoutS * 1000;
      const softEligible = a.timeout === undefined;
      // REQ-SANDBOX-080/081: an empty or whitespace-only command is a request to collect further
      // pending output, not a new command string, so it is never wrapped. Everything else is.
      const wrapped = a.command === '' ? { ok: true as const, line: '', confined: false } : confine(a.command, cwd, confinement);
      if (!wrapped.ok) return wrapped.refusal;
      // Part AL / ADR-0021: the live stream. Opened before the command is written, fed by a tap on the PTY, closed with
      // the observation's own final text once the command's FINAL result is in — a soft pause keeps it open, because
      // the process keeps running (REQ-TOOLS-098) and the later poll is what ends it. The observation below reads
      // nothing from the stream (REQ-TOOLS-127).
      if (a.command !== '') manager.beginForeground(key, session, { sessionId: ctx.sessionId, agentId: ctx.agentName, persona: ctx.persona, command: a.command, workspaceRoot: cwd });
      // REQ-SANDBOX-086: the confining invocation is what the shell runs; every observation below
      // still shows the command as the agent submitted it.
      const r = a.command === '' ? await session.poll() : await session.run(wrapped.line, { timeoutMs: softEligible ? null : timeoutMs, signal: ctx.signal, label: a.command, ...(softEligible ? { hardMs: timeoutMs } : {}) });
      if (!r.softPaused) manager.endForeground(key, foregroundStreamId(ctx.sessionId, ctx.agentName), { exitCode: r.exitCode, finalText: r.output });
      const label = `${resetNote ? '[RESET] ' : ''}${a.command}`;
      const warnings = r.exitCode !== null && r.exitCode >= 0 ? outputWarnings(a.command, r.output, r.exitCode) : [];
      // PD-TOOLS-013 (OQ-226): a call its run cancelled is `interrupted`, checked ahead of the hard timeout and the failure
      // before completion; until 2026-10-07 it read `timeout` (live-run P2 at a68f121).
      const assigned: FailureKind | null = r.cancelled ? INTERRUPTED_FAILURE_KIND : r.timedOut ? 'timeout' : r.error && !r.softPaused ? 'execution_error' : null;
      const failureKind = relabelIfLauncherFailed(wrapped.confined, assigned, r.exitCode, r.output);
      const { outcomeKind, severity } = classifyOutcome({ failureKind, exitCode: r.exitCode, output: r.output, command: a.command }, warnings);
      let detail: string;
      // PD-TOOLS-001 narrows what "lost" means after a reset: the cwd and exported variables snapshotted after the
      // last completed command are re-applied to the fresh shell, and the detail says so, plus the boundary:
      // aliases, functions and background jobs are not restored.
      const restoreNote = restoreSentence(r.restore);
      if (failureKind === 'sandbox_unavailable') {
        detail = LAUNCHER_FAILED_DETAIL;
      } else if (r.cancelled) {
        // PD-TOOLS-013: the run cancelled the call — a pause past the tool deadline, a stop, a quit, the explicit cancel, an
        // agent's cancellation or its limit; which one, the turn's interrupted result says. No timeout is named: the call
        // did not reach its bound. What became of the session and what was restored are said as for a reset.
        const restarted = r.killStatus === 'session_reset'
          ? `the terminal session was restarted, so shell state (working directory, variables, aliases, background jobs) was lost.${restoreNote}`
          : 'restarting the terminal session failed.';
        detail = r.cancelled === 'before'
          ? `Terminal execution was cancelled by the run before the command was written, so it never ran and has no exit code; ${restarted}`
          : `Terminal execution was cancelled by the run before the command completed, so it has no exit code; its process tree was ended and ${restarted}`;
      } else if (r.timedOut) {
        // The REQ-TOOLS-099 contract stands — 124, session_reset, state lost — and the detail says both.
        detail = `The command exceeded its timeout of ${timeoutMs / 1000} seconds; the terminal session was forcibly restarted to terminate the process tree, and shell state (working directory, variables, aliases, background jobs) was lost${r.killStatus === 'reset_failed' ? ' — restarting the session failed' : ''}.${restoreNote}${r.error ? ` (${r.error})` : ''}`;
      } else if (r.softPaused) {
        // REQ-TOOLS-098: an empty capture states the elapsed no-output window. For the soft pause that is the window it
        // waited out; for a poll — which returns at once — it is what the poll measured (live-run L2): a poll that said
        // "No output for 30 seconds" after under a millisecond had the model counting thirty seconds per poll.
        detail = r.output !== ''
          ? 'The command is still running; this is the output so far. Poll again with an empty command.'
          : r.waited
            ? `No new output in ${seconds(r.waited.sinceObservedMs)} since the previous observation, and none for ${seconds(r.waited.silentMs)} in the merged terminal stream; stdout and stderr are both captured. A poll returns at once rather than waiting for output. The process may still be running. Poll by calling the tool again with an empty command, or interrupt by sending C-c with is_input=true.`
            : `No output for ${(config.noOutputWindowMs ?? 30_000) / 1000} seconds in the merged terminal stream; stdout and stderr are both captured. The process may still be running. Poll by calling the tool again with an empty command, or interrupt by sending C-c with is_input=true.`;
        // OQ-168 (ruled 2026-10-06): an interrupt reached the paused command on a host that cannot see whether it has ended,
        // and nothing was written into the session to find out, so the poll says the command may have ended and that the next
        // command reports how, ahead of the explanation above.
        // With output, "The command is still running" would say what the poll cannot know; the output's sentence drops it.
        if (r.interruptUnseen) detail = `${INTERRUPT_UNSEEN_NOTE} ${r.output !== '' ? 'This is its output since it was last observed. Poll again with an empty command.' : detail}`;
      } else if (r.replaced) {
        // OQ-144 (acceptance A9): REQ-TOOLS-103's failure before completion, and what became of the session, so the agent
        // knows the shell the description names is the one its next call runs in (REQ-TOOLS-104).
        const restarted = r.killStatus === 'session_reset' ? `the terminal session was restarted with \`${manager.backend.file}\`, the shell this tool runs commands in.` : 'restarting the terminal session failed.';
        detail = `Terminal execution failed before completion: ${r.error} (as \`exec <program>\` does), so the command never returned and has no exit code. The program was ended and ${restarted}${r.killStatus === 'session_reset' ? restoreNote : ''} Run a program without \`exec\`, or with background=true if it keeps running.`;
      } else if (r.shellEnded) {
        // OQ-144 (the shell-exit case): REQ-TOOLS-103's failure before completion, as for a replaced shell, and what became
        // of the session. A poll whose session a later call had respawned already restarts nothing (`killStatus` null).
        const restarted = r.killStatus === 'session_reset'
          ? ` The terminal session was restarted with \`${manager.backend.file}\`.${restoreNote}`
          : r.killStatus === 'reset_failed' ? ' Restarting the terminal session failed.' : ' The terminal session has been restarted since.';
        detail = r.shellEnded === 'before'
          ? `Terminal execution failed before completion: ${r.error} (a soft-paused command ahead of it ended the shell), so the command never ran and has no exit code.${restarted}`
          : `Terminal execution failed before completion: ${r.error} (as \`exit\` or a signal to the shell does), so the command never returned and has no exit code.${restarted}`;
      } else if (r.killed) {
        // REQ-SHELL-092: the window's kill is the reset a hard timeout performs (REQ-TOOLS-099), so its detail states the loss
        // as REQ-TOOLS-099 does and, beside it, what PD-TOOLS-001's restore re-applied. Until 2026-10-20 it read "Terminal
        // execution failed before completion: the command was killed from the terminal window" and nothing more, while
        // nothing had been restored either
        // (docs/archive/defects/a-kill-from-the-terminal-window-resets-the-session-without-restoring-its-state.md).
        detail = `Terminal execution failed before completion: ${r.error}${r.killed === 'during' ? ', so it has no exit status of its own' : ''}; the terminal session was forcibly restarted to terminate the process tree, and shell state (working directory, variables, aliases, background jobs) was lost${r.killStatus === 'reset_failed' ? ' — restarting the session failed' : ''}.${restoreNote}`;
      } else if (r.error) {
        detail = `Terminal execution failed before completion: ${r.error}`;
      } else {
        detail = `${resetNote ? `${resetNote} ` : ''}The command exited with code ${r.exitCode}.${warnings.length ? ` ${warnings.join(' ')}` : ''}`;
      }
      // OQ-164: the soft-paused commands reported beside this outcome — what this call waited behind, or what ended unreported.
      // Their sentences open the detail; what each wrote since it was last observed follows the detail, ahead of this
      // call's own output section, so the diagnostic block stays one line per sentence.
      // REQ-SHELL-092: the window killed a soft-paused command since the previous observation. Its own sentence, from
      // `earlier`, says so; the kill's reset follows the paused commands' sentences, stated as a hard timeout's is, with
      // PD-TOOLS-001's restore.
      const opening: string[] = [];
      let earlierOutput = '';
      if (r.earlier && r.earlier.length > 0) {
        const polled = a.command === '';
        opening.push(...r.earlier.map((e) => earlierSentence(e, polled)));
        for (const e of r.earlier) {
          if (e.output !== '') earlierOutput += `\nOutput of the soft-paused command \`${e.label}\` since it was last observed${e.truncated ? ' (truncated)' : ''}:\n${e.output}`;
        }
      }
      if (r.killedPaused) {
        const k = r.killedPaused;
        opening.push(`The kill from the terminal window forcibly restarted the terminal session to terminate the process tree, and shell state (working directory, variables, aliases, background jobs) was lost${k.reset ? '' : ' — restarting the session failed'}.${restoreSentence(k.restore)}`);
      }
      if (opening.length > 0) detail = `${opening.join(' ')} ${detail}`;
      if (r.respawned) {
        // OQ-144 (the shell-exit case): the session's shell had ended between calls, so this call respawned it before its
        // command ran, and says what that cost; `session_reinitialized` is true below.
        detail = `The session's shell had ended since the previous call, so this command ran in a fresh shell.${restoreSentence(r.respawned)} ${detail}`;
      }
      const diag = diagnosticBlock({
        backend: BACKEND_NAME, command: a.command, detail, exit_code: r.exitCode, failure_kind: failureKind, kill_status: r.killStatus, outcome_kind: outcomeKind, outcome_severity: severity,
        output_truncated: r.truncated ? true : null, session_reinitialized: r.sessionReinitialized, timeout: r.timedOut, timeout_seconds: timeoutMs / 1000, warnings, working_directory: cwd,
        error_class: failureKind === 'sandbox_unavailable' ? SANDBOX_ERROR_CLASS : r.cancelled ? INTERRUPTED_ERROR_CLASS : r.timedOut ? 'TimeoutError' : r.error ? 'ExecutionError' : null,
      });
      // PD-TOOLS-013: the one kind whose severity (`warning`) does not say it failed — the call did not complete, so it is an
      // error result, and the row settles `failed`, never `ok`.
      const isError = severity === 'error' || failureKind === INTERRUPTED_FAILURE_KIND;
      return {
        text: `${detail}${earlierOutput}\n${outputSection(r.output, r.timedOut)}\n${diag}`, isError, outcomeKind, exitCode: r.exitCode, failureKind, warnings, label: `$ ${label}`,
      };
    },
  };
}

function startBackground(a: TerminalArgs, manager: TerminalManager, ctx: ToolContext, config: TerminalConfig, confinement?: ConfinementPort, attribution?: BackgroundAttribution): Observation {
  const bg = manager.backgroundFor(ctx.workspaceRoot);
  // REQ-SANDBOX-080: a background command is confined on exactly the terms its foreground
  // equivalent would be, so asking for background execution is not a way around the sandbox.
  // REQ-SANDBOX-083: on a wrap failure nothing reaches the background registry either.
  const wrapped = confine(a.command, ctx.workspaceRoot, confinement);
  if (!wrapped.ok) return wrapped.refusal;
  // The call's own timeout, else the configured `runtime.shell_background_timeout`, else the shipped default (REQ-TOOLS-108).
  // REQ-SANDBOX-086: the session is named by, and reports, the command as submitted.
  const started = bg.start(a.command, a.timeout ?? manager.backgroundTimeoutS ?? config.backgroundTimeoutS, { line: wrapped.line, confined: wrapped.confined });
  if (!started.ok) {
    const diag = diagnosticBlock({ backend: BACKEND_NAME, command: a.command, detail: started.error, error_class: 'ExecutionError', exit_code: null, failure_kind: 'execution_error', outcome_kind: 'execution_error', outcome_severity: 'error', warnings: [] });
    return errorObservation(`${started.error}\n${outputSection('', false)}\n${diag}`, { outcomeKind: 'execution_error', failureKind: 'execution_error', exitCode: null, warnings: [] });
  }
  const s = started.session;
  // PD-ORCH-005 clause 10: the session is the starting agent's, recorded at its start and at an end it reaches by itself.
  if (attribution) {
    s.owner = attribution.owner;
    attribution.onStarted?.(s);
    if (attribution.onEnded) { const onEnded = attribution.onEnded; void s.whenExited().then(() => onEnded(s)); }
  }
  // Part AL / REQ-TOOLS-107/127/128: its own `bg:<id>` stream — a pipe, so no real terminal to resize (ADR-0020 c.3),
  // send-keys through stdin, interrupt as SIGINT, kill as the session's own termination — on a Windows
  // pipe both end the tree, there being no graceful interrupt to deliver (OQ-10, ruled in R-044).
  const streamId = backgroundStreamId(s.id);
  const opened = manager.streams.begin({
    sessionId: ctx.sessionId, streamId, kind: 'background', displayName: streamDisplayName(streamId), command: a.command, cols: 80, rows: 24, workspaceRoot: ctx.workspaceRoot,
    control: { write: (bytes) => s.sendInput(bytes), interrupt: () => s.interrupt(), kill: () => s.end('killed') },
  });
  if (opened) {
    const untap = s.onOutput((chunk) => manager.streams.data(streamId, chunk));
    void s.whenExited().then(() => { untap(); manager.streams.end(streamId, { exitCode: s.exitCode, finalText: s.readAll().replace(/\s+$/, '') }); });
  }
  const diag = diagnosticBlock({ backend: BACKEND_NAME, command: a.command, detail: `Background session started: ${s.id}`, exit_code: 0, outcome_kind: 'background_running', outcome_severity: 'info', session_id: s.id, session_status: 'running', warnings: [] });
  return observation(`Background session started: ${s.id}\ncommand: ${a.command}\nsession_status="running"\n${outputSection('', false)}\n${diag}`, { outcomeKind: 'background_running', exitCode: 0, warnings: [] });
}

function sessionAction(a: TerminalArgs, bg: BackgroundManager): Promise<Observation> | Observation {
  const action = a.session_action ?? 'query';
  if (action === 'list') {
    const rows = bg.list();
    const glyph = (s: string) => (s === 'running' ? '▶' : s === 'completed' ? '✓' : '✗');
    const table = rows.length === 0 ? '(no background sessions)' : rows.map((s) => `${glyph(s.status)} ${s.id}  ${s.status.padEnd(9)}  ${s.exitCode ?? '-'}  ${s.startedAt}  ${s.command}`).join('\n');
    const entries = rows.map((s) => ({ session_id: s.id, command: s.command, status: s.status, exit_code: s.exitCode, started_at: s.startedAt }));
    const diag = diagnosticBlock({ backend: BACKEND_NAME, command: '[list]', detail: `${countNoun(rows.length, 'background session')}.`, exit_code: 0, outcome_kind: 'success', outcome_severity: 'info', sessions: entries, warnings: [] });
    return observation(`${table}\n${outputSection('', false)}\n${diag}`, { outcomeKind: 'success', exitCode: 0, warnings: [] });
  }
  if (!a.session_id) return invalid(`session_action '${action}' requires session_id.`, a);
  const s = bg.get(a.session_id);
  if (!s) return invalid(`Unknown background session: '${a.session_id}'`, a);
  const finish = (text: string, output: string) => {
    // REQ-SANDBOX-085: a background spawn returns before a launcher failure is visible, so the test
    // is made here, on the whole captured stream, at the poll or the termination that first sees it.
    // REQ-TOOLS-103 (OQ-143): a process Node could not start is an `execution_error` whose detail quotes the cause.
    const failureKind = relabelIfLauncherFailed(s.confined, s.spawnError === null ? null : 'execution_error', s.exitCode, s.readAll());
    const detail = failureKind === 'sandbox_unavailable' ? LAUNCHER_FAILED_DETAIL
      : failureKind === 'execution_error' ? `${text} Terminal execution failed before completion: the background command could not be started: ${s.spawnError ?? ''}`
        : text;
    const { outcomeKind, severity } = classifyOutcome({ failureKind, exitCode: s.exitCode, output, command: s.command, backgroundStatus: s.status }, []);
    const diag = diagnosticBlock({ backend: BACKEND_NAME, command: s.command, detail, exit_code: s.exitCode, failure_kind: failureKind, outcome_kind: outcomeKind, outcome_severity: severity, session_id: s.id, session_status: s.status, warnings: [], error_class: failureKind === 'sandbox_unavailable' ? SANDBOX_ERROR_CLASS : failureKind === 'execution_error' ? 'ExecutionError' : null });
    return observation(`${detail}\n${outputSection(output, false)}\n${diag}`, { outcomeKind, exitCode: s.exitCode, warnings: [], isError: severity === 'error', ...(failureKind === null ? {} : { failureKind }) });
  };
  switch (action) {
    case 'query': {
      const out = s.readNew();
      return finish(`Session ${s.id} is ${s.status}${s.exitCode !== null ? ` (exit ${s.exitCode})` : ''}.`, out === '' ? '(no new output since last poll)' : out);
    }
    case 'kill': {
      // REQ-TOOLS-110: a kill returns the final output whatever the session's state. Only a running session is ended, and
      // only it reads `was killed.`: one that had already ended — completed, failed, timed out, killed, or never started
      // (OQ-143) — is left as it was, and the detail says so with the status and exit code its diagnostic block reports
      // (REQ-TOOLS-109), rather than claiming an end the status denies
      // (docs/archive/defects/a-kill-of-a-background-session-that-has-already-ended-says-it-was-killed.md).
      if (s.status !== 'running') return finish(`Session ${s.id} had already ended; nothing was killed. It is ${s.status}${s.exitCode !== null ? ` (exit ${s.exitCode})` : ''}.`, s.readAll());
      return s.end('killed').then(() => finish(`Session ${s.id} was killed.`, s.readAll()));
    }
    case 'send_input': {
      const data = a.input_data ?? '';
      const ok = s.sendInput(data);
      return finish(ok ? `Sent ${Buffer.byteLength(data)} byte(s) to session ${s.id}.` : `Session ${s.id}'s input is closed; nothing was sent.`, '');
    }
    case 'send_signal': {
      const sig = a.signal ?? 'SIGTERM';
      const ok = s.signal(sig);
      return ok ? finish(`Sent ${sig} to session ${s.id}.`, '') : invalid(`${sig} could not be delivered to session ${s.id}; use kill, or SIGTERM/SIGKILL.`, a);
    }
    default:
      return invalid(`Unknown session action '${String(action)}'.`, a);
  }
}

/** The node-pty factory, loaded lazily so a host without the native module still loads the package. */
export async function nodePtyFactory(): Promise<PtyFactory> {
  const pty = await import('node-pty');
  return {
    spawn: (file, args, opts) => {
      const p = pty.spawn(file, [...args], { name: opts.name, cols: opts.cols, rows: opts.rows, cwd: opts.cwd, env: opts.env });
      return {
        pid: p.pid,
        onData: (cb) => { p.onData(cb); },
        onExit: (cb) => { p.onExit(cb); },
        write: (d) => p.write(d),
        resize: (c, r) => p.resize(c, r),
        kill: (s) => p.kill(s),
      };
    },
  };
}

export { type ToolContext };
