import { t } from '@rotaris/i18n';
import { declaredToolsOf, dictationFieldProblem, slotStandInOf, STORE_CONFIG_DEFAULT, worktreeSubpathProblem, type AdvisorView, type CircuitBreakerReviewView, displayCapToFile, EDITABLE_SLOTS, type EditableSlotName, type ConfigSnapshot, type RoleView, type DictationConfigView, type DesktopSavePayload, type DisplaySavePayload, type DisplayView, type InstructionStateName, type LiveStatePayload, type MoneyStop, type ModelSlotName, type PermissionPreset, type ReasoningLevelName, type RoleFieldEditsPayload, type SkillInvocationModeName, type SkillLoadModeName, type SkillsSavePayload, type StoreConfigResolved, type StoreConfigScope, type StoreConfigView, type StoreFieldEditsPayload, type StoreSavePayload, DEFAULT_CONTEXT_CAPACITY } from '@rotaris/contracts';

/**
 * REQ-CONFIG-332 / REQ-CONFIG-093 / REQ-CONFIG-254: what a reasoning-strength control shows and does, derived from the
 * levels its model offers (`offered`, already in vocabulary order and free of `auto`) and the stored value.
 *
 * - `levels` — the offered levels, with a stored non-null value appended when it is not already among them, under its
 *   own name and shown as the current selection. `auto` reaches the list only this way (REQ-CONFIG-093/254); a
 *   repopulation from configuration never discards a level the catalog has stopped offering (REQ-CONFIG-332).
 * - `selection` — the value the control selects truly: the stored value when it is among `levels`, else the first
 *   entry (`''`, the unset entry) — REQ-CONFIG-332's "a selection resolving to no known entry falls back to the
 *   first entry".
 * - `editable` — REQ-CONFIG-332: the control is disabled exactly when the model offers no levels at all, which is the
 *   case the requirement's tooltip describes ("the model exposes no configurable thinking strength"); a model
 *   offering one or more levels keeps the control editable, or the level the endpoint does understand could never be
 *   selected. The brief for this repair wrote this clause `offered.length > 1`; the requirement's own sentences —
 *   `entry` names a LIST ITEM throughout ("the list is that entry alone", "a stored `auto` is appended to the control's
 *   options") and the disabled case is glossed "the unset entry alone and disabled" — and its tooltip coupling both
 *   read `offered.length > 0`, which is what is implemented here.
 * - `appended` — the stored value the list appended, or null; the renderer labels it under its own name.
 */
export interface ReasoningChoice {
  readonly levels: readonly string[];
  readonly selection: string;
  readonly editable: boolean;
  readonly appended: string | null;
}

export function reasoningChoice(offered: readonly string[], stored: string | null): ReasoningChoice {
  const appended = stored !== null && stored !== '' && !offered.includes(stored) ? stored : null;
  const levels = appended === null ? [...offered] : [...offered, appended];
  const selection = stored !== null && stored !== '' && levels.includes(stored) ? stored : '';
  return { levels, selection, editable: offered.length > 0, appended };
}

/** REQ-CONFIG-332: the offered levels the snapshot's projection holds for a model key; none for an unconfigured name. */
export function offeredForModel(snapshot: ConfigSnapshot, key: string | null): readonly string[] {
  return key === null || key === '' ? [] : (snapshot.modelReasoning[key] ?? []);
}

/**
 * REQ-CONFIG-340: the model a role's reasoning options read — the displayed model resolved through the slot map first,
 * so a role pointing at a tier gets that tier's model's levels. A name that is not a slot is its own key.
 */
export function reasoningModelKey(snapshot: ConfigSnapshot, displayed: string | null): string | null {
  if (displayed === null || displayed === '') return null;
  const slot = snapshot.slots.find((s) => s.slot === displayed);
  return slot !== undefined && slot.value !== null ? slot.value : displayed;
}

/**
 * REQ-CONFIG-334: the strength a slot's MODEL CHANGE clears, given the levels the newly chosen model offers and the
 * strength currently stored. Choosing a different model clears the strength to unset whenever the new model does not
 * offer it; the stored level `auto` is exempt and is never cleared this way, being no model-specific level at all
 * (REQ-CONFIG-093, REQ-CONFIG-332). Returns the strength that was cleared, or null when nothing was: the order in
 * which the user touches the two controls is intended to change the stored result, and this is the one place it does.
 */
export function modelChangeClearsThinking(offeredNext: readonly string[], stored: string | null): string | null {
  if (stored === null || stored === '' || stored === 'auto') return null;
  return offeredNext.includes(stored) ? null : stored;
}

/**
 * REQ-CONFIG-334 with REQ-CONFIG-332/335: the change one pick in a slot's model selector produces. The model in effect
 * is the picked key, or — for the leave-as-configured entry — the value the file holds (`fallback`); a pick that
 * leaves it unchanged is a plain set that can clear nothing, and one that moves it carries `clears`: the strength the
 * move cleared (named in the row's disclosure), or null when it cleared nothing.
 */
export function slotModelPick(
  slot: ModelSlotName,
  picked: string | null,
  fallback: string | null,
  currentStored: string | null,
  offeredNext: readonly string[],
  storedThinking: string | null,
): Extract<PendingChange, { kind: 'slot' }> {
  const currentEffective = currentStored ?? fallback;
  const nextEffective = picked ?? fallback;
  if (currentEffective === nextEffective) return { kind: 'slot', slot, value: picked };
  return { kind: 'slot', slot, value: picked, clears: modelChangeClearsThinking(offeredNext, storedThinking) };
}

/**
 * PD-CONFIG-020: the entry's words name what choosing it leaves — the stored model, or for a slot nothing states the model of
 * the slot it follows as Save would leave that — never a pick that is still pending on the slot itself.
 */
export function leaveAsConfiguredLabel(slot: EditableSlotName, snapshot: ConfigSnapshot, pending: PendingSettings): string {
  const view = snapshot.slots.find((s) => s.slot === slot);
  const left = view?.follows != null ? effectiveSlot(view.follows, snapshot, pending).model : view?.value ?? null;
  return left === null ? t('settings.configState.leaveAsConfigured') : t('settings.configState.leaveAsConfigured2', { left });
}

/** PD-CONFIG-020: the change "Leave as configured" makes — the slot back to the model and level the file stores. */
export function leaveAsConfigured(slot: EditableSlotName, snapshot: ConfigSnapshot): Extract<PendingChange, { kind: 'slotRevert' }> {
  const view = snapshot.slots.find((s) => s.slot === slot);
  return { kind: 'slotRevert', slot, value: view?.value ?? null, thinking: view?.thinking ?? null };
}

/**
 * REQ-CONFIG-340: the reasoning options a ROLE row offers, resolved through the slot map first — a role pointing at a
 * tier shows that tier's model's levels. `default`, then `provider_default`, then the resolved model's own levels, then
 * the stored value (or `default` when unset) appended when not already present, so an unrecognized stored value is
 * preserved, not dropped (REQ-CONFIG-340). Selecting an option with no underlying value writes the empty string.
 */
export function roleReasoningOptions(levels: readonly string[], stored: string): readonly string[] {
  const base = ['default', 'provider_default', ...levels];
  return base.includes(stored) ? base : [...base, stored];
}

/**
 * The pending settings state (REQ-CONFIG-279..287, 417..426): destination 1's values as the screen holds
 * them, the last-saved snapshot they are compared against, and the dirty flag that governs the FILE and
 * nothing else. Every setter is equality-guarded so a repopulation cannot dirty the form (REQ-CONFIG-335,
 * REQ-CONFIG-419); Discard restores the last saved values (REQ-CONFIG-285).
 */
export interface PendingSettings {
  readonly slots: Readonly<Record<ModelSlotName, string | null>>;
  readonly slotThinking: Readonly<Record<ModelSlotName, string | null>>;
  /**
   * REQ-CONFIG-334: the strength a MODEL CHANGE cleared, per slot, so the row can disclose it and name it until the
   * user acts on the reasoning control again, a reload rebuilds the state, or Discard restores the saved values. A
   * cleared level is a different fact from an unset the file states, and the requirement makes the clearing
   * "disclosed, never silent".
   */
  readonly clearedThinking: Readonly<Partial<Record<ModelSlotName, string>>>;
  /** PD-CONFIG-020 clause 3: the workspace overrides Save deletes. A run started before Save still reads them. */
  readonly removedSlots: readonly EditableSlotName[];
  /**
   * PD-CONFIG-020 clause 3: the slots the workspace states, as the snapshot read them — the only ones Remove override
   * applies to — with the saved value a removal puts back in the pick's place and whether Save then deletes the slot's
   * reasoning key too. Read from the snapshot, never edited, so a reload decides what stays removable.
   */
  readonly removableSlots: Readonly<Partial<Record<EditableSlotName, { readonly value: string | null; readonly thinking: string | null; readonly withReasoning: boolean }>>>;
  readonly runtime: {
    readonly max_depth: number;
    readonly max_active_children: number;
    /**
     * PD-CONFIG-003 / REQ-MONITOR-286: the per-agent timeout, in SECONDS as `runtime.child_timeout` stores it (REQ-CONFIG-113);
     * the control shows and takes whole minutes (`timeoutMinutesForDisplay`, `timeoutSecondsFromInput`).
     */
    readonly child_timeout: number;
    readonly max_iterations: number;
    readonly allow_outside_workspace: boolean;
    readonly permission_mode: string;
    readonly improvement_collector_enabled: boolean;
    /**
     * PD-CONFIG-003 revision 2: the improvement analysis timeout, in seconds as `runtime.improvement_collector_timeout` stores
     * it (REQ-CONFIG-118); the control clamps it to 10–600 (`improvementTimeoutForDisplay`, `improvementTimeoutFromInput`).
     */
    readonly improvement_collector_timeout: number;
    readonly keep_going: boolean;
    readonly run_start_mode: 'auto' | 'plan';
    /**
     * REQ-SANDBOX-113 (Part AR): the six sandbox and egress settings the runtime section edits, so
     * that no YAML has to be edited by hand. They defer to Save like every other runtime key, which
     * is REQ-SANDBOX-118's rule made structural: unsaved edits reach NOTHING, and a run started while
     * they are unsaved uses the configuration persisted on disk.
     */
    readonly sandbox_mode: string;
    readonly sandbox_writable_roots: readonly string[];
    readonly sandbox_allow_network: boolean;
    readonly network_egress_policy: string;
    readonly network_allowed_hosts: readonly string[];
    readonly network_denied_hosts: readonly string[];
  };
  readonly circuitBreakerEnabled: boolean;
  /** PD-ORCH-018 clause 9: the loop supervisor's review settings, committed by Save. */
  readonly circuitBreakerReview: CircuitBreakerReviewView;
  /** PD-TOOLS-022 clause 8: the advisor's switch and its cap per agent, committed by Save. */
  readonly advisor: AdvisorView;
  readonly compressorThresholdPercentage: number;
  /** PD-MONITOR-014 clause 1: the default context size, in tokens. */
  readonly contextSize: number;
  readonly delegationStrategy: 'orchestrator' | 'swarm' | 'single' | 'lead' | 'intelligent';
  /** PD-ORCH-021 clause 1: the money slider's default stop, `rotaris.money_slider`. */
  readonly moneySlider: MoneyStop;
  /**
   * REQ-CONFIG-472: the Display category's four tool-row fields — workspace configuration, committed by Save
   * like the rest of destination 1, and read from here by the transcript the moment a control moves, so what is
   * drawn follows the pending value while Save decides what the file says.
   */
  readonly display: DisplayView;
  /**
   * REQ-CONFIG-166..169 (ADR-0063): the `skills:` section as the screen holds it — the master switch and both
   * override maps, keyed by REQ-WORKSPACE-054's normalized skill name. The maps hold only skills SOME layer
   * states a policy for, which is what makes REQ-CONFIG-258's sparse write computable: a name present in
   * `saved` and absent from a higher layer is the case where a baseline must be written out explicitly.
   */
  readonly skills: {
    readonly enabled: boolean;
    readonly overrides: Readonly<Record<string, SkillLoadModeName>>;
    readonly invocationOverrides: Readonly<Record<string, SkillInvocationModeName>>;
  };
  /**
   * PD-WORKSPACE-002: the `instructions:` section as the screen holds it — the per-file override map
   * keyed by stable file identity. Absent means `on`, which is what makes the sparse write computable:
   * a name present in `saved` and absent from a higher layer is the case where a baseline must be
   * written out explicitly.
   */
  /** OQ-457: the `dictation:` section as the screen holds it. */
  readonly dictation: DictationConfigView;
  readonly instructions: {
    readonly overrides: Readonly<Record<string, InstructionStateName>>;
  };
  /**
   * Role edits keyed by role and then by the scope each was made at (REQ-CONFIG-259: "Role edits carry a per-field scope";
   * REQ-CONFIG-341: an Unset records "a pending unset of (role, field, scope)"); an entry exists only once the user touched
   * the role. An edit of one field at one scope never moves or replaces an edit made at the other, so a model Unset at
   * Workspace survives a model picked at Global, and both reach the save (defect note
   * `a-roles-pending-edits-at-two-scopes-save-at-the-last-scope-only.md`).
   */
  readonly roles: Readonly<Record<string, PendingRoleEdit>>;
  /** PD-CONFIG-015: unresolved unrecognised `runtime.permission_mode` value that fell back to `restricted` on load, or null. */
  readonly runtimePermissionModeFallback: string | null;
  /** PD-CONFIG-015: per-role permission posture (`permission_mode`, `read_only`, `can_publish_artifacts`), deferred to Save. */
  readonly rolePermissions: Readonly<Record<string, PendingRolePermissions>>;
  /** PD-SESSION-006 (R-149): per-scope pending edits on Settings › Session store. */
  readonly storeEdits: PendingStoreEdit;
}

/** PD-CONFIG-015: one role's pending permission posture (saved sparsely into workspace `agents.yaml` on Save). */
export interface PendingRolePermissions {
  readonly permissionMode: PermissionPreset | null;
  readonly permissionModeFallback: string | null;
  readonly permissionModeOrigin: ConfigSnapshot['roles'][number]['permissionModeOrigin'];
  readonly readOnly: boolean;
  readonly readOnlyOrigin: ConfigSnapshot['roles'][number]['readOnlyOrigin'];
  readonly canPublishArtifacts: boolean;
  readonly canPublishArtifactsOrigin: ConfigSnapshot['roles'][number]['canPublishArtifactsOrigin'];
  /** PD-CONFIG-015 revision 2 §3: the fields whose workspace key Save deletes (Remove override); absent while none is. */
  readonly removed?: readonly RolePermissionField[];
}
export type RolePermissionField = 'permissionMode' | 'readOnly' | 'canPublishArtifacts';

/** The removals with `field` taken out (`keep` false) or added; the list is left out once it is empty, so Undo leaves no trace. */
function withRemoval(state: PendingRolePermissions, field: RolePermissionField, keep: boolean): PendingRolePermissions {
  const { removed = [], ...rest } = state;
  const next = keep ? [...removed.filter((f) => f !== field), field] : removed.filter((f) => f !== field);
  return next.length === 0 ? rest : { ...rest, removed: next };
}

/**
 * One role's pending edits at one scope: the model's and the reasoning's, each a value or an unset; — PD-CONFIG-016,
 * the Delegation matrix — the role's `delegates_to` and `tools`, held WHOLE because REQ-CONFIG-101 replaces a
 * capability list wholesale, so a partial edit of one would state a set neither the file nor the screen meant; and —
 * PD-CONFIG-017, the Instructions flow — the role's three prompt fields (REQ-CONFIG-100).
 *
 * `systemPrompt` is a stated inline prompt or `null` (the sentence that removes the key), **never the empty string**:
 * the run host reads a falsy `system_prompt` as unstated and falls through to the file, so a stored empty string would
 * leave the screen drawing "inline" while the agent receives the file. `modelFamilyVariants` is the whole map or `null`
 * for the same reason (a map a configuration replaces wholesale).
 */
export interface PendingRoleFields {
  readonly model?: string | null;
  readonly unsetModel?: boolean;
  readonly thinking?: string | null;
  readonly unsetThinking?: boolean;
  readonly delegatesTo?: readonly string[];
  readonly tools?: readonly string[];
  readonly systemPrompt?: string | null;
  readonly systemPromptFile?: string | null;
  readonly modelFamilyVariants?: Readonly<Record<string, string>> | null;
}

/** One role's pending edit (REQ-CONFIG-259/341): its field edits under the scope each was made at. */
export interface PendingRoleEdit {
  readonly workspace?: PendingRoleFields;
  readonly global?: PendingRoleFields;
}

/** PD-SESSION-006 (R-149): the six rules edited on Settings › Session store. */
export type StoreRuleKey = keyof StoreConfigResolved;
export type PendingStoreFields = StoreFieldEditsPayload;
export interface PendingStoreEdit {
  readonly workspace?: PendingStoreFields;
  readonly global?: PendingStoreFields;
}
export interface StorePendingDiff {
  readonly key: StoreRuleKey;
  readonly label: string;
  readonly before: string;
  readonly after: string;
}

const SLOT_KEYS: readonly ModelSlotName[] = ['default_summary_model', 'improvement_collector_model', 'retrospective_model', 'gatekeeper_model', 'advisor_model', 'small_model', 'medium_model', 'large_model', 'fallback_model'];

type SlotView = ConfigSnapshot['slots'][number];

/**
 * PD-CONFIG-020 clause 3: whether removing the slot's workspace override deletes its workspace reasoning key too — where
 * the loader's read-back says that key no longer stands afterwards, because the stand-in's level then applies.
 */
export function removalTakesReasoning(view: SlotView): boolean {
  return view.thinkingOrigin === 'workspace' && view.afterRemoval !== null && view.afterRemoval.thinkingOrigin !== 'workspace';
}

/** PD-CONFIG-020: the model and reasoning a slot holds once Save has written the screen's values, and what stands behind them. */
export interface EffectiveSlot {
  readonly model: string | null;
  readonly thinking: string | null;
  readonly follows: EditableSlotName | null;
  readonly origin: SlotView['origin'];
}

/**
 * PD-CONFIG-020 clause 2: a slot as Save would leave it — a pending pick, a pending removal (the read-back's `afterRemoval`),
 * or the snapshot's value — with a slot that follows its stand-in (`SLOT_STAND_INS`) taking that slot's effective model, and
 * its level where the reasoning follows too.
 */
export function effectiveSlot(slot: EditableSlotName, snapshot: ConfigSnapshot, pending: PendingSettings): EffectiveSlot {
  const view = snapshot.slots.find((s) => s.slot === slot);
  const ownThinking = pending.slotThinking[slot] ?? null;
  const following = (from: EditableSlotName, origin: SlotView['origin']): EffectiveSlot => {
    const standIn = effectiveSlot(from, snapshot, pending);
    return { model: standIn.model, thinking: slotStandInOf(slot)?.reasoning === true ? standIn.thinking : ownThinking, follows: from, origin };
  };
  if (view === undefined) return { model: pending.slots[slot] ?? null, thinking: ownThinking, follows: null, origin: 'default' };
  if (pending.removedSlots.includes(slot) && view.afterRemoval !== null) {
    const after = view.afterRemoval;
    return after.follows !== null ? following(after.follows, after.origin) : { model: after.value, thinking: ownThinking, follows: null, origin: after.origin };
  }
  const picked = pending.slots[slot];
  if (picked !== null && picked !== '' && picked !== view.value) return { model: picked, thinking: ownThinking, follows: null, origin: 'workspace' };
  return view.follows !== null ? following(view.follows, view.origin) : { model: view.value, thinking: ownThinking, follows: null, origin: view.origin };
}

/** The pending state a snapshot populates: the file's values, so the form starts clean by definition (REQ-CONFIG-425). */
export function pendingFrom(snapshot: ConfigSnapshot): PendingSettings {
  const slots = {} as Record<ModelSlotName, string | null>;
  const thinking = {} as Record<ModelSlotName, string | null>;
  for (const slot of SLOT_KEYS) {
    const view = snapshot.slots.find((s) => s.slot === slot);
    slots[slot] = view?.value ?? null;
    thinking[slot] = view?.thinking ?? null;
  }
  const removableSlots: Partial<Record<EditableSlotName, { value: string | null; thinking: string | null; withReasoning: boolean }>> = {};
  for (const slot of EDITABLE_SLOTS) {
    const view = snapshot.slots.find((s) => s.slot === slot);
    if (view?.origin !== 'workspace' || view.afterRemoval === null) continue;
    removableSlots[slot] = { value: view.value, thinking: view.thinking, withReasoning: removalTakesReasoning(view) };
  }
  return {
    slots, slotThinking: thinking, clearedThinking: {}, removedSlots: [], removableSlots,
    runtime: {
      max_depth: snapshot.runtime.max_depth, max_active_children: snapshot.runtime.max_active_children, child_timeout: snapshot.runtime.child_timeout, max_iterations: snapshot.runtime.max_iterations,
      allow_outside_workspace: snapshot.runtime.allow_outside_workspace, permission_mode: snapshot.runtime.permission_mode,
      improvement_collector_enabled: snapshot.runtime.improvement_collector_enabled, improvement_collector_timeout: snapshot.runtime.improvement_collector_timeout, keep_going: snapshot.runtime.keep_going, run_start_mode: snapshot.runtime.run_start_mode,
      sandbox_mode: snapshot.runtime.sandbox_mode, sandbox_writable_roots: snapshot.runtime.sandbox_writable_roots,
      sandbox_allow_network: snapshot.runtime.sandbox_allow_network, network_egress_policy: snapshot.runtime.network_egress_policy,
      network_allowed_hosts: snapshot.runtime.network_allowed_hosts, network_denied_hosts: snapshot.runtime.network_denied_hosts,
    },
    circuitBreakerEnabled: snapshot.circuitBreakerEnabled,
    circuitBreakerReview: { ...snapshot.circuitBreakerReview },
    advisor: { ...snapshot.advisor },
    compressorThresholdPercentage: snapshot.compressorThresholdPercentage,
    contextSize: snapshot.contextSize?.size ?? DEFAULT_CONTEXT_CAPACITY,
    delegationStrategy: snapshot.delegationStrategy,
    moneySlider: snapshot.moneySlider.stop,
    display: { ...snapshot.display },
    skills: { enabled: snapshot.skills.enabled, overrides: { ...snapshot.skills.overrides }, invocationOverrides: { ...snapshot.skills.invocation_overrides } },
    instructions: { overrides: { ...snapshot.instructionsPolicy.overrides } },
    dictation: { ...snapshot.dictation },
    roles: {},
    runtimePermissionModeFallback: snapshot.runtime.permissionModeFallback ?? null,
    rolePermissions: Object.fromEntries(snapshot.roles.map((r) => [r.role, {
      permissionMode: r.permissionMode,
      permissionModeFallback: r.permissionModeFallback,
      permissionModeOrigin: r.permissionModeOrigin,
      readOnly: r.readOnly,
      readOnlyOrigin: r.readOnlyOrigin,
      canPublishArtifacts: r.canPublishArtifacts,
      canPublishArtifactsOrigin: r.canPublishArtifactsOrigin,
    }])),
    storeEdits: {},
  };
}

/** REQ-ORCH-009: Intent Classifier sorts tasks on Small, then Fallback, then Summaries; its own model is never read. */
export const INTENT_CLASSIFIER = 'intent-classifier';

export const PERSONA_TIERS = ['large_model', 'medium_model', 'small_model'] as const satisfies readonly EditableSlotName[];
export type PersonaTier = (typeof PERSONA_TIERS)[number];

/**
 * PD-CONFIG-011 revision 2 §2: the tier a persona follows — `model` (its stated one by default), else its built-in one — or
 * null for a model of its own, the money slider's rule. Intent Classifier stands under Small whatever a file states for it.
 */
export function personaGroupOf(role: Pick<RoleView, 'role' | 'rawModel' | 'builtInDefault'>, model: string | null = role.rawModel): PersonaTier | null {
  if (role.role === INTENT_CLASSIFIER) return 'small_model';
  const stated = model ?? role.builtInDefault;
  return (PERSONA_TIERS as readonly (string | null)[]).includes(stated) ? stated as PersonaTier : null;
}

type EditScope = 'workspace' | 'global';

/**
 * One field of a persona row (REQ-CONFIG-341, PD-CONFIG-011 revision 2 §2): the layer its saved value comes from — kept while
 * its removal is pending, so the row can say what goes — the saved value, each scope's pending edit (`null` an unset there),
 * what the control shows at the edit scope (`undefined` where that scope states nothing), and Remove override, offered where
 * the origin is the edit scope and nothing is pending there, named by field and persona.
 */
export interface ScopeField {
  readonly origin: RoleView['modelOrigin'];
  readonly saved: string | null;
  readonly pending: Readonly<Partial<Record<EditScope, string | null>>>;
  readonly atScope: string | null | undefined;
  readonly offerRemove: boolean;
  readonly removeLabel: string;
}

export function scopeCellOf(row: RoleView, pending: PendingSettings, scope: EditScope): { readonly model: ScopeField; readonly reasoning: ScopeField } {
  const edit = pending.roles[row.role];
  const field = (name: 'model' | 'reasoning', origin: ScopeField['origin'], saved: string | null, at: (e: PendingRoleFields) => string | null | undefined): ScopeField => {
    const edits: Partial<Record<EditScope, string | null>> = {};
    for (const s of ['workspace', 'global'] as const) {
      const value = edit?.[s] === undefined ? undefined : at(edit[s]);
      if (value !== undefined) edits[s] = value;
    }
    const atScope = Object.hasOwn(edits, scope) ? edits[scope] : origin === scope ? saved : undefined;
    return { origin, saved, pending: edits, atScope, offerRemove: origin === scope && !Object.hasOwn(edits, scope), removeLabel: t('settings.configState.removeOverrideOf', { name, role: row.role }) };
  };
  return {
    model: field('model', row.modelOrigin, row.rawModel, (e) => (e.unsetModel ? null : e.model)),
    reasoning: field('reasoning', row.thinkingOrigin, row.rawThinking, (e) => (e.unsetThinking ? null : e.thinking)),
  };
}

/**
 * PD-CONFIG-011 revision 2 §2: the change a persona row's control makes at the edit scope — `null` removes the override
 * there, `undefined` goes back to what the scope stores. Going back to the stored value, or choosing what nothing stores
 * (Inherited, Default), undoes the pending edit instead of recording one, so the form is clean again; `null` when nothing changes.
 */
export function roleFieldChange(row: RoleView, pending: PendingSettings, scope: EditScope, field: 'model' | 'thinking', next: string | null | undefined): Extract<PendingChange, { kind: 'role' }> | null {
  const cell = scopeCellOf(row, pending, scope)[field === 'model' ? 'model' : 'reasoning'];
  const pendingHere = Object.hasOwn(cell.pending, scope);
  const back = pendingHere ? { kind: 'role' as const, role: row.role, scope, undo: field } : null;
  if (next === undefined) return back;
  if (next === null) return cell.origin === scope && cell.pending[scope] !== null ? { kind: 'role', role: row.role, scope, ...(field === 'model' ? { unsetModel: true } : { unsetThinking: true }) } : null;
  const stored = cell.origin === scope ? cell.saved : field === 'thinking' && cell.origin === 'default' ? 'default' : undefined;
  if (next === stored) return back;
  return cell.pending[scope] === next ? null : { kind: 'role', role: row.role, scope, [field]: next };
}

/**
 * Structural equality over the pending state's plain data: equal values are equal whatever order an object holds its
 * keys in, an array's order is part of its value, and a key whose value is `undefined` counts as absent. The live run
 * at `1763f7f` found the earlier `JSON.stringify` comparison reading a rebased state as dirty because `rebasePending`
 * builds its keys in another order than `pendingFrom` (REQ-CONFIG-419; defect note
 * `a-sign-in-reload-marks-settings-unsaved-though-nothing-was-edited.md`).
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameValue(item, b[index]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left).filter((key) => left[key] !== undefined);
  const rightKeys = Object.keys(right).filter((key) => right[key] !== undefined);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]));
}

/**
 * REQ-CONFIG-419/423: a reload caused elsewhere (a sign-in's snapshot, the composer's write) repopulates every field the
 * user has NOT changed and keeps every field they have — field by field against the previous saved values, so a stale
 * pending copy never masks the file's new values. The slice's first execution found the whole pending state kept.
 */
export function rebasePending(previousSaved: PendingSettings, pending: PendingSettings, fresh: PendingSettings): PendingSettings {
  const slots = {} as Record<ModelSlotName, string | null>;
  const thinking = {} as Record<ModelSlotName, string | null>;
  const cleared: Record<string, string> = {};
  for (const slot of SLOT_KEYS) {
    const slotKept = pending.slots[slot] !== previousSaved.slots[slot];
    const thinkingKept = pending.slotThinking[slot] !== previousSaved.slotThinking[slot];
    slots[slot] = slotKept ? pending.slots[slot] : fresh.slots[slot];
    thinking[slot] = thinkingKept ? pending.slotThinking[slot] : fresh.slotThinking[slot];
    // REQ-CONFIG-334: a disclosure belongs to the model move that made it, so it is kept exactly while that move is
    // still an edit; a reload that takes the file's values takes the disclosure down with them.
    const disclosed = pending.clearedThinking[slot];
    if (disclosed !== undefined && (slotKept || thinkingKept)) cleared[slot] = disclosed;
  }
  const runtime = { ...fresh.runtime };
  // By value, not by reference: a list the user edited and put back is untouched, so it takes the file's new value.
  for (const key of Object.keys(runtime) as (keyof PendingSettings['runtime'])[]) if (!sameValue(pending.runtime[key], previousSaved.runtime[key])) (runtime as Record<string, unknown>)[key] = pending.runtime[key];
  // REQ-CONFIG-423: for the permission mode alone the last write wins over an unsaved selection — a mode written elsewhere
  // (the composer's control, REQ-CONFIG-288) displaces what the user picked here and has not saved, so the control never
  // shows a mode no run operates under. A reload that did not change the mode keeps the selection (REQ-CONFIG-420).
  if (fresh.runtime.permission_mode !== previousSaved.runtime.permission_mode) runtime.permission_mode = fresh.runtime.permission_mode;
  const display = { ...fresh.display };
  for (const key of Object.keys(display) as (keyof DisplayView)[]) if (pending.display[key] !== previousSaved.display[key]) (display as Record<string, unknown>)[key] = pending.display[key];
  // ADR-0063: the skills block rebases as a whole rather than per key. A per-key rebase would need a third
  // state per skill ("the user removed an override"), which nothing produces: the screen only ever sets a
  // mode, and the sparse write below is what turns a baseline choice into a removal.
  // PD-CONFIG-020: a removal stands while the reloaded snapshot still has the workspace state the slot.
  const removedSlots = pending.removedSlots.filter((slot) => fresh.removableSlots[slot] !== undefined);
  return {
    slots, slotThinking: thinking, clearedThinking: cleared, removedSlots, removableSlots: fresh.removableSlots, runtime, display,
    skills: sameValue(pending.skills, previousSaved.skills) ? fresh.skills : pending.skills,
    // PD-WORKSPACE-002: the instructions block rebases as a whole rather than per key, like the skills
    // block above and for the same reason — the screen only ever sets a state, and the sparse write below
    // is what turns a baseline choice into a removal.
    instructions: sameValue(pending.instructions, previousSaved.instructions) ? fresh.instructions : pending.instructions,
    // OQ-457: per key, like the runtime block: a key the person changed stands, and any other takes the reloaded value.
    dictation: Object.fromEntries((Object.keys(fresh.dictation) as (keyof DictationConfigView)[]).map((key) => [key, pending.dictation[key] !== previousSaved.dictation[key] ? pending.dictation[key] : fresh.dictation[key]])) as unknown as DictationConfigView,
    circuitBreakerEnabled: pending.circuitBreakerEnabled !== previousSaved.circuitBreakerEnabled ? pending.circuitBreakerEnabled : fresh.circuitBreakerEnabled,
    // PD-ORCH-018 clause 9: per key, like the runtime block.
    circuitBreakerReview: Object.fromEntries((Object.keys(fresh.circuitBreakerReview) as (keyof CircuitBreakerReviewView)[]).map((key) => [key, pending.circuitBreakerReview[key] !== previousSaved.circuitBreakerReview[key] ? pending.circuitBreakerReview[key] : fresh.circuitBreakerReview[key]])) as unknown as CircuitBreakerReviewView,
    // PD-TOOLS-022 clause 8: per key.
    advisor: { enabled: pending.advisor.enabled !== previousSaved.advisor.enabled ? pending.advisor.enabled : fresh.advisor.enabled, max_uses: pending.advisor.max_uses !== previousSaved.advisor.max_uses ? pending.advisor.max_uses : fresh.advisor.max_uses },
    compressorThresholdPercentage: pending.compressorThresholdPercentage !== previousSaved.compressorThresholdPercentage ? pending.compressorThresholdPercentage : fresh.compressorThresholdPercentage,
    delegationStrategy: pending.delegationStrategy !== previousSaved.delegationStrategy ? pending.delegationStrategy : fresh.delegationStrategy,
    contextSize: pending.contextSize !== previousSaved.contextSize ? pending.contextSize : fresh.contextSize,
    moneySlider: pending.moneySlider !== previousSaved.moneySlider ? pending.moneySlider : fresh.moneySlider,
    roles: pending.roles,
    runtimePermissionModeFallback:
      fresh.runtime.permission_mode !== previousSaved.runtime.permission_mode || fresh.runtimePermissionModeFallback !== previousSaved.runtimePermissionModeFallback
        ? fresh.runtimePermissionModeFallback
        : (pending.runtimePermissionModeFallback !== previousSaved.runtimePermissionModeFallback ? pending.runtimePermissionModeFallback : fresh.runtimePermissionModeFallback),
    rolePermissions: Object.fromEntries(Object.entries(fresh.rolePermissions).map(([role, freshRole]) => {
      const prevRole = previousSaved.rolePermissions[role];
      const curRole = pending.rolePermissions[role];
      if (prevRole === undefined || curRole === undefined) return [role, freshRole];
      const modeEdited = curRole.permissionMode !== prevRole.permissionMode || curRole.permissionModeFallback !== prevRole.permissionModeFallback;
      const rebased: PendingRolePermissions = {
        ...freshRole,
        permissionMode: modeEdited ? curRole.permissionMode : freshRole.permissionMode,
        permissionModeFallback: modeEdited ? curRole.permissionModeFallback : freshRole.permissionModeFallback,
        readOnly: curRole.readOnly !== prevRole.readOnly ? curRole.readOnly : freshRole.readOnly,
        canPublishArtifacts: curRole.canPublishArtifacts !== prevRole.canPublishArtifacts ? curRole.canPublishArtifacts : freshRole.canPublishArtifacts,
      };
      // PD-CONFIG-015 revision 2 §3: a removal stands while the reloaded snapshot still has the workspace state the field.
      const originOf = { permissionMode: freshRole.permissionModeOrigin, readOnly: freshRole.readOnlyOrigin, canPublishArtifacts: freshRole.canPublishArtifactsOrigin };
      return [role, (curRole.removed ?? []).reduce((s, field) => (originOf[field] === 'workspace' ? withRemoval(s, field, true) : s), rebased)];
    })),
    storeEdits: pending.storeEdits,
  };
}

/**
 * The screen's form: the last-saved values and the pending ones, held together so that one update moves both. A reload
 * is rebased against the saved values the form holds at that moment — the result of the reload before it, however close
 * behind that one arrives. The hook used to read the previous saved values from a ref an effect refreshed after render,
 * so a second `config:changed` landing before that effect ran was rebased against the values from before the first and
 * read the first's new values as edits (REQ-CONFIG-419; `docs/archive/defects/two-quick-configuration-reloads-mark-settings-unsaved.md`).
 */
export interface SettingsForm {
  readonly saved: PendingSettings;
  readonly pending: PendingSettings;
}

/**
 * REQ-CONFIG-419/423/425: adopt a snapshot's values. A read or a save (`keepPending` false) repopulates both halves and
 * leaves the form clean; a reload announced from elsewhere keeps the user's edits by `rebasePending`, against the saved
 * half of the form it is handed, which is why the caller folds every adoption through one state update.
 */
export function adoptSnapshot(form: SettingsForm | null, fresh: PendingSettings, keepPending: boolean): SettingsForm {
  return keepPending && form ? { saved: fresh, pending: rebasePending(form.saved, form.pending, fresh) } : { saved: fresh, pending: fresh };
}

/** REQ-CONFIG-280/335: dirty is a difference from the last saved values, never a setter call. */
export function isDirty(saved: PendingSettings, pending: PendingSettings): boolean {
  return !sameValue(saved, pending);
}

export type PendingChange =
  | { readonly kind: 'slot'; readonly slot: ModelSlotName; readonly value: string | null; readonly clears?: string | null }
  | { readonly kind: 'slotThinking'; readonly slot: ModelSlotName; readonly value: string | null }
  /** PD-CONFIG-020 clause 3: Remove override (`removed: true`) and its Undo. */
  | { readonly kind: 'slotRemoval'; readonly slot: EditableSlotName; readonly removed: boolean }
  /** PD-CONFIG-020: "Leave as configured" — the slot goes back to its stored model and level; a pending removal goes. */
  | { readonly kind: 'slotRevert'; readonly slot: EditableSlotName; readonly value: string | null; readonly thinking: string | null }
  | { readonly kind: 'runtime'; readonly key: keyof PendingSettings['runtime']; readonly value: PendingSettings['runtime'][keyof PendingSettings['runtime']] }
  | { readonly kind: 'circuitBreaker'; readonly value: boolean }
  | { readonly kind: 'circuitBreakerReview'; readonly key: keyof CircuitBreakerReviewView; readonly value: CircuitBreakerReviewView[keyof CircuitBreakerReviewView] }
  | { readonly kind: 'advisor'; readonly key: keyof AdvisorView; readonly value: AdvisorView[keyof AdvisorView] }
  | { readonly kind: 'compressorThreshold'; readonly value: number }
  | { readonly kind: 'contextSize'; readonly value: number }
  | { readonly kind: 'delegationStrategy'; readonly value: PendingSettings['delegationStrategy'] }
  | { readonly kind: 'moneySlider'; readonly value: MoneyStop }
  | { readonly kind: 'display'; readonly key: keyof DisplayView; readonly value: DisplayView[keyof DisplayView] }
  | { readonly kind: 'skillsEnabled'; readonly value: boolean }
  | { readonly kind: 'skillLoad'; readonly name: string; readonly value: SkillLoadModeName }
  | { readonly kind: 'skillInvocation'; readonly name: string; readonly value: SkillInvocationModeName }
  | { readonly kind: 'instructionToggle'; readonly id: string; readonly value: InstructionStateName }
  | { readonly kind: 'dictation'; readonly key: keyof DictationConfigView; readonly value: string | null }
  | { readonly kind: 'role'; readonly role: string; readonly scope: 'workspace' | 'global'; readonly model?: string | null; readonly thinking?: string | null; readonly unsetModel?: boolean; readonly unsetThinking?: boolean; /** PD-CONFIG-011 revision 2 §2: Undo — the field's pending edit at this scope is dropped. */ readonly undo?: 'model' | 'thinking'; /** PD-CONFIG-016: the two capability lists the Delegation matrix writes whole. */ readonly delegatesTo?: readonly string[] | null; /** `null` on either list: the edit is dropped, and the file's own list stands. */ readonly tools?: readonly string[] | null; /** PD-CONFIG-017 (REQ-CONFIG-100): the three prompt fields the Instructions flow writes; `null` removes a key. */ readonly systemPrompt?: string | null; readonly systemPromptFile?: string | null; readonly modelFamilyVariants?: Readonly<Record<string, string>> | null; /** PD-CONFIG-017: prompt fields taken back to their saved value; their pending edit is dropped. */ readonly takeBack?: readonly ('systemPrompt' | 'systemPromptFile' | 'modelFamilyVariants')[] }
  | { readonly kind: 'rolePermission'; readonly role: string; readonly permissionMode?: PermissionPreset | null; readonly clearFallback?: boolean; readonly readOnly?: boolean; readonly canPublishArtifacts?: boolean }
  /** PD-CONFIG-015 revision 2 §3: Remove override of a workspace value (`removed: true`) and its Undo. */
  | { readonly kind: 'rolePermissionRemoval'; readonly role: string; readonly field: RolePermissionField; readonly removed: boolean }
  | { readonly kind: 'store'; readonly scope: 'workspace' | 'global'; readonly fields: PendingStoreFields };


/**
 * A change of a role's lists, with any list that is again what the configuration holds turned into "no edit". Writing it
 * would pin a built-in list into the workspace file for a user who changed nothing. The order of a list means nothing.
 */
export function settleRoleLists(role: RoleView, change: Extract<PendingChange, { kind: 'role' }>): Extract<PendingChange, { kind: 'role' }> {
  const same = (list: readonly string[] | null | undefined, held: readonly string[]): boolean => list != null && list.length === held.length && list.every((name) => held.includes(name));
  return {
    ...change,
    ...(same(change.tools, declaredToolsOf(role.role, role.tools)) ? { tools: null } : {}),
    ...(same(change.delegatesTo, role.delegatesTo) ? { delegatesTo: null } : {}),
  };
}

/** Apply one change; returns the same object when nothing changed (the equality guard). */
export function applyChange(pending: PendingSettings, change: PendingChange): PendingSettings {
  switch (change.kind) {
    case 'store': {
      const cleaned = compactStoreFields(change.fields);
      const next: PendingStoreEdit = { ...pending.storeEdits };
      if (cleaned === undefined) delete (next as { workspace?: PendingStoreFields; global?: PendingStoreFields })[change.scope];
      else (next as { workspace?: PendingStoreFields; global?: PendingStoreFields })[change.scope] = cleaned;
      if (sameValue(pending.storeEdits, next)) return pending;
      return { ...pending, storeEdits: next };
    }
    case 'slot': {
      // PD-CONFIG-020: a model picked for a removed slot is a new override, and takes the removal's place.
      const removedSlots = pending.removedSlots.filter((slot) => slot !== change.slot);
      const removalDropped = removedSlots.length !== pending.removedSlots.length && change.value !== null && change.value !== '';
      const base = removalDropped ? { ...pending, removedSlots } : pending;
      // REQ-CONFIG-334: a model change carries `clears` — the strength the move cleared, or null when it cleared
      // nothing (which drops a previous disclosure so the row never states a clearing it did not cause). A change that
      // cleared a strength lands the slot's strength unset and records the disclosure for the row to name.
      if (change.clears === undefined) {
        if (pending.slots[change.slot] === change.value && !removalDropped) return pending;
        return { ...base, slots: { ...pending.slots, [change.slot]: change.value } };
      }
      const thinking = change.clears === null ? pending.slotThinking[change.slot] : null;
      if (pending.slots[change.slot] === change.value && pending.slotThinking[change.slot] === thinking && (pending.clearedThinking[change.slot] ?? null) === change.clears && !removalDropped) return pending;
      const clearedThinking = { ...pending.clearedThinking };
      if (change.clears === null) delete clearedThinking[change.slot];
      else clearedThinking[change.slot] = change.clears;
      return { ...base, slots: { ...pending.slots, [change.slot]: change.value }, slotThinking: { ...pending.slotThinking, [change.slot]: thinking }, clearedThinking };
    }
    case 'slotRemoval': {
      // PD-CONFIG-020 clause 3: only a workspace value is removed. The pick goes back to the saved value, so the live
      // state a run starts with before Save names the saved override (ADR-0037 Tier B), and Undo leaves the form clean.
      const removable = pending.removableSlots[change.slot];
      const isRemoved = pending.removedSlots.includes(change.slot);
      if (removable === undefined || isRemoved === change.removed) return pending;
      if (!change.removed) return { ...pending, removedSlots: pending.removedSlots.filter((slot) => slot !== change.slot) };
      // A level the dropped pick cleared (REQ-CONFIG-334) comes back with the saved model.
      const cleared = pending.clearedThinking[change.slot] !== undefined;
      const clearedThinking = { ...pending.clearedThinking };
      delete clearedThinking[change.slot];
      return {
        ...pending, removedSlots: [...pending.removedSlots, change.slot], slots: { ...pending.slots, [change.slot]: removable.value }, clearedThinking,
        ...(cleared ? { slotThinking: { ...pending.slotThinking, [change.slot]: removable.thinking } } : {}),
      };
    }
    case 'slotRevert': {
      // PD-CONFIG-020: the stored value again — no pending pick, no pending removal — so the live state names it.
      const removedSlots = pending.removedSlots.filter((slot) => slot !== change.slot);
      const cleared = pending.clearedThinking[change.slot] !== undefined;
      if (pending.slots[change.slot] === change.value && removedSlots.length === pending.removedSlots.length && !cleared) return pending;
      const clearedThinking = { ...pending.clearedThinking };
      delete clearedThinking[change.slot];
      return {
        ...pending, removedSlots, slots: { ...pending.slots, [change.slot]: change.value }, clearedThinking,
        // A level the dropped pick cleared (REQ-CONFIG-334) comes back with the stored model.
        ...(cleared ? { slotThinking: { ...pending.slotThinking, [change.slot]: change.thinking } } : {}),
      };
    }
    case 'slotThinking': {
      // REQ-CONFIG-335/093: a re-selection of the entry already shown changes nothing (the disclosure included).
      if (pending.slotThinking[change.slot] === change.value) return pending;
      // REQ-CONFIG-334: an explicit selection supersedes the clearing note — the strength was just chosen by the user,
      // so the row no longer states a level that a model move cleared.
      const clearedThinking = { ...pending.clearedThinking };
      delete clearedThinking[change.slot];
      return { ...pending, slotThinking: { ...pending.slotThinking, [change.slot]: change.value }, clearedThinking };
    }
    case 'runtime':
      if (change.key === 'permission_mode') {
        if (pending.runtime.permission_mode === change.value && pending.runtimePermissionModeFallback === null) return pending;
        return { ...pending, runtime: { ...pending.runtime, permission_mode: change.value as string }, runtimePermissionModeFallback: null };
      }
      if (pending.runtime[change.key] === change.value) return pending;
      return { ...pending, runtime: { ...pending.runtime, [change.key]: change.value } };
    case 'circuitBreaker':
      return pending.circuitBreakerEnabled === change.value ? pending : { ...pending, circuitBreakerEnabled: change.value };
    case 'circuitBreakerReview':
      return pending.circuitBreakerReview[change.key] === change.value ? pending : { ...pending, circuitBreakerReview: { ...pending.circuitBreakerReview, [change.key]: change.value } };
    case 'advisor':
      return pending.advisor[change.key] === change.value ? pending : { ...pending, advisor: { ...pending.advisor, [change.key]: change.value } };
    case 'compressorThreshold':
      return pending.compressorThresholdPercentage === change.value ? pending : { ...pending, compressorThresholdPercentage: change.value };
    case 'delegationStrategy':
      return pending.delegationStrategy === change.value ? pending : { ...pending, delegationStrategy: change.value };
    case 'contextSize':
      return pending.contextSize === change.value ? pending : { ...pending, contextSize: change.value };
    case 'moneySlider':
      return pending.moneySlider === change.value ? pending : { ...pending, moneySlider: change.value };
    case 'display':
      // REQ-CONFIG-419: repopulating a control from the stored value emits no change and cannot dirty the form.
      return pending.display[change.key] === change.value ? pending : { ...pending, display: { ...pending.display, [change.key]: change.value } };
    // ADR-0063 — REQ-WORKSPACE-068: a policy change marks settings dirty and is written by Save. The setters do
    // not validate the value: `SkillLoadModeName` is a closed type, and the run host and the writer both reject an
    // unsupported one with REQ-WORKSPACE-068's own sentences, so a bad value cannot reach a file through here.
    case 'skillsEnabled':
      return pending.skills.enabled === change.value ? pending : { ...pending, skills: { ...pending.skills, enabled: change.value } };
    case 'skillLoad':
      return pending.skills.overrides[change.name] === change.value ? pending : { ...pending, skills: { ...pending.skills, overrides: { ...pending.skills.overrides, [change.name]: change.value } } };
    case 'skillInvocation':
      return pending.skills.invocationOverrides[change.name] === change.value ? pending : { ...pending, skills: { ...pending.skills, invocationOverrides: { ...pending.skills.invocationOverrides, [change.name]: change.value } } };
    // PD-WORKSPACE-002 — a per-file switch marks settings dirty and is written by Save. The setter does
    // not validate the value: `InstructionStateName` is a closed type, and the writer rejects an
    // unsupported one, so a bad value cannot reach a file through here.
    case 'dictation':
      return pending.dictation[change.key] === change.value ? pending : { ...pending, dictation: { ...pending.dictation, [change.key]: change.value } };
    case 'instructionToggle':
      return pending.instructions.overrides[change.id] === change.value ? pending : { ...pending, instructions: { overrides: { ...pending.instructions.overrides, [change.id]: change.value } } };
    case 'role': {
      // REQ-CONFIG-259/341: the change lands under its own scope; what the role holds at the other scope is untouched.
      const current: PendingRoleEdit = pending.roles[change.role] ?? {};
      const at: PendingRoleFields = current[change.scope] ?? {};
      if (change.undo !== undefined) {
        // PD-CONFIG-011 revision 2 §2: an undone field leaves no trace, so the form is clean again when it was the only edit.
        const dropped = change.undo === 'model' ? ['model', 'unsetModel'] : ['thinking', 'unsetThinking'];
        const left = Object.fromEntries(Object.entries(at).filter(([key, v]) => v !== undefined && !dropped.includes(key))) as PendingRoleFields;
        const { [change.scope]: _undone, ...otherScope } = current;
        const role: PendingRoleEdit = Object.keys(left).length === 0 ? otherScope : { ...current, [change.scope]: left };
        if (sameValue(current, role)) return pending;
        const { [change.role]: _role, ...otherRoles } = pending.roles;
        return { ...pending, roles: Object.keys(role).length === 0 ? otherRoles : { ...pending.roles, [change.role]: role } };
      }
      const fields: PendingRoleFields = {
        ...at,
        ...(change.model !== undefined ? { model: change.model, unsetModel: false } : {}),
        ...(change.thinking !== undefined ? { thinking: change.thinking, unsetThinking: false } : {}),
        ...(change.unsetModel ? { unsetModel: true } : {}),
        ...(change.unsetThinking ? { unsetThinking: true } : {}),
        ...(change.delegatesTo ? { delegatesTo: change.delegatesTo } : {}),
        ...(change.tools ? { tools: change.tools } : {}),
        // PD-CONFIG-017: the three prompt fields, each held as the change states it (`null` = the key is removed).
        ...(change.systemPrompt !== undefined ? { systemPrompt: change.systemPrompt === '' ? null : change.systemPrompt } : {}),
        ...(change.systemPromptFile !== undefined ? { systemPromptFile: change.systemPromptFile === '' ? null : change.systemPromptFile } : {}),
        ...(change.modelFamilyVariants !== undefined ? { modelFamilyVariants: change.modelFamilyVariants } : {}),
      };
      if (change.delegatesTo === null || change.tools === null || change.takeBack !== undefined) {
        // The last edit of the role going leaves no trace, so the form is clean again and Save writes nothing for it.
        const { delegatesTo, tools, ...rest } = fields;
        const others = Object.fromEntries(Object.entries(rest).filter(([key]) => !(change.takeBack ?? []).includes(key as 'systemPrompt'))) as PendingRoleFields;
        const kept: PendingRoleFields = { ...others, ...(change.delegatesTo !== null && delegatesTo ? { delegatesTo } : {}), ...(change.tools !== null && tools ? { tools } : {}) };
        const { [change.scope]: _dropped, ...otherScope } = current;
        const role: PendingRoleEdit = Object.keys(kept).length === 0 ? otherScope : { ...current, [change.scope]: kept };
        const { [change.role]: _role, ...otherRoles } = pending.roles;
        return { ...pending, roles: Object.keys(role).length === 0 ? otherRoles : { ...pending.roles, [change.role]: role } };
      }
      const next: PendingRoleEdit = { ...current, [change.scope]: fields };
      if (sameValue(current, next)) return pending;
      return { ...pending, roles: { ...pending.roles, [change.role]: next } };
    }
    case 'rolePermission': {
      // PD-CONFIG-015: per-role permission edits in the posture matrix, equality-guarded so re-selecting does not dirty.
      const current = pending.rolePermissions[change.role];
      if (current === undefined) return pending;
      // A value chosen for a removed field is a new override, and takes the removal's place.
      const kept = (['permissionMode', 'readOnly', 'canPublishArtifacts'] as const).reduce(
        (s, field) => ((field === 'permissionMode' ? change.permissionMode !== undefined || change.clearFallback === true : change[field] !== undefined) ? withRemoval(s, field, false) : s),
        current,
      );
      const next: PendingRolePermissions = {
        ...kept,
        ...(change.permissionMode !== undefined ? { permissionMode: change.permissionMode, permissionModeFallback: null } : {}),
        ...(change.clearFallback ? { permissionMode: null, permissionModeFallback: null } : {}),
        ...(change.readOnly !== undefined ? { readOnly: change.readOnly } : {}),
        ...(change.canPublishArtifacts !== undefined ? { canPublishArtifacts: change.canPublishArtifacts } : {}),
      };
      if (sameValue(current, next)) return pending;
      return { ...pending, rolePermissions: { ...pending.rolePermissions, [change.role]: next } };
    }
    case 'rolePermissionRemoval': {
      // PD-CONFIG-015 revision 2 §3: only a value the workspace states is removed; a fallback has its own Reset value.
      const current = pending.rolePermissions[change.role];
      if (current === undefined) return pending;
      const origin = change.field === 'permissionMode' ? current.permissionModeOrigin : change.field === 'readOnly' ? current.readOnlyOrigin : current.canPublishArtifactsOrigin;
      if (change.removed && (origin !== 'workspace' || (change.field === 'permissionMode' && current.permissionModeFallback !== null))) return pending;
      const next = withRemoval(current, change.field, change.removed);
      if (sameValue(current, next)) return pending;
      return { ...pending, rolePermissions: { ...pending.rolePermissions, [change.role]: next } };
    }
  }
}

/**
 * REQ-CONFIG-256: what a save writes — only the keys that differ from the last saved values; a slot only
 * when non-empty, or null where its workspace override is removed (PD-CONFIG-020 clause 3), with its companion where
 * the reasoning then follows the stand-in; a companion set to unset removes the key.
 */
export function savePayload(saved: PendingSettings, pending: PendingSettings): DesktopSavePayload {
  const out: { -readonly [K in keyof DesktopSavePayload]: DesktopSavePayload[K] } = {};
  const slots: Partial<Record<ModelSlotName, string | null>> = {};
  // PD-CONFIG-007: the vocabulary is the contract's (`REASONING_LEVEL_NAMES`), so `off` and `xhigh` travel here too.
  const thinking: Partial<Record<ModelSlotName, ReasoningLevelName | null>> = {};
  for (const slot of EDITABLE_SLOTS) {
    const removed = pending.removedSlots.includes(slot);
    if (removed) slots[slot] = null;
    else if (pending.slots[slot] !== saved.slots[slot] && pending.slots[slot] !== null && pending.slots[slot] !== '') slots[slot] = pending.slots[slot];
    if (removed && pending.removableSlots[slot]?.withReasoning === true) thinking[slot] = null;
    else if (pending.slotThinking[slot] !== saved.slotThinking[slot]) thinking[slot] = (pending.slotThinking[slot] ?? null) as ReasoningLevelName | null;
  }
  if (Object.keys(slots).length > 0) out.slots = slots;
  if (Object.keys(thinking).length > 0) out.slotThinking = thinking;
  const runtime: Record<string, unknown> = {};
  for (const key of Object.keys(pending.runtime) as (keyof PendingSettings['runtime'])[]) if (pending.runtime[key] !== saved.runtime[key]) runtime[key] = pending.runtime[key];
  if (saved.runtimePermissionModeFallback !== null && pending.runtimePermissionModeFallback === null) runtime['permission_mode'] = pending.runtime.permission_mode;
  if (Object.keys(runtime).length > 0) out.runtime = runtime;
  if (pending.circuitBreakerEnabled !== saved.circuitBreakerEnabled) out.circuitBreakerEnabled = pending.circuitBreakerEnabled;
  // PD-ORCH-018 clause 9: sparse, under the file's own key names.
  const review: Record<string, unknown> = {};
  for (const key of Object.keys(pending.circuitBreakerReview) as (keyof CircuitBreakerReviewView)[]) if (pending.circuitBreakerReview[key] !== saved.circuitBreakerReview[key]) review[key] = pending.circuitBreakerReview[key];
  if (Object.keys(review).length > 0) out.circuitBreakerReview = review;
  // PD-TOOLS-022 clause 8: sparse, under the file's own key names.
  const advisor: { enabled?: boolean; max_uses?: number } = {};
  if (pending.advisor.enabled !== saved.advisor.enabled) advisor.enabled = pending.advisor.enabled;
  if (pending.advisor.max_uses !== saved.advisor.max_uses) advisor.max_uses = pending.advisor.max_uses;
  if (Object.keys(advisor).length > 0) out.advisor = advisor;
  if (pending.compressorThresholdPercentage !== saved.compressorThresholdPercentage) out.compressorThresholdPercentage = pending.compressorThresholdPercentage;
  if (pending.delegationStrategy !== saved.delegationStrategy) out.delegationStrategy = pending.delegationStrategy;
  if (pending.contextSize !== saved.contextSize) out.contextSize = pending.contextSize;
  if (pending.moneySlider !== saved.moneySlider) out.moneySlider = pending.moneySlider;
  // REQ-CONFIG-256/472: written per field and under the file's own key names, with unlimited stored as 0 (REQ-CONFIG-172).
  const display: DisplaySavePayload = {};
  if (pending.display.show_tool_results !== saved.display.show_tool_results) display.show_tool_results = pending.display.show_tool_results;
  if (pending.display.show_tool_inputs !== saved.display.show_tool_inputs) display.show_tool_inputs = pending.display.show_tool_inputs;
  if (pending.display.tool_result_lines !== saved.display.tool_result_lines) display.tool_result_max_lines = displayCapToFile(pending.display.tool_result_lines);
  if (pending.display.tool_input_lines !== saved.display.tool_input_lines) display.tool_input_max_lines = displayCapToFile(pending.display.tool_input_lines);
  if (Object.keys(display).length > 0) out.display = display;
  /*
   * REQ-CONFIG-256/258 (ADR-0063): the three `skills` keys, written SPARSELY. Only a mode differing from the
   * baseline lands in a map — EXCEPT where a lower layer states a policy for that skill, in which case the
   * baseline is written out explicitly so the choice the user made in the higher scope is what the merge
   * produces. Omitting it there would silently leave the lower layer's override winning and make returning one
   * skill to the baseline impossible from this screen.
   *
   * `saved` holding a key is exactly "a lower layer states a policy", because the snapshot's maps are the
   * MERGED result: a name present there came from some file. `null` is the writer's delete.
   */
  const skills: SkillsSavePayload = {};
  if (pending.skills.enabled !== saved.skills.enabled) skills.enabled = pending.skills.enabled;
  const overrides: Record<string, SkillLoadModeName | null> = {};
  for (const [name, mode] of Object.entries(pending.skills.overrides)) {
    if (mode === saved.skills.overrides[name]) continue;
    overrides[name] = mode === 'name-only' && saved.skills.overrides[name] === undefined ? null : mode;
  }
  // A skill the file stated and the screen no longer holds: its key is removed.
  for (const name of Object.keys(saved.skills.overrides)) if (pending.skills.overrides[name] === undefined) overrides[name] = null;
  const invocation: Record<string, SkillInvocationModeName | null> = {};
  for (const [name, mode] of Object.entries(pending.skills.invocationOverrides)) {
    if (mode === saved.skills.invocationOverrides[name]) continue;
    invocation[name] = mode === 'default' && saved.skills.invocationOverrides[name] === undefined ? null : mode;
  }
  for (const name of Object.keys(saved.skills.invocationOverrides)) if (pending.skills.invocationOverrides[name] === undefined) invocation[name] = null;
  if (Object.keys(overrides).length > 0) skills.overrides = overrides;
  if (Object.keys(invocation).length > 0) skills.invocationOverrides = invocation;
  if (Object.keys(skills).length > 0) out.skills = skills;
  /*
   * PD-WORKSPACE-002: the `instructions.overrides` map, written SPARSELY on the same terms. Only a state
   * differing from the baseline (`on`) lands in the map — EXCEPT where a lower layer states a policy for
   * that file, in which case the baseline is written out explicitly so the choice the user made in the
   * higher scope is what the merge produces.
   *
   * `saved` holding a key stands in for "a lower layer states a policy": the snapshot's map is the MERGED
   * result, so an identity present there came from *some* file, and the screen cannot see which. It
   * over-approximates in one direction only — a file the WORKSPACE already states gets its baseline
   * written back explicitly instead of its key removed, which leaves the file tidier than it could be and
   * never changes what the merge produces. The skills maps stand on the same proxy (REQ-CONFIG-258), and
   * splitting the two scopes apart in the snapshot is the change that would remove it from both at once.
   * `null` is the writer's delete.
   */
  const instructionOverrides: Record<string, InstructionStateName | null> = {};
  for (const [id, state] of Object.entries(pending.instructions.overrides)) {
    if (state === saved.instructions.overrides[id]) continue;
    instructionOverrides[id] = state === 'on' && saved.instructions.overrides[id] === undefined ? null : state;
  }
  // A file the file stated and the screen no longer holds: its key is removed.
  for (const id of Object.keys(saved.instructions.overrides)) if (pending.instructions.overrides[id] === undefined) instructionOverrides[id] = null;
  if (Object.keys(instructionOverrides).length > 0) out.instructions = { overrides: instructionOverrides };
  // OQ-457: the keys that changed. `backend` and `local_model` always hold a value; an emptied optional key is removed.
  const dictation: Record<string, string | null> = {};
  for (const key of Object.keys(pending.dictation) as (keyof DictationConfigView)[]) if (pending.dictation[key] !== saved.dictation[key]) dictation[key] = pending.dictation[key];
  if (Object.keys(dictation).length > 0) out.dictation = dictation;
  const rolesOut: Record<string, { workspace?: RoleFieldEditsPayload; global?: RoleFieldEditsPayload }> = {};
  const wsStore = compactStoreFields(pending.storeEdits.workspace);
  const globalStore = compactStoreFields(pending.storeEdits.global);
  if (wsStore !== undefined || globalStore !== undefined) {
    const store: StoreSavePayload = {
      ...(wsStore !== undefined ? { workspace: wsStore } : {}),
      ...(globalStore !== undefined ? { global: globalStore } : {}),
    };
    out.store = store;
  }
  if (Object.keys(pending.roles).length > 0) {
    // REQ-CONFIG-259/341: each field's edit travels under the scope it was made at, and the writer applies it at that layer.
    const fieldsOf = (e: PendingRoleFields | undefined): RoleFieldEditsPayload | undefined => (e === undefined ? undefined : {
      ...(e.model !== undefined && !e.unsetModel ? { model: e.model } : {}),
      ...(e.unsetModel ? { unsetModel: true } : {}),
      ...(e.thinking !== undefined && !e.unsetThinking ? { thinking: e.thinking as 'default' } : {}),
      ...(e.unsetThinking ? { unsetThinking: true } : {}),
      // PD-CONFIG-016: the two lists travel whole; an empty one is a stated empty list and is sent as one.
      ...(e.delegatesTo !== undefined ? { delegatesTo: [...e.delegatesTo] } : {}),
      ...(e.tools !== undefined ? { tools: [...e.tools] } : {}),
      // PD-CONFIG-017: `null` (or an emptied field, which the setter maps to `null`) removes the key; a stated string is
      // never empty, so the payload's `.min(1)` holds. The map is sent whole, or removed where the screen means to state
      // no map at all.
      ...(e.systemPrompt !== undefined ? (e.systemPrompt === null || e.systemPrompt === '' ? { unsetSystemPrompt: true } : { systemPrompt: e.systemPrompt }) : {}),
      ...(e.systemPromptFile !== undefined ? (e.systemPromptFile === null || e.systemPromptFile === '' ? { unsetSystemPromptFile: true } : { systemPromptFile: e.systemPromptFile }) : {}),
      ...(e.modelFamilyVariants !== undefined ? (e.modelFamilyVariants === null ? { unsetModelFamilyVariants: true } : { modelFamilyVariants: { ...e.modelFamilyVariants } }) : {}),
    });
    for (const [role, e] of Object.entries(pending.roles)) {
      const w = fieldsOf(e.workspace);
      const g = fieldsOf(e.global);
      rolesOut[role] = { ...(w === undefined ? {} : { workspace: w }), ...(g === undefined ? {} : { global: g }) };
    }
  }
  // PD-CONFIG-015: per-role permission posture edits save sparsely into workspace `agents.yaml` (REQ-CONFIG-053 for global clears).
  for (const [role, p] of Object.entries(pending.rolePermissions)) {
    const s = saved.rolePermissions[role];
    if (s === undefined) continue;
    const perm: { -readonly [K in keyof RoleFieldEditsPayload]: RoleFieldEditsPayload[K] } = {};
    // PD-CONFIG-015 revision 2 §3: a removed field's workspace key is deleted, whatever its value — a `false` over a
    // global `true` included, which no value the switch can take would delete.
    const removed = p.removed ?? [];
    if (removed.includes('permissionMode')) perm.unsetPermissionMode = true;
    else if (p.permissionMode !== s.permissionMode || p.permissionModeFallback !== s.permissionModeFallback) {
      if (p.permissionMode === null) {
        if (s.permissionModeOrigin === 'global') perm.permissionMode = null;
        else perm.unsetPermissionMode = true;
      } else {
        perm.permissionMode = p.permissionMode;
      }
    }
    if (removed.includes('readOnly')) perm.unsetReadOnly = true;
    else if (p.readOnly !== s.readOnly) {
      if (p.readOnly) perm.readOnly = true;
      else if (s.readOnlyOrigin === 'global') perm.readOnly = false;
      else perm.unsetReadOnly = true;
    }
    if (removed.includes('canPublishArtifacts')) perm.unsetCanPublishArtifacts = true;
    else if (p.canPublishArtifacts !== s.canPublishArtifacts) {
      if (p.canPublishArtifacts) perm.canPublishArtifacts = true;
      else if (s.canPublishArtifactsOrigin === 'global') perm.canPublishArtifacts = false;
      else perm.unsetCanPublishArtifacts = true;
    }
    if (Object.keys(perm).length > 0) {
      const existing = rolesOut[role] ?? {};
      rolesOut[role] = { ...existing, workspace: { ...(existing.workspace ?? {}), ...perm } };
    }
  }
  if (Object.keys(rolesOut).length > 0) out.roles = rolesOut;
  return out;
}

/**
 * ADR-0037 Tier B: the live state a run start of this workspace reads — what the screen changed and did not save (REQ-CONFIG-262),
 * and nothing it merely shows, so an untouched page can put no value over a file written since it was read (PD-CONFIG-022).
 */
export function liveStateOf({ saved, pending }: SettingsForm): LiveStatePayload {
  const { slots, runtime, circuitBreakerEnabled, compressorThresholdPercentage, contextSize, delegationStrategy, moneySlider } = savePayload(saved, pending);
  // A null slot is a removal, which counts on Save alone (PD-CONFIG-020 clause 3).
  const picked = Object.fromEntries(Object.entries(slots ?? {}).filter(([, model]) => model !== null));
  return {
    ...(Object.keys(picked).length === 0 ? {} : { slots: picked }), ...(runtime === undefined ? {} : { runtime }),
    ...(circuitBreakerEnabled === undefined ? {} : { circuitBreakerEnabled }), ...(compressorThresholdPercentage === undefined ? {} : { compressorThresholdPercentage }),
    ...(contextSize === undefined ? {} : { contextSize }),
    ...(delegationStrategy === undefined ? {} : { delegationStrategy }), ...(moneySlider === undefined ? {} : { moneySlider }),
  };
}

/** REQ-CONFIG-446: a stored value outside the offered range is shown clamped to the nearest stop, never rewritten. */
export function clampForDisplay(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The inclusive whole-number range a Settings number field is clamped to at the widget (REQ-CONFIG-322, REQ-CONFIG-325). */
export interface NumberRange { readonly min: number; readonly max: number }
/** PD-ORCH-018 clauses 2 and 7: the two review intervals and the redirect limit share this control range. */
export const REVIEW_INTERVAL_RANGE: NumberRange = { min: 1, max: 500 };

/** PD-TOOLS-022 clause 6: the consults one agent may make in a run, as the screen offers them; 0 offers none. */
export const ADVISOR_USES_RANGE: NumberRange = { min: 0, max: 50 };

/** REQ-CONFIG-322: the delegation limits' widget clamps. */
/** PD-ORCH-019 clause 4: three steps; 3 is the no-limit step, and the slider writes nothing above it. */
export const DEPTH_CAP_RANGE: NumberRange = { min: 1, max: 3 };
export const FAN_OUT_RANGE: NumberRange = { min: 1, max: 64 };
/** REQ-CONFIG-325: the two numeric policy limits' widget clamps. */
export const COMPRESSION_THRESHOLD_RANGE: NumberRange = { min: 50, max: 95 };
export const ITERATION_CAP_RANGE: NumberRange = { min: 1, max: 500 };

/**
 * What one keystroke in a clamped Settings number field does — every one of them, since fin34. A whole number within the
 * range is committed as typed, so the field still writes through on value change (REQ-CONFIG-325); any other text — empty,
 * a partial value below the minimum, one past the maximum, a fraction — is held as the field's draft and never committed,
 * so an out-of-range value stays unreachable (REQ-CONFIG-322, REQ-CONFIG-325), until the field loses focus, when
 * `clampedNumberCommit` clamps it. Until fin34 only the improvement analysis timeout held a draft; the other fields clamped
 * every keystroke, so a value whose first digit lies below the minimum could not be typed — "70" into Compression threshold
 * became 50, then 95 (`docs/archive/defects/a-settings-number-field-clamps-every-keystroke-so-some-values-cannot-be-typed.md`).
 */
export function clampedNumberEdit(raw: string, range: NumberRange): { readonly commit: number } | { readonly draft: string } {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isInteger(n) && n >= range.min && n <= range.max ? { commit: n } : { draft: raw };
}

/** The value a held draft commits when its field loses focus: rounded to a whole number and clamped; empty or not a number → the minimum. */
export function clampedNumberCommit(draft: string, range: NumberRange): number {
  const n = draft.trim() === '' ? Number.NaN : Number(draft);
  return clampForDisplay(Number.isFinite(n) ? Math.round(n) : range.min, range.min, range.max);
}

/**
 * The labels Settings renders for the Runtime category and its per-agent timeout control. They are named here, not
 * written inline, because PD-CONFIG-003 revision 3 has the agent surfaces name the control by its path, and "one wording"
 * means the path's segments are exactly what Settings shows (`perAgentTimeoutPath` in `agents.ts`).
 */
export const RUNTIME_CATEGORY_LABEL = () => t('settings.configState.runtime');
export const PER_AGENT_TIMEOUT_LABEL = () => t('settings.configState.perAgentTimeout');

/** PD-CONFIG-003: the per-agent timeout control's widget clamp, in whole minutes. */
export const CHILD_TIMEOUT_MINUTES = { min: 1, max: 240 } as const;

/**
 * PD-CONFIG-003 with REQ-CONFIG-446: the minutes the per-agent timeout control shows for the stored seconds — rounded to a
 * whole minute and clamped to 1–240 for display only; the stored value itself is never rewritten by being shown.
 */
export function timeoutMinutesForDisplay(seconds: number): number {
  return clampForDisplay(Math.round(seconds / 60), CHILD_TIMEOUT_MINUTES.min, CHILD_TIMEOUT_MINUTES.max);
}

/** PD-CONFIG-003: the seconds a user's entry stores — whole minutes clamped to 1–240, times 60. */
export function timeoutSecondsFromInput(value: number): number {
  const minutes = Number.isFinite(value) ? Math.round(value) : CHILD_TIMEOUT_MINUTES.min;
  return clampForDisplay(minutes, CHILD_TIMEOUT_MINUTES.min, CHILD_TIMEOUT_MINUTES.max) * 60;
}

/**
 * PD-CONFIG-003: the line beneath the control when the stored seconds are not what it shows (a value that is not a whole
 * minute, or one outside 60–14,400 s): the exact figure, kept until the field is changed. `null` when the control shows it,
 * and `null` once the field holds an edit (`pending` differs from `stored`): the stored value is kept only until then.
 *
 * `stored` is the saved configuration's value (the snapshot's), never the form's pending one, which is not stored until
 * Save (REQ-CONFIG-419). Until 2026-10-15 both this line and the field's description read the pending value, so an unsaved
 * edit was described as stored
 * (`docs/archive/defects/a-runtime-timeout-fields-description-states-an-unsaved-value-as-stored.md`).
 */
export function storedTimeoutNote(stored: number, pending: number = stored): string | null {
  return pending !== stored || timeoutMinutesForDisplay(stored) * 60 === stored ? null : storedSecondsLine(stored);
}

/** REQ-CONFIG-446's stated value, one wording for both timeout controls (PD-CONFIG-003 and its revision 2). */
function storedSecondsLine(seconds: number): string {
  return t('settings.configState.storedAsSecondsKeptUntilYou', { seconds });
}

/**
 * REQ-CONFIG-446 with REQ-CONFIG-419: the description both timeout fields carry for assistive technology — the stored seconds,
 * read from the saved configuration and never from an unsaved edit, which the field itself already shows.
 */
export function storedSecondsDescription(stored: number): string {
  return t('settings.configState.storedAsSeconds', { stored });
}

/** PD-CONFIG-003 revision 2: the improvement analysis timeout control's widget clamp, in whole seconds. */
export const IMPROVEMENT_TIMEOUT_SECONDS = { min: 10, max: 600 } as const;

/**
 * PD-CONFIG-003 revision 2 with REQ-CONFIG-446: the seconds the improvement analysis timeout control shows — clamped to 10–600
 * for display only; the stored value itself is never rewritten by being shown.
 */
export function improvementTimeoutForDisplay(seconds: number): number {
  return clampForDisplay(seconds, IMPROVEMENT_TIMEOUT_SECONDS.min, IMPROVEMENT_TIMEOUT_SECONDS.max);
}

/** PD-CONFIG-003 revision 2: the seconds a user's entry stores — whole seconds clamped to 10–600. */
export function improvementTimeoutFromInput(value: number): number {
  const seconds = Number.isFinite(value) ? Math.round(value) : IMPROVEMENT_TIMEOUT_SECONDS.min;
  return clampForDisplay(seconds, IMPROVEMENT_TIMEOUT_SECONDS.min, IMPROVEMENT_TIMEOUT_SECONDS.max);
}

/**
 * PD-CONFIG-003 revision 2: what one keystroke in the control does. A whole number within 10–600 is committed as typed; any
 * other text is held as the field's draft and committed, clamped, when the field loses focus (`improvementTimeoutFromInput`).
 * Clamping every keystroke made a value whose first digit lies below 10 untypable — "120" became 10, then 102, then 600 —
 * found by driving the built app.
 */
export function improvementTimeoutEdit(raw: string): { readonly commit: number } | { readonly draft: string } {
  return clampedNumberEdit(raw, IMPROVEMENT_TIMEOUT_SECONDS);
}

/**
 * PD-CONFIG-003 revision 2: the line beneath the control when the stored seconds lie outside 10–600; `null` when it shows them,
 * and `null` once the field holds an edit. `stored` is the saved value, as for `storedTimeoutNote`.
 */
export function storedImprovementTimeoutNote(stored: number, pending: number = stored): string | null {
  return pending !== stored || improvementTimeoutForDisplay(stored) === stored ? null : storedSecondsLine(stored);
}

const STORE_RULE_META: readonly { readonly key: StoreRuleKey; readonly unsetKey: keyof PendingStoreFields; readonly label: string }[] = [
  { key: 'checkpointsEnabled', unsetKey: 'unsetCheckpointsEnabled', get label() { return t('common.automaticCheckpoints'); } },
  { key: 'checkpointsMaxPerSession', unsetKey: 'unsetCheckpointsMaxPerSession', get label() { return t('common.checkpointsPerSession'); } },
  { key: 'checkpointsIncludeUntracked', unsetKey: 'unsetCheckpointsIncludeUntracked', get label() { return t('common.includeUntrackedFiles'); } },
  { key: 'worktreeStorageSubpath', unsetKey: 'unsetWorktreeStorageSubpath', get label() { return t('common.worktreeStorageFolder'); } },
  { key: 'eventRetentionPerSession', unsetKey: 'unsetEventRetentionPerSession', get label() { return t('common.eventsPerSession'); } },
  { key: 'sessionLogLevel', unsetKey: 'unsetSessionLogLevel', get label() { return t('common.sessionLogVerbosity'); } },
];

function compactStoreFields(fields: PendingStoreFields | undefined): PendingStoreFields | undefined {
  if (fields === undefined) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    if (k.startsWith('unset') && v !== true) continue;
    out[k] = v;
  }
  return Object.keys(out).length > 0 ? (out) : undefined;
}

/** PD-SESSION-006: resolved and per-scope raw values for the six Settings › Session store rules, with defaults fallback. */
export function storeConfigOf(snapshot: ConfigSnapshot | null): StoreConfigView {
  if (snapshot?.storeConfig !== undefined) return snapshot.storeConfig;
  return {
    resolved: {
      ...STORE_CONFIG_DEFAULT,
      worktreeStorageSubpath: snapshot?.worktreeStorageSubpath ?? STORE_CONFIG_DEFAULT.worktreeStorageSubpath,
    },
    workspace: {},
    global: {},
  };
}

function applyScopeOverlay(base: StoreConfigScope, edit: PendingStoreFields | undefined): StoreConfigScope {
  if (edit === undefined) return base;
  const out: Record<string, unknown> = { ...base };
  for (const { key, unsetKey } of STORE_RULE_META) {
    if (edit[unsetKey] === true) delete out[key];
    else if (edit[key] !== undefined) out[key] = edit[key];
  }
  return out;
}

export interface StoreEffectiveState {
  readonly workspace: StoreConfigScope;
  readonly global: StoreConfigScope;
  readonly resolved: StoreConfigResolved;
  readonly origins: Readonly<Record<StoreRuleKey, 'workspace' | 'global' | 'default'>>;
  readonly pendingKeys: ReadonlySet<StoreRuleKey>;
  readonly workspaceDirty: boolean;
  readonly globalDirty: boolean;
}

/** PD-SESSION-006: effective store rule values, per-field origin, and dirty tracking across workspace and global scopes. */
export function storeEffectiveState(snapshot: ConfigSnapshot | null, pending: PendingSettings | null): StoreEffectiveState {
  const sc = storeConfigOf(snapshot);
  const wsEdit = compactStoreFields(pending?.storeEdits.workspace);
  const glEdit = compactStoreFields(pending?.storeEdits.global);
  const workspace = applyScopeOverlay(sc.workspace, wsEdit);
  const global = applyScopeOverlay(sc.global, glEdit);
  const resolved = {} as Record<StoreRuleKey, unknown>;
  const origins = {} as Record<StoreRuleKey, 'workspace' | 'global' | 'default'>;
  const pendingKeys = new Set<StoreRuleKey>();
  for (const { key, unsetKey } of STORE_RULE_META) {
    if (workspace[key] !== undefined) {
      resolved[key] = workspace[key];
      origins[key] = 'workspace';
    } else if (global[key] !== undefined) {
      resolved[key] = global[key];
      origins[key] = 'global';
    } else {
      resolved[key] = STORE_CONFIG_DEFAULT[key];
      origins[key] = 'default';
    }
    if (wsEdit?.[key] !== undefined || wsEdit?.[unsetKey] === true || glEdit?.[key] !== undefined || glEdit?.[unsetKey] === true) {
      pendingKeys.add(key);
    }
  }
  return {
    workspace,
    global,
    resolved: resolved as unknown as StoreConfigResolved,
    origins,
    pendingKeys,
    workspaceDirty: wsEdit !== undefined,
    globalDirty: glEdit !== undefined,
  };
}

/** PD-SESSION-006: compute the next `PendingStoreFields` for one scope after editing one rule to `value`. */
export function storeFieldUpdate<K extends StoreRuleKey>(
  snapshot: ConfigSnapshot | null,
  pending: PendingSettings,
  scope: 'workspace' | 'global',
  key: K,
  value: StoreConfigResolved[K],
): PendingStoreFields {
  const sc = storeConfigOf(snapshot);
  const meta = STORE_RULE_META.find((m) => m.key === key)!;
  const origAtScope = sc[scope][key];
  const effGlobal = applyScopeOverlay(sc.global, compactStoreFields(pending.storeEdits.global));
  const belowValue = scope === 'workspace'
    ? (effGlobal[key] !== undefined ? effGlobal[key] : STORE_CONFIG_DEFAULT[key])
    : STORE_CONFIG_DEFAULT[key];
  const next: Record<string, unknown> = { ...(pending.storeEdits[scope] ?? {}) };
  delete next[meta.key];
  delete next[meta.unsetKey];
  if (origAtScope !== undefined && Object.is(value, origAtScope)) {
    // Matches what this scope already holds on disk — no edit needed.
  } else if (origAtScope === undefined && Object.is(value, belowValue)) {
    // Scope does not state this key and value matches what is inherited from below.
  } else if (origAtScope !== undefined && Object.is(value, belowValue)) {
    // Removing this scope's override restores the inherited/default value cleanly.
    next[meta.unsetKey] = true;
  } else {
    next[meta.key] = value;
  }
  return compactStoreFields(next) ?? {};
}

/** PD-SESSION-006: compute the `PendingStoreFields` that resets all six rules in `scope` back to built-in defaults. */
export function storeResetScopeFields(
  snapshot: ConfigSnapshot | null,
  pending: PendingSettings,
  scope: 'workspace' | 'global',
): PendingStoreFields {
  const sc = storeConfigOf(snapshot);
  const effGlobal = applyScopeOverlay(sc.global, compactStoreFields(pending.storeEdits.global));
  let working = pending;
  let fields: PendingStoreFields = {};
  for (const { key } of STORE_RULE_META) {
    // Reset restores what the scope would hold if it stated nothing — the global configuration's value for the
    // workspace scope, the built-in default for global — and not the built-in default unconditionally: pinning
    // the default in the workspace scope would stop a global choice from applying to this workspace, which is a
    // change the user did not ask for. storeFieldUpdate unsets an override that reaches the inherited value.
    const inherited = scope === 'workspace'
      ? (effGlobal[key] !== undefined ? effGlobal[key] : STORE_CONFIG_DEFAULT[key])
      : STORE_CONFIG_DEFAULT[key];
    fields = storeFieldUpdate(snapshot, working, scope, key, inherited);
    working = applyChange(working, { kind: 'store', scope, fields });
  }
  return fields;
}

function formatStoreRuleValue(key: StoreRuleKey, value: StoreConfigResolved[StoreRuleKey]): string {
  if (key === 'checkpointsEnabled') return value === null ? t('settings.configState.isolated') : value === true ? t('settings.configState.all') : t('common.off');
  if (key === 'checkpointsIncludeUntracked') return value === true ? t('settings.configState.on') : t('common.off');
  if (key === 'eventRetentionPerSession') return value === 0 ? t('settings.configState.unlimited') : String(value);
  return String(value);
}

/** PD-SESSION-006: pending human-readable diffs for Settings › Session store's summary strip. */
export function storePendingDiffs(snapshot: ConfigSnapshot | null, pending: PendingSettings | null): readonly StorePendingDiff[] {
  if (pending === null) return [];
  const sc = storeConfigOf(snapshot);
  const eff = storeEffectiveState(snapshot, pending);
  const out: StorePendingDiff[] = [];
  for (const { key, label } of STORE_RULE_META) {
    if (!eff.pendingKeys.has(key)) continue;
    const before = formatStoreRuleValue(key, sc.resolved[key]);
    const after = formatStoreRuleValue(key, eff.resolved[key]);
    out.push({ key, label, before, after });
  }
  return out;
}

/** PD-SESSION-006: the sentence Save refuses with when a pending Session store value would fail the loader, or null. */
export function storeSaveProblem(pending: PendingSettings): string | null {
  for (const scope of ['workspace', 'global'] as const) {
    const edit = pending.storeEdits[scope];
    if (edit === undefined) continue;
    if (edit.checkpointsMaxPerSession !== undefined && (!Number.isInteger(edit.checkpointsMaxPerSession) || edit.checkpointsMaxPerSession < 1)) {
      return t('settings.configState.checkpointsPerSessionMustBeA');
    }
    if (edit.worktreeStorageSubpath !== undefined) {
      const problem = worktreeSubpathProblem(edit.worktreeStorageSubpath);
      if (problem !== null) return t('settings.configState.worktreeStorageFolder', { problem });
    }
    if (edit.eventRetentionPerSession !== undefined && (!Number.isInteger(edit.eventRetentionPerSession) || edit.eventRetentionPerSession < 0)) {
      return t('settings.configState.eventsPerSessionMustBeA');
    }
    if (edit.sessionLogLevel !== undefined && edit.sessionLogLevel.trim() === '') {
      return t('settings.configState.sessionLogVerbosityMustNotBe');
    }
  }
  return null;
}

/** PD-CONFIG-005: the sentence Save refuses with when a dictation value would fail the loader, or null. */
export function dictationSaveProblem(pending: PendingSettings): string | null {
  const labels = { local_model: t('settings.configState.dictationLocalModelName'), base_url: t('settings.configState.dictationBaseURL'), language: t('settings.configState.dictationLanguage') } as const;
  for (const key of ['local_model', 'base_url', 'language'] as const) {
    const problem = dictationFieldProblem(key, pending.dictation[key]);
    if (problem !== null) return `${labels[key]} ${problem}.`;
  }
  return null;
}

/**
 * PD-CONFIG-021 / REQ-CONFIG-334: a model picked for a slot of a profile. Where it does not offer the strength in force, the
 * profile states the provider's default (null): leaving the key out would put the inherited strength back on the new model.
 */
export function applyProfileSlot(agents: Record<string, unknown>, change: Extract<PendingChange, { kind: 'slot' }>): void {
  if (change.value) agents[change.slot] = change.value;
  else delete agents[change.slot];
  if (change.clears != null) agents[change.slot + '_thinking'] = null;
}
