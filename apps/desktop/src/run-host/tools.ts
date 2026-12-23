import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { toIsoUtc, type Clocks, type WallClock } from '@rotaris/kernel';
import { presetRank, resolvePreset, restrictionsAllow, TOOL_IMPLEMENTATIONS, type ApprovalPayload, type DelegationStrategyName, type PermissionPreset, type ToolStatus } from '@rotaris/contracts';
import {
  askQuestionsTool, buildPolicy, configureTool, type ConfigurationPort, directWorkBundle, grantsOn, fetchTool, FileToolState, findShell, Gate, gitReadTool, globTool, grepTool, haetEditTool, haetReadTool, nodePtyFactory, PendingApprovals, PendingQuestions, PolicyContext, readFileTool, realPathOf,
  resolveToolSet, selectRequestedMode, switchWorkspaceTool, enterWorktreeTool, exitWorktreeTool, startSessionTool, type WorktreeMovePort, type SessionStartPort, TERMINAL_DEFAULTS, TerminalManager, terminalTool, TodoList, todoTool, withheldUnderPlanGate, writeFileTool, type BackgroundAttribution, type BackgroundSession, type ConfinementPort, type DelegateCatalogue, type GateSink, type PolicyRead, type Prerequisites, type PresenterPort, type ResolvedToolSet, type ToolExecutor, artifactListTool, artifactReadTool, artifactWriteTool, backgroundOutputTool, delegateTool, waitForTasksTool, WorkflowManager, workflowTool, type JournalEntry, type WorkflowCallKind, type WorkflowState, AdvisorUses, advisorTool, type WorkspaceSwitchPort,
} from '@rotaris/agent-tools';
import { aliasesAmong, BUILT_IN_PERSONAS, delegationTargetsFor, EMPTY_MCP_EVIDENCE, isNativeFileWritingTool, sameRef, toolRestrictionsFor, type AgentGrant, type ModeChange, type Persona, type PersonaResolver, type PortToolCall, type PortToolResult, type RoleName, type SessionWriter, type ToolPort, type ToolPortContext } from '@rotaris/engine';
import { CODE_INTELLIGENCE_MEMORY_GATE } from '@rotaris/config';
import type { ConfiguredRun, RuntimeFromConfiguration } from './configuration.js';
import { configurationForExecutionRoot, grantEvidence, type McpHost } from './mcp.js';
import { throwOnAbort } from './throw-on-abort.js';
import { writeSkillLoadMarker } from './skills.js';
import { z } from 'zod';

/**
 * The run-host root's side of the tool surface: it builds the ONE gate per session from agent-tools,
 * fills the engine's `ToolPort` with it, and fills the gate's `GateSink` with the session writer — so
 * the engine never imports agent-tools and agent-tools never imports the engine (ADR-0002's boundaries
 * stay structural). The runtime keys and the personas come from the configuration resolved at run start
 * (ADR-0036/0037, `configuration.ts`), per workspace; the entry role's direct-work bundle is the
 * pre-flight's grant or a `single` strategy (REQ-ORCH-025).
 */
const MIB = 1024 * 1024;
/**
 * PD-SESSION-004 (OQ-465, ruled 2026-11-01 under R-072; narrows REQ-SESSION-142 and REQ-MONITOR-238): the session log holds
 * at most this many bytes, and a compaction keeps the most recent `SESSION_LOG_RETAINED_BYTES` of it. Named constants beside
 * the appender, as the directive has them; no configuration key reaches either. 32 MiB is REQ-STARTUP-133's per-stream figure,
 * so the product's logs share one number.
 */
export const SESSION_LOG_MAX_BYTES = 32 * MIB;
export const SESSION_LOG_RETAINED_BYTES = 16 * MIB;

/** How a bound is written in the marker: whole MiB as the directive states it, otherwise bytes (a test's small bound). */
function boundWords(bytes: number): string {
  return bytes % MIB === 0 ? `${bytes / MIB} MiB` : `${bytes} bytes`;
}

/** The marker's own words after the log's stamp and level; the cumulative total is read back from them at the next compaction. */
const MARKER_TEXT = /^\S+ WARNING session log reached its .+? bound; (\d+) bytes dropped since the file was created\r?\n$/;

/**
 * PD-SESSION-004's marker: one line in the log's own format (`SessionLog.write`'s `<ISO-8601 UTC> <LEVEL padded to 7>
 * <message>`) at WARNING, naming the bound and the bytes dropped since the file was created.
 */
export function sessionLogMarker(at: string, maxBytes: number, dropped: number): string {
  return `${at} WARNING session log reached its ${boundWords(maxBytes)} bound; ${dropped} bytes dropped since the file was created\n`;
}

/** The file system the appender reads and rewrites through; the default is node's, a test hands another. */
export interface SessionLogFiles {
  readonly size: (file: string) => number;
  readonly read: (file: string) => Buffer;
  readonly rewrite: (file: string, content: Buffer) => void;
  readonly append: (file: string, line: string) => void;
}

const NODE_FILES: SessionLogFiles = {
  size: (file) => { try { return statSync(file).size; } catch (cause) { if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return 0; throw cause; } },
  read: (file) => readFileSync(file),
  // In place: the one file truncated and written, never a sibling or temporary file in the session's place (REQ-SESSION-002).
  rewrite: (file, content) => { writeFileSync(file, content); },
  append: (file, line) => { appendFileSync(file, line, 'utf8'); },
};

export interface FileAppenderOptions {
  /** The clock port the marker's stamp is read from. */
  readonly wall: WallClock;
  /** One line for the application log, at warning: a compaction that failed. */
  readonly warn: (message: string) => void;
  readonly maxBytes?: number;
  readonly retainedBytes?: number;
  readonly files?: SessionLogFiles;
}

/**
 * PD-SESSION-004's compaction of the log's text: the most recent `retainedBytes`, from the first line boundary within them,
 * behind one marker carrying the cumulative bytes dropped — the earlier marker's total, read back and replaced, plus what this
 * one drops. Never cuts a line: the kept text starts at a line's start.
 */
export function compactSessionLog(content: Buffer, opts: { readonly at: string; readonly maxBytes: number; readonly retainedBytes: number; readonly alsoDropped?: number }): Buffer {
  let body = content;
  let dropped = opts.alsoDropped ?? 0;
  const firstBreak = content.indexOf(0x0a);
  if (firstBreak >= 0) {
    const earlier = MARKER_TEXT.exec(content.subarray(0, firstBreak + 1).toString('utf8'));
    if (earlier) { dropped += Number(earlier[1]); body = content.subarray(firstBreak + 1); }
  }
  let start = Math.max(0, body.length - opts.retainedBytes);
  if (start > 0 && body[start - 1] !== 0x0a) {
    const next = body.indexOf(0x0a, start);
    start = next === -1 ? body.length : next + 1;
  }
  dropped += start;
  return Buffer.concat([Buffer.from(sessionLogMarker(opts.at, opts.maxBytes, dropped), 'utf8'), body.subarray(start)]);
}

/**
 * REQ-SESSION-142 under PD-SESSION-004: the session's log file, appended line by line, synchronously as before; the directory
 * is made on first write. It holds at most `maxBytes`: the appender takes the file's size from disk when it is opened (a
 * session's later runs append to the same file) and counts in memory after that, and an append that would pass the bound
 * first compacts the file in place (`compactSessionLog`). A line that still would not fit after a compaction — one longer
 * than the room the kept text leaves — is not written, and its bytes are counted in the marker that same compaction writes,
 * so no line is cut, the bound holds and the marker's total is every byte dropped since the file was created. A compaction that fails never fails the run and raises no notice: one warning goes to the application log, and
 * nothing more is appended for this run, so the file never grows past the bound.
 */
export function fileAppender(file: string, opts: FileAppenderOptions): (line: string) => void {
  const maxBytes = opts.maxBytes ?? SESSION_LOG_MAX_BYTES;
  const retainedBytes = opts.retainedBytes ?? SESSION_LOG_RETAINED_BYTES;
  const files = opts.files ?? NODE_FILES;
  let size = files.size(file);
  let made = false;
  let stopped = false;
  return (line) => {
    if (stopped) return;
    if (!made) { mkdirSync(dirname(file), { recursive: true }); made = true; }
    const bytes = Buffer.byteLength(line, 'utf8');
    if (size + bytes > maxBytes) {
      let fits: boolean;
      try {
        const content = files.read(file);
        const at = toIsoUtc(opts.wall.instant());
        let compacted = compactSessionLog(content, { at, maxBytes, retainedBytes });
        fits = compacted.length + bytes <= maxBytes;
        // The line is dropped rather than cut, so this compaction's marker counts it: the total on disk stays exact even when no
        // later compaction comes (a longer total only lengthens the marker, so the line fits no better).
        if (!fits) compacted = compactSessionLog(content, { at, maxBytes, retainedBytes, alsoDropped: bytes });
        files.rewrite(file, compacted);
        size = compacted.length;
      } catch (cause) {
        stopped = true;
        opts.warn(`session log ${file}: compacting it at its ${boundWords(maxBytes)} bound failed (${cause instanceof Error ? cause.message : String(cause)}); nothing more is written to it in this run (PD-SESSION-004)`);
        return;
      }
      if (!fits) return;
    }
    files.append(file, line);
    size += bytes;
  };
}

/**
 * ADR-0019: the run host's side of the presenter channel. It posts a present-request and awaits main's `approval.shown`.
 * Main must acknowledge within `shownBoundMs`, either by showing the dialog or, when a dialog is already open in its
 * window, with `approval.queued` (REQ-TOOLS-063: shown one at a time, the next as soon as the open one closes). A queued
 * request is then awaited without a bound, because a person's reading of the open dialog is not a presenter fault. The
 * gate's own wait ends it if it times out or is cancelled while queued, and `close` releases it.
 */
export class RunHostPresenter implements PresenterPort {
  private readonly waiters = new Map<string, { readonly settle: (r: { ok: true } | { ok: false; error: string }) => void; readonly bound: { cancel(): void } }>();
  constructor(private readonly deps: { readonly post: (payload: ApprovalPayload) => void; readonly close: (requestId: string) => void; readonly clocks: Clocks; readonly shownBoundMs: number }) {}
  present(payload: ApprovalPayload): Promise<{ ok: true } | { ok: false; error: string }> {
    return new Promise((resolve) => {
      const bound = this.deps.clocks.timers.after(this.deps.shownBoundMs as never, () => {
        this.waiters.delete(payload.request_id);
        resolve({ ok: false, error: `main did not confirm the dialog within ${this.deps.shownBoundMs} ms` });
      });
      this.waiters.set(payload.request_id, { settle: (r) => { bound.cancel(); resolve(r); }, bound });
      this.deps.post(payload);
    });
  }
  /** REQ-TOOLS-063: main queued the request behind its open dialog; the bound no longer applies. */
  queued(requestId: string): boolean {
    const w = this.waiters.get(requestId);
    if (!w) return false;
    w.bound.cancel();
    return true;
  }
  shown(requestId: string, ok: boolean, error?: string): boolean {
    const w = this.waiters.get(requestId);
    if (!w) return false;
    this.waiters.delete(requestId);
    w.settle(ok ? { ok: true } : { ok: false, error: error ?? 'the dialog could not be shown' });
    return true;
  }
  close(requestId: string): void {
    // A request closed while still queued is never shown; its waiter is released so nothing is left behind.
    const w = this.waiters.get(requestId);
    if (w) { this.waiters.delete(requestId); w.settle({ ok: false, error: 'the request was closed before it was shown' }); }
    this.deps.close(requestId);
  }
}

/** The tools joined to the entry agent's declared set where their executor exists (PD-WORKSPACE-012, PD-GIT-004, PD-ORCH-025). */
const ENTRY_JOINED_TOOLS = ['switch_workspace', 'enter_worktree', 'exit_worktree', 'start_session'] as const;

export interface ToolPortDeps {
  readonly clocks: Clocks;
  /** The runtime resolved for the workspace's current run (ADR-0037 Tier B). */
  readonly runtime: (workspaceRoot: string) => RuntimeFromConfiguration;
  /** ADR-0036: the configured personas over the built-in table, per workspace; null means the built-in table. */
  readonly personas: (workspaceRoot: string) => PersonaResolver | null;
  readonly presenter: PresenterPort;
  readonly nextSequence: () => number;
  /** Shared per workspace root: the read record and the undo stacks (REQ-TOOLS-137). NOT the fence — see `executorsFor`. */
  readonly fileStates: Map<string, FileToolState>;
  /**
   * REQ-WORKSPACE-059 (ADR-0063): the cataloged skill directories for this workspace, as additional READ
   * roots. Absent in a test or a build with no skill host, which is the same as discovering none. Read per
   * port, so a rescan governs agents constructed afterwards (REQ-WORKSPACE-069) and leaves built ones alone.
   */
  readonly skillReadRoots?: ((workspaceRoot: string) => readonly string[]) | undefined;
  /**
   * PD-CHAT-016 clause 1: the skill whose catalogued `SKILL.md` is exactly this absolute path, or null — the session's
   * catalog, read per call. Absent (a test, a build with no skill host): no read is a skill's load.
   */
  readonly skillAt?: ((path: string) => string | null) | undefined;
  /** ADR-0020: one manager for the run host; null when no shell is present (REQ-TOOLS-104) and the tool is removed. */
  readonly terminal: TerminalManager | null;
  /** ADR-0023 / REQ-SANDBOX-038: the egress policy and `tool_call_timeout`, read from the workspace's SAVED configuration at each fetch call. */
  readonly egress: (workspaceRoot: string) => () => Promise<PolicyRead>;
  /** ADR-0034 (Part S): the run host's MCP holder and the run's configuration; null means no MCP surface (tests). */
  readonly mcp?: McpHost | null | undefined;
  readonly configured?: ((workspaceRoot: string) => ConfiguredRun | null) | undefined;
  /**
   * PD-ORCH-005 clause 9: the application's quit has closed its last window and its shutdown is still to come. What an
   * agent asks of a person meanwhile — an approval or a question — waits, unshown, for the quit to withdraw it, and no
   * budget expires on it. Absent in a test that never quits.
   */
  readonly quitting?: (() => boolean) | undefined;
  /**
   * Verification only (`ROTARIS_CAPTURE_THROW_ON_ABORT`, read by `host.ts` under `__ROTARIS_SEAMS__`): the tools whose
   * executor rejects once its call's signal aborts (`throw-on-abort.ts`). Absent or empty in the product and in a test.
   */
  readonly throwOnAbort?: ReadonlySet<string> | undefined;
  /** PD-CONFIG-014 clause 6: the global configuration directory, which no file-tool write reaches. Absent in a test. */
  readonly globalConfigDir?: string | undefined;
  /**
   * PD-CONFIG-014: the `configure` tool's port for a workspace — the saved configuration read, and the one write, which
   * main relays to the workspace service. Absent (a test, a build with no main to ask): the tool has no executor and is
   * removed from every persona (REQ-TOOLS-004).
   */
  readonly configuration?: ((workspaceRoot: string) => ConfigurationPort) | undefined;
  /**
   * PD-WORKSPACE-012: the `switch_workspace` tool's port for a session of a workspace — the ask of main, which holds the
   * switch for the run's end. Absent (a test, a build with no main to ask): the tool is joined to no agent.
   */
  readonly workspaceSwitch?: ((workspaceRoot: string, sessionId: string) => WorkspaceSwitchPort) | undefined;
  /**
   * PD-GIT-004: the `enter_worktree` / `exit_worktree` port for a session of a workspace — the ask of main, which creates or
   * checks the tree and moves the session at the run's end. Absent (a test, a build with no main to ask): neither tool is joined.
   */
  readonly worktreeMove?: ((workspaceRoot: string, sessionId: string) => WorktreeMovePort) | undefined;
  /**
   * PD-ORCH-025: the `start_session` port for a session of a workspace — the ask of main, which starts the separate session.
   * Absent (a test, a build with no main to ask): the tool is joined to no agent.
   */
  readonly sessionStart?: ((workspaceRoot: string, sessionId: string) => SessionStartPort) | undefined;
}

/** REQ-TOOLS-104/106: the backend by presence alone; the PTY factory loaded once. Null when no shell exists on the host. */
export async function terminalManagerFromHost(clocks: Clocks, warn: (m: string) => void, shellCommandTimeoutS: number): Promise<TerminalManager | null> {
  const backend = findShell();
  if (!backend) return null;
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string'));
  return new TerminalManager({ factory: await nodePtyFactory(), backend, clocks, config: { ...TERMINAL_DEFAULTS, commandTimeoutS: shellCommandTimeoutS }, env, warn });
}

/**
 * The sink the gate writes through: every unit lands in the session writer's transactions — until `close`.
 *
 * REQ-SESSION-094: the writer outlives the run (a continue in this process writes through the same one), so a call the
 * stop's grace detached, returning after its run ended, would write its settle, `tool.finish` and issues into the
 * finished session, or into a later run of it. `close` settles each call still open, as failed with the engine's
 * statement, before the run's terminal pair, and drops every write after it. The repair of
 * `a-detached-call-still-writes-through-its-tool-gate.md`.
 */
function writerSink(writer: SessionWriter, sessionId: string, clocks: Clocks, warn: (m: string) => void): { readonly sink: GateSink; readonly close: (cutOff: string) => void; readonly closed: () => boolean } {
  let closed = false;
  const open = new Map<number, { readonly call: Parameters<GateSink['toolOpen']>[0]; readonly started: number }>();
  const sink: GateSink = {
    decision: (e) => { if (closed) return null; const r = writer.recordDecision({ timestamp: toIsoUtc(clocks.wall.instant()), session_id: sessionId, ...e }); return r.ok ? r.value : null; },
    approvalRequested: (p) => { if (!closed) writer.recordEvent('approval.requested', p); },
    pendingChanged: (pending) => { if (!closed) writer.save(writer.currentStatus, { pending_approvals: JSON.stringify(pending) }); },
    issue: (i) => { if (!closed) writer.recordIssue(i); },
    timeline: (name, actor, message, metadata) => { if (!closed) writer.appendTimeline(name, actor, message, metadata); },
    toolOpen: (o) => {
      if (closed) return null;
      const r = writer.openToolCall(o);
      if (!r.ok) return null;
      open.set(r.value, { call: o, started: clocks.monotonic.now() });
      return r.value;
    },
    toolSettle: (ordinal, o, s) => { if (closed) return; open.delete(ordinal); writer.settleToolCall(ordinal, o, s); },
    warn,
  };
  const close = (cutOff: string): void => {
    if (closed) return;
    closed = true;
    for (const [ordinal, { call, started }] of open) writer.settleToolCall(ordinal, call, { status: 'failed', elapsed_ms: clocks.monotonic.now() - started, is_error: true, result: cutOff });
    open.clear();
  };
  return { sink, close, closed: () => closed };
}

/** PD-CHAT-016 clause 1: the file tools whose successful read of a `SKILL.md` loads the skill. A shell command does not. */
const SKILL_LOADING_READS: ReadonlySet<string> = new Set(['read_file', 'haet_read']);

/**
 * PD-CHAT-016 — the agent's own load of a skill: a `read_file` or `haet_read` call that settled `ok` on exactly a
 * catalogued `SKILL.md` writes one skill-load marker, once per skill for this port's agent (clause 2: a port is one
 * agent's for one run, so the set is that agent's in that run). A failed read, any other file and a call settled after
 * the run closed its sink mark nothing. The tool's path is relative to the root the fence resolves it against.
 */
function skillLoadMarking(
  ctx: Pick<ToolPortContext, 'writer' | 'persona'>,
  root: string,
  skillAt: ((path: string) => string | null) | undefined,
  closed: () => boolean,
): (o: Parameters<GateSink['toolSettle']>[1], s: Parameters<GateSink['toolSettle']>[2]) => void {
  const marked = new Set<string>();
  return (o, s) => {
    if (skillAt === undefined || closed() || s.status !== 'ok' || s.is_error || !SKILL_LOADING_READS.has(o.tool_name)) return;
    const raw = o.args['path'] ?? o.args['file_path'];
    if (typeof raw !== 'string' || raw.trim() === '') return;
    const skill = skillAt(isAbsolute(raw) ? raw : resolve(root, raw));
    if (skill === null) return;
    const key = `${o.agent_name}\u0000${skill}`;
    if (marked.has(key)) return;
    if (writeSkillLoadMarker(ctx.writer, skill, { kind: 'agent', agent: o.agent_name }, ctx.persona)) marked.add(key);
  };
}

/**
 * PD-ORCH-005 clause 10: each background session an agent starts is that agent's (its task id), recorded when it
 * starts and when it ends by itself — its own exit, its timeout, or the agent's kill. An end a rest records first is
 * kept: the record takes one end.
 */
function backgroundAttribution(writer: SessionWriter, sessionId: string, taskId: string): BackgroundAttribution {
  const record = (s: BackgroundSession): void => { writer.recordAgentTerminal({ terminal_id: s.id, task_id: taskId, command: s.command, started_at: s.startedAt, state: s.status, exit_code: s.exitCode, output_tail: s.tail() }); };
  return { owner: { sessionId, taskId }, onStarted: record, onEnded: record };
}

const NO_NAMES: ReadonlySet<string> = new Set();

/** The executors this build registers (decision 3 of the plan, plus `fetch` since Part N); the registry removes any other declared name (REQ-TOOLS-004). */
function executorsFor(root: string, deps: ToolPortDeps, runtime: RuntimeFromConfiguration, todoExecutor: ToolExecutor, attribution?: BackgroundAttribution, baseRoot?: string): Map<string, ToolExecutor> {
  /*
   * REQ-CONFIG-468 and REQ-WORKSPACE-059: the additional read-only roots and the cataloged skill directories
   * reach the fence, which is built PER PORT from this run's configuration.
   *
   * The falsified reason, kept beside its replacement (ADR-0063's first execution, 2026-09-14): this line
   * read "the file-tool state is per workspace root and keeps the first fence it saw", which was true and
   * was read as a property of the read record. It was also `runtime.additional_read_only_roots` ceasing to
   * take effect after the first run in this process — `grep` and `glob` took the fresh fence while
   * `read_file`, `write_file` and the two `haet` tools took the stale one, so two tools in one bundle
   * disagreed about where the boundary was. The state now holds only what REQ-TOOLS-132/137 say it holds
   * (the read record and the undo stacks, shared across runs in a workspace) and the fence travels with the
   * tool. Invisible until now because the key's default is empty; the first value that differs is the skill
   * directories, which a rescan changes and which REQ-WORKSPACE-069 requires to govern agents built after it.
   */
  // PD-CONFIG-014 clause 6: the global configuration directory is a protected write root whatever the opt-out says.
  const fence = { workspaceRoot: root, allowOutsideWorkspace: runtime.allowOutsideWorkspace, additionalReadOnlyRoots: [...runtime.additionalReadOnlyRoots, ...(deps.skillReadRoots?.(root) ?? [])], protectedWriteRoots: deps.globalConfigDir === undefined ? [] : [deps.globalConfigDir] };
  let state = deps.fileStates.get(root);
  if (!state) { state = new FileToolState(); deps.fileStates.set(root, state); }
  /*
   * REQ-MCP-116 makes the generated manifest the only place a runtime tool name is written, and this is
   * where the two are READ. The gate is the ordered pair [listing, reading]. They are handed to
   * `read_file` because its refusal for a `memory:` path names them: an agent that reached for a memory
   * through the wrong tool is told the right one, instead of a parent listing for a namespace that has
   * no parent. `packages/agent-tools` cannot import this manifest itself and must not restate it.
   */
  const memoryTools = { list: CODE_INTELLIGENCE_MEMORY_GATE[0], read: CODE_INTELLIGENCE_MEMORY_GATE[1] };
  const list: ToolExecutor[] = [
    readFileTool(state, fence, memoryTools), writeFileTool(state, fence), haetReadTool(state, fence),
    haetEditTool(state, fence, 'haet_edit'), haetEditTool(state, fence, 'haet'),
    grepTool(fence), globTool(fence), gitReadTool(root), todoExecutor,
    // ADR-0023: the policy is read per call from the saved files (REQ-SANDBOX-038); the gate resolved any `ask` before execution (REQ-TOOLS-091).
    fetchTool({ policy: deps.egress(root), timers: deps.clocks.timers }),
  ];
  // PD-CONFIG-014: the configuration lives in the BASE workspace's `.rotaris/`, so the port is the base root's, never a worktree's.
  if (deps.configuration && baseRoot !== undefined) list.push(configureTool(deps.configuration(baseRoot)));
  /*
   * ADR-0022's terminal enforcement point. REQ-SANDBOX-093: the specification is resolved AFRESH for
   * each call, from the issuing run's configuration and the conversation's actual working directory,
   * worktree-aware — which is why the port is a function of the execution root the call presents
   * rather than a value fixed when the port was built. REQ-SANDBOX-096: the commands of each live
   * run follow the setting in force when THAT run began, which this per-run closure gives.
   * REQ-SANDBOX-088: mode `off` returns null, so the shell receives exactly what was submitted.
   * REQ-SANDBOX-123: verification checks and probes come through this same point, unmodified.
   */
  const confinement: ConfinementPort = {
    resolve: (executionRoot) => {
      const c = runtime.confinement;
      if (c.mode === 'off') return null;
      return { spec: { mode: c.mode, executionRoot, writableRoots: c.writableRoots, allowNetwork: c.allowNetwork }, verdict: c.verdict ?? { available: false, backend: 'unavailable', reason: '', remediation: '' } };
    },
  };
  if (deps.terminal) list.push(terminalTool(deps.terminal, { ...TERMINAL_DEFAULTS, commandTimeoutS: runtime.shellCommandTimeoutS }, confinement, attribution));
  // The seam wraps here, before the map is keyed, so PD-TOOLS-004's `publicTool` identity test still meets the one object.
  const seam = deps.throwOnAbort ?? NO_NAMES;
  return new Map(list.map((e) => [e.name, throwOnAbort(seam, e)]));
}

/**
 * Which port is the ENTRY role's — the one the pre-flight's grant and the `single` override reach (REQ-ORCH-016/025).
 * The falsified reason, kept beside its replacement (Part N's first execution, 2026-09-05): this read
 * `ctx.parentId === undefined || ctx.parentId === 'root'`, written against the root conversation id as it was before
 * Part B renamed it to `root:<iteration>` (run.ts, `6de7506`) — so from the day the configuration load wired this
 * port (`6f2880d`) the direct-work grant by intent never reached the entry role; `fetch` was the first tool that
 * could only arrive through the bundle, and the fetch proof's first launch found the orchestrator still
 * coordinator-only under `explicit_trivial`. The entry is the port at depth 0 — the run asks for it with depth 0
 * and every child with its parent's depth plus one (`ledger.ts`) — with the id spellings kept for a caller that
 * carries no depth.
 */
/**
 * What a tool looks like to the model: ADR-0034 gives an MCP tool its server's own input schema, and everything
 * else is the zod schema's JSON form.
 *
 * `io: 'input'` is the schema of a call about to be MADE. Zod's default is `'output'`, under which a field with a
 * `.default()` is emitted as **required** — `todo`'s `tasks` was advertised as required inside every phase while
 * the parser accepted it omitted, so the product advertised a contract it did not enforce, in the one place a
 * batch call is built. Exported so that shape can be asserted; the closure it replaced could not be.
 */
export function toolSpec(e: ToolExecutor): { name: string; description: string; parameters: Record<string, unknown> } {
  return { name: e.name, description: e.description, parameters: (e.parameters ? { ...e.parameters } : z.toJSONSchema(e.schema, { io: 'input' })) };
}

export function isEntryPort(ctx: Pick<ToolPortContext, 'parentId' | 'depth'>): boolean {
  if (ctx.depth !== undefined) return ctx.depth === 0;
  return ctx.parentId === undefined || /^root(:\d+)?$/.test(ctx.parentId);
}

const DELEGATION_TOOLS: readonly string[] = ['delegate', 'background_output', 'wait_for_tasks'];

/**
 * REQ-TOOLS-006 / REQ-TOOLS-004: an agent's declared tools to its granted native set — `coordinator_only` (where the agent
 * coordinates), `read_only`, the `tool_restrictions` lists its own persona's map and the delegating persona's map give its
 * name (OQ-145), and the prerequisites this run meets. ONE function, which an agent's own port applies to itself and the
 * delegation catalogue applies to every persona a child could be (PD-TOOLS-006 revision 4, OQ-216), so the description
 * `delegate` carries cannot drift from the grant a child receives. `declared` is the planning-narrowed or direct-work set
 * where the port has one, else the persona's own tools.
 */
export function resolveAgentGrant(persona: Persona, opts: { name?: string; declared?: readonly string[]; parentPersona: Persona | null; coordinating: boolean; prerequisites: Prerequisites; isEntry: boolean }): ResolvedToolSet {
  // OQ-212 (R-072): `can_publish_artifacts` is the persona's own (REQ-CONFIG-106), so the catalogue applies each persona's flag
  // and not the caller's; the store's presence stays the caller's run's.
  const prerequisites: Prerequisites = { ...opts.prerequisites, canPublishArtifacts: opts.prerequisites.artifactStore && persona.canPublishArtifacts };
  return resolveToolSet({ name: opts.name ?? persona.name, tools: opts.declared ?? persona.tools, coordinatorOnly: persona.coordinatorOnly && opts.coordinating, readOnly: persona.readOnly, toolRestrictions: toolRestrictionsFor(persona, opts.parentPersona) }, {}, prerequisites, opts.isEntry);
}

/**
 * PD-TOOLS-006 revision 4 (OQ-216): the catalogue `delegate`'s description states for one calling agent — every persona of
 * the catalogue (the configured resolver's known roles, or the built-in table where none resolved), each with the native
 * tools a child of `caller` would be granted (`resolveAgentGrant`, a child's terms: not the entry, coordinating, under the
 * caller's map), and each alias whose target exists, with that target. The plan gate is not applied: the description states
 * the grant that holds once execution is released, and REQ-ORCH-153's refusal covers a held run.
 */
export function delegateCatalogue(resolver: PersonaResolver | null, caller: Persona, prerequisites: Prerequisites): DelegateCatalogue {
  /*
   * OQ-228 and OQ-229 (ruled 2026-10-07 under R-072): the caller's delegation targets — never a persona the product runs itself,
   * and only those its `delegates_to` names when it names any — the one list admission accepts. It was `resolver.knownRoles()`
   * (every `personas:` key) or the whole built-in table, so every coordinator was offered `intent-classifier` and `gatekeeper`
   * (finding P5 at a68f121).
   */
  const names = delegationTargetsFor(resolver, caller);
  const personaOf = (name: string): Persona | null => (resolver ? resolver.resolve(name)?.persona ?? null : BUILT_IN_PERSONAS[name as RoleName] ?? null);
  const personas: { name: string; tools: readonly string[] }[] = [];
  for (const name of names) {
    const p = personaOf(name);
    if (p) personas.push({ name, tools: resolveAgentGrant(p, { parentPersona: caller, coordinating: true, prerequisites, isEntry: false }).tools });
  }
  const aliases = aliasesAmong(resolver, names);
  return { personas, aliases, ...(caller.delegatesTo !== undefined && caller.delegatesTo.length > 0 ? { narrowedBy: caller.delegatesTo } : {}) };
}

/**
 * PD-TOOLS-006 revision 6 (OQ-220) with REQ-ORCH-028: the prerequisites a child's grant is read under when the run asks
 * whether a delegation is an implementation delegation — every executor the build registers, a delegation runtime, a
 * terminal backend and a store. They decide nothing for the writing facet but `git_commit`, which has no executor and so
 * is never granted, as the child's own port would find.
 */
const IMPLEMENTATION_PREREQUISITES: Prerequisites = {
  delegationRuntime: true, userPromptChannel: true, artifactStore: true, canPublishArtifacts: true, terminalBackend: true,
  executors: new Set(Object.entries(TOOL_IMPLEMENTATIONS).filter(([, executor]) => executor !== null).map(([name]) => name)),
};

/**
 * PD-TOOLS-006 revision 6 (OQ-220) with REQ-ORCH-028: whether a child of `parentPersona` as `persona` holds an implementation
 * delegation — "one whose target role holds a tool the public tool-name registry declares as writing workspace files". The
 * grant is `resolveAgentGrant`'s, on the terms `delegateCatalogue` states each persona's facets on, so `delegate`'s
 * description and the run's todo-item refusal never disagree about a persona. The engine holds no copy of the
 * declarations (ADR-0002), so the host injects this (`SessionsDeps.implementationRole`).
 */
export function implementationRole(persona: Persona, parentPersona: Persona | undefined): boolean {
  return resolveAgentGrant(persona, { parentPersona: parentPersona ?? null, coordinating: true, prerequisites: IMPLEMENTATION_PREREQUISITES, isEntry: false }).tools.some((t) => grantsOn(t, 'writesWorkspaceFiles'));
}

/**
 * Whether an agent of `persona`, started by `parentPersona` or as the entry, can be granted a tool that starts another agent under
 * `strategy`: the same declared set and the same resolution its port applies below, before the depth limit. The strategy is the
 * configured one, so `intelligent` counts as whichever of its choices grants most, and the entry role as granted direct work.
 */
export function canStartAgents(persona: Persona, parentPersona: Persona | null, strategy: DelegationStrategyName, isEntry: boolean): boolean {
  if (strategy === 'single') return false;
  const workflow = strategy === 'lead' || strategy === 'intelligent' ? ['workflow'] : [];
  const declared = [...persona.tools, ...(isEntry ? directWorkBundle() : []), ...workflow];
  const prerequisites = { ...IMPLEMENTATION_PREREQUISITES, executors: new Set(['delegate', ...workflow]) };
  return resolveAgentGrant(persona, { declared, parentPersona, coordinating: true, prerequisites, isEntry }).tools.length > 0;
}

export function createToolPort(ctx: ToolPortContext, deps: ToolPortDeps): ToolPort {
  // REQ-GIT-019/022: the fence, the policy's root and the terminal's cwd are the EFFECTIVE root (the worktree of an
  // isolated run); the runtime and the personas are the BASE workspace's configuration.
  const root = realPathOf(ctx.effectiveRoot ?? ctx.workspaceRoot);
  const runtime = deps.runtime(ctx.workspaceRoot);
  const todo = new TodoList(ctx.readTodo?.());
  /*
   * PD-TOOLS-008 revision 2 (OQ-249): the items this agent's non-terminal children hold are outside REQ-TOOLS-145's count, read
   * through the run at each call; the hint to leave delegated items PENDING is given to an agent whose resolved set holds
   * `delegate`, known once the one resolution below has run (`callable`). Since revision 3 (OQ-255) the items any child of this
   * agent serves, ended ones included, are read the same way: a served item no running child holds is closed by a `replace`.
   */
  let holdsDelegate = false;
  const rawTodo = todoTool(todo, { held: () => ctx.heldTodoItems?.() ?? new Set<string>(), served: () => ctx.servedTodoItems?.() ?? new Set<string>(), delegates: () => holdsDelegate }) as ToolExecutor;
  const watchedTodo: ToolExecutor = {
    ...rawTodo,
    execute: async (args, toolContext) => {
      const before = JSON.stringify(todo.toDocument());
      const result = await rawTodo.execute(args, toolContext);
      if (JSON.stringify(todo.toDocument()) !== before) ctx.writeTodo?.(todo.toDocument());
      return result;
    },
  };
  /*
   * PD-TOOLS-006 revision 7 (OQ-249, ruled 2026-10-07 under R-072): an admitted delegation's item — named, inherited or kept on a
   * follow-up — is marked IN_PROGRESS in THIS port's own plan when it is PENDING, on the same `TodoList` the `todo` tool holds, so
   * a later `todo` call in the turn keeps the mark, and the plan is persisted as any `todo` write is. The child is non-terminal
   * from its admission, so the item is held and outside REQ-TOOLS-145's count (PD-TOOLS-008 revision 2). A COMPLETED, ABANDONED
   * or IN_PROGRESS item, and an id this plan does not hold, are left as they are.
   */
  const markDelegatedItem = (item: string): { sentence: string; state: string } | null => {
    const found = todo.findTask(item);
    if (found === undefined || found.task.state !== 'PENDING') return null;
    found.task.state = 'IN_PROGRESS';
    ctx.writeTodo?.(todo.toDocument());
    return { sentence: `Todo item ${found.task.name} (${found.task.id}) is now IN_PROGRESS.`, state: todo.render() };
  };
  // Part AL — REQ-TOOLS-108 / REQ-CONFIG-116: the registered `runtime.shell_max_background_sessions` and
  // `runtime.shell_background_timeout` reach the terminal manager from the run's loaded configuration, per port
  // creation, instead of `TERMINAL_DEFAULTS` (20 / 3600). The loader had validated both since Part I and nothing read
  // them (ADR-0021's note, defect fifty-two). The key had a minimum of 1 and no stated maximum until OQ-55 closed on
  // 2026-09-11: REQ-CONFIG-116 gives it a range of 1–64, which the loader enforces, and ADR-0021's obligation 2 is
  // discharged with it.
  const shellLimits = deps.configured?.(ctx.workspaceRoot)?.cfg.runtime;
  if (deps.terminal && shellLimits) deps.terminal.setBackgroundLimits({ maxSessions: shellLimits.shell_max_background_sessions, timeoutS: shellLimits.shell_background_timeout });
  const executors = executorsFor(root, deps, runtime, watchedTodo, ctx.parentId === undefined ? undefined : backgroundAttribution(ctx.writer, ctx.sessionId, ctx.parentId), ctx.workspaceRoot);
  // ADR-0036: the configured persona over the built-in table; the built-in table alone when no configuration resolved.
  const resolver = deps.personas(ctx.workspaceRoot);
  const persona = resolver?.resolve(ctx.persona)?.persona ?? BUILT_IN_PERSONAS[ctx.persona as RoleName] ?? BUILT_IN_PERSONAS.orchestrator;
  /*
   * REQ-TOOLS-006 (4) with REQ-CONFIG-103, under OQ-145's reading, confirmed 2026-10-06 by R-071: the allowed-tool lists binding this agent — the entry
   * its own persona's `tool_restrictions` gives its name, and the entry the delegating persona's map gives it. The reason
   * no restriction ever narrowed a grant, kept beside its replacement (acceptance finding A4, R-067): this call passed the
   * persona's name, tools, `coordinator_only` and `read_only`, and never its map.
   */
  const parentAgentPersona = ctx.parentPersona === undefined ? null : resolver?.resolve(ctx.parentPersona)?.persona ?? BUILT_IN_PERSONAS[ctx.parentPersona as RoleName] ?? null;
  const restrictions = toolRestrictionsFor(persona, parentAgentPersona);
  const isEntry = isEntryPort(ctx);
  // REQ-ORCH-025: `single` grants the entry role the direct-work bundle and withholds delegate from every role.
  const single = runtime.runOverride === 'single';
  // REQ-ORCH-016/018: the pre-flight's grant reaches the entry role only; the bundle is resolved by facet against the registry.
  // PD-ORCH-019 clause 1: `lead` grants the entry role the same bundle and withholds nothing; it runs no pre-flight, so no grant arrives.
  const lead = runtime.runOverride === 'lead';
  const directWork = isEntry && (single || lead || ctx.grant === 'direct-work');
  /*
   * PD-ORCH-019 clause 4: under `lead` an agent at the depth limit holds no spawning tool. The ledger refuses a child
   * deeper than `runtime.max_depth` on every run (`ledger.ts`); here the tool is withheld instead, so the agent is never
   * offered a call the run would refuse. The entry is depth 0 and a child its parent's depth plus one, so an agent may
   * spawn while its own depth is below the limit. A port that carries no depth is not narrowed.
   */
  const atDepthLimit = lead && ctx.depth !== undefined && runtime.childBudget !== undefined && ctx.depth >= runtime.childBudget.maxDepth;
  // PD-ORCH-019 clause 5: every agent of a `lead` run that may spawn holds the workflow tool, whatever its persona declares.
  const workflowGranted = lead && !atDepthLimit && ctx.delegation !== undefined;
  const bundled = directWork ? [...new Set([...persona.tools, ...directWorkBundle()])] : persona.tools;
  const granted = workflowGranted && !bundled.includes('workflow') ? [...bundled, 'workflow'] : bundled;
  /*
   * REQ-ORCH-153 (ADR-0062), enforcement point 1 of three: the planning grants applied to the DECLARED set, so
   * one resolution still feeds both the model's listing and the callable map (REQ-TOOLS-010) — a held run is
   * offered exactly the tools it may call, rather than being shown a tool the gate would then refuse. The `single`
   * override is narrowed here on the same terms as every other role: the requirement grants it the direct-work
   * bundle above and then narrows that bundle, which is why the narrowing comes after the union and not instead
   * of it. This point only REMOVES; the dispatch check in the gate is what makes the withholding authoritative.
   */
  const planGateHeld = ctx.planGateHeld ?? (() => false);
  // PD-ORCH-019: a workflow is a way to do the work, so a held run is not offered it; its own declaration names no facet.
  const declared = planGateHeld() ? granted.filter((t) => !withheldUnderPlanGate(t) && t !== 'workflow') : granted;
  /*
   * REQ-ORCH-153: the names this point and the MCP one below REMOVE because the gate is held. The gate reads it to
   * tell a withheld tool apart from a name that is no tool at all — the public names it can check against the
   * registry itself, but an MCP or plugin name exists only here. Filled as the surface resolves, read live.
   */
  const withheldAtPlanGate = new Set<string>(planGateHeld() ? granted.filter((t) => withheldUnderPlanGate(t)) : []);
  const delegationAvailable = ctx.delegation !== undefined && !single && !atDepthLimit;
  // Read by the workflow store before `writes` exists (the manager is built first): true once the run's end closed this port.
  let portClosed: () => boolean = () => false;
  // PD-ORCH-019 clause 9: this port's workflow manager, where it holds one, for the session record and the row's Stop.
  let workflows: WorkflowManager | null = null;
  // Bound once the gate exists (below): a workflow script's tool calls go through it.
  let workflowGate: () => Gate = () => { throw new Error('the gate is not built yet'); };
  // Part Y (REQ-LIBRARY-099/100/101): the three artifact executors over the engine's port, bound to THIS agent.
  const artifacts = ctx.artifacts;
  if (artifacts) {
    executors.set('artifact_write', artifactWriteTool(artifacts));
    executors.set('artifact_read', artifactReadTool(artifacts));
    executors.set('artifact_list', artifactListTool(artifacts));
  }
  /*
   * Part AC (REQ-TOOLS-157/158, REQ-CHAT-092..097): the user-prompt channel. ONE registry per port, and a port IS a
   * conversation, which is what makes REQ-CHAT-094's "one pending prompt per conversation" structural rather than a
   * check. The publication is `writer.save`: it commits and hands the projection owner a `save`, which republishes
   * the whole-session update reading `pendingQuestions` from this registry — REQ-CHAT-097's "published to the
   * surface", with no timer anywhere in the path. `attended` is the frontend's presence (REQ-TOOLS-053): a run with
   * no window to paint the prompt cannot show it, so the prompt is discarded and the call sees `cancelled`
   * (REQ-CHAT-094). The budget is REQ-TOOLS-178's shared `runtime.approval_timeout_seconds`, whose 300 s default is
   * REQ-CHAT-093's figure and whose 0 means no limit.
   */
  const quitting = (): boolean => deps.quitting?.() === true;
  const questions = new PendingQuestions(deps.clocks.timers, { held: quitting });
  const conversationId = ctx.parentId ?? 'root';
  /*
   * PD-ORCH-005 clause 9 after a crash, and REQ-SESSION-031: the session's whole list of pending prompts — the run's, every
   * port's, so two agents asking at once do not overwrite each other (the overwrite `pending_approvals` suffered until 2026-10-14,
   * docs/archive/defects/pending-approvals-holds-one-agents-list-when-two-agents-wait-on-approvals.md) — mirrored to
   * `pending_questions` each time one of this port's prompts is put or ends. A crash's record withdraws what it lists; the
   * listing flags the session as awaiting input. Never read back as pending (PD-ORCH-005 revision 3). Like the approvals
   * sink, it writes nothing once the run's end has closed this port (REQ-SESSION-094): a question a stop's grace detached
   * ends into a session whose run is over (`docs/archive/defects/a-question-mirror-writes-pending-questions-after-its-port-closed.md`).
   */
  const mirrorQuestions = (): void => {
    if (writes.closed()) return;
    ctx.writer.save(ctx.writer.currentStatus, { pending_questions: JSON.stringify(ctx.pendingQuestionsOfSession?.() ?? questions.pending()) });
  };
  executors.set('ask_questions', askQuestionsTool({
    pending: questions, conversationId, agentId: ctx.agentName, timeoutMs: runtime.approvalTimeoutMs, pendingChanged: mirrorQuestions,
    publish: () => {
      // PD-ORCH-005 clause 9 with PD-CHAT-002 revision 2: a prompt put while the quit is under way is held for the quit to
      // withdraw — published to the record, never discarded as unshowable (REQ-CHAT-094's cancellation).
      if (!ctx.attended() && !quitting()) return false;
      return ctx.writer.save(ctx.writer.currentStatus).ok;
    },
  }));
  /*
   * PD-TOOLS-022: the `advisor` tool. Clause 4 offers it to every agent, so it is joined to the declared set here rather
   * than declared by each persona (a configured persona's `tools:` need not name it); the narrowing controls still bind it,
   * `tool_restrictions` among them, and `read_only` keeps it (`READ_ONLY_CLASS`). Clause 5 offers it only where the run has
   * an advisor and its model is not the agent's own — the persona's model, or the run's entry model for the entry agent and
   * for a persona that names none — so an agent already on the advisor's model is not shown a tool that would ask itself.
   * Where it is not offered nothing is joined and nothing is logged as removed: there is nothing the persona declared to
   * remove. Clause 6's count is this port's, one agent's; a continued run builds new ports and so counts afresh. The
   * conversation the advisor reads is the calling turn's, handed over with each dispatched call (`PortToolCall.conversation`).
   */
  const advisor = ctx.advisor;
  const agentModel = advisor === undefined ? undefined : isEntry ? advisor.entryModel : persona.modelRef ?? advisor.entryModel;
  let advisorUses: AdvisorUses | null = null;
  let liveConversation: PortToolCall['conversation'];
  if (advisor !== undefined && agentModel !== undefined && !sameRef(advisor.model, agentModel)) {
    const uses = new AdvisorUses(advisor.maxUses);
    advisorUses = uses;
    executors.set('advisor', advisorTool({
      maxUses: advisor.maxUses,
      consult: (question, signal) => advisor.consult({ messages: liveConversation?.() ?? [], question, agent: ctx.agentName, persona: ctx.persona }, signal),
    }, uses));
  }
  /*
   * PD-WORKSPACE-012 clause 1: `switch_workspace` is the ENTRY agent's alone, joined to its declared set as `advisor` is
   * joined to every agent's, so a configured persona's `tools:` need not name it and no child is offered it. The narrowing
   * controls still bind it (`read_only` removes it, a `tool_restrictions` list must name it), and a run held at the plan
   * gate is not offered it: leaving the workspace is not planning.
   */
  if (isEntry && deps.workspaceSwitch && !planGateHeld()) executors.set('switch_workspace', switchWorkspaceTool(deps.workspaceSwitch(ctx.workspaceRoot, ctx.sessionId), root));
  /*
   * PD-GIT-004 clause 1: `enter_worktree` and `exit_worktree` are the ENTRY agent's alone, joined as `switch_workspace` is.
   * `exit_worktree` is offered only to a run that works in a worktree (its tree is not the workspace's own folder), so
   * the agent is never offered a move it could not make. A run held at the plan gate is offered neither.
   */
  if (isEntry && deps.worktreeMove && !planGateHeld()) {
    const moves = deps.worktreeMove(ctx.workspaceRoot, ctx.sessionId);
    executors.set('enter_worktree', enterWorktreeTool(moves, root));
    if (root !== realPathOf(ctx.workspaceRoot)) executors.set('exit_worktree', exitWorktreeTool(moves));
  }
  /*
   * PD-ORCH-025 clause 1: `start_session` is the ENTRY agent's where the run is not under the `orchestrator` strategy
   * (an override stands: `single`, `lead`, `swarm`, or the one `intelligent` chose), since the orchestrator delegates
   * through its own tools. Not offered at the plan gate.
   */
  if (isEntry && deps.sessionStart && runtime.runOverride !== null && !planGateHeld()) executors.set('start_session', startSessionTool(deps.sessionStart(ctx.workspaceRoot, ctx.sessionId)));
  // ONE resolution feeds the prompt listing and the callable set (REQ-TOOLS-010).
  // `canPublishArtifacts` is the persona's `can_publish_artifacts` (REQ-CONFIG-106) where a store exists: a declared
  // `artifact_write` is handed over only while the flag is true (REQ-TOOLS-150), and is otherwise removed and recorded as
  // `artifact_publish_not_granted` (REQ-TOOLS-004). OQ-212, ruled 2026-10-07 under R-072, keeps every built-in role's flag
  // false. The reason this stood on before, falsified by REQ-CONFIG-106 and REQ-TOOLS-004 and kept here: ~~"follows the
  // store's presence: REQ-TOOLS-004 reserves `artifact_publish_not_granted` for a build that withholds publishing
  // separately, and no requirement in this part names such a grant — a persona that must not publish declares no
  // `artifact_write` (REQ-TOOLS-002). Recorded as a decision taken."~~
  // (docs/archive/defects/can-publish-artifacts-is-read-and-never-gates-artifact-write.md)
  const prerequisites: Prerequisites = {
    // Part AC: `userPromptChannel` is attendedness (REQ-TOOLS-053/069) — an unattended run has no surface to put a
    // prompt in front of, so the registry removes `ask_questions` with `user_prompt_channel_absent`. It stood at a
    // literal `false` until this part, because there was no executor for it to be true of.
    delegationRuntime: delegationAvailable, userPromptChannel: ctx.attended(), artifactStore: artifacts !== undefined, canPublishArtifacts: artifacts !== undefined && persona.canPublishArtifacts, terminalBackend: executors.has('terminal'),
    executors: new Set([...executors.keys(), ...(delegationAvailable ? DELEGATION_TOOLS : []), ...(delegationAvailable && workflowGranted ? ['workflow'] : [])]),
  };
  if (delegationAvailable && ctx.delegation) {
    const parentId = ctx.parentId ?? 'root';
    // PD-TOOLS-006 revision 4 (OQ-216): `delegate`'s description names what each persona's child of THIS agent would be
    // granted, resolved by `resolveAgentGrant` as that child's own port resolves it. A delegated child always holds a
    // delegation runtime, and a port never runs `single` where delegation is available, so `coordinating` is true.
    const catalogue = delegateCatalogue(resolver, persona, { ...prerequisites, delegationRuntime: true });
    // PD-TOOLS-006 revision 10 (OQ-334): the report-artifact sentence where this run holds a store — the prerequisite the
    // catalogue's grants are resolved under, so "publishes artifacts" and the sentence never disagree about the store.
    executors.set('delegate', delegateTool(ctx.delegation, parentId, catalogue, { markItem: markDelegatedItem, artifactStore: prerequisites.artifactStore }));
    executors.set('background_output', backgroundOutputTool(ctx.delegation, parentId));
    executors.set('wait_for_tasks', waitForTasksTool(ctx.delegation, parentId));
    /*
     * PD-ORCH-019 clauses 5 to 7: the workflow tool, one manager per port (a port is one agent). A script's `tool()` call is
     * dispatched through THIS port's gate under this agent's identity (clause 6), read when the call is made, since the gate
     * is built below. Its agents are this agent's children through the same delegation operations `delegate` uses.
     */
    if (workflowGranted) {
      const delegation = ctx.delegation;
      const manager = new WorkflowManager({
        delegation, parentId, defaultPersona: 'coding-agent', now: () => Number(deps.clocks.monotonic.now()),
        // Clause 9: each change republishes the session, which reads `workflows` from this port (as a question's does).
        onChange: () => { if (!portClosed()) ctx.writer.save(ctx.writer.currentStatus, {}); },
        // Clause 8: this agent's workflows and their journals, through the session's one writer. Nothing is written once the
        // run's end has closed this port (REQ-SESSION-094); a workflow that ends after that keeps the state last written.
        store: {
          load: () => ctx.writer.workflowsOfAgent(ctx.agentName).map(({ row, calls }) => ({
            workflow: { id: row.workflow_id, name: row.name, script: row.script, state: row.state as WorkflowState, phase: row.phase, agentsStarted: row.agents_started, agentsEnded: row.agents_ended, calls: row.calls, result: row.result, notified: row.notified === 1 },
            journal: calls.map((c) => ({ seq: c.seq, kind: c.kind as WorkflowCallKind, payload: c.payload, ...(c.task_id === null ? {} : { taskId: c.task_id }), ...(c.outcome === null ? {} : { outcome: JSON.parse(c.outcome) as NonNullable<JournalEntry['outcome']> }) })),
          })),
          save: (w) => { if (!portClosed()) ctx.writer.saveWorkflow({ agent: ctx.agentName, workflow_id: w.id, name: w.name, script: w.script, state: w.state, phase: w.phase, agents_started: w.agentsStarted, agents_ended: w.agentsEnded, calls: w.calls, result: w.result, notified: w.notified ? 1 : 0 }); },
          journal: (workflowId) => ({
            append: (e) => { if (!portClosed()) ctx.writer.recordWorkflowCall({ agent: ctx.agentName, workflow_id: workflowId, seq: e.seq, kind: e.kind, payload: e.payload, task_id: e.taskId ?? null, outcome: e.outcome === undefined ? null : JSON.stringify(e.outcome) }); },
            truncate: (seq) => { if (!portClosed()) ctx.writer.dropWorkflowCallsFrom(ctx.agentName, workflowId, seq); },
          }),
        },
        dispatchTool: async (name, args, callId, signal) => {
          const r = await workflowGate().dispatch({ callId, name, rawArgs: JSON.stringify(args), persona: ctx.persona, agentId: ctx.agentName, agentName: ctx.agentName }, signal);
          return { text: r.text, isError: r.isError, interrupted: r.interrupted === true };
        },
      });
      executors.set('workflow', workflowTool(manager));
      workflows = manager;
      // Clause 8: a workflow of this agent that an earlier process or a pause cut off is told to it once, as its next message.
      manager.announceInterrupted();
    }
  }
  // PD-TOOLS-022, PD-WORKSPACE-012, PD-GIT-004, PD-ORCH-025: the tools joined to the declared set rather than declared by a persona.
  const joined = [...(advisorUses !== null ? ['advisor'] : []), ...ENTRY_JOINED_TOOLS.filter((t) => executors.has(t))].filter((t) => !declared.includes(t));
  const declaredWithAdvisor = joined.length > 0 ? [...declared, ...joined] : declared;
  const resolved = resolveAgentGrant(persona, { name: ctx.persona, declared: declaredWithAdvisor, parentPersona: parentAgentPersona, coordinating: delegationAvailable && !directWork, prerequisites, isEntry });
  /*
   * REQ-TOOLS-006: "every removal is logged together with the persona and the control that removed it", at no level the
   * requirement names. A narrowing control's removal (the run's allow-list, `coordinator_only`, `read_only`,
   * `tool_restrictions`) is the configuration doing what it says — every coordinated run removes the orchestrator's four
   * write and command tools — so it is `info`: PD-MONITOR-002's default threshold keeps it in the application log, and the
   * session log's default `WARNING` (REQ-SESSION-142) leaves it out. Until live-run finding L14 it was a warning, four
   * per coordinated run, and the only warnings most sessions carried. A REQ-TOOLS-004 prerequisite's removal is a
   * declared tool this run cannot provide ("degrade availability") and stays a warning.
   */
  const logInfo = ctx.info ?? ctx.warn;
  for (const r of resolved.removals) (r.control === 'prerequisite' ? ctx.warn : logInfo)(`tool '${r.tool}' removed from ${ctx.persona} by ${r.control}${r.reason ? ` (${r.reason})` : ''} (REQ-TOOLS-004/006)`);
  const callable = new Map<string, ToolExecutor>();
  for (const n of resolved.tools) { const e = executors.get(n); if (e) callable.set(n, e); }
  holdsDelegate = callable.has('delegate');
  const specs = [...callable.values()].map(toolSpec);
  // REQ-MONITOR-060/061 (live-run finding K1): the native tools the one resolution kept AND that hold an executor — the
  // names the agent can call, before the MCP surface joins the callable map on `ready()` (those are shown per server).
  const nativeResolved = [...callable.keys()];

  /*
   * OQ-213 as ruled (R-072), REQ-ORCH-029's todo clause: the entry agent's gate refuses the call that would start its task's
   * second work item while it keeps no todo list of its own — only where the one resolution left it `todo`, so the list can
   * be written. Without the tool the check refuses nothing and the run says so once. The engine supplies the context's check
   * at depth 0 alone; whether the run coordinates, and whether a list is owed, are the run's to answer, read live.
   */
  const todoList = isEntry && ctx.todoList !== undefined
    ? (callable.has('todo') ? { directWork, owed: ctx.todoList.owed, started: ctx.todoList.started } : (ctx.todoList.unavailable(), undefined))
    : undefined;
  /*
   * REQ-TOOLS-048 (narrowed by PD-TOOLS-002): the requested mode is SELECTED here, at agent construction, from
   * the persona's `permission_mode` pin, the session-level override a mid-session change recorded, and
   * `runtime.permission_mode` (which is what `ctx.requestedMode` carries). The pin wins over the override unless
   * the override is at least as restrictive as it — the same direction REQ-TOOLS-074 gives a live agent. The
   * selected name IS the effective one: there is no downgrade left to re-resolve.
   */
  const pin = persona.permissionMode ?? null;
  let mode: PermissionPreset = selectRequestedMode({ pin, override: ctx.modeOverride ?? null, runtime: ctx.requestedMode });
  const policy = new PolicyContext(buildPolicy({ preset: mode, workspaceRoot: root }));
  const approvals = new PendingApprovals(deps.clocks.timers, { held: quitting });
  const writes = writerSink(ctx.writer, ctx.sessionId, deps.clocks, ctx.warn);
  portClosed = () => writes.closed();
  const markSkillLoad = skillLoadMarking(ctx, root, deps.skillAt, writes.closed);
  const toolHooks = ctx.hooks ?? null;
  workflowGate = () => gate;
  const gate: Gate = new Gate({
    sessionId: ctx.sessionId, workspaceRoot: root, policy, approvals, attended: ctx.attended, presenter: deps.presenter, quitting,
    headlessPolicy: runtime.headlessPolicy, abortHook: ctx.abortRun, approvalTimeoutMs: runtime.approvalTimeoutMs,
    executors: callable, resolvePath: (p) => { try { return realPathOf(p); } catch { return null; } },
    // PD-TOOLS-004: a name is the public tool's when the callable map holds the very executor `executorsFor` built
    // for it. An MCP tool offered under a free public name (a server's own `write_file` on a persona whose public
    // set lacks one) is a different object, and its session approval keeps REQ-TOOLS-024's exact match.
    publicTool: (name) => { const e = callable.get(name) ?? callable.get(name.toLowerCase()); return e !== undefined && executors.get(e.name) === e; },
    monotonic: deps.clocks.monotonic, wall: deps.clocks.wall, timers: deps.clocks.timers,
    // PD-ORCH-005 clause 9 / REQ-SESSION-031: the gate hands its own registry's list; the column takes the session's whole
    // list (`ctx.pendingApprovalsOfSession`, every port's), so a second agent's approval no longer overwrites the first's
    // (docs/archive/defects/pending-approvals-holds-one-agents-list-when-two-agents-wait-on-approvals.md).
    // PD-CHAT-016: a settled read of a catalogued SKILL.md is that skill's load, marked in the transcript after the call's own row.
    sink: {
      ...writes.sink,
      pendingChanged: (pending) => writes.sink.pendingChanged(ctx.pendingApprovalsOfSession?.() ?? pending),
      toolSettle: (ordinal, o, s) => { writes.sink.toolSettle(ordinal, o, s); markSkillLoad(o, s); },
    },
    nextSequence: deps.nextSequence,
    // REQ-SESSION-094: a call that returns after its run ended fires no `post_tool` hook — the run's hooks write into its
    // session, and the run has removed its own attachment (REQ-HOOKS-087).
    hooks: toolHooks ? { preTool: (c) => toolHooks.preTool(c), postTool: (c) => (writes.closed() ? Promise.resolve({ feedback: '' }) : toolHooks.postTool(c)) } : null,
    // REQ-ORCH-153, enforcement point 2: the authoritative one — refused whichever role issues the call and by
    // whatever route the tool reached it, including a name this port's narrowing never saw.
    planGateHeld,
    planGateWithheldNames: () => withheldAtPlanGate,
    // PD-TOOLS-006: the live write-scope claims, bound to this port's agent by the engine.
    ...(ctx.writeClaimFor ? { writeClaimFor: ctx.writeClaimFor } : {}),
    // OQ-213: the entry agent's todo-list check (above).
    ...(todoList ? { todoList } : {}),
    // PD-TOOLS-005: the run's away holder — the engine's one object per run, so a child's gate reads what the root's marked.
    ...(ctx.presence ? { presence: ctx.presence } : {}),
  });

  // ADR-0034 (Part S): the persona's MCP surface — demanded on `ready()`, after the discovery the run start kicked off, and
  // never at port creation (a server still starting must not block calls to connected ones, REQ-MCP-066/067). ONE
  // resolution: the executors, the model's listing and the prompt section come from the same surface (REQ-TOOLS-010,
  // REQ-MCP-062). ADR-0016's fail-closed reading for a tool outside the registry, first executed: no facet is declared,
  // so a rule that WITHHOLDS on a facet sees all three declared — under the `restricted` preset (a read-only preset:
  // its default decision is deny) and for a persona marked `read_only` the MCP tools are withheld from the surface
  // altogether; under `ask` the gate's default decision asks; under `autonomous` it allows — nothing here special-cases
  // the gate, which decides every dispatch as for any tool.
  const run = deps.configured?.(ctx.workspaceRoot) ?? null;
  /*
   * REQ-MCP-034's isolated-run clause: a run in an isolated working tree launches its servers against that tree's root. The
   * configuration is LOOKED UP by the anchoring workspace (it is loaded there) and handed on as the execution root's view;
   * discovery and the surface are memoised per that root, so a base-tree run's memo is never reused for a worktree. The
   * executors take the execution root too: their only use of it is REQ-MCP-070's `lsp_init` root, which names the tree
   * since `PD-MCP-002` (OQ-194, ruled 2026-10-06). The reading it replaces, kept beside it: "The executors keep
   * `ctx.workspaceRoot`: their only use of it is REQ-MCP-070's `lsp_init` root, which names the workspace root (OQ-194's
   * literal reading)." Until 2026-10-03 all three calls read the loaded configuration and the anchoring root.
   */
  const mcpRoot = ctx.effectiveRoot ?? ctx.workspaceRoot;
  const withhold = mode === 'restricted' || persona.readOnly;
  let mcpSection = '';
  /*
   * REQ-MCP-065 with REQ-TOOLS-006: the grant this port puts in force, set once `ready()` has resolved its surface — the
   * native tools the one resolution kept and, per carried server, the tools that joined the callable map. A child's row
   * records it (`ChildLedger.recordGrant`); the persona's declared set was recorded at spawn until 2026-10-01.
   */
  let grant: AgentGrant | null = null;
  let readiness: Promise<void> | null = null;
  const ready = (): Promise<void> => {
    if (readiness) return readiness;
    readiness = (async () => {
      if (!deps.mcp || !run) { grant = { tools: nativeResolved, mcp: EMPTY_MCP_EVIDENCE }; return; }
      const mcp = deps.mcp;
      const cfg = configurationForExecutionRoot(run.cfg, mcpRoot);
      await mcp.prepare(cfg, mcpRoot);
      const session = { sessionId: ctx.sessionId, writer: ctx.writer };
      const offered = mcp.surfaceFor(cfg, mcpRoot, ctx.persona, session, new Set(callable.keys()));
      if (withhold) {
        if (offered.active.some((s) => s.tools.length > 0)) ctx.warn(`mcp: ${ctx.persona}'s MCP tools are withheld under ${mode === 'restricted' ? "the 'restricted' preset" : 'read_only'} (ADR-0016: a tool outside the registry declares no facet, so a withholding rule withholds it)`);
        mcpSection = mcp.section({ ...offered, active: offered.active.map((s) => ({ ...s, tools: [] })) });
        // Every carried server is listed with its fate, and none grants a tool (REQ-MCP-114).
        grant = { tools: nativeResolved, mcp: grantEvidence(offered, () => false) };
        return;
      }
      // REQ-TOOLS-006 (4), OQ-145: an allowed-tool list is closed — a server's tool it does not name is withheld, as a
      // withholding rule withholds a tool outside the registry (ADR-0016), and logged with the control like a native one.
      // It is taken off the SURFACE, so the executors and the prompt section both come from what is left and a printed
      // name stays callable (REQ-MCP-062) — until 2026-09-29 it was skipped only in the executor loop, and the section
      // still printed it.
      const surface = {
        ...offered,
        active: offered.active.map((s) => ({
          ...s,
          tools: s.tools.filter((t) => {
            if (restrictionsAllow(restrictions, t.callable)) return true;
            logInfo(`tool '${t.callable}' removed from ${ctx.persona} by tool_restrictions (REQ-TOOLS-004/006)`);
            return false;
          }),
        })),
      };
      const remove = (name: string) => { callable.delete(name); };
      const joined = new Set<string>();
      for (const e of mcp.executorsFor({ cfg, workspaceRoot: mcpRoot, role: ctx.persona, surface, ctx: session, remove, log: (m) => ctx.warn(m) })) {
        // REQ-ORCH-153: an MCP tool carries no declaration, so the fail-closed predicate withholds it while the
        // gate is held (ADR-0016's reading, the same one `restricted` and `read_only` already take above). The
        // gate's dispatch check would refuse it anyway; removing it here keeps the listing honest. Every executor
        // this loop sees is a server's, and the predicate is told so: asked about the NAME alone it let a server's
        // tool offered under a public read-only name (`read_file`, on a persona whose public set lacks one) through
        // the hold until 2026-09-28.
        if (planGateHeld() && withheldUnderPlanGate(e.name, false)) { withheldAtPlanGate.add(e.name); ctx.warn(`mcp: '${e.name}' is withheld while this run is held at the plan gate (REQ-ORCH-153)`); continue; }
        if (callable.has(e.name)) { ctx.warn(`mcp: the tool name '${e.name}' collides with a native tool of ${ctx.persona}; the MCP tool is not offered`); continue; }
        callable.set(e.name, throwOnAbort(deps.throwOnAbort ?? NO_NAMES, e));
        joined.add(e.name);
        specs.push(toolSpec(e));
      }
      /*
       * REQ-MCP-062: "a printed name SHALL be callable". The section and the grant are drawn from the surface narrowed to the
       * tools that joined the callable map, so what the loop above withheld — at the plan gate (REQ-ORCH-153), for a
       * collision with a native name — is neither printed nor granted. Until 2026-10-01 the section was rendered from
       * `surface`, which still held them, and printed names the agent could not call
       * (`docs/archive/defects/an-mcp-tool-withheld-at-the-plan-gate-is-still-printed-in-the-prompt.md`). The hold is read when the
       * port is built and its readiness resolved once; approval launches a new run, whose ports are built with the gate
       * released, so the approved segment prints and calls the tool (traced in `run/plan-gate.test.ts`).
       */
      const callableSurface = { ...surface, active: surface.active.map((s) => ({ ...s, tools: s.tools.filter((t) => joined.has(t.callable)) })) };
      mcpSection = mcp.section(callableSurface);
      grant = { tools: nativeResolved, mcp: grantEvidence(callableSurface) };
    })();
    return readiness;
  };

  return {
    specs: () => specs,
    // REQ-MONITOR-060/061 (live-run finding K1): the native callable set — what the inspector shows.
    resolvedTools: () => nativeResolved,
    // REQ-MCP-065 / REQ-TOOLS-006: the grant in force, null until `ready()` has resolved.
    grant: () => grant,
    ready,
    promptSection: () => mcpSection,
    // PD-TOOLS-022 clause 10: what is left to ask, where this agent holds the tool at all.
    advisorUsesLeft: () => (callable.has('advisor') ? advisorUses?.left ?? 0 : 0),
    dispatch: async (call: PortToolCall, signal): Promise<PortToolResult> => {
      // PD-TOOLS-022 clause 2: the calling turn's conversation, for an `advisor` call this dispatch may hold.
      if (call.conversation !== undefined) liveConversation = call.conversation;
      const r = await gate.dispatch({ readImage: call.readImage, callId: call.callId, name: call.name, rawArgs: call.rawArgs, persona: call.persona, agentId: call.agentId, agentName: call.agentName }, signal);
      const status: Exclude<ToolStatus, 'running'> = r.status;
      // OQ-245: a native write that landed is noted, so a cross-file EDIT call observed meanwhile by another agent leaves it out.
      if (status === 'ok' && isNativeFileWritingTool(call.name)) {
        const target = r.args['path'] ?? r.args['file_path'];
        if (typeof target === 'string' && target !== '') deps.mcp?.writes?.note(call.agentName, [resolve(root, target)]);
      }
      return {
        text: r.text, isError: r.isError, status, durationMs: r.durationMs, label: r.label, args: r.args,
        ...(r.observation?.image === undefined ? {} : { image: r.observation.image }),
        ...(r.observation?.observedPaths === undefined ? {} : { observedPaths: r.observation.observedPaths }),
        ...(r.observation?.unobserved === true ? { unobserved: true as const } : {}),
        ...(r.interrupted === true ? { interrupted: true } : {}),
        ...(r.observation?.diff === undefined ? {} : { diff: r.observation.diff }),
        ...(r.status === 'blocked' ? { blockedReason: r.blockedReason ?? r.decision?.reason ?? '' } : {}),
        ...(r.followUp === undefined ? {} : { followUp: r.followUp }),
      };
    },
    // REQ-MONITOR-012 / REQ-TOOLS-054/177 and REQ-CHAT-096: run stop, shutdown and host teardown release every wait
    // on a person — the approvals AND the question prompts, on the one sweep the engine already performs.
    cancelPending: () => approvals.cancelAll() + questions.cancelAll(),
    // PD-ORCH-005 clause 9: a rest withdraws both — each waiting call settles as interrupted and never run, never denied.
    withdrawPending: (cause) => approvals.withdrawAll(cause) + questions.withdrawAll(cause),
    setMode: (requested, _source): ModeChange => {
      const previous = mode;
      const wanted = resolvePreset(requested).preset;
      // REQ-TOOLS-074: a session-wide change reaches a PINNED agent only when it is at least as restrictive as
      // the pin (REQ-TOOLS-047's order). A change that would loosen this agent leaves it deciding under its pin,
      // and names the persona so the run can list it in `skipped_personas`, the log line and the confirmation.
      if (pin !== null && presetRank(wanted) > presetRank(pin)) {
        return { requested: wanted, effective: previous, downgraded: false, reason: '', previous, skippedPersona: ctx.persona };
      }
      // PD-TOOLS-002: the requested mode always applies — no re-resolution through attendedness, confinement or the opt-in.
      mode = wanted;
      policy.replace(buildPolicy({ preset: mode, workspaceRoot: root }));
      return { requested: wanted, effective: mode, downgraded: false, reason: '', previous };
    },
    currentMode: () => mode,
    answerApproval: (requestId, option) => approvals.resolve(requestId, option),
    // Part AC — REQ-CHAT-096: routed by request id; a stale id resolves nothing here and the caller answers `false`,
    // which is what REQ-CHAT-102 turns into "the modal stays open" rather than a reported success.
    answerQuestions: (requestId, answers) => questions.resolve(requestId, answers),
    cancelQuestions: (requestId) => questions.cancel(requestId),
    pendingQuestions: () => questions.pending(),
    // PD-ORCH-019 clause 9: this agent's workflows as the record shows them, and the row's Stop.
    workflows: () => (workflows?.snapshots() ?? []).map((w) => ({ id: w.id, agent: ctx.agentName, name: w.name, state: w.state, phase: w.phase, agentsStarted: w.agentsStarted, agentsEnded: w.agentsEnded, calls: w.calls })),
    stopWorkflow: (id) => workflows?.stop(id).ok === true,
    pendingApprovals: () => approvals.pending(),
    // REQ-SESSION-094: the run has ended; what this port's gate still has open settles now, and nothing more is written.
    close: (cutOff) => writes.close(cutOff),
  };
}
