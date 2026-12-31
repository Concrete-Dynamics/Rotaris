import { t } from '@rotaris/i18n';
import type { CriterionClaim, ProgressReport, ShapeAcceptOutcome, ShapeDrift, ShapeExportOutcome, ShapeView, SurveyPreview } from '@rotaris/contracts';
import { capList } from './adoption-model.js';

/**
 * PD-TRACE-002 — the survey strip's words, pure so a test reads them without drawing. Each control's description says
 * what it does: a survey consults a model and records nothing until its preview is accepted; a recording and an export
 * consult none.
 */
export const SURVEY_LABEL = () => t('requirements.shapeModel.surveyThisRepository');
export const RESURVEY_LABEL = () => t('requirements.shapeModel.surveyAgain');
export const SHAPE_RECORD_LABEL = () => t('requirements.shapeModel.recordCurrentState');
export const EXPORT_LABEL = () => t('requirements.shapeModel.exportToRepository');
export const ACCEPT_LABEL = () => t('requirements.shapeModel.acceptShape');
export const ANSWER_LABEL = () => t('requirements.shapeModel.sendCorrection');
export const DISCARD_LABEL = () => t('requirements.shapeModel.discard');
export const SURVEY_DESCRIPTION = () => t('requirements.shapeModel.anAgentReadsThisRepositoryWith');
export const SHAPE_RECORD_DESCRIPTION = () => t('requirements.shapeModel.takesTheRequirementsAsTheyNow');
export const EXPORT_DESCRIPTION = () => t('requirements.shapeModel.writesTheShapeToRotarisRequirements');
export const SURVEYING_SENTENCE = () => t('requirements.shapeModel.surveyingTheRepositoryTheAgentReads');
export const ANSWER_PLACEHOLDER = () => t('requirements.shapeModel.whatTheShapeMissedOrGot');

/** The state in one sentence (REQ-ADOPT-001). */
export function shapeSentence(view: ShapeView): string {
  if (view.state === 'none') {
    if (view.native) return t('requirements.shapeModel.theseRequirementsAreReadByThe');
    const n = view.detection.candidates.length;
    return n === 0 ? t('requirements.shapeModel.noRequirementsAreReadYetA') : t('requirements.shapeModel.noRequirementsAreReadYetLikely', { n });
  }
  if (view.state === 'unreadable') return t('requirements.shapeModel.theRepositorysShapeFileCannotBe', { origin: String(view.origin === 'repository'), reason: view.reason });
  const where = view.shape.stores.map((s) => s.dir).join(', ');
  const from = view.origin === 'repository' ? t('requirements.shapeModel.shapeFromTheRepository') : '';
  const delta = view.delta;
  const changes = delta === undefined ? 0 : delta.newIds.length + delta.changedIds.length + delta.removedIds.length;
  const fresh = delta === undefined || delta.newIds.length === 0 ? '' : t('requirements.shapeModel.new', { newIds: delta.newIds.slice(0, 5).join(', '), value: delta.newIds.length > 5 ? t('requirements.shapeModel.andMore', { n: delta.newIds.length - 5 }) : '' });
  const watch = view.watching ? '' : t('requirements.shapeModel.notWatchingForChangesReEvaluate');
  return t('requirements.shapeModel.countPluralOneOtherReadFrom', { count: view.count, where, from, value: changes === 0 ? '' : t('requirements.shapeModel.changesPluralOneOtherSince', { changes, acceptedAt: view.record?.acceptedAt ?? t('requirements.shapeModel.theRecord') }), fresh, watch });
}

export function driftCount(d: ShapeDrift): number {
  return d.mentionedCount + d.emptyCount + d.duplicates + d.malformed;
}

/** Clause 11: the drift, stated once, with its counts and files. */
export function driftSentence(d: ShapeDrift): string | null {
  if (driftCount(d) === 0) return null;
  const parts: string[] = [];
  if (d.mentionedCount > 0) parts.push(t('requirements.shapeModel.mentionedCountPluralOneOtherMentionedAnd', { mentionedCount: d.mentionedCount, capList: capList(d.mentionedOnly.slice(0, 5)), mentionedCount2: String(d.mentionedCount > 5) }));
  if (d.emptyCount > 0) parts.push(t('requirements.shapeModel.emptyCountPluralOneOtherNowYielding', { emptyCount: d.emptyCount, emptyDocuments: d.emptyDocuments.slice(0, 3).join(', '), emptyCount2: String(d.emptyCount > 3) }));
  if (d.duplicates > 0) parts.push(t('requirements.shapeModel.duplicatesPluralOneOtherDefinedA', { duplicates: d.duplicates }));
  if (d.malformed > 0) parts.push(t('requirements.shapeModel.definitionLinesWhoseIdentifierTheShape', { malformed: d.malformed }));
  return t('requirements.shapeModel.theDocumentsNoLongerFitThe', { parts: parts.join('; ') });
}

export function previewLead(p: SurveyPreview): string {
  const stores = p.stores.map((s) => t('requirements.shapeModel.requirementsPluralOneOtherInDocuments', { dir: s.dir, requirements: s.requirements, documents: s.documents, withStatus: String(s.withStatus > 0), withStatus2: s.withStatus, withCriteria: String(s.withCriteria > 0), withCriteria2: s.withCriteria })).join('; ');
  return t('requirements.shapeModel.proposedCountPluralOneOtherFrom', { count: p.count, stores });
}

export function previewWrites(p: SurveyPreview): string {
  const status = p.shape.stores.some((s) => s.status !== undefined);
  const criteria = p.shape.stores.some((s) => s.criteria);
  if (!status && !criteria) return t('requirements.shapeModel.theseDocumentsHaveNoPlaceFor');
  const what = [status ? t('requirements.shapeModel.aStatusWord') : '', criteria ? t('requirements.shapeModel.aCriterionsTick') : ''].filter((x) => x !== '').join(' and ');
  return t('requirements.shapeModel.acceptedTheBoardWritesIntoThese', { what });
}

export function acceptSentence(o: ShapeAcceptOutcome): string {
  return o.ok ? t('requirements.shapeModel.recordedNPluralOneOtherIn', { n: o.record.requirements.length, n2: o.record.documents.length }) : o.reason;
}
export function exportSentence(o: ShapeExportOutcome): string {
  return o.ok ? t('requirements.shapeModel.wasAtTheRepositoryRootCommit', { path: o.path, written: o.written }) : o.reason;
}

/** Clause 7: what accepting does with the criteria, said before it is taken. */
export function criteriaAcceptSentence(criteria: readonly CriterionClaim[] | undefined): string | null {
  if (criteria === undefined || criteria.length === 0) return null;
  const open = criteria.filter((c) => !c.checked);
  const met = open.filter((c) => c.claim === 'met').length;
  const unmet = open.filter((c) => c.claim === 'unmet').length;
  const unstated = open.filter((c) => c.claim === 'unstated').length;
  if (open.length === 0) return t('requirements.shapeModel.everyAcceptanceCriterionIsAlreadyTicked');
  const left = unmet + unstated;
  return t('requirements.shapeModel.acceptingTicksMetPluralOneOther', { met, value: left === 0 ? '' : t('requirements.shapeModel.leftPluralOneOtherLeftPlural', { left, value: [unmet > 0 ? t('requirements.shapeModel.reportedUnmet', { unmet }) : '', unstated > 0 ? t('requirements.shapeModel.notReported', { unstated }) : ''].filter((x) => x !== '').join(', ') }) });
}

export const CLAIM_WORD: Readonly<Record<CriterionClaim['claim'], string>> = Object.freeze({ get met() { return t('requirements.shapeModel.reportedMet'); }, get unmet() { return t('requirements.shapeModel.reportedUnmet2'); }, get unstated() { return t('requirements.shapeModel.notReported2'); } });

/**
 * REQ-ADOPT-026 (R-123, the owner, 2026-11-21: "the user needs to see where its at and how far it progressed"). A survey
 * reports through the board's progress protocol — `reading` while the script drafts a shape, then `adopting` with one
 * item per step the agent takes, labelled by its action (`read <path>`, `list <path>`, `grep …`, `propose`, `finish`),
 * at a position out of the step bound (REQ-TRACE-212, REQ-TRACE-213). Folded here into the survey's own stages, so the
 * strip says where the survey stands rather than only that it runs. Pure: the strip draws it, the test reads it.
 */
export type SurveyStage = 'draft' | 'read' | 'propose' | 'preview';
export const SURVEY_STAGES: readonly { readonly key: SurveyStage; readonly label: string }[] = [
  { key: 'draft', get label() { return t('requirements.shapeModel.draft'); } },
  { key: 'read', get label() { return t('requirements.shapeModel.read'); } },
  { key: 'propose', get label() { return t('requirements.shapeModel.propose'); } },
  { key: 'preview', get label() { return t('requirements.shapeModel.preview'); } },
];
export interface SurveyProgress {
  readonly stage: SurveyStage;
  /** Reading actions the agent has taken (list, read, grep). */
  readonly reads: number;
  /** Proposals the agent has made; the first is followed by at most three repairs (REQ-ADOPT-038). */
  readonly proposals: number;
  /** The last step's position and the step bound, where a step was reported. */
  readonly step: number;
  readonly total: number;
  /** The step in progress, in words. */
  readonly action: string;
  readonly path: string | undefined;
}
/** REQ-ADOPT-038: a first proposal and at most three repairs. */
export const SURVEY_PROPOSALS_MAX = 4;
const READING_ACTIONS = new Set(['read', 'list', 'grep']);

export function surveyProgressOf(reports: readonly ProgressReport[], continuing: boolean): SurveyProgress {
  let stage: SurveyStage = continuing ? 'propose' : 'draft';
  let reads = 0;
  let proposals = 0;
  let step = 0;
  let total = 0;
  let action = continuing ? t('requirements.shapeModel.readingYourCorrection') : t('requirements.shapeModel.starting');
  let path: string | undefined;
  for (const r of reports) {
    if (r.kind === 'phase') {
      if (r.phase === 'reading') { stage = 'draft'; action = t('requirements.shapeModel.draftingAShapeFromWhatThe'); path = undefined; }
      if (r.phase === 'adopting') { if (stage === 'draft') stage = 'read'; action = t('requirements.shapeModel.askingTheAgent'); path = undefined; }
      continue;
    }
    if (r.phase !== 'adopting') continue;
    step = r.position;
    total = r.total;
    const space = r.label.indexOf(' ');
    const verb = space === -1 ? r.label : r.label.slice(0, space);
    path = space === -1 ? undefined : r.label.slice(space + 1);
    if (READING_ACTIONS.has(verb)) {
      reads += 1;
      if (stage === 'draft') stage = 'read';
      action = verb === 'read' ? t('requirements.shapeModel.reading') : verb === 'list' ? t('requirements.shapeModel.listing') : t('requirements.shapeModel.searching');
    } else if (verb === 'propose') {
      proposals += 1;
      stage = 'propose';
      action = t('requirements.shapeModel.testingProposalOfAtMost', { proposals, surveyProposalsMax: SURVEY_PROPOSALS_MAX });
      path = undefined;
    } else if (verb === 'finish') {
      // A finish can be refused (nothing valid to finish with), so the stage stays where it is: the preview is
      // reached when the survey's answer arrives, and then the strip draws the preview itself.
      action = t('requirements.shapeModel.finishing');
      path = undefined;
    } else {
      action = t('requirements.shapeModel.thinking');
    }
  }
  return { stage, reads, proposals, step, total, action, path };
}

/** The elapsed time as m:ss, for the strip's clock. */
export function elapsedClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The figures beside the stages, in one line: what has been read, which proposal, which step. */
export function surveyFigures(p: SurveyProgress): string {
  const parts: string[] = [];
  if (p.reads > 0) parts.push(t('requirements.shapeModel.readingActions', { reads: p.reads }));
  if (p.proposals > 0) parts.push(t('requirements.shapeModel.proposalOfAtMost', { proposals: p.proposals, surveyProposalsMax: SURVEY_PROPOSALS_MAX }));
  if (p.step > 0) parts.push(t('requirements.shapeModel.stepOfAtMost', { step: p.step, total: p.total }));
  return parts.join(' · ');
}
