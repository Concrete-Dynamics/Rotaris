import { countNoun } from '@rotaris/kernel';
import { presentationStatus, sessionGroupOf, STATUS_LABELS, type SessionListItemPayload } from '@rotaris/contracts';

/** PD-SESSION-007 clause 1: what a row of a session list says, for the sidebar and the session browser alike. */

/** The changes of a "Ready to review" row, or null for every other: the count its control opens the review of. */
export function reviewFiles(row: SessionListItemPayload): string | null {
  return sessionGroupOf(row) === 'review' ? countNoun(row.unlandedFiles ?? 0, 'file') : null;
}

/**
 * "Each row keeps its state in words", as the line under its name in the sidebar: what it waits for or does while that
 * matters now, and otherwise how it ended with what is left to review or when it last moved.
 */
export function sessionWords(row: SessionListItemPayload, current: boolean): string {
  if (row.awaitingInput) return 'needs you';
  if (row.status === 'awaiting_plan_decision') return 'plan needs a decision';
  if (row.status === 'paused_message_limit') return 'paused at its message limit';
  if (row.stale) return `stale · ${row.relativeTime}`;
  // A run this window does not follow carries REQ-MONITOR-171's informational dot, and its word says the same.
  if (row.busy) return current ? 'running' : 'running in background';
  // A session its process or its repair left is presented "idle" elsewhere; here the word is what tells it from a finished one.
  const state = row.status === 'interrupted' ? 'interrupted' : STATUS_LABELS[presentationStatus(row.status)].toLowerCase();
  return `${state} · ${reviewFiles(row) ?? row.relativeTime}`;
}
