import { z } from 'zod';

/**
 * PD-MONITOR-014 — the context size: how many tokens of a model's context an agent fills before its conversation is
 * measured as full. The compression trigger (REQ-MONITOR-078) and every context meter (REQ-MONITOR-049) read it. It is one
 * number whatever the model is, and `contextSizeInForce` holds it to what the model takes, so one choice serves every model
 * a session's agents call. The configured default is `compressor.default_threshold`; a session may hold one of its own.
 */
export const CONTEXT_SIZE_RANGE = { min: 8_000, max: 10_000_000 } as const;
export const ContextSizeSchema = z.number().int().min(CONTEXT_SIZE_RANGE.min).max(CONTEXT_SIZE_RANGE.max);
export function isContextSize(value: unknown): value is number {
  return ContextSizeSchema.safeParse(value).success;
}

/** What the configuration says of one model: the most input it takes (null where no source states it), and its size with no session choice. */
export const ModelContextSchema = z.object({ max: z.number().int().positive().nullable(), size: z.number().int().positive() });
export type ModelContext = z.infer<typeof ModelContextSchema>;

/** Clause 2: a session's own size, never more than the model takes; with none, the configured size. */
export function contextSizeInForce(model: ModelContext, session: number | null): number {
  if (session === null) return model.size;
  return model.max === null ? session : Math.min(session, model.max);
}

/** The sizes both controls offer. The shipped default (265,000) is one of them. */
export const CONTEXT_SIZE_STEPS = [32_000, 64_000, 128_000, 200_000, 265_000, 400_000, 600_000, 1_000_000, 2_000_000] as const;

/** Clause 4: the steps below what the model takes, then that maximum; every step where the maximum is unknown. A size in force that is no step joins them. */
export function contextSizeChoices(max: number | null, chosen: number | null = null): readonly number[] {
  const offered: number[] = max === null ? [...CONTEXT_SIZE_STEPS] : [...CONTEXT_SIZE_STEPS.filter((step) => step < max), ...(isContextSize(max) ? [max] : [])];
  if (chosen !== null && !offered.includes(chosen)) offered.push(chosen);
  return offered.sort((a, b) => a - b);
}

/** `265k`, `1M`, `1.05M`: a size as the controls write it. */
export function contextSizeLabel(tokens: number): string {
  if (tokens >= 999_500) return `${Number((tokens / 1_000_000).toFixed(2))}M`;
  return tokens >= 1_000 ? `${Math.round(tokens / 1_000)}k` : String(tokens);
}
