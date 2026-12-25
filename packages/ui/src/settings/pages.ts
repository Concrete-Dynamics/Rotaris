/**
 * PD-CONFIG-012 (R-105): the Settings view's pages. Setup stands first and alone; fifteen pages follow under four
 * headings, in the order a run meets what they hold — what an agent is given before it starts, what it may do while it
 * runs, what is kept and checked once it has ended — and then what belongs to this application and not to the workspace.
 *
 * REQ-CONFIG-269's thirteen category identifiers stay the vocabulary a notice, a command or a stored preference
 * addresses Settings by: each names the page that holds what the category held (`CATEGORY_PAGE`).
 */
import { t } from '@rotaris/i18n';
export const SETTINGS_SETUP_PAGE = { id: 'setup', get label() { return t('settings.pages.setup'); } } as const;
export const SETTINGS_PAGE_GROUPS = [
  { id: 'before', get label() { return t('settings.pages.beforeARun'); }, pages: [
    { id: 'models', get label() { return t('settings.pages.models'); } },
    { id: 'personas', get label() { return t('common.personas'); } },
    { id: 'instructions', get label() { return t('settings.pages.instructions'); } },
    { id: 'initialization', get label() { return t('settings.pages.initialization'); } },
  ] },
  { id: 'during', get label() { return t('settings.pages.whileItRuns'); }, pages: [
    { id: 'runs', get label() { return t('settings.pages.runs'); } },
    { id: 'delegation', get label() { return t('settings.pages.delegation'); } },
    { id: 'permissions', get label() { return t('settings.pages.permissions'); } },
    { id: 'tools', get label() { return t('common.tools'); } },
    { id: 'mcp', get label() { return t('settings.pages.mCPServers'); } },
    { id: 'hooks', get label() { return t('settings.pages.hooks'); } },
  ] },
  { id: 'after', get label() { return t('settings.pages.afterItEnds'); }, pages: [
    { id: 'review', get label() { return t('common.review'); } },
    { id: 'store', get label() { return t('settings.pages.sessionStore'); } },
    { id: 'traceability', get label() { return t('settings.pages.traceability'); } },
  ] },
  { id: 'application', get label() { return t('settings.pages.thisApplication'); }, pages: [
    { id: 'appearance', get label() { return t('settings.pages.appearance'); } },
    { id: 'about', get label() { return t('settings.pages.about'); } },
  ] },
] as const;
export type SettingsPageId = typeof SETTINGS_SETUP_PAGE.id | (typeof SETTINGS_PAGE_GROUPS)[number]['pages'][number]['id'];
/** Setup, then the fifteen pages in their order, the groups flattened. */
export const SETTINGS_PAGES: readonly { readonly id: SettingsPageId; readonly label: string }[] = [SETTINGS_SETUP_PAGE, ...SETTINGS_PAGE_GROUPS.flatMap((group) => [...group.pages])];

/** The page that holds what each of REQ-CONFIG-269's categories held. */
export const CATEGORY_PAGE = {
  models: 'models', personas: 'personas', runtime: 'delegation', interface: 'appearance', display: 'appearance',
  skills: 'instructions', instructions: 'instructions', hooks: 'hooks', mcp: 'mcp', plugins: 'tools', tools: 'tools',
  project: 'store', about: 'about',
} as const satisfies Readonly<Record<string, SettingsPageId>>;

/** A page identifier or a category identifier, as the page it opens; `null` for anything else. */
export function settingsPageFor(address: string | null | undefined): SettingsPageId | null {
  if (address == null) return null;
  if (SETTINGS_PAGES.some((p) => p.id === address)) return address as SettingsPageId;
  return (CATEGORY_PAGE as Readonly<Record<string, SettingsPageId>>)[address] ?? null;
}

/** PD-CONFIG-012 §6. Targets are scoped to the page. A conditional row can be absent. */
export interface SettingMatch {
  readonly label: string;
  readonly page: SettingsPageId;
  readonly target?: string;
}

export const SETTINGS_INDEX: readonly SettingMatch[] = [
  { get label() { return t('settings.pages.runProfiles'); }, page: 'models', target: '.settings__profiles' }, // PD-CONFIG-021
  { get label() { return t('settings.pages.providers'); }, page: 'models', target: '[data-providers]' },
  { get label() { return t('settings.pages.addEndpoint'); }, page: 'models', target: '[data-action="add-endpoint"]' },
  { get label() { return t('settings.pages.modelSlots'); }, page: 'models', target: '.settings__slots' },
  { get label() { return t('settings.pages.reasoningStrength'); }, page: 'models', target: '.settings__slots' },
  { get label() { return t('settings.pages.dictation'); }, page: 'models', target: '[data-testid="settings-dictation"]' },
  // PD-CONFIG-020 clause 1: each slot by its name.
  { get label() { return t('settings.pages.largeTier'); }, page: 'models', target: '[data-slot="large_model"]' },
  { get label() { return t('settings.pages.mediumTier'); }, page: 'models', target: '[data-slot="medium_model"]' },
  { get label() { return t('settings.pages.smallTier'); }, page: 'models', target: '[data-slot="small_model"]' },
  { get label() { return t('settings.pages.fallbackModel'); }, page: 'models', target: '[data-slot="fallback_model"]' },
  { get label() { return t('settings.pages.summaryModel'); }, page: 'models', target: '[data-slot="default_summary_model"]' },
  { get label() { return t('settings.pages.improvementAnalysisModel'); }, page: 'models', target: '[data-slot="improvement_collector_model"]' },
  { get label() { return t('settings.pages.retrospectiveModel'); }, page: 'models', target: '[data-slot="retrospective_model"]' },
  { get label() { return t('settings.pages.advisorModel'); }, page: 'models', target: '[data-slot="advisor_model"]' },
  { get label() { return t('common.personas'); }, page: 'personas' },
  { get label() { return t('common.editScope'); }, page: 'personas', target: '#persona-scope' },
  { get label() { return t('settings.pages.playbookCatalogue'); }, page: 'instructions', target: '#playbooks' }, // PD-CONFIG-011 revision 2 §3
  { get label() { return t('settings.pages.instructions'); }, page: 'instructions' },
  { get label() { return t('settings.pages.portableSkills'); }, page: 'instructions', target: '[data-stage="skills"]' },
  { get label() { return t('settings.pages.enableSkills'); }, page: 'instructions', target: '[data-stage="skills"]' },
  { get label() { return t('settings.pages.projectInitialization'); }, page: 'initialization' },
  // PD-WORKSPACE-013 revision 2: the setup's restart lives on MCP servers alone.
  { get label() { return t('settings.pages.setUpAgain'); }, page: 'mcp', target: '[data-mcp-setup]' },
  { get label() { return t('settings.pages.delegationStrategy'); }, page: 'delegation', target: '#strategy' },
  { get label() { return t('settings.pages.whoMayDelegate'); }, page: 'delegation', target: '[data-delegation-roster]' },
  { get label() { return t('settings.pages.moneySlider'); }, page: 'runs', target: '#money-default' },
  { get label() { return t('settings.pages.runStartMode'); }, page: 'runs', target: '#run-start-mode' },
  { get label() { return t('settings.pages.depthCap'); }, page: 'delegation', target: '#max-depth' },
  { get label() { return t('settings.pages.fanOutLimit'); }, page: 'delegation', target: '#max-active' },
  { get label() { return t('settings.pages.perAgentTimeout'); }, page: 'delegation', target: '#child-timeout' },
  { get label() { return t('settings.pages.iterationCap'); }, page: 'runs', target: '#iterations' },
  { get label() { return t('settings.pages.contextSize'); }, page: 'runs', target: '#context-size' },
  { get label() { return t('settings.pages.compressionThreshold'); }, page: 'runs', target: '#threshold' },
  { get label() { return t('settings.pages.circuitBreaker'); }, page: 'runs', target: '#cb-label' },
  { get label() { return t('settings.pages.progressReview'); }, page: 'runs', target: '#cb-review-mode' },
  { get label() { return t('settings.pages.reviewModel'); }, page: 'runs', target: '#cb-review-model' },
  { get label() { return t('settings.pages.redirectLimit'); }, page: 'runs', target: '#cb-redirects' },
  { get label() { return t('settings.pages.afterTheRedirectLimit'); }, page: 'runs', target: '#cb-escalation' },
  { get label() { return t('settings.pages.advisor'); }, page: 'runs', target: '#advisor-label' },
  { get label() { return t('settings.pages.keepGoing'); }, page: 'runs', target: '#keep-going-label' },
  { get label() { return t('settings.pages.memoryDiagnostics'); }, page: 'runs', target: '#diagnostics-label' },
  { get label() { return t('settings.pages.rolesAndTheirPermissions'); }, page: 'permissions' },
  { get label() { return t('common.permissionMode'); }, page: 'permissions', target: '[data-permission-modes]' },
  { get label() { return t('common.allowOutsideWorkspace'); }, page: 'permissions', target: '#outside-label' },
  { get label() { return t('settings.pages.sandboxMode'); }, page: 'permissions', target: '#sandbox-mode' },
  { get label() { return t('settings.pages.writableRoots'); }, page: 'permissions', target: '#sandbox-writable-roots-entry' },
  { get label() { return t('settings.pages.allowNetworkInSandbox'); }, page: 'permissions', target: '#sandbox-network-label' },
  { get label() { return t('settings.pages.egressPolicy'); }, page: 'permissions', target: '#egress-policy' },
  { get label() { return t('settings.pages.allowedHosts'); }, page: 'permissions', target: '#network-allowed-hosts-entry' },
  { get label() { return t('settings.pages.deniedHosts'); }, page: 'permissions', target: '#network-denied-hosts-entry' },
  { get label() { return t('settings.pages.mCPServers2'); }, page: 'mcp', target: '[data-mcp-servers]' },
  { get label() { return t('settings.pages.webSearch'); }, page: 'mcp', target: '[data-mcp-websearch-setup]' },
  { get label() { return t('settings.pages.codeIntelligence'); }, page: 'mcp', target: '[data-mcp-setup]' },
  { get label() { return t('settings.pages.externalAgents'); }, page: 'mcp', target: '[data-mcp-inbound]' },
  { get label() { return t('settings.pages.agentClientProtocolACP'); }, page: 'mcp', target: '[data-mcp-acp]' },
  { get label() { return t('settings.pages.storedSecrets'); }, page: 'mcp', target: '[data-mcp-secrets]' },
  { get label() { return t('settings.pages.hooks'); }, page: 'hooks' },
  { get label() { return t('common.tools'); }, page: 'tools' },
  { get label() { return t('settings.pages.plugins'); }, page: 'tools', target: '#plugins' },
  // PD-CONFIG-018: checks, judgments and gates.
  { get label() { return t('settings.pages.checks'); }, page: 'review' },
  { get label() { return t('settings.pages.completionGate'); }, page: 'review', target: '#review-gate-completion' },
  { get label() { return t('settings.pages.suiteBudget'); }, page: 'review', target: '#review-suite-timeout' },
  { get label() { return t('settings.pages.suiteAuthoring'); }, page: 'review', target: '#review-author-gate' },
  { get label() { return t('settings.pages.probeBudget'); }, page: 'review', target: '#review-probe-timeout' },
  { get label() { return t('settings.pages.repairPasses'); }, page: 'review', target: '#review-max-repair-attempts' },
  { get label() { return t('settings.pages.calibrateTheGate'); }, page: 'review', target: '#review-calibration' },
  { get label() { return t('settings.pages.improvementLoop'); }, page: 'review', target: '#improvement-label' },
  { get label() { return t('settings.pages.improvementAnalysisTimeout'); }, page: 'review', target: '#improvement-timeout' },
  { get label() { return t('common.automaticCheckpoints'); }, page: 'store', target: '[data-store-rule="checkpoints.enabled"]' },
  { get label() { return t('common.checkpointsPerSession'); }, page: 'store', target: '#store-max-checkpoints' },
  { get label() { return t('common.includeUntrackedFiles'); }, page: 'store', target: '[data-store-rule="checkpoints.include_untracked"]' },
  { get label() { return t('common.worktreeStorageFolder'); }, page: 'store', target: '#store-worktree-subpath' },
  { get label() { return t('common.eventsPerSession'); }, page: 'store', target: '#store-event-retention' },
  { get label() { return t('common.sessionLogVerbosity'); }, page: 'store', target: '#store-log-level' },
  { get label() { return t('settings.pages.backUpSessionStore'); }, page: 'store', target: '[data-store-action="backup"]' },
  { get label() { return t('settings.pages.restoreSessionStore'); }, page: 'store', target: '[data-store-action="restore"]' },
  { get label() { return t('settings.pages.storeRecovery'); }, page: 'store', target: '[data-store-binding="recovery"]' },
  { get label() { return t('settings.pages.workspaceIdentity'); }, page: 'store', target: '[data-store-binding="identity"]' },
  { get label() { return t('settings.pages.discoverySnapshot'); }, page: 'store', target: '[data-store-binding="discovery"]' },
  { get label() { return t('settings.pages.requirementTraceability'); }, page: 'traceability' },
  // PD-SHELL-021: appearance bands.
  { get label() { return t('settings.pages.theme'); }, page: 'appearance', target: '[data-band="themes"]' },
  { get label() { return t('settings.pages.language'); }, page: 'appearance', target: '#interface-language-label' },
  { get label() { return t('settings.pages.reduceMotion'); }, page: 'appearance', target: '#reduce-motion-label' },
  { get label() { return t('settings.pages.agentPopOut'); }, page: 'appearance', target: '#agent-pop-out-label' },
  { get label() { return t('settings.pages.resetPanelSizes'); }, page: 'appearance', target: '#reset-panel-sizes' },
  { get label() { return t('settings.pages.autoCollapseOlderToolOutputs'); }, page: 'appearance', target: '#auto-collapse-tools-label' },
  { get label() { return t('settings.pages.groupConsecutiveToolCalls'); }, page: 'appearance', target: '#group-tools-label' },
  { get label() { return t('settings.pages.showReasoningBodies'); }, page: 'appearance', target: '#show-reasoning-label' },
  { get label() { return t('settings.pages.showToolResults'); }, page: 'appearance', target: '#show-tool-results-label' },
  { get label() { return t('settings.pages.resultLines'); }, page: 'appearance', target: '#tool-result-lines' },
  { get label() { return t('settings.pages.showToolInputs'); }, page: 'appearance', target: '#show-tool-inputs-label' },
  { get label() { return t('settings.pages.inputLines'); }, page: 'appearance', target: '#tool-input-lines' },
  { get label() { return t('settings.pages.openTheTerminalWindowWhenA'); }, page: 'appearance', target: '#terminal-popout-label' },
  { get label() { return t('settings.pages.promptToDeleteWorktreesAfterMerge'); }, page: 'appearance', target: '#worktree-cleanup-prompt-label' },
  { get label() { return t('settings.pages.version'); }, page: 'about', target: '#about-product-heading' },
  { get label() { return t('settings.pages.updates'); }, page: 'about', target: '#about-updates-heading' },
  { get label() { return t('settings.pages.legalDocuments'); }, page: 'about', target: '#about-legal-heading' },
  { get label() { return t('settings.pages.licensing'); }, page: 'about', target: '#about-licensing-heading' },
  { get label() { return t('settings.pages.diagnostics'); }, page: 'about', target: '#about-diagnostics-heading' },
  { get label() { return t('settings.pages.captureLevel'); }, page: 'about', target: '#diagnostics-level-label' },
  { get label() { return t('settings.pages.captureDiagnostics'); }, page: 'about', target: '#about-diagnostics-heading' },
  { get label() { return t('settings.pages.networkActivity'); }, page: 'about', target: '#about-network-heading' },
];

/** Prefer an exact name, then a prefix, then words anywhere in the name. */
export function findSettings(query: string): readonly SettingMatch[] {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const words = term.split(/\s+/);
  const rank = ({ label }: SettingMatch) => label.toLowerCase() === term ? 0 : label.toLowerCase().startsWith(term) ? 1 : 2;
  return SETTINGS_INDEX.filter(({ label }) => words.every((word) => label.toLowerCase().includes(word)))
    .sort((a, b) => rank(a) - rank(b)).slice(0, 8);
}
