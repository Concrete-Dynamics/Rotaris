import { t } from '@rotaris/i18n';
import type { AgentRecord } from '@rotaris/contracts';

/**
 * The delegation tree's rows, depth-first (REQ-MONITOR-036/037), apart from the component that draws them: `agents.ts`
 * orders its agents by them, and `AgentTree.tsx` imports `agents.ts`, so the rows living in the component made an import
 * cycle (R-091). `AgentTree.tsx` re-exports the names.
 */
export interface TreeRow {
  readonly agent: AgentRecord;
  readonly prefix: string;
  readonly depth: number;
  readonly hasChildren: boolean;
}

type ByParent = ReadonlyMap<string, readonly AgentRecord[]>;

/** REQ-MONITOR-037: an agent whose parent is unknown or the run itself is a root row, held under `''`. */
function byParentOf(agents: readonly AgentRecord[]): Map<string, AgentRecord[]> {
  const ids = new Set(agents.map((a) => a.id));
  const byParent = new Map<string, AgentRecord[]>();
  for (const a of agents) {
    const parent = ids.has(a.parentId) ? a.parentId : '';
    const siblings = byParent.get(parent);
    if (siblings) siblings.push(a); else byParent.set(parent, [a]);
  }
  return byParent;
}

function rowsUnder(roots: readonly AgentRecord[], byParent: ByParent, collapsed: ReadonlySet<string>): TreeRow[] {
  const out: TreeRow[] = [];
  const visit = (kids: readonly AgentRecord[], depth: number, ancestorLines: boolean[]) => {
    kids.forEach((a, i) => {
      const last = i === kids.length - 1;
      const prefix = depth === 0 ? '' : `${ancestorLines.map((l) => (l ? '│  ' : '   ')).join('')}${last ? '└─ ' : '├─ '}`;
      const children = byParent.get(a.id) ?? [];
      out.push({ agent: a, prefix, depth, hasChildren: children.length > 0 });
      if (children.length > 0 && !collapsed.has(a.id)) visit(children, depth + 1, [...ancestorLines, !last]);
    });
  };
  visit(roots, 0, []);
  return out;
}

/** REQ-MONITOR-036/037: depth-first, siblings in the order recorded. */
export function treeRows(agents: readonly AgentRecord[], collapsed: ReadonlySet<string> = new Set()): TreeRow[] {
  const byParent = byParentOf(agents);
  return rowsUnder(byParent.get('') ?? [], byParent, collapsed);
}

export type AgentGroupKey = 'active' | 'failed' | 'finished';
/** PD-MONITOR-013: the groups in the order they are drawn, each with its heading. */
export const AGENT_GROUP_LABELS: Readonly<Record<AgentGroupKey, string>> = { get active() { return t('ui.agentTreeRows.active'); }, get failed() { return t('ui.agentTreeRows.failed'); }, get finished() { return t('ui.agentTreeRows.finished'); } };
export interface AgentGroup {
  readonly key: AgentGroupKey;
  /** Every agent of the group, those under a collapsed row included. */
  readonly count: number;
  readonly rows: readonly TreeRow[];
}

const ENDED_RANK = 3;
const STATE_RANK: Readonly<Record<AgentRecord['presentationState'], number>> = { running: 0, waiting: 1, queued: 1, paused: 2, done: ENDED_RANK, failed: ENDED_RANK, cancelled: ENDED_RANK };
const endedAt = (a: AgentRecord): number => { const t = Date.parse(a.completedAt ?? ''); return Number.isNaN(t) ? 0 : t; };

/**
 * PD-MONITOR-013: the tree's rows as a reader looks for them. A root row stands with everything beneath it: in "Active"
 * while any agent of that subtree has not ended, else in "Failed" or "Finished" by its own state. Siblings at every level
 * run running, waiting or queued, paused, ended — by the most active agent beneath each — and ended ones latest first; the
 * rest keep the order recorded. A group with no agent is not returned.
 */
export function agentGroups(agents: readonly AgentRecord[], collapsed: ReadonlySet<string> = new Set()): AgentGroup[] {
  const byParent = byParentOf(agents);
  const ranks = new Map<string, number>();
  const settle = (a: AgentRecord): number => {
    const rank = Math.min(STATE_RANK[a.presentationState], ...(byParent.get(a.id) ?? []).map(settle));
    ranks.set(a.id, rank);
    return rank;
  };
  const roots = byParent.get('') ?? [];
  roots.forEach(settle);
  const rankOf = (a: AgentRecord): number => ranks.get(a.id) ?? ENDED_RANK;
  for (const siblings of byParent.values()) {
    siblings.sort((a, b) => rankOf(a) - rankOf(b) || (rankOf(a) === ENDED_RANK ? endedAt(b) - endedAt(a) : 0));
  }
  const keyOf = (a: AgentRecord): AgentGroupKey => (rankOf(a) < ENDED_RANK ? 'active' : a.presentationState === 'failed' ? 'failed' : 'finished');
  return (Object.keys(AGENT_GROUP_LABELS) as AgentGroupKey[]).flatMap((key) => {
    const own = roots.filter((a) => keyOf(a) === key);
    return own.length === 0 ? [] : [{ key, count: rowsUnder(own, byParent, new Set()).length, rows: rowsUnder(own, byParent, collapsed) }];
  });
}
