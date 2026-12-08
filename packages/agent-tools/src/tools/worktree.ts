import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import { FREE_TEXT_MAX, PATH_MAX, validateBranchName } from '@rotaris/contracts';
import { errorObservation, observation, type ToolExecutor } from './types.js';

/**
 * PD-GIT-004: how the entry agent moves its session between Git worktrees, as Claude Code's own agents enter and leave a
 * worktree. The tools move nothing themselves: they hand the request to the port, which the run host fills by asking main.
 * Main creates or checks the worktree at once, so the agent learns the path and the branch, and moves the session there
 * when this run ends (clause 3): a run's fence, policy, terminal and checkpoints are all built on one tree, so the tree
 * changes between runs, never under one. The session and its conversation stay; with a `prompt` it continues at once in
 * the new tree.
 */
export interface WorktreeMovePort {
  /** `path` is absolute where given. Resolves with the tree the session moves to and its branch, or with why nothing is held. */
  enter(request: { readonly branch?: string | undefined; readonly path?: string | undefined; readonly prompt: string | undefined }): Promise<WorktreeHeld>;
  /** Back to the workspace's own folder; `remove` removes the worktree once the session has left it, where nothing uncommitted is in it. */
  exit(request: { readonly remove: boolean; readonly prompt: string | undefined }): Promise<WorktreeHeld>;
}
export type WorktreeHeld = { readonly ok: true; readonly path: string; readonly branch: string | null } | { readonly ok: false; readonly error: string };

const enterWorktreeSchema = z.object({
  /** A new branch for a new worktree. Omitted (with no path): the session's own default branch. */
  branch: z.string().min(1).max(PATH_MAX).optional(),
  /** An existing worktree of this repository to move into, absolute or relative to the current working folder. */
  path: z.string().min(1).max(PATH_MAX).optional(),
  /** What this session continues with once it is in the worktree. */
  prompt: z.string().max(FREE_TEXT_MAX).optional(),
});
export type EnterWorktreeArgs = z.infer<typeof enterWorktreeSchema>;

const exitWorktreeSchema = z.object({
  /** Remove the worktree after leaving it. Its branch is kept, and a worktree with uncommitted changes is kept too. */
  remove: z.boolean().optional(),
  /** What this session continues with once it is back in the workspace folder. */
  prompt: z.string().max(FREE_TEXT_MAX).optional(),
});
export type ExitWorktreeArgs = z.infer<typeof exitWorktreeSchema>;

const MOVES_AT_RUN_END = 'The move happens when this run ends, not during it: after a successful call, finish your answer and do no further work in the current folder.';
const PROMPT_CONTINUES = 'This session and its conversation move along. Give prompt to continue at once in the new folder; without prompt the session waits there for the user\'s next message.';

const ENTER_DESCRIPTION = [
  'Move this session into a Git worktree of the current repository, so its work happens on a branch of its own beside the main working folder.',
  'Use it before work that should stay apart from the main folder: a feature, an experiment, or work that may run beside other sessions.',
  'Give branch to create a new worktree on a new branch, or path to move into a worktree that already exists. With neither, a worktree on the session\'s own branch is created.',
  MOVES_AT_RUN_END,
  PROMPT_CONTINUES,
].join(' ');

const EXIT_DESCRIPTION = [
  'Move this session out of its Git worktree, back into the workspace\'s main folder.',
  'Commit what should be kept on the worktree\'s branch first. remove: true removes the worktree after the move; the branch stays, and a worktree with uncommitted changes is kept.',
  MOVES_AT_RUN_END,
  PROMPT_CONTINUES,
].join(' ');

function promptOf(prompt: string | undefined): string | undefined {
  return prompt === undefined || prompt.trim() === '' ? undefined : prompt;
}

function heldSentence(held: Extract<WorktreeHeld, { ok: true }>, prompt: string | undefined): string {
  return [
    `This session moves to ${held.path}${held.branch === null ? '' : ` on branch ${held.branch}`} when this run ends.`,
    prompt === undefined ? 'It then waits there for the user\'s next message.' : 'It then continues there with the prompt given.',
    'Finish your answer now and do no further work in the current folder.',
  ].join(' ');
}

/** PD-GIT-004 clause 1. `root` is the folder a relative path is read against: the agent's working root. */
export function enterWorktreeTool(port: WorktreeMovePort, root: string): ToolExecutor<EnterWorktreeArgs> {
  return {
    name: 'enter_worktree',
    description: ENTER_DESCRIPTION,
    schema: enterWorktreeSchema,
    label: (args) => args.path ?? args.branch ?? 'a new worktree',
    async execute(args) {
      const branch = args.branch?.trim() === '' ? undefined : args.branch?.trim();
      const rawPath = args.path?.trim() === '' ? undefined : args.path?.trim();
      if (branch !== undefined && rawPath !== undefined) return errorObservation('enter_worktree takes either branch (a new worktree) or path (an existing one), not both.');
      if (branch !== undefined) {
        const checked = validateBranchName(branch, { derived: false });
        if (!checked.ok) return errorObservation(`The branch name cannot be used: ${checked.error}`);
      }
      const path = rawPath === undefined ? undefined : isAbsolute(rawPath) ? resolve(rawPath) : resolve(root, rawPath);
      const prompt = promptOf(args.prompt);
      const held = await port.enter({ branch, path, prompt });
      if (!held.ok) return errorObservation(`The session did not move: ${held.error}`);
      return observation(heldSentence(held, prompt));
    },
  };
}

/** PD-GIT-004 clause 1: offered only to a run that works in a worktree. */
export function exitWorktreeTool(port: WorktreeMovePort): ToolExecutor<ExitWorktreeArgs> {
  return {
    name: 'exit_worktree',
    description: EXIT_DESCRIPTION,
    schema: exitWorktreeSchema,
    label: (args) => (args.remove === true ? 'and remove it' : 'keep it'),
    async execute(args) {
      const prompt = promptOf(args.prompt);
      const remove = args.remove === true;
      const held = await port.exit({ remove, prompt });
      if (!held.ok) return errorObservation(`The session did not move: ${held.error}`);
      return observation(`${heldSentence(held, prompt)}${remove ? ' The worktree is removed after the move unless it holds uncommitted changes; its branch stays.' : ''}`);
    },
  };
}
