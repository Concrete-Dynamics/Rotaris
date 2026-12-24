import { t } from '@rotaris/i18n';
import type { BlockerPayload, BoardAction, DeliveryQueue, DisclosureState, LaunchPreview, QueueEntry, ReviewElementKey, ReviewPayload, ReviewSide } from '@rotaris/contracts';
import { REVIEW_DECISIONS, REVIEW_ELEMENTS } from '@rotaris/contracts';
import { blockerWording } from '@rotaris/ui-core';

/**
 * Part AP — the pure presentation the five panes render from (REQ-TRACE-380's rule applied to the panes: every input
 * supplied, nothing read). The review's twelve elements in REQ-TRACE-420's order with their own empty messages
 * (REQ-TRACE-421 reads the same words out), the claim/measurement split's two heading constants and attributions
 * (REQ-TRACE-419), the blocker's presentation as a function of the blocker value alone (REQ-TRACE-447/449/450/452),
 * the queue's wording (REQ-TRACE-482) and the disclosure's text (REQ-TRACE-472/474, 468).
 */

// ---- the review (REQ-TRACE-417..426) ----

/** REQ-TRACE-419: the two heading constants, used for the headings, every row's accessible name and the sweep. */
export const CLAIM_HEADING = () => t('requirements.panes.presentation.whatTheAgentClaimed');
export const MEASUREMENT_HEADING = () => t('requirements.panes.presentation.whatTheSystemMeasured');
export const WORK_HEADING = () => t('requirements.panes.presentation.theWork');
export const CLAIM_ATTRIBUTION = () => t('requirements.panes.presentation.theseAreTheAgentsOwnWords');
export const MEASUREMENT_ATTRIBUTION = () => t('requirements.panes.presentation.thisWasRunByTheSystem');

export interface ReviewElement {
  readonly key: ReviewElementKey;
  readonly side: ReviewSide;
  readonly label: string;
  /** The lines shown; empty ⇒ `empty` is shown instead (and read out, REQ-TRACE-421). */
  readonly lines: readonly string[];
  readonly empty: string;
  /** REQ-TRACE-417: a modified file opens as a difference view; the branch and the worktree navigate to the version-control view. */
  readonly links?: readonly { readonly label: string; readonly target: ReviewLink }[];
  /** REQ-TRACE-429: the proposals element's accept controls, one per proposal not yet accepted, in the file's order. */
  readonly offers?: readonly ProposalOffer[];
}
/** REQ-TRACE-428/429: one proposed technical requirement offered for acceptance — its position in the run's file, its title, its origin. */
export interface ProposalOffer {
  readonly index: number;
  readonly title: string;
  readonly origin: string;
  readonly unit: string;
  /** The control's text and accessible name. */
  readonly label: string;
}
/**
 * REQ-TRACE-428: the offer spells out, in prose, how the two kinds of artifact differ. Stated once on the proposals
 * element, above the proposals, and again in each acceptance's confirmation.
 */
export const PROPOSAL_DIFFERENCE = () => t('requirements.panes.presentation.anExecutionUnitExistsOnlyTo');
/** REQ-TRACE-428/429: what accepting one proposal does, stated before it is taken — its title, its origin, the difference. */
export function proposalConsequence(offer: Pick<ProposalOffer, 'title' | 'origin'>): string {
  return t('requirements.panes.presentation.acceptingWritesIntoThisProjectsOwn', { title: offer.title, origin: offer.origin, proposalDifference: PROPOSAL_DIFFERENCE() });
}
export type ReviewLink = { readonly kind: 'diff'; readonly path: string } | { readonly kind: 'git'; readonly sessionId?: string } | { readonly kind: 'session'; readonly sessionId: string };

const LABELS: Readonly<Record<ReviewElementKey, readonly [ReviewSide, string, string]>> = Object.freeze({
  get 'agent-summary'() { return ['claim', t('requirements.panes.presentation.agentSummary'), t('requirements.panes.presentation.theAgentWroteNoSummary')] as const; },
  get 'reported-risks'() { return ['claim', t('requirements.panes.presentation.reportedRisks'), t('requirements.panes.presentation.theAgentFlaggedNoRisks')] as const; },
  get 'completion-claim'() { return ['claim', t('requirements.panes.presentation.completionClaim'), t('requirements.panes.presentation.noCompletionClaimWasRecorded')] as const; },
  get 'checks-run'() { return ['measurement', t('requirements.panes.presentation.checksRun'), t('requirements.panes.presentation.noCheckWasRunForThis')] as const; },
  get 'verification'() { return ['measurement', t('requirements.panes.presentation.verification'), t('requirements.panes.presentation.noVerificationHasBeenRecorded')] as const; },
  get 'changed-files'() { return ['measurement', t('requirements.panes.presentation.changedFiles'), t('requirements.panes.presentation.theWorkModifiedNoFile')] as const; },
  get 'traceability-changes'() { return ['measurement', t('requirements.panes.presentation.traceabilityChanges'), t('requirements.panes.presentation.theWorkProducedNoTraceabilityChange')] as const; },
  get 'unmet-conditions'() { return ['measurement', t('requirements.panes.presentation.unmetCompletionConditions'), t('requirements.panes.presentation.everyCompletionConditionHolds')] as const; },
  get 'specification-version'() { return ['work', t('requirements.panes.presentation.specificationVersion'), t('requirements.panes.presentation.noSnapshotWasRecordedForThis')] as const; },
  get 'execution-units'() { return ['work', t('requirements.panes.presentation.executionUnits'), t('requirements.panes.presentation.noExecutionUnitWasRecorded')] as const; },
  get 'branch-and-worktree'() { return ['work', t('requirements.panes.presentation.branchAndWorktree'), t('requirements.panes.presentation.noBranchOrWorktreeHoldsThe')] as const; },
  get 'proposals'() { return ['work', t('requirements.panes.presentation.technicalRequirementsThisRunProposes'), t('requirements.panes.presentation.theRunPutForwardNoProposals')] as const; },
});

const short = (hash: string | null): string => (hash === null ? '—' : hash.slice(0, 8));

/** REQ-TRACE-420: the twelve elements in their fixed order, each carrying its own empty message; the three "always states something" elements always carry a line. */
export function reviewElements(p: ReviewPayload): readonly ReviewElement[] {
  const lines = (key: ReviewElementKey): { lines: string[]; links?: ReviewElement['links']; offers?: ReviewElement['offers'] } => {
    switch (key) {
      case 'agent-summary': return { lines: p.claim.summary === null || p.claim.summary.trim() === '' ? [] : p.claim.summary.split(/\r?\n/) };
      case 'reported-risks': return { lines: [...p.claim.risks] };
      case 'completion-claim': return { lines: [p.claim.completion.statement] };
      case 'checks-run': return { lines: p.measurement.checks.map((c) => `${c.name}: ${c.outcome}`) };
      case 'verification': return { lines: [p.measurement.verification] };
      case 'changed-files': return { lines: p.measurement.changedFiles.map((f) => `${f.path}${f.added === null && f.removed === null ? '' : ` +${f.added ?? '?'} −${f.removed ?? '?'}`}`), links: p.measurement.changedFiles.map((f) => ({ label: t('requirements.panes.presentation.openAsADifference', { path: f.path }), target: { kind: 'diff' as const, path: f.path } })) };
      case 'traceability-changes': return { lines: [...p.measurement.traceabilityChanges] };
      case 'unmet-conditions': return { lines: [...p.measurement.unmetConditions] };
      case 'specification-version': {
        const s = p.work.specification;
        return { lines: [s.snapshotHash === null ? t('requirements.panes.presentation.noSnapshotWasRecordedForThis2', { short: short(s.currentHash) }) : t('requirements.panes.presentation.snapshotCurrentTheRequirementChangedSince', { short: short(s.snapshotHash), value: s.snapshotAt === null ? '' : t('requirements.panes.presentation.taken', { snapshotAt: s.snapshotAt }), short2: short(s.currentHash), diverged: String(s.diverged) })] };
      }
      case 'execution-units': return { lines: p.work.units.map((u) => `${u.unit}: ${u.status}${u.outcome ? ` — ${u.outcome}` : ''}${u.sessionId ? t('requirements.panes.presentation.session', { sessionId: u.sessionId }) : ''}`), links: p.work.units.filter((u) => u.sessionId !== undefined).map((u) => ({ label: t('requirements.panes.presentation.openTheSessionOf', { unit: u.unit }), target: { kind: 'session' as const, sessionId: u.sessionId! } })) };
      case 'branch-and-worktree': return { lines: [...(p.work.branch === null ? [] : [t('requirements.panes.presentation.branch', { branch: p.work.branch })]), ...(p.work.worktree === null ? [] : [t('requirements.panes.presentation.worktree', { worktree: p.work.worktree })])], links: p.work.branch === null && p.work.worktree === null ? [] : [{ label: t('requirements.panes.presentation.openInTheVersionControlView'), target: { kind: 'git' as const } }] };
      case 'proposals': {
        if (p.work.proposalsState === 'unreadable') return { lines: [t('requirements.panes.presentation.theProposalsFileCouldNotBe')] };
        if (p.work.proposals.length === 0) return { lines: [] };
        // REQ-TRACE-428: the title, the origin, and the difference in prose; REQ-TRACE-429: one accept control per proposal still only proposed.
        // The origin named and confirmed is the payload's `origin`, the link the write makes; a run's own naming the store does
        // not hold is said beside it rather than offered as the link (fin41 review: the confirmation named the run's id and the
        // write linked the reviewed requirement).
        const named = (x: ReviewPayload['work']['proposals'][number]): string => (x.derivedFrom === '' || x.derivedFrom === x.origin ? '' : t('requirements.panes.presentation.theRunNamedWhichThisStore', { derivedFrom: x.derivedFrom }));
        return {
          lines: [PROPOSAL_DIFFERENCE(), ...p.work.proposals.map((x) => t('requirements.panes.presentation.derivedFromUnit', { title: x.title, origin: x.origin, unit: x.unit, named: named(x), value: x.acceptedAs === null ? '' : t('requirements.panes.presentation.acceptedAs', { acceptedAs: x.acceptedAs }), description: x.description }))],
          offers: p.work.proposals.flatMap((x, index) => (x.acceptedAs === null ? [{ index, title: x.title, origin: x.origin, unit: x.unit, label: t('requirements.panes.presentation.accept', { title: x.title }) }] : [])),
        };
      }
    }
  };
  return REVIEW_ELEMENTS.map((key) => {
    const [side, label, empty] = LABELS[key];
    const l = lines(key);
    return { key, side, label, lines: l.lines, empty, ...(l.links === undefined || l.links.length === 0 ? {} : { links: l.links }), ...(l.offers === undefined || l.offers.length === 0 ? {} : { offers: l.offers }) };
  });
}
/** REQ-TRACE-421: what is read out equals what is on screen — the element's lines, or its empty message. */
export function reviewElementDescription(e: ReviewElement): string {
  return e.lines.length === 0 ? e.empty : e.lines.join(' ');
}
/** REQ-TRACE-422: the six decisions in their fixed order with their labels (REQ-TRACE-382's rule: hyphens to spaces, a sentence). */
export function reviewDecisions(): readonly { readonly action: BoardAction; readonly label: string }[] {
  return REVIEW_DECISIONS.map((action) => ({ action, label: actionLabel(action) }));
}
export function actionLabel(action: BoardAction): string {
  const words = action.replace(/-/g, ' ');
  return words[0]!.toUpperCase() + words.slice(1);
}
/** REQ-TRACE-426: the one action the post-decision notice offers. */
export const RELOAD_REVIEW = () => t('requirements.panes.presentation.reloadTheReview');
/** REQ-TRACE-426: the notice once a decision is recorded — the payload on screen is the one it was taken against. */
export function decidedNotice(label: string, id: string): string {
  return t('requirements.panes.presentation.recordedForTheReviewYouWere', { label, id });
}

/**
 * What a decision came to, as the board's one write path answers it (REQ-TRACE-422/423). A decision that would start
 * a run — re-run, send-back — is held behind the launch's disclosure (REQ-TRACE-472): its first answer is that nothing
 * has been recorded YET, and `afterDisclosure` carries the rest — the act's own result once the disclosure is
 * accepted, or the abandonment. Without it the pane kept that first answer as a refusal after the decision had been
 * taken (`docs/archive/defects/a-review-decision-taken-through-the-disclosure-leaves-the-pane-saying-nothing-was-recorded.md`).
 */
export type DecisionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string; readonly afterDisclosure?: Promise<DecisionResult> };

/**
 * Follows a decision to its outcome. While the disclosure stands the pane is told the decision is waiting on it (the
 * sentence is the host's: nothing has been recorded yet); the outcome returned is what the disclosure came to.
 */
export async function followDecision(first: DecisionResult, onWaiting: (sentence: string) => void): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }> {
  let r = first;
  while (!r.ok && r.afterDisclosure !== undefined) {
    onWaiting(r.reason);
    r = await r.afterDisclosure;
  }
  return r.ok ? { ok: true } : { ok: false, reason: r.reason };
}
/**
 * What the blockers pane says about an answer: the sentence it is waiting on, or the refusal it quotes; never both.
 * `waiting` is a status (nothing was refused), `refusal` the alert (REQ-TRACE-454).
 */
export interface AnswerState { readonly waiting: string | null; readonly refusal: string | null }
/**
 * REQ-TRACE-453/454 with REQ-TRACE-472: the blockers pane's answer followed to what it came to. A resume that returns
 * the card to `ready` starts a run, so its first answer is the host's "nothing has been recorded yet", held behind the
 * disclosure. The pane is told it is WAITING while the disclosure stands; once the disclosure is accepted the answer
 * was taken and nothing is said; an abandonment, or a refusal, is quoted. Until 2026-10-02 the pane drew the first
 * answer as its refusal and kept it after the resume was taken
 * (`docs/archive/defects/a-blocker-resumed-through-the-disclosure-leaves-the-pane-saying-nothing-was-recorded.md`).
 */
export async function followAnswer(first: DecisionResult, onState: (state: AnswerState) => void): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }> {
  const r = await followDecision(first, (sentence) => onState({ waiting: sentence, refusal: null }));
  onState({ waiting: null, refusal: r.ok ? null : r.reason });
  return r;
}
/**
 * REQ-TRACE-453/447: the host re-reads the blocker once the answer was TAKEN, which for a resume held behind the
 * disclosure is when the disclosure is accepted, not when the first answer arrives. An abandoned or refused answer
 * changed nothing, so nothing is re-read.
 */
export async function rereadWhenTaken(first: DecisionResult, reread: () => void): Promise<void> {
  const r = await followDecision(first, () => undefined);
  if (r.ok) reread();
}
/** REQ-TRACE-425's two sentences. */
export const REVIEW_READING = () => t('requirements.panes.presentation.readingTheReview');
export const REVIEW_BUSY = () => t('requirements.panes.presentation.aReviewIsAlreadyBeingRead');

// ---- blockers (REQ-TRACE-445..454) ----

export type AnswerPath = 'choose' | 'navigate' | 'resume' | 'inspect';
export interface BlockerPresentation {
  readonly heading: string;
  readonly lead: string;
  readonly reason: string;
  readonly options: readonly { readonly key: string; readonly label: string; readonly consequence: string | null }[];
  readonly blockingIds: readonly string[];
  readonly paths: readonly AnswerPath[];
  readonly navigable: boolean;
  readonly sideBySide: boolean;
  readonly runSessionId: string | null;
  readonly returnTo: string | null;
}
/** REQ-TRACE-448: the four named controls. */
export const PATH_LABELS: Readonly<Record<AnswerPath, string>> = Object.freeze({ get choose() { return t('requirements.panes.presentation.choose'); }, get navigate() { return t('requirements.panes.presentation.goToTheBlockingRequirement'); }, get resume() { return t('requirements.panes.presentation.clearTheBlocker'); }, get inspect() { return t('requirements.panes.presentation.openTheRunThatFailed'); } });
/** REQ-TRACE-447's positive statement where nothing holds the requirement. */
export const nothingHolds = (id: string): string => t('requirements.panes.presentation.nothingIsHolding', { id });
/** REQ-TRACE-452: the presentation is a function of the blocker value alone; option labels, reasons and consequences are the engine's, a missing label title-cased from its key. */
export function blockerPresentation(p: BlockerPayload): BlockerPresentation | null {
  const b = p.blocker;
  if (b === null) return null;
  const w = blockerWording(b.kind);
  return {
    heading: w.heading, lead: w.lead, reason: b.reason,
    options: b.options.map((o) => ({ key: o.key, label: o.label ?? o.key.split(/[-_\s]+/).filter(Boolean).map((x) => x[0]!.toUpperCase() + x.slice(1)).join(' '), consequence: o.consequence ?? null })),
    blockingIds: b.blockingIds, paths: p.answerPaths, navigable: b.blockingIds.length > 0, sideBySide: b.kind === 'conflict', runSessionId: b.runSessionId, returnTo: p.returnTo,
  };
}

// ---- the queue (REQ-TRACE-478..483) ----

/** REQ-TRACE-482's explicit wording, stated before the control is used and after. */
export const QUEUE_WORDING = Object.freeze({
  get automaticOn() { return t('requirements.panes.presentation.automaticSchedulingIsOnTheSystem'); },
  get automaticOff() { return t('requirements.panes.presentation.automaticSchedulingIsOffNothingBegins'); },
  get stop() { return t('requirements.panes.presentation.stoppingPreventsAnythingNewFromBeginning'); },
  get stopped() { return t('requirements.panes.presentation.theQueueIsStoppedNothingNew'); },
  get empty() { return t('requirements.panes.presentation.nothingIsQueuedAndNothingIs'); },
  get concurrency() { return t('requirements.panes.presentation.unitsThatMayRunAtOnce'); },
});
/** REQ-TRACE-481: the widget's own ceiling. */
export const CONCURRENCY_CEILING = 64;
export function clampConcurrency(n: number): number {
  return Math.min(CONCURRENCY_CEILING, Math.max(1, Math.floor(Number.isFinite(n) ? n : 1)));
}
export interface QueueRow { readonly entry: QueueEntry; readonly state: string; readonly reason: string | null; readonly waitingOnPerson: boolean; readonly sessionId?: string; readonly undisclosed: boolean }
/** REQ-TRACE-478: the scheduler's order untouched; REQ-TRACE-466's statement joined from the cards; an undisclosed launch is the one deferral the user can answer here. */
export function queueRows(queue: DeliveryQueue, cards: readonly { readonly id: string; readonly run?: { readonly sessionId?: string; readonly waitingOnPerson: boolean } }[]): readonly QueueRow[] {
  return queue.entries.map((entry) => {
    const card = cards.find((c) => c.id === entry.id);
    const reason = entry.reason ?? null;
    return { entry, state: entry.state === 'executing' ? t('requirements.panes.presentation.executing') : entry.state === 'next' ? t('requirements.panes.presentation.next') : t('requirements.panes.presentation.deferred'), reason, waitingOnPerson: card?.run?.waitingOnPerson ?? false, ...(card?.run?.sessionId === undefined ? {} : { sessionId: card.run.sessionId }), undisclosed: reason !== null && /have not been disclosed/.test(reason) };
  });
}
/** REQ-TRACE-466's announced form: the run to be opened and, where known, the unit. */
export function waitingStatement(id: string, unit: string | undefined, sessionId: string | undefined): string {
  return t('requirements.panes.presentation.isWaitingOnAPersonOpen', { id, value: unit ? t('requirements.panes.presentation.unit', { unit }) : '', value2: sessionId ? t('requirements.panes.presentation.inSession', { sessionId }) : '' });
}

// ---- the disclosure (REQ-TRACE-470..474, 467/468) ----

/**
 * REQ-TRACE-472/474: the dialog is shown only when due; the other states carry their payload silently. `accepted` is a
 * plain acceptance given earlier in this launch, which suppresses the disclosure for the remainder of it.
 */
export function disclosureFor(preview: LaunchPreview): { readonly show: boolean; readonly payload: DisclosureState } {
  switch (preview.disclosure) {
    case 'due': return { show: true, payload: 'accepted' };
    case 'accepted': return { show: false, payload: 'accepted' };
    case 'suppressed': return { show: false, payload: 'suppressed' };
    case 'off': return { show: false, payload: 'off' };
    case 'unattended': return { show: false, payload: 'suppressed' };
  }
}
/** REQ-TRACE-468: an unlimited wait is rendered as one, never as the number zero. */
export function approvalWaitSentence(w: LaunchPreview['approvalWait']): string {
  return w.unlimited ? t('requirements.panes.presentation.anApprovalOrAQuestionWaits') : t('requirements.panes.presentation.anApprovalOrAQuestionWaits2', { seconds: w.seconds });
}
/** REQ-TRACE-472: what the run receives, the worktree it is confined to, and when it begins — the lines the dialog states before anything happens. */
export function disclosureLines(preview: LaunchPreview): readonly string[] {
  const permissions = preview.permissions === 'permissive'
    ? t('requirements.panes.presentation.thisRunReceivesThePermissivePermission')
    : t('requirements.panes.presentation.thisRunReceivesTheWorkspacesOwn');
  const where = t('requirements.panes.presentation.itIsConfinedToTheWorktree', { worktreePath: preview.worktreePath, branch: preview.branch, unit: preview.unit });
  const when = preview.repository.ok ? (preview.startsNow ? t('requirements.panes.presentation.itBeginsAsSoonAsYou') : t('requirements.panes.presentation.itIsQueued', { deferredReason: preview.deferredReason ?? t('requirements.panes.presentation.theSchedulerDecidesWhenItBegins') })) : preview.repository.reason;
  return [permissions, where, approvalWaitSentence(preview.approvalWait), when];
}
export const DISCLOSURE_TITLE = () => t('requirements.panes.presentation.beforeThisRunStarts');
export const DISCLOSURE_ACCEPT = () => t('requirements.panes.presentation.startTheRun');
export const DISCLOSURE_ACCEPT_ALWAYS = () => t('requirements.panes.presentation.startAndDoNotShowThis');
export const DISCLOSURE_ABANDON = () => t('requirements.panes.presentation.abandon');
