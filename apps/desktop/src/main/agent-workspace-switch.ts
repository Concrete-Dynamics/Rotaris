import type { CommandOutcome, ProcessReply, ServiceAsk } from '@rotaris/contracts';

/**
 * PD-WORKSPACE-012 (R-140) — MAIN'S HALF OF THE AGENT'S WORKSPACE CHANGE. The run host's `switch_workspace` tool asks;
 * the user has already approved the call at the gate. This coordinator does what only main can:
 *
 * 1. **It checks the folder and holds the switch** (`held`), keyed by the session that asked. Nothing is opened while
 *    the run goes on: a workspace's window, store, configuration and fence change together, and REQ-SHELL-021's third
 *    gate refuses a change of project under a live run.
 * 2. **It carries the switch out at the run's end** (`runEnded`), from the run host's own terminal `run.result`:
 *    `MainWindows.switchFrom` replaces the window holding the session's workspace, gates included. Any other result
 *    than `completed` — a failure, a stop, a pause — drops the switch and says so: a run the user interrupted is the
 *    user's again, and a hold that outlived it could fire after a later, unrelated run of the session.
 * 3. **It starts the session the agent asked for** in the new workspace, through the one start coordinator, as the
 *    window's own start, and has the window follow it.
 *
 * Everything is keyed by the WORKSPACE the session lives in, never by the focused window.
 */
export type AgentSwitchAsk = Extract<ServiceAsk, { kind: 'workspace.agentSwitch' }>;

export interface AgentWorkspaceSwitchDeps {
  readonly canonicalPath: (path: string) => string;
  readonly isDirectory: (path: string) => boolean;
  /** `MainWindows.switchFrom`. */
  readonly switchFrom: (from: string, target: string) => Promise<CommandOutcome>;
  /**
   * Starts a session with `prompt` in the workspace window `wcId` holds, on the run profile the asking session runs on
   * (PD-CONFIG-021 clause 2; null: Standard), and has that window follow it.
   */
  readonly start: (wcId: number, prompt: string, profileName: string | null) => Promise<CommandOutcome>;
  /** Raised in the project it concerns: the one the run was in, or the one it opened. */
  readonly raiseNotice: (severity: 'info' | 'warning', headline: string, detail: string, project: string) => void;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

export interface AgentWorkspaceSwitch {
  /** The run host's ask: the folder is checked and the switch held for the session's run end. */
  held(ask: AgentSwitchAsk): ProcessReply;
  /** The run host's `run.result` for any session; one that asked for no switch is ignored. */
  runEnded(sessionId: string, executionStatus: string): Promise<void>;
  /** The sessions a switch is held for (tests). */
  pending(): readonly string[];
}

interface HeldSwitch { readonly from: string; readonly path: string; readonly prompt: string | undefined; readonly profileName: string | null }

export function createAgentWorkspaceSwitch(deps: AgentWorkspaceSwitchDeps): AgentWorkspaceSwitch {
  const heldBySession = new Map<string, HeldSwitch>();
  return {
    held(ask) {
      const path = deps.canonicalPath(ask.path);
      if (!deps.isDirectory(path)) return { kind: 'refused', code: 'workspace.notDirectory', headline: `${path} is not a folder that exists on this computer` };
      const from = deps.canonicalPath(ask.workspaceRoot);
      if (path === from) return { kind: 'refused', code: 'workspace.unchanged', headline: `${path} is already the workspace` };
      // A later call of the same run replaces the earlier one: the agent's last word stands.
      heldBySession.set(ask.sessionId, { from, path, prompt: ask.prompt, profileName: ask.profileName });
      deps.log(`an agent of session ${ask.sessionId} asked to change the workspace from ${from} to ${path}; held for the run's end (PD-WORKSPACE-012)`);
      return { kind: 'workspace.agentSwitchHeld', path };
    },
    async runEnded(sessionId, executionStatus) {
      const held = heldBySession.get(sessionId);
      if (held === undefined) return;
      heldBySession.delete(sessionId);
      if (executionStatus !== 'completed') {
        deps.log(`the workspace change to ${held.path} session ${sessionId} asked for is dropped: its run came to rest ${executionStatus} (PD-WORKSPACE-012)`);
        deps.raiseNotice('info', 'The workspace was not changed', `The run that asked to open ${held.path} did not complete (${executionStatus}), so the project stays as it is.`, held.from);
        return;
      }
      const outcome = await deps.switchFrom(held.from, held.path);
      const value = outcome.ok ? (outcome.value as { readonly cancelled?: boolean; readonly wcId?: number } | undefined) : undefined;
      if (!outcome.ok || value === undefined || value.cancelled === true || value.wcId === undefined) {
        // A gate that declined has said so in the window, and a failed open was reported there (REQ-SHELL-019).
        deps.log(`the workspace change to ${held.path} session ${sessionId} asked for was not carried out${outcome.ok ? '' : `: ${outcome.headline}`} (PD-WORKSPACE-012)`, 'warn');
        return;
      }
      deps.log(`the workspace changed to ${held.path} at the end of session ${sessionId}'s run, in window ${value.wcId} (PD-WORKSPACE-012)`);
      if (held.prompt === undefined) return;
      const started = await deps.start(value.wcId, held.prompt, held.profileName);
      if (!started.ok) {
        deps.log(`the session an agent asked for in ${held.path} was not started: ${started.headline}`, 'warn');
        deps.raiseNotice('warning', 'The session for the new project was not started', [started.headline, started.detail].filter(Boolean).join(': '), held.path);
      }
    },
    pending: () => [...heldBySession.keys()],
  };
}
