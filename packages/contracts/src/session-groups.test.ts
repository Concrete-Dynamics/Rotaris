import { describe, expect, it } from 'vitest';
import { EXECUTION_STATUSES, type ExecutionStatus } from './status.js';
import { groupSessions, SESSION_GROUP_LABELS, SESSION_GROUPS, sessionGroupOf, takeSessions, type SessionGroup, type SessionGroupFacts } from './session-groups.js';

const facts = (over: Partial<SessionGroupFacts> = {}): SessionGroupFacts => ({ status: 'completed', awaitingInput: false, worktree: null, unlandedFiles: null, ...over });
const changed = { worktree: { merge_status: 'ready' as const }, unlandedFiles: 3 };

/** Clause 1 over REQ-SESSION-073's closed vocabulary: the group of each status with nothing to review, and with changes not landed. */
const EXPECTED: Readonly<Record<ExecutionStatus, readonly [quiet: SessionGroup, withChanges: SessionGroup]>> = {
  idle: ['done', 'review'],
  running: ['running', 'running'],
  background: ['running', 'running'],
  waiting: ['running', 'running'],
  paused: ['needs', 'needs'],
  paused_message_limit: ['needs', 'needs'],
  awaiting_plan_decision: ['needs', 'needs'],
  completed: ['done', 'review'],
  failed: ['done', 'review'],
  stopped: ['done', 'review'],
  interrupted: ['done', 'review'],
  starting: ['running', 'running'],
  pausing: ['running', 'running'],
  cancelling: ['running', 'running'],
};

describe('PD-SESSION-007 clause 1: the group of a session', () => {
  it('names the four headings in their order', () => {
    expect(SESSION_GROUPS.map((g) => SESSION_GROUP_LABELS[g])).toEqual(['Needs you', 'Running', 'Ready to review', 'Done']);
  });

  it.each(EXECUTION_STATUSES)('%s: its group with nothing to review, with changes not landed, and while it awaits input', (status) => {
    expect([sessionGroupOf(facts({ status })), sessionGroupOf(facts({ status, ...changed }))]).toEqual(EXPECTED[status]);
    expect(sessionGroupOf(facts({ status, awaitingInput: true, ...changed }))).toBe('needs');
  });

  it('is ready to review only with a worktree of its own and at least one changed file not landed', () => {
    expect(sessionGroupOf(facts({ unlandedFiles: 3 }))).toBe('done');
    expect(sessionGroupOf(facts({ ...changed, unlandedFiles: 0 }))).toBe('done');
    // Never measured: a session whose last run ended before the figure existed.
    expect(sessionGroupOf(facts({ ...changed, unlandedFiles: null }))).toBe('done');
    expect(sessionGroupOf(facts({ worktree: { merge_status: 'merge_failed' }, unlandedFiles: 1 }))).toBe('review');
    expect(sessionGroupOf(facts({ worktree: { merge_status: 'integrating' }, unlandedFiles: 1 }))).toBe('review');
    expect(sessionGroupOf(facts({ worktree: { merge_status: 'merged' }, unlandedFiles: 1 }))).toBe('done');
  });

  it('puts a status outside the vocabulary in Done', () => {
    expect(sessionGroupOf(facts({ status: 'from-a-newer-build' }))).toBe('done');
    expect(sessionGroupOf(facts({ status: '' }))).toBe('done');
  });
});

describe('PD-SESSION-007 clauses 1, 6 and 7: a listing in groups', () => {
  const row = (id: string, over: Partial<SessionGroupFacts & { pinned: boolean; archivedAt: string | null }> = {}) => ({ id, ...facts(), pinned: false, archivedAt: null, ...over });
  const drawn = (rows: Parameters<typeof groupSessions<ReturnType<typeof row>>>[0]) => groupSessions(rows).map((g) => [g.group, g.rows.map((r) => r.id)]);

  it('orders the groups, leaves an empty one out, and stands pinned sessions first in the order the listing gave', () => {
    expect(drawn([
      row('d1'), row('r1', { status: 'running' }), row('d2', { pinned: true }), row('n1', { status: 'paused' }), row('d3'), row('d4', { pinned: true }),
    ])).toEqual([['needs', ['n1']], ['running', ['r1']], ['done', ['d2', 'd4', 'd1', 'd3']]]);
    expect(drawn([])).toEqual([]);
  });

  it('leaves an archived session out of every group, pinned or not', () => {
    expect(drawn([row('a', { archivedAt: '2026-12-01T00:00:00.000Z' }), row('b', { archivedAt: '2026-12-01T00:00:00.000Z', pinned: true, status: 'paused' }), row('c')])).toEqual([['done', ['c']]]);
  });
});

describe('PD-SESSION-007 clause 2: the sidebar\u2019s count over the groups', () => {
  const groups = [{ group: 'needs' as const, rows: ['a', 'b'] }, { group: 'done' as const, rows: ['c', 'd', 'e'] }];
  it('fills the groups in their order and counts what is left, a group with no room not drawn', () => {
    expect(takeSessions(groups, 3)).toEqual({ groups: [{ group: 'needs', rows: ['a', 'b'] }, { group: 'done', rows: ['c'] }], left: 2 });
    expect(takeSessions(groups, 2)).toEqual({ groups: [{ group: 'needs', rows: ['a', 'b'] }], left: 3 });
    expect(takeSessions(groups, 12)).toEqual({ groups, left: 0 });
    expect(takeSessions([], 12)).toEqual({ groups: [], left: 0 });
  });
});
