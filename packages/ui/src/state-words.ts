/**
 * The words a surface draws for the closed vocabularies a record stores (PD-SHELL-024): the stored value stays what code
 * compares and what `data-*` attributes carry, and only its word follows the interface language.
 */
import { t } from '@rotaris/i18n';
import type { McpSetupStatus, McpSetupStep, MERGE_STATUSES, PresentationChildState, PresentationStatus, ProposalStatus, ProviderRow, TaskPlan } from '@rotaris/contracts';
import type { ProjectChatFlight } from './ProjectChat.js';

/** An agent's state (REQ-MONITOR-127). */
export const AGENT_STATE_WORDS: Readonly<Record<PresentationChildState, string>> = {
  get running() { return t('ui.stateWords.agent.running'); },
  get waiting() { return t('ui.stateWords.agent.waiting'); },
  get queued() { return t('ui.stateWords.agent.queued'); },
  get done() { return t('ui.stateWords.agent.done'); },
  get failed() { return t('ui.stateWords.agent.failed'); },
  get cancelled() { return t('ui.stateWords.agent.cancelled'); },
  get paused() { return t('ui.stateWords.agent.paused'); },
};
/** A session's status inside a line, where `STATUS_LABELS` is the one that stands alone. */
export const RUN_STATUS_WORDS: Readonly<Record<PresentationStatus, string>> = {
  get idle() { return t('ui.stateWords.run.idle'); },
  get starting() { return t('ui.stateWords.run.starting'); },
  get running() { return t('ui.stateWords.run.running'); },
  get pausing() { return t('ui.stateWords.run.pausing'); },
  get paused() { return t('ui.stateWords.run.paused'); },
  get cancelling() { return t('ui.stateWords.run.cancelling'); },
  get completed() { return t('ui.stateWords.run.completed'); },
  get failed() { return t('ui.stateWords.run.failed'); },
  get stopped() { return t('ui.stateWords.run.stopped'); },
};
/** A worktree's merge state. */
export const MERGE_WORDS: Readonly<Record<(typeof MERGE_STATUSES)[number], string>> = {
  get ready() { return t('ui.stateWords.merge.ready'); },
  get integrating() { return t('ui.stateWords.merge.integrating'); },
  get merged() { return t('ui.stateWords.merge.merged'); },
  get merge_failed() { return t('ui.stateWords.merge.mergeFailed'); },
};
/** A merge state as read from the store: one of the vocabulary, or a later build's word as it stands. */
export function mergeWord(value: string): string {
  return Object.hasOwn(MERGE_WORDS, value) ? MERGE_WORDS[value as keyof typeof MERGE_WORDS] : value;
}
/** A session the project chat started. */
export const FLIGHT_WORDS: Readonly<Record<ProjectChatFlight['state'], string>> = {
  get queued() { return t('ui.stateWords.flight.queued'); },
  get starting() { return t('ui.stateWords.flight.starting'); },
  get running() { return t('ui.stateWords.flight.running'); },
  get waiting() { return t('ui.stateWords.flight.waiting'); },
  get idle() { return t('ui.stateWords.flight.idle'); },
};
/** An improvement proposal's status. */
export const PROPOSAL_STATUS_WORDS: Readonly<Record<ProposalStatus, string>> = {
  get pending_review() { return t('ui.stateWords.proposal.pendingReview'); },
  get approved() { return t('ui.stateWords.proposal.approved'); },
  get rejected() { return t('ui.stateWords.proposal.rejected'); },
  get deferred() { return t('ui.stateWords.proposal.deferred'); },
};

/** How many steps a structured question has; the run host's own wording for the model stays `stepsPhrase`. */
export function questionStepsText(n: number): string {
  return t('ui.stateWords.questions', { n });
}

/** What each example of the permission comparison does, by its id; an example this build does not know keeps the run host's word. */
const EXAMPLE_WORDS: Readonly<Record<string, string>> = {
  get 'read-file'() { return t('ui.stateWords.example.readFile'); },
  get 'edit-file'() { return t('ui.stateWords.example.editFile'); },
  get 'run-command'() { return t('ui.stateWords.example.runCommand'); },
  get 'install-package'() { return t('ui.stateWords.example.installPackage'); },
  get 'reach-network'() { return t('ui.stateWords.example.reachNetwork'); },
  get 'force-push'() { return t('ui.stateWords.example.forcePush'); },
};
export function exampleWord(row: { readonly id: string; readonly label: string }): string {
  return Object.hasOwn(EXAMPLE_WORDS, row.id) ? EXAMPLE_WORDS[row.id]! : row.label;
}

/** REQ-MCP-099's three steps, by id. */
export const SETUP_STEP_WORDS: Readonly<Record<McpSetupStep['id'], string>> = {
  get create() { return t('ui.stateWords.setupStep.create'); },
  get index() { return t('ui.stateWords.setupStep.index'); },
  get memory() { return t('ui.stateWords.setupStep.memory'); },
};

/** How a finished setup ended. A setup that could not start, or stopped with no failed step, keeps the run host's own reason. */
export function setupOutcomeText(setup: Pick<McpSetupStatus, 'outcome' | 'containsCode' | 'steps' | 'message'>): string {
  if (setup.outcome === 'completed') return setup.containsCode === false
    ? t('ui.stateWords.setupOutcome.created')
    : t('ui.stateWords.setupOutcome.completed');
  if (setup.outcome === 'cancelled') return t('ui.stateWords.setupOutcome.cancelled');
  if (setup.outcome === 'failed' && setup.steps.some((s) => s.status === 'failed')) return t('ui.stateWords.setupOutcome.failed');
  return setup.message;
}

/** REQ-PROVIDER-148: how a provider is signed in to, by its method. */
export function signInMethodText(row: Pick<ProviderRow, 'method' | 'methodLabel'> & { readonly local?: boolean | undefined }): string {
  if (row.local) return t('ui.stateWords.signIn.claudeCode');
  switch (row.method) {
    case 'device-code': return t('ui.stateWords.signIn.deviceCode');
    case 'browser-pkce': return t('ui.stateWords.signIn.browser');
    case 'api-key': return t('ui.stateWords.signIn.apiKey');
    case null: return row.methodLabel;
  }
}

/** A task's state, which its glyph alone shows (REQ-CHAT-088). */
export const TASK_WORDS: Readonly<Record<TaskPlan['phases'][number]['tasks'][number]['state'], string>> = {
  get done() { return t('ui.stateWords.task.done'); },
  get active() { return t('ui.stateWords.task.active'); },
  get open() { return t('ui.stateWords.task.open'); },
  get abandoned() { return t('ui.stateWords.task.abandoned'); },
};
