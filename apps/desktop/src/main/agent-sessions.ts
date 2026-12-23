import type { CommandOutcome, ProcessReply, ServiceAsk } from '@rotaris/contracts';

/**
 * PD-ORCH-025 (R-143) — MAIN'S HALF OF THE AGENT'S SEPARATE SESSION. The run host's `start_session` tool asks; main starts
 * the session at once through the one start coordinator (`startSessionRun`), for the asking session's workspace and in
 * the background, in a worktree of its own (clause 2), where the session list shows it as any other.
 *
 * Two bounds keep one agent from multiplying runs (clause 3): a session an agent started may not start another (one
 * level, as a delegated agent below the depth limit holds no spawning tool), and one session has at most
 * `MAX_RUNNING_PER_SESSION` of its separate sessions running at once. Both are held here in main's memory, from the
 * starts main made and the `run.result` each started session's run ends with.
 */
export type AgentStartAsk = Extract<ServiceAsk, { kind: 'session.agentStart' }>;

export const MAX_RUNNING_PER_SESSION = 3;

export interface AgentSessionsDeps {
  readonly canonicalPath: (path: string) => string;
  /**
   * Starts a session with `prompt` in the worktree `branch` names, in the open window holding `workspaceRoot`, in the
   * background, on the run profile the asking session runs on (PD-CONFIG-021 clause 2; null: Standard). Answers the start
   * coordinator's outcome, its value carrying the new `sessionId` and `branch`.
   */
  readonly start: (workspaceRoot: string, prompt: string, branch: string | undefined, profileName: string | null) => Promise<CommandOutcome>;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

export interface AgentSessions {
  /** The run host's ask: the separate session started, or why none was. */
  started(ask: AgentStartAsk): Promise<ProcessReply>;
  /** The run host's `run.result` for any session: a started session that ends is no longer counted as running. */
  runEnded(sessionId: string): void;
  /** The sessions an agent started that are running, by the session that started them (tests). */
  running(): ReadonlyMap<string, readonly string[]>;
}

export function createAgentSessions(deps: AgentSessionsDeps): AgentSessions {
  /** started session → the session whose agent started it; kept after its run ends, so the one-level bound holds. */
  const parentOf = new Map<string, string>();
  const runningOf = new Map<string, Set<string>>();
  return {
    async started(ask) {
      if (parentOf.has(ask.sessionId)) return { kind: 'refused', code: 'session.agent-start-nested', headline: 'A session an agent started cannot start another session' };
      const running = runningOf.get(ask.sessionId) ?? new Set<string>();
      if (running.size >= MAX_RUNNING_PER_SESSION) return { kind: 'refused', code: 'session.agent-start-bound', headline: `This session already has ${running.size} separate sessions running; wait for one to end` };
      const outcome = await deps.start(deps.canonicalPath(ask.workspaceRoot), ask.prompt, ask.branch, ask.profileName);
      if (!outcome.ok) {
        deps.log(`the separate session session ${ask.sessionId} asked for was not started: ${outcome.headline}`, 'warn');
        return { kind: 'refused', code: outcome.code, headline: outcome.headline, ...(outcome.detail === undefined ? {} : { detail: outcome.detail }) };
      }
      const value = outcome.value as { readonly sessionId: string; readonly branch?: string | null };
      parentOf.set(value.sessionId, ask.sessionId);
      running.add(value.sessionId);
      runningOf.set(ask.sessionId, running);
      deps.log(`session ${ask.sessionId} started the separate session ${value.sessionId}${value.branch ? ` on ${value.branch}` : ''} (PD-ORCH-025)`);
      return { kind: 'session.agentStarted', sessionId: value.sessionId, branch: value.branch ?? null };
    },
    runEnded(sessionId) {
      const parent = parentOf.get(sessionId);
      if (parent !== undefined) runningOf.get(parent)?.delete(sessionId);
    },
    running: () => new Map([...runningOf].map(([k, v]) => [k, [...v]])),
  };
}
