import { describe, expect, it } from 'vitest';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { applyChange, clampForDisplay, dictationSaveProblem, effectiveSlot, isDirty, leaveAsConfigured, leaveAsConfiguredLabel, liveStateOf, pendingFrom, rebasePending, savePayload, storeEffectiveState, storeFieldUpdate, storePendingDiffs, storeResetScopeFields, storeSaveProblem } from './config-state.js';
import { DICTATION_CONFIG_DEFAULT, STORE_CONFIG_DEFAULT } from '@rotaris/contracts';

const snapshot: ConfigSnapshot = {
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
};

describe('the pending settings state (REQ-CONFIG-279..287, 335, 419, 425)', () => {
  it('starts clean by definition, and a setter re-selecting the current value cannot dirty it', () => {
    const saved = pendingFrom(snapshot);
    expect(isDirty(saved, saved)).toBe(false);
    const same = applyChange(saved, { kind: 'runtime', key: 'max_depth', value: 3 });
    expect(same).toBe(saved);
    expect(applyChange(saved, { kind: 'slotThinking', slot: 'small_model', value: 'auto' })).toBe(saved);
    expect(applyChange(saved, { kind: 'slot', slot: 'large_model', value: 'gpt-4o' })).toBe(saved);
  });
  it('dirty is a difference from the last saved values; discard is the saved values again (REQ-CONFIG-285)', () => {
    const saved = pendingFrom(snapshot);
    let pending = applyChange(saved, { kind: 'runtime', key: 'max_depth', value: 2 });
    expect(isDirty(saved, pending)).toBe(true);
    pending = applyChange(pending, { kind: 'runtime', key: 'max_depth', value: 3 });
    expect(isDirty(saved, pending)).toBe(false);
  });
  it('the save payload carries only what differs: a slot only when non-empty, a null companion, the touched runtime keys, role edits with their scope (REQ-CONFIG-256/259)', () => {
    const saved = pendingFrom(snapshot);
    let pending = applyChange(saved, { kind: 'slot', slot: 'large_model', value: 'gpt-4o-mini' });
    pending = applyChange(pending, { kind: 'slot', slot: 'medium_model', value: null });
    pending = applyChange(pending, { kind: 'slotThinking', slot: 'small_model', value: null });
    pending = applyChange(pending, { kind: 'runtime', key: 'permission_mode', value: 'autonomous' });
    pending = applyChange(pending, { kind: 'circuitBreaker', value: false });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'global', model: 'large_model' });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'global', unsetThinking: true });
    expect(savePayload(saved, pending)).toEqual({
      slots: { large_model: 'gpt-4o-mini' },
      slotThinking: { small_model: null },
      runtime: { permission_mode: 'autonomous' },
      circuitBreakerEnabled: false,
      roles: { tester: { global: { model: 'large_model', unsetThinking: true } } },
    });
  });
  it('the live state is the screen\'s current values, saved or not (ADR-0037 Tier B, REQ-CONFIG-262)', () => {
    const saved = pendingFrom(snapshot);
    const pending = applyChange(saved, { kind: 'runtime', key: 'keep_going', value: true });
    const live = liveStateOf(pending);
    expect(live.runtime?.['keep_going']).toBe(true);
    expect(live.slots).toEqual({ large_model: 'gpt-4o', small_model: 'gpt-4o-mini' });
    expect(live.delegationStrategy).toBe('orchestrator');
  });

  it('PD-CONFIG-007: a level the control now offers — `off` or `xhigh` — travels in the save payload and the live state', () => {
    const saved = pendingFrom(snapshot);
    const pending = applyChange(applyChange(saved, { kind: 'slotThinking', slot: 'large_model', value: 'xhigh' }), { kind: 'slotThinking', slot: 'small_model', value: 'off' });
    // The save payload carries them as the levels they are; the widened contract enum admits both (REQ-CONFIG-256).
    expect(savePayload(saved, pending).slotThinking).toEqual({ large_model: 'xhigh', small_model: 'off' });
  });
  it('REQ-CONFIG-446: a stored value outside the offered range shows clamped, the value itself untouched', () => {
    expect(clampForDisplay(99, 50, 95)).toBe(95);
    expect(clampForDisplay(3, 50, 95)).toBe(50);
    expect(pendingFrom({ ...snapshot, compressorThresholdPercentage: 99 }).compressorThresholdPercentage).toBe(99);
  });
});

/** PD-CONFIG-020 clauses 2 and 3: a slot's stand-in, and a workspace override the screen removes on Save. */
describe('PD-CONFIG-020: Remove override and the slot a stand-in gives', () => {
  type View = ConfigSnapshot['slots'][number];
  const view = (slot: View['slot'], value: string | null, origin: View['origin'], extra: Partial<View> = {}): View => ({ slot, value, origin, thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: null, ...extra });
  const models: ConfigSnapshot = {
    ...snapshot,
    slots: [
      view('large_model', 'gpt-4o', 'default', { thinking: 'low', thinkingOrigin: 'global' }),
      view('medium_model', 'gpt-4o-mini', 'default'),
      view('small_model', 'gpt-4o-mini', 'workspace', { afterRemoval: { value: 'gpt-4o', origin: 'default', follows: null, thinking: null, thinkingOrigin: 'default' } }),
      view('fallback_model', 'gpt-4o-mini', 'default', { follows: 'small_model' }),
      view('advisor_model', 'gpt-4o-mini', 'workspace', { thinking: 'high', thinkingOrigin: 'workspace', afterRemoval: { value: null, origin: 'default', follows: 'large_model', thinking: null, thinkingOrigin: 'default' } }),
      view('retrospective_model', 'gpt-4o', 'workspace', { thinking: 'low', thinkingOrigin: 'workspace', afterRemoval: { value: 'gpt-4o-mini', origin: 'global', follows: null, thinking: 'low', thinkingOrigin: 'workspace' } }),
    ],
  };

  it('removeSlot saves slots[k]=null and, for advisor, slotThinking null', () => {
    const saved = pendingFrom(models);
    const advisor = applyChange(saved, { kind: 'slotRemoval', slot: 'advisor_model', removed: true });
    expect(isDirty(saved, advisor)).toBe(true);
    expect(savePayload(saved, advisor)).toEqual({ slots: { advisor_model: null }, slotThinking: { advisor_model: null } });
    // Over a Global model the workspace level still applies after the removal, so only the model key goes (amendment 6).
    const retrospective = applyChange(saved, { kind: 'slotRemoval', slot: 'retrospective_model', removed: true });
    expect(savePayload(saved, retrospective)).toEqual({ slots: { retrospective_model: null } });
    // Only a workspace value is removed here: a default or a Global one is left as it is.
    expect(applyChange(saved, { kind: 'slotRemoval', slot: 'large_model', removed: true })).toBe(saved);
    expect(applyChange(saved, { kind: 'slotRemoval', slot: 'fallback_model', removed: true })).toBe(saved);
    // Undo takes the removal back and leaves the form clean.
    const undone = applyChange(advisor, { kind: 'slotRemoval', slot: 'advisor_model', removed: false });
    expect(isDirty(saved, undone)).toBe(false);
    expect(savePayload(saved, undone)).toEqual({});
  });

  it('a null pick saves nothing', () => {
    const saved = pendingFrom(models);
    const left = applyChange(saved, { kind: 'slot', slot: 'small_model', value: null });
    expect(savePayload(saved, left)).toEqual({});
    expect(left.removedSlots).toEqual([]);
  });

  it('Leave as configured names the model it leaves, never the pick still pending on the slot', () => {
    const saved = pendingFrom(models);
    expect(leaveAsConfiguredLabel('small_model', models, saved)).toBe('Leave as configured (gpt-4o-mini)');
    const picked = applyChange(saved, { kind: 'slot', slot: 'small_model', value: 'gpt-4o' });
    expect(leaveAsConfiguredLabel('small_model', models, picked)).toBe('Leave as configured (gpt-4o-mini)');
    // A slot nothing states follows Small, a pending pick on Small included; its own pick changes nothing about that.
    expect(leaveAsConfiguredLabel('fallback_model', models, picked)).toBe('Leave as configured (gpt-4o)');
    const own = applyChange(saved, { kind: 'slot', slot: 'fallback_model', value: 'gpt-4o' });
    expect(leaveAsConfiguredLabel('fallback_model', models, own)).toBe('Leave as configured (gpt-4o-mini)');
  });

  it('Leave as configured goes back to the stored value: a pending pick and a pending removal go, and the form is clean', () => {
    const saved = pendingFrom(models);
    const back = leaveAsConfigured('small_model', models);
    expect(back).toEqual({ kind: 'slotRevert', slot: 'small_model', value: 'gpt-4o-mini', thinking: null });
    // On the stored value it changes nothing.
    expect(applyChange(saved, back)).toBe(saved);
    // Over a pending pick: clean, nothing saved, and the live state names the stored model.
    const left = applyChange(applyChange(saved, { kind: 'slot', slot: 'small_model', value: 'gpt-4o' }), back);
    expect(isDirty(saved, left)).toBe(false);
    expect(savePayload(saved, left)).toEqual({});
    expect(liveStateOf(left).slots?.small_model).toBe('gpt-4o-mini');
    // Over a pending removal: the removal goes, so Undo afterwards has nothing to take back.
    const kept = applyChange(applyChange(saved, { kind: 'slotRemoval', slot: 'small_model', removed: true }), back);
    expect(kept.removedSlots).toEqual([]);
    expect(isDirty(saved, kept)).toBe(false);
    expect(liveStateOf(kept).slots?.small_model).toBe('gpt-4o-mini');
    expect(applyChange(kept, { kind: 'slotRemoval', slot: 'small_model', removed: false })).toBe(kept);
    // A level a pick cleared (REQ-CONFIG-334) comes back with the stored model.
    const cleared = applyChange(saved, { kind: 'slot', slot: 'large_model', value: 'gpt-4o-mini', clears: 'low' });
    expect(cleared.slotThinking.large_model).toBeNull();
    const restored = applyChange(cleared, leaveAsConfigured('large_model', models));
    expect(restored.slotThinking.large_model).toBe('low');
    expect(restored.clearedThinking.large_model).toBeUndefined();
    expect(isDirty(saved, restored)).toBe(false);
  });

  it('liveStateOf omits removals', () => {
    const saved = pendingFrom(models);
    // A pick made before the removal goes with it, so a run started before Save reads the saved override.
    const removed = applyChange(applyChange(saved, { kind: 'slot', slot: 'small_model', value: 'gpt-4o' }), { kind: 'slotRemoval', slot: 'small_model', removed: true });
    expect(liveStateOf(removed)).toEqual(liveStateOf(saved));
    expect(savePayload(saved, removed)).toEqual({ slots: { small_model: null } });
    // A pick made after it replaces the removal.
    const picked = applyChange(removed, { kind: 'slot', slot: 'small_model', value: 'gpt-4o' });
    expect(picked.removedSlots).toEqual([]);
    expect(savePayload(saved, picked)).toEqual({ slots: { small_model: 'gpt-4o' } });
  });

  it('rebase drops a removal whose origin changed', () => {
    const saved = pendingFrom(models);
    const removed = applyChange(saved, { kind: 'slotRemoval', slot: 'small_model', removed: true });
    const still = pendingFrom(models);
    expect(rebasePending(saved, removed, still).removedSlots).toEqual(['small_model']);
    const moved = pendingFrom({ ...models, slots: models.slots.map((s) => (s.slot === 'small_model' ? { ...s, origin: 'global' as const, afterRemoval: null } : s)) });
    const rebased = rebasePending(saved, removed, moved);
    expect(rebased.removedSlots).toEqual([]);
    expect(isDirty(moved, rebased)).toBe(false);
  });

  it('effectiveSlot of fallback follows a pending small pick', () => {
    const saved = pendingFrom(models);
    expect(effectiveSlot('fallback_model', models, saved)).toEqual({ model: 'gpt-4o-mini', thinking: null, follows: 'small_model', origin: 'default' });
    const picked = applyChange(saved, { kind: 'slot', slot: 'small_model', value: 'gpt-4o' });
    expect(effectiveSlot('fallback_model', models, picked)).toEqual({ model: 'gpt-4o', thinking: null, follows: 'small_model', origin: 'default' });
    expect(effectiveSlot('small_model', models, picked)).toEqual({ model: 'gpt-4o', thinking: null, follows: null, origin: 'workspace' });
    // A removed slot reads what applies after Save: the advisor then follows Large, its level included.
    const removed = applyChange(saved, { kind: 'slotRemoval', slot: 'advisor_model', removed: true });
    expect(effectiveSlot('advisor_model', models, removed)).toEqual({ model: 'gpt-4o', thinking: 'low', follows: 'large_model', origin: 'default' });
    expect(effectiveSlot('advisor_model', models, saved)).toEqual({ model: 'gpt-4o-mini', thinking: 'high', follows: null, origin: 'workspace' });
    // Removing Small moves Fallback with it.
    expect(effectiveSlot('fallback_model', models, applyChange(saved, { kind: 'slotRemoval', slot: 'small_model', removed: true }))).toMatchObject({ model: 'gpt-4o', follows: 'small_model' });
  });
});

describe('REQ-CONFIG-419/423: a reload from elsewhere keeps only what the user changed', () => {
  it('rebases field by field: an untouched slot takes the file’s new value, a touched one stays, a touched runtime key stays', async () => {
    const { rebasePending, pendingFrom, applyChange } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    const pending = applyChange(applyChange(saved, { kind: 'slot', slot: 'small_model', value: 'mine' }), { kind: 'runtime', key: 'max_depth', value: 9 });
    const fresh = { ...saved, slots: { ...saved.slots, large_model: 'discovered/large', small_model: 'discovered/small' }, runtime: { ...saved.runtime, max_depth: 4, max_iterations: 77 } };
    const rebased = rebasePending(saved, pending, fresh);
    expect(rebased.slots.large_model).toBe('discovered/large');
    expect(rebased.slots.small_model).toBe('mine');
    expect(rebased.runtime.max_depth).toBe(9);
    expect(rebased.runtime.max_iterations).toBe(77);
    expect(rebasePending(saved, saved, fresh)).toEqual(fresh);
  });
  it('a reload with no edit leaves the form clean, whatever order the rebuilt state holds its keys in (defect note a-sign-in-reload-marks-settings-unsaved-though-nothing-was-edited.md)', async () => {
    const { rebasePending, pendingFrom, applyChange, isDirty } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    // The sign-in's reload: the file gains a discovered model; the user edited nothing.
    const fresh = pendingFrom({ ...snapshot, slots: [...snapshot.slots, { slot: 'medium_model', value: 'katalyst/m', origin: 'workspace', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: { value: 'gpt-4o-mini', origin: 'default', follows: null, thinking: null, thinkingOrigin: 'default' } }] });
    expect(isDirty(fresh, rebasePending(saved, saved, fresh))).toBe(false);
    // An identical reload is clean too.
    expect(isDirty(saved, rebasePending(saved, saved, pendingFrom(snapshot)))).toBe(false);
    // A real edit stays dirty across the reload, and an edit undone after it is clean again.
    const edited = applyChange(saved, { kind: 'runtime', key: 'max_depth', value: 9 });
    const rebased = rebasePending(saved, edited, fresh);
    expect(isDirty(fresh, rebased)).toBe(true);
    expect(isDirty(fresh, applyChange(rebased, { kind: 'runtime', key: 'max_depth', value: 3 }))).toBe(false);
  });
  it('a list the user edited and put back counts as untouched, so a reload gives it the file’s new value', async () => {
    const { rebasePending, pendingFrom, applyChange } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    const putBack = applyChange(applyChange(saved, { kind: 'runtime', key: 'sandbox_writable_roots', value: ['C:/x'] }), { kind: 'runtime', key: 'sandbox_writable_roots', value: [] });
    const fresh = { ...saved, runtime: { ...saved.runtime, sandbox_writable_roots: ['C:/from-file'] } };
    expect(rebasePending(saved, putBack, fresh).runtime.sandbox_writable_roots).toEqual(['C:/from-file']);
  });
  it('REQ-CONFIG-423: a permission mode written elsewhere wins over an unsaved selection, and only that field (defect note a-permission-mode-written-elsewhere-loses-to-an-unsaved-settings-selection.md)', async () => {
    const { rebasePending, pendingFrom, applyChange, isDirty } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    // The user picked `plan` here and has not saved; meanwhile the composer wrote `autonomous`, and another key moved too.
    const pending = applyChange(applyChange(saved, { kind: 'runtime', key: 'permission_mode', value: 'plan' }), { kind: 'runtime', key: 'max_depth', value: 9 });
    const fresh = pendingFrom({ ...snapshot, runtime: { ...snapshot.runtime, permission_mode: 'autonomous', max_depth: 4 } });
    const rebased = rebasePending(saved, pending, fresh);
    expect(rebased.runtime.permission_mode).toBe('autonomous');
    // REQ-CONFIG-420: every other edit in progress survives the refresh.
    expect(rebased.runtime.max_depth).toBe(9);
    // The displaced selection is no edit any more: with nothing else pending the form is clean.
    expect(isDirty(fresh, rebasePending(saved, applyChange(saved, { kind: 'runtime', key: 'permission_mode', value: 'plan' }), fresh))).toBe(false);
  });
  it('two reloads adopted back to back leave the form clean and on the second file values (defect note two-quick-configuration-reloads-mark-settings-unsaved.md)', async () => {
    const { adoptSnapshot, applyChange, pendingFrom, isDirty, rebasePending } = await import('./config-state.js');
    const opened = adoptSnapshot(null, pendingFrom(snapshot), false);
    // Two writes from elsewhere: the breaker off, then on again — announced so close together that both are adopted before
    // the screen renders. Each adoption is rebased against the saved half the previous one left.
    const first = pendingFrom({ ...snapshot, circuitBreakerEnabled: false });
    const second = pendingFrom(snapshot);
    const after = adoptSnapshot(adoptSnapshot(opened, first, true), second, true);
    expect(after.pending.circuitBreakerEnabled).toBe(true);
    expect(isDirty(after.saved, after.pending)).toBe(false);
    // Rebased against the values from before the first — what the hook did — the first's `off` reads as an edit.
    expect(isDirty(second, rebasePending(opened.saved, adoptSnapshot(opened, first, true).pending, second))).toBe(true);
    // A real edit made before the pair survives both and stays dirty.
    const edited = { saved: opened.saved, pending: applyChange(opened.pending, { kind: 'runtime', key: 'max_depth', value: 9 }) };
    const kept = adoptSnapshot(adoptSnapshot(edited, first, true), second, true);
    expect(kept.pending.runtime.max_depth).toBe(9);
    expect(kept.pending.circuitBreakerEnabled).toBe(true);
    expect(isDirty(kept.saved, kept.pending)).toBe(true);
    // A read or a save repopulates both halves, clean.
    expect(isDirty(adoptSnapshot(kept, second, false).saved, adoptSnapshot(kept, second, false).pending)).toBe(false);
  });
  it('REQ-CONFIG-420: a reload that did not change the permission mode keeps the unsaved selection', async () => {
    const { rebasePending, pendingFrom, applyChange, isDirty } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    const pending = applyChange(saved, { kind: 'runtime', key: 'permission_mode', value: 'plan' });
    // A sign-in's reload: the file gains a model; its permission mode is the one Settings last saved.
    const fresh = pendingFrom({ ...snapshot, slots: [...snapshot.slots, { slot: 'medium_model', value: 'katalyst/m', origin: 'workspace', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: { value: 'gpt-4o-mini', origin: 'default', follows: null, thinking: null, thinkingOrigin: 'default' } }] });
    const rebased = rebasePending(saved, pending, fresh);
    expect(rebased.runtime.permission_mode).toBe('plan');
    expect(isDirty(fresh, rebased)).toBe(true);
  });
  it('equal values are clean whatever their key order, at every depth; a different value is dirty', async () => {
    const { pendingFrom, isDirty } = await import('./config-state.js');
    const saved = pendingFrom({ ...snapshot, skills: { enabled: true, overrides: { a: 'auto', b: 'manual' } as never, invocation_overrides: {} } });
    const reordered = { ...saved, skills: { invocationOverrides: {}, overrides: { b: saved.skills.overrides['b']!, a: saved.skills.overrides['a']! }, enabled: true }, runtime: Object.fromEntries(Object.entries(saved.runtime).reverse()) as unknown as typeof saved.runtime };
    expect(isDirty(saved, reordered)).toBe(false);
    expect(isDirty(saved, { ...reordered, skills: { ...reordered.skills, overrides: { a: saved.skills.overrides['a']! } } })).toBe(true);
    expect(isDirty(saved, { ...saved, runtime: { ...saved.runtime, sandbox_writable_roots: ['x'] } })).toBe(true);
    // An array's order is a value: a reordered list is an edit.
    const two = { ...saved, runtime: { ...saved.runtime, network_allowed_hosts: ['a', 'b'] } };
    expect(isDirty(two, { ...two, runtime: { ...two.runtime, network_allowed_hosts: ['b', 'a'] } })).toBe(true);
  });
});

describe('REQ-CONFIG-472 — the Display category in the pending state', () => {
  it('REQ-CONFIG-419: repopulating a control from the stored value changes nothing and cannot dirty the form', async () => {
    const { applyChange, isDirty, pendingFrom } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    expect(applyChange(saved, { kind: 'display', key: 'tool_result_lines', value: 10 })).toBe(saved);
    expect(applyChange(saved, { kind: 'display', key: 'show_tool_inputs', value: true })).toBe(saved);
    const moved = applyChange(saved, { kind: 'display', key: 'tool_result_lines', value: null });
    expect(moved).not.toBe(saved);
    expect(isDirty(saved, moved)).toBe(true);
    // The other three are untouched by a change to one.
    expect(moved.display.show_tool_results).toBe(saved.display.show_tool_results);
  });

  it('REQ-CONFIG-256/172: a save writes only what moved, under the file’s key names, unlimited as 0', async () => {
    const { applyChange, pendingFrom, savePayload } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    expect(savePayload(saved, saved).display).toBeUndefined();
    const unlimited = applyChange(saved, { kind: 'display', key: 'tool_result_lines', value: null });
    expect(savePayload(saved, unlimited).display).toEqual({ tool_result_max_lines: 0 });
    const both = applyChange(applyChange(saved, { kind: 'display', key: 'tool_input_lines', value: 20 }), { kind: 'display', key: 'show_tool_results', value: false });
    expect(savePayload(saved, both).display).toEqual({ show_tool_results: false, tool_input_max_lines: 20 });
  });

  it('REQ-CONFIG-419/423: a reload rebases the four fields one by one', async () => {
    const { applyChange, pendingFrom, rebasePending } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    const pending = applyChange(saved, { kind: 'display', key: 'tool_input_lines', value: 50 });
    const fresh = { ...saved, display: { ...saved.display, tool_input_lines: 5, tool_result_lines: 20 } };
    const rebased = rebasePending(saved, pending, fresh);
    expect(rebased.display.tool_input_lines).toBe(50);
    expect(rebased.display.tool_result_lines).toBe(20);
  });

  it('PD-WORKSPACE-002: a per-file switch marks dirty, and the save writes it sparsely', async () => {
    const { applyChange, isDirty, pendingFrom, savePayload } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    expect(isDirty(saved, saved)).toBe(false);
    expect(savePayload(saved, saved).instructions).toBeUndefined();
    const off = applyChange(saved, { kind: 'instructionToggle', id: 'workspace:AGENTS.md', value: 'off' });
    expect(isDirty(saved, off)).toBe(true);
    // Off differs from the implicit baseline: the deviation is persisted.
    expect(savePayload(saved, off).instructions).toEqual({ overrides: { 'workspace:AGENTS.md': 'off' } });
    const layered = { ...snapshot, instructionsPolicy: { overrides: { 'global:CLAUDE.md': 'off' as const } } };
    const savedLayered = pendingFrom(layered);
    const back = applyChange(savedLayered, { kind: 'instructionToggle', id: 'global:CLAUDE.md', value: 'on' });
    // A lower layer states a policy: the baseline is written explicitly so the merge produces it.
    expect(savePayload(savedLayered, back).instructions).toEqual({ overrides: { 'global:CLAUDE.md': 'on' } });
    const reselected = applyChange(off, { kind: 'instructionToggle', id: 'workspace:AGENTS.md', value: 'on' });
    // Back to the baseline with no lower-layer policy: the key is removed.
    expect(savePayload(saved, reselected).instructions).toEqual({ overrides: { 'workspace:AGENTS.md': null } });
  });
});

describe('REQ-CONFIG-341 with PD-CONFIG-011 revision 2 §2 — a persona field reads its pending removal', () => {
  // The note's workspace: `agents.yaml` sets only `personas.tester.model: large_model`.
  const tester = { ...snapshot.roles[0]!, rawModel: 'large_model', modelOrigin: 'workspace' as const, inherited: false };

  it('draws the read-back origin, with Remove override only at the edited scope, while nothing is pending', async () => {
    const { pendingFrom, scopeCellOf } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    expect(scopeCellOf(tester, saved, 'workspace')).toMatchObject({ model: { origin: 'workspace', offerRemove: true, atScope: 'large_model' }, reasoning: { origin: 'default', offerRemove: false } });
    expect(scopeCellOf(tester, saved, 'global')).toMatchObject({ model: { origin: 'workspace', offerRemove: false, atScope: undefined }, reasoning: { origin: 'default', offerRemove: false } });
  });

  it('Remove override pressed: the field keeps the origin it removes and offers no second removal; Discard (the saved state) offers it again', async () => {
    const { applyChange, pendingFrom, scopeCellOf } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    const unset = applyChange(saved, { kind: 'role', role: 'tester', scope: 'workspace', unsetModel: true });
    expect(scopeCellOf(tester, unset, 'workspace')).toMatchObject({ model: { origin: 'workspace', offerRemove: false, pending: { workspace: null }, atScope: null }, reasoning: { origin: 'default', offerRemove: false } });
    // Switching the edit scope is a view selection: the pending removal stands at the workspace.
    expect(scopeCellOf(tester, unset, 'global').model).toMatchObject({ origin: 'workspace', offerRemove: false, pending: { workspace: null } });
    expect(scopeCellOf(tester, saved, 'workspace').model).toMatchObject({ origin: 'workspace', offerRemove: true, pending: {} });
  });

  it('reads each field on its own: a pending reasoning removal leaves the model removable', async () => {
    const { applyChange, pendingFrom, scopeCellOf } = await import('./config-state.js');
    const both = { ...tester, rawThinking: 'high', thinkingOrigin: 'workspace' as const };
    const unset = applyChange(pendingFrom(snapshot), { kind: 'role', role: 'tester', scope: 'workspace', unsetThinking: true });
    expect(scopeCellOf(both, unset, 'workspace')).toMatchObject({ model: { origin: 'workspace', offerRemove: true }, reasoning: { origin: 'workspace', offerRemove: false, atScope: null } });
  });

  it('a value picked after the removal withdraws it: the field holds the pick', async () => {
    const { applyChange, pendingFrom, scopeCellOf } = await import('./config-state.js');
    let pending = applyChange(pendingFrom(snapshot), { kind: 'role', role: 'tester', scope: 'workspace', unsetModel: true });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'workspace', model: 'small_model' });
    expect(scopeCellOf(tester, pending, 'workspace').model).toMatchObject({ origin: 'workspace', pending: { workspace: 'small_model' }, atScope: 'small_model' });
  });
});

describe('REQ-CONFIG-341 — Remove override is named by its field and its persona', () => {
  it('names the model\'s and the reasoning\'s removal apart, and each persona apart', async () => {
    const { pendingFrom, scopeCellOf } = await import('./config-state.js');
    const saved = pendingFrom(snapshot);
    const tester = { ...snapshot.roles[0]!, rawModel: 'large_model', modelOrigin: 'workspace' as const, rawThinking: 'high', thinkingOrigin: 'workspace' as const };
    const cell = scopeCellOf(tester, saved, 'workspace');
    expect(cell.model).toMatchObject({ offerRemove: true, removeLabel: 'Remove override: model of tester' });
    expect(cell.reasoning).toMatchObject({ offerRemove: true, removeLabel: 'Remove override: reasoning of tester' });
    expect(scopeCellOf({ ...tester, role: 'planner' }, saved, 'workspace').model.removeLabel).toBe('Remove override: model of planner');
  });
});

/**
 * Defect note `a-roles-pending-edits-at-two-scopes-save-at-the-last-scope-only.md`. REQ-CONFIG-259: "Role edits carry a
 * per-field scope"; REQ-CONFIG-341: Unset "records a pending unset of (role, field, scope)". The pending entry held ONE
 * scope per role, and every change to the role overwrote it, so a model unset at Workspace followed by a reasoning
 * unset at Global saved both at Global: the global layer was asked to unset a model it did not hold, and the workspace
 * override the user cleared stayed in place. One scope per field (the first repair) still let a second edit of the same
 * field at the other scope drop the first: the pending edits are now held per (role, scope), each field within.
 */
describe('REQ-CONFIG-259/341 — each field of a role\'s pending edit keeps the scope it was made at', () => {
  it('a model Unset at Workspace and then a reasoning Unset at Global save each at its own scope', () => {
    const saved = pendingFrom(snapshot);
    let pending = applyChange(saved, { kind: 'role', role: 'tester', scope: 'workspace', unsetModel: true });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'global', unsetThinking: true });
    expect(savePayload(saved, pending).roles).toEqual({ tester: { workspace: { unsetModel: true }, global: { unsetThinking: true } } });
  });
  it('a model picked at Workspace survives a reasoning level picked at Global', () => {
    const saved = pendingFrom(snapshot);
    let pending = applyChange(saved, { kind: 'role', role: 'tester', scope: 'workspace', model: 'gpt-4o' });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'global', thinking: 'high' });
    expect(savePayload(saved, pending).roles).toEqual({ tester: { workspace: { model: 'gpt-4o' }, global: { thinking: 'high' } } });
  });
  it('REQ-MONITOR-149: a model Unset at Workspace survives a model picked at Global, and both reach the save', () => {
    const saved = pendingFrom(snapshot);
    let pending = applyChange(saved, { kind: 'role', role: 'tester', scope: 'workspace', unsetModel: true });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'global', model: 'gpt-4o-mini' });
    expect(savePayload(saved, pending).roles).toEqual({ tester: { workspace: { unsetModel: true }, global: { model: 'gpt-4o-mini' } } });
  });
  it('a later edit of the same field at the SAME scope replaces it there; the other scope keeps its own', () => {
    const saved = pendingFrom(snapshot);
    let pending = applyChange(saved, { kind: 'role', role: 'tester', scope: 'workspace', thinking: 'low' });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'global', model: 'gpt-4o' });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'workspace', unsetModel: true });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'global', model: 'gpt-4o-mini' });
    expect(savePayload(saved, pending).roles).toEqual({ tester: { workspace: { unsetModel: true, thinking: 'low' }, global: { model: 'gpt-4o-mini' } } });
  });
});

describe('PD-CONFIG-016 — the Delegation matrix\'s two lists travel with the role edit that carries them', () => {
  it('a promotion sends the role\'s whole declaration, and a cell press sends the whole target list', () => {
    const saved = pendingFrom(snapshot);
    let pending = applyChange(saved, { kind: 'role', role: 'tester', scope: 'workspace', tools: ['read_file', 'delegate'] });
    pending = applyChange(pending, { kind: 'role', role: 'tester', scope: 'workspace', delegatesTo: ['codebase-analyst'] });
    expect(savePayload(saved, pending).roles).toEqual({ tester: { workspace: { tools: ['read_file', 'delegate'], delegatesTo: ['codebase-analyst'] } } });
  });
  it('a screen the user has not touched sends no role edit, and a repopulated form holds none', () => {
    const saved = pendingFrom(snapshot);
    expect(savePayload(saved, saved).roles).toBeUndefined();
    // Discard restores the saved pending state, which holds no role edits at all — the matrix then draws the file again.
    expect(pendingFrom(snapshot).roles).toEqual({});
  });
});

describe('OQ-457 — the dictation keys on the screen', () => {
  const off = pendingFrom(snapshot);
  it('dirties on a change, is equal-guarded, and saves only what changed', () => {
    expect(applyChange(off, { kind: 'dictation', key: 'backend', value: 'off' })).toBe(off);
    const local = applyChange(off, { kind: 'dictation', key: 'backend', value: 'local' });
    expect(isDirty(off, local)).toBe(true);
    expect(savePayload(off, local).dictation).toEqual({ backend: 'local' });
  });
  it('sends null for an emptied optional key, which the writer reads as a removal', () => {
    const saved = applyChange(off, { kind: 'dictation', key: 'language', value: 'de' });
    expect(savePayload(saved, applyChange(saved, { kind: 'dictation', key: 'language', value: null })).dictation).toEqual({ language: null });
  });
  it('rebases per key: a pending change stands, and any other takes the reloaded value', () => {
    const pending = applyChange(off, { kind: 'dictation', key: 'backend', value: 'local' });
    const fresh = pendingFrom({ ...snapshot, dictation: { ...snapshot.dictation, language: 'en' } });
    expect(rebasePending(off, pending, fresh).dictation).toEqual({ ...snapshot.dictation, backend: 'local', language: 'en' });
  });
  it('names the field Save refuses, before anything is sent (PD-CONFIG-005)', () => {
    expect(dictationSaveProblem(off)).toBeNull();
    expect(dictationSaveProblem(applyChange(off, { kind: 'dictation', key: 'local_model', value: '' }))).toBe('Dictation local model name must be a bare model name, with no path.');
    expect(dictationSaveProblem(applyChange(off, { kind: 'dictation', key: 'base_url', value: 'ftp://x' }))).toBe('Dictation base URL must be an http or https URL.');
  });
  it('PD-ORCH-018 clause 9: a review setting is pending until Save, saved sparsely under the file\'s key names, and survives a reload beside another key\'s edit', () => {
    const first = pendingFrom(snapshot);
    expect(first.circuitBreakerReview).toEqual(snapshot.circuitBreakerReview);
    const raised = applyChange(first, { kind: 'circuitBreakerReview', key: 'max_redirects', value: 9 });
    expect(savePayload(first, raised).circuitBreakerReview).toEqual({ max_redirects: 9 });
    const edited = applyChange(applyChange(first, { kind: 'circuitBreakerReview', key: 'review_mode', value: 'periodic' }), { kind: 'circuitBreakerReview', key: 'review_interval_tool_calls', value: 5 });
    expect(applyChange(edited, { kind: 'circuitBreakerReview', key: 'review_mode', value: 'periodic' })).toBe(edited);
    expect(savePayload(first, edited).circuitBreakerReview).toEqual({ review_mode: 'periodic', review_interval_tool_calls: 5 });
    expect(savePayload(first, first).circuitBreakerReview).toBeUndefined();
    // A reload that moved another key keeps the person's edit and takes the file's new value for the key they left alone.
    const fresh = pendingFrom({ ...snapshot, circuitBreakerReview: { ...snapshot.circuitBreakerReview, escalation: 'abort' } });
    const moved = rebasePending(first, edited, fresh);
    expect(moved.circuitBreakerReview).toMatchObject({ review_mode: 'periodic', review_interval_tool_calls: 5, escalation: 'abort' });
  });

});


describe('PD-CONFIG-015 — per-role permission posture in the pending state', () => {
  it('is equality-guarded, clears dirty when toggled back, and saves sparsely into workspace roles (REQ-CONFIG-053, REQ-CONFIG-256)', () => {
    const saved = pendingFrom(snapshot);
    expect(applyChange(saved, { kind: 'rolePermission', role: 'tester', permissionMode: null })).toBe(saved);
    expect(applyChange(saved, { kind: 'rolePermission', role: 'tester', readOnly: false })).toBe(saved);

    let pending = applyChange(saved, { kind: 'rolePermission', role: 'tester', permissionMode: 'restricted', readOnly: true, canPublishArtifacts: true });
    expect(isDirty(saved, pending)).toBe(true);
    expect(savePayload(saved, pending).roles).toEqual({
      tester: { workspace: { permissionMode: 'restricted', readOnly: true, canPublishArtifacts: true } },
    });

    pending = applyChange(pending, { kind: 'rolePermission', role: 'tester', permissionMode: null, readOnly: false, canPublishArtifacts: false });
    expect(isDirty(saved, pending)).toBe(false);
    expect(savePayload(saved, pending).roles).toBeUndefined();
  });

  it('clears a workspace override with unset* and clears a global override/fallback with explicit null/false (REQ-CONFIG-053)', () => {
    const wsRole = { ...snapshot.roles[0]!, permissionMode: 'autonomous' as const, permissionModeOrigin: 'workspace' as const, readOnly: true, readOnlyOrigin: 'workspace' as const };
    const wsSaved = pendingFrom({ ...snapshot, roles: [wsRole] });
    const wsCleared = applyChange(wsSaved, { kind: 'rolePermission', role: 'tester', permissionMode: null, readOnly: false });
    expect(savePayload(wsSaved, wsCleared).roles).toEqual({
      tester: { workspace: { unsetPermissionMode: true, unsetReadOnly: true } },
    });

    const globalFallback = { ...snapshot.roles[0]!, permissionMode: 'restricted' as const, permissionModeOrigin: 'global' as const, permissionModeFallback: 'turbo', readOnly: true, readOnlyOrigin: 'global' as const };
    const gSaved = pendingFrom({ ...snapshot, roles: [globalFallback] });
    const gReset = applyChange(gSaved, { kind: 'rolePermission', role: 'tester', clearFallback: true, readOnly: false });
    expect(gReset.rolePermissions['tester']?.permissionModeFallback).toBeNull();
    expect(savePayload(gSaved, gReset).roles).toEqual({
      tester: { workspace: { permissionMode: null, readOnly: false } },
    });

    // Confirming `restricted` explicitly over a fallback marks dirty and writes `restricted`.
    const gConfirmed = applyChange(gSaved, { kind: 'rolePermission', role: 'tester', permissionMode: 'restricted' });
    expect(isDirty(gSaved, gConfirmed)).toBe(true);
    expect(savePayload(gSaved, gConfirmed).roles).toEqual({
      tester: { workspace: { permissionMode: 'restricted' } },
    });
  });

  it('merges role permission edits with PersonasSettings role edits on the same role and rebases per field', () => {
    const saved = pendingFrom(snapshot);
    let pending = applyChange(saved, { kind: 'role', role: 'tester', scope: 'workspace', model: 'large_model' });
    pending = applyChange(pending, { kind: 'rolePermission', role: 'tester', permissionMode: 'ask', readOnly: true });
    expect(savePayload(saved, pending).roles).toEqual({
      tester: { workspace: { model: 'large_model', permissionMode: 'ask', readOnly: true } },
    });

    const fresh = pendingFrom({
      ...snapshot,
      roles: [{ ...snapshot.roles[0]!, canPublishArtifacts: true, canPublishArtifactsOrigin: 'workspace' }],
    });
    const rebased = rebasePending(saved, pending, fresh);
    expect(rebased.rolePermissions['tester']).toMatchObject({
      permissionMode: 'ask',
      readOnly: true,
      canPublishArtifacts: true,
    });
  });

  it('clears runtime permission_mode fallback when choosing any preset, including confirming restricted', () => {
    const fallbackSnap: ConfigSnapshot = {
      ...snapshot,
      runtime: { ...snapshot.runtime, permission_mode: 'restricted', permissionModeFallback: 'yolo' },
    };
    const saved = pendingFrom(fallbackSnap);
    expect(saved.runtimePermissionModeFallback).toBe('yolo');
    const confirmed = applyChange(saved, { kind: 'runtime', key: 'permission_mode', value: 'restricted' });
    expect(confirmed.runtimePermissionModeFallback).toBeNull();
    expect(isDirty(saved, confirmed)).toBe(true);
    expect(savePayload(saved, confirmed).runtime).toEqual({ permission_mode: 'restricted' });
  });
});

describe('PD-CONFIG-015 revision 2 §3 — Remove override of a role\'s permission field', () => {
  // The workspace states `read_only: false` over a global `true`, and pins the mode; the global file states publishing.
  const role = { ...snapshot.roles[0]!, permissionMode: 'autonomous' as const, permissionModeOrigin: 'workspace' as const, readOnly: false, readOnlyOrigin: 'workspace' as const, canPublishArtifacts: true, canPublishArtifactsOrigin: 'global' as const };
  const layered: ConfigSnapshot = { ...snapshot, roles: [role] };

  it('a removal is an explicit pending state that Save sends as the unset, even for a workspace false', () => {
    const saved = pendingFrom(layered);
    const removed = applyChange(applyChange(saved, { kind: 'rolePermissionRemoval', role: 'tester', field: 'readOnly', removed: true }), { kind: 'rolePermissionRemoval', role: 'tester', field: 'permissionMode', removed: true });
    expect(removed.rolePermissions['tester']?.removed).toEqual(['readOnly', 'permissionMode']);
    expect(isDirty(saved, removed)).toBe(true);
    expect(savePayload(saved, removed).roles).toEqual({ tester: { workspace: { unsetReadOnly: true, unsetPermissionMode: true } } });
  });

  it('Undo takes the removal back and leaves the form clean', () => {
    const saved = pendingFrom(layered);
    const removed = applyChange(saved, { kind: 'rolePermissionRemoval', role: 'tester', field: 'readOnly', removed: true });
    const undone = applyChange(removed, { kind: 'rolePermissionRemoval', role: 'tester', field: 'readOnly', removed: false });
    expect(isDirty(saved, undone)).toBe(false);
    expect(savePayload(saved, undone).roles).toBeUndefined();
  });

  it('only a workspace value is removed', () => {
    const saved = pendingFrom(layered);
    expect(applyChange(saved, { kind: 'rolePermissionRemoval', role: 'tester', field: 'canPublishArtifacts', removed: true })).toBe(saved);
  });

  it('an edit of the removed field replaces the removal', () => {
    const saved = pendingFrom(layered);
    const removed = applyChange(saved, { kind: 'rolePermissionRemoval', role: 'tester', field: 'permissionMode', removed: true });
    const picked = applyChange(removed, { kind: 'rolePermission', role: 'tester', permissionMode: 'ask' });
    expect(picked.rolePermissions['tester']?.removed).toBeUndefined();
    expect(savePayload(saved, picked).roles).toEqual({ tester: { workspace: { permissionMode: 'ask' } } });
  });

  it('a rebase keeps a removal while the workspace still states the field, and drops it once it does not', () => {
    const saved = pendingFrom(layered);
    const removed = applyChange(saved, { kind: 'rolePermissionRemoval', role: 'tester', field: 'readOnly', removed: true });
    const unrelated = pendingFrom({ ...layered, runtime: { ...layered.runtime, max_depth: 4 } });
    expect(rebasePending(saved, removed, unrelated).rolePermissions['tester']?.removed).toEqual(['readOnly']);
    const gone = pendingFrom({ ...layered, roles: [{ ...role, readOnly: true, readOnlyOrigin: 'global' }] });
    const rebased = rebasePending(saved, removed, gone);
    expect(rebased.rolePermissions['tester']?.removed).toBeUndefined();
    expect(isDirty(gone, rebased)).toBe(false);
  });
});
describe('PD-SESSION-006 — session store per-scope pending edits', () => {
  const layeredSnapshot: ConfigSnapshot = {
    ...snapshot,
    storeConfig: {
      resolved: {
        ...STORE_CONFIG_DEFAULT,
        checkpointsMaxPerSession: 48,
        sessionLogLevel: 'DEBUG',
      },
      workspace: { checkpointsMaxPerSession: 48 },
      global: { sessionLogLevel: 'DEBUG' },
    },
  };

  it('tracks workspace and global overrides, unsets when returning to inherited/default, and clears dirty when reverted to disk', () => {
    const saved = pendingFrom(layeredSnapshot);
    expect(savePayload(saved, saved).store).toBeUndefined();

    // Workspace override returning to built-in default (50) produces an explicit unset instead of writing 50.
    const unsetMax = storeFieldUpdate(layeredSnapshot, saved, 'workspace', 'checkpointsMaxPerSession', 50);
    expect(unsetMax).toEqual({ unsetCheckpointsMaxPerSession: true });
    let pending = applyChange(saved, { kind: 'store', scope: 'workspace', fields: unsetMax });
    expect(isDirty(saved, pending)).toBe(true);
    expect(storeEffectiveState(layeredSnapshot, pending).origins.checkpointsMaxPerSession).toBe('default');

    // Reverting workspace back to its on-disk value (48) clears the edit cleanly.
    const reverted = storeFieldUpdate(layeredSnapshot, pending, 'workspace', 'checkpointsMaxPerSession', 48);
    expect(reverted).toEqual({});
    pending = applyChange(pending, { kind: 'store', scope: 'workspace', fields: reverted });
    expect(isDirty(saved, pending)).toBe(false);

    // Editing both workspace and global carries both branches in savePayload.store.
    const wsSubpath = storeFieldUpdate(layeredSnapshot, pending, 'workspace', 'worktreeStorageSubpath', 'trees');
    pending = applyChange(pending, { kind: 'store', scope: 'workspace', fields: wsSubpath });
    const glEvents = storeFieldUpdate(layeredSnapshot, pending, 'global', 'eventRetentionPerSession', 50000);
    pending = applyChange(pending, { kind: 'store', scope: 'global', fields: glEvents });
    expect(savePayload(saved, pending).store).toEqual({
      workspace: { worktreeStorageSubpath: 'trees' },
      global: { eventRetentionPerSession: 50000 },
    });
    expect(storePendingDiffs(layeredSnapshot, pending)).toEqual([
      { key: 'worktreeStorageSubpath', label: 'Worktree storage folder', before: 'worktrees', after: 'trees' },
      { key: 'eventRetentionPerSession', label: 'Events per session', before: '20000', after: '50000' },
    ]);
  });

  it('resets one scope without disturbing the other and survives rebasePending across reloads', () => {
    const saved = pendingFrom(layeredSnapshot);
    const resetWs = storeResetScopeFields(layeredSnapshot, saved, 'workspace');
    expect(resetWs).toEqual({ unsetCheckpointsMaxPerSession: true });
    const pending = applyChange(saved, { kind: 'store', scope: 'workspace', fields: resetWs });
    const eff = storeEffectiveState(layeredSnapshot, pending);
    expect(eff.resolved.checkpointsMaxPerSession).toBe(50);
    expect(eff.origins.checkpointsMaxPerSession).toBe('default');
    expect(eff.resolved.sessionLogLevel).toBe('DEBUG');
    expect(eff.origins.sessionLogLevel).toBe('global');

    const fresh = pendingFrom({ ...layeredSnapshot, circuitBreakerEnabled: false });
    const rebased = rebasePending(saved, pending, fresh);
    expect(rebased.storeEdits).toEqual(pending.storeEdits);
    expect(rebased.circuitBreakerEnabled).toBe(false);
  });

  it('refuses invalid pending store values before Save sends anything (REQ-CONFIG-260)', () => {
    const saved = pendingFrom(layeredSnapshot);
    expect(storeSaveProblem(saved)).toBeNull();
    expect(storeSaveProblem(applyChange(saved, { kind: 'store', scope: 'workspace', fields: { worktreeStorageSubpath: '../escape' } }))).toMatch(/Worktree storage folder/);
    expect(storeSaveProblem(applyChange(saved, { kind: 'store', scope: 'workspace', fields: { checkpointsMaxPerSession: 0 } }))).toMatch(/at least 1/);
    expect(storeSaveProblem(applyChange(saved, { kind: 'store', scope: 'global', fields: { eventRetentionPerSession: -5 } }))).toMatch(/0 or greater/);
    expect(storeSaveProblem(applyChange(saved, { kind: 'store', scope: 'global', fields: { sessionLogLevel: '   ' } }))).toMatch(/must not be blank/);
  });
});
