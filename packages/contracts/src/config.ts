import { t } from '@rotaris/i18n';
import { z } from 'zod';
import { FREE_TEXT_MAX, jsonBounded, LIST_MAX, NAME_MAX, PATH_MAX } from './limits.js'; // OQ-467
import { SKILL_INVOCATION_MODE_NAMES, SKILL_LOAD_MODE_NAMES } from './skills.js'; // ADR-0063
import { MoneyLeversSchema, MONEY_STOPS } from './money-slider.js'; // PD-ORCH-021
import { ContextSizeSchema, ModelContextSchema } from './context-size.js'; // PD-MONITOR-014
import { DELEGATION_STRATEGY_NAMES } from './delegation.js';
import { PERMISSION_PRESETS, presetRank } from './tools.js';
import { VERIFIER_ROLES, VERIFIER_SEVERITIES } from './improvements.js'; // PD-CONFIG-018
export * from './delegation.js';

/**
 * What the Settings screen reads and writes for destination 1 — workspace and global configuration
 * (REQ-CONFIG-417). The screen never names a file (REQ-CONFIG-279): it reads this projection and emits
 * a save, a discard, or a per-field write; the workspace service commits (ADR-0037 Tier A).
 */
export const CONFIG_SCOPES = ['workspace', 'global'] as const;
export type ConfigScopeName = (typeof CONFIG_SCOPES)[number];
/**
 * REQ-CONFIG-341: the Scope column's origin vocabulary, exactly these four, in the precedence it reports — workspace >
 * global > discovered (the snapshot layer, REQ-CONFIG-034) > default (a built-in value), REQ-CONFIG-031's layer order.
 */
export const CONFIG_ORIGINS = ['workspace', 'global', 'discovered', 'default'] as const;
/** PD-CONFIG-021 clause 2: the same in the reading of a run under a profile, which may state the value itself. */
export const RUN_ORIGINS = [...CONFIG_ORIGINS, 'profile'] as const;

export const MODEL_SLOT_NAMES = ['default_summary_model', 'improvement_collector_model', 'retrospective_model', 'gatekeeper_model', 'advisor_model', 'small_model', 'medium_model', 'large_model', 'fallback_model'] as const;
export type ModelSlotName = (typeof MODEL_SLOT_NAMES)[number];
/** REQ-CONFIG-256/329 and REQ-LIBRARY-040: the startup slots the screen edits. */
export const EDITABLE_SLOTS = ['large_model', 'medium_model', 'small_model', 'fallback_model', 'default_summary_model', 'improvement_collector_model', 'retrospective_model', 'advisor_model'] as const;
export type EditableSlotName = (typeof EDITABLE_SLOTS)[number];
export interface SlotStandIn {
  readonly from: EditableSlotName;
  /** True where the stand-in's reasoning level is taken as well; false where the slot's own `_thinking` key still applies. */
  readonly reasoning: boolean;
}
/**
 * PD-CONFIG-020 clause 2: the slot whose model a slot takes where no layer states it — REQ-CONFIG-067's fallback and
 * REQ-CONFIG-065's summary alias on Small, REQ-LIBRARY-040's collector and PD-LIBRARY-002's retrospective on Medium,
 * PD-TOOLS-022 clause 5's advisor on Large. The one rule the loader, the run host and Settings › Models read.
 */
export const SLOT_STAND_INS = {
  fallback_model: { from: 'small_model', reasoning: false },
  default_summary_model: { from: 'small_model', reasoning: false },
  improvement_collector_model: { from: 'medium_model', reasoning: true },
  retrospective_model: { from: 'medium_model', reasoning: true },
  advisor_model: { from: 'large_model', reasoning: true },
} as const satisfies Partial<Record<EditableSlotName, SlotStandIn>>;
/** PD-CONFIG-020: a slot's stand-in, or null for a slot that has none (the three tiers, `gatekeeper_model`). */
export function slotStandInOf(slot: string): SlotStandIn | null {
  return Object.hasOwn(SLOT_STAND_INS, slot) ? (SLOT_STAND_INS as Readonly<Record<string, SlotStandIn>>)[slot]! : null;
}
/** PD-CONFIG-007 (REQ-CONFIG-069 narrowed): the slot/model reasoning vocabulary, `off` and `xhigh` included — the mirror of `REASONING_LEVELS` in `@rotaris/config`. */
export const REASONING_LEVEL_NAMES = ['auto', 'off', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningLevelName = (typeof REASONING_LEVEL_NAMES)[number];
export const ROLE_REASONING_NAMES = ['default', 'provider_default', ...REASONING_LEVEL_NAMES] as const;
export type RunOverride = 'single' | 'swarm' | 'lead';
/**
 * PD-ORCH-020: `intelligent` is no strategy of its own. It has the small model choose one of these three for each run from
 * the run's request; `swarm` is never among them (clause 3), and `lead` is the one a choice that could not be made leaves
 * the run on (clause 4).
 */
export const AUTO_STRATEGY_NAMES = ['lead', 'single', 'orchestrator'] as const;
export type AutoStrategyName = (typeof AUTO_STRATEGY_NAMES)[number];
export const AUTO_STRATEGY_FALLBACK: AutoStrategyName = 'lead';
export interface StrategyChoice {
  readonly strategy: AutoStrategyName;
  /** Why, in the small model's words; where `fallback` is true, why no choice was made. */
  readonly reason: string;
  readonly fallback: boolean;
  /** True where the choice is the previous run's, kept because this run carries no request text of its own. */
  readonly kept?: boolean | undefined;
}
/** The override a chosen strategy puts on the run: `orchestrator` puts none. */
export const runOverrideOfChoice = (strategy: AutoStrategyName): RunOverride | null => (strategy === 'orchestrator' ? null : strategy);

/**
 * PD-ORCH-020 clause 6: the row a choice writes — `Strategy chosen: <strategy>`, then why in brackets: the small model's
 * reason, why no choice was made, or that it was kept. One writer and one reader of the text, so the transcript can draw
 * the reason behind an info icon (revision 2) while the record, the export and a search keep the sentence whole.
 */
const STRATEGY_CHOSEN_PREFIX = 'Strategy chosen: ';
export function strategyChosenBody(choice: StrategyChoice): string {
  const why = choice.kept === true ? 'kept from the previous run' : choice.fallback ? `not chosen: ${choice.reason}` : choice.reason;
  return `${STRATEGY_CHOSEN_PREFIX}${choice.strategy}${why === '' ? '' : ` (${why})`}`;
}

/** A parsed strategy-choice row: the strategy and the reason, each with its offset in the body, for a search match. */
export interface ParsedStrategyChosen {
  readonly lead: { readonly text: string; readonly start: number };
  readonly strategy: { readonly text: string; readonly start: number };
  readonly reason: { readonly text: string; readonly start: number } | null;
}

/** PD-ORCH-020 clause 6: the row's text taken apart, or `null` for any other system row. */
export function parseStrategyChosen(body: string): ParsedStrategyChosen | null {
  if (!body.startsWith(STRATEGY_CHOSEN_PREFIX) || body.includes('\n')) return null;
  const rest = body.slice(STRATEGY_CHOSEN_PREFIX.length);
  const space = rest.indexOf(' ');
  const strategy = space === -1 ? rest : rest.slice(0, space);
  if (!(AUTO_STRATEGY_NAMES as readonly string[]).includes(strategy)) return null;
  const lead = { text: 'Strategy chosen', start: 0 };
  const strategySpan = { text: strategy, start: STRATEGY_CHOSEN_PREFIX.length };
  if (space === -1) return { lead, strategy: strategySpan, reason: null };
  const tail = rest.slice(space + 1);
  if (!tail.startsWith('(') || !tail.endsWith(')') || tail.length < 3) return null;
  return { lead, strategy: strategySpan, reason: { text: tail.slice(1, -1), start: STRATEGY_CHOSEN_PREFIX.length + space + 2 } };
}

/**
 * PD-ORCH-019 clause 4: `runtime.max_depth` has three meanings and no more. 1: only the entry role spawns. 2: its children
 * may. 3 or more: no depth limit. The owner's word, 2026-11-24: "1 2 and 3 is unlimited".
 */
export const UNLIMITED_DEPTH_FROM = 3;
export const DEPTH_STEPS = [1, 2, UNLIMITED_DEPTH_FROM] as const;
/** Whether a configured `max_depth` is the no-limit step. */
export function isUnlimitedDepth(maxDepth: number): boolean {
  return maxDepth >= UNLIMITED_DEPTH_FROM;
}
/** The depth the run enforces for a configured `max_depth`: the value itself, or a bound no run reaches. */
export function enforcedDepth(maxDepth: number): number {
  return isUnlimitedDepth(maxDepth) ? Number.MAX_SAFE_INTEGER : maxDepth;
}
/** How a surface names a configured `max_depth` as a limit: the number, or `no limit`. */
export function depthLimitLabel(maxDepth: number): string {
  return isUnlimitedDepth(maxDepth) ? t('contracts.delegation.noLimit') : String(maxDepth);
}
export const RUN_START_MODE_NAMES = ['auto', 'plan'] as const;
/** REQ-SANDBOX-048 / REQ-SHELL-125: the three values, in the order the launch dialog offers them. */
export const SANDBOX_MODE_NAMES = ['off', 'workspace-write', 'read-only'] as const;
export type SandboxModeName = (typeof SANDBOX_MODE_NAMES)[number];

export const SlotViewSchema = z.object({
  slot: z.enum(MODEL_SLOT_NAMES),
  value: z.string().nullable(),
  origin: z.enum(RUN_ORIGINS),
  thinking: z.string().nullable(),
  /** PD-CONFIG-020: the layer that states the slot's own `_thinking` key. */
  thinkingOrigin: z.enum(RUN_ORIGINS),
  /** PD-CONFIG-020 clause 2: the stand-in (`SLOT_STAND_INS`) whose model the slot takes, where no layer states the slot. */
  follows: z.enum(EDITABLE_SLOTS).nullable(),
  /**
   * PD-CONFIG-020 clause 3: what the slot holds once Save has deleted its workspace key, and its reasoning key where the
   * reasoning then follows the stand-in. Null unless the workspace states the slot.
   */
  afterRemoval: z.object({
    value: z.string().nullable(),
    origin: z.enum(CONFIG_ORIGINS),
    follows: z.enum(EDITABLE_SLOTS).nullable(),
    thinking: z.string().nullable(),
    thinkingOrigin: z.enum(CONFIG_ORIGINS),
  }).nullable(),
});
export const RoleViewSchema = z.object({
  role: z.string(),
  rawModel: z.string().nullable(),
  modelOrigin: z.enum(RUN_ORIGINS),
  effectiveModel: z.string(),
  inherited: z.boolean(),
  builtInDefault: z.string().nullable(),
  rawThinking: z.string().nullable(),
  thinkingOrigin: z.enum(RUN_ORIGINS),
  tier: z.string().nullable(),
  /** The role's `tools:` as the files state it; empty when neither file states one (Settings shows it as written). */
  tools: z.array(z.string()),
  /**
   * REQ-MONITOR-060 / REQ-TOOLS-002 (live-run finding K1, R-067): the tools the role DECLARES — `tools` when the files state
   * any, else the built-in role's declaration (`declaredToolsOf`), the rule the run host's persona resolver applies. What
   * stands in on an agent surface where no resolved set is known.
   */
  declaredTools: z.array(z.string()),
  /** PD-CONFIG-015: per-role permission posture read back for Settings › Permissions. */
  permissionMode: z.enum(PERMISSION_PRESETS).nullable(),
  permissionModeOrigin: z.enum(CONFIG_ORIGINS),
  /** REQ-CONFIG-109 / PD-CONFIG-015: unrecognised value that fell back to `restricted` on load, or null. */
  permissionModeFallback: z.string().nullable(),
  readOnly: z.boolean(),
  readOnlyOrigin: z.enum(CONFIG_ORIGINS),
  canPublishArtifacts: z.boolean(),
  canPublishArtifactsOrigin: z.enum(CONFIG_ORIGINS),
  /** PD-CONFIG-015/PD-CONFIG-016: the role's `tool_restrictions` map (REQ-CONFIG-103), which narrows the tools a named child gets; null when neither file states one. */
  toolRestrictions: z.record(z.string(), z.array(z.string())).nullable(),
  toolRestrictionsOrigin: z.enum(CONFIG_ORIGINS),
  purpose: z.string().nullable(),
  /**
   * PD-CONFIG-016: the role's `delegates_to` as the FILES state it — empty when neither file states one, which is the
   * state OQ-229 reads as "narrows nothing" (the role may delegate to every target). The run host's persona resolver
   * carries the same list (REQ-CONFIG-101), and the Settings › Delegation roster is its one reader here.
   */
  delegatesTo: z.array(z.string()),
  /** PD-CONFIG-016: the parent's own posture, stated beside the edge it governs. `null` for `permission_mode` is "inherits the run's". */
  coordinatorOnly: z.boolean(),
  /**
   * PD-CONFIG-017 (REQ-CONFIG-100): the three prompt fields as the FILES state them — the role's inline
   * `system_prompt`, its `system_prompt_file` path and its `model_family_variants` map. Null where neither file states
   * a value. Settings › Instructions is their one reader here, and it writes all three.
   */
  systemPrompt: z.string().nullable(),
  systemPromptFile: z.string().nullable(),
  modelFamilyVariants: z.record(z.string(), z.string()).nullable(),

});
/** The runtime keys the screen edits (REQ-CONFIG-256's set plus the diagnostics toggle), resolved. */
export const RuntimeViewSchema = z.object({
  max_depth: z.number().int(),
  max_active_children: z.number().int(),
  /** PD-CONFIG-003 / REQ-MONITOR-286: the per-agent timeout in seconds (REQ-CONFIG-113), shown and edited in minutes. */
  child_timeout: z.number().int().min(1),
  max_iterations: z.number().int(),
  allow_outside_workspace: z.boolean(),
  permission_mode: z.string(),
  /** REQ-TOOLS-046 / PD-CONFIG-015: unrecognised `runtime.permission_mode` value that fell back to `restricted` on load, or null. */
  permissionModeFallback: z.string().nullable().optional(),
  improvement_collector_enabled: z.boolean(),
  improvement_collector_timeout: z.number().int().min(1),
  /** PD-LIBRARY-002: the retrospective's own bound, defaulting to 120 seconds. */
  retrospective_timeout: z.number().int().min(1),
  keep_going: z.boolean(),
  run_start_mode: z.enum(RUN_START_MODE_NAMES),
  memory_diagnostics_enabled: z.boolean(),
  /**
   * REQ-SANDBOX-113 (Part AR): all SIX sandbox and egress settings, so that no YAML has to be edited
   * by hand. `sandbox_mode` was carried here alone, read for the launch dialog's preselection
   * (REQ-SHELL-125, REQ-TOOLS-114), while the surface told the user the six were "read from the file
   * and not edited here" (`docs/archive/defects/settings-surface-refuses-the-six-security-keys.md`).
   * All six round-trip: REQ-SANDBOX-054 requires the configuration loaded after a save be the same
   * effective configuration that was saved, and a further save-and-load change nothing again.
   */
  sandbox_mode: z.enum(SANDBOX_MODE_NAMES),
  sandbox_writable_roots: z.array(z.string()),
  sandbox_allow_network: z.boolean(),
  network_egress_policy: z.enum(['allow', 'ask', 'deny']),
  network_allowed_hosts: z.array(z.string()),
  network_denied_hosts: z.array(z.string()),
  /**
   * PD-CONFIG-019 (R-157): the three fields Settings › Tools' board reads as the RUN's policy and writes none of —
   * the additional read-only roots (REQ-CONFIG-468), the per-call tool timeout (REQ-CONFIG-115) and the
   * approval/question wait (REQ-CONFIG-126; `0` means the wait never expires by itself). They are **read fields**:
   * REQ-CONFIG-256's written-key list (`DESKTOP_SAVE_RUNTIME_KEYS`) is untouched, so no key here becomes
   * screen-writable through the desktop save, and the board draws no control over any of them.
   */
  additional_read_only_roots: z.array(z.string()),
  tool_call_timeout: z.number().int().min(1),
  approval_timeout_seconds: z.number().min(0),
});
/**
 * REQ-CHAT-166's four display caps as the transcript reads them — workspace configuration, written to and read back
 * from the `display` section of the workspace `agents.yaml` (REQ-CONFIG-172/175). A line cap of `null` is
 * "unlimited", the last of the offered values 1, 2, 5, 10, 20, 50, unlimited. The Display settings CATEGORY that
 * offers the four controls is REQ-CONFIG-472's, built in Part AG and drawn since PD-SHELL-021 as the tool call rows of
 * Settings › Appearance (`packages/ui/src/settings/AppearanceSettings.tsx`, `DisplaySettings.tsx`); this
 * schema is the shape both it and the transcript read. (Until 2026-10-13 this said the category was not built.)
 */
export const DisplayViewSchema = z.object({
  show_tool_results: z.boolean(),
  show_tool_inputs: z.boolean(),
  tool_result_lines: z.number().int().nullable(),
  tool_input_lines: z.number().int().nullable(),
});
export type DisplayView = z.infer<typeof DisplayViewSchema>;

/**
 * REQ-CONFIG-172 fixes the `display:` keys **as the file spells them** and REQ-CONFIG-472 the caps the surface
 * offers. The resolved view above keeps its own field names and spells "no cap" `null`; the file spells the same
 * thing `0`. Both spellings are stated here, in one place, because the reader and the settings surface sit in
 * different packages and a disagreement between them is unobservable until a file round-trips.
 */
export const DISPLAY_FILE_KEYS = ['show_tool_results', 'show_tool_inputs', 'tool_result_max_lines', 'tool_input_max_lines'] as const;
export type DisplayFileKey = (typeof DISPLAY_FILE_KEYS)[number];
/** REQ-CONFIG-472: the caps the Display category offers, in the order it offers them; `null` is "unlimited". */
export const DISPLAY_LINE_CAP_CHOICES: readonly (number | null)[] = [1, 2, 5, 10, 20, 50, null];
/** REQ-CONFIG-172: unlimited is stored as `0`. */
export function displayCapToFile(cap: number | null): number {
  return cap ?? 0;
}
/** REQ-CONFIG-172: `0` in the file is no limit, which the view carries as `null`. */
export function displayCapFromFile(stored: number): number | null {
  return stored === 0 ? null : stored;
}

/**
 * REQ-CONFIG-166..169: the `skills:` section as the layered load resolves it. Both maps are keyed by
 * REQ-WORKSPACE-054's normalized skill name and hold only the skills some layer states a policy for —
 * REQ-CONFIG-258 keeps the baselines out of the file, so an absent key means the default.
 */
export const SkillsConfigViewSchema = z.object({
  enabled: z.boolean(),
  overrides: z.record(z.string(), z.enum(SKILL_LOAD_MODE_NAMES)),
  invocation_overrides: z.record(z.string(), z.enum(SKILL_INVOCATION_MODE_NAMES)),
});
export type SkillsConfigView = z.infer<typeof SkillsConfigViewSchema>;
export const SKILLS_CONFIG_DEFAULT: SkillsConfigView = Object.freeze({ enabled: true, overrides: {}, invocation_overrides: {} });

/**
 * PD-WORKSPACE-002: the `instructions:` section as the layered load resolves it. The map is keyed by the
 * instruction file's stable identity (`workspace:AGENTS.md`, `global:CLAUDE.md`, …) and holds only the
 * files some layer states a policy for — absent means `on`, which is what keeps the sparse write
 * computable like REQ-CONFIG-258's.
 */
export const INSTRUCTION_STATE_NAMES = ['on', 'off'] as const;
export type InstructionStateName = (typeof INSTRUCTION_STATE_NAMES)[number];
export const InstructionsConfigViewSchema = z.object({
  overrides: z.record(z.string(), z.enum(INSTRUCTION_STATE_NAMES)),
});
export type InstructionsConfigView = z.infer<typeof InstructionsConfigViewSchema>;
export const INSTRUCTIONS_CONFIG_DEFAULT: InstructionsConfigView = Object.freeze({ overrides: {} });

/**
 * OQ-457, PD-CONFIG-010: the `dictation:` section as the layered load resolves it. It holds no credential of any kind, so it may
 * reach a renderer (OQ-458): the endpoint's bearer is a stored credential of its own, written and read in main alone. `off` is
 * the default: nothing is sent or started until someone chooses a model.
 */
export const DICTATION_BACKEND_NAMES = ['off', 'local', 'endpoint'] as const;
export const DictationConfigViewSchema = z.object({
  backend: z.enum(DICTATION_BACKEND_NAMES),
  local_model: z.string(),
  base_url: z.string().nullable(),
  model: z.string().nullable(),
  language: z.string().nullable(),
});
export type DictationConfigView = z.infer<typeof DictationConfigViewSchema>;
export const DICTATION_CONFIG_DEFAULT: DictationConfigView = Object.freeze({ backend: 'off', local_model: 'small', base_url: null, model: null, language: null });

/** OQ-457: what is wrong with one value, or null. The loader, the save and the Settings field all read this one rule. */
export function dictationFieldProblem(key: keyof DictationConfigView, value: string | null): string | null {
  if (value === null) return null;
  if (key === 'local_model' && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) return 'must be a bare model name, with no path';
  if (key === 'language' && !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(value)) return 'must be a language tag such as en or de';
  if (key === 'base_url') {
    let url: URL | null = null;
    try { url = new URL(value); } catch { /* reported below */ }
    if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:')) return 'must be an http or https URL';
  }
  return null;
}

/**
 * PD-ORCH-018 clause 9: the loop supervisor's review settings the Settings screen edits beside its switch, under the file's
 * own key names (`circuit_breaker:`). The save is sparse: a key the person did not change is not sent and not written.
 */
export const CIRCUIT_BREAKER_REVIEW_MODE_NAMES = ['on_signal', 'periodic'] as const;
export const CIRCUIT_BREAKER_ESCALATION_NAMES = ['warn', 'pause', 'abort'] as const;
export const CircuitBreakerReviewViewSchema = z.object({
  review_mode: z.enum(CIRCUIT_BREAKER_REVIEW_MODE_NAMES),
  review_interval_tool_calls: z.number().int(),
  review_interval_messages: z.number().int(),
  max_redirects: z.number().int().min(1).max(500),
  escalation: z.enum(CIRCUIT_BREAKER_ESCALATION_NAMES),
  model: z.string(),
});
export type CircuitBreakerReviewView = z.infer<typeof CircuitBreakerReviewViewSchema>;
export const CircuitBreakerReviewSaveSchema = z.object({
  review_mode: z.enum(CIRCUIT_BREAKER_REVIEW_MODE_NAMES).optional(),
  review_interval_tool_calls: z.number().int().min(1).optional(),
  review_interval_messages: z.number().int().min(1).optional(),
  max_redirects: z.number().int().min(1).max(500).optional(),
  escalation: z.enum(CIRCUIT_BREAKER_ESCALATION_NAMES).optional(),
  model: z.string().min(1).max(NAME_MAX).optional(),
}).strict();
export type CircuitBreakerReviewSavePayload = z.infer<typeof CircuitBreakerReviewSaveSchema>;

/**
 * PD-TOOLS-022 clause 8: the advisor's switch and its cap per agent, under the file's own key names (`advisor:`). The save
 * is sparse, like the review settings above.
 */
export const ADVISOR_MAX_USES_BOUND = 50;
export const AdvisorViewSchema = z.object({ enabled: z.boolean(), max_uses: z.number().int() });
export type AdvisorView = z.infer<typeof AdvisorViewSchema>;
export const AdvisorSaveSchema = z.object({ enabled: z.boolean().optional(), max_uses: z.number().int().min(0).max(ADVISOR_MAX_USES_BOUND).optional() }).strict();
export type AdvisorSavePayload = z.infer<typeof AdvisorSaveSchema>;

/**
 * PD-CONFIG-018 (R-155): the running `verifier:` section as Settings › Review reads it — REQ-CONFIG-139's `checks`
 * and the five judgments and gates of REQ-CONFIG-140..144, each at its default where the files state none.
 *
 * This is a projection of the ONE gate schema (`VerifierSectionSchema`, REQ-LIBRARY-009 (c) and the resolution that
 * fixes it: there is no second, improvement-specific gate schema and none that is separately versioned), never a
 * second copy of a rule: the page states what a run would do with the section, and it does not run it.
 */
export const VerifierCheckViewSchema = z.object({
  name: z.string(),
  command: z.string(),
  /** REQ-CONFIG-145: unset means deliberately unstated, so it reads as null and never as `other`. */
  role: z.enum(VERIFIER_ROLES).nullable(),
  severity: z.enum(VERIFIER_SEVERITIES),
  timeout: z.number().int(),
  cwd: z.string().nullable(),
  failurePattern: z.string().nullable(),
});
export type VerifierCheckView = z.infer<typeof VerifierCheckViewSchema>;
export const VerifierViewSchema = z.object({
  checks: z.array(VerifierCheckViewSchema),
  /** REQ-CONFIG-139: whether the merged configuration states `checks` at all — an explicit empty list is not an unstated one. */
  suiteDeclared: z.boolean(),
  gateCompletion: z.boolean(),
  suiteTimeout: z.number().int().nullable(),
  authorGate: z.boolean(),
  probeTimeout: z.number().int(),
  maxRepairAttempts: z.number().int(),
});
export type VerifierView = z.infer<typeof VerifierViewSchema>;
/** REQ-CONFIG-140..144's defaults and REQ-CONFIG-145's per-check one: the state of a configuration stating no `verifier:`. */
export const VERIFIER_CONFIG_DEFAULT: VerifierView = Object.freeze({
  checks: [], suiteDeclared: false, gateCompletion: true, suiteTimeout: 900, authorGate: true, probeTimeout: 30, maxRepairAttempts: 2,
});

/**
 * PD-SESSION-006 (R-149): the six workspace/global rules edited on Settings › Session store — three `checkpoints:` keys
 * (REQ-GIT-070..072, REQ-CONFIG-159..161), `worktree_storage_subpath` (REQ-GIT-073, REQ-CONFIG-068), and two `runtime:`
 * retention/logging keys (`event_retention_per_session`, REQ-CONFIG-129; `session_log_level`, REQ-CONFIG-121).
 */
export const SESSION_LOG_LEVEL_NAMES = ['ERROR', 'WARNING', 'INFO', 'DEBUG'] as const;
export type SessionLogLevelName = (typeof SESSION_LOG_LEVEL_NAMES)[number];
export const StoreConfigResolvedSchema = z.object({
  checkpointsEnabled: z.boolean().nullable(),
  checkpointsMaxPerSession: z.number().int().min(1),
  checkpointsIncludeUntracked: z.boolean(),
  worktreeStorageSubpath: z.string(),
  eventRetentionPerSession: z.number().int().min(0),
  sessionLogLevel: z.string(),
});
export type StoreConfigResolved = z.infer<typeof StoreConfigResolvedSchema>;
export const StoreConfigScopeSchema = z.object({
  checkpointsEnabled: z.boolean().nullable().optional(),
  checkpointsMaxPerSession: z.number().int().min(1).optional(),
  checkpointsIncludeUntracked: z.boolean().optional(),
  worktreeStorageSubpath: z.string().optional(),
  eventRetentionPerSession: z.number().int().min(0).optional(),
  sessionLogLevel: z.string().optional(),
});
export type StoreConfigScope = z.infer<typeof StoreConfigScopeSchema>;
export const StoreConfigViewSchema = z.object({
  resolved: StoreConfigResolvedSchema,
  workspace: StoreConfigScopeSchema,
  global: StoreConfigScopeSchema,
});
export type StoreConfigView = z.infer<typeof StoreConfigViewSchema>;
export const STORE_CONFIG_DEFAULT: StoreConfigResolved = Object.freeze({
  checkpointsEnabled: null,
  checkpointsMaxPerSession: 50,
  checkpointsIncludeUntracked: true,
  worktreeStorageSubpath: 'worktrees',
  eventRetentionPerSession: 20_000,
  sessionLogLevel: 'WARNING',
});

/**
 * REQ-GIT-005 / REQ-GIT-138: what is wrong with one `worktree_storage_subpath` value, or null.
 * Shared by the desktop save writer and the Settings › Session store field so both enforce one rule.
 */
export function worktreeSubpathProblem(value: string, platform?: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') return 'must not be blank';
  if (/^[\\/]/.test(trimmed) || /^[A-Za-z]:/.test(trimmed)) return 'must be a relative path inside .rotaris';
  const rawParts = trimmed.split(/[\\/]/);
  if (rawParts.includes('..')) return 'must stay inside .rotaris without .. segments';
  const segments = rawParts.filter((part) => part !== '' && part !== '.');
  if (segments.length === 0) return 'must name a folder inside .rotaris';
  const fold = (s: string) => (platform === 'win32' ? s.toLowerCase() : s);
  if (segments.length >= 2 && fold(segments[0]!) === 'requirements' && fold(segments[1]!) === 'worktrees') {
    return 'must not resolve to or inside .rotaris/requirements/worktrees (REQ-GIT-138)';
  }
  return null;
}

export const ConfigSnapshotSchema = z.object({
  runProfiles: z.object({
    /** `stamp` of an entry is what an edit or deletion of that profile is made against; the catalog's own, a change of a default. */
    entries: z.array(z.object({ name: z.string(), revision: z.number(), portable: z.string(), stamp: z.string() })), stamp: z.string(), names: z.array(z.string().max(100)), activeDefault: z.string().nullable(),
    global: z.string().nullable(), workspace: z.string().nullable().optional(),
  }).optional(),
  profileError: z.string().optional(),
  workspaceRoot: z.string(),
  /** False when the files could not be loaded; `fatal` then carries REQ-CONFIG-478's report and every other field is the built-in default. */
  loadOk: z.boolean(),
  fatal: z.string().nullable(),
  /**
   * REQ-CONFIG-063 / REQ-CHAT-006 / REQ-CHAT-009: the run's configured default role, as the files resolve it
   * (`LoadedConfiguration.defaultPersona`, shipped default `orchestrator`). The composer's persona chip chooses the
   * NEXT run's role, so before any run exists it must name the role that run would start as — which is this value, not
   * a placeholder. It rides the snapshot because the renderer's `entryOf` has no other configured role to read
   * (`packages/ui/src/agents.ts`), and the model and reasoning chips read the role it names for their own values.
   */
  defaultPersona: z.string(),
  slots: z.array(SlotViewSchema),
  /** Configured model keys, synthetic entries excluded. */
  models: z.array(z.string()),
  /**
   * PD-CONFIG-020 clause 4 / PD-CONFIG-002 revision 2: per key of `models`, the `auth_provider` its entry names — the sign-in
   * provider a run leases for it — else null (an `api_key_env` model, say). `{}` when the snapshot is fatal.
   */
  modelProviders: z.record(z.string(), z.string().nullable()),
  /** REQ-CHAT-171/172: model keys whose provider declaration accepts image input. */
  imageInputModels: z.array(z.string()),
  /**
   * PD-CONFIG-007 (REQ-CONFIG-069 narrowed): the slot/model vocabulary widened by `off` and `xhigh`, so a model
   * declaring either has it offered instead of clipped away (REQ-CONFIG-332 with REQ-CONFIG-091/093/202) — the slot/model
   * vocabulary less `auto`, filtered to a stated `reasoning_effort_map`'s keys where the entry
   * declares one, else intersected with the reasoning levels the resolved model's discovery-snapshot capability
   * record declares (`capabilities.reasoning_levels`, REQ-CONFIG-202), in the vocabulary's own order. Keyed by the
   * SAME keys `models` lists; `auto` is never present (it reaches a control only through REQ-CONFIG-332's appending
   * rule). This is a projection computed by `@rotaris/config` (`offeredReasoningLevels`): the UI package may not
   * import that one (eslint-plugin-boundaries), and no control may invent a catalogue of its own.
   */
  modelReasoning: z.record(z.string(), z.array(z.string())),
  roles: z.array(RoleViewSchema),
  runtime: RuntimeViewSchema,
  /** REQ-CONFIG-471: each scope's raw `runtime:` mapping as the file states it; null when the file states none. */
  rawRuntime: z.object({ workspace: z.record(z.string(), z.unknown()).nullable(), global: z.record(z.string(), z.unknown()).nullable() }),
  circuitBreakerEnabled: z.boolean(),
  /** PD-ORCH-018 clause 9: the review mode, its two intervals, the escalation and the classifier's model, resolved. */
  circuitBreakerReview: CircuitBreakerReviewViewSchema,
  /** PD-TOOLS-022 clause 8: the advisor's switch and cap, resolved. */
  advisor: AdvisorViewSchema,
  /**
   * PD-CONFIG-018 (R-155): the `verifier:` section, resolved. Until this directive no load path read the section
   * at all: `writeVerifierSection` (REQ-LIBRARY-063's gate application) wrote it and nothing read it back.
   * Optional because a snapshot that carries no workspace configuration at all is not a configuration error.
   */
  verifier: VerifierViewSchema.optional(),
  compressorThresholdPercentage: z.number().int(),
  /**
   * PD-MONITOR-014: the default context size (`compressor.default_threshold`) with the scope that states it, and by
   * configured model the most input it takes and the size its agents get with no choice of the session's. Optional because
   * a snapshot that read no configuration states neither.
   */
  contextSize: z.object({ size: z.number().int().positive(), origin: z.enum(['default', 'global', 'workspace']) }).optional(),
  modelContext: z.record(z.string(), ModelContextSchema).optional(),
  /** REQ-MONITOR-080 / PD-CONFIG-021: the compressing model as resolved, so a profile can say it leaves it to the configuration. */
  compressorModel: z.string().nullable().optional(),
  /** REQ-CHAT-166 (Part Z): the transcript's four display caps, resolved. */
  display: DisplayViewSchema,
  /**
   * PD-WORKSPACE-002: the Instructions inventory — every present instruction file in discovery order,
   * each described by its stable identity, file name, source label, absolute path and on/off state.
   * Empty with no workspace. A presence check, not a read: this says which files the agent's
   * instructions would come from, never what they say.
   */
  instructions: z.array(z.object({ id: z.string(), name: z.string(), path: z.string(), source: z.string(), enabled: z.boolean() })),
  /**
   * REQ-CONFIG-166..169 (ADR-0063): the `skills:` section as the files resolve it — the master switch and
   * the two override maps keyed by normalized skill name. The DISCOVERED skills are not here: they are the
   * run host's catalog, answered over `skills.read`, because they are read from disk on a different
   * schedule (REQ-WORKSPACE-058) and are not configuration.
   */
  skills: SkillsConfigViewSchema,
  /**
   * PD-WORKSPACE-002: the `instructions:` section as the files resolve it — the per-file override map
   * keyed by stable file identity. The screen holds it pending like the skills maps, so Save can write
   * it sparsely.
   */
  instructionsPolicy: InstructionsConfigViewSchema,
  /** OQ-457: the dictation model. */
  dictation: DictationConfigViewSchema,
  /**
   * REQ-WORKSPACE-048's master switch `inject_agents_md`, as the files resolve it. It rides here
   * **separately from each row's `enabled`** — which already folds it in — because the Instructions
   * category has to tell two states apart that look identical in a switch: a file the user turned off,
   * and every file being off because injection is off for the whole workspace. The category does not
   * write this key (REQ-CONFIG-256 does not name it); it says so in words instead.
   */
  injectAgentsMd: z.boolean(),
  /**
   * REQ-GIT-073 / REQ-CONFIG-068: `worktree_storage_subpath` as the files resolve it — the directory under `.rotaris/` that
   * holds per-session isolated checkouts. Main reads it here at an isolated start and sends it on `worktree.create`'s
   * session target, so the workspace service places the tree where the user configured (REQ-GIT-005). `worktrees` in a
   * fatal snapshot, where main refuses the isolated start instead of creating anything (REQ-GIT-071).
   */
  worktreeStorageSubpath: z.string(),
  /** PD-SESSION-006: resolved and per-scope raw values for the six Settings › Session store rules. */
  storeConfig: StoreConfigViewSchema.optional(),
  delegationStrategy: z.enum(DELEGATION_STRATEGY_NAMES),
  /** PD-ORCH-021 clause 1: the default money-slider stop and the scope that states it (`default`: the shipped `regular`). */
  moneySlider: z.object({ stop: z.enum(MONEY_STOPS), origin: z.enum(['default', 'global', 'workspace']) }),
  /** PD-ORCH-021 clauses 2 and 9: the levers a stop reads, with where each comes from — what the composer's preview resolves. */
  moneyLevers: MoneyLeversSchema.nullable(),
  /**
   * REQ-CONFIG-229: the referential stage's messages in its order, less the loader's synthetic copies' sign-in messages
   * where the original's stands beside them (PD-CONFIG-020 clause 5): a copy says again what its original says.
   */
  referential: z.array(z.string()),
  /**
   * PD-CONFIG-020 clause 5: each message of `referential` that says only that a configured model's sign-in provider is not
   * authenticated (REQ-CONFIG-083), with that provider, so Settings › Models can answer it at the provider's row without
   * reading the sentence. `{}` when the snapshot is fatal; absent reads as none.
   */
  signInReferences: z.record(z.string(), z.string()).optional(),
  warnings: z.array(z.string()),
  files: z.object({ workspace: z.string(), global: z.string() }),
});
export type ConfigSnapshot = z.infer<typeof ConfigSnapshotSchema>;
export type SlotView = z.infer<typeof SlotViewSchema>;
export type RoleView = z.infer<typeof RoleViewSchema>;
export type RuntimeView = z.infer<typeof RuntimeViewSchema>;

/**
 * One role's field edits at one scope: a model (null is the baseline, removing the key) or its unset, a reasoning level
 * or its unset, and — PD-CONFIG-016, the Delegation matrix's two lists — the role's `delegates_to` and its `tools`,
 * each written WHOLE because both are lists a configuration file replaces wholesale (REQ-CONFIG-101). Both are stated
 * as the file should then hold them; neither is sparse. `tools` carries the delegation tool with the rest, so a
 * promotion states the role's full declaration rather than the one name that moved. PD-CONFIG-017 adds a persona's
 * three prompt fields (REQ-CONFIG-100) — its inline `system_prompt`, its `system_prompt_file` path and its
 * `model_family_variants` map — the first two sparse (a key set or removed), the map written whole.
 */
export const RoleFieldEditsSchema = z.object({
  model: z.string().max(NAME_MAX).nullable().optional(),
  unsetModel: z.boolean().optional(),
  thinking: z.enum(ROLE_REASONING_NAMES).nullable().optional(),
  unsetThinking: z.boolean().optional(),
  /** PD-CONFIG-015: per-role permission edits committed by Save (`null` clears a lower-layer pin; `unset*` removes the key). */
  permissionMode: z.enum(PERMISSION_PRESETS).nullable().optional(),
  unsetPermissionMode: z.boolean().optional(),
  readOnly: z.boolean().optional(),
  unsetReadOnly: z.boolean().optional(),
  canPublishArtifacts: z.boolean().optional(),
  unsetCanPublishArtifacts: z.boolean().optional(),
  delegatesTo: z.array(z.string().max(NAME_MAX)).max(LIST_MAX).optional(),
  tools: z.array(z.string().max(NAME_MAX)).max(LIST_MAX).optional(),
  /**
   * PD-CONFIG-017 (REQ-CONFIG-100): a persona's three prompt fields. A stated `systemPrompt` is **never empty** — the
   * run host reads a falsy `system_prompt` as unstated and falls through to the file, so an empty inline prompt would
   * leave the surface drawing "inline" while the agent receives the file; the surface that empties it removes the key
   * (`unsetSystemPrompt`) and says so in words. `systemPromptFile` is a PATH VALUE and nothing here reads or writes a
   * file. `modelFamilyVariants` is a map a configuration replaces wholesale, so it is written WHOLE, as the file is
   * then to hold it; `unsetModelFamilyVariants` removes the key where the screen means to state no map at all.
   */
  systemPrompt: z.string().min(1).max(FREE_TEXT_MAX).optional(),
  unsetSystemPrompt: z.boolean().optional(),
  systemPromptFile: z.string().min(1).max(PATH_MAX).optional(),
  unsetSystemPromptFile: z.boolean().optional(),
  modelFamilyVariants: z.record(z.string().max(NAME_MAX), z.string().max(FREE_TEXT_MAX)).optional(),
  unsetModelFamilyVariants: z.boolean().optional(),

}).strict();
export type RoleFieldEditsPayload = z.infer<typeof RoleFieldEditsSchema>;
/**
 * REQ-CONFIG-259: "Role edits carry a per-field scope"; REQ-CONFIG-341: an Unset records "a pending unset of (role, field,
 * scope)". A role's edits are held under the scope each was made at, so a model unset at the workspace and a reasoning
 * unset at the global layer land where each was made, and a model unset at the workspace survives a model picked at the
 * global layer (defect note `a-roles-pending-edits-at-two-scopes-save-at-the-last-scope-only.md`; the edit carried one
 * scope for the whole entry until 2026-10-02). Strict, so an entry in the old one-scope shape is refused rather than read
 * as no edit at all.
 */
export const RoleEditSchema = z.object({
  workspace: RoleFieldEditsSchema.optional(),
  global: RoleFieldEditsSchema.optional(),
}).strict();
/**
 * REQ-CONFIG-256: the four `display:` fields, written per field and spelled as the file spells them
 * (REQ-CONFIG-172), so a `display:` key this screen does not offer is left as the file states it.
 */
export const DisplaySaveSchema = z.object({
  show_tool_results: z.boolean().optional(),
  show_tool_inputs: z.boolean().optional(),
  tool_result_max_lines: z.number().int().min(0).optional(),
  tool_input_max_lines: z.number().int().min(0).optional(),
});
export type DisplaySavePayload = z.infer<typeof DisplaySaveSchema>;

/**
 * REQ-CONFIG-256/258 (ADR-0063): the three `skills` keys the desktop save writes, into the **workspace**
 * file only and with no per-field scope of their own.
 *
 * A map value of `null` **removes** that skill's key. The screen sends one where the chosen mode is the
 * baseline (`name-only` / `default`) and no lower layer states a policy for that skill, which is
 * REQ-CONFIG-258's sparse rule; where a lower layer does state one, it sends the baseline explicitly
 * instead, so returning one skill to the baseline is possible from the screen at all. Because `skills` is
 * section-class and both maps overlay per skill name (REQ-CONFIG-042/048), writing them this way overlays
 * exactly the skills the workspace names and never discards the global scope's policy for any other.
 */
export const SkillsSaveSchema = z.object({
  enabled: z.boolean().optional(),
  overrides: z.record(z.string().max(NAME_MAX), z.enum(SKILL_LOAD_MODE_NAMES).nullable()).optional(),
  invocationOverrides: z.record(z.string().max(NAME_MAX), z.enum(SKILL_INVOCATION_MODE_NAMES).nullable()).optional(),
});
export type SkillsSavePayload = z.infer<typeof SkillsSaveSchema>;

/**
 * PD-WORKSPACE-002: the `instructions.overrides` key the desktop save writes, into the **workspace**
 * file only and with no per-field scope of its own, on REQ-CONFIG-258's sparse terms.
 *
 * A map value of `null` **removes** that file's key. The screen sends one where the chosen state is the
 * baseline (`on`) and no lower layer states a policy for that file; where a lower layer does state one,
 * it sends the baseline explicitly instead, so returning one file to the baseline is possible from the
 * screen at all.
 */
export const InstructionsSaveSchema = z.object({
  overrides: z.record(z.string().max(PATH_MAX), z.enum(INSTRUCTION_STATE_NAMES).nullable()).optional(),
});
export type InstructionsSavePayload = z.infer<typeof InstructionsSaveSchema>;

/** REQ-CONFIG-256: the desktop save's enumerable key set. */
/**
 * REQ-CONFIG-256's "Written keys are exactly", for the runtime section, as a closed list: its eight runtime keys, the per-agent
 * timeout (PD-CONFIG-003), the improvement analysis timeout (PD-CONFIG-003 revision 2) and the six confinement and egress
 * fields (REQ-SANDBOX-113). `DesktopSaveSchema` refuses any other runtime key, and the settings screen's runtime keys equal
 * this list (`pendingFrom`); until 2026-10-07 the schema took any key, which is how a control over a key no list named got
 * through (`docs/archive/defects/the-improvement-analysis-timeout-control-writes-a-key-no-settings-list-names.md`).
 */
export const DESKTOP_SAVE_RUNTIME_KEYS = [
  'max_depth', 'max_active_children', 'max_iterations', 'allow_outside_workspace', 'permission_mode', 'improvement_collector_enabled', 'keep_going', 'run_start_mode',
  'child_timeout', 'improvement_collector_timeout',
  'sandbox_mode', 'sandbox_writable_roots', 'sandbox_allow_network', 'network_egress_policy', 'network_allowed_hosts', 'network_denied_hosts',
] as const;
export type DesktopSaveRuntimeKey = (typeof DESKTOP_SAVE_RUNTIME_KEYS)[number];

/** OQ-457, PD-CONFIG-010: the changed `dictation:` keys, each held to the loader's rule. A null value removes a key. No key here is a credential. */
export const DictationSaveSchema = z.object({
  backend: z.enum(DICTATION_BACKEND_NAMES).optional(),
  local_model: z.string().max(NAME_MAX).nullable().optional(),
  base_url: z.string().max(PATH_MAX).nullable().optional(),
  model: z.string().max(NAME_MAX).nullable().optional(),
  language: z.string().max(NAME_MAX).nullable().optional(),
}).strict().superRefine((save, ctx) => {
  for (const key of ['local_model', 'base_url', 'language'] as const) {
    const problem = dictationFieldProblem(key, save[key] ?? null);
    if (problem !== null) ctx.addIssue({ code: 'custom', path: [key], message: problem });
  }
});
export type DictationSavePayload = z.infer<typeof DictationSaveSchema>;

/**
 * PD-SESSION-006 (R-149): one scope's edits on Settings › Session store. Each `unset*` removes that key from the
 * scope file (allowing Reset to defaults or inheriting from a lower scope).
 */
export const StoreFieldEditsSchema = z.object({
  checkpointsEnabled: z.boolean().nullable().optional(),
  unsetCheckpointsEnabled: z.boolean().optional(),
  checkpointsMaxPerSession: z.number().int().min(1).optional(),
  unsetCheckpointsMaxPerSession: z.boolean().optional(),
  checkpointsIncludeUntracked: z.boolean().optional(),
  unsetCheckpointsIncludeUntracked: z.boolean().optional(),
  worktreeStorageSubpath: z.string().max(PATH_MAX).optional(),
  unsetWorktreeStorageSubpath: z.boolean().optional(),
  eventRetentionPerSession: z.number().int().min(0).optional(),
  unsetEventRetentionPerSession: z.boolean().optional(),
  sessionLogLevel: z.string().max(NAME_MAX).optional(),
  unsetSessionLogLevel: z.boolean().optional(),
}).strict();
export type StoreFieldEditsPayload = z.infer<typeof StoreFieldEditsSchema>;
export const StoreSaveSchema = z.object({
  workspace: StoreFieldEditsSchema.optional(),
  global: StoreFieldEditsSchema.optional(),
}).strict();
export type StoreSavePayload = z.infer<typeof StoreSaveSchema>;

export const DesktopSaveSchema = z.object({
  profileChange: z.object({
    stamp: z.string().max(64),
    operation: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('repair'), confirmed: z.literal(true) }),
      z.object({ kind: z.literal('put'), original: z.string().max(100).optional(), portable: z.string().max(FREE_TEXT_MAX) }),
      z.object({ kind: z.literal('delete'), name: z.string().max(100), confirmed: z.literal(true) }),
      z.object({ kind: z.literal('default'), scope: z.enum(['workspace', 'global']), name: z.string().min(1).max(100).nullable().optional() }),
    ]),
  }).optional(),
  slots: z.partialRecord(z.enum(MODEL_SLOT_NAMES), z.string().max(NAME_MAX).nullable()).optional(),
  slotThinking: z.partialRecord(z.enum(MODEL_SLOT_NAMES), z.enum(REASONING_LEVEL_NAMES).nullable()).optional(),
  /** OQ-467: the runtime values are open-shaped (lists of roots and hosts among them), held to FREE_TEXT_MAX as JSON. */
  runtime: jsonBounded(z.partialRecord(z.enum(DESKTOP_SAVE_RUNTIME_KEYS), z.unknown())).optional(),
  circuitBreakerEnabled: z.boolean().optional(),
  /** PD-ORCH-018 clause 9: the changed keys of the review settings, into `circuit_breaker:`. */
  circuitBreakerReview: CircuitBreakerReviewSaveSchema.optional(),
  /** PD-TOOLS-022 clause 8: the changed keys of `advisor:`. */
  advisor: AdvisorSaveSchema.optional(),
  compressorThresholdPercentage: z.number().int().optional(),
  /** PD-MONITOR-014 clause 1: `compressor.default_threshold`, the default context size. */
  contextSize: ContextSizeSchema.optional(),
  delegationStrategy: z.enum(DELEGATION_STRATEGY_NAMES).optional(),
  /** PD-ORCH-021 clause 1: `rotaris.money_slider`, written from Settings › Runs into the workspace file. */
  moneySlider: z.enum(MONEY_STOPS).optional(),
  roles: z.record(z.string().max(NAME_MAX), RoleEditSchema).optional(),
  /** REQ-CONFIG-472 (Part AG): destination 1's four tool-row display fields. */
  display: DisplaySaveSchema.optional(),
  /** REQ-CONFIG-256/258 (ADR-0063): the three `skills` keys. Written SPARSELY — see `SkillsSaveSchema`. */
  skills: SkillsSaveSchema.optional(),
  /** PD-WORKSPACE-002: the `instructions.overrides` key. Written SPARSELY — see `InstructionsSaveSchema`. */
  instructions: InstructionsSaveSchema.optional(),
  /** OQ-457: the `dictation:` keys. */
  dictation: DictationSaveSchema.optional(),
  /** PD-SESSION-006: per-scope edits for the six Settings › Session store rules. */
  store: StoreSaveSchema.optional(),
});
export type DesktopSavePayload = z.infer<typeof DesktopSaveSchema>;

/**
 * PD-CONFIG-022 clause 3: the settings that bound what a run may do on its own. Changed on a Settings page and not saved, one
 * binds the next run where it is stricter than what the files state; a looser value waits for Save.
 */
export type GuardSetting = 'permission_mode' | 'allow_outside_workspace' | 'run_start_mode' | 'circuit_breaker';

/**
 * Whether `value` leaves a run less bounded than `stated` does, `undefined` being a setting no file states. The one reading of the
 * rule: the overlay at a run's start (`overlayLiveState`) and the page's words beside an unsaved change (`UnsavedCue`) both ask it.
 */
export function loosensGuard(setting: GuardSetting, value: unknown, stated: unknown): boolean {
  switch (setting) {
    case 'permission_mode': {
      // The loader reads a boolean or a number as text and resolves any unrecognised value to the strictest preset; a
      // value of another type counts as absent, which is the default. Compared here as the loader resolved it.
      const text = typeof stated === 'string' ? stated : typeof stated === 'number' ? String(stated) : typeof stated === 'boolean' ? (stated ? 'true' : 'false') : '';
      return presetRank(String(value)) > presetRank(text);
    }
    case 'allow_outside_workspace': return value !== false && stated !== true;
    case 'run_start_mode': return value !== 'plan' && stated === 'plan';
    case 'circuit_breaker': return value !== true && stated !== false;
  }
}

/** ADR-0037 Tier B: the values a Settings page changed and did not save, as the run host applies them at its workspace's run starts (PD-CONFIG-022). */
export const LiveStateSchema = z.object({
  slots: z.partialRecord(z.enum(MODEL_SLOT_NAMES), z.string().max(NAME_MAX).nullable()).optional(),
  slotThinking: z.partialRecord(z.enum(MODEL_SLOT_NAMES), z.enum(REASONING_LEVEL_NAMES).nullable()).optional(),
  delegationStrategy: z.enum(DELEGATION_STRATEGY_NAMES).optional(),
  /** PD-ORCH-021: the screen's default stop, saved or not; a session holding its own stop is not moved by it. */
  moneySlider: z.enum(MONEY_STOPS).optional(),
  /** OQ-467: open-shaped, held to FREE_TEXT_MAX as JSON. */
  runtime: jsonBounded(z.record(z.string().max(NAME_MAX), z.unknown())).optional(),
  circuitBreakerEnabled: z.boolean().optional(),
  compressorThresholdPercentage: z.number().int().optional(),
  /** PD-MONITOR-014 clause 1: `compressor.default_threshold`, the default context size. */
  contextSize: ContextSizeSchema.optional(),
});
export type LiveStatePayload = z.infer<typeof LiveStateSchema>;
