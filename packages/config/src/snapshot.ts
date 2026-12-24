import { profileStamp, writeProfileChange } from './profile-write.js';
import { resolve } from 'node:path';
import { exportRunProfile, readProfileCatalog } from './profile-catalog.js';
import { selectRunProfile } from './run-profiles.js';
import { homedir } from 'node:os';
import { declaredToolsOf, DICTATION_CONFIG_DEFAULT, INSTRUCTIONS_CONFIG_DEFAULT, SKILLS_CONFIG_DEFAULT, STORE_CONFIG_DEFAULT, VERIFIER_CONFIG_DEFAULT, type ConfigSnapshot, type DesktopSavePayload, type RoleFieldEditsPayload, type StoreConfigScope } from '@rotaris/contracts';
import type { Timers } from '@rotaris/kernel';
import { PERSONA_SYNTHETIC_PREFIX, STARTUP_SLOT_PREFIX } from './keys.js';
import { isPlainMap, type PlainMap } from './merge.js';
import { capabilityLevelsForEntry } from './project-settings.js';
import { offeredReasoningLevels } from './sections/models.js';
import { COMPRESSOR_DEFAULTS, modelContextOf } from './sections/compressor.js';
import { loadConfiguration, scopeFiles, type LoadedConfiguration } from './load.js';
import { rolePreferences, slotPreferences } from './preferences.js';
import { RUNTIME_DEFAULTS, runtimePermissionModeFallbackOf } from './sections/runtime.js';
import { DISPLAY_DEFAULTS } from './display-section.js';
import { CIRCUIT_BREAKER_DEFAULTS } from './circuit-breaker-section.js';
import { ADVISOR_DEFAULTS } from './sections/advisor.js';
import { renderFatal, signInReferences } from './validate.js';
import { syntheticOriginOf } from './slots.js';
import { moneyLeversOf } from './money-slider.js'; // PD-ORCH-021
import { discoverInstructionFiles, WORKSPACE_INSTRUCTION_FILE_NAMES } from './instructions.js';
import { restoreConfigText, saveDesktop, writeConfigFields, writeConfigKey, type DesktopSave, type RoleEdit, type RoleFieldEdits, type WriteRefusal } from './writers.js';

/**
 * ADR-0037 Tier A, the workspace service's side: read the projection the Settings screen consumes
 * (REQ-CONFIG-279, "the screen never names a file"), commit a save or a per-field write, and load again.
 * The projection also carries the Instructions inventory (REQ-CONFIG-277, narrowed by PD-WORKSPACE-002),
 * which is a presence check over the workspace, the global directory and the home- and machine-wide
 * bases rather than anything the configuration states — it rides here because the screen reads one shape.
 */

/** PD-WORKSPACE-002: the workspace instruction files, in discovery order. Kept for callers naming the workspace vocabulary. */
export const INSTRUCTION_FILE_NAMES = [...WORKSPACE_INSTRUCTION_FILE_NAMES] as const;

export interface InstructionSnapshotEnv {
  /** The Rotaris global configuration directory; absent means the global base is skipped. */
  readonly globalDir?: string | undefined;
  /** The operator's home; defaults to this process's, so unit tests pass an isolated one. */
  readonly home?: string | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  /** The machine-wide base's directory; `/etc/codex` unless a verification seam names another (`InstructionDiscoveryEnv`). */
  readonly machineDir?: string | undefined;
}

/**
 * PD-WORKSPACE-002: the Instructions inventory — every present instruction file in discovery order,
 * each described by its stable identity, file name, source label and absolute path, empty without a
 * workspace. A directory carrying one of the names is not an instruction file and is not listed;
 * anything unreadable reads as absent, which is what the empty state already says in words.
 */
export function instructionFiles(workspaceRoot: string, env: InstructionSnapshotEnv = {}): { id: string; name: string; path: string; source: string }[] {
  if (workspaceRoot.trim() === '') return [];
  return discoverInstructionFiles({
    workspaceRoot,
    globalDir: env.globalDir ?? '',
    home: env.home ?? homedir(),
    platform: env.platform ?? process.platform,
    machineDir: env.machineDir,
  });
}

/** PD-WORKSPACE-002: the on/off state of one inventoried file under the master switch and its policy. */
export function instructionEnabled(master: boolean, overrides: Readonly<Record<string, string>>, id: string): boolean {
  return master && (overrides[id] ?? 'on') === 'on';
}

/** PD-SESSION-006: read one scope's raw stated values for the six Settings › Session store keys. */
function rawStoreScopeOf(raw: PlainMap | null): StoreConfigScope {
  if (!raw) return {};
  const out: {
    checkpointsEnabled?: boolean | null;
    checkpointsMaxPerSession?: number;
    checkpointsIncludeUntracked?: boolean;
    worktreeStorageSubpath?: string;
    eventRetentionPerSession?: number;
    sessionLogLevel?: string;
  } = {};
  if (isPlainMap(raw['checkpoints'])) {
    const cp = raw['checkpoints'];
    if (Object.hasOwn(cp, 'enabled') && (typeof cp['enabled'] === 'boolean' || cp['enabled'] === null)) out.checkpointsEnabled = cp['enabled'];
    if (typeof cp['max_per_session'] === 'number' && Number.isInteger(cp['max_per_session']) && cp['max_per_session'] >= 1) out.checkpointsMaxPerSession = cp['max_per_session'];
    if (typeof cp['include_untracked'] === 'boolean') out.checkpointsIncludeUntracked = cp['include_untracked'];
  }
  if (typeof raw['worktree_storage_subpath'] === 'string' && raw['worktree_storage_subpath'].trim() !== '') {
    out.worktreeStorageSubpath = raw['worktree_storage_subpath'].trim();
  }
  if (isPlainMap(raw['runtime'])) {
    const rt = raw['runtime'];
    if (typeof rt['event_retention_per_session'] === 'number' && Number.isInteger(rt['event_retention_per_session']) && rt['event_retention_per_session'] >= 0) out.eventRetentionPerSession = rt['event_retention_per_session'];
    if (typeof rt['session_log_level'] === 'string' && rt['session_log_level'].trim() !== '') out.sessionLogLevel = rt['session_log_level'];
  }
  return out;
}

/** PD-MONITOR-014 clause 1: the scope whose file states `compressor.default_threshold`, the workspace's winning. */
function contextSizeOriginOf(cfg: LoadedConfiguration): 'default' | 'global' | 'workspace' {
  const states = (raw: PlainMap | null): boolean => raw !== null && isPlainMap(raw['compressor']) && raw['compressor']['default_threshold'] !== undefined;
  return states(cfg.raw.workspace.agents) ? 'workspace' : states(cfg.raw.global.agents) ? 'global' : 'default';
}

export function snapshotOf(cfg: LoadedConfiguration, env: InstructionSnapshotEnv = {}): ConfigSnapshot {
  const rawRuntimeOf = (raw: PlainMap | null): Record<string, unknown> | null => (raw && isPlainMap(raw['runtime']) ? (raw['runtime']) : null);
  const discovered = instructionFiles(cfg.workspaceRoot, { ...env, globalDir: env.globalDir ?? cfg.files.global.dir });
  // REQ-CONFIG-332: the offered levels of each CONFIGURED model — the same real keys `models` lists (synthetic entries
  // excluded, and every slot value an editor holds is the unwrapped key), each computed by the one rule the loader and
  // the catalogue share (`offeredReasoningLevels`), so the screen and the loader can never disagree.
  const modelKeys = Object.keys(cfg.models).filter((name) => !name.startsWith(STARTUP_SLOT_PREFIX) && !name.startsWith(PERSONA_SYNTHETIC_PREFIX)).sort();
  const references = signInReferencesOf(cfg);
  return {
    workspaceRoot: cfg.workspaceRoot,
    loadOk: true,
    fatal: null,
    // REQ-CONFIG-063 / REQ-CHAT-006 / REQ-CHAT-009: the configured default role, so the composer's chips can name
    // what the NEXT run starts as (there is no session yet to read it from). Shipped default `orchestrator`.
    defaultPersona: cfg.defaultPersona,
    slots: slotPreferences(cfg).map((p) => ({ slot: p.slot, value: p.value, origin: p.origin, thinking: p.thinking, thinkingOrigin: p.thinkingOrigin, follows: p.follows, afterRemoval: p.afterRemoval === null ? null : { ...p.afterRemoval } })),
    models: modelKeys,
    // PD-CONFIG-020 clause 4: the sign-in provider each configured model is leased under, which Settings › Models reads.
    modelProviders: Object.fromEntries(modelKeys.map((key) => [key, cfg.models[key]!.auth_provider ?? null])),
    imageInputModels: modelKeys.filter((name) => cfg.models[name]!.accepts_image_input),
    modelReasoning: Object.fromEntries(modelKeys.map((key) => [key, [...offeredReasoningLevels(cfg.models[key]!, capabilityLevelsForEntry(key, cfg.models[key]!, cfg.snapshotCapabilities))]])),
    // PD-CONFIG-016: the Delegation matrix reads four more facts of each role than the Personas table does — the two
    // lists it writes (`delegatesTo`, `tools`), the per-child narrowing it marks (`toolRestrictions`) and the posture it
    // states beside an edge. All four are the loader's own reading; the surface composes none of them itself.
    roles: rolePreferences(cfg).map((r) => ({
      role: r.role, rawModel: r.rawModel, modelOrigin: r.modelOrigin, effectiveModel: r.effectiveModel, inherited: r.inherited, builtInDefault: r.builtInDefault,
      rawThinking: r.rawThinking, thinkingOrigin: r.thinkingOrigin, tier: r.tier, tools: [...r.tools], declaredTools: [...declaredToolsOf(r.role, r.tools)],
      permissionMode: r.permissionMode, permissionModeOrigin: r.permissionModeOrigin, permissionModeFallback: r.permissionModeFallback,
      readOnly: r.readOnly, readOnlyOrigin: r.readOnlyOrigin, canPublishArtifacts: r.canPublishArtifacts, canPublishArtifactsOrigin: r.canPublishArtifactsOrigin,
      toolRestrictions: r.toolRestrictions ? Object.fromEntries(Object.entries(r.toolRestrictions).map(([k, v]) => [k, [...v]])) : null, toolRestrictionsOrigin: r.toolRestrictionsOrigin, purpose: r.purpose,
      delegatesTo: [...r.delegatesTo], coordinatorOnly: r.coordinatorOnly,
      // PD-CONFIG-017: the three prompt fields (REQ-CONFIG-100) the Instructions flow draws and writes. The variants
      // map is copied so a surface cannot hold the loader's own record.
      systemPrompt: r.systemPrompt, systemPromptFile: r.systemPromptFile,
      modelFamilyVariants: r.modelFamilyVariants === null ? null : { ...r.modelFamilyVariants },
    })),

    runtime: {
      max_depth: cfg.runtime.max_depth, max_active_children: cfg.runtime.max_active_children, child_timeout: cfg.runtime.child_timeout, max_iterations: cfg.runtime.max_iterations,
      allow_outside_workspace: cfg.runtime.allow_outside_workspace, permission_mode: cfg.runtime.permission_mode,
      permissionModeFallback: runtimePermissionModeFallbackOf(isPlainMap(cfg.merged['runtime']) ? cfg.merged['runtime']['permission_mode'] : undefined),
      improvement_collector_enabled: cfg.runtime.improvement_collector_enabled, improvement_collector_timeout: cfg.runtime.improvement_collector_timeout, retrospective_timeout: cfg.runtime.retrospective_timeout, keep_going: cfg.runtime.keep_going, run_start_mode: cfg.runtime.run_start_mode,
      memory_diagnostics_enabled: cfg.runtime.memory_diagnostics_enabled,
      // REQ-SANDBOX-113 (Part AR): all six, so the runtime section can edit them.
      sandbox_mode: cfg.runtime.sandbox_mode, sandbox_writable_roots: [...cfg.runtime.sandbox_writable_roots],
      sandbox_allow_network: cfg.runtime.sandbox_allow_network, network_egress_policy: cfg.runtime.network_egress_policy,
      network_allowed_hosts: [...cfg.runtime.network_allowed_hosts], network_denied_hosts: [...cfg.runtime.network_denied_hosts],
      // PD-CONFIG-019 (R-157): the three READ fields Settings › Tools' board states as the run's — the roots a read
      // outside the fence is allowed from (REQ-CONFIG-468), the per-call tool timeout (REQ-CONFIG-115) and the
      // approval/question wait (REQ-CONFIG-126). The loader reads them; the desktop save does not write them.
      additional_read_only_roots: [...cfg.runtime.additional_read_only_roots], tool_call_timeout: cfg.runtime.tool_call_timeout,
      approval_timeout_seconds: cfg.runtime.approval_timeout_seconds,
    },
    rawRuntime: { workspace: rawRuntimeOf(cfg.raw.workspace.agents), global: rawRuntimeOf(cfg.raw.global.agents) },
    circuitBreakerEnabled: cfg.circuitBreaker.enabled,
    // PD-ORCH-018 clause 9: the review settings, as resolved.
    circuitBreakerReview: {
      review_mode: cfg.circuitBreaker.review_mode, review_interval_tool_calls: cfg.circuitBreaker.review_interval_tool_calls,
      review_interval_messages: cfg.circuitBreaker.review_interval_messages, max_redirects: cfg.circuitBreaker.max_redirects, escalation: cfg.circuitBreaker.escalation, model: statedBreakerModel(cfg),
    },
    // PD-TOOLS-022 clause 8.
    advisor: { ...cfg.advisor },
    // PD-CONFIG-018: the `verifier:` section, resolved — the checks and the five judgments Settings › Review draws.
    verifier: { ...cfg.verifier, checks: cfg.verifier.checks.map((c) => ({ ...c })) },
    compressorThresholdPercentage: cfg.compressor.threshold_percentage,
    // PD-MONITOR-014: the default context size with its scope, and each configured model's maximum and size.
    contextSize: { size: cfg.compressor.default_threshold > 0 ? cfg.compressor.default_threshold : COMPRESSOR_DEFAULTS.default_threshold, origin: contextSizeOriginOf(cfg) },
    modelContext: Object.fromEntries(modelKeys.map((key) => [key, modelContextOf(cfg.compressor, cfg.models[key]!)])),
    compressorModel: cfg.compressor.model,
    // REQ-CHAT-166 (Part Z): the transcript reads its caps from the same snapshot the settings screen does.
    display: { ...cfg.display },
    // PD-WORKSPACE-002: every present file with its on/off state under the master switch and its policy.
    instructions: discovered.map((f) => ({ ...f, enabled: instructionEnabled(cfg.injectAgentsMd, cfg.instructions.overrides as Readonly<Record<string, string>>, f.id) })),
    // REQ-CONFIG-166..169 (ADR-0063): the policy the Settings selectors edit. The discovered skills ride a
    // different answer (`skills.read`), because they are read from disk on a different schedule.
    skills: { enabled: cfg.skills.enabled, overrides: { ...cfg.skills.overrides }, invocation_overrides: { ...cfg.skills.invocation_overrides } },
    // PD-WORKSPACE-002: the per-file policy the Instructions switches edit, and REQ-WORKSPACE-048's
    // master switch beside it, so the screen can tell "this file is off" from "injection is off".
    instructionsPolicy: { overrides: { ...cfg.instructions.overrides } },
    // OQ-457, PD-CONFIG-010: never a credential; the endpoint's bearer is a stored credential of its own, read in main.
    dictation: { ...cfg.dictation },
    injectAgentsMd: cfg.injectAgentsMd,
    // REQ-GIT-073 / REQ-CONFIG-068: main sends it on an isolated start's `worktree.create` (REQ-GIT-005).
    worktreeStorageSubpath: cfg.worktreeStorageSubpath,
    storeConfig: {
      resolved: {
        checkpointsEnabled: cfg.checkpoints.enabled,
        checkpointsMaxPerSession: cfg.checkpoints.max_per_session,
        checkpointsIncludeUntracked: cfg.checkpoints.include_untracked,
        worktreeStorageSubpath: cfg.worktreeStorageSubpath,
        eventRetentionPerSession: cfg.runtime.event_retention_per_session,
        sessionLogLevel: cfg.runtime.session_log_level,
      },
      workspace: rawStoreScopeOf(cfg.raw.workspace.agents),
      global: rawStoreScopeOf(cfg.raw.global.agents),
    },
    delegationStrategy: cfg.delegationStrategy,
    // PD-ORCH-021: the default stop, and the levers the composer's preview resolves a stop over.
    moneySlider: { stop: cfg.moneySlider.stop, origin: cfg.moneySlider.origin },
    moneyLevers: moneyLeversOf(cfg),
    referential: cfg.referential.filter((message) => !references.copies.has(message)),
    signInReferences: references.listed,
    warnings: [...cfg.warnings],
    files: { workspace: cfg.files.workspace.agents, global: cfg.files.global.agents },
  };
}

/**
 * PD-CONFIG-020 clause 5: the referential messages that say only that a model's sign-in provider is not authenticated, each
 * with its provider, by the rule that wrote them (`signInReferences`), never by reading a sentence back. A loader-owned
 * synthetic copy (REQ-CONFIG-081) carries its original's provider, so its message says again what the original's says:
 * where the original's stands in the list, the copy's is left out of the snapshot. The run host reads the loader's own list.
 */
function signInReferencesOf(cfg: LoadedConfiguration): { readonly listed: Record<string, string>; readonly copies: ReadonlySet<string> } {
  const all = signInReferences(cfg.models, cfg.authenticatedProviders).filter((r) => cfg.referential.includes(r.message));
  const providerOf = new Map(all.map((r) => [r.model, r.provider]));
  const copies = new Set(all.filter((r) => {
    const original = syntheticOriginOf(r.model, cfg.syntheticOrigins);
    return original !== r.model && providerOf.get(original) === r.provider;
  }).map((r) => r.message));
  return { listed: Object.fromEntries(all.filter((r) => !copies.has(r.message)).map((r) => [r.message, r.provider])), copies };
}

/** REQ-CONFIG-478: a snapshot that carries the fatal report so the screen can say what to change. */
export function fatalSnapshot(globalDir: string, workspaceRoot: string, report: string, env: InstructionSnapshotEnv = {}): ConfigSnapshot {
  const files = scopeFiles(globalDir, workspaceRoot);
  return {
    workspaceRoot, loadOk: false, fatal: report,
    // The loader's own shipped default for a file that could not be read (REQ-CONFIG-063), never an empty string:
    // the chip still names the role a run would start as once the configuration is repaired.
    defaultPersona: 'orchestrator',
    slots: [], models: [], modelProviders: {}, imageInputModels: [], modelReasoning: {}, roles: [],
    runtime: {
      max_depth: RUNTIME_DEFAULTS.max_depth, max_active_children: RUNTIME_DEFAULTS.max_active_children, child_timeout: RUNTIME_DEFAULTS.child_timeout, max_iterations: RUNTIME_DEFAULTS.max_iterations,
      allow_outside_workspace: RUNTIME_DEFAULTS.allow_outside_workspace, permission_mode: RUNTIME_DEFAULTS.permission_mode, permissionModeFallback: null,
      improvement_collector_enabled: RUNTIME_DEFAULTS.improvement_collector_enabled, improvement_collector_timeout: RUNTIME_DEFAULTS.improvement_collector_timeout, retrospective_timeout: RUNTIME_DEFAULTS.retrospective_timeout, keep_going: RUNTIME_DEFAULTS.keep_going, run_start_mode: RUNTIME_DEFAULTS.run_start_mode,
      memory_diagnostics_enabled: RUNTIME_DEFAULTS.memory_diagnostics_enabled,
      sandbox_mode: RUNTIME_DEFAULTS.sandbox_mode, sandbox_writable_roots: [...RUNTIME_DEFAULTS.sandbox_writable_roots],
      sandbox_allow_network: RUNTIME_DEFAULTS.sandbox_allow_network, network_egress_policy: RUNTIME_DEFAULTS.network_egress_policy,
      network_allowed_hosts: [...RUNTIME_DEFAULTS.network_allowed_hosts], network_denied_hosts: [...RUNTIME_DEFAULTS.network_denied_hosts],
      // PD-CONFIG-019: the three read fields, from the same defaults (a fatal snapshot still names the run's policy).
      additional_read_only_roots: [...RUNTIME_DEFAULTS.additional_read_only_roots], tool_call_timeout: RUNTIME_DEFAULTS.tool_call_timeout,
      approval_timeout_seconds: RUNTIME_DEFAULTS.approval_timeout_seconds,
    },
    rawRuntime: { workspace: null, global: null },
    circuitBreakerEnabled: true,
    circuitBreakerReview: {
      review_mode: CIRCUIT_BREAKER_DEFAULTS.review_mode, review_interval_tool_calls: CIRCUIT_BREAKER_DEFAULTS.review_interval_tool_calls,
      review_interval_messages: CIRCUIT_BREAKER_DEFAULTS.review_interval_messages, max_redirects: CIRCUIT_BREAKER_DEFAULTS.max_redirects, escalation: CIRCUIT_BREAKER_DEFAULTS.escalation, model: CIRCUIT_BREAKER_DEFAULTS.model,
    },
    advisor: { ...ADVISOR_DEFAULTS },
    verifier: { ...VERIFIER_CONFIG_DEFAULT, checks: [] },
    compressorThresholdPercentage: 60, compressorModel: null, display: { ...DISPLAY_DEFAULTS }, skills: { ...SKILLS_CONFIG_DEFAULT }, instructionsPolicy: { ...INSTRUCTIONS_CONFIG_DEFAULT }, dictation: { ...DICTATION_CONFIG_DEFAULT }, injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', storeConfig: { resolved: { ...STORE_CONFIG_DEFAULT }, workspace: {}, global: {} }, delegationStrategy: 'orchestrator', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null, referential: [], signInReferences: {}, warnings: [],
    // The instruction files exist or do not whatever the configuration says, so the inventory stands in a fatal snapshot too.
    instructions: instructionFiles(workspaceRoot, { ...env, globalDir: env.globalDir ?? globalDir }).map((f) => ({ ...f, enabled: true })),
    files: { workspace: files.workspace.agents, global: files.global.agents },
  };
}

/**
 * PD-ORCH-018 clause 9: the classifier's model as the merged configuration STATES it — the `small_model` alias by default —
 * not as the load resolved it. The resolved section holds the slot's model in the alias's place (`slots.ts`), and a screen
 * that showed that would, on Save of any other change to the field, pin a model where the file said "follow the slot".
 */
function statedBreakerModel(cfg: LoadedConfiguration): string {
  const section = cfg.merged['circuit_breaker'];
  const stated = isPlainMap(section) ? section['model'] : undefined;
  return typeof stated === 'string' && stated !== '' ? stated : CIRCUIT_BREAKER_DEFAULTS.model;
}

export function readSnapshot(globalDir: string, workspaceRoot: string, now?: () => number, env: InstructionSnapshotEnv = {}): ConfigSnapshot {
  const loaded = loadConfiguration({ globalDir, workspaceRoot, ...(now ? { now } : {}) });
  const snapshot = loaded.ok ? snapshotOf(loaded.value, env) : fatalSnapshot(globalDir, workspaceRoot, renderFatal(loaded.error), env);
  try {
    const catalog = readProfileCatalog(globalDir);

    const name = (id?: string | null) => catalog.profiles.find((p) => p.id === id)?.name ?? null;
    const workspace = catalog.workspaces[resolve(workspaceRoot)];
    return { ...snapshot, runProfiles: {
      entries: catalog.profiles.map((profile) => ({ name: profile.name, revision: profile.revision, portable: exportRunProfile(profile), stamp: profileStamp(profile) })),
      stamp: profileStamp(catalog), names: catalog.profiles.map((p) => p.name), activeDefault: selectRunProfile(catalog, workspaceRoot)?.name ?? null,
      global: name(catalog.defaultId), ...(workspace === undefined ? {} : { workspace: name(workspace) }),
    } };
  } catch {
    return { ...snapshot, profileError: 'Check the run profile catalog in Settings → Models.' };
  }
}

/** The contract's save payload as the writer's argument (the two are one shape; the cast is over the runtime record). */
function toDesktopSave(save: DesktopSavePayload): DesktopSave {
  const roles: Record<string, RoleEdit> = {};
  // REQ-CONFIG-259/341: each field's edit keeps the scope it was made at through to the writer.
  const fields = (f: RoleFieldEditsPayload | undefined): RoleFieldEdits | undefined => (f === undefined ? undefined : {
    ...(f.model !== undefined ? { model: f.model } : {}),
    ...(f.unsetModel ? { unsetModel: true } : {}),
    ...(f.thinking !== undefined ? { thinking: f.thinking } : {}),
    ...(f.unsetThinking ? { unsetThinking: true } : {}),
    ...(f.permissionMode !== undefined ? { permissionMode: f.permissionMode } : {}),
    ...(f.unsetPermissionMode ? { unsetPermissionMode: true } : {}),
    ...(f.readOnly !== undefined ? { readOnly: f.readOnly } : {}),
    ...(f.unsetReadOnly ? { unsetReadOnly: true } : {}),
    ...(f.canPublishArtifacts !== undefined ? { canPublishArtifacts: f.canPublishArtifacts } : {}),
    ...(f.unsetCanPublishArtifacts ? { unsetCanPublishArtifacts: true } : {}),
    ...(f.delegatesTo !== undefined ? { delegatesTo: f.delegatesTo } : {}),
    ...(f.tools !== undefined ? { tools: f.tools } : {}),
    // PD-CONFIG-017: the three prompt fields (REQ-CONFIG-100) — the map written whole, the two strings sparse.
    ...(f.systemPrompt !== undefined ? { systemPrompt: f.systemPrompt } : {}),
    ...(f.unsetSystemPrompt ? { unsetSystemPrompt: true } : {}),
    ...(f.systemPromptFile !== undefined ? { systemPromptFile: f.systemPromptFile } : {}),
    ...(f.unsetSystemPromptFile ? { unsetSystemPromptFile: true } : {}),
    ...(f.modelFamilyVariants !== undefined ? { modelFamilyVariants: f.modelFamilyVariants } : {}),
    ...(f.unsetModelFamilyVariants ? { unsetModelFamilyVariants: true } : {}),
  });

  for (const [role, edit] of Object.entries(save.roles ?? {})) { const w = fields(edit.workspace); const g = fields(edit.global); roles[role] = { ...(w === undefined ? {} : { workspace: w }), ...(g === undefined ? {} : { global: g }) }; }
  return {
    ...(save.slots ? { slots: save.slots } : {}),
    ...(save.slotThinking ? { slotThinking: save.slotThinking } : {}),
    ...(save.runtime ? { runtime: save.runtime } : {}),
    ...(save.circuitBreakerEnabled !== undefined ? { circuitBreakerEnabled: save.circuitBreakerEnabled } : {}),
    ...(save.circuitBreakerReview && Object.keys(save.circuitBreakerReview).length > 0 ? { circuitBreakerReview: save.circuitBreakerReview } : {}),
    ...(save.advisor && Object.keys(save.advisor).length > 0 ? { advisor: save.advisor } : {}),
    ...(save.compressorThresholdPercentage !== undefined ? { compressorThresholdPercentage: save.compressorThresholdPercentage } : {}),
    ...(save.contextSize !== undefined ? { contextSize: save.contextSize } : {}),
    ...(save.delegationStrategy !== undefined ? { delegationStrategy: save.delegationStrategy } : {}),
    ...(save.moneySlider !== undefined ? { moneySlider: save.moneySlider } : {}),
    // REQ-CONFIG-256/472: the four `display:` fields, already spelled as the file spells them (REQ-CONFIG-172).
    ...(save.display && Object.keys(save.display).length > 0 ? { display: save.display } : {}),
    // REQ-CONFIG-256/258 (ADR-0063): the three `skills` keys, already sparse — a null value removes a key.
    ...(save.skills && Object.keys(save.skills).length > 0 ? { skills: save.skills } : {}),
    // PD-WORKSPACE-002: the `instructions.overrides` key, already sparse — a null value removes a key.
    ...(save.instructions && Object.keys(save.instructions).length > 0 ? { instructions: save.instructions } : {}),
    // OQ-457: the changed `dictation:` keys; a null value removes a key.
    ...(save.dictation && Object.keys(save.dictation).length > 0 ? { dictation: save.dictation } : {}),
    ...(save.store ? { store: save.store } : {}),
    ...(Object.keys(roles).length > 0 ? { roles } : {}),
  };
}

export type CommitResult = { readonly ok: true; readonly snapshot: ConfigSnapshot } | { readonly ok: false; readonly refusal: WriteRefusal };

/** REQ-CONFIG-256..261: the desktop save, then the load again within the same action. */
export async function commitDesktopSave(globalDir: string, workspaceRoot: string, save: DesktopSavePayload, timers: Timers, env: InstructionSnapshotEnv = {}): Promise<CommitResult> {
  if (save.profileChange) {
    try {
      if (Object.keys(save).length !== 1) throw new Error('Save profile changes separately.');
      writeProfileChange(globalDir, workspaceRoot, save.profileChange);
      return { ok: true, snapshot: readSnapshot(globalDir, workspaceRoot, undefined, env) };
    } catch (error) {
      return { ok: false, refusal: { code: 'invalid', file: 'run-profiles.json', fault: error instanceof Error ? error.message : 'Profile save failed' } };
    }
  }
  const files = scopeFiles(globalDir, workspaceRoot);
  const r = await saveDesktop({ workspace: files.workspace.agents, global: files.global.agents }, toDesktopSave(save), { timers });
  if (!r.ok) return { ok: false, refusal: r.error };
  return { ok: true, snapshot: readSnapshot(globalDir, workspaceRoot, undefined, env) };
}

/** REQ-CONFIG-441/463: the scoped per-field write into the chosen scope (workspace when none), then the load again. */
export async function commitConfigFields(globalDir: string, workspaceRoot: string, scope: 'workspace' | 'global' | undefined, patch: Record<string, unknown>, timers: Timers, env: InstructionSnapshotEnv = {}): Promise<CommitResult> {
  const files = scopeFiles(globalDir, workspaceRoot);
  const r = await writeConfigFields(scope === 'global' ? files.global.agents : files.workspace.agents, patch, { timers });
  if (!r.ok) return { ok: false, refusal: r.error };
  return { ok: true, snapshot: readSnapshot(globalDir, workspaceRoot, undefined, env) };
}

/** PD-CONFIG-014: the `configure` write's outcome — the key's prior state, the file, and the snapshot after. */
export type AgentCommitResult =
  | { readonly ok: true; readonly file: string; readonly stated: boolean; readonly before: unknown; readonly snapshot: ConfigSnapshot }
  | { readonly ok: false; readonly refusal: WriteRefusal };

/**
 * PD-CONFIG-014 clause 2: one key written for the `configure` tool, then the load again — and a value the load refuses is
 * not left standing: the file is put back exactly as it was and the write is refused with the load's own report
 * (REQ-CONFIG-478), so an agent can never leave a workspace whose configuration does not load.
 */
export async function commitAgentConfigKey(globalDir: string, workspaceRoot: string, scope: 'workspace' | 'global', segments: readonly string[], value: unknown, timers: Timers, env: InstructionSnapshotEnv = {}, expect?: { readonly value: unknown }): Promise<AgentCommitResult> {
  const files = scopeFiles(globalDir, workspaceRoot);
  const file = scope === 'global' ? files.global.agents : files.workspace.agents;
  const w = await writeConfigKey(file, segments, value, { timers }, expect);
  if (!w.ok) return { ok: false, refusal: w.error };
  const loaded = loadConfiguration({ globalDir, workspaceRoot });
  if (!loaded.ok) {
    const restored = await restoreConfigText(file, w.value.previousText, { timers });
    const fault = `the configuration would not load with that value, so nothing was kept — ${renderFatal(loaded.error)}`;
    return { ok: false, refusal: { code: 'invalid', file, fault: restored.ok ? fault : `${fault} Restoring the file failed too: ${restored.error.fault}` } };
  }
  return { ok: true, file, stated: w.value.stated, before: w.value.before, snapshot: readSnapshot(globalDir, workspaceRoot, undefined, env) };
}
