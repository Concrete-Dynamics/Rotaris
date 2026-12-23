import type { ProcessReply, ServiceAsk } from '@rotaris/contracts';
import { millis, type Millis } from '@rotaris/kernel';
import type { SessionStartPort, WorktreeMovePort } from '@rotaris/agent-tools';

/**
 * PD-GIT-004 / PD-ORCH-025: how long the run host waits for main. Creating a worktree runs Git through the workspace
 * service (`session-start.ts` gives it 120 s), and a start adds the run host's own credential lease.
 */
export const WORKTREE_MOVE_ASK_MS = 130_000;
export const SESSION_START_ASK_MS = 180_000;

export interface AgentSessionPortDeps {
  /** The BASE workspace the session's record lives under: the repository the worktrees belong to. */
  readonly workspaceRoot: string;
  readonly sessionId: string;
  readonly ask: (request: ServiceAsk, boundMs: Millis) => Promise<ProcessReply>;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

function refusalOf(reply: ProcessReply): string {
  return reply.kind === 'refused' ? `${reply.headline}${reply.detail === undefined ? '' : ` — ${reply.detail}`}` : `main answered ${reply.kind}`;
}

const unanswered = (cause: Error): ProcessReply => ({ kind: 'refused', code: 'ask.failed', headline: cause.message });

/**
 * PD-GIT-004 clause 2: the `enter_worktree` / `exit_worktree` port. The run host owns no worktree and starts no run of its
 * own accord (the state-ownership view), so each request is an ask of main, which creates or checks the tree, holds the
 * move for the session and carries it out once the session's run has ended.
 */
export function worktreeMovePort(deps: AgentSessionPortDeps): WorktreeMovePort {
  const held = async (request: ServiceAsk, what: string): ReturnType<WorktreeMovePort['enter']> => {
    const reply = await deps.ask(request, millis(WORKTREE_MOVE_ASK_MS)).catch(unanswered);
    if (reply.kind !== 'worktree.agentHeld') {
      const why = refusalOf(reply);
      deps.log(`${what}: nothing is held for session ${deps.sessionId}: ${why}`, 'warn');
      return { ok: false, error: why };
    }
    deps.log(`${what}: main holds the move of session ${deps.sessionId} to ${reply.path} for its run's end`);
    return { ok: true, path: reply.path, branch: reply.branch };
  };
  return {
    enter: ({ branch, path, prompt }) => held({
      kind: 'worktree.agentEnter', workspaceRoot: deps.workspaceRoot, sessionId: deps.sessionId,
      ...(branch === undefined ? {} : { branch }), ...(path === undefined ? {} : { path }), ...(prompt === undefined ? {} : { prompt }),
    }, 'enter_worktree'),
    exit: ({ remove, prompt }) => held({ kind: 'worktree.agentExit', workspaceRoot: deps.workspaceRoot, sessionId: deps.sessionId, remove, ...(prompt === undefined ? {} : { prompt }) }, 'exit_worktree'),
  };
}

/** What a session an agent asks for runs on, stated in the ask so that main never falls back on the default for it. */
export interface InheritedProfileDeps {
  /** PD-CONFIG-021 clause 2: the asking session's own run profile by its name now, null on Standard, undefined where it cannot be read. */
  readonly runProfile: () => string | null | undefined;
}
export const PROFILE_UNREADABLE = 'the run profile of this session cannot be read, so no session was started on another one';

/** PD-ORCH-025 clause 2: the `start_session` port — the start is main's, through its one start coordinator. */
export function sessionStartPort(deps: AgentSessionPortDeps & InheritedProfileDeps): SessionStartPort {
  return {
    async start({ prompt, branch }) {
      const profileName = deps.runProfile();
      if (profileName === undefined) return { ok: false, error: PROFILE_UNREADABLE };
      const reply = await deps.ask({ kind: 'session.agentStart', workspaceRoot: deps.workspaceRoot, sessionId: deps.sessionId, prompt, profileName, ...(branch === undefined ? {} : { branch }) }, millis(SESSION_START_ASK_MS)).catch(unanswered);
      if (reply.kind !== 'session.agentStarted') {
        const why = refusalOf(reply);
        deps.log(`start_session: session ${deps.sessionId} started none: ${why}`, 'warn');
        return { ok: false, error: why };
      }
      deps.log(`start_session: session ${deps.sessionId} started session ${reply.sessionId}`);
      return { ok: true, sessionId: reply.sessionId, branch: reply.branch };
    },
  };
}
