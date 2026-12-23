import { z } from 'zod';
import { ROLE_REASONING_NAMES } from './config.js';
import { DELEGATION_STRATEGY_NAMES } from './delegation.js';
import { NAME_MAX } from './limits.js';

/**
 * PD-CONFIG-020 clause 1: what a person chooses in the composer for one run over a run profile. It wins over the profile, is
 * written to no configuration scope, and names the entry role alone: its persona, and that persona's model and reasoning.
 */
export const RunOverridesSchema = z.object({
  persona: z.string().min(1).max(NAME_MAX).optional(),
  model: z.string().min(1).max(NAME_MAX).optional(),
  reasoning: z.enum(ROLE_REASONING_NAMES).optional(),
  strategy: z.enum(DELEGATION_STRATEGY_NAMES).optional(),
});
export type RunOverrides = z.infer<typeof RunOverridesSchema>;

/** One more choice over those held. A model and a reasoning were chosen for a persona, so another persona starts without them. */
export function withRunOverride(held: RunOverrides, choice: RunOverrides): RunOverrides {
  const { model: _model, reasoning: _reasoning, ...rest } = held;
  return { ...(choice.persona !== undefined && choice.persona !== held.persona ? rest : held), ...choice };
}
