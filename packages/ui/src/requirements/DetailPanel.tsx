import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { useEffect, useId } from 'react';
import type { BoardCard, BoardProjection, RelationToken, ReqId, RequirementDetail } from '@rotaris/contracts';
import { RELATION_TOKENS } from '@rotaris/contracts';
import { HEALTH_DERIVATION_SENTENCE, HEALTH_GLOSS, RELATION_LABEL, absoluteMoment, columnLabel, evidenceSegments, executionLine, relativeAge, tokenWord } from '@rotaris/ui-core';
import { Button as DesignButton, Checkbox as DesignCheckbox, Tag as DesignTag } from '../design-system/index.js';

/**
 * Part AK2 — the requirement detail view (REQ-TRACE-271..280, 276/277): exactly five sections, every one built on
 * every render including when it holds nothing, each with its own empty message (271/272), degrading individually.
 * The revision-history panel of REQ-TRACE-278/280 sits below them and is NOT a sixth section — see the note at its
 * site; `DETAIL_SECTIONS` is the list, and `[data-testid="req-section"]` counts five.
 * The card and the detail report the same lifecycle, delivery state, health and evidence because the detail's card
 * IS the board's card for that generation (276; the service reads both against one projection, REQ-TRACE-348). The
 * description is rendered from the source (275): `prose` is what the engine read, never a local copy. Every related
 * requirement navigates to its own detail and a dangling one is shown unresolved with its target (273). Escape
 * closes and focus returns to the control it was opened from (277; the caller restores it).
 *
 * What the projection does not carry is STATED in the section that would show it rather than left blank: the
 * current hash (REQ-TRACE-256 puts it on the card value; `BoardCard` has no field — handoff §3), the eight relation
 * tokens the document format cannot express (ADR-0041's reading), the commit a revision landed in (278) and the
 * source's own revisions (279, the engine's — `history` here is the delivery history in its three states, 280).
 *
 * Craft from the mockup's detail panel: an aside on the chrome ground, the head with the mono identifier, tags and
 * the display-face title, then kicker-headed sections on a 74 px label grid.
 */
export interface DetailPanelProps {
  readonly card: BoardCard;
  readonly detail: RequirementDetail | null;
  readonly board: BoardProjection;
  readonly now: string;
  readonly localOffsetMinutes: number;
  readonly onClose: () => void;
  readonly onNavigate: (id: ReqId) => void;
  readonly onOpenEvidence: (id: ReqId) => void;
  readonly onOpenSession: ((sessionId: string) => void) | undefined;
  /** Part R2 — the per-requirement panes (REQ-TRACE-375); absent, the control is not offered (REQ-TRACE-372). */
  readonly onOpenPane?: ((key: 'review' | 'blockers' | 'editor') => void) | undefined;
  /** Part R2 — REQ-TRACE-322: centre the relationship graph on this requirement. */
  readonly onOpenGraph?: ((id: ReqId) => void) | undefined;
  /** PD-TRACE-002 clauses 6 and 7: tick or untick one acceptance criterion in the requirement's own document; absent, the criteria are read and not written. */
  readonly onTickCriterion?: ((id: ReqId, index: number, text: string, checked: boolean) => void) | undefined;
}

export const DETAIL_SECTIONS = ['requirement', 'relations', 'execution', 'traceability', 'verification'] as const;
export const SECTION_EMPTY: Readonly<Record<(typeof DETAIL_SECTIONS)[number], string>> = Object.freeze({
  get requirement() { return t('requirements.detailPanel.theRequirementCarriesNoDescription'); },
  get relations() { return t('requirements.detailPanel.thisRequirementRelatesToNoOther'); },
  get execution() { return t('requirements.detailPanel.noExecutionUnitHasBeenReleased'); },
  get traceability() { return t('requirements.detailPanel.noImplementationSiteOrTestSite'); },
  get verification() { return t('requirements.detailPanel.noVerificationResultBuildResultOr'); },
});
/** PD-TRACE-002 clause 6: what the board writes into a surveyed document, said where an edit control would stand. */
export const SURVEYED_EDIT_SENTENCE = () => t('requirements.detailPanel.readFromItsOwnDocumentThrough');
export const NO_STATUS_PLACE = () => t('requirements.detailPanel.theDocumentHasNoPlaceFor');
export const HISTORY_UNAVAILABLE = () => t('requirements.detailPanel.sourceHistoryWasNotReportedFor');
export const HISTORY_READING = () => t('requirements.detailPanel.theHistoryIsBeingRead');
export const HISTORY_NONE = () => t('requirements.detailPanel.noDeliveryActionHasBeenRecorded');
const RELATION_NO_SOURCE: readonly RelationToken[] = ['supersedes', 'superseded-by', 'depends-on', 'blocks', 'refines', 'refined-by', 'conflicts-with', 'related-to'];

export function DetailPanel({ card, detail, board, now, localOffsetMinutes, onClose, onNavigate, onOpenEvidence, onOpenSession, onOpenPane, onOpenGraph, onTickCriterion }: DetailPanelProps) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const onBoard = (id: ReqId) => board.cards.some((c) => c.id === id);
  const isEpic = board.epics.some((e) => e.id === card.id);
  const segments = evidenceSegments(card);
  const sites = detail?.evidenceDetail ?? card.evidence.sites;
  const implementation = sites.filter((s) => s.kind === 'implementation');
  const tests = sites.filter((s) => s.kind !== 'implementation');
  const missing = segments.filter((s) => s.state === 'missing');
  const stale = segments.filter((s) => s.state === 'stale');
  const findings = detail?.findings ?? [];
  const verification = segments.find((s) => s.kind === 'verification');
  const units = card.facts.find((f) => f.label === 'Units')?.value ?? '0';
  const lastChange = card.facts.find((f) => f.label === 'Last change')?.value;
  const relationsByKind = RELATION_TOKENS.map((kind) => ({ kind, ids: card.relations.filter((r) => r.kind === kind).map((r) => r.id) })).filter((g) => g.ids.length > 0);
  const history = detail === null ? 'reading' : detail.history;
  const place = detail?.place;
  const surveyed = board.surveyed !== undefined;

  return (
    <aside className="req-detail" data-testid="req-detail" data-req={card.id} role="dialog" aria-labelledby={titleId} aria-description={t('requirements.detailPanel.sourceHashNotCarriedByThe', { sourcePath: card.sourcePath })}>
      <div className="req-detail__head">
        <div className="req-detail__ids">
          <span className="req-card__id mono">{card.id}</span>
          <DesignTag kind="outline">{tokenWord(card.lifecycle)}</DesignTag>
          <DesignTag kind="neutral" data-testid="req-detail-column">{columnLabel(card.column).toLowerCase()}</DesignTag>
          {isEpic && <DesignTag kind="accent">{t('requirements.detailPanel.epic')}</DesignTag>}
          <span className="req-detail__spacer" />
          <DesignButton type="button" className="btn btn-ghost btn-compact" onClick={onClose} aria-label={t('requirements.detailPanel.closeTheDetailOf', { id: card.id })}>{t('common.close')}</DesignButton>
        </div>
        <h2 id={titleId} className="req-detail__title display">{card.title}</h2>
        <div className="req-detail__actions">
          <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={() => onOpenEvidence(card.id)}>{t('requirements.detailPanel.evidence')}</DesignButton>
          {/* Part R2 — the per-requirement panes of REQ-TRACE-375 are reached from the requirement, which is the only
              place that knows which one they would open against. Review is offered wherever the requirement stands and
              names the state instead of hiding (REQ-TRACE-424); blockers likewise (REQ-TRACE-447's positive statement). */}
          {onOpenPane !== undefined && <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="req-detail-review" onClick={() => onOpenPane('review')} aria-label={t('requirements.detailPanel.reviewTheDeliveryOf', { id: card.id })}>{t('common.review')}</DesignButton>}
          {onOpenPane !== undefined && <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="req-detail-blockers" onClick={() => onOpenPane('blockers')} aria-label={t('requirements.detailPanel.whatIsHolding', { id: card.id })}>{t('requirements.detailPanel.blockers')}</DesignButton>}
          {onOpenGraph !== undefined && <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="req-detail-graph" onClick={() => onOpenGraph(card.id)} aria-label={t('requirements.detailPanel.centreTheRelationshipGraphOn', { id: card.id })}>{t('requirements.detailPanel.graph')}</DesignButton>}
          {/* REQ-TRACE-276/498: whether the requirement can be edited is a fact the detail carries, and where the source
              cannot be written the sentence says so — never a disabled field. An earlier build said here that writing
              into the source was "Part AP's and not built in this version"; Part AP built it and Part R2 hosts it, so
              that reason is falsified and is recorded as such in ADR-0041's third execution rather than kept here. */}
          {onOpenPane !== undefined && board.source.kind === 'store' && board.source.writable && <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="req-detail-edit" onClick={() => onOpenPane('editor')} aria-label={t('requirements.detailPanel.editInItsOwnSourceDocument', { id: card.id })}>{t('common.edit')}</DesignButton>}
          <span className="card-meta" data-testid="req-detail-editable">{surveyed ? SURVEYED_EDIT_SENTENCE() : board.source.kind === 'store' && board.source.writable ? t('requirements.detailPanel.editableInPlaceTheEditIs') : t('requirements.detailPanel.readOnlyHereThisAccountCannot', { id: card.id, sourcePath: card.sourcePath })}</span>
        </div>
      </div>
      <div className="req-detail__body">
        <section className="req-detail__section" data-testid="req-section" data-section="requirement" aria-label={t('requirements.detailPanel.requirement')}>
          <span className="card-kicker">{t('requirements.detailPanel.requirement')}</span>
          {detail === null ? <p className="req-detail__empty">{HISTORY_READING()}</p> : detail.prose.trim() === '' ? <p className="req-detail__empty">{SECTION_EMPTY.requirement}</p> : <p className="req-detail__prose">{detail.prose}</p>}
          <dl className="req-detail__grid">
            <dt>{t('common.source')}</dt><dd className="mono">{card.sourceKey === '' ? t('requirements.detailPanel.unset') : card.sourceKey}</dd>
            <dt>{t('requirements.detailPanel.path')}</dt><dd className="mono" data-testid="req-detail-path">{card.sourcePath}{place === undefined ? '' : `:${place.line}${place.endLine > place.line ? `–${place.endLine}` : ''}`}</dd>
            {place !== undefined && (<><dt>{t('requirements.detailPanel.documentStatus')}</dt><dd data-testid="req-detail-document-status">{place.status === undefined ? NO_STATUS_PLACE() : `${place.status.word}${place.status.delivery !== undefined ? t('requirements.detailPanel.theShapeReadsItAs', { columnLabel: columnLabel(place.status.delivery).toLowerCase() }) : place.status.lifecycle !== undefined ? t('requirements.detailPanel.theShapeReadsItAs2', { lifecycle: place.status.lifecycle }) : t('requirements.detailPanel.aWordTheShapeGivesNo')}`}</dd></>)}
            <dt>{t('requirements.detailPanel.hash')}</dt><dd>{t('requirements.detailPanel.theBoardValueDoesNotCarry')}</dd>
            <dt>{t('requirements.detailPanel.lifecycle')}</dt><dd>{tokenWord(card.lifecycle)}</dd>
            <dt>{t('requirements.detailPanel.delivery')}</dt><dd>{`${columnLabel(card.column)}${card.returnTo ? t('requirements.detailPanel.returnsTo', { columnLabel: columnLabel(card.returnTo) }) : ''}`}</dd>
            <dt>{t('requirements.detailPanel.health')}</dt><dd><span className="mono">{tokenWord(card.health)}</span> — {HEALTH_GLOSS[card.health]} {HEALTH_DERIVATION_SENTENCE()}</dd>
            {card.priority !== undefined && (<><dt>{t('requirements.detailPanel.priority')}</dt><dd>{card.priority}</dd></>)}
            {card.epic !== undefined && (<><dt>{t('requirements.detailPanel.epic2')}</dt><dd className="mono">{card.epic}</dd></>)}
            <dt>{t('common.kind')}</dt><dd>{t('requirements.detailPanel.anEpic', { kind: card.kind, isEpic: String(isEpic) })}</dd>
            {lastChange !== undefined && (<><dt>{t('requirements.detailPanel.lastChange')}</dt><dd>{relativeAge(lastChange, now)} · {absoluteMoment(lastChange, localOffsetMinutes)}</dd></>)}
          </dl>
          {place !== undefined && place.criteria.length > 0 && (
            <div className="req-detail__criteria" data-testid="req-detail-criteria" role="group" aria-label={t('requirements.detailPanel.acceptanceCriteriaOf', { id: card.id })}>
              <span className="card-meta">{t('requirements.detailPanel.acceptanceCriteriaOfTickedInThe', { n: place.criteria.filter((c) => c.checked).length, n2: place.criteria.length })}</span>
              {place.criteria.map((c, i) => (
                <DesignCheckbox key={`${c.line}-${i}`} className="check req-detail__criterion" data-testid="req-detail-criterion" checked={c.checked} disabled={onTickCriterion === undefined} onChange={(e) => onTickCriterion?.(card.id, i, c.text, e.currentTarget.checked)} label={c.text} title={`${card.sourcePath}:${c.line}`} />
              ))}
            </div>
          )}
          {card.blocker && <p className="req-alert req-alert--stopped"><Msg id="requirements.detailPanel.blocked" values={{ span: <span className="req-alert__glyph" aria-hidden="true">■</span>, kind: card.blocker.kind, reason: card.blocker.reason }} /></p>}
        </section>
        <section className="req-detail__section" data-testid="req-section" data-section="relations" aria-label={t('requirements.detailPanel.relations')}>
          <span className="card-kicker">{t('requirements.detailPanel.relations')}</span>
          {relationsByKind.length === 0 ? <p className="req-detail__empty">{SECTION_EMPTY.relations}</p> : (
            <dl className="req-detail__grid">
              {relationsByKind.map((g) => (<div key={g.kind} className="req-detail__row"><dt>{RELATION_LABEL[g.kind]}</dt><dd>
                {g.ids.map((id) => (onBoard(id)
                  ? <DesignButton key={id} type="button" className="btn btn-link req-detail__relation mono" onClick={() => onNavigate(id)} aria-label={t('requirements.detailPanel.open', { relationLabel: RELATION_LABEL[g.kind], id })}>{id}</DesignButton>
                  : <span key={id} className="req-detail__dangling mono" title={t('requirements.detailPanel.unresolvedThisIdentifierIsNotIn')}>{t('requirements.detailPanel.unresolved', { id })}</span>))}
              </dd></div>))}
            </dl>
          )}
          <p className="card-meta">{t('requirements.detailPanel.theRequirementDocumentFormatDeclaresNone', { relationNoSource: RELATION_NO_SOURCE.map((k) => RELATION_LABEL[k]).join(', ') })}</p>
        </section>
        <section className="req-detail__section" data-testid="req-section" data-section="execution" aria-label={t('requirements.detailPanel.execution')}>
          <span className="card-kicker">{t('requirements.detailPanel.execution')}</span>
          <p className="card-meta">{t('requirements.detailPanel.units2SelectTrueOther', { executionLine: executionLine(card, now), units, units2: String(units === '1') })}</p>
          {(detail?.runs.length ?? 0) === 0
            ? <p className="req-detail__empty">{SECTION_EMPTY.execution}</p>
            : (<ul className="req-detail__runs">{detail!.runs.map((r) => (
              <li key={`${r.unit}-${r.sessionId ?? ''}`} className="req-detail__run">
                <span className="mono">{r.unit}</span> · {r.status}{r.branch ? <> · <span className="mono">{r.branch}</span></> : null}{r.worktree ? <> · <span className="mono">{r.worktree}</span></> : null}
                {r.sessionId && (onOpenSession
                  ? <DesignButton type="button" className="btn btn-link" onClick={() => onOpenSession(r.sessionId!)} aria-label={t('requirements.detailPanel.openTheSessionOfUnit', { unit: r.unit })}>{t('requirements.detailPanel.openSession')}</DesignButton>
                  : <span className="card-meta">{' '}{t('requirements.detailPanel.sessionNoSessionOpenerIsOffered', { sessionId: r.sessionId.slice(0, 8) })}</span>)}
              </li>))}</ul>)}
          <p className="card-meta">{t('requirements.detailPanel.commitsBelongingToARunAre')}</p>
        </section>
        <section className="req-detail__section" data-testid="req-section" data-section="traceability" aria-label={t('requirements.detailPanel.traceability')}>
          <span className="card-kicker">{t('requirements.detailPanel.traceability')}</span>
          {implementation.length === 0 && tests.length === 0 && missing.length === 0 && stale.length === 0
            ? <p className="req-detail__empty">{SECTION_EMPTY.traceability}</p>
            : (<>
              {implementation.length > 0 && <p className="card-meta">{t('requirements.detailPanel.implementationNPluralOneOther', { n: implementation.length })}</p>}
              <ul className="req-detail__sites">{implementation.map((s) => <li key={`${s.path}:${s.line}`} className="mono">{s.path}:{s.line}</li>)}</ul>
              {tests.length > 0 && <p className="card-meta">{t('requirements.detailPanel.testNPluralOneOther', { n: tests.length })}</p>}
              <ul className="req-detail__sites">{tests.map((s) => <li key={`${s.path}:${s.line}`} className="mono">{s.path}:{s.line}{s.testNode ? ` (${s.testNode})` : ''}</li>)}</ul>
              {missing.length > 0 && <p className="req-alert req-alert--attention"><Msg id="requirements.detailPanel.missingEvidence" values={{ span: <span className="req-alert__glyph" aria-hidden="true">▲</span>, missing: missing.map((m) => m.label).join(', ') }} /></p>}
              {stale.length > 0 && <p className="req-alert req-alert--attention"><Msg id="requirements.detailPanel.staleEvidence" values={{ span: <span className="req-alert__glyph" aria-hidden="true">▲</span>, stale: stale.map((m) => m.label).join(', ') }} /></p>}
            </>)}
        </section>
        <section className="req-detail__section" data-testid="req-section" data-section="verification" aria-label={t('requirements.detailPanel.verification')}>
          <span className="card-kicker">{t('requirements.detailPanel.verification')}</span>
          {findings.length === 0 && verification === undefined
            ? <p className="req-detail__empty">{SECTION_EMPTY.verification}</p>
            : (<>
              {verification && <p className="card-meta">{t('requirements.detailPanel.requirementCheck', { stateLabel: verification.stateLabel })}</p>}
              <ul className="req-detail__findings">{findings.map((f, i) => <li key={`${f.code}-${i}`} className={`req-alert req-alert--${f.severity === 'error' ? 'failure' : 'attention'}`}><span className="req-alert__glyph" aria-hidden="true">{f.severity === 'error' ? '✕' : '▲'}</span><span className="mono">{f.code}</span> {f.message}{f.path ? <> — <span className="mono">{f.path}{f.line === undefined ? '' : `:${f.line}`}</span></> : null}</li>)}</ul>
            </>)}
          <p className="card-meta">{t('requirements.detailPanel.testResultsBuildResultsAndThe')}</p>
        </section>
        {/*
          * REQ-TRACE-271 fixes the detail at EXACTLY FIVE sections and spec 08's vocabulary list names them:
          * requirement, relations, execution, traceability, verification. REQ-TRACE-278/280 separately require a
          * revision-HISTORY PANEL with its three states. The first build drew the panel as a sixth peer of the five —
          * same `data-testid`, same class, same kicker — so anything counting the detail's sections found six where
          * the specification says five, and the file contradicted its own `DETAIL_SECTIONS`. The reading taken here
          * is that REQ-TRACE-280's "history panel" is its own surface within the detail view and not a section of
          * REQ-TRACE-271's five: it keeps its own test identifier and its own class, and the five sections stay five.
          * (Defect AK2-4, ADR-0041's second execution.)
          */}
        <section className="req-detail__history-panel" data-testid="req-history-panel" data-section="history" aria-label={t('requirements.detailPanel.revisionHistory')}>
          <span className="card-kicker">{t('requirements.detailPanel.history')}</span>
          {history === 'reading' ? <p className="req-detail__empty" data-testid="req-history-state" data-state="reading">{HISTORY_READING()}</p>
            : history === 'unavailable' ? <p className="req-detail__empty" data-testid="req-history-state" data-state="unavailable">{HISTORY_UNAVAILABLE()}</p>
              : history.length === 0 ? <p className="req-detail__empty" data-testid="req-history-state" data-state="empty">{HISTORY_NONE()}</p>
                : (<ol className="req-detail__history" data-testid="req-history-state" data-state="available">
                  {[...history].reverse().map((h, i) => <li key={`${h.at}-${i}`} className={h.current ? 'is-current' : ''}>{t('requirements.detailPanel.byCurrent', { relativeAge: relativeAge(h.at, now), action: h.action.replaceAll('-', ' '), kind: String(h.actor.kind === 'user'), person: h.actor.kind === 'user' ? h.actor.person : '', columnLabel: columnLabel(h.from), columnLabel2: columnLabel(h.to), current: String(h.current) })}</li>)}
                </ol>)}
        </section>
      </div>
    </aside>
  );
}
