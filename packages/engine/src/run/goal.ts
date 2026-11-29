import { GOAL_CHECK_LIMIT, normaliseGoal } from '@rotaris/contracts';
import type { GoalCheckInput, GoalVerdict } from '../intent/goal-check.js';

/**
 * PD-ORCH-023 — the session goal inside a run. The goal is a fact of the session, written by the person (`/goal`,
 * `Sessions.setGoal`) and never by a run; a run only reads it, through this port, at the two moments it matters:
 *
 * - as an entry role is built, when the goal leads its instructions as the last always-active layer (clause 4), and
 * - once that role has answered, when the goal check judges the answer and, while the goal is unmet, the role is sent
 *   back to work in its own conversation (clauses 5 and 6).
 *
 * Both read the goal at that moment, so a goal set, replaced or cleared during a live run governs the next root built
 * and the next check asked, and nothing captured at the run's start goes stale (clause 3).
 */
export interface SessionGoalPort {
  /** The session's goal as it stands now; null where none is set. */
  readonly read: () => string | null;
  /** Clause 5: the goal check. Absent where no small model can be asked, and then the goal is instructions only. */
  readonly judge?: ((input: GoalCheckInput, signal: AbortSignal) => Promise<GoalVerdict>) | undefined;
}

/** A stored goal as a run may use it: its normal form, or null (a store row written by hand does not reach a prompt unbounded). */
export function sessionGoalOf(stored: string | null | undefined): string | null {
  return stored === null || stored === undefined ? null : normaliseGoal(stored);
}

export const GOAL_HEADING = '## Session goal';

/**
 * Clause 4: the layer an entry role's instructions end with while the session holds a goal; '' with none, which adds
 * nothing (`withContextUnits`). It states the goal as the person's, as standing across requests, and as the condition the
 * role's own answer is held to, so a role with no goal check behind it (no small model) still works toward it.
 */
export function goalLayer(goal: string | null): string {
  if (goal === null) return '';
  return [
    GOAL_HEADING,
    'The person set a goal for this session. It stays in force across every request until they change or clear it:',
    `<goal>\n${goal}\n</goal>`,
    'Treat each request as a step toward this goal, and treat the goal as your condition for finishing. Before you give your final answer, check whether the goal is met. If it is not and you can still make progress, keep working instead of answering. When you answer, say plainly whether the goal is met; if it is not, say what is still open and why you stopped.',
  ].join('\n\n');
}

/** Clause 6: what a root is sent when the check finds the goal unmet — the next message of the conversation its answer left. */
export function goalUnmetText(goal: string, reason: string): string {
  const why = reason.trim() === '' ? '' : ` What is still missing: ${reason.trim()}`;
  return `The session goal is not met yet.${why}\n\n<goal>\n${goal}\n</goal>\n\nKeep working toward the goal now. Your earlier answer has been shown to the person, so do not repeat it: do the remaining work, then answer again and say plainly whether the goal is met. If the goal cannot be reached, or needs something only the person can give, say exactly that instead.`;
}

/** A verdict's reason as the tail of a row's first sentence: ": <reason>." or "." with none. */
function reasonTail(reason: string): string {
  const why = reason.trim();
  return why === '' ? '.' : `: ${why}${/[.!?]$/.test(why) ? '' : '.'}`;
}

/** Clause 6: the system row the person reads when the run goes on because of the goal. */
export function goalUnmetRowText(reason: string, sentBack: number, limit: number = GOAL_CHECK_LIMIT): string {
  return `Goal not met yet${reasonTail(reason)} The agent keeps working (${sentBack} of ${limit}).`;
}

/** Clause 6: the system row for an answer left standing unmet, because the root has been sent back as often as the limit allows. */
export function goalLimitRowText(reason: string, limit: number = GOAL_CHECK_LIMIT): string {
  return `Goal not met${reasonTail(reason)} The agent was sent back ${limit} times and is not sent back again; send a prompt to continue, or change the goal with /goal.`;
}

/** Clause 5: the system row for an answer the check found to meet the goal. */
export function goalMetRowText(reason: string): string {
  return `Goal met${reasonTail(reason)}`;
}
