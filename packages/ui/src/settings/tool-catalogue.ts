import { t } from '@rotaris/i18n';
import type { PublicToolName } from '@rotaris/contracts';

/**
 * PD-CONFIG-019 revision 2: what each public tool lets an agent do, in the user's words, and the group it stands in on
 * Settings › Tools. A tool's name is the engine's; the sentence is what a person decides by. Typed over the contract's
 * closed vocabulary, so a new public name does not compile until it is described here.
 * The order is the page's: what people look for first stands first, and what this build cannot run stands last.
 */
export type ToolGroupId = 'files' | 'execute' | 'agents' | 'session' | 'product';

export const TOOL_GROUPS: readonly { readonly id: ToolGroupId; readonly label: string }[] = [
  { id: 'files', get label() { return t('settings.toolCatalogue.files'); } },
  { id: 'execute', get label() { return t('settings.toolCatalogue.commandsAndNetwork'); } },
  { id: 'agents', get label() { return t('settings.toolCatalogue.otherAgents'); } },
  { id: 'session', get label() { return t('settings.toolCatalogue.planningAndResults'); } },
  { id: 'product', get label() { return t('settings.toolCatalogue.workspaceAndSettings'); } },
];

export const TOOL_CATALOGUE: Readonly<Record<PublicToolName, { readonly group: ToolGroupId; readonly does: string }>> = {
  read_file: { group: 'files', get does() { return t('settings.toolCatalogue.readAFileOrListA'); } },
  haet_read: { group: 'files', get does() { return t('settings.toolCatalogue.readAFileWithTheHash'); } },
  glob: { group: 'files', get does() { return t('settings.toolCatalogue.findFilesByNamePattern'); } },
  grep: { group: 'files', get does() { return t('settings.toolCatalogue.searchFileContents'); } },
  write_file: { group: 'files', get does() { return t('settings.toolCatalogue.createOrOverwriteAFile'); } },
  haet_edit: { group: 'files', get does() { return t('settings.toolCatalogue.replaceExactTextInAFile'); } },
  haet: { group: 'files', get does() { return t('settings.toolCatalogue.anotherNameForHaetEdit'); } },
  git_read: { group: 'files', get does() { return t('settings.toolCatalogue.readTheCurrentCommitAndBranch'); } },
  git_commit: { group: 'files', get does() { return t('settings.toolCatalogue.commitChanges'); } },
  terminal: { group: 'execute', get does() { return t('settings.toolCatalogue.runShellCommands'); } },
  fetch: { group: 'execute', get does() { return t('settings.toolCatalogue.downloadAWebPageOrFile'); } },
  delegate: { group: 'agents', get does() { return t('settings.toolCatalogue.startOtherAgentsWhichOnesIs'); } },
  background_output: { group: 'agents', get does() { return t('settings.toolCatalogue.readAFinishedAgentSReport'); } },
  wait_for_tasks: { group: 'agents', get does() { return t('settings.toolCatalogue.waitForStartedAgentsToFinish'); } },
  workflow: { group: 'agents', get does() { return t('settings.toolCatalogue.runAScriptThatCoordinatesSeveral'); } },
  advisor: { group: 'agents', get does() { return t('settings.toolCatalogue.askAStrongerModelForAdvice'); } },
  ask_questions: { group: 'session', get does() { return t('settings.toolCatalogue.askYouAQuestion'); } },
  todo: { group: 'session', get does() { return t('settings.toolCatalogue.keepATaskList'); } },
  artifact_read: { group: 'session', get does() { return t('settings.toolCatalogue.readAPublishedReportOrPlan'); } },
  artifact_list: { group: 'session', get does() { return t('settings.toolCatalogue.listPublishedReportsAndPlans'); } },
  artifact_write: { group: 'session', get does() { return t('settings.toolCatalogue.publishAReportOrPlan'); } },
  configure: { group: 'product', get does() { return t('settings.toolCatalogue.readOrChangeRotarisSettings'); } },
  start_session: { group: 'product', get does() { return t('settings.toolCatalogue.startASeparateSession'); } },
  enter_worktree: { group: 'product', get does() { return t('settings.toolCatalogue.moveTheSessionIntoAGit'); } },
  exit_worktree: { group: 'product', get does() { return t('settings.toolCatalogue.leaveTheGitWorktree'); } },
  switch_workspace: { group: 'product', get does() { return t('settings.toolCatalogue.openAnotherProjectFolder'); } },
};
