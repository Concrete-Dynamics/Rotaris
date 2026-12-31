import { t } from '@rotaris/i18n';
import type { DelegationStrategyName } from '@rotaris/contracts';

/** PD-ORCH-019 clause 10: the composer's names for the four strategies, and what each does in a few words. */
export const STRATEGY_LABELS: Readonly<Record<DelegationStrategyName, string>> = { get orchestrator() { return t('ui.strategyLabels.orchestrator'); }, get swarm() { return t('ui.strategyLabels.swarm'); }, get single() { return t('ui.strategyLabels.single'); }, get lead() { return t('ui.strategyLabels.lead'); }, get intelligent() { return t('ui.strategyLabels.intelligent'); } };
export const STRATEGY_HINTS: Readonly<Record<DelegationStrategyName, string>> = {
  get orchestrator() { return t('ui.strategyLabels.coordinatesSpecialists'); }, get swarm() { return t('ui.strategyLabels.delegatesAsWidelyAsItCan'); }, get single() { return t('ui.strategyLabels.oneAgentNoDelegation'); }, get lead() { return t('ui.strategyLabels.oneAgentDelegatesAndScriptsWorkflows'); },
  get intelligent() { return t('ui.strategyLabels.picksLeadSingleOrOrchestratorFor'); },
};
