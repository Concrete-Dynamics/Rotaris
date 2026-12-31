import { t } from '@rotaris/i18n';
import { useState, type KeyboardEvent } from 'react';
import type { AgentRecord } from '@rotaris/contracts';
import { markMotionStart } from './motion.js';
import { AGENT_GROUP_LABELS, agentGroups } from './agent-tree-rows.js';
import { agentDotState, stalledText, TIMED_OUT_TAG, timeoutLine } from './agents.js';
import { wholeSeconds } from './composer.js';
import { StatusDot as DesignStatusDot, Tag as DesignTag, type UiLayoutContract } from './design-system/index.js';
import { AGENT_STATE_WORDS } from './state-words.js';

/**
 * REQ-MONITOR-036..047, REQ-MONITOR-304: the delegation tree — a depth-first list of rows with box-drawing
 * prefixes (`├─ `, `└─ `, `│  `, three spaces), a state-coloured dot that pulses while the agent is live,
 * the persona (brighter while live) with the task name beneath, the meta label (elapsed, else the state),
 * a tooltip carrying the full task, selection on click, and the keyboard model — Up/Down through the
 * depth-first order, Left collapses or goes to the parent, Right expands or goes to the first child,
 * Home/End, no-ops at a boundary. The run's synthetic root is never a row (REQ-MONITOR-043). State is
 * always text as well as colour (REQ-SHELL-149). PD-MONITOR-013: the rows stand in groups, Active, Failed and Finished,
 * each a named `group` of the one tree, so the keyboard walks them as one list. Structure from docs/spec; language from the design system.
 */
export { AGENT_GROUP_LABELS, agentGroups, treeRows, type AgentGroup, type AgentGroupKey, type TreeRow } from './agent-tree-rows.js';

/**
 * REQ-MONITOR-107/110/111 (resolution item 25; the note "a waiting agent's elapsed time is not shown", R-067, OQ-124): the
 * agent's elapsed clock advances — every agent neither ended nor `paused` that holds a spawn timestamp, so running,
 * waiting or queued (REQ-MONITOR-064's "live (running, waiting, or queued)"). It is NOT `AgentRecord.live`: that is
 * REQ-MONITOR-045's running-only sense, which drives the pulse and the inspector's writability and stays as it is. A
 * `paused` agent keeps OQ-100's reading (confirmed 2026-10-06 by R-071, `PD-ORCH-005` clause 23) — neither live nor ended, no figure — since nothing runs for it and in
 * REQ-CHAT-008's recovery state the busy status keeps the tick going.
 */
export function clockAdvances(agent: Pick<AgentRecord, 'presentationState' | 'completedAt' | 'spawnedAt'>): boolean {
  const s = agent.presentationState;
  return agent.completedAt === null && (s === 'running' || s === 'waiting' || s === 'queued') && !Number.isNaN(Date.parse(agent.spawnedAt));
}
/** REQ-MONITOR-107/111: the figure is shown — fixed once the agent ended, advancing while `clockAdvances`; else the fallback. */
export function elapsedShown(agent: Pick<AgentRecord, 'presentationState' | 'completedAt' | 'spawnedAt'>): boolean {
  return agent.completedAt !== null || clockAdvances(agent);
}

export function elapsedLabel(a: AgentRecord, nowIso: string | null): string {
  if (!nowIso) return a.presentationState;
  const from = new Date(a.spawnedAt).getTime();
  const to = new Date(a.completedAt ?? nowIso).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return a.presentationState;
  // REQ-MONITOR-107 with REQ-CHAT-158: whole seconds by the header's rule, so the run-level row and the header agree (K1).
  const s = wholeSeconds((to - from) / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}

export interface AgentTreeProps {
  readonly agents: readonly AgentRecord[];
  readonly selected: string | null;
  /** `source` says whether a pointer click or a key move selected the row: REQ-SHELL-073's pop-out-on-click follows a click only. */
  readonly onSelect: (id: string | null, source?: 'click' | 'key') => void;
  readonly nowIso?: string | null | undefined;
  /** A layout contract for the first row's dot — the Overview's tree card aligns it on its kicker (`align-x`, audit item 13). */
  readonly firstDotUi?: UiLayoutContract | undefined;
}

export function AgentTree({ agents, selected, onSelect, nowIso = null, firstDotUi }: AgentTreeProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const groups = agentGroups(agents, collapsed);
  const rows = groups.flatMap((g) => g.rows);
  const index = rows.findIndex((r) => r.agent.id === selected);
  const move = (to: number) => { const r = rows[to]; if (r) onSelect(r.agent.id, 'key'); };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0) return;
    const i = index < 0 ? 0 : index;
    const row = rows[i]!;
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); if (i < rows.length - 1) move(i + 1); break;
      case 'ArrowUp': e.preventDefault(); if (i > 0) move(i - 1); break;
      case 'Home': e.preventDefault(); move(0); break;
      case 'End': e.preventDefault(); move(rows.length - 1); break;
      case 'ArrowLeft': {
        e.preventDefault();
        if (row.hasChildren && !collapsed.has(row.agent.id)) setCollapsed(new Set([...collapsed, row.agent.id]));
        else { const parent = rows.findIndex((r) => r.agent.id === row.agent.parentId); if (parent >= 0) move(parent); }
        break;
      }
      case 'ArrowRight': {
        e.preventDefault();
        if (row.hasChildren && collapsed.has(row.agent.id)) { const next = new Set(collapsed); next.delete(row.agent.id); setCollapsed(next); }
        else if (row.hasChildren) move(i + 1);
        break;
      }
      default: break;
    }
  };
  if (agents.length === 0) return <div className="agent-tree agent-tree--empty text-secondary" aria-label={t('common.agents')}>{t('ui.agentTree.noDelegatedAgents')}</div>;
  return (
    <div className="agent-tree" role="tree" aria-label={t('common.agents')} tabIndex={0} onKeyDown={onKey}>
      {groups.map((g) => (
        <div key={g.key} role="group" className="agent-group" aria-label={`${AGENT_GROUP_LABELS[g.key]}, ${t('ui.agentTree.countPluralOneOther', { count: g.count })}`} data-group={g.key}>
          <div className="agent-group__head" aria-hidden="true">{AGENT_GROUP_LABELS[g.key]} <span className="mono">{g.count}</span></div>
          {g.rows.map((r) => {
            const a = r.agent;
            const isSelected = a.id === selected;
            return (
              <div
                key={a.id}
                role="treeitem"
                aria-selected={isSelected}
                aria-expanded={r.hasChildren ? !collapsed.has(a.id) : undefined}
                aria-level={r.depth + 1}
                className={`agent-row agent-row--${a.presentationState}${isSelected ? ' is-selected' : ''}${a.live ? ' is-live' : ''}`}
                title={a.delegationTask || a.activity || a.name}
                onClick={() => onSelect(a.id, 'click')}
                data-task-id={a.id}
                data-state={a.presentationState}
              >
                <span className="agent-row__prefix mono" aria-hidden="true">{r.prefix}</span>
                {/* The design StatusDot, one state mapping for every agent surface (`agentDotState`); the ref marks the motion start so a reduced-motion preference stops the pulse (REQ-SHELL-135). */}
                <DesignStatusDot ref={(element) => { if (element && a.presentationState === 'running') markMotionStart(element); }} state={agentDotState(a.presentationState)} pulse={a.presentationState === 'running'} {...(r === rows[0] && firstDotUi !== undefined ? { ui: firstDotUi } : {})} />
                <span className="agent-row__main">
                  <span className="agent-row__persona">{a.persona}</span>
                  <span className="agent-row__task">{a.givenName}</span>
                </span>
                {/* REQ-ORCH-089's badge: the stall watch's figure closes the meta label, as the mockup's agents panel closes a waiting row with a `tag-wait` qualifier.
                    PD-CONFIG-003 revision 3: a failed agent its per-agent timeout stopped closes it with a `tag-fail` "timed out" in the same slot (a terminal agent is never stalled).
                    Either tag takes a line of its own under the state (`--stacked`): beside it, the stalled tag squeezed the persona onto two lines
                    as the timed-out tag did (docs/archive/defects/the-stalled-tag-beside-a-tree-rows-state-can-squeeze-the-persona-onto-two-lines.md). */}
                <span className={`agent-row__meta mono${a.timedOut !== null || a.stalledSeconds !== null ? ' agent-row__meta--stacked' : ''}`}>{AGENT_STATE_WORDS[a.presentationState]}{elapsedShown(a) ? ` · ${elapsedLabel(a, nowIso)}` : ''}{a.stalledSeconds !== null && <>{' '}<DesignTag kind="wait" className="agent-row__stalled" data-testid="agent-stalled">{stalledText(a.stalledSeconds)}</DesignTag></>}{a.timedOut !== null && <>{' '}<DesignTag kind="fail" className="agent-row__timed-out" data-testid="agent-timed-out" title={timeoutLine(a.timedOut)} aria-description={timeoutLine(a.timedOut)}>{TIMED_OUT_TAG()}</DesignTag></>}</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
