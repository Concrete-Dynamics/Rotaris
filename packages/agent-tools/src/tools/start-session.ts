import { z } from 'zod';
import { FREE_TEXT_MAX, PATH_MAX, validateBranchName } from '@rotaris/contracts';
import { errorObservation, observation, type ToolExecutor } from './types.js';

/**
 * PD-ORCH-025: the entry agent starts a separate session for work that is large or is a feature of its own, as Claude Code
 * hands a task to a session beside the one the user talks to. Offered only where the run is not under the `orchestrator`
 * strategy, which has its own delegation. The tool starts nothing itself: the run host asks main, which starts the session
 * through the one start coordinator, in a worktree of its own, in the background, where it appears in the session list.
 */
export interface SessionStartPort {
  start(request: { readonly prompt: string; readonly branch?: string | undefined }): Promise<{ readonly ok: true; readonly sessionId: string; readonly branch: string | null } | { readonly ok: false; readonly error: string }>;
}

const startSessionSchema = z.object({
  /** The new session's first message: everything it needs, since it does not see this conversation. */
  prompt: z.string().min(1).max(FREE_TEXT_MAX),
  /** The new worktree's branch. Omitted: the new session's own default branch. */
  branch: z.string().min(1).max(PATH_MAX).optional(),
});
export type StartSessionArgs = z.infer<typeof startSessionSchema>;

const DESCRIPTION = [
  'Start a separate session in this project for work that is large or is a feature of its own, so it runs beside this one instead of inside it.',
  'The new session starts at once, in a Git worktree on its own branch, and the user finds it in the session list. It runs on its own: you do not wait for it, and its result does not come back to you.',
  'It does not see this conversation, so prompt must state the whole task: the goal, the relevant files and decisions, and what done means.',
  'Do not use it for work you are about to do yourself, or for small steps.',
].join(' ');

/** PD-ORCH-025 clause 1. */
export function startSessionTool(port: SessionStartPort): ToolExecutor<StartSessionArgs> {
  return {
    name: 'start_session',
    description: DESCRIPTION,
    schema: startSessionSchema,
    label: (args) => args.branch ?? args.prompt.slice(0, 60),
    async execute(args) {
      const prompt = args.prompt.trim();
      if (prompt === '') return errorObservation('start_session needs a prompt that states the task.');
      const branch = args.branch?.trim() === '' ? undefined : args.branch?.trim();
      if (branch !== undefined) {
        const checked = validateBranchName(branch, { derived: false });
        if (!checked.ok) return errorObservation(`The branch name cannot be used: ${checked.error}`);
      }
      const started = await port.start({ prompt, branch });
      if (!started.ok) return errorObservation(`No session was started: ${started.error}`);
      return observation(`Session ${started.sessionId} started${started.branch === null ? '' : ` on branch ${started.branch}`}. It runs on its own; carry on with your own work.`);
    },
  };
}
