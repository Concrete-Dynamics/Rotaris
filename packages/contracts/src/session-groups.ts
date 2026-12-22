import { z } from 'zod';
import type { WorktreeBinding } from './repository.js';
import { isActiveStatus, isParkedStatus } from './status.js';
import { CONTRACT_SCHEMA_VERSION } from './version.js';

/**
 * PD-SESSION-007 clause 1: the four groups the sidebar's session list and the session browser show, in their order, and
 * the ONE function that puts a session in one. The engine reads it too, because the product archives sessions of "Done"
 * alone (clause 7), so it lives beside the status vocabulary it reads and no surface decides a group of its own.
 */
export const SESSION_GROUPS = ['needs', 'running', 'review', 'done'] as const;
export type SessionGroup = (typeof SESSION_GROUPS)[number];

/** The headings, as clause 1 words them. */
export const SESSION_GROUP_LABELS: Readonly<Record<SessionGroup, string>> = {
  needs: 'Needs you',
  running: 'Running',
  review: 'Ready to review',
  done: 'Done',
};

/** PD-SESSION-007 clause 5: the longest name a user gives a session, and the longest label a list shows (REQ-SESSION-154). */
export const SESSION_NAME_MAX = 80;

/** What a session's group is read from: four fields of its listing record and nothing else (REQ-SESSION-042). */
export interface SessionGroupFacts {
  readonly status: string;
  readonly awaitingInput: boolean;
  readonly worktree: Pick<WorktreeBinding, 'merge_status'> | null;
  /** The files changed in the session's own worktree and not landed; null where no run of it was measured. */
  readonly unlandedFiles: number | null;
}

/** Whether the session's work is on its base branch: its binding's merge status, which landing alone sets (REQ-GIT-133). */
export function sessionLanded(facts: Pick<SessionGroupFacts, 'worktree'>): boolean {
  return facts.worktree?.merge_status === 'merged';
}

/**
 * Clause 1: the first group that fits. "Needs you" is a question, an approval or a plan decision waiting, or one of the
 * three parks; "Running" is what the STATUS claims, so a session whose process died stands there, marked stale, until it
 * is repaired; "Ready to review" is a worktree of its own with changes not landed. A status outside REQ-SESSION-073's
 * vocabulary claims nothing and is "Done".
 */
export function sessionGroupOf(facts: SessionGroupFacts): SessionGroup {
  if (facts.awaitingInput || isParkedStatus(facts.status)) return 'needs';
  if (isActiveStatus(facts.status)) return 'running';
  if (facts.worktree !== null && !sessionLanded(facts) && (facts.unlandedFiles ?? 0) > 0) return 'review';
  return 'done';
}

export interface SessionGroupRows<T> { readonly group: SessionGroup; readonly rows: readonly T[] }

/**
 * Clause 1's order over a listing, which arrives latest update first (REQ-SESSION-042): the groups in their order, a group
 * with no session left out, and inside one the pinned sessions first (clause 6). Archived sessions belong to no group (clause 7).
 */
export function groupSessions<T extends SessionGroupFacts & { readonly pinned: boolean; readonly archivedAt: string | null }>(rows: readonly T[]): readonly SessionGroupRows<T>[] {
  const members = new Map<SessionGroup, T[]>(SESSION_GROUPS.map((group) => [group, []]));
  for (const row of rows) if (row.archivedAt === null) members.get(sessionGroupOf(row))!.push(row);
  return SESSION_GROUPS.flatMap((group) => {
    const all = members.get(group)!;
    return all.length === 0 ? [] : [{ group, rows: [...all.filter((r) => r.pinned), ...all.filter((r) => !r.pinned)] }];
  });
}

/** Clause 2: the first `limit` sessions of the groups, filled in their order, and how many are left over. */
export function takeSessions<T>(groups: readonly SessionGroupRows<T>[], limit: number): { readonly groups: readonly SessionGroupRows<T>[]; readonly left: number } {
  const taken: SessionGroupRows<T>[] = [];
  let room = limit;
  let left = 0;
  for (const { group, rows } of groups) {
    const fit = rows.slice(0, room);
    if (fit.length > 0) taken.push({ group, rows: fit });
    room -= fit.length;
    left += rows.length - fit.length;
  }
  return { groups: taken, left };
}

/** Channel 19, `session-lists:changed`: a revision and never the rows, as channel 18 is (`project-chat.ts`); a window that sees it move reads its list again. */
export const SessionListsChangedSchema = z.object({ v: z.literal(CONTRACT_SCHEMA_VERSION), revision: z.number().int().nonnegative() });
