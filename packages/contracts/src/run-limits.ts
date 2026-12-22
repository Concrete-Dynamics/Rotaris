import { isPositiveAmount } from '@rotaris/kernel';
import { z } from 'zod';

/**
 * PD-ORCH-027: the two limits a run can have — what it may spend, and how many input and output tokens it may use.
 * Settings holds a default for each (`runtime.run_money_limit`, `runtime.run_token_limit`); this is the shape of the
 * choice made for ONE run, which a start and the `setRunLimits` control carry and which no configuration file ever holds
 * (clauses 1 and 7).
 *
 * The token limit is named `tokenUsage`, as the record's own count is: no field a renderer receives may be named like a
 * credential (ADR-0030), and that name is the one the check knows for a count.
 *
 * Money is one number with no currency: it is compared with each currency's own sum, and none is converted (clause 4).
 */

/** Longer than any sum someone states, and short enough that a renderer cannot hand main a number of any size (OQ-467). */
export const MONEY_LIMIT_MAX = 64;

export const RunMoneyLimitSchema = z.string().max(MONEY_LIMIT_MAX).refine(isPositiveAmount, { message: 'A money limit is a decimal number above 0.' });
export const RunTokenLimitSchema = z.number().int().min(1);

/** The limits a start carries for its run: a limit left out follows the setting. */
export const RunLimitsChoiceSchema = z.strictObject({ money: RunMoneyLimitSchema.optional(), tokenUsage: RunTokenLimitSchema.optional() });
export type RunLimitsChoice = z.infer<typeof RunLimitsChoiceSchema>;

/** The `setRunLimits` control's arguments: a limit left out stands as it is, and null returns it to the setting. */
export const RunLimitsChangeSchema = z.strictObject({ money: RunMoneyLimitSchema.nullable().optional(), tokenUsage: RunTokenLimitSchema.nullable().optional() })
  .refine((v) => v.money !== undefined || v.tokenUsage !== undefined, { message: 'Name at least one limit.' });
export type RunLimitsChange = z.infer<typeof RunLimitsChangeSchema>;

/** The limits chosen for the session's run as its record states them; null where the run follows the setting. */
export const RunLimitsStateSchema = z.object({ money: z.string().max(MONEY_LIMIT_MAX).nullable(), tokenUsage: z.number().int().nullable() });
