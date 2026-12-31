import { t } from '@rotaris/i18n';
import type { BoardAction, PaneKey } from '@rotaris/contracts';
import type { DecisionResult } from './panes/presentation.js';

/**
 * Part R2 — the pure half of hosting Part AP's five panes on the board (spec 08 §Review Surface, §Blockers,
 * §Editing and Creating Requirements, §Delivery Queue; REQ-TRACE-369/370/375, 422, 463, 472, 498). The panes
 * themselves were built, exported and unit-tested by Part AP and mounted nowhere — ADR-0041's second execution note
 * says so in as many words — so what this file holds is what the HOST has to say: the titles, the consequence each
 * review decision states before it is taken, and the sentences a launch and a dispatch leave behind.
 *
 * Nothing here reads a store, a clock or the DOM; the sentences are data so a proof can read them back by name.
 */

/** REQ-TRACE-375's five keys, titled. The key namespace is closed in `contracts`; this only names them. */
export const PANE_TITLE: Readonly<Record<PaneKey, string>> = Object.freeze({
  get review() { return t('requirements.panesHost.reviewDelivery'); },
  get queue() { return t('requirements.panesHost.deliveryQueue'); },
  get editor() { return t('requirements.panesHost.editRequirement'); },
  get create() { return t('requirements.panesHost.newRequirement'); },
  get blockers() { return t('requirements.panesHost.blockers'); },
});

export const QUEUE_CONTROL_LABEL = () => t('requirements.panesHost.queue');
export const CREATE_CONTROL_LABEL = () => t('requirements.panesHost.newRequirement');
export const GRAPH_CONTROL_LABEL = () => t('requirements.panesHost.graph');
export const REVIEW_CONTROL_LABEL = () => t('requirements.panesHost.review');
export const BLOCKERS_CONTROL_LABEL = () => t('requirements.panesHost.blockers');
export const EDIT_CONTROL_LABEL = () => t('requirements.panesHost.edit');

/**
 * REQ-TRACE-422: each of the six decisions states what it does to the branch and to the worktree BEFORE it is taken.
 * The words are the board's, not the engine's — the engine states the consequence of a COLUMN move (REQ-TRACE-391,
 * `Reachability.consequence`) and says nothing about branches, which is the half a reviewer is deciding about here.
 */
export function consequenceForDecision(action: BoardAction, id: string): string {
  switch (action) {
    case 'accept': return t('requirements.panesHost.acceptingRecordsAsDeliveredTheUnits', { id });
    case 'rerun': return t('requirements.panesHost.reRunningStartsAFreshExecution', { id });
    case 'send-back': return t('requirements.panesHost.sendingBackReturnsToTheAgent', { id });
    case 'edit': return t('requirements.panesHost.editingOpensTheRequirementsOwnSource', { id });
    case 'reject': return t('requirements.panesHost.rejectingTheIntegrationLeavesEveryUnit', { id });
    case 'keep-worktree': return t('requirements.panesHost.keepingTheWorktreeLeavesTheUnits', { id });
    case 'create': case 'release': case 'return': case 'hold': case 'resume': case 'answer-blocker': case 'accept-proposal': case 'accept-change-work':
    default: return t('requirements.panesHost.thisDecisionStatesNoConsequenceOf', { id });
  }
}

/** REQ-TRACE-472: declining the disclosure causes nothing whatsoever to happen, and the surface says so rather than leaving silence. */
export function launchAbandoned(id: string): string {
  return t('requirements.panesHost.nothingWasStartedForAndNothing', { id });
}
export const LAUNCH_ABANDONED = launchAbandoned;

/**
 * REQ-TRACE-472: where a decision would start a run, the disclosure comes first and the decision is NOT taken yet.
 * The surface that asked is told exactly that, in the shape of a refusal, because nothing has been recorded.
 */
export function disclosurePending(id: string): string {
  return t('requirements.panesHost.nothingHasBeenRecordedForYet', { id });
}
export const DISCLOSURE_PENDING = disclosurePending;

/**
 * REQ-TRACE-472 with REQ-TRACE-426: a launch held behind its disclosure. `result` is what the surface that asked is
 * answered at once — nothing recorded yet — carrying the outcome still to come; the host settles it with the act's
 * own result when the disclosure is accepted, or with the abandonment when it is abandoned. It settles once: a
 * second settlement is ignored, so a launch abandoned by being replaced cannot later read as taken.
 */
export interface HeldLaunch {
  readonly result: DecisionResult;
  settle(outcome: DecisionResult): void;
  abandon(): void;
}
export function heldLaunch(id: string): HeldLaunch {
  let resolve: (outcome: DecisionResult) => void = () => undefined;
  let settled = false;
  const afterDisclosure = new Promise<DecisionResult>((r) => { resolve = r; });
  const settle = (outcome: DecisionResult): void => { if (settled) return; settled = true; resolve(outcome); };
  return {
    result: { ok: false, reason: DISCLOSURE_PENDING(id), afterDisclosure },
    settle,
    abandon: () => settle({ ok: false, reason: LAUNCH_ABANDONED(id) }),
  };
}

/** REQ-TRACE-463: where the act succeeded but nothing was dispatched, the reason is reported on the action's result rather than dropped. */
export function dispatchNothingStarted(id: string, reason: string): string {
  return t('requirements.panesHost.movedAndNoRunBegan', { id, reason });
}
export const DISPATCH_NOTHING_STARTED = dispatchNothingStarted;

/**
 * REQ-TRACE-498's source row: the read-only sentence names the source and offers opening the artifact — never a
 * disabled field. The editor pane takes it as a value; this is the host's wording for the board's own case.
 */
export function readOnlyEditorRefusal(id: string, path: string): string {
  return t('requirements.panesHost.theRequirementSourceIsReadOnly', { id, path });
}

/** REQ-TRACE-370: a pane a caller attached first is never displaced, and the host says which of the five it has built. */
export function installedPanesSentence(keys: readonly PaneKey[], installed: (key: PaneKey) => boolean): string {
  const built = keys.filter((k) => installed(k));
  return built.length === 0
    ? t('requirements.panesHost.noPaneHasBeenOpenedYet')
    : t('requirements.panesHost.builtPanesEachWasConstructedThe', { built: built.map((k) => PANE_TITLE[k]).join(', ') });
}

/** The draft the create pane hands back, narrowed to what `requirements.source.write` carries in its one `document` string. */
export interface CreateDocument { readonly title: string; readonly prose: string; readonly kind: 'product' | 'technical'; readonly derivedFrom?: readonly string[]; readonly epic?: string; readonly priority?: string }
