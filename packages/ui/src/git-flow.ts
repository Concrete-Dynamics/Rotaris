import { countNoun } from '@rotaris/kernel';
import type { GitViewState, GitWorktreeRow, PresentationStatus } from '@rotaris/contracts';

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

export const FLOW_TITLE = 'Worktree flow';
export const FLOW_DESCRIPTION = 'The same worktrees the table below lists, drawn from the base tree outwards: one focusable node per worktree, each with the one branch checked out in it, and the same edges listed as sentences under the columns.';
export const FLOW_NODES_NAME = 'Worktree flow nodes, base tree and its worktrees';
export const FLOW_EDGES_NAME = 'Worktree flow edges';
export const FLOW_EDGES_DESCRIPTION = 'The same edges the columns show, in the same order, as sentences reading source, relation, target.';
export const FLOW_LEGEND_NAME = 'Merge states, and what an edge means';
export const FLOW_COLUMN_BASE = 'Base';
export const FLOW_COLUMN_WORKTREES = 'Worktrees';
export const FLOW_RELATION = 'based on';
export const FLOW_NO_BASE = 'No base tree is listed for this workspace, so no worktree hangs from one.';
export const FLOW_DETACHED = 'detached';
export const FLOW_NO_SESSION = 'no session';
/**
 * REQ-GIT-085's session value for a worktree with no associated session: the table draws `-`, and a node draws the same
 * value. The em dash is REQ-GIT-112's alone and means "the build has not read this figure".
 */
export const FLOW_NO_SESSION_CELL = '-';

export const BAND_NAME = 'Repository figures';
export const BAND_WORKTREES = 'Worktrees';
export const BAND_COUNTS = 'Ahead / behind';
export const BAND_CHANGES = 'Changes in the working tree';
export const BAND_CHECKPOINTS = 'Checkpoints';
/** REQ-GIT-112's empty value: a figure the build has not read. */
export const NOT_READ = '—';

/** REQ-GIT-085's ahead/behind are against the base branch; the band's tile is the base checkout against its upstream. */
export const BAND_COUNT_NOTE = 'The table\'s Ahead and Behind columns measure a worktree against the base branch; this tile measures the base checkout against its own upstream.';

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
export const flowBranch = (node: FlowNode): string => node.branch ?? FLOW_DETACHED;

/** What a table row means once it is a node, in one sentence the node control carries as its accessible name. */
export function flowNodeSentence(node: FlowNode): string {
  const where = node.isBase ? 'base tree' : 'worktree';
  return `${where} at ${node.path}: branch ${flowBranch(node)}, ${node.status} · ${node.merge}, ${node.sessionId === null ? FLOW_NO_SESSION : `session ${node.sessionId}`}, ${node.files} against the base.`;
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
    relation: FLOW_RELATION,
    sentence: `${flowBranch(n)} is the branch checked out on the worktree at ${n.path}, and the tree is based on the base tree at ${base.path}.`,
  }));
  const summary = base === undefined
    ? FLOW_NO_BASE
    : `One base tree on ${flowBranch(base)}, and ${countNoun(worktrees.length, 'isolated worktree')}; ${countNoun(edges.length, 'edge')} drawn.`;
  const legend: FlowLegendEntry[] = [
    { key: 'branch', label: 'an edge means a branch on a worktree' },
    { key: 'ready', label: 'merge state ready' },
    { key: 'integrating', label: 'merge state integrating' },
    { key: 'merged', label: 'merge state merged' },
    { key: 'merge_failed', label: 'merge state merge_failed' },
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
      label: BAND_WORKTREES,
      value: state === null ? NOT_READ : String(rows.length),
      detail: state === null ? 'not read yet' : `${base} base · ${rows.length - base} isolated`,
    },
    {
      key: 'counts',
      label: BAND_COUNTS,
      // REQ-GIT-075/105: the base checkout's own counts, against its upstream — never REQ-GIT-085's against-the-base
      // ones; a figure the build has not read keeps REQ-GIT-112's em dash.
      value: read === null ? NOT_READ : `${read.ahead} / ${read.behind}`,
      detail: read === null ? 'no branch to measure' : 'base checkout, against its upstream',
    },
    {
      key: 'changes',
      label: BAND_CHANGES,
      value: read === null ? NOT_READ : `+${read.additions} -${read.deletions} / ${read.files}`,
      detail: read === null ? 'not read yet' : 'uncommitted, untracked included',
    },
    {
      key: 'checkpoints',
      label: BAND_CHECKPOINTS,
      value: checkpoints === null ? NOT_READ : String(checkpoints),
      detail: checkpointSession === null ? 'no session selected' : `session ${checkpointSession}`,
    },
  ];
}
