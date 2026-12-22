import { SESSION_NAME_MAX, sessionGroupOf, sessionLanded, type SessionGroupFacts } from '@rotaris/contracts';
import type { SessionRow } from '@rotaris/store';
import { cut } from './run/cut.js';
import { sessionTaskTitle } from './todo-view.js';

/** PD-SESSION-007: the pure rules of a session's place in the lists. `Sessions` reads and writes the rows; nothing here does. */

/** Clause 7: how long a session of "Done" stays in the lists after its last update. */
export const ARCHIVE_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

/** Clause 1: how many counts of changed files in a row may fail before a process stops asking by itself. */
export const UNLANDED_TRIES = 3;

/**
 * The label of a listed session (PD-SESSION-007's last paragraph with REQ-SESSION-154): the name the user gave, else the
 * title written for it, else its newest top-level task's title, else its id.
 */
export function sessionLabelOf(row: Pick<SessionRow, 'user_name' | 'title' | 'todo' | 'session_id'>): string {
  return cut(row.user_name || row.title || sessionTaskTitle(row.todo) || row.session_id, SESSION_NAME_MAX);
}

/**
 * Clause 5: a name as it is stored — one line of what can be seen, without blank ends — or null for an emptied one, which
 * returns the title. Control and format characters go: they break the line, reverse its direction or show nothing. A
 * zero-width joiner or non-joiner between two visible characters stays, because emoji sequences and some scripts are
 * written with it. What is left without anything visible is no name.
 */
export function normaliseSessionName(raw: string): string | null {
  const name = raw.replace(/[\s\p{Cc}]+/gu, ' ').replace(/(?!\p{Join_Control})[\p{Cf}\p{Cs}]/gu, '').replace(/(?<![^\s\p{Cf}])\p{Join_Control}+|\p{Join_Control}+(?![^\s\p{Cf}])/gu, '').trim();
  // U+2800, the empty Braille cell, is a symbol that shows nothing; the rest of its kind Unicode calls ignorable.
  return /[^\s\p{Default_Ignorable_Code_Point}\u2800]/u.test(name) ? name : null;
}

export interface ArchiveFacts extends SessionGroupFacts {
  readonly pinned: boolean;
  readonly archivedAt: string | null;
  readonly restoredAt: string | null;
  readonly updatedAt: string;
}

/**
 * Clause 7: whether the product archives this session now. Only one of "Done", never a pinned one (clause 6): once it has
 * landed and no window follows it, or fourteen days after its last update. A session the user brought back is left alone
 * as they asked: landing does not send it away again until it is updated, and the fourteen days count from the return.
 * A session with a worktree nobody has measured is not archived, because it may hold changes nobody has reviewed; and a
 * date that cannot be read is no evidence of age.
 */
export function archiveDue(facts: ArchiveFacts, now: number, followed: boolean): boolean {
  if (facts.pinned || facts.archivedAt !== null || sessionGroupOf(facts) !== 'done') return false;
  const updated = Date.parse(facts.updatedAt);
  if (!Number.isFinite(updated)) return false;
  const restored = facts.restoredAt === null ? Number.NEGATIVE_INFINITY : Date.parse(facts.restoredAt);
  if (sessionLanded(facts)) { if (!followed && !(restored >= updated)) return true; }
  else if (facts.worktree !== null && facts.unlandedFiles === null) return false;
  return now - Math.max(updated, Number.isFinite(restored) ? restored : updated) >= ARCHIVE_AFTER_MS;
}
