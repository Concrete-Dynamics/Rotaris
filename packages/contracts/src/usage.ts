import { z } from 'zod';

/**
 * PD-MONITOR-014 — the context and usage telemetry the inspector draws.
 *
 * `ContextComposition` is an ESTIMATE of one agent's last model request, split into the five categories the
 * inspector rows name, at the configured `chars_per_token` ratio (REQ-MONITOR-080, REQ-MONITOR-081). It is never
 * stored as a provider reading: the used / capacity header keeps the provider's reported prompt count (REQ-MONITOR-049).
 */
export const ContextCompositionSchema = z.object({
  messages: z.number().int().nonnegative(),
  workspaceFiles: z.number().int().nonnegative(),
  toolSchemas: z.number().int().nonnegative(),
  skillsCatalog: z.number().int().nonnegative(),
  systemInstructions: z.number().int().nonnegative(),
  /** The configured characters-per-token ratio the estimate used (REQ-MONITOR-081); not named `…Token` so no channel field reads as a credential (ADR-0030). */
  charRatio: z.number().int().positive(),
});
export type ContextComposition = z.infer<typeof ContextCompositionSchema>;

/** One run's or the session's token totals; `cacheInput` is the input-token denominator of the requests that reported cached input. */
export const UsageTotalsSchema = z.object({
  input: z.number().int().nonnegative(),
  output: z.number().int().nonnegative(),
  cacheRead: z.number().int().nonnegative(),
  cacheInput: z.number().int().nonnegative(),
});
export type UsageTotals = z.infer<typeof UsageTotalsSchema>;

/** PD-MONITOR-014 clause 3: latest-run and session-total cache figures; `latestRun` is null when no run exists. */
export const SessionUsageSchema = z.object({
  latestRun: UsageTotalsSchema.nullable(),
  cacheRead: z.number().int().nonnegative(),
  cacheInput: z.number().int().nonnegative(),
});
export type SessionUsage = z.infer<typeof SessionUsageSchema>;

/**
 * PD-MONITOR-014 clause 3 with REQ-PROVIDER-127: cached input tokens over the reported input-token denominator,
 * clamped to 0–100 and rounded half-up to a whole percent; null where no request reported cached input.
 */
export function cacheHitPercent(cacheRead: number, cacheInput: number): number | null {
  if (!(cacheInput > 0)) return null;
  const ratio = Math.min(100, Math.max(0, (cacheRead / cacheInput) * 100));
  return Math.floor(ratio + 0.5);
}

/** Input plus output tokens — the Usage column's figure. */
export function usageTokens(u: Pick<UsageTotals, 'input' | 'output'>): number {
  return u.input + u.output;
}
