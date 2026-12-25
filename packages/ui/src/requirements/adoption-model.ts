import { t } from '@rotaris/i18n';
import type { AdoptionDelta, AdoptionOutcome, AdoptionView } from '@rotaris/contracts';

/**
 * Domain 22 (PD-TRACE-001) — the adoption strip's words, pure so a test reads them without drawing (REQ-ADOPT-001,
 * REQ-ADOPT-002, REQ-ADOPT-004, REQ-ADOPT-023). Each control's description says what it does: a run consults a model,
 * a recording consults none, the layout choice writes `rotaris-traceability.json`.
 */
export const RUN_LABEL = () => t('requirements.adoptionModel.runAdoption');
export const RERUN_LABEL = () => t('requirements.adoptionModel.reRunAdoption');
export const RECORD_LABEL = () => t('requirements.adoptionModel.recordCurrentState');
export const LAYOUT_LABEL = () => t('requirements.adoptionModel.writeLayoutFile');
export const RUN_DESCRIPTION = () => t('requirements.adoptionModel.detectsThisProjectsRequirementsLayoutAsks');
export const RECORD_DESCRIPTION = () => t('requirements.adoptionModel.recordsTheRequirementsAsTheyNow');
export const LAYOUT_DESCRIPTION = () => t('requirements.adoptionModel.withThisSetTheNextRun');
export const RUNNING_SENTENCE = () => t('requirements.adoptionModel.adoptionInProgress');
/** At most this many identifiers per list; the rest are counted. */
export const LIST_CAP = 20;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** REQ-ADOPT-001: the state in one sentence. */
export function adoptionSentence(view: AdoptionView): string {
  if (view.state === 'not-adopted') {
    const n = view.detection.candidates.length;
    return n === 0 ? t('requirements.adoptionModel.notAdoptedNoCandidateRequirementsStore') : t('requirements.adoptionModel.notAdoptedFound', { plural: plural(n, t('requirements.adoptionModel.candidateRequirementsStore'), t('requirements.adoptionModel.candidateRequirementsStores')) });
  }
  if (view.state === 'unreadable') return t('requirements.adoptionModel.theAdoptionRecordCannotBeUsed', { reason: view.reason });
  const { delta, record } = view;
  const changes = delta.newIds.length + delta.changedIds.length + delta.removedIds.length;
  const where = t('requirements.adoptionModel.requirementsIn', { idPrefix: record.adapter.idPrefix, storeDir: record.adapter.storeDir });
  if (changes === 0) return t('requirements.adoptionModel.adoptedNoChangeSince', { where, recordedAt: record.recordedAt });
  // REQ-ADOPT-023: new requirements are the headline, named in the sentence itself.
  const fresh = delta.newIds.length === 0 ? '' : t('requirements.adoptionModel.new', { newIds: delta.newIds.slice(0, 5).join(', '), value: delta.newIds.length > 5 ? t('requirements.adoptionModel.andMore', { n: delta.newIds.length - 5 }) : '' });
  return t('requirements.adoptionModel.adoptedSince', { where, plural: plural(changes, 'change', 'changes'), recordedAt: record.recordedAt, fresh });
}

export function capList(ids: readonly string[]): string {
  return ids.length <= LIST_CAP ? ids.join(', ') : t('requirements.adoptionModel.andMore2', { ids: ids.slice(0, LIST_CAP).join(', '), n: ids.length - LIST_CAP });
}

/** REQ-ADOPT-023: new first, then changed, then removed; an empty list is not drawn. */
export function deltaLines(delta: AdoptionDelta): readonly { readonly kind: 'new' | 'changed' | 'removed'; readonly label: string; readonly ids: string }[] {
  return [
    { kind: 'new' as const, label: t('requirements.adoptionModel.new2'), list: delta.newIds },
    { kind: 'changed' as const, label: t('requirements.adoptionModel.changed'), list: delta.changedIds },
    { kind: 'removed' as const, label: t('requirements.adoptionModel.removed'), list: delta.removedIds },
  ].filter((l) => l.list.length > 0).map((l) => ({ kind: l.kind, label: `${l.label} (${l.list.length})`, ids: capList(l.list) }));
}

/** REQ-ADOPT-004: the outcome that replaces the in-flight line. */
export function outcomeSentence(outcome: AdoptionOutcome): string {
  if (!outcome.ok) return outcome.reason;
  const r = outcome.record;
  const layout = outcome.layoutFile === 'written' ? ' rotaris-traceability.json was written.' : outcome.layoutFile === 'kept' ? ' rotaris-traceability.json already exists and was kept.' : '';
  return t('requirements.adoptionModel.recordedInFrom', { plural: plural(r.requirements.length, t('requirements.adoptionModel.requirement', { idPrefix: r.adapter.idPrefix }), t('requirements.adoptionModel.requirements', { idPrefix: r.adapter.idPrefix })), plural2: plural(r.documents.length, 'document', 'documents'), storeDir: r.adapter.storeDir, layout });
}
