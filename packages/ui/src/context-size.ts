import { t } from '@rotaris/i18n';
import { DEFAULT_CONTEXT_CAPACITY, contextSizeChoices, contextSizeInForce, contextSizeLabel, type ModelContext } from '@rotaris/contracts';

/** The option that gives the choice back to the configured default. */
export const CONTEXT_SIZE_DEFAULT = 'default';

/**
 * PD-MONITOR-014 clauses 3 and 4: what the composer's chip shows and offers for the model the next prompt runs on. The
 * value is the session's choice; its label is the size that choice comes to on this model, so a choice above what the
 * model takes reads as the maximum it is held to.
 */
export function contextSizeChip(model: ModelContext | undefined, chosen: number | null, configured: number = DEFAULT_CONTEXT_CAPACITY): {
  readonly value: string; readonly options: readonly string[]; readonly labels: Readonly<Record<string, string>>; readonly hints: Readonly<Record<string, string>>;
} {
  const context = model ?? { max: null, size: configured };
  const held = chosen === null ? null : contextSizeInForce(context, chosen);
  const choices = contextSizeChoices(context.max, held);
  const labels: Record<string, string> = { [CONTEXT_SIZE_DEFAULT]: t('ui.contextSize.defaultSize', { size: contextSizeLabel(context.size) }) };
  const hints: Record<string, string> = { [CONTEXT_SIZE_DEFAULT]: t('ui.contextSize.followsTheContextSizeInSettings') };
  for (const size of choices) {
    labels[size] = contextSizeLabel(size);
    if (size === context.max) hints[size] = t('ui.contextSize.theMostThisModelTakes');
  }
  return { value: held === null ? CONTEXT_SIZE_DEFAULT : String(held), options: [CONTEXT_SIZE_DEFAULT, ...choices.map(String)], labels, hints };
}
