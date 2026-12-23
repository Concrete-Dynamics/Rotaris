import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DICTATION_CONFIG_DEFAULT, type ConfigSnapshot, type ProviderRow, type RoleView } from '@rotaris/contracts';
import { ModelsSettings, type ConfigSettingsProps } from './ConfigSettings.js';
import { pendingFrom, type PendingSettings } from './config-state.js';
import type { ProvidersCardProps } from './Providers.js';

/**
 * Settings › Models over all eight slots (PD-CONFIG-020, PD-CONFIG-002 revision 2): Large stated by the workspace over a
 * Global value, Medium by the Global file on a model that signs in with an environment key, Small built in, Fallback and
 * Improvement analysis and Advisor following their stand-ins, Summaries discovered, Retrospective stated by the workspace
 * with its reasoning on a model whose provider the list does not hold.
 */
type Slot = ConfigSnapshot['slots'][number];
const slot = (over: Partial<Slot> & Pick<Slot, 'slot'>): Slot => ({ value: null, origin: 'default', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: null, ...over });
export const SLOTS: readonly Slot[] = [
  slot({ slot: 'large_model', value: 'opus', origin: 'workspace', afterRemoval: { value: 'gpt-g', origin: 'global', follows: null, thinking: null, thinkingOrigin: 'default' } }),
  slot({ slot: 'medium_model', value: 'env-model', origin: 'global' }),
  slot({ slot: 'small_model', value: 'ds41' }),
  slot({ slot: 'fallback_model', follows: 'small_model', thinking: 'max', thinkingOrigin: 'workspace' }),
  slot({ slot: 'default_summary_model', value: 'discovered-x', origin: 'discovered' }),
  slot({ slot: 'improvement_collector_model', follows: 'medium_model' }),
  slot({ slot: 'retrospective_model', value: 'r1', origin: 'workspace', thinking: 'high', thinkingOrigin: 'workspace', afterRemoval: { value: null, origin: 'default', follows: 'medium_model', thinking: null, thinkingOrigin: 'default' } }),
  slot({ slot: 'advisor_model', follows: 'large_model' }),
];

const role = (id: string, over: Partial<RoleView> = {}): RoleView => ({
  role: id, rawModel: null, modelOrigin: 'default', effectiveModel: 'large_model', inherited: true, builtInDefault: 'large_model', rawThinking: null, thinkingOrigin: 'default', tier: null,
  tools: [], declaredTools: [], permissionMode: null, permissionModeOrigin: 'default', permissionModeFallback: null, readOnly: false, readOnlyOrigin: 'default',
  canPublishArtifacts: false, canPublishArtifactsOrigin: 'default', toolRestrictions: null, toolRestrictionsOrigin: 'default', purpose: null, delegatesTo: [], coordinatorOnly: false,
  systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null, ...over,
});
export const ROLES: readonly RoleView[] = [
  role('orchestrator'),
  role('planner'),
  role('tester', { builtInDefault: 'medium_model', effectiveModel: 'medium_model' }),
  role('architect', { rawModel: 'opus', modelOrigin: 'workspace', inherited: false, effectiveModel: 'opus' }),
  role('librarian', { rawModel: 'tiny', modelOrigin: 'workspace', inherited: false, builtInDefault: 'medium_model', effectiveModel: 'tiny' }),
  role('coding-agent', { rawModel: 'gpt-g', modelOrigin: 'global', inherited: false, effectiveModel: 'gpt-g' }),
  // Its own model is never read (REQ-ORCH-009), so it counts under no tier and uses no provider.
  role('intent-classifier', { rawModel: 'tiny', modelOrigin: 'workspace', inherited: false, builtInDefault: 'small_model', effectiveModel: 'tiny' }),
];

const runtime = { max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask', improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto' as const, memory_diagnostics_enabled: false, sandbox_mode: 'off' as const, sandbox_writable_roots: [], sandbox_allow_network: false, network_egress_policy: 'ask' as const, network_allowed_hosts: [], network_denied_hosts: [], additional_read_only_roots: [], tool_call_timeout: 30, approval_timeout_seconds: 300 };

export const modelsSnapshot = (over: Partial<ConfigSnapshot> = {}): ConfigSnapshot => ({
  workspaceRoot: '/ws', loadOk: true, fatal: null, defaultPersona: 'orchestrator', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
  slots: [...SLOTS],
  models: ['opus', 'gpt-g', 'env-model', 'ds41', 'discovered-x', 'r1', 'tiny'],
  modelProviders: { opus: 'claude-code', 'gpt-g': 'codex', 'env-model': null, ds41: 'openai-compatible--ds41', 'discovered-x': 'codex', r1: 'gone', tiny: 'aaa' },
  imageInputModels: [],
  modelReasoning: { opus: ['low', 'medium', 'high', 'max'], 'gpt-g': ['low', 'high'], 'env-model': ['low', 'medium', 'high'], ds41: ['low', 'high'], 'discovered-x': [], r1: ['high'], tiny: [] },
  roles: [...ROLES],
  runtime,
  rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' }, advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT, injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', instructions: [], referential: [], warnings: [],
  files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
  ...over,
});

export const providerRow = (over: Partial<ProviderRow> & Pick<ProviderRow, 'id'>): ProviderRow => ({
  displayName: over.id, method: 'browser-pkce', methodLabel: 'Sign in on a browser page', local: false, authenticated: false, status: 'unauthenticated',
  displayMask: null, baseUrl: null, modelCount: 0, userDefined: false, available: true, lastError: null, health: null, ...over,
});
export const health = (state: NonNullable<ProviderRow['health']>['state']): ProviderRow['health'] => ({ state, detail: '' } as ProviderRow['health']);

/** Listed out of order, so the card's own order is what a test reads. */
export const PROVIDER_ROWS: readonly ProviderRow[] = [
  providerRow({ id: 'deepseek', displayName: 'DeepSeek', method: 'api-key', methodLabel: 'Paste an API key' }),
  providerRow({ id: 'aaa', displayName: 'Aaa' }),
  providerRow({ id: 'openai-compatible--ds41', displayName: 'ds41', method: 'api-key', methodLabel: 'Paste an API key', authenticated: true, userDefined: true }),
  providerRow({ id: 'codex', displayName: 'OpenAI Codex' }),
  providerRow({ id: 'claude-code', displayName: 'Claude Code (subscription)' }),
];

const done = async () => ({ ok: true, message: '' });
export const providersProps = (rows: readonly ProviderRow[] = PROVIDER_ROWS, over: Partial<ProvidersCardProps> = {}): ProvidersCardProps => ({
  rows, loading: false, error: null, onAdd: () => undefined, onReauthenticate: () => undefined, onCheck: async () => undefined,
  onSave: done, onValidate: done, onSignOut: done, onDelete: done, onRefreshAll: done, ...over,
});

const outcome = async () => ({ ok: true as const });
export function renderModels(snapshot: ConfigSnapshot = modelsSnapshot(), pending: PendingSettings = pendingFrom(snapshot), providers: ProvidersCardProps | undefined = providersProps()): string {
  const props: ConfigSettingsProps = { snapshot, pending, dirty: false, loading: false, error: null, serviceAvailable: true, onChange: () => undefined, onSave: outcome, onDiscard: () => undefined, onSetField: outcome, ...(providers === undefined ? {} : { providers }) };
  return renderToStaticMarkup(createElement(ModelsSettings, props));
}

/** The markup of one slot's row, `tr[data-slot]`. */
export function slotRow(markup: string, key: string): string {
  return new RegExp(`<tr data-slot="${key}"[\\s\\S]*?</tr>`).exec(markup)?.[0] ?? '';
}

/** A slot row's three cells: the slot (`th`), the model and the reasoning strength. */
export function slotCells(row: string): { readonly slot: string; readonly model: string; readonly reasoning: string } {
  const [model = '', reasoning = ''] = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1] ?? '');
  return { slot: /<th scope="row"[\s\S]*?<\/th>/.exec(row)?.[0] ?? '', model, reasoning };
}

/** The markup of one provider row, `tr[data-provider]`. */
export function providerRowMarkup(markup: string, id: string): string {
  return new RegExp(`<tr data-provider="${id}"[\\s\\S]*?</tr>`).exec(markup)?.[0] ?? '';
}

/** The `data-provider` of each provider row, in document order, with whether it is hidden. */
export function providerOrder(markup: string): readonly { readonly id: string; readonly hidden: boolean }[] {
  return [...markup.matchAll(/<tr data-provider="([^"]+)"[^>]*>/g)].map((m) => ({ id: m[1]!, hidden: /\shidden=""/.test(m[0]) }));
}
