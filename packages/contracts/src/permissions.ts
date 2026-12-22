import { z } from 'zod';
import { LIST_MAX, NAME_MAX, PATH_MAX } from './limits.js';
import { DECISIONS } from './tools.js';

/**
 * PD-CONFIG-015 revision 2 §§1, 6: `permissions.modes`' answer. Each row is a typical call with the gate's decision under each
 * preset, and `readOnlyTools` is the read-only class a read-only role keeps (REQ-TOOLS-007). The run host computes both with
 * the gate's own evaluator (`@rotaris/agent-tools` `modeComparison`); a surface draws them and derives no cell.
 */
export const ModeComparisonSchema = z.object({
  rows: z.array(z.object({
    id: z.string().min(1).max(NAME_MAX),
    label: z.string().max(NAME_MAX),
    call: z.string().max(PATH_MAX),
    verdicts: z.object({ restricted: z.enum(DECISIONS), ask: z.enum(DECISIONS), autonomous: z.enum(DECISIONS) }),
  })).max(12),
  readOnlyTools: z.array(z.string().max(NAME_MAX)).max(LIST_MAX),
});
export type ModeComparison = z.infer<typeof ModeComparisonSchema>;
