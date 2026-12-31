import { t } from '@rotaris/i18n';
import type { GitViewState, GitWorktreeRow, PresentationStatus } from '@rotaris/contracts';
import { mergeWord, RUN_STATUS_WORDS } from './state-words.js';

/**
 * PD-GIT-005 — the Git view's worktree flow and its metrics band, as a model and nothing more.
 *
 * The flow is REQ-GIT-076/077's table read a second way, so everything here is a function of the rows the table already
 * draws and of nothing else: one node per worktree row, exactly one branch per node (a worktree *has* a branch — it is
 * not one — REQ-GIT-010, REQ-GIT-105), the base tree as the root, and one edge per non-base node reading what the
 * binding records (REQ-GIT-015, REQ-GIT-022). The surface draws this as focusable nodes in named columns with an ordered
 * textual edge list (PD-GIT-005 clause 3), never as an absolutely positioned canvas: nothing here is a coordinate.
 *
 * The band's figures are named for what they measure, because two of them are not the same question: the ahead and
 * behind of the base checkout are against its UPSTREAM (REQ-GIT-075's `ahead <n> behind <m>` label over the counts
 * REQ-GIT-105 collects), while the worktree table's own Ahead and Behind columns are against the base branch
 * (REQ-GIT-085). A figure the build has not read is the em dash of REQ-GIT-112, never a zero.
 */

export const FLOW_TITLE = () => t('ui.gitFlow.worktreeFlow');
export const FLOW_DESCRIPTION = () => t('ui.gitFlow.theSameWorktreesTheTableBelow');
export const FLOW_NODES_NAME = () => t('ui.gitFlow.worktreeFlowNodesBaseTreeAnd');
export const FLOW_EDGES_NAME = () => t('ui.gitFlow.worktreeFlowEdges');
export const FLOW_EDGES_DESCRIPTION = () => t('ui.gitFlow.theSameEdgesTheColumnsShow');
export const FLOW_LEGEND_NAME = () => t('ui.gitFlow.mergeStatesAndWhatAnEdge');
export const FLOW_COLUMN_BASE = () => t('ui.gitFlow.base');
export const FLOW_COLUMN_WORKTREES = () => t('ui.gitFlow.worktrees');
export const FLOW_RELATION = () => t('ui.gitFlow.basedOn');
export const FLOW_NO_BASE = () => t('ui.gitFlow.noBaseTreeIsListedFor');
export const FLOW_DETACHED = () => t('ui.gitFlow.detached');
export const FLOW_NO_SESSION = () => t('ui.gitFlow.noSession');
/**
 * REQ-GIT-085's session value for a worktree with no associated session: the table draws `-`, and a node draws the same
 * value. The em dash is REQ-GIT-112's alone and means "the build has not read this figure".
 */
export const FLOW_NO_SESSION_CELL = '-';

export const BAND_NAME = () => t('ui.gitFlow.repositoryFigures');
export const BAND_WORKTREES = () => t('ui.gitFlow.worktrees');
export const BAND_COUNTS = () => t('ui.gitFlow.aheadBehind');
export const BAND_CHANGES = () => t('ui.gitFlow.changesInTheWorkingTree');
export const BAND_CHECKPOINTS = () => t('ui.gitFlow.checkpoints');
/** REQ-GIT-112's empty value: a figure the build has not read. */
export const NOT_READ = '—';

/** REQ-GIT-085's ahead/behind are against the base branch; the band's tile is the base checkout against its upstream. */
export const BAND_COUNT_NOTE = () => t('ui.gitFlow.theTablesAheadAndBehindColumns');

/** The presented halves of a row's binding: the status REQ-NOTIFY-049 presents, and the binding's merge status. */
export interface FlowBinding { readonly sessionId: string; readonly status: PresentationStatus; readonly merge: string }

export interface FlowNode {
  readonly path: string;
  /** Without `refs/heads/`; null when the tree is on a detached HEAD (REQ-GIT-148 draws the literal). */
  readonly branch: string | null;
  readonly isBase: boolean;
  readonly isActive: boolean;
  readonly status: PresentationStatus;
  readonly merge: string;
  readonly sessionId: string | null;
  readonly ahead: number | null;
  readonly behind: number | null;
  readonly files: string;
}
export interface FlowEdge { readonly from: string; readonly to: string; readonly relation: string; readonly sentence: string }
export interface FlowLegendEntry { readonly key: string; readonly label: string }
export interface GitFlowModel {
  /** The base tree first, then the worktrees in the table's own order. */
  readonly nodes: readonly FlowNode[];
  readonly edges: readonly FlowEdge[];
  readonly legend: readonly FlowLegendEntry[];
  readonly summary: string;
  readonly hasBase: boolean;
}

const files = (row: Pick<GitWorktreeRow, 'additions' | 'deletions' | 'files'>): string =>
  row.additions === null || row.deletions === null || row.files === null ? NOT_READ : `+${row.additions} -${row.deletions} / ${row.files}`;

function nodeOf(row: GitWorktreeRow, b: FlowBinding | undefined): FlowNode {
  return {
    path: row.path,
    branch: row.branch,
    isBase: row.isBase,
    isActive: row.isActive,
    status: b === undefined ? 'idle' : b.status,
    merge: b?.merge ?? 'ready',
    sessionId: b?.sessionId ?? null,
    ahead: row.ahead,
    behind: row.behind,
    files: files(row),
  };
}

/** The branch as the flow draws it: the literal for a detached checkout (REQ-GIT-148), never an empty cell. */
export const flowBranch = (node: FlowNode): string => node.branch ?? FLOW_DETACHED();

/** What a table row means once it is a node, in one sentence the node control carries as its accessible name. */
export function flowNodeSentence(node: FlowNode): string {
  const where = node.isBase ? t('ui.gitFlow.baseTree') : t('ui.gitFlow.worktree');
  return t('ui.gitFlow.atBranchAgainstTheBase', { where, path: node.path, flowBranch: flowBranch(node), status: RUN_STATUS_WORDS[node.status], merge: mergeWord(node.merge), value: node.sessionId === null ? FLOW_NO_SESSION() : t('ui.gitFlow.session', { sessionId: node.sessionId }), files: node.files });
}

/**
 * PD-GIT-005 clause 2: one node per row, one branch each, the base tree as the root. The edges are the base's, one per
 * non-base node — a text-only projection of the association the binding records, so the surface has nothing to position.
 */
export function worktreeFlow(rows: readonly GitWorktreeRow[], bindings: ReadonlyMap<string, FlowBinding>): GitFlowModel {
  const nodes = rows.map((row) => nodeOf(row, bindings.get(row.path)));
  const base = nodes.find((n) => n.isBase);
  const worktrees = nodes.filter((n) => !n.isBase);
  const edges: FlowEdge[] = base === undefined ? [] : worktrees.map((n) => ({
    from: base.path,
    to: n.path,
    relation: FLOW_RELATION(),
    sentence: t('ui.gitFlow.isTheBranchCheckedOutOn', { flowBranch: flowBranch(n), path: n.path, path2: base.path }),
  }));
  const summary = base === undefined
    ? FLOW_NO_BASE()
    : t('ui.gitFlow.oneBaseTreeOnAndIsolated', { flowBranch: flowBranch(base), n: worktrees.length, n2: edges.length });
  const legend: FlowLegendEntry[] = [
    { key: 'branch', label: t('ui.gitFlow.anEdgeMeansABranchOn') },
    { key: 'ready', label: t('ui.gitFlow.mergeStateReady') },
    { key: 'integrating', label: t('ui.gitFlow.mergeStateIntegrating') },
    { key: 'merged', label: t('ui.gitFlow.mergeStateMerged') },
    { key: 'merge_failed', label: t('ui.gitFlow.mergeStateMergeFailed') },
  ];
  return { nodes: base === undefined ? nodes : [base, ...worktrees], edges, legend, summary, hasBase: base !== undefined };
}

export interface BandTile { readonly key: string; readonly label: string; readonly value: string; readonly detail: string }

/**
 * PD-GIT-005 clause 5: four named tiles. `checkpoints` is the number of checkpoints the card below has listed for the
 * session it has selected, or null while it has read none (REQ-GIT-086/088) — the band owns no listing of its own.
 */
export function worktreeBand(state: GitViewState | null, checkpoints: number | null, checkpointSession: string | null): readonly BandTile[] {
  const rows = state?.worktrees ?? [];
  const base = rows.filter((r) => r.isBase).length;
  const read = state !== null && state.isRepository ? state : null;
  return [
    {
      key: 'worktrees',
      label: BAND_WORKTREES(),
      value: state === null ? NOT_READ : String(rows.length),
      detail: state === null ? t('ui.gitFlow.notReadYet') : t('ui.gitFlow.baseIsolated', { base, n: rows.length - base }),
    },
    {
      key: 'counts',
      label: BAND_COUNTS(),
      // REQ-GIT-075/105: the base checkout's own counts, against its upstream — never REQ-GIT-085's against-the-base
      // ones; a figure the build has not read keeps REQ-GIT-112's em dash.
      value: read === null ? NOT_READ : `${read.ahead} / ${read.behind}`,
      detail: read === null ? t('ui.gitFlow.noBranchToMeasure') : t('ui.gitFlow.baseCheckoutAgainstItsUpstream'),
    },
    {
      key: 'changes',
      label: BAND_CHANGES(),
      value: read === null ? NOT_READ : `+${read.additions} -${read.deletions} / ${read.files}`,
      detail: read === null ? t('ui.gitFlow.notReadYet') : t('ui.gitFlow.uncommittedUntrackedIncluded'),
    },
    {
      key: 'checkpoints',
      label: BAND_CHECKPOINTS(),
      value: checkpoints === null ? NOT_READ : String(checkpoints),
      detail: checkpointSession === null ? t('ui.gitFlow.noSessionSelected') : t('ui.gitFlow.session2', { checkpointSession }),
    },
  ];
}
