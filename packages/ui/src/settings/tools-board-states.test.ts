import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import { applyChange, isDirty, pendingFrom, savePayload, settleRoleLists, type PendingSettings } from './config-state.js';
import { takeBackToolChange, toolPressChange, unsavedListEdits, TOOL_BOARD_EDIT_SCOPE } from './tools-board.js';

/**
 * PD-CONFIG-019 (R-157) clause 5 with REQ-CONFIG-279..285: the board's state machine, over the ONE pending store the
 * whole Settings view shares — a switched tool makes the form dirty, Save writes the persona's list whole through the one payload, Discard restores the last saved values, and a
 * persona switch keeps every unsaved change because the store is keyed by role. This file drives `config-state.ts`'s
 * own functions; the board adds no store of its own, which is what these cases hold.
 */

const runtime: ConfigSnapshot['runtime'] = {
  max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask',
  improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto',
  memory_diagnostics_enabled: false, sandbox_mode: 'off', sandbox_writable_roots: [], sandbox_allow_network: false,
  network_egress_policy: 'ask', network_allowed_hosts: [], network_denied_hosts: [],
  additional_read_only_roots: [], tool_call_timeout: 30, approval_timeout_seconds: 300,
};

const role = (over: Partial<RoleView> & { readonly role: string }): RoleView => ({
  rawModel: null, modelOrigin: 'default', effectiveModel: 'gpt-4o-mini', inherited: true, builtInDefault: 'medium_model',
  rawThinking: null, thinkingOrigin: 'default', tier: null, tools: [], declaredTools: [], delegatesTo: [], toolRestrictions: {},
  coordinatorOnly: false, readOnly: false, permissionMode: null, systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null,
  permissionModeOrigin: 'default', permissionModeFallback: null, readOnlyOrigin: 'default', canPublishArtifacts: false,
  canPublishArtifactsOrigin: 'default', toolRestrictionsOrigin: 'default', purpose: null, ...over,
});

const snapshotWith = (tools: readonly string[] = ['read_file', 'terminal'], over: Partial<ConfigSnapshot> = {}): ConfigSnapshot => ({
  workspaceRoot: '/ws', loadOk: true, fatal: null, defaultPersona: 'coding-agent', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
  slots: [], models: [], modelProviders: {}, imageInputModels: [], modelReasoning: {},
  roles: [
    role({ role: 'coding-agent', tools: [...tools], declaredTools: [...tools] }),
    role({ role: 'architect', tools: ['read_file'], declaredTools: ['read_file'] }),
  ],
  runtime, rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
  advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT,
  injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', instructions: [], referential: [], warnings: [],
  files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
  ...over,
});

/** The store as the view holds it: the last-saved half and the user's half, one save bar over both. */
const form = (): { saved: PendingSettings; pending: PendingSettings } => { const saved = pendingFrom(snapshotWith()); return { saved, pending: saved }; };

const toolsWrittenBy = (saved: PendingSettings, pending: PendingSettings, persona: string): readonly string[] | undefined =>
  savePayload(saved, pending).roles?.[persona]?.workspace?.tools;

describe('PD-CONFIG-019/REQ-CONFIG-279..285 — deposit, floating, save and discard over the one store', () => {
  it('a fresh form is clean, a deposit makes it dirty, and the deposit names the persona it belongs to', () => {
    const { saved } = form();
    expect(isDirty(saved, saved)).toBe(false);
    const afterAdd = applyChange(saved, toolPressChange('coding-agent', ['read_file', 'terminal'], { kind: 'add', tool: 'fetch' })!);
    expect(isDirty(saved, afterAdd)).toBe(true);
    expect(unsavedListEdits(afterAdd, snapshotWith().roles)).toEqual([{ persona: 'coding-agent', added: ['fetch'], removed: [] }]);
  });

  it('REQ-CONFIG-256: Save writes the persona’s list WHOLE, under destination 1’s role edits, and nothing else', () => {
    const { saved } = form();
    const pending = applyChange(saved, toolPressChange('coding-agent', ['read_file', 'terminal'], { kind: 'add', tool: 'fetch' })!);
    const payload = savePayload(saved, pending);
    expect(toolsWrittenBy(saved, pending, 'coding-agent')).toEqual(['read_file', 'terminal', 'fetch']);
    expect(payload.roles?.['architect']).toBeUndefined();
    // The run's four facts are readouts: the payload carries no runtime key for them.
    expect(payload.runtime).toBeUndefined();
  });

  it('a removal writes the list without the name; the next read of the file is clean', () => {
    const { saved } = form();
    const pending = applyChange(saved, toolPressChange('coding-agent', ['read_file', 'terminal'], { kind: 'remove', tool: 'read_file' })!);
    expect(toolsWrittenBy(saved, pending, 'coding-agent')).toEqual(['terminal']);
    // The round trip: a snapshot holding what Save wrote repopulates a clean form (REQ-CONFIG-419/425).
    const reread = pendingFrom(snapshotWith(['terminal']));
    expect(isDirty(reread, reread)).toBe(false);
    expect(reread.roles).toEqual({});
  });

  it('REQ-CONFIG-285: Discard restores the last saved values, globally and unconditionally — no per-persona discard exists', () => {
    const { saved } = form();
    const pending = applyChange(
      applyChange(saved, toolPressChange('coding-agent', ['read_file', 'terminal'], { kind: 'add', tool: 'fetch' })!),
      toolPressChange('architect', ['read_file'], { kind: 'add', tool: 'grep' })!,
    );
    expect(isDirty(saved, pending)).toBe(true);
    // Discard re-adopts the saved half; what is restored is the file's own lists for every persona at once.
    const discarded = pendingFrom(snapshotWith());
    expect(isDirty(discarded, discarded)).toBe(false);
    expect(unsavedListEdits(discarded, snapshotWith().roles)).toEqual([]);
    expect(toolsWrittenBy(saved, discarded, 'coding-agent')).toBeUndefined();
  });

  it('clause 8: a persona switch keeps every unsaved change, and the unsaved line still names whose list it is', () => {
    const { saved } = form();
    const pending = applyChange(
      applyChange(saved, toolPressChange('coding-agent', ['read_file', 'terminal'], { kind: 'add', tool: 'fetch' })!),
      toolPressChange('architect', ['read_file'], { kind: 'add', tool: 'grep' })!,
    );
    // The edits stand under their own roles, so the chooser's position is not part of the store at all.
    expect(pending.roles['coding-agent']?.[TOOL_BOARD_EDIT_SCOPE]?.tools).toEqual(['read_file', 'terminal', 'fetch']);
    expect(pending.roles['architect']?.[TOOL_BOARD_EDIT_SCOPE]?.tools).toEqual(['read_file', 'grep']);
    expect(unsavedListEdits(pending, snapshotWith().roles).map((e) => e.persona)).toEqual(['coding-agent', 'architect']);
  });

  it('clause 8: taking a change back leaves the list the file states, and the payload then writes just that list', () => {
    const { saved } = form();
    const added = applyChange(saved, toolPressChange('coding-agent', ['read_file', 'terminal'], { kind: 'add', tool: 'fetch' })!);
    const takenBack = applyChange(added, takeBackToolChange('coding-agent', snapshotWith(), added, { kind: 'add', tool: 'fetch' })!);
    expect(unsavedListEdits(takenBack, snapshotWith().roles)).toEqual([]);
    expect(toolsWrittenBy(saved, takenBack, 'coding-agent')).toEqual(['read_file', 'terminal']);
  });

  it('a list that is again the file’s own is no edit: the form is clean and Save pins nothing', () => {
    const { saved } = form();
    const owner = snapshotWith().roles[0]!;
    const off = applyChange(saved, settleRoleLists(owner, toolPressChange('coding-agent', ['read_file', 'terminal'], { kind: 'remove', tool: 'read_file' })!));
    expect(isDirty(saved, off)).toBe(true);
    const on = applyChange(off, settleRoleLists(owner, toolPressChange('coding-agent', ['terminal'], { kind: 'add', tool: 'read_file' })!));
    expect(isDirty(saved, on)).toBe(false);
    expect(savePayload(saved, on).roles).toBeUndefined();
    // Another edit of the same role stays.
    const both = applyChange(applyChange(off, { kind: 'role', role: 'coding-agent', scope: 'workspace', model: 'gpt-4o' }), { kind: 'role', role: 'coding-agent', scope: 'workspace', tools: null });
    expect(both.roles['coding-agent']?.workspace).toEqual({ model: 'gpt-4o', unsetModel: false });
  });

  it('a second deposit at the same persona composes: the whole list is written, not the last addition', () => {
    const { saved } = form();
    const one = applyChange(saved, toolPressChange('coding-agent', ['read_file', 'terminal'], { kind: 'add', tool: 'fetch' })!);
    const two = applyChange(one, toolPressChange('coding-agent', ['read_file', 'terminal', 'fetch'], { kind: 'add', tool: 'grep' })!);
    expect(toolsWrittenBy(saved, two, 'coding-agent')).toEqual(['read_file', 'terminal', 'fetch', 'grep']);
  });
});
