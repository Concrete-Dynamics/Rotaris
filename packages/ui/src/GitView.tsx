import { t } from '@rotaris/i18n';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { presentationStatus, type CheckpointListPayload, type CheckpointPreviewPayload, type CheckpointRestoreOutcomePayload, type GitViewState, type GitWorktreeRow, type PaneLayout, type PresentationStatus, type SessionListItemPayload, relativeTimeText } from '@rotaris/contracts';
import { ConfirmDialog } from './ConfirmDialog.js';
import { WorktreeDialog } from './WorktreeDialog.js';
import { CheckpointProgressDialog, checkpointsEmptyText, RESTORE_CANCELLED, RestoreConfirmDialog, restoreDisabledReason, TREE_UNCHANGED, type ListingState } from './CheckpointDialogs.js';
import { Button as DesignButton, EmptyState as DesignEmptyState, PageHeader as DesignPageHeader, Select as DesignSelect, Table as DesignTable, Tag as DesignTag } from './design-system/index.js';
import { BAND_COUNT_NOTE, BAND_NAME, FLOW_COLUMN_BASE, FLOW_COLUMN_WORKTREES, FLOW_DESCRIPTION, FLOW_EDGES_DESCRIPTION, FLOW_EDGES_NAME, FLOW_LEGEND_NAME, FLOW_NO_BASE, FLOW_NODES_NAME, FLOW_NO_SESSION_CELL, FLOW_TITLE, flowBranch, flowNodeSentence, worktreeBand, worktreeFlow, type FlowBinding, type FlowNode } from './git-flow.js';
import { mergeWord, RUN_STATUS_WORDS } from './state-words.js';

/**
 * REQ-SHELL-023's fifth view. Structure from the specification — REQ-GIT-075 (the header row), 076 (two resizable
 * columns of at least 280 px under the `git` layout key, the four cards), 077/079/085 (the worktrees table and its
 * per-row delete), 078/108 (the history table with the local tint), 080/081/083 (the three buttons' states and
 * tooltips), 086..090 (the checkpoints card — ADR-0039's first execution, Part P: rows from the listing, single-row
 * selection, the reading state on every request, the picker's rebuild rules), 091..100 (the restore flow: preview
 * first, the three refusals, the confirmation, the progress, the notices), 109 (bindings joined by resolved path),
 * 115..117 (the two dialogs), 152 (the visual properties named here are the only ones fixed).
 * Language from docs/design/system: Card, Table/TableCard, EmptyState, Button, Tag, Dialog, the G8 divider; tokens by name.
 */
export const GIT_PANE_MIN = 280;
export const GIT_RIGHT_DEFAULT = 480;
export const GIT_RIGHT_MAX = 900;
export const MERGE_DISABLED_TOOLTIP = () => t('ui.gitView.selectOneOrMoreCompletedIsolated');
export const MERGE_ENABLED_TOOLTIP = () => t('ui.gitView.mergeSelectedCompletedWorktreesIntoBase');
export const NEW_WORKTREE_DISABLED_TOOLTIP = () => t('ui.gitView.openAGitRepositoryBeforeCreating');
export const NOT_A_REPOSITORY = () => t('ui.gitView.notAGitRepository');
export const REFRESHING_LABEL = () => t('ui.gitView.refreshingRepositoryState');
export const CHECKPOINTS_NO_SESSION = () => t('ui.gitView.startOrOpenASessionTo');
export const CHECKPOINTS_EMPTY = () => t('ui.gitView.noCheckpointsAreRecordedForThis');
export const RESTORE_NO_SESSION = () => t('ui.gitView.selectASessionToRestoreOne');
export const RESTORE_NO_ROW = () => t('ui.gitView.selectACheckpointInTheList');
export const COMMIT_POLICY = () => t('ui.gitView.agentsMayCreateLocalCommitsOnly');
/** REQ-GIT-095: the one retry, 150 ms later, against whichever session is selected then. */
export const CHECKPOINT_LISTING_RETRY_MS = 150;

export type CommandFailure = { readonly ok: false; readonly code: string; readonly reason: string };
/** ADR-0039's three desktop commands as the view sees them; every refusal is a value (REQ-GIT-052). */
export interface CheckpointOps {
  readonly list: (sessionId: string) => Promise<{ ok: true; listing: CheckpointListPayload } | CommandFailure>;
  readonly preview: (sessionId: string, sequence: number) => Promise<{ ok: true; preview: CheckpointPreviewPayload } | CommandFailure>;
  readonly restore: (sessionId: string, sequence: number, force: boolean) => Promise<{ ok: true; outcome: CheckpointRestoreOutcomePayload } | CommandFailure>;
}

export interface GitViewProps {
  readonly workspaceRoot: string;
  /** null: not read yet. */
  readonly state: GitViewState | null;
  readonly refreshing: boolean;
  /** REQ-GIT-109: the session list, whose bindings are joined onto the worktree rows by resolved path. */
  readonly sessions: readonly SessionListItemPayload[];
  readonly layout: PaneLayout | undefined;
  readonly onLayout: (layout: PaneLayout) => void;
  readonly onRefresh: () => void;
  readonly onCreateWorktree: (branch: string, path: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly onDeleteWorktree: (path: string, force: boolean) => Promise<{ ok: true } | { ok: false; reason: string; needsForce: boolean }>;
  readonly probePath?: ((path: string) => Promise<{ exists: boolean; nonEmpty: boolean } | null>) | undefined;
  /** REQ-NOTIFY-013 / REQ-SHELL-113: raise a transient on the window's ONE stack; this view owns no surface of its own. */
  readonly onAcknowledge?: ((message: string) => void) | undefined;
  /** ADR-0039: absent means the card stays in its empty states (the listing is never requested). */
  readonly checkpoints?: CheckpointOps | undefined;
  /** REQ-GIT-100: after a successful restore the Git state and the session list are refreshed. */
  readonly onRestored?: (() => void) | undefined;
  /** The focused session, the picker's second fallback (REQ-GIT-088). */
  readonly focusedSessionId?: string | null | undefined;
}

/** The empty value of REQ-GIT-112 renders as an em dash; REQ-GIT-077 fixes the shape of the Files cell. */
export const emptyOr = (n: number | null): string => (n === null ? '—' : String(n));
export function filesCell(row: Pick<GitWorktreeRow, 'additions' | 'deletions' | 'files'>): string {
  return row.additions === null || row.deletions === null || row.files === null ? '—' : `+${row.additions} -${row.deletions} / ${row.files}`;
}
/** REQ-GIT-075: the monospace sync label, or REQ-GIT-081's refreshing text. */
export function syncLabel(state: GitViewState | null, refreshing: boolean): string {
  if (refreshing) return REFRESHING_LABEL();
  if (!state || !state.isRepository) return t('ui.gitView.aheadBehind');
  return t('ui.gitView.aheadBehind2', { ahead: state.ahead, behind: state.behind });
}
/** REQ-GIT-075/161: the branch text — the literal for a non-repository, a distinct marker for a detached checkout. */
export function headerBranch(state: GitViewState | null): string {
  if (!state) return 'reading…';
  if (!state.isRepository) return NOT_A_REPOSITORY();
  if (state.detached) return t('ui.gitView.detachedHEAD');
  return state.branch ?? '—';
}
/** The renderer's path key: separators to `/`, no trailing one, case folded (the join must survive Windows spellings). */
export const pathKey = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/**
 * `status` is the session's PERSISTED execution status, as the session listing carries it (REQ-SESSION-073): what
 * eligibility reads (REQ-GIT-083). It is never drawn as is — `statePhrase` presents it (REQ-NOTIFY-048/049).
 */
export interface RowBinding { readonly sessionId: string; readonly status: string; readonly mergeStatus: string }
/** REQ-GIT-109: bindings joined by resolved path; the latest-updated session wins a tree two sessions name. The status is copied persisted; drawing presents it. */
export function joinBindings(sessions: readonly SessionListItemPayload[]): Map<string, RowBinding> {
  const out = new Map<string, RowBinding>();
  for (const s of sessions) {
    if (!s.worktree) continue;
    const key = pathKey(s.worktree.worktree_path);
    if (!out.has(key)) out.set(key, { sessionId: s.sessionId, status: s.status, mergeStatus: s.worktree.merge_status });
  }
  return out;
}
/**
 * REQ-GIT-109: a worktree row's State cell — the session's execution status, then the binding's merge status (`idle` and
 * `ready` where nothing is bound). One phrase, drawn on one line and never shortened, so both statuses stay legible.
 *
 * The status is the member of REQ-NOTIFY-048 the persisted value presents as (REQ-NOTIFY-049), never the persisted word:
 * until 2026-10-04 a bound row drew it raw, `awaiting_plan_decision · ready` where every other surface reads `paused`
 * (docs/archive/defects/the-git-views-state-cell-renders-the-raw-persisted-execution-status.md).
 */
export const statePhrase = (b: RowBinding | undefined): { readonly status: PresentationStatus; readonly merge: string } => ({ status: b === undefined ? 'idle' : presentationStatus(b.status), merge: b?.mergeStatus ?? 'ready' });
/**
 * REQ-GIT-109: the State column's width — the widest phrase the table draws plus the cell's own padding, in CSS px; `null`
 * when nothing was measured (a renderer that lays nothing out reports zero), which leaves the column at its CSS floor.
 *
 * Until 2026-10-04 the column was a fixed `10ch`, sized for `idle · ready`; a bound row's `completed · ready` is wider and
 * ran on under the Ahead figure (`docs/archive/defects/the-git-views-worktree-state-cell-overruns-the-ahead-column.md`). Both
 * vocabularies are closed but their longest pairing (`awaiting_plan_decision · merge_failed`) would take a third of the
 * pane from every table, so the column is as wide as the phrases actually shown and no wider.
 */
export function stateColumnFit(phraseWidths: readonly number[], cellPadding: number): number | null {
  const widest = Math.max(0, ...phraseWidths.filter((w) => Number.isFinite(w)));
  return widest > 0 ? Math.ceil(widest + Math.max(0, cellPadding)) : null;
}
/**
 * REQ-GIT-077, UIR-002: the least one Branch cell's line can be drawn in, in CSS px — the name at its floor (`min-width`,
 * its first character and the elision marker), every tag whole, and the gaps between them. The tags hold and the name
 * elides (the design material draws a name whole beside its tag, never a tag shortened or dropped), so this is what the
 * Branch column must keep at the minimum window. Until 2026-10-04 nothing kept it: at 1000x680 the base row's `base` and
 * `active` took the column's 9ch, `main` was given no pixel and `active` lay past the cell's edge
 * (docs/archive/defects/the-git-views-base-row-hides-its-branch-name-behind-its-tags-at-the-minimum-window.md).
 */
export function branchLineFloor(nameFloor: number, tagWidths: readonly number[], gap: number): number {
  const finite = (w: number): number => (Number.isFinite(w) ? Math.max(0, w) : 0);
  return [nameFloor, ...tagWidths].reduce((sum, w) => sum + finite(w), 0) + finite(gap) * tagWidths.length;
}
/**
 * The Branch column's floor — the widest line `branchLineFloor` measured plus the cell's padding, in CSS px; `null` when
 * nothing was measured, which leaves the column at its CSS floor (the heading's 9ch). Same rule as `stateColumnFit`.
 */
export const branchColumnFit = (lineFloors: readonly number[], cellPadding: number): number | null => stateColumnFit(lineFloors, cellPadding);
/**
 * REQ-GIT-077: the Files column's width — the widest figure the table draws plus the cell's padding, in CSS px; `null` when
 * nothing was measured, which leaves the column at its CSS floor. Same rule as `stateColumnFit`, for the same reason: the
 * floor (`12ch`) was sized for `+0 -0 / 0`, and a real worktree's `+5300 -431 / 102` measured 115 px of text in the 92 px
 * cell and ran 24 px under the row's delete button (R-097; `docs/design/briefs/git.md`, audit item 1). A figure never
 * wraps and never elides (REQ-GIT-077 fixes its form), so the column takes what its widest one needs.
 */
export const filesColumnFit = (figureWidths: readonly number[], cellPadding: number): number | null => stateColumnFit(figureWidths, cellPadding);
/** The worktree table's measured column floors, as the custom properties shell.css reads; none when nothing was measured. */
export function tableFit(stateFit: number | null, branchFit: number | null, filesFit: number | null = null): CSSProperties | undefined {
  if (stateFit === null && branchFit === null && filesFit === null) return undefined;
  return { ...(stateFit === null ? {} : { '--git-state-fit': `${stateFit}px` }), ...(branchFit === null ? {} : { '--git-branch-fit': `${branchFit}px` }), ...(filesFit === null ? {} : { '--git-files-fit': `${filesFit}px` }) } as CSSProperties;
}
/**
 * What the State and Branch fits are measured again on. Each carries the row's path beside what the column draws, because
 * the row's `tr` is keyed by its path: a moved worktree remounts its row, and an effect that did not run again would go on
 * measuring and observing the detached cells. Until 2026-10-04 neither key carried it, so a row whose path changed with
 * its branch, tags and phrase unchanged measured 0 (its name's floor `NaN`) and dropped out of the fit
 * (docs/archive/defects/the-git-views-column-fits-measure-detached-cells-when-a-rows-path-changes.md).
 */
export const stateFitKey = (rows: readonly GitWorktreeRow[], join: Map<string, RowBinding>): string =>
  rows.map((r) => { const p = statePhrase(join.get(pathKey(r.path))); return `${r.path}\u0000${p.status}\u0000${p.merge}`; }).join('\u0001');
export const branchFitKey = (rows: readonly GitWorktreeRow[]): string =>
  rows.map((r) => `${r.path}\u0000${r.branch ?? ''}\u0000${r.isBase ? 1 : 0}${r.isActive ? 1 : 0}`).join('\u0001');
/** REQ-GIT-083: eligible = a selected row whose session is `completed` and whose binding is `ready` or `merge_failed`. */
export function mergeEligible(rows: readonly GitWorktreeRow[], selected: ReadonlySet<string>, join: Map<string, RowBinding>): GitWorktreeRow[] {
  return rows.filter((r) => selected.has(r.path)).filter((r) => { const b = join.get(pathKey(r.path)); return b !== undefined && b.status === 'completed' && (b.mergeStatus === 'ready' || b.mergeStatus === 'merge_failed'); });
}
/** REQ-GIT-076: the right column clamped so neither column drops below its minimum. */
export function clampGitRight(right: number, containerWidth: number, dividerWidth = 8): number {
  const maxByLeft = containerWidth - GIT_PANE_MIN - dividerWidth;
  return Math.round(Math.max(GIT_PANE_MIN, Math.min(GIT_RIGHT_MAX, right, Math.max(GIT_PANE_MIN, maxByLeft))));
}
/** PD-GIT-003 (over REQ-GIT-086): a picker entry is named by the session's label, the identifier where it has none; the branch follows where there is one. */
export const pickerLabel = (s: SessionListItemPayload): string => { const name = s.label.trim() === '' ? s.sessionId : s.label; return s.worktree ? `${name} · ${s.worktree.branch}` : name; };
/** REQ-GIT-088: the previous choice when it still exists, else the focused session, else the first entry, else none. */
export function effectivePicked(entries: readonly SessionListItemPayload[], picked: string | null, focused: string | null | undefined): string | null {
  if (picked !== null && entries.some((s) => s.sessionId === picked)) return picked;
  if (focused && entries.some((s) => s.sessionId === focused)) return focused;
  return entries[0]?.sessionId ?? null;
}

/**
 * REQ-WORKSPACE-020's three sentences, each closed by its full stop. REQ-SHELL-042, which owns the item, leaves the wording to
 * the implementation; REQ-GIT-122's backticked `Branch this workspace is on: <branch>` with `, N commit(s) ahead` is read as a
 * template, since REQ-SHELL-044 forbids rendering `(s)` as written — the noun agrees with the count instead.
 */
function branchSentence(branch: string, ahead: number): string {
  return t('ui.gitView.branchThisWorkspaceIsOnAhead', { branch, ahead: String(ahead > 0), ahead2: ahead });
}
/** REQ-WORKSPACE-020: what the accessible description adds, and only it, while the item names an isolated worktree's branch. */
export const WORKTREE_BRANCH_NOTE = () => t('ui.gitView.itBelongsToTheIsolatedWorktree');

/**
 * REQ-GIT-122/161: the status strip's branch item — the focused session's worktree branch when set, else the
 * workspace's checked-out branch with `↑<n>` when ahead; a detached checkout and a non-repository are each conveyed
 * in words distinct from a branch name and from each other; an unread repository takes the empty value. Those three
 * states follow REQ-GIT-161, where REQ-WORKSPACE-020 would render the item empty with no tooltip (OQ-193, ruled as built
 * 2026-10-06; PD-WORKSPACE-008). An unborn or unreadable branch is not among them and takes REQ-WORKSPACE-020's empty
 * item (state `empty`: no text, no icon, no tooltip, no description); until fin22 it was drawn as a branch named `—`
 * (docs/archive/defects/the-status-strips-branch-item-draws-an-unborn-branch-as-a-branch-named-dash.md).
 *
 * REQ-WORKSPACE-020: a worktree branch is "rendered exactly as any other branch name is" — its ` ↑{n}` and its sentences are
 * the base checkout's, the count read against THAT branch's upstream (the snapshot row's `upstreamAhead`, never the base
 * checkout's `ahead` nor the row's base-branch `ahead`); only the accessible `description` adds that the branch is the
 * isolated worktree's. Elsewhere the tooltip and the description are one and the same string. Until the acceptance repair
 * (F8, 2026-10-03) the worktree branch had no marker and one sentence of its own for both, "Branch this session's worktree is
 * on: {branch}".
 */
export function branchStripItem(state: GitViewState | null, focusedWorktreeBranch: string | null): { text: string; suffix?: string; title: string; description: string; state: 'branch' | 'detached' | 'none' | 'unknown' | 'empty' } {
  // REQ-WORKSPACE-149 rule 2 shortens the branch NAME; the ` ↑{n}` marker is drawn after it, whole (`suffix`).
  const named = (branch: string, ahead: number) => ({ text: branch, ...(ahead > 0 ? { suffix: ` ↑${ahead}` } : {}), title: branchSentence(branch, ahead), state: 'branch' as const });
  if (focusedWorktreeBranch !== null) {
    // Before the first read, or with the tree not listed, the comparison cannot be made: 0 (REQ-WORKSPACE-029).
    const ahead = state?.worktrees.find((w) => w.branch === focusedWorktreeBranch)?.upstreamAhead ?? 0;
    const item = named(focusedWorktreeBranch, ahead);
    return { ...item, description: `${item.title} ${WORKTREE_BRANCH_NOTE()}` };
  }
  const plain = <T extends { title: string }>(item: T) => ({ ...item, description: item.title });
  if (state === null) return plain({ text: '—', title: t('ui.gitView.branchThisWorkspaceIsOnNot'), state: 'unknown' as const });
  if (!state.isRepository) return plain({ text: state.gitAvailable ? t('ui.gitView.noGitRepository') : t('ui.gitView.noGit'), title: state.gitAvailable ? t('ui.gitView.thisFolderIsNotAGit') : t('ui.gitView.gitIsNotInstalledOrNot'), state: 'none' as const });
  if (state.detached) return plain({ text: t('ui.gitView.detachedHEAD'), title: t('ui.gitView.thisWorkspaceIsOnNoBranch'), state: 'detached' as const });
  // REQ-WORKSPACE-020's empty item — no text, no icon, no arrow, no tooltip — for an unborn branch (REQ-WORKSPACE-029's empty
  // name), and REQ-GIT-161's empty value of REQ-GIT-112 for a branch that could not be read: PD-WORKSPACE-008 names neither.
  // Until fin22 both drew a branch named `—` ("Branch this workspace is on: —."), with the branch icon.
  if (state.branch === null || state.branch === '') return { text: '', title: '', description: '', state: 'empty' as const };
  return plain(named(state.branch, state.ahead));
}

const NO_ROWS: readonly GitWorktreeRow[] = [];

type Dialog =
  | { kind: 'create' }
  | { kind: 'confirm', row: GitWorktreeRow }
  | { kind: 'confirm-force', row: GitWorktreeRow, reason: string }
  | { kind: 'failure', title: string, text: string }
  | null;

/** REQ-GIT-096..100: the restore flow's one state at a time. */
type Flow =
  | { kind: 'inspecting'; sessionId: string; sequence: number }
  | { kind: 'confirm'; preview: CheckpointPreviewPayload }
  | { kind: 'restoring'; sessionId: string; sequence: number }
  | { kind: 'message'; title: string; text: string }
  | null;

function Card({ kicker, children, className = '', actions, testId }: { kicker: string; children: React.ReactNode; className?: string; actions?: React.ReactNode; testId?: string }) {
  return (
    <section className={`card git-card ${className}`} aria-label={kicker} data-testid={testId}>
      <div className="git-card__head"><span className="card-kicker">{kicker}</span>{actions}</div>
      {children}
    </section>
  );
}

export function GitView(props: GitViewProps) {
  const { workspaceRoot, state, refreshing, sessions, layout, onLayout, checkpoints, onRestored, focusedSessionId } = props;
  const join = useMemo(() => joinBindings(sessions), [sessions]);
  // A stable empty list: a fresh `[]` per render would make the selection reconciliation below loop (React's "too many re-renders", found on first execution).
  const rows = useMemo(() => state?.worktrees ?? NO_ROWS, [state]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  /**
   * REQ-SHELL-113: the window has no second transient surface. This view used to draw its own fixed toast; it now
   * raises the ONE acknowledgement stack of REQ-NOTIFY-013 through the callback the root supplies, and draws nothing.
   */
  const setToast = props.onAcknowledge ?? (() => undefined);
  const [pickedSession, setPickedSession] = useState<string | null>(null);
  // A selection survives a refresh only for rows that still exist (REQ-GIT-079: rebuilt each refresh, nothing stale).
  const [seenRows, setSeenRows] = useState(rows);
  if (seenRows !== rows) { setSeenRows(rows); const alive = new Set(rows.map((r) => r.path)); if ([...selected].some((p) => !alive.has(p))) setSelected(new Set([...selected].filter((p) => alive.has(p)))); }
  // The G8 divider: pointer drag and Left/Right/Home/End; the split persists under `panels/git/state` (REQ-GIT-153).
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [right, setRight] = useState<number>(() => layout?.sizes[1] ?? GIT_RIGHT_DEFAULT);
  const [seenLayout, setSeenLayout] = useState(layout);
  if (seenLayout !== layout) { setSeenLayout(layout); if (layout) setRight(layout.sizes[1] ?? GIT_RIGHT_DEFAULT); }
  const commit = useCallback((value: number) => {
    const width = bodyRef.current?.clientWidth ?? 1280;
    const next = clampGitRight(value, width);
    setRight(next);
    onLayout({ version: 1, panes: 2, sizes: [Math.max(GIT_PANE_MIN, width - next - 8), next] });
  }, [onLayout]);
  const drag = useRef<{ startX: number; startRight: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => { drag.current = { startX: e.clientX, startRight: right }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => { if (drag.current) setRight(clampGitRight(drag.current.startRight - (e.clientX - drag.current.startX), bodyRef.current?.clientWidth ?? 1280)); };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => { if (!drag.current) return; const v = clampGitRight(drag.current.startRight - (e.clientX - drag.current.startX), bodyRef.current?.clientWidth ?? 1280); drag.current = null; commit(v); };
  const onDividerKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 16;
    if (e.key === 'ArrowLeft') { e.preventDefault(); commit(right + step); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); commit(right - step); }
    else if (e.key === 'Home') { e.preventDefault(); commit(GIT_RIGHT_DEFAULT); }
    else if (e.key === 'End') { e.preventDefault(); commit(GIT_PANE_MIN); }
  };

  // REQ-GIT-077: multi-row selection — click selects one, Ctrl toggles, Shift extends from the anchor in table order.
  const selectRow = (e: MouseEvent, path: string) => {
    if (e.shiftKey && anchor.current !== null) {
      const a = rows.findIndex((r) => r.path === anchor.current), b = rows.findIndex((r) => r.path === path);
      if (a >= 0 && b >= 0) { const [lo, hi] = a < b ? [a, b] : [b, a]; setSelected(new Set(rows.slice(lo, hi + 1).map((r) => r.path))); return; }
    }
    if (e.ctrlKey || e.metaKey) { const next = new Set(selected); if (next.has(path)) next.delete(path); else next.add(path); setSelected(next); anchor.current = path; return; }
    setSelected(new Set([path]));
    anchor.current = path;
  };

  // REQ-GIT-109: the State column measured to its widest phrase. Each phrase is an inline-block that never wraps, so its
  // width is its own text's and not the column's: widening the column cannot move the figure that widened it. The
  // observer re-measures when a phrase changes size without the rows changing — a face finishing loading, the type scale.
  const worktreeTable = useRef<HTMLTableElement | null>(null);
  const [stateFit, setStateFit] = useState<number | null>(null);
  const phraseKey = stateFitKey(rows, join);
  useLayoutEffect(() => {
    const table = worktreeTable.current;
    if (!table) return;
    const phrases = Array.from(table.querySelectorAll<HTMLElement>('.git__state-phrase'));
    const measure = () => {
      const cell = phrases[0]?.closest('td');
      const style = cell ? getComputedStyle(cell) : null;
      const padding = style ? (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0) : 0;
      setStateFit(stateColumnFit(phrases.map((p) => p.getBoundingClientRect().width), padding));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    for (const p of phrases) observer.observe(p);
    return () => { observer.disconnect(); };
  }, [phraseKey]);

  // REQ-GIT-077, UIR-002: the Branch column keeps, at the minimum window, the widest line a row needs with its name at
  // its floor and its tags whole (`branchLineFloor`); a column with more room gives the name the rest. Re-measured when a
  // tag changes size without the rows changing (a face finishing loading, the type scale).
  const [branchFit, setBranchFit] = useState<number | null>(null);
  const branchKey = branchFitKey(rows);
  useLayoutEffect(() => {
    const table = worktreeTable.current;
    if (!table) return;
    const lines = Array.from(table.querySelectorAll<HTMLElement>('.git__branch-line'));
    const measure = () => {
      const floors = lines.map((line) => {
        const name = line.querySelector<HTMLElement>('.git__branch-name');
        const tags = Array.from(line.querySelectorAll<HTMLElement>('.tag'));
        const style = getComputedStyle(line);
        return branchLineFloor(name ? parseFloat(getComputedStyle(name).minWidth) : 0, tags.map((t) => t.getBoundingClientRect().width), parseFloat(style.columnGap));
      });
      const cell = lines[0]?.closest('td');
      const style = cell ? getComputedStyle(cell) : null;
      const padding = style ? (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0) : 0;
      setBranchFit(branchColumnFit(floors, padding));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    for (const tag of table.querySelectorAll<HTMLElement>('.git__branch-line .tag')) observer.observe(tag);
    return () => { observer.disconnect(); };
  }, [branchKey]);

  // REQ-GIT-077: the Files column measured to its widest figure, as the State column is to its widest phrase. Each figure
  // is an inline-block that never wraps, so its width is its own text's and widening the column cannot move it.
  const [filesFit, setFilesFit] = useState<number | null>(null);
  const filesKey = rows.map((r) => filesCell(r)).join('|');
  useLayoutEffect(() => {
    const table = worktreeTable.current;
    if (!table) return;
    const figures = Array.from(table.querySelectorAll<HTMLElement>('.git__files-figure'));
    const measure = () => {
      const cell = figures[0]?.closest('td');
      const style = cell ? getComputedStyle(cell) : null;
      const padding = style ? (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0) : 0;
      setFilesFit(filesColumnFit(figures.map((f) => f.getBoundingClientRect().width), padding));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    for (const f of figures) observer.observe(f);
    return () => { observer.disconnect(); };
  }, [filesKey]);

  const eligible = mergeEligible(rows, selected, join);
  const hasBranch = state?.isRepository === true && state.branch !== null;
  const existingBranches = rows.flatMap((r) => (r.branch === null ? [] : [r.branch]));

  // REQ-GIT-117: delete → confirm → attempt without force → on Git's refusal for uncommitted work, the second confirmation.
  const deleteRow = async (row: GitWorktreeRow, force: boolean) => {
    setBusy(true);
    const r = await props.onDeleteWorktree(row.path, force);
    setBusy(false);
    if (r.ok) { setDialog(null); setToast(t('ui.gitView.worktreeDeleted')); return; }
    if (!force && r.needsForce) { setDialog({ kind: 'confirm-force', row, reason: r.reason }); return; }
    setDialog({ kind: 'failure', title: t('ui.gitView.couldNotDeleteWorktree'), text: r.reason });
  };

  // ── The checkpoints card (REQ-GIT-086..090) ──
  const pickerEntries = sessions;
  const effectivePick = effectivePicked(pickerEntries, pickedSession, focusedSessionId);
  const pickRef = useRef<string | null>(effectivePick);
  useEffect(() => { pickRef.current = effectivePick; }, [effectivePick]);
  const [listing, setListing] = useState<ListingState>({ state: 'none' });
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);
  const [flow, setFlow] = useState<Flow>(null);
  const [listingTick, setListingTick] = useState(0);
  const pendingPreview = useRef<{ sessionId: string; sequence: number } | null>(null);
  // A change of effective selection drops the row selection (the derive-during-render pattern, as the worktree rows above).
  const [seenPick, setSeenPick] = useState(effectivePick);
  if (seenPick !== effectivePick) { setSeenPick(effectivePick); setSelectedSeq(null); }
  const requestRef = useRef<(sessionId: string, retried: boolean) => Promise<void>>(async () => undefined);
  const requestListing = async (sessionId: string, retried: boolean): Promise<void> => {
    if (!checkpoints) return;
    // REQ-GIT-095: the reading state on every request, then exactly one settle; a result for another session is stale.
    setListing({ state: 'reading', sessionId });
    const r = await checkpoints.list(sessionId);
    if (pickRef.current !== sessionId) return;
    if (!r.ok && r.code === 'checkpoint.busy' && !retried) {
      // The single retry, 150 ms later, against whichever session is selected at that moment.
      setTimeout(() => { const now = pickRef.current; if (now) void requestRef.current(now, true); }, CHECKPOINT_LISTING_RETRY_MS);
      return;
    }
    if (!r.ok) {
      if (r.code === 'checkpoint.store') { setListing({ state: 'empty', sessionId, reason: null }); setDialog({ kind: 'failure', title: t('ui.gitView.couldNotReadThisSessionsCheckpoints'), text: r.reason }); return; }
      setListing({ state: 'unavailable', sessionId, reason: r.reason });
      return;
    }
    setListing({ state: 'ready', sessionId, listing: r.listing });
  };
  useEffect(() => { requestRef.current = requestListing; });
  // REQ-GIT-088: a change of effective selection requests that session's listing; no session clears the rows.
  useEffect(() => {
    queueMicrotask(() => {
      if (pickRef.current === null) { setListing({ state: 'none' }); return; }
      void requestRef.current(pickRef.current, false);
    });
  }, [effectivePick, listingTick]);
  const listedRows = listing.state === 'ready' && listing.sessionId === effectivePick ? listing.listing.rows : [];
  const emptyText = checkpointsEmptyText(listing, CHECKPOINTS_NO_SESSION(), CHECKPOINTS_EMPTY());
  const restoreReason = restoreDisabledReason(listing, selectedSeq !== null && listedRows.some((r) => r.sequence === selectedSeq) ? selectedSeq : null, RESTORE_NO_SESSION(), RESTORE_NO_ROW());
  const refreshListing = () => setListingTick((t) => t + 1);

  // ── The restore flow (REQ-GIT-096..100) ──
  const startRestore = async () => {
    if (!checkpoints || effectivePick === null || selectedSeq === null || restoreReason !== null || flow !== null) return;
    const sessionId = effectivePick;
    const sequence = selectedSeq;
    pendingPreview.current = { sessionId, sequence };
    setFlow({ kind: 'inspecting', sessionId, sequence });
    const r = await checkpoints.preview(sessionId, sequence);
    // REQ-GIT-096: a preview arriving for a session/sequence no longer pending is ignored.
    if (pendingPreview.current?.sessionId !== sessionId || pendingPreview.current.sequence !== sequence) return;
    pendingPreview.current = null;
    if (!r.ok) {
      if (r.code === 'checkpoint.busy') { setFlow(null); setToast(r.reason); return; }
      if (r.code === 'checkpoint.unrecorded') { setFlow({ kind: 'message', title: t('ui.gitView.checkpointCannotBeRestored', { sequence }), text: t('ui.gitView.checkpointIsNoLongerRecordedFor', { sequence }) }); refreshListing(); return; }
      setFlow({ kind: 'message', title: t('ui.gitView.checkpointCannotBeRestored', { sequence }), text: r.reason });
      return;
    }
    if (!r.preview.restorable) { setFlow({ kind: 'message', title: t('ui.gitView.checkpointCannotBeRestored', { sequence }), text: r.preview.blockedReason }); return; }
    setFlow({ kind: 'confirm', preview: r.preview });
  };
  const confirmRestore = async (preview: CheckpointPreviewPayload) => {
    if (!checkpoints) return;
    const { sessionId, sequence } = preview;
    setFlow({ kind: 'restoring', sessionId, sequence });
    const r = await checkpoints.restore(sessionId, sequence, preview.dirty.length > 0);
    if (!r.ok) {
      setFlow(r.code === 'checkpoint.busy' ? null : { kind: 'message', title: t('ui.gitView.checkpointWasNotRestored', { sequence }), text: r.reason });
      if (r.code === 'checkpoint.busy') setToast(r.reason);
      return;
    }
    if (!r.outcome.restored) { setFlow({ kind: 'message', title: t('ui.gitView.checkpointWasNotRestored', { sequence }), text: r.outcome.blockedReason || TREE_UNCHANGED() }); refreshListing(); return; }
    // REQ-GIT-100: the persistent notice is main's; here the Git state and the listing refresh.
    setFlow(null);
    refreshListing();
    onRestored?.();
  };
  const cancelRestore = () => { setFlow(null); setToast(RESTORE_CANCELLED()); };

  // ── PD-GIT-005: the worktree flow and the metrics band, from the same rows the table draws ──
  const rowByPath = useMemo(() => new Map(rows.map((r) => [r.path, r] as const)), [rows]);
  const flowBindings = useMemo(() => {
    const out = new Map<string, FlowBinding>();
    for (const row of rows) {
      const b = join.get(pathKey(row.path));
      if (b === undefined) continue;
      const p = statePhrase(b);
      out.set(row.path, { sessionId: b.sessionId, status: p.status, merge: p.merge });
    }
    return out;
  }, [rows, join]);
  const gitFlow = useMemo(() => worktreeFlow(rows, flowBindings), [rows, flowBindings]);
  // REQ-GIT-086/088: the band's checkpoint figure is the listing the card below already holds, and nothing of its own.
  const checkpointCount = listing.state === 'ready' && listing.sessionId === effectivePick ? listedRows.length : null;
  const band = worktreeBand(state, checkpointCount, effectivePick);
  /**
   * PD-GIT-005 clause 3/4: a node is a control (a button, so it is reachable by keyboard and says what it is), and the
   * actions beside it are the header's own disabled `Merge selected` (REQ-GIT-075/083) and the table's own removal, which
   * opens the same two-step dialog. No control here resets, re-creates or merges anything (PD-GIT-005 clause 6).
   */
  const renderFlowNode = (n: FlowNode) => {
    const row = rowByPath.get(n.path);
    if (row === undefined) return null;
    const isSelected = selected.has(n.path);
    const eligibleHere = mergeEligible([row], new Set([n.path]), join).length > 0;
    return (
      <div key={n.path} className={isSelected ? 'git-flow__node is-selected' : 'git-flow__node'} data-testid="git-flow-node" data-path={n.path} data-branch={n.branch ?? ''} data-base={n.isBase ? '1' : '0'} data-active={n.isActive ? '1' : '0'}>
        <DesignButton type="button" className="git-flow__node-main" data-testid="git-flow-node-select" aria-pressed={isSelected} aria-label={flowNodeSentence(n)} title={n.path} onClick={(e) => selectRow(e, n.path)}>
          <span className="git-flow__branch mono"><span className="git-flow__branch-name" title={flowBranch(n)}>{flowBranch(n)}</span>{row.isBase && <DesignTag kind="outline" data-testid="git-flow-tag-base">{t('ui.gitView.base')}</DesignTag>}{row.isActive && <DesignTag kind="accent" data-testid="git-flow-tag-active">{t('ui.gitView.active')}</DesignTag>}</span>
          <span className="git-flow__path mono">{n.path}</span>
          <span className="git-flow__state">{RUN_STATUS_WORDS[n.status]}<span className="git-flow__merge text-secondary"> · {mergeWord(n.merge)}</span></span>
          <span className="git-flow__session mono">{n.sessionId ?? FLOW_NO_SESSION_CELL}</span>
          <span className="git-flow__files mono">{n.files}</span>
        </DesignButton>
        <span className="git-flow__actions">
          <DesignButton type="button" className="btn btn-secondary btn-compact" data-testid="git-flow-integrate" disabled title={eligibleHere ? MERGE_ENABLED_TOOLTIP() : MERGE_DISABLED_TOOLTIP()} aria-label={t('ui.gitView.mergeSelected', { flowBranch: flowBranch(n) })}>{t('ui.gitView.mergeSelected2')}</DesignButton>
          {!row.isBase && !row.isActive && (
            <DesignButton type="button" className="btn btn-danger btn-compact git-flow__remove" data-testid="git-flow-remove" aria-label={t('ui.gitView.deleteWorktree', { flowBranch: flowBranch(n) })} title={t('ui.gitView.deleteThisWorktree')} disabled={busy} onClick={(e) => { e.stopPropagation(); setDialog({ kind: 'confirm', row }); }}>{t('common.delete')}</DesignButton>
          )}
        </span>
      </div>
    );
  };

  return (
    <div className="git" data-testid="git">
      <DesignPageHeader className="git__header page-header">
        {/* PD-GIT-002 (narrowing REQ-GIT-075): the title is the rail label; "workspace" names another view. */}
        <h1 className="display git__title">{t('ui.gitView.git')}</h1>
        <span className="git__branch mono" data-testid="git-branch" data-detached={state?.detached ? '1' : '0'} data-repository={state?.isRepository ? '1' : '0'}>{headerBranch(state)}</span>
        <span className="git__sync mono" data-testid="git-sync" aria-live="polite">{syncLabel(state, refreshing)}</span>
        <span className="git__spacer" />
        <DesignButton type="button" className="btn btn-secondary" data-testid="git-refresh" disabled={refreshing} onClick={props.onRefresh}>{refreshing ? t('ui.gitView.refreshing') : t('ui.gitView.refresh')}</DesignButton>
        <DesignButton type="button" className="btn btn-primary" data-testid="git-new-worktree" disabled={!hasBranch} title={hasBranch ? undefined : NEW_WORKTREE_DISABLED_TOOLTIP()} onClick={() => setDialog({ kind: 'create' })}>{t('ui.gitView.newWorktree')}</DesignButton>
        {/* REQ-GIT-083: integration is owed (ADR-0039's neighbour); the button carries the disabled text in this build. */}
        <DesignButton type="button" className="btn btn-secondary" data-testid="git-merge" disabled title={eligible.length > 0 ? MERGE_ENABLED_TOOLTIP() : MERGE_DISABLED_TOOLTIP()}>{t('ui.gitView.mergeSelected2')}</DesignButton>
      </DesignPageHeader>
      {/* PD-GIT-005 clause 5: the metrics band. Every figure is named, and one the build has not read is the em dash of REQ-GIT-112. */}
      <div className="git-flow__band" role="group" aria-label={BAND_NAME()} aria-description={BAND_COUNT_NOTE()} data-testid="git-band">
        {band.map((tile) => (
          <div key={tile.key} className="git-flow__tile" data-testid="git-band-tile" data-tile={tile.key}>
            <span className="card-kicker">{tile.label}</span>
            <span className="git-flow__tile-value mono">{tile.value}</span>
            <span className="card-meta">{tile.detail}</span>
          </div>
        ))}
      </div>
      <div className="git__body" ref={bodyRef} style={{ gridTemplateColumns: `minmax(${GIT_PANE_MIN}px, 1fr) 8px ${right}px` }}>
        <div className="git__column git__left">
          {/*
            PD-GIT-005: the flow is an ADDITION beside the table, never a replacement of it. Nodes are focusable
            controls in named columns (clause 3), the edges an ordered textual alternative under them, and the legend
            names the merge vocabulary the nodes carry (REQ-GIT-083). Nothing here is positioned, and nothing here
            promises an integration, a reset or a merge this build does not have (clauses 4 and 6).
          */}
          <section className="git-flow" role="region" aria-label={FLOW_TITLE()} aria-description={FLOW_DESCRIPTION()} data-testid="git-flow" data-nodes={gitFlow.nodes.length} data-has-base={gitFlow.hasBase ? '1' : '0'}>
            <header className="git-flow__head">
              <span className="card-kicker">{FLOW_TITLE()}</span>
              <span className="card-meta" data-testid="git-flow-summary">{gitFlow.summary}</span>
            </header>
            {gitFlow.nodes.length === 0 ? (
              <DesignEmptyState className="empty-state git__empty" data-testid="git-flow-empty"><span className="empty-state-title">{t('ui.gitView.noGitWorktreesFoundForThis')}</span></DesignEmptyState>
            ) : (
              <>
                <div className="git-flow__cols" role="group" aria-label={FLOW_NODES_NAME()} data-testid="git-flow-nodes">
                  <div className="git-flow__col" data-testid="git-flow-column" data-depth="0">
                    <span className="card-kicker">{FLOW_COLUMN_BASE()}</span>
                    {gitFlow.nodes.filter((n) => n.isBase).map((n) => renderFlowNode(n))}
                  </div>
                  <div className="git-flow__col" data-testid="git-flow-column" data-depth="1">
                    <span className="card-kicker">{FLOW_COLUMN_WORKTREES()}</span>
                    {gitFlow.nodes.filter((n) => !n.isBase).map((n) => renderFlowNode(n))}
                  </div>
                </div>
                {/* REQ-TRACE-328's textual alternative, applied here: the same edges, in the same order, as sentences. */}
                <ol className="git-flow__edges" data-testid="git-flow-edges" aria-label={FLOW_EDGES_NAME()} aria-description={FLOW_EDGES_DESCRIPTION()}>
                  {gitFlow.edges.map((e) => <li key={`${e.from}|${e.relation}|${e.to}`} data-testid="git-flow-edge"><span className="mono">{e.relation}</span> — {e.sentence}</li>)}
                </ol>
                {gitFlow.edges.length === 0 && <p className="git-flow__empty card-meta" data-testid="git-flow-no-edges">{FLOW_NO_BASE()}</p>}
                <ul className="git-flow__legend" data-testid="git-flow-legend" aria-label={FLOW_LEGEND_NAME()}>
                  {gitFlow.legend.map((l) => <li key={l.key} className="git-flow__legend-item" data-merge={l.key}><span className="git-flow__swatch" aria-hidden="true" />{l.label}</li>)}
                </ul>
              </>
            )}
          </section>
          <Card kicker={t('ui.gitView.worktrees')} className="table-card git-card--table" testId="git-worktrees" actions={<span className="card-meta">{t('ui.gitView.listed', { n: rows.length })}</span>}>
            {rows.length === 0 ? (
              <DesignEmptyState className="empty-state git__empty" data-testid="git-worktrees-empty"><span className="empty-state-title">{t('ui.gitView.noGitWorktreesFoundForThis')}</span></DesignEmptyState>
            ) : (
              <DesignTable ref={worktreeTable} style={tableFit(stateFit, branchFit, filesFit)} className="table git__table git__worktree-table" aria-multiselectable="true" aria-label={t('ui.gitView.worktrees')} aria-description={t('ui.gitView.scrollHorizontallyWhenTheWorktreeColumns')}>
                {/* Seven columns whose content floor is wider than this pane at the minimum window. The five
                    that cannot give way take the width they need; Branch and Session elide (UIR-002) and share
                    whatever is left. See `.git__worktree-table` in shell.css for the measured figures. */}
                <colgroup>
                  <col className="git__col-branch" /><col className="git__col-session" /><col className="git__col-state" />
                  <col className="git__col-count" /><col className="git__col-count" /><col className="git__col-files" /><col className="git__col-actions" />
                </colgroup>
                <thead><tr><th>{t('ui.gitView.branch')}</th><th>{t('ui.gitView.session')}</th><th>{t('ui.gitView.state')}</th><th>{t('ui.gitView.ahead')}</th><th>{t('ui.gitView.behind')}</th><th>{t('ui.gitView.files')}</th><th>{t('common.actions')}</th></tr></thead>
                <tbody>
                  {rows.map((row) => {
                    const b = join.get(pathKey(row.path));
                    const phrase = statePhrase(b);
                    const isSelected = selected.has(row.path);
                    return (
                      <tr key={row.path} className={isSelected ? 'git__row is-selected' : 'git__row'} data-path={row.path} data-base={row.isBase ? '1' : '0'} data-active={row.isActive ? '1' : '0'} data-session={b?.sessionId ?? ''} aria-selected={isSelected} title={row.path} onClick={(e) => selectRow(e, row.path)}>
                        <td className="mono git__cell-branch">
                          {/* The line is a flex box INSIDE the cell, so the cell stays a table cell and spans its row
                              (until 2026-10-04 the cell itself was the flex box, wrapped in an anonymous cell and only as
                              tall as its content). UIR-002: the name elides, never fragmented — the full branch is the
                              tooltip — and the tags hold. */}
                          <div className="git__branch-line">
                            <span className="git__branch-name" title={row.branch ?? t('ui.gitView.detached')}>{row.branch ?? t('ui.gitView.detached')}</span>
                            {row.isBase && <DesignTag kind="outline" data-testid="git-tag-base">{t('ui.gitView.base')}</DesignTag>}
                            {row.isActive && <DesignTag kind="accent" data-testid="git-tag-active">{t('ui.gitView.active')}</DesignTag>}
                          </div>
                        </td>
                        <td className="mono git__cell-session" title={b?.sessionId ?? '-'}>{b?.sessionId ?? '-'}</td>
                        <td className="git__cell-state"><span className="git__state-phrase">{RUN_STATUS_WORDS[phrase.status]}<span className="git__merge-status text-secondary"> · {mergeWord(phrase.merge)}</span></span></td>
                        <td className="mono">{emptyOr(row.ahead)}</td>
                        <td className="mono">{emptyOr(row.behind)}</td>
                        <td className="mono git__cell-files"><span className="git__files-figure">{filesCell(row)}</span></td>
                        <td className="git__cell-actions">
                          {!row.isBase && !row.isActive && (
                            <DesignButton type="button" className="btn btn-danger btn-compact git__delete" aria-label={t('ui.gitView.deleteWorktree2', { branch: row.branch ?? t('ui.gitView.detached') })} title={t('ui.gitView.deleteThisWorktree')} disabled={busy} onClick={(e) => { e.stopPropagation(); setDialog({ kind: 'confirm', row }); }}>{t('common.delete')}</DesignButton>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </DesignTable>
            )}
          </Card>
          <Card kicker={t('ui.gitView.sessionCheckpoints')} testId="git-checkpoints" actions={(
            <div className="git__checkpoint-actions">
              <DesignSelect className="input select git__picker" aria-label={t('ui.gitView.checkpointSession')} data-testid="git-checkpoint-session" disabled={pickerEntries.length === 0} value={effectivePick ?? ''} onChange={(e) => setPickedSession(e.currentTarget.value)}>
                {pickerEntries.map((s) => <option key={s.sessionId} value={s.sessionId} title={s.sessionId}>{pickerLabel(s)}</option>)}
              </DesignSelect>
              <DesignButton type="button" className="btn btn-secondary" disabled={restoreReason !== null || flow !== null} title={restoreReason ?? undefined} data-testid="git-restore" data-reason={restoreReason ?? ''} onClick={() => { void startRestore(); }}>{t('ui.gitView.restoreCheckpoint')}</DesignButton>
            </div>
          )}>
            <div className="git__table-scroll" tabIndex={0} aria-label={t('ui.gitView.checkpointColumns')} aria-description={t('ui.gitView.scrollHorizontallyWhenTheCheckpointColumns')}>
              <DesignTable className="table git__table git__checkpoint-table" aria-label={t('ui.gitView.checkpoints')} aria-description={t('ui.gitView.rowsAreOrderedOldestFirst')} data-testid="git-checkpoint-table" data-state={listing.state}>
                <thead><tr><th>{t('ui.gitView.checkpoint')}</th><th>{t('ui.gitView.created')}</th><th>{t('ui.gitView.iteration')}</th><th>{t('ui.gitView.filesChanged')}</th><th>{t('common.kind')}</th></tr></thead>
                <tbody>
                  {listedRows.map((c) => {
                    const isSelected = selectedSeq === c.sequence;
                    return (
                      <tr key={c.sequence} className={isSelected ? 'git__ckpt-row is-selected' : 'git__ckpt-row'} data-testid="git-checkpoint-row" data-sequence={c.sequence} data-kind={c.kind} aria-selected={isSelected} onClick={() => setSelectedSeq(c.sequence)}>
                        <td className="mono">{c.sequence}</td>
                        <td className="mono">{c.createdLabel}</td>
                        <td className="mono">{c.iteration}</td>
                        <td className="mono">{c.files}</td>
                        <td>{c.kind}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </DesignTable>
            </div>
            {emptyText !== null && <DesignEmptyState className="empty-state git__empty" data-testid="git-checkpoints-empty" aria-live="polite"><span className="empty-state-hint">{emptyText}</span></DesignEmptyState>}
          </Card>
        </div>
        <div className="git__divider" role="separator" aria-orientation="vertical" aria-label={t('ui.gitView.resizeTheCommitHistoryColumn')} aria-valuemin={GIT_PANE_MIN} aria-valuemax={GIT_RIGHT_MAX} aria-valuenow={right} tabIndex={0}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onKeyDown={onDividerKey} data-testid="git-divider" />
        <div className="git__column git__right" style={{ width: right }}>
          <Card kicker={t('ui.gitView.commitHistory')} className="table-card git-card--table" testId="git-history" actions={<span className="card-meta">{t('ui.gitView.of', { n: state?.history.length ?? 0, value: 30 })}</span>}>
            {(state?.history.length ?? 0) === 0 ? (
              <DesignEmptyState className="empty-state git__empty" data-testid="git-history-empty"><span className="empty-state-title">{t('ui.gitView.noCommitHistoryIsAvailable')}</span></DesignEmptyState>
            ) : (
              // UIR-012: the list scrolls inside its own card, so a thirty-commit history ends on the
              // card's edge instead of running under the status strip.
              <div className="git__table-body" tabIndex={0} aria-label={t('ui.gitView.commitHistoryRows')} aria-description={t('ui.gitView.scrollVerticallyWhenTheHistoryExceeds')}>
              <DesignTable className="table git__table" aria-label={t('ui.gitView.commitHistory')}>
                <thead><tr><th>{t('ui.gitView.commit')}</th><th>{t('ui.gitView.message')}</th><th>{t('ui.gitView.author')}</th><th>{t('ui.gitView.age')}</th></tr></thead>
                <tbody>
                  {state!.history.map((c) => (
                    <tr key={c.hash} className={c.local ? 'git__commit is-local' : 'git__commit'} data-local={c.local ? '1' : '0'} data-hash={c.hash} title={c.hash}>
                      <td className="mono">{c.abbrev}{c.local && <span className="visually-hidden">{' '}{t('ui.gitView.localNotOnTheUpstream')}</span>}</td>
                      <td className="git__subject">{c.subject}</td>
                      <td>{c.author}</td>
                      <td className="text-secondary">{relativeTimeText(c.age)}</td>
                    </tr>
                  ))}
                </tbody>
              </DesignTable>
              </div>
            )}
          </Card>
          <Card kicker={t('ui.gitView.agentCommitPolicy')} testId="git-policy">
            <p className="card-body git__policy">{COMMIT_POLICY()}</p>
          </Card>
        </div>
      </div>
      {dialog?.kind === 'create' && (
        <WorktreeDialog workspaceRoot={workspaceRoot} existingBranches={existingBranches} existingPaths={rows.map((r) => r.path)} probePath={props.probePath} onCreate={props.onCreateWorktree} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'confirm' && (
        <ConfirmDialog title={t('ui.gitView.deleteWorktree3')} body={t('ui.gitView.removeWorktreeAt', { path: dialog.row.path })} lines={[t('ui.gitView.thisDeletesTheWorkingDirectoryAnd')]} confirmLabel={t('ui.gitView.yes')} destructive busy={busy} testId="git-confirm-delete"
          onConfirm={() => { void deleteRow(dialog.row, false); }} onCancel={() => { if (!busy) setDialog(null); }} />
      )}
      {dialog?.kind === 'confirm-force' && (
        <ConfirmDialog title={t('ui.gitView.deleteWorktreeAnyway')} body={t('ui.gitView.gitRefusedBecauseTheWorktreeStill')} destructive busy={busy} testId="git-confirm-force"
          lines={[t('ui.gitView.deletingAnywayDiscardsThatWorkPermanently'), t('ui.gitView.affectedPath', { path: dialog.row.path }), t('ui.gitView.gitReported', { reason: dialog.reason })]} confirmLabel={t('ui.gitView.deleteAndDiscardChanges')}
          onConfirm={() => { void deleteRow(dialog.row, true); }} onCancel={() => { if (!busy) setDialog(null); }} />
      )}
      {dialog?.kind === 'failure' && (
        <ConfirmDialog title={dialog.title} body={dialog.text} confirmLabel={t('common.close')} cancelLabel={t('common.dismiss')} testId="git-failure" onConfirm={() => setDialog(null)} onCancel={() => setDialog(null)} />
      )}
      {flow?.kind === 'inspecting' && <CheckpointProgressDialog text={t('ui.gitView.inspectingCheckpoint', { sequence: flow.sequence })} />}
      {flow?.kind === 'restoring' && <CheckpointProgressDialog text={t('ui.gitView.restoringCheckpoint', { sequence: flow.sequence })} />}
      {flow?.kind === 'confirm' && <RestoreConfirmDialog preview={flow.preview} onConfirm={() => { void confirmRestore(flow.preview); }} onCancel={cancelRestore} />}
      {flow?.kind === 'message' && (
        <ConfirmDialog title={flow.title} body={flow.text} confirmLabel={t('common.close')} cancelLabel={t('common.dismiss')} testId="checkpoint-message" onConfirm={() => setFlow(null)} onCancel={() => setFlow(null)} />
      )}
    </div>
  );
}
