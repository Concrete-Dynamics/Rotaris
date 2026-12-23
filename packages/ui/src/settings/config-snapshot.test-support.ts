import { DICTATION_CONFIG_DEFAULT, type ConfigSnapshot } from '@rotaris/contracts';

/** A small workspace's configuration as Settings reads it, for the tests of what the screens do with one. */
export function configSnapshot(over: Partial<ConfigSnapshot> = {}): ConfigSnapshot {
  return {
    workspaceRoot: 'C:/ws', loadOk: true, fatal: null, defaultPersona: 'orchestrator', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
    slots: [
      { slot: 'large_model', value: 'gpt-4o', origin: 'default', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: null },
      { slot: 'small_model', value: 'gpt-4o-mini', origin: 'workspace', thinking: 'auto', thinkingOrigin: 'workspace', follows: null, afterRemoval: { value: 'gpt-4o-mini', origin: 'default', follows: null, thinking: 'auto', thinkingOrigin: 'workspace' } },
    ],
    models: ['gpt-4o', 'gpt-4o-mini'], modelProviders: { 'gpt-4o': null, 'gpt-4o-mini': null }, imageInputModels: [], modelReasoning: { 'gpt-4o': ['low', 'medium', 'high', 'max'], 'gpt-4o-mini': ['low', 'medium', 'high', 'max'] },
    roles: [{ role: 'tester', rawModel: null, modelOrigin: 'default', effectiveModel: 'gpt-4o-mini', inherited: true, builtInDefault: 'medium_model', rawThinking: null, thinkingOrigin: 'default', tier: 'medium_model', tools: ['read_file'], declaredTools: ['read_file'], permissionMode: null, permissionModeOrigin: 'default', permissionModeFallback: null, readOnly: false, readOnlyOrigin: 'default', canPublishArtifacts: false, canPublishArtifactsOrigin: 'default', toolRestrictions: null, toolRestrictionsOrigin: 'default', purpose: null, delegatesTo: [], coordinatorOnly: false, systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null }],
    runtime: { max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask', improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto', memory_diagnostics_enabled: false, sandbox_mode: 'off', sandbox_writable_roots: [], sandbox_allow_network: false, network_egress_policy: 'ask', network_allowed_hosts: [], network_denied_hosts: [], additional_read_only_roots: [], tool_call_timeout: 30, approval_timeout_seconds: 300 },
    rawRuntime: { workspace: { max_depth: 3 }, global: null },
    circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' }, advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60, display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
    skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT, injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', instructions: [], referential: [], warnings: [],
    files: { workspace: 'C:/ws/.rotaris/agents.yaml', global: 'C:/cfg/agents.yaml' },
    ...over,
  };
}
