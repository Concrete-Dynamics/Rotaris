import { formatDate, t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PROPOSAL_STATUSES,
  type ImprovementArtifactRecord,
  type ImprovementProposal,
  type ImprovementRollbackPreview,
  type ImprovementRollbackResult,
  type ProposalStatus,
  type RecordedImprovementVersion,
} from '@rotaris/contracts';
import type { LibraryTabProps } from './types.js';
import {
  Button as DesignButton,
  Checkbox as DesignCheckbox,
  EmptyState as DesignEmptyState,
  Input as DesignInput,
  Table as DesignTable,
  Tag as DesignTag,
  TextArea as DesignTextArea,
  layoutContractAttributes,
  type UiLayoutContract,
} from '../design-system/index.js';
import { useShellState } from '../shell-state.js';
import { startRetrospective } from '../workspace-host.js';
import { PROPOSAL_STATUS_WORDS } from '../state-words.js';

/**
 * PD-LIBRARY-002's gesture, on the first of its three surfaces. Revision 2, clause (e) (OQ-236): it is unavailable only
 * while a retrospective is already queued or running in this workspace, and says so; a post-run analysis never rests
 * it, because a press then queues behind that analysis on REQ-LIBRARY-123's FIFO, as the palette's always did.
 * Everything the gesture can be refused for afterwards (no model configured, nothing in the workspace to read, a
 * retrospective that became pending since the button was drawn) arrives as a notice.
 *
 * FALSIFIED 2026-10-13, kept beside its replacement: "It is disabled only while an analysis is already running — one
 * FIFO orders both passes (REQ-LIBRARY-123), so a second gesture would queue rather than start". Queueing was the reason
 * NOT to disable it: REQ-LIBRARY-125 lets no control be disabled while analysis runs, and the palette queued anyway
 * (`docs/archive/defects/the-retrospective-start-gesture-is-disabled-while-any-analysis-runs.md`).
 */
export const RETROSPECTIVE_LABEL = () => t('library.proposalsTab.runRetrospective');

/** The proposals surface stays inside the view and never scrolls the window; published by the one publisher. */
export const PROPOSALS_LAYOUT: UiLayoutContract = {
  id: 'library-proposals',
  relations: [{ kind: 'containment' }, { kind: 'viewport-scroll', axis: 'both', expected: false }],
};
export const RETROSPECTIVE_DESCRIPTION = () => t('library.proposalsTab.lookBackOverThisWorkspacesOwn');
/** PD-LIBRARY-002 revision 2 (e): the reason the gesture states while a retrospective is queued or running. */
export const RETROSPECTIVE_BUSY_REASON = () => t('library.proposalsTab.aRetrospectiveIsAlreadyQueuedOr');

/**
 * The retrospective's start gesture, as the Library tab and the Overview card both draw it: one component, so the two
 * surfaces cannot disagree about when it rests (PD-LIBRARY-002 revision 2, clause (e)).
 */
export function RetrospectiveGesture({ className, testId }: { readonly className: string; readonly testId: string }) {
  const pending = useShellState(retrospectivePendingOf);
  return <RetrospectiveGestureButton className={className} testId={testId} pending={pending} />;
}

/** What rests the gesture: a pending retrospective in this window's workspace, and never `active` alone. */
export const retrospectivePendingOf = (state: { readonly improvementAnalysis: { readonly retrospectivePending?: boolean } }): boolean =>
  state.improvementAnalysis.retrospectivePending === true;

/** The gesture as drawn for a given state — split out so the rule is readable without a store. */
export function RetrospectiveGestureButton({ className, testId, pending }: { readonly className: string; readonly testId: string; readonly pending: boolean }) {
  return (
    <DesignButton type="button" className={className} data-testid={testId} disabled={pending} aria-disabled={pending}
      title={pending ? RETROSPECTIVE_BUSY_REASON() : RETROSPECTIVE_DESCRIPTION()} onClick={() => { startRetrospective(); }}>{RETROSPECTIVE_LABEL()}</DesignButton>
  );
}

/**
 * PD-LIBRARY-002 revision 2, clause (g) (OQ-236), narrowing REQ-LIBRARY-109: the proposals card's note and empty label
 * name both sources, since the card lists retrospective proposals beside the per-run collector's.
 */
export const PROPOSALS_NOTE = () => t('library.proposalsTab.evidenceBackedSuggestionsFromTheImprovement');
export const PROPOSALS_EMPTY_LABEL = () => t('library.proposalsTab.noProposalsYetTheyAppearHere');

export interface ImprovementHistoryPayload {
  readonly versions: readonly RecordedImprovementVersion[];
  readonly skipped: readonly number[];
  readonly versionsPruned: number;
  readonly versionsNeverRecorded: number;
}

export interface ProposalMutationResult {
  readonly record: ImprovementArtifactRecord;
  readonly changed: boolean;
}

export interface ProposalReviewResult extends ProposalMutationResult {
  readonly previous: ProposalStatus;
  readonly current: ProposalStatus;
}

export interface ProposalsTabProps extends LibraryTabProps {
  readonly focusedProposalId?: string | null;
  readonly onConsumeFocusedProposal?: () => void;
  readonly onRead: () => Promise<{ ok: true; records: readonly ImprovementArtifactRecord[] } | { ok: false; reason: string }>;
  /** Optional observer so the shell's live tab-count cache (PD-LIBRARY-006) reuses what this tab already read. */
  readonly onLoaded?: ((records: readonly ImprovementArtifactRecord[]) => void) | undefined;
  readonly onHistory: (artifactId: string) => Promise<{ ok: true; history: ImprovementHistoryPayload } | { ok: false; reason: string }>;
  readonly onReview: (artifactId: string, proposalId: string, status: ProposalStatus, expectedVersionsDue: number) => Promise<{ ok: true; result: ProposalReviewResult } | { ok: false; reason: string }>;
  readonly onEdit: (artifactId: string, proposalId: string, summary: string, recommendedAction: string, expectedVersionsDue: number) => Promise<{ ok: true; result: ProposalMutationResult } | { ok: false; reason: string }>;
  readonly onDelete: (artifactId: string, proposalId: string, expectedVersionsDue: number) => Promise<{ ok: true; result: ProposalMutationResult } | { ok: false; reason: string }>;
  readonly onExport: (artifactId?: string) => Promise<{ ok: true; cancelled: boolean; destination?: string } | { ok: false; reason: string }>;
  readonly onStart?: (artifactId: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly onRollbackPreview?: (artifactId: string) => Promise<{ ok: true; preview: ImprovementRollbackPreview } | { ok: false; reason: string }>;
  readonly onRollback?: (artifactId: string, force: boolean) => Promise<{ ok: true; result: ImprovementRollbackResult } | { ok: false; reason: string }>;
}

export interface ProposalRow {
  readonly artifactId: string;
  readonly versionsDue: number;
  readonly proposal: ImprovementProposal;
}

export const categoryLabel = (value: string): string => value.replaceAll('_', ' ');
export const statusLabel = (value: ProposalStatus): string => PROPOSAL_STATUS_WORDS[value];

export function relativeCreatedLabel(value: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - new Date(value).getTime()) / 1_000));
  if (seconds < 60) return t('library.proposalsTab.now');
  if (seconds < 3_600) return t('library.proposalsTab.minutes', { n: Math.floor(seconds / 60) });
  if (seconds < 86_400) return t('library.proposalsTab.hours', { n: Math.floor(seconds / 3_600) });
  return t('library.proposalsTab.days', { n: Math.floor(seconds / 86_400) });
}

export function proposalRows(records: readonly ImprovementArtifactRecord[]): readonly ProposalRow[] {
  return records.flatMap((record) => record.artifact.proposals.map((proposal) => ({ artifactId: record.artifact.artifact_id, versionsDue: record.versions_due, proposal })));
}

export function proposalMatches(row: ProposalRow, query: string): boolean {
  if (query === '') return true;
  const proposal = row.proposal;
  return `${proposal.summary} ${proposal.category} ${proposal.status} ${proposal.recommended_action}`.toLowerCase().includes(query);
}

/** REQ-LIBRARY-166: an improvement-artifact row matches the folded search query on its artifact id. */
export function improvementArtifactMatches(record: ImprovementArtifactRecord, query: string): boolean {
  if (query === '') return true;
  return record.artifact.artifact_id.toLowerCase().includes(query);
}

/**
 * PD-LIBRARY-006: exact count for the Improvement proposals tab while a query applies — improvement-artifact
 * rows matched on their id (REQ-LIBRARY-166) plus proposal rows matched under REQ-LIBRARY-104, counted
 * independent of any artifact selection.
 */
export function countProposalMatches(records: readonly ImprovementArtifactRecord[], query: string): number {
  const artifactCount = records.filter((record) => improvementArtifactMatches(record, query)).length;
  const proposalCount = proposalRows(records).filter((row) => proposalMatches(row, query)).length;
  return artifactCount + proposalCount;
}

export function artifactCounts(record: ImprovementArtifactRecord): string {
  const counts = new Map(PROPOSAL_STATUSES.map((status) => [status, 0]));
  for (const proposal of record.artifact.proposals) counts.set(proposal.status, (counts.get(proposal.status) ?? 0) + 1);
  const labels = PROPOSAL_STATUSES.flatMap((status) => {
    const count = counts.get(status) ?? 0;
    return count === 0 ? [] : [`${count} ${statusLabel(status)}`];
  });
  return labels.length === 0 ? t('library.proposalsTab.noProposals') : labels.join(' · ');
}

export function rollbackLabel(record: ImprovementArtifactRecord): string {
  return record.artifact.checkpoints.some((checkpoint) => checkpoint.kind === 'pre_improvement') ? t('library.proposalsTab.rollbackPointRecorded') : t('library.proposalsTab.noRollbackPoint');
}

export function ProposalDecisionDialog({ proposal, status, onConfirm, onCancel }: { proposal: ImprovementProposal; status: ProposalStatus; onConfirm: () => void; onCancel: () => void }) {
  const titles: Record<ProposalStatus, string> = {
    approved: t('library.proposalsTab.approveProposal'),
    rejected: t('library.proposalsTab.rejectProposal'),
    deferred: t('library.proposalsTab.deferProposal'),
    pending_review: t('library.proposalsTab.resetProposalToPendingReview'),
  };
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog proposal-dialog" role="alertdialog" aria-modal="true" aria-labelledby="proposal-decision-title">
        <h2 id="proposal-decision-title" className="dialog-title">{titles[status]}</h2>
        <p className="dialog-body">{proposal.summary}</p>
        <p className="dialog-body">{t('library.proposalsTab.category', { categoryLabel: categoryLabel(proposal.category) })}</p>
        <p className="dialog-body">{t('library.proposalsTab.thisRecordsAReviewDecisionIt')}</p>
        <div className="dialog-actions">
          <DesignButton type="button" className="btn btn-secondary" autoFocus onClick={onCancel}>{t('common.cancel')}</DesignButton>
          <DesignButton type="button" className="btn btn-primary" onClick={onConfirm}>{t('library.proposalsTab.yes')}</DesignButton>
        </div>
      </div>
    </div>
  );
}

function ProposalEditor({ proposal, onSave, onCancel }: { proposal: ImprovementProposal; onSave: (summary: string, action: string) => void; onCancel: () => void }) {
  const [summary, setSummary] = useState(proposal.summary);
  const [action, setAction] = useState(proposal.recommended_action);
  const summaryError = summary.trim() === '';
  const actionError = !summaryError && action.trim() === '';
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog proposal-dialog proposal-dialog--edit" role="dialog" aria-modal="true" aria-labelledby="proposal-edit-title">
        <h2 id="proposal-edit-title" className="dialog-title">{t('library.proposalsTab.editImprovementProposal')}</h2>
        <label className="field"><span className="field-label">{t('library.proposalsTab.summary')}</span><DesignInput className="input" aria-label={t('library.proposalsTab.proposalSummary')} value={summary} onChange={(event) => setSummary(event.currentTarget.value)} /></label>
        <label className="field"><span className="field-label">{t('library.proposalsTab.recommendedAction')}</span><DesignTextArea className="input proposal-dialog__action" aria-label={t('library.proposalsTab.proposalRecommendedAction')} value={action} onChange={(event) => setAction(event.currentTarget.value)} /></label>
        <div className="proposal-dialog__validation" role="status">{summaryError ? t('library.proposalsTab.summaryCannotBeEmpty') : actionError ? t('library.proposalsTab.recommendedActionCannotBeEmpty') : ''}</div>
        <div className="dialog-actions">
          <DesignButton type="button" className="btn btn-secondary" onClick={onCancel}>{t('common.cancel')}</DesignButton>
          <DesignButton type="button" className="btn btn-primary" disabled={summaryError || actionError} onClick={() => onSave(summary.trim(), action.trim())}>{t('library.proposalsTab.saveChanges')}</DesignButton>
        </div>
      </div>
    </div>
  );
}

function DeleteDialog({ proposal, onConfirm, onCancel }: { proposal: ImprovementProposal; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog proposal-dialog" role="alertdialog" aria-modal="true" aria-labelledby="proposal-delete-title">
        <h2 id="proposal-delete-title" className="dialog-title">{t('library.proposalsTab.deleteProposal')}</h2>
        <p className="dialog-body">{proposal.summary}</p>
        <p className="dialog-body">{t('library.proposalsTab.thisPermanentlyRemovesTheProposalThis')}</p>
        <div className="dialog-actions">
          <DesignButton type="button" className="btn btn-secondary" autoFocus onClick={onCancel}>{t('common.cancel')}</DesignButton>
          <DesignButton type="button" className="btn btn-warning" onClick={onConfirm}>{t('library.proposalsTab.yes')}</DesignButton>
        </div>
      </div>
    </div>
  );
}

function RollbackDialog({ preview, busy, onConfirm, onCancel }: { preview: ImprovementRollbackPreview; busy: boolean; onConfirm: (force: boolean) => void; onCancel: () => void }) {
  const [force, setForce] = useState(false);
  const refused = preview.blocked_reason !== null && !preview.dirty_only;
  const canConfirm = !refused && (preview.blocked_reason === null || force);
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog proposal-dialog proposal-dialog--rollback" role="alertdialog" aria-modal="true" aria-labelledby="proposal-rollback-title">
        <h2 id="proposal-rollback-title" className="dialog-title">{t('library.proposalsTab.rollBackImprovement')}</h2>
        {preview.blocked_reason !== null && <p className="dialog-body proposal-dialog__warning" role="alert">{preview.blocked_reason}</p>}
        {preview.entries.length === 0 && preview.blocked_reason === null
          ? <p className="dialog-body">{t('library.proposalsTab.thisRollbackWouldChangeNothing')}</p>
          : preview.entries.length > 0 && <div className="proposal-dialog__paths"><span className="field-label">{t('library.proposalsTab.workspaceChanges')}</span>{preview.entries.map((entry) => <div key={entry.path}><DesignTag kind="outline">{entry.action}</DesignTag><span className="mono">{entry.path}</span></div>)}</div>}
        {preview.dirty.length > 0 && <div className="proposal-dialog__paths"><span className="field-label">{t('library.proposalsTab.workMadeSinceTheRun', { n: preview.dirty.length })}</span>{preview.dirty.map((path) => <div key={path}><span className="mono">{path}</span></div>)}</div>}
        {preview.dirty_only && <DesignCheckbox checked={force} onChange={(event) => setForce(event.currentTarget.checked)} label={t('library.proposalsTab.overwriteWorkMadeSinceTheImprovement')} />}
        <div className="dialog-actions">
          <DesignButton type="button" className="btn btn-secondary" autoFocus disabled={busy} onClick={onCancel}>{t('common.cancel')}</DesignButton>
          {!refused && <DesignButton type="button" className="btn btn-warning" disabled={!canConfirm || busy} onClick={() => onConfirm(force)}>{t('library.proposalsTab.confirmRollback')}</DesignButton>}
        </div>
      </div>
    </div>
  );
}

export function ProposalsTab(props: ProposalsTabProps) {
  const { focusedProposalId, onConsumeFocusedProposal, onHistory, onLoaded, onRead, revision } = props;
  const [records, setRecords] = useState<readonly ImprovementArtifactRecord[]>([]);
  const [selectedArtifact, setSelectedArtifact] = useState<string | null>(null);
  const [selectedProposal, setSelectedProposal] = useState<string | null>(null);
  const [history, setHistory] = useState<ImprovementHistoryPayload | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState<ProposalStatus | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [rollbackPreview, setRollbackPreview] = useState<ImprovementRollbackPreview | null>(null);
  const selectedRowRef = useRef<HTMLTableRowElement | null>(null);

  const read = async () => {
    const result = await props.onRead();
    if (!result.ok) { setRecords([]); setError(result.reason); return; }
    setError(null);
    setRecords(result.records);
    onLoaded?.(result.records);
    setSelectedArtifact((current) => current !== null && result.records.some((record) => record.artifact.artifact_id === current)
      ? current : result.records[0]?.artifact.artifact_id ?? null);
  };

  useEffect(() => { let live = true; void onRead().then((result) => { if (!live) return; if (!result.ok) { setRecords([]); setError(result.reason); return; } setError(null); setRecords(result.records); onLoaded?.(result.records); setSelectedArtifact((current) => current !== null && result.records.some((record) => record.artifact.artifact_id === current) ? current : result.records[0]?.artifact.artifact_id ?? null); }); return () => { live = false; }; }, [onLoaded, onRead, revision]);

  const visibleArtifacts = useMemo(() => records.filter((record) => improvementArtifactMatches(record, props.query)), [records, props.query]);
  const allRows = useMemo(() => proposalRows(records), [records]);
  const visibleRows = useMemo(() => allRows.filter((row) => (selectedArtifact === null || row.artifactId === selectedArtifact) && proposalMatches(row, props.query)), [allRows, props.query, selectedArtifact]);
  const chosenRow = visibleRows.find((row) => row.proposal.id === selectedProposal) ?? visibleRows[0] ?? null;
  const chosenRecord = records.find((record) => record.artifact.artifact_id === selectedArtifact) ?? null;

  useEffect(() => {
    const focus = focusedProposalId;
    if (!focus) return;
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      const row = allRows.find((candidate) => candidate.proposal.id === focus);
      if (row) { setSelectedArtifact(row.artifactId); setSelectedProposal(focus); requestAnimationFrame(() => selectedRowRef.current?.scrollIntoView({ block: 'nearest' })); }
    onConsumeFocusedProposal?.();
    });
    return () => { live = false; };
  }, [allRows, focusedProposalId, onConsumeFocusedProposal]);

  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      if (!selectedArtifact) { setHistory(null); setSelectedVersion(null); return; }
    void onHistory(selectedArtifact).then((result) => {
        if (!live) return;
        if (!result.ok) { setHistory(null); setError(result.reason); return; }
        setHistory(result.history);
        setSelectedVersion((current) => result.history.versions.some((version) => version.version === current) ? current : result.history.versions[0]?.version ?? null);
      });
    });
    return () => { live = false; };
  }, [onHistory, revision, selectedArtifact, chosenRecord?.versions_due]);

  const mutate = async (work: () => Promise<{ ok: true } | { ok: false; reason: string }>) => {
    setBusy(true);
    const result = await work();
    setBusy(false);
    if (!result.ok) { setError(result.reason); return; }
    await read();
  };
  const review = (status: ProposalStatus) => {
    if (!chosenRow) return;
    void mutate(async () => {
      const result = await props.onReview(chosenRow.artifactId, chosenRow.proposal.id, status, chosenRow.versionsDue);
      return result.ok ? { ok: true } : result;
    });
    setDecision(null);
  };
  const previewRollback = async (artifactId: string) => {
    if (!props.onRollbackPreview) return;
    setBusy(true);
    const result = await props.onRollbackPreview(artifactId);
    setBusy(false);
    if (!result.ok) { setError(result.reason); return; }
    setRollbackPreview(result.preview);
  };

  const selectedHistory = history?.versions.find((version) => version.version === selectedVersion) ?? null;
  const checkpoint = chosenRecord?.artifact.checkpoints.find((item) => item.kind === 'pre_improvement') ?? null;
  return (
    <section className="library-proposals" aria-label={t('common.improvementProposals')} data-testid="library-proposals" {...layoutContractAttributes(PROPOSALS_LAYOUT)}>
      <div className="library-proposals__toolbar">
        <span className="card-meta">{t('library.proposalsTab.workspaceScopedReviewRecordsStayAvailable')}</span>
        <div className="library-proposals__toolbar-actions">
          <RetrospectiveGesture className="btn btn-secondary btn-compact" testId="library-retrospective" />
          <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={busy} onClick={() => { void props.onExport(); }}>{t('library.proposalsTab.exportAll')}</DesignButton>
        </div>
      </div>
      {error && <div className="composer__error" role="alert" data-testid="library-proposals-error">{error}</div>}
      {records.length === 0 ? (
        <section className="card library-proposals__empty-sect" aria-label={t('common.improvementProposals')}>
          <div className="ov-card__head library-sect__head">
            <h2 className="card-kicker library-sect__title">{t('common.improvementProposals')}</h2>
            <span className="card-meta mono">0</span>
          </div>
          <DesignEmptyState className="empty-state library__empty" data-testid="library-improvements-empty">
            <span className="empty-state-title">{t('library.proposalsTab.noImprovementArtifactsExistYet')}</span>
            <span className="empty-state-hint">{t('library.proposalsTab.finishingATaskRunProducesThem')}</span>
          </DesignEmptyState>
        </section>
      ) : (
        <div className="library-proposals__grid">
          <section className="card card--accent library-proposals__artifacts" aria-label={t('library.proposalsTab.improvementArtifacts')} data-ui="library-proposal-artifacts">
            <div className="ov-card__head library-sect__head">
              <h2 className="card-kicker library-sect__title">{t('library.proposalsTab.improvementArtifacts')}</h2>
              <span className="card-meta library-sect__meta">
                <span className="mono">{visibleArtifacts.length}</span>
                <DesignButton type="button" className="btn btn-link btn-compact" onClick={() => setSelectedArtifact(null)}>{t('library.proposalsTab.showAllProposals')}</DesignButton>
              </span>
            </div>
            {visibleArtifacts.length === 0 ? (
              <DesignEmptyState className="empty-state library__empty">
                <span className="empty-state-hint">{t('library.proposalsTab.noImprovementArtifactsMatchTheCurrent')}</span>
              </DesignEmptyState>
            ) : (
              <div className="library-proposals__table-wrap">
                <DesignTable className="table library-proposals__table" aria-label={t('library.proposalsTab.improvementArtifacts')}>
                  <thead><tr><th>{t('library.proposalsTab.artifact')}</th><th>{t('library.proposalsTab.generated')}</th><th>{t('library.proposalsTab.rollback')}</th><th className="library-table__num">{t('library.proposalsTab.proposalCounts')}</th></tr></thead>
                  <tbody>{visibleArtifacts.map((record) => {
                    const id = record.artifact.artifact_id;
                    return <tr key={id} className={selectedArtifact === id ? 'is-selected' : ''} aria-selected={selectedArtifact === id} onClick={() => setSelectedArtifact(id)}>
                      <td className="mono">{id}</td>
                      <td className="mono text-secondary">{formatDate(new Date(record.artifact.generated_at), { dateStyle: 'short', timeStyle: 'medium' })}</td>
                      <td className="text-secondary">{rollbackLabel(record)}</td>
                      <td className="text-secondary library-table__num">{artifactCounts(record)}</td>
                    </tr>;
                  })}</tbody>
                </DesignTable>
              </div>
            )}
          </section>

          <section className="card card--accent library-proposals__proposals" aria-label={t('common.improvementProposals')} data-ui="library-proposal-table">
            <div className="ov-card__head library-sect__head">
              <span>
                <h2 className="card-kicker library-sect__title">{t('common.improvementProposals')}</h2>
                <span className="card-meta library-proposals__note">{PROPOSALS_NOTE()}</span>
              </span>
              <span className="card-meta"><Msg id="library.proposalsTab.shown" values={{ span: <span className="mono">{visibleRows.length}</span> }} /></span>
            </div>
            {visibleRows.length === 0 ? <DesignEmptyState className="empty-state library__empty"><span className="empty-state-title">{PROPOSALS_EMPTY_LABEL()}</span></DesignEmptyState> : (
              <div className="library-proposals__table-wrap">
                <DesignTable className="table library-proposals__table" aria-label={t('common.improvementProposals')}>
                  <thead><tr><th>{t('library.proposalsTab.summary')}</th><th>{t('library.proposalsTab.category2')}</th><th>{t('library.proposalsTab.risk')}</th><th>{t('common.status')}</th><th className="library-table__num">{t('library.proposalsTab.created')}</th></tr></thead>
                  <tbody>{visibleRows.map((row) => <tr key={`${row.artifactId}:${row.proposal.id}`} ref={row.proposal.id === chosenRow?.proposal.id ? selectedRowRef : undefined} className={row.proposal.id === chosenRow?.proposal.id ? 'is-selected' : ''} aria-selected={row.proposal.id === chosenRow?.proposal.id} onClick={() => setSelectedProposal(row.proposal.id)} onDoubleClick={() => setEditing(true)}>
                    <td title={row.proposal.recommended_action}>{row.proposal.summary}</td>
                    <td className="text-secondary">{categoryLabel(row.proposal.category)}</td>
                    <td><DesignTag kind={row.proposal.risk === 'high' ? 'fail' : row.proposal.risk === 'medium' ? 'outline' : 'neutral'}>{row.proposal.risk}</DesignTag></td>
                    <td className="text-secondary">{statusLabel(row.proposal.status)}</td>
                    <td className="mono text-tertiary library-table__num">{relativeCreatedLabel(row.proposal.created_at)}</td>
                  </tr>)}</tbody>
                </DesignTable>
              </div>
            )}
            <div className="library-proposals__recommendation">{chosenRow ? t('library.proposalsTab.recommendedAction2', { recommended_action: chosenRow.proposal.recommended_action }) : t('library.proposalsTab.selectAProposalToSeeIts')}</div>
            <div className="library-proposals__actions">
              {PROPOSAL_STATUSES.map((status) => <DesignButton key={status} type="button" className="btn btn-secondary btn-compact" disabled={!chosenRow || chosenRow.proposal.status === status || busy} onClick={() => setDecision(status)}>{status === 'approved' ? t('library.proposalsTab.approve') : status === 'rejected' ? t('library.proposalsTab.reject') : status === 'deferred' ? t('library.proposalsTab.defer') : t('library.proposalsTab.resetToPending')}</DesignButton>)}
              <span className="library-proposals__spacer" />
              <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={!chosenRow || busy} onClick={() => setEditing(true)}>{t('common.edit')}</DesignButton>
              <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={!chosenRow || busy} onClick={() => setDeleting(true)}>{t('common.delete')}</DesignButton>
            </div>
          </section>

          {chosenRecord && <section className="card library-proposals__detail" aria-label={t('library.proposalsTab.improvementArtifact', { artifact_id: chosenRecord.artifact.artifact_id })} data-ui="library-proposal-detail">
            <div className="ov-card__head library-sect__head"><h2 className="card-kicker library-sect__title">{t('library.proposalsTab.artifactDetail')}</h2><span className="mono card-meta">{chosenRecord.artifact.artifact_id}</span></div>
            <dl className="library-proposals__facts">
              <div><dt>{t('library.proposalsTab.generated')}</dt><dd>{formatDate(new Date(chosenRecord.artifact.generated_at), { dateStyle: 'short', timeStyle: 'medium' })}</dd></div>{/* PD-LIBRARY-002: a retrospective belongs to no session, so the cell says what it DOES belong to — an empty
                  cell would read as a session the record failed to name rather than as a pass that never had one. */}
              <div><dt>{t('common.source')}</dt><dd className="mono" data-testid="library-proposal-source">{chosenRecord.artifact.source_kind === 'retrospective' ? t('library.proposalsTab.thisWorkspacesHistoryNPluralOne', { n: chosenRecord.artifact.considered_session_ids.length }) : chosenRecord.artifact.source_session_id}</dd></div>
              <div><dt>{t('library.proposalsTab.proposals')}</dt><dd>{artifactCounts(chosenRecord)}</dd></div><div><dt>{t('library.proposalsTab.rollback')}</dt><dd>{`${checkpoint ? `${checkpoint.ref} · ${checkpoint.commit.slice(0, 12)}` : t('library.proposalsTab.noRollbackPointRecorded')}${chosenRecord.artifact.rolled_back_at ? t('library.proposalsTab.rolledBack', { value: formatDate(new Date(chosenRecord.artifact.rolled_back_at), { dateStyle: 'short', timeStyle: 'medium' }) }) : ''}`}</dd></div>
            </dl>
            <div className="library-proposals__detail-actions">
              <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={() => { void props.onExport(chosenRecord.artifact.artifact_id); }}>{t('library.proposalsTab.exportArtifact')}</DesignButton>
              <DesignButton type="button" className="btn btn-primary btn-compact" disabled={busy || chosenRecord.artifact.proposals.every((proposal) => proposal.status !== 'approved') || props.onStart === undefined} onClick={() => { if (!props.onStart) return; void mutate(() => props.onStart!(chosenRecord.artifact.artifact_id)); }}>{t('library.proposalsTab.startImprovementRun')}</DesignButton>
              <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={busy || !checkpoint || props.onRollbackPreview === undefined || props.onRollback === undefined} title={!checkpoint ? t('library.proposalsTab.thisArtifactHasNoRollbackPoint') : undefined} onClick={() => { void previewRollback(chosenRecord.artifact.artifact_id); }}>{t('library.proposalsTab.rollBack')}</DesignButton>
            </div>
            <div className="library-proposals__stored"><span className="field-label">{t('library.proposalsTab.storedProposalOrder')}</span>{chosenRecord.artifact.proposals.map((proposal) => <div key={proposal.id}><span className="mono">{proposal.id}</span> · {statusLabel(proposal.status)} · {proposal.risk} · {proposal.summary}</div>)}</div>
            <div className="library-proposals__history">
              <div className="library-proposals__history-list"><span className="field-label">{t('library.proposalsTab.recordedHistory')}</span>{history?.versions.map((version) => <DesignButton key={version.version} type="button" className={`btn btn-link${version.version === selectedVersion ? ' is-active' : ''}`} onClick={() => setSelectedVersion(version.version)}>{`v${version.version} · ${formatDate(new Date(version.recorded_at), { dateStyle: 'short', timeStyle: 'medium' })} · ${version.cause}`}</DesignButton>)}</div>
              <div className="library-proposals__history-state"><span className="field-label">{t('library.proposalsTab.versionContents')}</span>{selectedHistory?.artifact.proposals.map((proposal) => <div key={proposal.id} className="library-proposals__history-proposal"><span className="mono">{proposal.id}</span><strong>{proposal.summary}</strong><span>{proposal.recommended_action}</span></div>)}{history && <span className="card-meta">{t('library.proposalsTab.retentionPrunedNeverRecordedUnreadableVersio', { versionsPruned: history.versionsPruned, versionsNeverRecorded: history.versionsNeverRecorded, value: history.skipped.length === 0 ? t('common.none') : history.skipped.join(', ') })}</span>}</div>
            </div>
          </section>}
        </div>
      )}
      {decision && chosenRow && <ProposalDecisionDialog proposal={chosenRow.proposal} status={decision} onCancel={() => setDecision(null)} onConfirm={() => review(decision)} />}
      {editing && chosenRow && <ProposalEditor proposal={chosenRow.proposal} onCancel={() => setEditing(false)} onSave={(summary, action) => { setEditing(false); void mutate(async () => { const result = await props.onEdit(chosenRow.artifactId, chosenRow.proposal.id, summary, action, chosenRow.versionsDue); return result.ok ? { ok: true } : result; }); }} />}
      {deleting && chosenRow && <DeleteDialog proposal={chosenRow.proposal} onCancel={() => setDeleting(false)} onConfirm={() => { setDeleting(false); void mutate(async () => { const result = await props.onDelete(chosenRow.artifactId, chosenRow.proposal.id, chosenRow.versionsDue); return result.ok ? { ok: true } : result; }); }} />}
      {rollbackPreview && <RollbackDialog preview={rollbackPreview} busy={busy} onCancel={() => setRollbackPreview(null)} onConfirm={(force) => { if (!props.onRollback) return; const artifactId = rollbackPreview.artifact_id; void mutate(async () => { const result = await props.onRollback!(artifactId, force); if (result.ok) setRollbackPreview(null); return result.ok ? { ok: true } : result; }); }} />}
    </section>
  );
}
