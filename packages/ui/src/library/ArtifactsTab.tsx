import { t } from '@rotaris/i18n';
import { useEffect, useMemo, useState } from 'react';
import type { ArtifactRowPayload } from '@rotaris/contracts';
import type { LibraryTabProps } from './types.js';
import { Button as DesignButton, EmptyState as DesignEmptyState, Table as DesignTable } from '../design-system/index.js';
import { relativeTimeText } from '@rotaris/contracts';

/**
 * REQ-LIBRARY-108 / REQ-LIBRARY-136 — the Library's Artifacts tab: one ruled section holding a dense flat
 * table of the loaded session's artifacts, and the primary control that opens the inspector for the selected row.
 *
 * Structure is `docs/spec`'s (the title and note, the six columns, the empty label and the button label are the
 * requirement's words); craft is the adopted List/Rules design language — ruled section head, dense rule table
 * with primary/secondary/tertiary ink hierarchy, right-aligned tabular timestamp, 2 px accent selection tick.
 */

export interface ArtifactsTabProps extends LibraryTabProps {
  /** Reads the loaded session's artifacts. Called on mount and whenever `revision` moves (REQ-LIBRARY-105). */
  readonly onRead: () => Promise<{ ok: true; sessionId: string | null; artifacts: readonly ArtifactRowPayload[]; warnings: readonly string[] } | { ok: false; reason: string }>;
  /** REQ-LIBRARY-108: "Inspect / edit selected" and a double-click both request the inspector for that artifact. */
  readonly onInspect: (id: string) => void;
  /** Optional observer so the shell's live tab-count cache (PD-LIBRARY-006) reuses what this tab already read. */
  readonly onLoaded?: ((artifacts: readonly ArtifactRowPayload[]) => void) | undefined;
}

/**
 * REQ-LIBRARY-104: case-insensitive substring matching over title + producer + persona + kind + status. The
 * query arrives already case-folded from the shell, so the fold happens once for all three tabs.
 */
export function artifactMatches(row: ArtifactRowPayload, query: string): boolean {
  if (query === '') return true;
  return `${row.title} ${row.producer} ${row.persona} ${row.kind} ${row.status}`.toLowerCase().includes(query);
}

/** REQ-LIBRARY-108: the status cell appends ` · edited` when the record has been hand-edited. */
export function statusCell(row: ArtifactRowPayload): string {
  return row.edited ? t('library.artifactsTab.edited', { status: row.status }) : row.status;
}

export function ArtifactsTab({ query, revision, onRead, onInspect, onLoaded }: ArtifactsTabProps) {
  const [rows, setRows] = useState<readonly ArtifactRowPayload[]>([]);
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  // REQ-LIBRARY-105: the tab re-reads when the revision moves, and a change that arrived while the Library was
  // off screen is read on the next mount. Nothing here caches: the answer is the stored state each time.
  useEffect(() => {
    let live = true;
    void onRead().then((r) => {
      if (!live) return;
      setLoaded(true);
      if (!r.ok) { setError(r.reason); return; }
      setError(null);
      setRows(r.artifacts);
      setWarnings(r.warnings);
      onLoaded?.(r.artifacts);
    });
    return () => { live = false; };
  }, [onRead, onLoaded, revision]);

  const visible = useMemo(() => rows.filter((r) => artifactMatches(r, query)), [rows, query]);
  // REQ-LIBRARY-111's discipline applied here: a selection that survived the refresh is kept; one that did not is dropped.
  const selectedRow = visible.find((r) => r.id === selected) ?? null;

  return (
    <section className="card card--accent library-artifacts" aria-label={t('library.artifactsTab.sessionArtifacts')} data-testid="library-artifacts" data-artifact-count={String(visible.length)} data-loaded={loaded ? 'yes' : 'no'}>
      <div className="ov-card__head library-sect__head">
        <h2 className="card-kicker library-sect__title">{t('library.artifactsTab.sessionArtifacts')}</h2>
        <span className="card-meta">{t('library.artifactsTab.everythingAgentsPublishedOrReportedIn')}</span>
      </div>
      {error !== null && <div className="composer__error" role="alert" data-testid="library-artifacts-error">{error}</div>}
      {/* REQ-LIBRARY-091: hydration never raises; what it could not read is stated beside what it could. */}
      {warnings.map((w, i) => <div key={i} className="composer__hint" role="status" data-testid="library-artifacts-warning">{w}</div>)}
      {visible.length === 0
        ? (
          <DesignEmptyState className="empty-state library__empty" data-testid="library-artifacts-empty">
            <span className="empty-state-title">{t('library.artifactsTab.noArtifactsHaveBeenPublishedIn')}</span>
            <span className="empty-state-hint">{t('library.artifactsTab.anAgentPublishesOneWithThe')}</span>
          </DesignEmptyState>
        )
        : (
          // REQ-LIBRARY-108: columns auto-size to contents on every refresh — `table-layout: auto` is that rule,
          // and it re-applies on each render because the widths are the browser's function of the cells.
          <div className="library-table-scroll">
            <DesignTable className="table library-artifacts__table" aria-label={t('library.artifactsTab.sessionArtifacts')}>
              <thead>
                <tr><th>{t('library.artifactsTab.title')}</th><th>{t('library.artifactsTab.producer')}</th><th>{t('common.persona')}</th><th>{t('common.kind')}</th><th>{t('common.status')}</th><th className="library-table__num">{t('library.artifactsTab.created')}</th></tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id} className={`library-artifacts__row${row.id === selected ? ' is-selected' : ''}`}
                    data-artifact-id={row.id} data-artifact-slug={row.slug} data-artifact-importance={row.importance}
                    aria-selected={row.id === selected}
                    onClick={() => setSelected(row.id)}
                    onDoubleClick={() => onInspect(row.id)}>
                    <td className="library-artifacts__title" title={row.summary}>{row.title}</td>
                    <td className="library-artifacts__producer mono text-secondary">{row.producer || '—'}</td>
                    <td className="library-artifacts__persona text-secondary">{row.persona || '—'}</td>
                    <td className="library-artifacts__kind text-secondary">{row.kind}</td>
                    <td className="library-artifacts__status text-secondary" data-status={row.status} data-edited={row.edited ? 'yes' : 'no'}>{statusCell(row)}</td>
                    <td className="library-artifacts__created mono text-tertiary library-table__num" title={row.createdAt}>{relativeTimeText(row.createdLabel)}</td>
                  </tr>
                ))}
              </tbody>
            </DesignTable>
          </div>
        )}
      <div className="library-artifacts__actions">
        <DesignButton type="button" className="btn btn-primary" data-testid="library-artifacts-inspect" disabled={selectedRow === null}
          title={selectedRow === null ? t('library.artifactsTab.selectAnArtifactToInspectOr') : t('library.artifactsTab.inspect', { title: selectedRow.title })}
          onClick={() => { if (selectedRow) onInspect(selectedRow.id); }}>{t('library.artifactsTab.inspectEditSelected')}</DesignButton>
      </div>
    </section>
  );
}
