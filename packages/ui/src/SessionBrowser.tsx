import { t } from '@rotaris/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RepairReportPayload, SessionListItemPayload } from '@rotaris/contracts';
import { ConfirmDialog } from './ConfirmDialog.js';
import { Button as DesignButton, Card as DesignCard, Checkbox as DesignCheckbox, Input as DesignInput, Table as DesignTable, Tag as DesignTag } from './design-system/index.js';
import { relativeTimeText } from '@rotaris/contracts';

/** Every action answers a value or a reason; nothing throws across the bridge (ADR-0044). */
export type ActionOutcome<T = unknown> = { readonly ok: true; readonly value?: T } | { readonly ok: false; readonly reason: string };
export interface ExportOutcome { readonly cancelled?: boolean; readonly destination?: string; readonly documents?: number; readonly warnings?: readonly string[] }
export interface DeleteOutcome { readonly existed: boolean; readonly refsDeleted: number; readonly refsLeft: string | null; readonly filesRemoved: boolean; readonly unreadable: boolean }

export interface SessionBrowserProps {
  readonly sessions: readonly SessionListItemPayload[];
  readonly loading: boolean;
  readonly error?: string | null | undefined;
  readonly onOpen: (sessionId: string) => Promise<ActionOutcome>;
  readonly onDismiss: () => void;
  /** Part U (REQ-SESSION-182): the actions. Absent handlers hide their controls, so the browser still lists and opens alone. */
  readonly onRefresh?: (() => Promise<void>) | undefined;
  readonly onRepair?: ((sessionId: string | null) => Promise<ActionOutcome<{ report: RepairReportPayload }>>) | undefined;
  readonly onDelete?: ((sessionId: string) => Promise<ActionOutcome<DeleteOutcome>>) | undefined;
  readonly onExportRecords?: ((sessionId: string) => Promise<ActionOutcome<ExportOutcome>>) | undefined;
  readonly onExportTrajectory?: ((sessionIds: readonly string[]) => Promise<ActionOutcome<ExportOutcome>>) | undefined;
  readonly onOpenLog?: ((sessionId: string) => Promise<ActionOutcome>) | undefined;
  readonly onRevealFiles?: ((sessionId: string) => Promise<ActionOutcome>) | undefined;
  readonly onBackup?: (() => Promise<ActionOutcome>) | undefined;
  readonly onRestore?: (() => Promise<ActionOutcome>) | undefined;
}

/** REQ-SHELL-126: local search spans every piece of text presented in a browser row. */
export function filterSessions(sessions: readonly SessionListItemPayload[], query: string): readonly SessionListItemPayload[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === '') return sessions;
  return sessions.filter((session) => [session.label, session.status, session.branch, relativeTimeText(session.relativeTime), session.detail, session.sessionId, ...(session.stale ? ['stale'] : []), ...(session.awaitingInput ? [t('ui.sessionBrowser.awaitingInput')] : []), ...(session.unreadable ? ['unreadable', session.unreadable] : [])]
    .some((value) => value.toLocaleLowerCase().includes(needle)));
}

/** REQ-SESSION-182's repair report as lines: per session the id, the stuck status, `interrupted`, the reason; or the one sentence. */
export function repairReportLines(report: RepairReportPayload): string[] {
  const lines = report.repaired.map((r) => t('ui.sessionBrowser.sessionWasStuckAtAndIs', { sessionId: r.sessionId, from: r.from, to: r.to, reason: r.reason }));
  if (report.nothingStale) lines.unshift(NOTHING_STALE());
  for (const s of report.skipped) lines.push(t('ui.sessionBrowser.sessionWasNotRepaired', { sessionId: s.sessionId, reason: s.reason }));
  return lines;
}
export const NOTHING_STALE = () => t('ui.sessionBrowser.nothingWasStaleEverySessionEither');

/** REQ-SESSION-200: the disclosure's substance — what a workspace backup does not carry, what it does, and the two remedies. */
export const BACKUP_DISCLOSURE = {
  get title() { return t('ui.sessionBrowser.whatAWorkspaceBackupDoesNot'); },
  get notCarried() { return t('ui.sessionBrowser.sessionsAreKeptInAStore'); },
  get carried() { return t('ui.sessionBrowser.yourOwnMaterialTravelsExactlyAs'); },
  get remedies() { return t('ui.sessionBrowser.toCarryTheStoreItselfUse'); },
} as const;

const sentence = (o: ExportOutcome, what: string): string => {
  if (o.cancelled) return t('ui.sessionBrowser.noDestinationWasChosenNothingWas', { what });
  const n = o.documents ?? 1;
  return t('ui.sessionBrowser.wroteNPluralOneOtherTo', { n, what, destination: o.destination ?? t('ui.sessionBrowser.theChosenFile'), value: o.warnings && o.warnings.length > 0 ? ` ${o.warnings.join(' ')}` : '' });
};

/** REQ-SHELL-126/127, REQ-SESSION-118/182/191/041/200: the window-modal browser and its actions (Part U). */
export function SessionBrowser({ sessions, loading, error = null, onOpen, onDismiss, onRefresh, onRepair, onDelete, onExportRecords, onExportTrajectory, onOpenLog, onRevealFiles, onBackup, onRestore }: SessionBrowserProps) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [report, setReport] = useState<readonly string[]>([]);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SessionListItemPayload | null>(null);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [disclosure, setDisclosure] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => filterSessions(sessions, query), [sessions, query]);
  const stale = useMemo(() => sessions.filter((s) => s.stale).length, [sessions]);

  useEffect(() => { search.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || busy !== null) return;
      if (confirmDelete) return; // the dialog owns Escape
      if (menuFor !== null) { event.preventDefault(); setMenuFor(null); return; }
      onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDismiss, busy, menuFor, confirmDelete]);

  const run = useCallback(async <T,>(key: string, action: () => Promise<ActionOutcome<T>>, done: (value: T | undefined) => readonly string[] | null): Promise<void> => {
    setBusy(key);
    setLocalError(null);
    setMenuFor(null);
    try {
      const r = await action();
      if (!r.ok) { setLocalError(r.reason); return; }
      const lines = done(r.value);
      if (lines) setReport(lines);
      if (onRefresh) await onRefresh();
    } finally { setBusy(null); }
  }, [onRefresh]);

  const open = (sessionId: string) => run(`open:${sessionId}`, () => onOpen(sessionId), () => null);
  const repair = (sessionId: string | null) => onRepair && run(`repair:${sessionId ?? 'all'}`, () => onRepair(sessionId), (v) => (v ? repairReportLines(v.report) : [NOTHING_STALE()]));
  const exportRecords = (sessionId: string) => onExportRecords && run(`records:${sessionId}`, () => onExportRecords(sessionId), (v) => [sentence(v ?? {}, t('ui.sessionBrowser.recordsDocument'))]);
  const exportTrajectories = (ids: readonly string[]) => onExportTrajectory && run(`trajectory:${ids.join(',')}`, () => onExportTrajectory(ids), (v) => [sentence(v ?? {}, t('ui.sessionBrowser.trajectoryDocument'))]);
  const openLog = (sessionId: string) => onOpenLog && run(`log:${sessionId}`, () => onOpenLog(sessionId), () => [t('ui.sessionBrowser.openedTheLogOfSession', { sessionId })]);
  const revealFiles = (sessionId: string) => onRevealFiles && run(`files:${sessionId}`, () => onRevealFiles(sessionId), () => [t('ui.sessionBrowser.revealedTheFilesOfSession', { sessionId })]);
  const doDelete = (session: SessionListItemPayload) => onDelete && run(`delete:${session.sessionId}`, () => onDelete(session.sessionId), (v) => {
    setSelected((s) => s.filter((id) => id !== session.sessionId));
    if (!v) return [t('ui.sessionBrowser.deletedSession', { sessionId: session.sessionId })];
    if (!v.existed) return [t('ui.sessionBrowser.sessionWasAlreadyGoneNothingWas', { sessionId: session.sessionId })];
    return [t('ui.sessionBrowser.deletedSessionPermanentlyCheckpointRefsDelet', { sessionId: session.sessionId, unreadable: String(v.unreadable), refsDeleted: v.refsDeleted, value: v.refsLeft ? t('ui.sessionBrowser.refsRemainUnder', { refsLeft: v.refsLeft }) : '', filesRemoved: String(v.filesRemoved) })];
  });
  const toggleSelected = (sessionId: string) => setSelected((s) => (s.includes(sessionId) ? s.filter((id) => id !== sessionId) : [...s, sessionId]));

  const modal = busy !== null;
  return (
    <div className="dialog-backdrop session-browser-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !modal && !confirmDelete) onDismiss(); }}>
      <section className="dialog session-browser" role="dialog" aria-modal="true" aria-labelledby="session-browser-title" aria-busy={modal}>
        <header className="session-browser__head">
          <div>
            <h2 id="session-browser-title" className="dialog-title">{t('ui.sessionBrowser.sessions')}</h2>
            <p className="dialog-body">{t('ui.sessionBrowser.openRepairExportOrDeleteThis')}</p>
          </div>
          <DesignButton type="button" className="btn btn-ghost" aria-label={t('ui.sessionBrowser.closeSessions')} onClick={onDismiss} disabled={modal}>{t('common.close')}</DesignButton>
        </header>
        <div className="session-browser__toolbar">
          <label className="session-browser__search">
            <span className="session-browser__label">{t('ui.sessionBrowser.searchSessions')}</span>
            <DesignInput ref={search} className="input" type="search" placeholder={t('ui.sessionBrowser.filterByNameStatusOrBranch')} value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="session-browser__actions" role="group" aria-label={t('ui.sessionBrowser.workspaceActions')}>
            {onRepair && <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="session-repair-all" disabled={modal} title={stale === 0 ? t('ui.sessionBrowser.noSessionIsMarkedStaleThe') : t('ui.sessionBrowser.staleStalePluralOneOther', { stale })} onClick={() => { void repair(null); }}>{busy === 'repair:all' ? t('ui.sessionBrowser.repairing') : t('ui.sessionBrowser.repairAllStale', { stale: String(stale > 0), stale2: stale })}</DesignButton>}
            {onExportTrajectory && <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="session-export-selected" disabled={modal || selected.length === 0} title={selected.length === 0 ? t('ui.sessionBrowser.selectSessionsWithTheCheckboxesTo') : t('ui.sessionBrowser.selectedInSelectionOrder', { n: selected.length })} onClick={() => { void exportTrajectories(selected); }}>{t('ui.sessionBrowser.exportSelectedTrajectories', { n: String(selected.length > 0), n2: selected.length })}</DesignButton>}
            {onBackup && <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="session-backup" disabled={modal} onClick={() => { void run('backup', onBackup, () => [t('ui.sessionBrowser.theStoreWasBackedUpTo')]); }}>{t('ui.sessionBrowser.backUpStore')}</DesignButton>}
            {onRestore && <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="session-restore" disabled={modal} onClick={() => { void run('restore', onRestore, () => [t('ui.sessionBrowser.theRestoreFinishedTheListBelow')]); }}>{t('ui.sessionBrowser.restoreStore')}</DesignButton>}
            <DesignButton type="button" className="btn btn-ghost btn-compact" data-testid="session-disclosure-toggle" aria-expanded={disclosure} aria-controls="session-browser-disclosure" onClick={() => setDisclosure((d) => !d)}>{t('ui.sessionBrowser.aboutBackups')}</DesignButton>
          </div>
        </div>
        {disclosure && (
          <section id="session-browser-disclosure" className="session-browser__disclosure card" data-testid="session-disclosure" aria-label={BACKUP_DISCLOSURE.title}>
            <h3 className="session-browser__disclosure-title">{BACKUP_DISCLOSURE.title}</h3>
            <p data-testid="session-disclosure-not-carried">{BACKUP_DISCLOSURE.notCarried}</p>
            <p data-testid="session-disclosure-carried">{BACKUP_DISCLOSURE.carried}</p>
            <p data-testid="session-disclosure-remedies">{BACKUP_DISCLOSURE.remedies}</p>
          </section>
        )}
        {(error || localError) && <p className="session-browser__error" role="alert" data-testid="session-browser-error">{localError ?? error}</p>}
        {report.length > 0 && (
          <ul className="session-browser__report" role="status" data-testid="session-report" aria-label={t('ui.sessionBrowser.lastAction')}>
            {report.map((line, i) => <li key={`${i}-${line}`}>{line}</li>)}
          </ul>
        )}
        <div className="session-browser__table-wrap">
          <DesignTable className="table session-browser__table">
            <thead><tr><th><span className="visually-hidden">{t('ui.sessionBrowser.selectForExport')}</span></th><th>{t('ui.sessionBrowser.session')}</th><th>{t('common.status')}</th><th>{t('ui.sessionBrowser.branch')}</th><th>{t('ui.sessionBrowser.updated')}</th><th><span className="visually-hidden">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {shown.map((session) => {
                const unreadable = session.unreadable !== null;
                const rowBusy = busy !== null && busy.endsWith(`:${session.sessionId}`);
                return (
                  <tr key={session.sessionId} data-session-id={session.sessionId} data-stale={session.stale ? 'true' : 'false'} data-unreadable={unreadable ? 'true' : 'false'}>
                    <td className="session-browser__select">
                      {onExportTrajectory && <DesignCheckbox className="check session-browser__check" aria-label={t('ui.sessionBrowser.selectSessionForTrajectoryExport', { label: session.label })} checked={selected.includes(session.sessionId)} disabled={modal} onChange={() => toggleSelected(session.sessionId)} />}
                    </td>
                    <td><span className="session-browser__name">{session.label}</span><span className="session-browser__detail mono">{session.detail}</span></td>
                    <td>
                      {session.status}
                      {session.stale && <DesignTag kind="outline" className="session-browser__stale">{t('ui.sessionBrowser.stale')}</DesignTag>}
                      {session.awaitingInput && <DesignTag kind="neutral">{t('ui.sessionBrowser.awaitingInput')}</DesignTag>}
                      {session.status === 'waiting' && <DesignTag kind="wait">{t('ui.sessionBrowser.waitingOnAProviderLimit')}</DesignTag>}
                      {/* REQ-SESSION-041: listed, said to be unreadable, with the parse detail; Open refused, Delete offered. */}
                      {unreadable && <><DesignTag kind="fail" className="session-browser__unreadable-tag">{t('ui.sessionBrowser.unreadable')}</DesignTag><span className="session-browser__unreadable mono" data-testid="session-unreadable-detail">{session.unreadable}</span></>}
                    </td>
                    {/* REQ-GIT-122: the row's `<branch or —> · <state>` text. */}
                    <td className="mono" data-testid="session-row-branch">{`${session.branch} · ${session.status}`}</td>
                    <td>{relativeTimeText(session.relativeTime)}</td>
                    <td className="session-browser__row-cell">
                      <div className="session-browser__row-actions">
                      {/* Open stays the row's FIRST button: main's resume seam clicks it by position (ROTARIS_CAPTURE_RESUME). */}
                      <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="session-open" disabled={modal || unreadable} aria-disabled={unreadable} data-refused={unreadable ? 'true' : 'false'} title={unreadable ? t('ui.sessionBrowser.thisSessionCannotBeOpened', { unreadable: session.unreadable }) : undefined} onClick={() => { void open(session.sessionId); }}>{busy === `open:${session.sessionId}` ? t('ui.sessionBrowser.opening') : t('common.open')}</DesignButton>
                      {(onRepair || onDelete || onExportRecords || onExportTrajectory || onOpenLog || onRevealFiles) && (
                        <span className="session-browser__menu-anchor">
                          <DesignButton type="button" className="btn btn-ghost btn-compact" data-testid="session-actions" aria-haspopup="true" aria-expanded={menuFor === session.sessionId} aria-label={t('ui.sessionBrowser.actionsForSession', { label: session.label })} disabled={modal} onClick={() => setMenuFor((m) => (m === session.sessionId ? null : session.sessionId))}>{rowBusy ? t('ui.sessionBrowser.working') : t('common.actions')}</DesignButton>
                          {menuFor === session.sessionId && (
                            <DesignCard className="session-browser__menu card elev-md" role="group" aria-label={t('ui.sessionBrowser.actionsForSession', { label: session.label })} data-testid="session-actions-menu">
                              {onRepair && session.stale && <DesignButton type="button" className="btn btn-ghost btn-compact session-browser__menu-item" data-testid="session-repair" onClick={() => { void repair(session.sessionId); }}>{t('ui.sessionBrowser.repair')}</DesignButton>}
                              {onExportRecords && <DesignButton type="button" className="btn btn-ghost btn-compact session-browser__menu-item" data-testid="session-export-records" onClick={() => { void exportRecords(session.sessionId); }}>{t('ui.sessionBrowser.exportRecords')}</DesignButton>}
                              {onExportTrajectory && <DesignButton type="button" className="btn btn-ghost btn-compact session-browser__menu-item" data-testid="session-export-trajectory" onClick={() => { void exportTrajectories([session.sessionId]); }}>{t('ui.sessionBrowser.exportTrajectory')}</DesignButton>}
                              {onOpenLog && <DesignButton type="button" className="btn btn-ghost btn-compact session-browser__menu-item" data-testid="session-open-log" onClick={() => { void openLog(session.sessionId); }}>{t('ui.sessionBrowser.openLog')}</DesignButton>}
                              {onRevealFiles && <DesignButton type="button" className="btn btn-ghost btn-compact session-browser__menu-item" data-testid="session-reveal-files" onClick={() => { void revealFiles(session.sessionId); }}>{t('ui.sessionBrowser.revealFiles')}</DesignButton>}
                              {onDelete && <DesignButton type="button" className="btn btn-ghost btn-compact session-browser__menu-item session-browser__menu-item--danger" data-testid="session-delete" onClick={() => { setMenuFor(null); setConfirmDelete(session); }}>{t('ui.sessionBrowser.delete')}</DesignButton>}
                            </DesignCard>
                          )}
                        </span>
                      )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && shown.length === 0 && <tr><td colSpan={6} className="session-browser__empty">{sessions.length === 0 ? t('ui.sessionBrowser.thisWorkspaceHasNoStoredSessions') : t('ui.sessionBrowser.noSessionsMatchThisSearch')}</td></tr>}
            </tbody>
          </DesignTable>
          {loading && <p className="session-browser__loading" role="status">{t('ui.sessionBrowser.loadingSessions')}</p>}
        </div>
      </section>
      {confirmDelete && (
        <ConfirmDialog
          testId="session-delete-confirm"
          title={t('ui.sessionBrowser.deleteSession', { label: confirmDelete.label })}
          body={t('ui.sessionBrowser.thisDeletesTheSessionPermanentlyIts')}
          lines={[t('ui.sessionBrowser.session2', { sessionId: confirmDelete.sessionId }), t('ui.sessionBrowser.statusStale', { status: confirmDelete.status, stale: String(confirmDelete.stale) }), t('ui.sessionBrowser.branch2', { branch: confirmDelete.branch }), ...(confirmDelete.unreadable ? [t('ui.sessionBrowser.itsStoredStateIsUnreadable', { unreadable: confirmDelete.unreadable })] : [])]}
          confirmLabel={t('ui.sessionBrowser.deletePermanently')}
          destructive
          busy={busy === `delete:${confirmDelete.sessionId}`}
          onConfirm={() => { const s = confirmDelete; setConfirmDelete(null); void doDelete(s); }}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}
