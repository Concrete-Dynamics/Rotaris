import type { ProcessReply, ServiceAsk } from '@rotaris/contracts';
import { millis, type Millis } from '@rotaris/kernel';
import type { WorkspaceSwitchPort } from '@rotaris/agent-tools';
import { PROFILE_UNREADABLE, type InheritedProfileDeps } from './agent-session-ports.js';

/** PD-WORKSPACE-012: how long the run host waits for main to check the folder and hold the switch. */
export const WORKSPACE_SWITCH_ASK_MS = 10_000;

export interface WorkspaceSwitchPortDeps extends InheritedProfileDeps {
  /** The BASE workspace the session's record lives under: the window holding it is the one main replaces. */
  readonly workspaceRoot: string;
  readonly sessionId: string;
  readonly ask: (request: ServiceAsk, boundMs: Millis) => Promise<ProcessReply>;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

/**
 * PD-WORKSPACE-012 clause 2: the `switch_workspace` tool's port. The run host opens no workspace and owns no window
 * (the state-ownership view), so the request is an ask of main, which checks the folder, holds the switch for the
 * session and carries it out once the session's run has ended.
 */
export function workspaceSwitchPort(deps: WorkspaceSwitchPortDeps): WorkspaceSwitchPort {
  return {
    async request(path, prompt) {
      const profileName = deps.runProfile();
      if (profileName === undefined) return { ok: false, error: PROFILE_UNREADABLE };
      const reply = await deps.ask({ kind: 'workspace.agentSwitch', workspaceRoot: deps.workspaceRoot, sessionId: deps.sessionId, path, profileName, ...(prompt === undefined ? {} : { prompt }) }, millis(WORKSPACE_SWITCH_ASK_MS))
        .catch((cause: Error): ProcessReply => ({ kind: 'refused', code: 'ask.failed', headline: cause.message }));
      if (reply.kind !== 'workspace.agentSwitchHeld') {
        const why = reply.kind === 'refused' ? `${reply.headline}${reply.detail === undefined ? '' : ` — ${reply.detail}`}` : `main answered ${reply.kind}`;
        deps.log(`switch_workspace: ${path} was not held for session ${deps.sessionId}: ${why}`, 'warn');
        return { ok: false, error: why };
      }
      deps.log(`switch_workspace: main holds ${reply.path} for the end of session ${deps.sessionId}'s run`);
      return { ok: true, path: reply.path };
    },
  };
}
