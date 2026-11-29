import { z } from 'zod';

/**
 * PD-ORCH-023 — the session goal: one objective the person sets with `/goal`, held by the session until they clear it.
 * This file is the goal's vocabulary, shared by the composer that takes it, the engine that stores it and the run that
 * reads it: its bound, its normal form and the one keyword that clears it.
 */

/** Clause 1: a goal is a sentence or a short paragraph, never a document; longer text is refused where it is typed. */
export const GOAL_MAX = 2000;

/** A goal as it crosses a boundary: already in its normal form (`normaliseGoal`). */
export const SessionGoalSchema = z.string().min(1).max(GOAL_MAX);

/** Clause 2: the argument that clears the goal, matched case-insensitively as the whole argument. */
export const GOAL_CLEAR_KEYWORD = 'clear';

/** Clause 6: how often one root is sent back to work by the goal check before the run lets its answer stand. */
export const GOAL_CHECK_LIMIT = 3;

/** The normal form: trimmed. Null where nothing is left or the text is over the bound, which no layer stores. */
export function normaliseGoal(text: string): string | null {
  const goal = text.trim();
  return goal === '' || goal.length > GOAL_MAX ? null : goal;
}
