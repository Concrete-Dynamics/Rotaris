import type { PublicToolName } from '@rotaris/contracts';

/**
 * PD-CONFIG-019 revision 2: what each public tool lets an agent do, in the user's words, and the group it stands in on
 * Settings › Tools. A tool's name is the engine's; the sentence is what a person decides by. Typed over the contract's
 * closed vocabulary, so a new public name does not compile until it is described here.
 * The order is the page's: what people look for first stands first, and what this build cannot run stands last.
 */
export type ToolGroupId = 'files' | 'execute' | 'agents' | 'session' | 'product';

export const TOOL_GROUPS: readonly { readonly id: ToolGroupId; readonly label: string }[] = [
  { id: 'files', label: 'Files' },
  { id: 'execute', label: 'Commands and network' },
  { id: 'agents', label: 'Other agents' },
  { id: 'session', label: 'Planning and results' },
  { id: 'product', label: 'Workspace and settings' },
];

export const TOOL_CATALOGUE: Readonly<Record<PublicToolName, { readonly group: ToolGroupId; readonly does: string }>> = {
  read_file: { group: 'files', does: 'Read a file or list a folder' },
  haet_read: { group: 'files', does: 'Read a file with the hash an exact edit needs' },
  glob: { group: 'files', does: 'Find files by name pattern' },
  grep: { group: 'files', does: 'Search file contents' },
  write_file: { group: 'files', does: 'Create or overwrite a file' },
  haet_edit: { group: 'files', does: 'Replace exact text in a file' },
  haet: { group: 'files', does: 'Another name for haet_edit' },
  git_read: { group: 'files', does: 'Read the current commit and branch' },
  git_commit: { group: 'files', does: 'Commit changes' },
  terminal: { group: 'execute', does: 'Run shell commands' },
  fetch: { group: 'execute', does: 'Download a web page or file' },
  delegate: { group: 'agents', does: 'Start other agents; which ones is set on Delegation' },
  background_output: { group: 'agents', does: 'Read a finished agent’s report' },
  wait_for_tasks: { group: 'agents', does: 'Wait for started agents to finish' },
  workflow: { group: 'agents', does: 'Run a script that coordinates several agents' },
  advisor: { group: 'agents', does: 'Ask a stronger model for advice' },
  ask_questions: { group: 'session', does: 'Ask you a question' },
  todo: { group: 'session', does: 'Keep a task list' },
  artifact_read: { group: 'session', does: 'Read a published report or plan' },
  artifact_list: { group: 'session', does: 'List published reports and plans' },
  artifact_write: { group: 'session', does: 'Publish a report or plan' },
  configure: { group: 'product', does: 'Read or change Rotaris settings' },
  start_session: { group: 'product', does: 'Start a separate session' },
  enter_worktree: { group: 'product', does: 'Move the session into a Git worktree' },
  exit_worktree: { group: 'product', does: 'Leave the Git worktree' },
  switch_workspace: { group: 'product', does: 'Open another project folder' },
};
