import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import { FREE_TEXT_MAX, PATH_MAX } from '@rotaris/contracts';
import { errorObservation, observation, type ToolExecutor } from './types.js';

/**
 * PD-WORKSPACE-012: the one way an agent changes the workspace. The tool moves nothing itself: it hands the folder to the
 * port, which the run host fills by asking main, and main opens the folder as the window's workspace once this run has
 * ended (clause 2) — the window, the store, the configuration and the fence all change together there, as they do when
 * the user chooses a folder in the title bar. The gate has asked the user before this runs (clause 3).
 */
export interface WorkspaceSwitchPort {
  /** `path` is absolute. Resolves with the canonical folder main holds for the run's end, or with why it holds none. */
  request(path: string, prompt: string | undefined): Promise<{ readonly ok: true; readonly path: string } | { readonly ok: false; readonly error: string }>;
}

const switchWorkspaceSchema = z.object({
  /** The folder to open: absolute, or relative to the current workspace folder. */
  path: z.string().min(1).max(PATH_MAX),
  /** What the session started in the new workspace begins from. This session's conversation does not travel. */
  prompt: z.string().max(FREE_TEXT_MAX).optional(),
});
export type SwitchWorkspaceArgs = z.infer<typeof switchWorkspaceSchema>;

const DESCRIPTION = [
  'Change the workspace: open another folder on this computer as the project Rotaris works in.',
  'Use it when the work the user asked for belongs in another folder than the current workspace, since the file tools stay inside the workspace.',
  'path is the folder, absolute or relative to the current workspace. It must exist.',
  'Rotaris itself asks the user to approve the switch when you call this: call it directly and do not ask beforehand.',
  'The switch happens when this run ends, not during it: after a successful call, finish your answer and do no further work here.',
  'This session and its conversation stay in the current workspace. Give prompt to carry the work over: a new session starts in the new workspace with that text and nothing else, so state the task, what is already done and what remains. Without prompt the folder is opened and no session starts.',
].join(' ');

/** PD-WORKSPACE-012 clause 1. `root` is the folder a relative path is read against: the agent's working root. */
export function switchWorkspaceTool(port: WorkspaceSwitchPort, root: string): ToolExecutor<SwitchWorkspaceArgs> {
  return {
    name: 'switch_workspace',
    description: DESCRIPTION,
    schema: switchWorkspaceSchema,
    label: (args) => args.path,
    async execute(args) {
      const path = args.path.trim();
      if (path === '') return errorObservation('switch_workspace needs a folder path.');
      const target = isAbsolute(path) ? resolve(path) : resolve(root, path);
      const prompt = args.prompt === undefined || args.prompt.trim() === '' ? undefined : args.prompt;
      const held = await port.request(target, prompt);
      if (!held.ok) return errorObservation(`The workspace was not changed: ${held.error}`);
      return observation([
        `The workspace changes to ${held.path} when this run ends.`,
        prompt === undefined ? 'No session starts there, because no prompt was given.' : 'A new session starts there with the prompt given.',
        'Finish your answer now and do no further work in this workspace.',
      ].join(' '));
    },
  };
}
