import { readFileSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import type { Clocks, Result } from '@rotaris/kernel';
import { countNoun, err, ok } from '@rotaris/kernel';
import { declaredToolsOf, isDelegationTarget, NOT_DELEGATION_TARGETS, resolvePreset, SANDBOX_MODE_NAMES, SLOT_STAND_INS, type HeadlessPolicy, type ModelContext, type ModelTier, type MoneyStop, type SandboxModeName, type RunOverride, resolveMoneyStop, type ConfigSnapshot, type RunOverrides } from '@rotaris/contracts';
import { compressionTrigger, modelContextOf, effectivePricing, isPlainMap, modelCapInForce, launchConfigurationSnapshot, loadConfiguration, moneyLeversOf, overlayLiveState, PROJECT_SETTINGS_FILE, providerEffort, readProjectSnapshot, readSavedConfiguration, renderFatal, syntheticOriginOf, type BuiltinLaunch, type LiveState, type LoadedConfiguration, type ModelEntry, type ProjectSnapshot, resolveAgain, loadProfileConfiguration, modelIdentity, parseRunProfileRecord, PROFILE_FILE, runProfileRecord, liveStateOfOverrides, snapshotOf, type SavedRunProfile } from '@rotaris/config';
import { renderUnavailability, type AvailabilityVerdict, type PolicyRead } from '@rotaris/agent-tools';
import { BUILT_IN_PERSONAS, parseLogLevel, resolveRole, RUN_CONFIG_DEFAULTS, TIER_ROLES, type AdvisorSetup, type CatalogueEntry, type ClassifierSlots, type HelperModel, type ModelChoice, type ModelLookup, type ModelSetup, type Persona, type PersonaResolver, type ResolvedTrigger, type RoleName, type RunSetup, type RuntimePosture, type TierRole } from '@rotaris/engine';
import { runReach } from './reach.js';
import { appliedConfiguration, childBudgetOf, runSpendOf, strategyAtStart } from './spend.js';
import { AiSdkModelClient, DefaultAgentBackend, type AgentBackend, type ModelClient, type ModelRef, type ThinkingLevel } from '@rotaris/model';

/**
 * ADR-0036 / ADR-0037 at the run-host root: one load per run start (Tier B — the files, then the live
 * state main holds, then the loader's own passes), turned into what the engine takes — the model setup,
 * the runtime posture, the persona resolver. Nothing here is read from the environment any more except
 * the one stopgap the map names: the dialect switch (`…_MODEL_DIALECT=scripted`, verification only), which `scriptedDialect`
 * reads behind `__ROTARIS_SEAMS__`, so a packaged build carries neither the read nor the name.
 *
 * Credentials: a model naming an `auth_provider` (REQ-CONFIG-083, REQ-PROVIDER-092) authenticates with the
 * bearer main LEASED to this run for that provider (ADR-0030; `session.start` asks `credentials.lease` for the
 * providers `authProvidersOf` names, REQ-PROVIDER-066); a model naming none uses its `api_key` or
 * `api_key_env`, resolved per request. Since Part L every call resolves the credential OF THE MODEL IT GOES TO
 * (`credentialFor`, keyed by what a `ModelRef` carries): the classifier's slot, the loop classifier's model, the
 * summariser's `default_summary_model` (REQ-CONFIG-065) and a child persona's own model each carry their own
 * bearer or key. (Until then every call of a run authenticated with the entry model's resolver — a second
 * provider on `small_model` got the wrong bearer; ADR-0030's note.) The entry role's model TIER (REQ-ORCH-023)
 * is the slot alias its model resolved through (`resolved_persona_model_tiers`), no longer an environment
 * variable.
 */
/** The provider family whose models are answered by the locally installed tool, not an endpoint (REQ-PROVIDER-005). */
export const LOCAL_SDK_PROVIDER = 'claude-code';

export const PROVIDER_BASE_URLS: Readonly<Record<string, string>> = Object.freeze({
  openai: 'https://api.openai.com/v1',
});
export const SCRIPTED_PROVIDER = 'scripted';

/**
 * OQ-312 (ruled 2026-10-14 under R-072, no directive): whether a `models:` entry's provider is answered by the scripted client.
 * Only in a build with the verification seams: with `__ROTARIS_SEAMS__` false (a packaged build) a `scripted` entry with no
 * `base_url` is a provider this build knows no endpoint for, refused as any other (REQ-EVENTS-021/019), and one with a
 * `base_url` is an OpenAI-compatible provider name authenticated as configured (REQ-CONFIG-082, ADR-0029/0030). Until the
 * ruling's build the provider was tested bare, and a shipped build answered it with the scripted client and no credential
 * (docs/archive/defects/a-packaged-build-answers-a-scripted-provider-entry-with-the-scripted-client.md).
 */
export function isScriptedProvider(provider: string): boolean {
  return __ROTARIS_SEAMS__ && provider === SCRIPTED_PROVIDER;
}

export interface RuntimeFromConfiguration extends RuntimePosture {
  readonly approvalTimeoutMs: number;
  readonly headlessPolicy: HeadlessPolicy;
  readonly allowOutsideWorkspace: boolean;
  readonly additionalReadOnlyRoots: readonly string[];
  /** REQ-CONFIG-116: `runtime.shell_command_timeout`, seconds. */
  readonly shellCommandTimeoutS: number;
  /** REQ-ORCH-025: `single` | `swarm` | null, from `rotaris.delegation_strategy`. */
  readonly runOverride: RunOverride | null;
  /** PD-ORCH-020: true under `rotaris.delegation_strategy: intelligent`; the run then chooses its strategy as it starts. */
  readonly chooseStrategy: boolean;
  readonly retentionCap: number;
  readonly iterationLimit: number;
  readonly consecutiveRetryLimit: number;
  readonly transientRetries: number;
  /** REQ-ORCH-092: `auto_retries_validation`. */
  readonly validationRetries: number;
  readonly modelTimeoutS: number;
  /** REQ-CONFIG-114: `llm_response_timeout`, floored at 30 s here whatever the file says. */
  readonly llmResponseTimeoutS: number;
  readonly loopClassificationTimeoutS: number;
  /**
   * ADR-0022: what the terminal enforcement point needs to render this run's confinement afresh for
   * each call (REQ-SANDBOX-093) — the mode in force (the layered key with the launch dialog's
   * override already folded in, REQ-SANDBOX-122), the configured additional writable roots
   * (REQ-SANDBOX-050/058), the network opt-in (REQ-SANDBOX-051/059), and the verdict that governed
   * whether this run was allowed to start at all (REQ-SANDBOX-094).
   */
  readonly confinement: {
    readonly mode: SandboxModeName;
    readonly writableRoots: readonly string[];
    readonly allowNetwork: boolean;
    readonly verdict: AvailabilityVerdict | null;
  };
}

export function runtimeFromConfiguration(cfg: LoadedConfiguration, verdict: AvailabilityVerdict | null = null, sharedQuotaCaps: Readonly<Record<string, number>> = {}): RuntimeFromConfiguration {
  const r = cfg.runtime;
  return {
    permissionMode: resolvePreset(r.permission_mode).preset,
    allowUnsandboxedAutonomous: r.allow_unsandboxed_autonomous,
    /*
     * ADR-0022 / REQ-SANDBOX-093: the pair the run records. `requested` is the selection;
     * `available` is the probe's VERDICT, never the selection restated. REQ-SANDBOX-098: the input
     * to permission-mode resolution requires both, and selection alone must never count as present
     * — treating it as present would remove the tightening while commands executed unconfined.
     * A run that asked for confinement this host cannot deliver never reaches here at all: the gate
     * in `prepareRun` refuses it before the session exists (REQ-SANDBOX-095). A retrospective's setup,
     * which meets no gate (`PrepareOptions.retrospective`), does reach here with `requested` true and
     * `available` false where the verdict is unsettled or unavailable — and still no run: that setup
     * is never cached into `configured` nor handed to a run, so no run records this pair from it
     * (REQ-SANDBOX-094).
     */
    sandbox: { requested: r.sandbox_mode !== 'off', available: verdict?.available ?? false, backend: verdict?.available === true ? verdict.backend : '' },
    // REQ-SANDBOX-122: the mode in force for this run, which `prepareRun` already folded the launch override into
    // (`r.sandbox_mode` is the effective mode, `off` when none is configured); the session row records it.
    sandboxMode: r.sandbox_mode,
    confinement: { mode: r.sandbox_mode, writableRoots: r.sandbox_writable_roots, allowNetwork: r.sandbox_allow_network, verdict },
    sessionLogLevel: parseLogLevel(r.session_log_level).level,
    modelConcurrencyCap: null,
    // REQ-CONFIG-094 under PD-PROVIDER-001: the entry's stated cap, else its provider's declared one (`modelCapInForce`).
    modelCapFor: (modelKey) => modelCapInForce(cfg.models[modelKey], sharedQuotaCaps),
    // PD-ORCH-019 clause 4: a `max_depth` of 3 or more is the no-limit step.
    childBudget: childBudgetOf(cfg),
    drainTimeoutMs: Math.round(r.shutdown_drain_timeout * 1000),
    approvalTimeoutMs: Math.round(r.approval_timeout_seconds * 1000),
    headlessPolicy: r.headless_approval_policy,
    allowOutsideWorkspace: r.allow_outside_workspace,
    additionalReadOnlyRoots: r.additional_read_only_roots,
    shellCommandTimeoutS: r.shell_command_timeout,
    // PD-ORCH-020: `intelligent` puts no override on the run until its strategy is chosen, inside the run's start.
    runOverride: cfg.delegationStrategy === 'orchestrator' || cfg.delegationStrategy === 'intelligent' ? null : cfg.delegationStrategy,
    chooseStrategy: cfg.delegationStrategy === 'intelligent',
    retentionCap: r.event_retention_per_session,
    messageLimit: r.message_limit,
    iterationLimit: r.max_iterations,
    consecutiveRetryLimit: r.task_consecutive_retry_limit,
    transientRetries: r.auto_retries_transient,
    validationRetries: r.auto_retries_validation,
    modelTimeoutS: r.model_timeout,
    llmResponseTimeoutS: Math.max(30, r.llm_response_timeout),
    loopClassificationTimeoutS: r.loop_classification_timeout,
    // REQ-ORCH-088: `runtime.child_timeout` reaches the run (it was read by the loader and never handed over before Part Q).
    childTimeoutMs: Math.round(r.child_timeout * 1000),
    // PD-ORCH-004: `runtime.child_stall_timeout` reaches the run as the window of the progress rule — the first reader
    // of a key the loader validated from the start.
    childStallTimeoutMs: Math.round(r.child_stall_timeout * 1000),
    // REQ-ORCH-134 / PD-ORCH-005 clause 2: `runtime.graceful_pause_tool_deadline` reaches the run as the pause's tool
    // deadline — the first reader of a key the loader validated from the start.
    pauseToolDeadlineMs: Math.round(r.graceful_pause_tool_deadline * 1000),
    // REQ-ORCH-152 / REQ-CONFIG-476: the run-start mode reaches the run. The loader validated the key from Part I
    // and nothing read it until the plan gate was built (ADR-0062).
    runStartMode: r.run_start_mode,
  };
}

/** What one `fetch` call reads, with the cost of the read for the log. */
export type EgressRead = PolicyRead & { readonly loadMs: number };

/**
 * REQ-SANDBOX-038 / REQ-SANDBOX-118 / REQ-TOOLS-089: the egress policy the `fetch` tool enforces is read from
 * the owning run's CURRENT SAVED configuration at each call — the files and the discovery snapshot only, never
 * the live state main holds for the settings surface (an unsaved edit reaches nothing). A saved edit to the host
 * lists therefore takes effect on the next fetch with no restart, and two runs in one process each read their own
 * workspace's lists. A fatal load refuses the call (fail closed, REQ-SANDBOX-032). The read is `readSavedConfiguration`'s:
 * a full load when any file it reads has changed since the last, otherwise one `stat` of each; the cost is logged.
 */
export function egressReader(globalDir: string, workspaceRoot: string, clocks: Clocks): () => Promise<EgressRead> {
  return async () => {
    const started = clocks.monotonic.now();
    const loaded = readSavedConfiguration({ globalDir, workspaceRoot, now: () => clocks.monotonic.now() });
    const loadMs = clocks.monotonic.now() - started;
    if (!loaded.ok) return { ok: false, reason: renderFatal(loaded.error), loadMs };
    const r = loaded.value.runtime;
    return {
      ok: true, loadMs,
      policy: { denied: r.network_denied_hosts, allowed: r.network_allowed_hosts, defaultDisposition: r.network_egress_policy },
      toolCallTimeoutS: r.tool_call_timeout,
    };
  };
}

export function thinkingOf(entry: Pick<ModelEntry, 'thinking'> | null | undefined): ThinkingLevel {
  const t = entry?.thinking;
  return t === null || t === undefined || t === 'auto' ? 'unset' : t;
}

/**
 * A `models:` entry as the model port's reference; null when the entry is absent or has no reachable endpoint. Under
 * the scripted dialect the reference keeps the entry's own provider family (Part Q: two scripted providers must stay
 * distinct for REQ-NOTIFY-082's candidate rule); the scripted client answers for every family regardless. An entry naming the
 * `scripted` provider is the scripted client's only where the seams are compiled in (`isScriptedProvider`, OQ-312).
 */
export function modelRefOf(cfg: LoadedConfiguration, name: string | null, scripted: boolean): ModelRef | null {
  if (name === null) return null;
  const entry = cfg.models[name];
  if (!entry) return null;
  if (scripted || isScriptedProvider(entry.provider)) return { providerId: entry.provider === '' ? SCRIPTED_PROVIDER : entry.provider, modelId: entry.model_id, dialect: 'chat', acceptsImageInput: entry.accepts_image_input };
  // PD-PROVIDER-002 / REQ-PROVIDER-005: the local-sdk provider's models have no endpoint, by declaration; the local tool answers them.
  if (entry.provider === LOCAL_SDK_PROVIDER) return { providerId: entry.provider, modelId: entry.model_id, dialect: 'chat', acceptsImageInput: entry.accepts_image_input };
  const baseUrl = entry.base_url ?? PROVIDER_BASE_URLS[entry.provider];
  if (!baseUrl) return null;
  const dialect = entry.api_mode === 'responses' && !entry.disable_responses_api ? 'responses' : 'chat';
  return { providerId: entry.provider, modelId: entry.model_id, dialect, baseUrl, acceptsImageInput: entry.accepts_image_input, reasoningEfforts: reasoningEffortsOf(entry) };
}

const THINKING_LEVELS: readonly ThinkingLevel[] = ['off', 'low', 'medium', 'high', 'xhigh', 'max', 'unset'];
/**
 * PD-CONFIG-007 (REQ-CONFIG-089/092 extended): what each thinking level sends this entry's endpoint, by the one rule
 * `providerEffort` states — an explicit `reasoning_effort` verbatim, else the `reasoning_effort_map`'s spelling, else
 * the built-in route. The model port reads the table at dispatch, so a level switched mid-run (`setReasoning`) or a
 * role's synthetic copy (REQ-CONFIG-079) reaches the endpoint by the same rule as the configured one.
 */
export function reasoningEffortsOf(entry: ModelEntry): Readonly<Partial<Record<ThinkingLevel, string | null>>> {
  return Object.fromEntries(THINKING_LEVELS.map((level) => [level, providerEffort({ ...entry, thinking: level === 'unset' ? null : level })]));
}

/** REQ-CONFIG-083 / REQ-PROVIDER-092: an `auth_provider` reads the leased bearer; otherwise `api_key` outranks `api_key_env`. Read per request. */
export function credentialResolver(entry: ModelEntry | undefined, env: Readonly<Record<string, string | undefined>>, bearers: () => Readonly<Record<string, string>> = () => ({})): () => Promise<string> {
  return async () => {
    if (entry?.auth_provider) return bearers()[entry.auth_provider] ?? '';
    return entry?.api_key ?? (entry?.api_key_env ? env[entry.api_key_env] ?? '' : '');
  };
}

/** What a `ModelRef` carries, as the key a credential is looked up by: two entries alike in all three share one. */
export function credentialKey(ref: ModelRef): string {
  return `${ref.providerId}|${ref.baseUrl ?? ''}|${ref.modelId}`;
}

/**
 * ADR-0030 per model: one resolver per `models:` entry, found by the reference a call carries; a reference no
 * entry produced (a scripted stand-in, a mid-run switch to an unknown key) falls back to the entry model's
 * resolver with a warning, so no call goes out with no credential at all.
 */
export function credentialFactory(cfg: LoadedConfiguration, scripted: boolean, env: Readonly<Record<string, string | undefined>>, bearers: () => Readonly<Record<string, string>>, entry: () => Promise<string>, warn: (m: string) => void): (model: ModelRef) => () => Promise<string> {
  const byKey = new Map<string, () => Promise<string>>();
  for (const [name, e] of Object.entries(cfg.models)) {
    const ref = modelRefOf(cfg, name, scripted);
    if (!ref) continue;
    const key = credentialKey(ref);
    if (!byKey.has(key)) byKey.set(key, isScriptedProvider(ref.providerId) ? async () => '' : credentialResolver(e, env, bearers));
  }
  const warned = new Set<string>();
  return (model) => {
    const found = byKey.get(credentialKey(model));
    if (found) return found;
    if (isScriptedProvider(model.providerId)) return async () => '';
    if (!warned.has(credentialKey(model))) { warned.add(credentialKey(model)); warn(`credential lease: no models: entry produced ${model.providerId}/${model.modelId}; the entry model's credential is used for it`); }
    return entry;
  };
}

/** REQ-PROVIDER-066: the sign-in providers behind every configured model, each once, sorted. */
export function authProvidersOf(cfg: LoadedConfiguration): string[] {
  return [...new Set(Object.values(cfg.models).map((m) => m.auth_provider).filter((p): p is string => typeof p === 'string' && p.length > 0))].sort();
}

/** REQ-ORCH-023 / ADR-0028: the entry role's tier is the slot its model resolved through; none → undetermined. */
export function entryTierOf(cfg: LoadedConfiguration): ModelTier | null {
  const alias = cfg.resolvedPersonaModelTiers[cfg.defaultPersona];
  return alias === 'small_model' ? 'small' : alias === 'medium_model' ? 'medium' : alias === 'large_model' ? 'large' : null;
}

/** Decision 3 of the plan: `personas:` overlaid on the built-in table — stated fields win, the prompt is the file's when it supplies one. */
export function personaResolverFor(cfg: LoadedConfiguration, scripted: boolean, warn: (m: string) => void): PersonaResolver {
  const stated = (role: string, field: string): boolean => {
    const personas = cfg.merged['personas'];
    const entry = personas && typeof personas === 'object' ? (personas as Record<string, unknown>)[role] : undefined;
    return entry !== null && typeof entry === 'object' && Object.prototype.hasOwnProperty.call(entry, field);
  };
  const cache = new Map<string, Persona | null>();
  const build = (role: string): Persona | null => {
    const entry = cfg.personas[role];
    const base = BUILT_IN_PERSONAS[role as RoleName];
    if (!entry && !base) return null;
    let prompt = base?.systemPrompt ?? '';
    if (entry?.system_prompt) prompt = entry.system_prompt;
    else if (entry?.system_prompt_file) {
      const file = isAbsolute(entry.system_prompt_file) ? entry.system_prompt_file : join(cfg.workspaceRoot, entry.system_prompt_file);
      try { prompt = readFileSync(file, 'utf8'); } catch (cause) { warn(`persona ${role}: system_prompt_file ${file} could not be read (${String(cause)}); the built-in prompt stands`); }
    }
    // REQ-TOOLS-002: the file's `tools:` when it states any, else the built-in role's — the rule the snapshot's role view reads too.
    const tools = declaredToolsOf(role, entry?.tools ?? []);
    const modelRef = entry ? modelRefOf(cfg, entry.model, scripted) : null;
    // REQ-CONFIG-110 / REQ-ORCH-144: the role's own fallback_model (already tier-substituted, REQ-CONFIG-073); a name no entry
    // resolves is a referential warning the loader already raised, and the role then falls back through the run-level slot.
    const fallbackRef = entry?.fallback_model ? modelRefOf(cfg, entry.fallback_model, scripted) : null;
    const persona: Persona = {
      name: role,
      tools,
      coordinatorOnly: stated(role, 'coordinator_only') ? entry!.coordinator_only : base?.coordinatorOnly ?? false,
      readOnly: stated(role, 'read_only') ? entry!.read_only : base?.readOnly ?? false,
      // REQ-CONFIG-106 (OQ-212, R-072): the flag the loader read and nothing carried until the repair of
      // can-publish-artifacts-is-read-and-never-gates-artifact-write.md; the tool port grants `artifact_write` by it.
      canPublishArtifacts: stated(role, 'can_publish_artifacts') ? entry!.can_publish_artifacts : base?.canPublishArtifacts ?? false,
      systemPrompt: prompt,
      implementer: tools.some((t) => ['write_file', 'haet_edit', 'haet', 'terminal'].includes(t)),
      // REQ-CONFIG-094 (live-run finding D5): the `models:` key beside the reference, a synthetic copy (REQ-CONFIG-081)
      // mapped to the entry the loader recorded it was copied from — the key a child of this role is recorded and capped under.
      ...(modelRef && entry ? { modelRef, modelKey: syntheticOriginOf(entry.model, cfg.syntheticOrigins), thinking: thinkingOf(cfg.models[entry.model]) } : {}),
      ...(fallbackRef && entry?.fallback_model ? { fallbackModel: fallbackRef, fallbackThinking: thinkingOf(cfg.models[entry.fallback_model]) } : {}),
      // REQ-CONFIG-109 / REQ-TOOLS-048: the role's `permission_mode` pin, parsed by the loader and read at agent
      // construction and at every mid-session change (REQ-TOOLS-074). Absent means the role takes the session's mode.
      ...(entry?.permission_mode ? { permissionMode: entry.permission_mode } : {}),
      // REQ-CONFIG-108: the role's `stall_timeout` substitutes for `runtime.child_stall_timeout` on its children
      // (PD-ORCH-004's progress rule is its reader); null or absent means the run's value.
      ...(typeof entry?.stall_timeout === 'number' ? { stallTimeoutMs: Math.round(entry.stall_timeout * 1000) } : {}),
      // REQ-CONFIG-107 / REQ-TOOLS-152: the role's `skip_auto_sibling_context` forces the omission `suppress_auto_context`
      // asks for; the engine reads it at each assembly of a child's payload. False or absent gives the index.
      ...(entry?.skip_auto_sibling_context === true ? { skipAutoSiblingContext: true } : {}),
      // REQ-CONFIG-103 / REQ-TOOLS-006 (4): the role's `tool_restrictions`, its keys already canonical (REQ-CONFIG-062). The
      // tool port and the write-scope refusal read it through `toolRestrictionsFor` (OQ-145); until acceptance finding A4
      // (R-067) the loader parsed it and nothing carried it here, so it narrowed no grant.
      ...(entry?.tool_restrictions ? { toolRestrictions: entry.tool_restrictions } : {}),
      // REQ-CONFIG-101 as OQ-229 reads it (R-072): a `delegates_to` that names any persona narrows the role's delegation targets;
      // an empty one narrows nothing. Until OQ-229's build the loader validated the list and nothing carried it here.
      ...(entry && entry.delegates_to.length > 0 ? { delegatesTo: entry.delegates_to } : {}),
    };
    return persona;
  };
  /*
   * OQ-229 (ruled 2026-10-07 under R-072): at run setup, once per run, each configured list whose effect a person could misread
   * is logged — an entry naming a persona the product runs itself, which permits nothing (OQ-228); a list on a persona whose
   * declared tools hold no `delegate`, which has no effect; a list that leaves its persona no delegation target; and an
   * explicitly stated empty list on a persona that holds `delegate`, which narrows nothing. The loader's referential and cycle
   * messages (REQ-CONFIG-231/232) are unchanged.
   */
  for (const role of Object.keys(cfg.personas)) {
    const entry = cfg.personas[role]!;
    const tools = declaredToolsOf(role, entry.tools ?? []);
    const list = entry.delegates_to;
    for (const target of list) if (!isDelegationTarget(target)) warn(`persona ${role}: delegates_to names '${target}', a persona the product runs itself (${NOT_DELEGATION_TARGETS[target]}), which is not a delegation target; the entry permits nothing (OQ-228, OQ-229)`);
    if (list.length > 0 && !tools.includes('delegate')) warn(`persona ${role}: delegates_to has no effect, since its tools hold no delegate (REQ-CONFIG-101, OQ-229)`);
    else if (list.length > 0 && !list.some((t) => isDelegationTarget(t) && Object.prototype.hasOwnProperty.call(cfg.personas, t))) warn(`persona ${role}: delegates_to (${list.join(', ')}) leaves it no delegation target, so every delegation it makes is refused (REQ-CONFIG-101, OQ-229)`);
    if (list.length === 0 && stated(role, 'delegates_to') && tools.includes('delegate')) warn(`persona ${role}: delegates_to is stated empty, which narrows nothing; leave delegate out of its tools to stop it delegating (REQ-CONFIG-101, OQ-229)`);
  }
  return {
    resolve: (name) => {
      const direct = cache.has(name) ? cache.get(name)! : (cache.set(name, build(name)), cache.get(name)!);
      if (direct) return { persona: direct, alias: null };
      const alias = resolveRole(name);
      if (!alias) return null;
      const target = cache.has(alias.persona.name) ? cache.get(alias.persona.name)! : (cache.set(alias.persona.name, build(alias.persona.name)), cache.get(alias.persona.name)!);
      return target ? { persona: target, alias: name } : null;
    },
    // OQ-228 (R-072): the delegation targets, every configured persona but the three the specification reserves. It was
    // `knownRoles: () => Object.keys(cfg.personas)`, which offered `intent-classifier` to every coordinator (finding P5).
    delegationTargets: () => Object.keys(cfg.personas).filter(isDelegationTarget),
  };
}

/**
 * REQ-ORCH-005's slots from the configuration: the three the classifier ladder may use. A slot whose model
 * names an `auth_provider` main could not lease is dropped with a warning, so REQ-ORCH-009's order consults
 * the next slot instead of sending a request that will be refused (`leased` is the map main answered; absent
 * means no lease was asked, as in tests and the scripted dialect).
 */
export function classifierSlotsOf(cfg: LoadedConfiguration, scripted: boolean, leased?: Readonly<Record<string, string>>, warn: (m: string) => void = () => undefined): ClassifierSlots {
  const slot = (name: string | null, label: string): ModelRef | null => {
    const ref = modelRefOf(cfg, name, scripted);
    if (!ref || !leased || name === null || scripted) return ref;
    const provider = cfg.models[name]?.auth_provider;
    if (provider && !leased[provider]) { warn(`${label} names ${name}, whose provider ${provider} is not authenticated; the slot is skipped for this run (REQ-ORCH-009)`); return null; }
    return ref;
  };
  return {
    small: slot(cfg.slots.small_model, 'small_model'),
    fallback: slot(cfg.slots.fallback_model, 'fallback_model'),
    summary: slot(cfg.slots.default_summary_model, 'default_summary_model'),
  };
}

/** REQ-ORCH-145 / REQ-CONFIG-086: the entry's own timeout and retry count, when stated, as the choice carries them. */
function settingsOf(entry: ModelEntry | undefined): Pick<ModelChoice, 'timeoutMs' | 'retries'> {
  return {
    ...(entry?.timeout === null || entry?.timeout === undefined ? {} : { timeoutMs: Math.round(entry.timeout * 1000) }),
    ...(entry?.num_retries === null || entry?.num_retries === undefined ? {} : { retries: entry.num_retries }),
  };
}

/** The keys the two scopes' files state under `models:` — everything else in `cfg.models` came from the discovery snapshot. */
function configuredModelKeys(cfg: LoadedConfiguration): Set<string> {
  const keys = new Set<string>();
  for (const scope of ['global', 'workspace'] as const) {
    for (const doc of [cfg.raw[scope].agents, cfg.raw[scope].models]) {
      const models = doc?.['models'];
      if (isPlainMap(models)) for (const k of Object.keys(models)) keys.add(k);
    }
  }
  return keys;
}

/**
 * Part Q / REQ-NOTIFY-082: every `models:` entry as the same-tier rule sees it. The provider identity is the sign-in
 * provider when the entry names one, else its family. A recorded role is a tier slot naming the model — the three
 * configured slots for a configured model, each authenticated provider's own picks in the snapshot for a discovered
 * one (the loader folds only the first provider's picks into the slots, so the per-provider roles are read from the
 * snapshot itself). A discovered model whose provider was not leased is present but unusable.
 */
export function catalogueOf(cfg: LoadedConfiguration, scripted: boolean, leased: Readonly<Record<string, string>> | undefined, snapshot: ProjectSnapshot | null): CatalogueEntry[] {
  const configured = configuredModelKeys(cfg);
  const roles = new Map<string, Set<TierRole>>();
  const add = (key: string, role: TierRole) => { const set = roles.get(key) ?? new Set<TierRole>(); set.add(role); roles.set(key, set); };
  for (const tier of TIER_ROLES) { const v = cfg.slots[tier]; if (v && cfg.models[v]) add(v, tier); }
  if (snapshot) {
    for (const rec of Object.values(snapshot.providers)) {
      if (!rec.authenticated) continue;
      for (const tier of TIER_ROLES) { const v = rec[tier]; if (typeof v === 'string' && cfg.models[v]) add(v, tier); }
    }
  }
  // Discovered = folded from the snapshot; everything else (the files' entries and the built-in defaults) is configured.
  const discovered = new Set<string>(snapshot ? Object.values(snapshot.providers).flatMap((rec) => (rec.authenticated ? rec.models.map((m) => m.id) : [])) : []);
  const out: CatalogueEntry[] = [];
  for (const [key, e] of Object.entries(cfg.models)) {
    const ref = modelRefOf(cfg, key, scripted);
    if (!ref) continue;
    const usable = scripted || !e.auth_provider || !leased || Boolean(leased[e.auth_provider]);
    // PD-MONITOR-001 revision 2 / REQ-CONFIG-088: the entry's prices ride with it, so the ladder prices a request at
    // the rates of the model it was sent to; absent unless both are set.
    const pricing = effectivePricing(e);
    out.push({ key, provider: e.auth_provider ?? e.provider, model: ref, thinking: thinkingOf(e), roles: [...(roles.get(key) ?? [])], origin: discovered.has(key) && !configured.has(key) ? 'discovered' : 'configured', usable, ...settingsOf(e), ...(pricing ? { pricing } : {}) });
  }
  return out;
}

/**
 * Part AH (ADR-0060) — REQ-MONITOR-080: the compressing model when `compressor.model` names one this run can
 * reach; null means the agent's own model, which is reachable, authenticated and able to hold the context by
 * construction. The name has already been substituted through the tier slots by the loader (REQ-CONFIG-073).
 */
export function compressorOf(cfg: LoadedConfiguration, scripted: boolean): { model: ModelRef; thinking: ThinkingLevel } | null {
  const name = cfg.compressor.model;
  const ref = modelRefOf(cfg, name, scripted);
  if (!ref || !name) return null;
  return { model: ref, thinking: thinkingOf(cfg.models[name]) };
}

/**
 * REQ-CONFIG-134 / REQ-MONITOR-078: the trigger for the model an agent actually calls, resolved by the ONE
 * implementation of the capacity ladder (`compressionTrigger`), the session's own context size before it (PD-MONITOR-014).
 * The entry is the one that produced the reference: two providers may offer one model id with different maximums, so the id
 * alone names an entry only where no entry gives the whole reference. A model this configuration does not name resolves
 * against the configured default, which is what REQ-MONITOR-078 (3) says to do when nothing better is known.
 */
export function compressionTriggerFor(cfg: LoadedConfiguration, scripted = false): (model: ModelRef, contextSize?: number | null) => ResolvedTrigger {
  const byReference = new Map<string, ModelEntry>();
  for (const [key, entry] of Object.entries(cfg.models)) {
    const ref = modelRefOf(cfg, key, scripted);
    if (ref !== null && !byReference.has(credentialKey(ref))) byReference.set(credentialKey(ref), entry);
  }
  return (model, contextSize = null) => {
    const entry = byReference.get(credentialKey(model)) ?? Object.values(cfg.models).find((e) => e.model_id === model.modelId) ?? null;
    return compressionTrigger(cfg.compressor, { context_compression_threshold: entry?.context_compression_threshold ?? null, max_input_tokens: entry?.max_input_tokens ?? null }, contextSize);
  };
}

/** REQ-MONITOR-049 / REQ-CONFIG-085 with PD-MONITOR-014: each configured model's maximum input and context size, by `models:` key. */
export function modelContextsOf(cfg: LoadedConfiguration): Record<string, ModelContext> {
  return Object.fromEntries(Object.entries(cfg.models).map(([key, entry]) => [key, modelContextOf(cfg.compressor, entry)]));
}

/** REQ-CONFIG-065: the summariser's model, when `default_summary_model` names one this run can reach. */
export function summariserOf(cfg: LoadedConfiguration, scripted: boolean): { model: ModelRef; thinking: ThinkingLevel } | null {
  const name = cfg.slots.default_summary_model;
  const ref = modelRefOf(cfg, name, scripted);
  if (!ref || !name) return null;
  const slot = cfg.slotThinking.default_summary_model;
  return { model: ref, thinking: slot && slot !== 'auto' ? slot : thinkingOf(cfg.models[name]) };
}

/** REQ-LIBRARY-037/040: explicit collector slot, then the medium-tier slot. */
export function improvementCollectorOf(cfg: LoadedConfiguration, scripted: boolean): { key: string; model: ModelRef; thinking: ThinkingLevel } | null {
  const slot = cfg.slots.improvement_collector_model ? 'improvement_collector_model' : SLOT_STAND_INS.improvement_collector_model.from;
  const name = cfg.slots[slot];
  const model = modelRefOf(cfg, name, scripted);
  if (!name || !model) return null;
  const configuredThinking = cfg.slotThinking[slot];
  return {
    key: name,
    model,
    thinking: configuredThinking && configuredThinking !== 'auto' ? configuredThinking : thinkingOf(cfg.models[name]),
  };
}

/**
 * OQ-189's ruling (R-071, PD-MONITOR-007): the post-run analyst's model once the session has had its say — the collector's
 * slot with the session's overrides followed (its key the override's, so the artifact names the model that ran), or not
 * `ok` where the pair it ends on is held out of quota, and then the analysis is skipped. Until 2026-10-06 the configured
 * model was called, and a provider that had refused it reported the analysis failed.
 */
export function postRunAnalystOf(collector: { readonly key: string; readonly model: ModelRef; readonly thinking: ThinkingLevel }, helperModel: HelperModel): { readonly ok: true; readonly key: string; readonly model: ModelRef; readonly thinking: ThinkingLevel } | { readonly ok: false; readonly reason: string } {
  const h = helperModel({ model: collector.model, thinking: collector.thinking });
  return h.ok ? { ok: true, key: h.key ?? collector.key, model: h.model, thinking: h.thinking } : h;
}

/**
 * PD-LIBRARY-002: the retrospective's own slot, then the medium tier — the ladder REQ-LIBRARY-040 states for
 * the sibling, which the directive adopts. A workspace where neither resolves captures no pass at all.
 */
export function retrospectiveOf(cfg: LoadedConfiguration, scripted: boolean): { key: string; model: ModelRef; thinking: ThinkingLevel } | null {
  const slot = cfg.slots.retrospective_model ? 'retrospective_model' : SLOT_STAND_INS.retrospective_model.from;
  const name = cfg.slots[slot];
  const model = modelRefOf(cfg, name, scripted);
  if (!name || !model) return null;
  const configuredThinking = cfg.slotThinking[slot];
  return {
    key: name,
    model,
    thinking: configuredThinking && configuredThinking !== 'auto' ? configuredThinking : thinkingOf(cfg.models[name]),
  };
}

/**
 * PD-TOOLS-022 clauses 5, 6 and 8: the advisor a run offers its agents — the `advisor_model` slot, then the large tier,
 * with the slot's reasoning level, the model's own timeout and the section's cap. Null where the switch is off, the cap is
 * 0, or neither slot names a model this run can reach; no agent is then offered the tool.
 */
export function advisorOf(cfg: LoadedConfiguration, scripted: boolean, modelTimeoutS: number): AdvisorSetup | null {
  if (!cfg.advisor.enabled || cfg.advisor.max_uses < 1) return null;
  const slot = cfg.slots.advisor_model ? 'advisor_model' : SLOT_STAND_INS.advisor_model.from;
  const name = cfg.slots[slot];
  const model = modelRefOf(cfg, name, scripted);
  if (!name || !model) return null;
  const configuredThinking = cfg.slotThinking[slot];
  return {
    model,
    thinking: configuredThinking && configuredThinking !== 'auto' ? configuredThinking : thinkingOf(cfg.models[name]),
    label: syntheticOriginOf(name, cfg.syntheticOrigins),
    maxUses: cfg.advisor.max_uses,
    timeoutMs: Math.round((cfg.models[name]?.timeout ?? modelTimeoutS) * 1000),
  };
}

export interface ConfiguredRun extends RunSetup {
  readonly cfg: LoadedConfiguration;
  readonly runtime: RuntimeFromConfiguration;
  readonly scripted: boolean;
  /** REQ-PROVIDER-066: the providers to lease before the run starts. */
  readonly authProviders: readonly string[];
  /** The entry model's sign-in provider, when it names one: an unleased one refuses the run (REQ-WORKSPACE-137). */
  readonly entryAuthProvider: string | null;
  readonly tier: ModelTier | null;
  /** PD-CONFIG-021: a profiled run's composed instructions, held for the session in place of a fresh read of the files. */
  readonly profileInstructions?: string;
  /** PD-CONFIG-021 clause 2: what a continued session went on without, for the person following it. */
  readonly profileWithdrawals?: readonly string[];
}

/** What the store holds of the profile a session was started with; a `record` of null is one whose settings are missing. */
export interface HeldRunProfile { readonly name: string; readonly record: string | null }

export interface ConfigureDeps {
  readonly clocks: Clocks;
  readonly globalDir: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** REQ-MCP-033 / ADR-0035 (Part T): what the reserved token launches — this application's own executable with the token first. */
  readonly codeIntelligenceLaunch?: BuiltinLaunch | null;
  /**
   * The scripted client: every model under the dialect switch, or an entry naming the `scripted` provider — both verification
   * only, and neither reachable in a packaged build (`isScriptedProvider`, OQ-312), where `host.ts` hands a function that throws.
   */
  readonly scriptedClient: () => ModelClient;
  readonly onRequest: (info: { url: string; method: string; headers: Record<string, string> }) => void;
  readonly log: (m: string) => void;
  /** ADR-0037 Tier B: the settings store's current values, as main last told this process. */
  /** What the Settings page open on this workspace holds unsaved; empty where none does (PD-CONFIG-022). */
  readonly liveState: (workspaceRoot: string) => LiveState;
  /** ADR-0030: the bearers main leased for this workspace's current run, read per request. */
  readonly bearers: (workspaceRoot: string) => Readonly<Record<string, string>>;
  /**
   * REQ-PROVIDER-068 / REQ-PROVIDER-070/076: what main has leased since — a run's bearers with every renewal laid over
   * them, and the request headers a sign-in provider's API needs. Absent in tests and under the scripted dialect.
   */
  /**
   * PD-PROVIDER-002: the client that answers a `claude-code` model through the Claude Code tool installed on this
   * machine. Absent in tests and under the scripted dialect; with it absent such a model has no client to reach.
   */
  readonly claudeCli?: ModelClient;
  readonly leasedCredentials?: { overlay(run: Readonly<Record<string, string>>): Readonly<Record<string, string>>; headersFor(provider: string): Readonly<Record<string, string>> | undefined };
  /**
   * ADR-0022 / REQ-SANDBOX-067: the CACHED availability verdict, owned at application lifetime by the
   * run host's one `ConfinementService`. Read synchronously and never probed from here: every path
   * that prepares a run awaits the probe first (REQ-SANDBOX-097) — a run start in `launchSession`, and
   * every continuation (`session.continue`, `session.prompt`, `session.planDecision`, `session.retry`,
   * the restarts of REQ-NOTIFY-070/074) in `dispatch` before its lease and again in
   * `leaseForContinuation`. `null` — no probe has completed — is read as unavailable, the fail-closed
   * side of REQ-SANDBOX-068; only a retrospective's setup, which meets no gate, reads it unsettled.
   * FALSIFIED 2026-10-20, kept beside its replacement: "the launch has already awaited the probe, and a
   * continuation reads what that launch settled" — no continuation settled it, so one reached before any
   * launch or Settings read was refused as unavailable with no reason
   * (docs/archive/defects/a-continuation-before-the-confinement-verdict-settles-is-refused-as-confinement-unavailable.md).
   */
  readonly confinement?: (() => AvailabilityVerdict | null) | undefined;
  /** PD-PROVIDER-001: the shared-quota caps the provider catalogue declares, by provider id, as main handed them. */
  readonly sharedQuotaCaps?: (() => Readonly<Record<string, number>>) | undefined;
}

/** REQ-SANDBOX-122: the mode has exactly two sources — the layered key, and the launch dialog's override. */
export interface PrepareOptions {
  /** PD-CONFIG-021: only fresh launches consult defaults. */
  readonly launch?: boolean;
  readonly profileName?: string | null | undefined;
  /** PD-CONFIG-021 clause 1: the composer's choices for this run, over its profile. */
  readonly overrides?: RunOverrides | undefined;
  /**
   * The profile a continued session was started with, as the store holds it; absent or null, it is a Standard session.
   * `unreadable`: nobody could look, which is not the same thing, so the run is refused rather than set up on Standard.
   */
  readonly runProfile?: HeldRunProfile | 'unreadable' | null | undefined;
  readonly instructionsFor?: ((text: string | undefined) => string) | undefined;
  readonly boardPermissions?: 'permissive' | undefined;
  readonly sandboxMode?: string | undefined;
  /**
   * PD-ORCH-005 clause 4: the role the run's entry agent is set up as, in place of `default_persona` — the persona an
   * open iteration's root ran as, which a continue that resumes it restores. Absent means `default_persona`.
   */
  readonly entryPersona?: string | undefined;
  /** PD-ORCH-021 clause 9: the session's own money slider stop; absent means the configured default (`rotaris.money_slider`). */
  readonly moneyStop?: MoneyStop | undefined;
  /** PD-MCP-006 clause 8: a configured model key an ACP client chose for this run; the run requires it, login included. */
  readonly entryModel?: string | undefined;
  /**
   * PD-LIBRARY-002 with ADR-0030: the setup is a retrospective's (`leasedSetup`), whose one request goes to its own model
   * (`retrospectiveOf`: `retrospective_model`, then `medium_model`) and nothing to the entry role's. An entry role with no usable
   * model then does not refuse it: the setup is completed with the retrospective's model in the entry model's place, and the log
   * says so. With no resolvable retrospective model either, the `no-model` refusal stands. Until 2026-10-15 the entry role's
   * refusal stood for the retrospective too, and was answered "The workspace configuration could not be loaded"
   * (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-the-entry-role-has-no-usable-model.md).
   * Nor is it met by ADR-0022's start-time confinement gate, which is a run start's (see the gate in `prepareRun`).
   *
   * PD-LIBRARY-002 revision 6 (OQ-363, ruled 2026-10-20 under R-072): nor by a run's other refusals of a configuration that loads.
   * A `default_persona` naming no role this build knows is completed on the retrospective's own model as an unusable entry model
   * is — no role's system text, the configured name kept, the log saying so — and referential errors are the setup's warnings
   * whatever `attended` holds (REQ-CONFIG-246 binds a run, and a retrospective is none). A retrospective's setup is therefore
   * refused only as `unloaded` (the configuration did not load or apply) and as `no-model` (no retrospective model resolves), and
   * `leasedSetup` adds the lease's refusal (revision 5). Until 2026-10-20 a default_persona naming no known role, and referential
   * errors with no presenter, refused a retrospective's setup, answered `retrospective.configuration`.
   */
  readonly retrospective?: boolean | undefined;
}

/**
 * The load, the overlay, the refusals: a fatal file refuses the run with REQ-CONFIG-478's report; referential
 * errors are warnings while a person is present and fatal otherwise (REQ-CONFIG-245/246); an entry model
 * with no reachable endpoint refuses (REQ-EVENTS-021, one result of status error).
 *
 * The codes:
 * - `confinement` (REQ-NOTIFY-060/061): the start-time gate refused the confinement mode the run asked for, so the run never
 *   reached a started state; main reports that class in REQ-NOTIFY-061's own notice.
 * - `unloaded`: the configuration did not load, or did not apply over the current settings — the one refusal a reader may word
 *   as "the configuration could not be loaded". Every other refusal is of a configuration that loaded (REQ-NOTIFY-254: the
 *   reason is worded by the layer that determined it), which a retrospective says as such
 *   (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-confinement-is-requested.md).
 * - `no-model`: no usable model for the entry role; for a retrospective, no resolvable retrospective model either.
 * - none: a run's other refusals (an unknown `default_persona`, referential errors with no one present), which a retrospective
 *   never meets since PD-LIBRARY-002 revision 6.
 *
 * A retrospective's setup (`PrepareOptions.retrospective`) is refused only as `unloaded` and `no-model`, and `leasedSetup` adds
 * the lease's refusal. Until 2026-10-20 a default_persona naming no known role, and referential errors with no presenter, refused
 * a retrospective's setup, answered `retrospective.configuration`. *(Until 2026-10-20 these were three doc comments in a row, and
 * TypeScript attached only the last.)*
 */
export type ConfigureRefusal = { readonly reason: string; readonly cfg?: LoadedConfiguration; readonly code?: 'no-model' | 'confinement' | 'unloaded' };

/** Captured inputs and the credential boundary for one launch (REQ-TRACE-470/471). */
export interface PreparedRun {
  readonly profileProviders?: readonly string[];
  readonly authProviders: readonly string[];
  readonly entryAuthProvider: string | null;
  /**
   * PD-LIBRARY-002 with ADR-0030 and REQ-PROVIDER-066: the sign-in provider of the model a retrospective's request goes to —
   * `retrospective_model`, then `medium_model` (`retrospectiveOf`) — when that model names one; null when no retrospective model
   * resolves, or the model is the scripted client's. A retrospective's lease refuses on this provider, as a run's refuses on its
   * entry provider. Until 2026-10-14 the retrospective's lease checked the entry role's provider
   * (docs/archive/defects/a-retrospectives-lease-checks-the-entry-roles-provider-not-the-retrospective-models.md).
   */
  readonly retrospectiveAuthProvider: string | null;
  readonly complete: (bearers: Readonly<Record<string, string>>) => ConfiguredRun;
}

/**
 * REQ-CHAT-006 / REQ-SESSION-026: the catalogue a run of this workspace would read (`resilience.catalogue`), for READING a
 * session no run of this process has started — which configured key a session-wide override replaces (the engine's
 * `SessionsDeps.restingCatalogue`). The same load, live overlay and snapshot fold as `prepareRun`, and nothing of a run
 * start: no refusal gate, no client, no log line, no `.gitignore` upkeep, and none of what the run host's per-run `configure` does around it (the
 * MCP configuration load, the run maps). `null` where the configuration does not load or the live state does not apply.
 */
export function restingCatalogueOf(workspaceRoot: string, deps: Pick<ConfigureDeps, 'globalDir' | 'env' | 'liveState' | 'bearers' | 'codeIntelligenceLaunch'>): CatalogueEntry[] | null {
  // REQ-CONFIG-013's `.gitignore` upkeep is a run start's; a read switches it off, as the loader allows a read-only surface.
  const loaded = loadConfiguration({ globalDir: deps.globalDir, workspaceRoot, keepIgnored: false, builtinLaunch: deps.codeIntelligenceLaunch ?? null });
  if (!loaded.ok) return null;
  const live = overlayLiveState(loaded.value, deps.liveState(workspaceRoot));
  if (!live.ok) return null;
  const snapshotRead = readProjectSnapshot(join(deps.globalDir, PROJECT_SETTINGS_FILE), () => undefined);
  return catalogueOf(live.value, scriptedDialect(deps.env), deps.bearers(workspaceRoot), snapshotRead.ok ? snapshotRead.value : null);
}

/**
 * The dialect switch: every model of every run answered by the scripted client, with no credential asked — verification only.
 * Read behind `__ROTARIS_SEAMS__` on the read's own line, so a packaged build compiles the read and its name out and answers a
 * model with the scripted client nowhere (OQ-312: nor where an entry names the `scripted` provider). Until 2026-10-14 it was read
 * with no flag, and one variable replaced every model of a shipped build with the stand-in
 * (docs/archive/defects/a-packaged-build-still-answers-the-scripted-model-clients-variables.md).
 */
export function scriptedDialect(env: Readonly<Record<string, string | undefined>>): boolean {
  return __ROTARIS_SEAMS__ ? env['ROTARIS_MODEL_DIALECT'] === 'scripted' : false;
}

export function configureRun(workspaceRoot: string, attended: boolean, deps: ConfigureDeps, options?: PrepareOptions): Result<ConfiguredRun, ConfigureRefusal> {
  const prepared = prepareRun(workspaceRoot, attended, deps, undefined, options);
  return prepared.ok ? ok(prepared.value.complete(deps.bearers(workspaceRoot))) : prepared;
}

/**
 * REQ-SANDBOX-090: configuration that sets no confinement mode means `off`, but a value the session
 * layer cannot RECOGNISE is an error and must never be treated as "no confinement" — such a value
 * means validation did not run, and quietly settling on `off` there would be exactly the unannounced
 * downgrade this domain rules out.
 *
 * REQ-SANDBOX-122: exactly two sources, the layered key and the launch dialog's per-session override.
 */
export function effectiveSandboxMode(configured: string, override: string | undefined): Result<SandboxModeName, string> {
  const raw = (override ?? configured ?? '').trim().toLowerCase();
  if (raw === '') return ok('off');
  const found = SANDBOX_MODE_NAMES.find((m) => m === raw);
  return found === undefined
    ? err(`The confinement mode '${override ?? configured}' is not one of ${SANDBOX_MODE_NAMES.join(', ')}, so this run was refused rather than started without confinement.`)
    : ok(found);
}

/**
 * PD-CONFIG-021 clause 2: a session holds its profile, and goes on without a server of it that is gone, switched off or cannot be
 * started now, as a run on Standard does; what was left out is said. A launch refuses instead (`prepareRun`), since the person
 * asking for it is there to be told. Only an entry role that had nothing but such servers to work with cannot go on.
 */
function withoutLostServers(cfg: LoadedConfiguration, saved: SavedRunProfile): Result<LoadedConfiguration, string> {
  const usable = (name: string): boolean => {
    const server = cfg.mcp.servers[name];
    return server !== undefined && server.entry.enabled && server.availability.available && server.unresolved.length === 0;
  };
  const lostBy = Object.entries(cfg.personas)
    .map(([role, persona]) => ({ role, lost: persona.mcp_servers.filter((name) => assignedByProfile(cfg, role, name) && !usable(name)) }))
    .filter(({ lost }) => lost.length > 0);
  let left = cfg;
  if (lostBy.length > 0) {
    // In the merged document, which every later reading of this configuration (the money slider's among them) resolves from.
    const personas = isPlainMap(cfg.merged['personas']) ? { ...cfg.merged['personas'] } : {};
    for (const { role, lost } of lostBy) {
      const entry = isPlainMap(personas[role]) ? personas[role] : {};
      const without = (servers: Record<string, unknown>) => Object.fromEntries(Object.entries(servers).filter(([name]) => !lost.includes(name)));
      personas[role] = { ...entry, mcp_servers: cfg.personas[role]!.mcp_servers.filter((name) => !lost.includes(name)), ...(isPlainMap(entry['mcp_tools']) ? { mcp_tools: without(entry['mcp_tools']) } : {}) };
    }
    const again = resolveAgain(cfg, { ...cfg.merged, personas }, cfg.delegationStrategy);
    if (!again.ok) return err(renderFatal(again.error));
    left = { ...again.value, profileWithdrawals: [...(cfg.profileWithdrawals ?? []), ...lostBy.map(({ role, lost }) => `run profile: ${role} goes on without the MCP servers it cannot use now: ${lost.join(', ')} (PD-CONFIG-021)`)] };
  }
  const role = left.defaultPersona;
  const entry = left.personas[role];
  // A persona that is no built-in role and states no tool has its servers alone to work with.
  const idle = entry !== undefined && entry.mcp_servers.length === 0 && entry.custom_tools.length === 0 && declaredToolsOf(role, entry.tools).length === 0;
  const roles = saved.profile.agents['personas'];
  const held = isPlainMap(roles) && isPlainMap(roles[role]) ? roles[role]['mcp_servers'] : undefined;
  return idle && Array.isArray(held) && held.length > 0 ? err(`${role} works through MCP servers alone, and none of them can be used now: ${held.join(', ')}`) : ok(left);
}

/** Whether the profile itself gave the role this server: only then is one that cannot be used the profile's to answer for. */
function assignedByProfile(cfg: LoadedConfiguration, role: string, server: string): boolean {
  const from = (...field: string[]): boolean => cfg.profileOrigins?.[JSON.stringify(['personas', role, ...field])] === PROFILE_FILE;
  return from('mcp_servers') || from('mcp_tools', server);
}

type ConfigurationChoice = Pick<PrepareOptions, 'launch' | 'profileName' | 'runProfile' | 'overrides' | 'entryPersona' | 'moneyStop' | 'entryModel'>;

/** The configuration a run would start from: the files, the profile selected or held, the settings and the run's own choices. */
function configurationOf(workspaceRoot: string, deps: ConfigureDeps, options: ConfigurationChoice | undefined): Result<{ readonly loaded: LoadedConfiguration; readonly live: LoadedConfiguration; readonly saved: SavedRunProfile | null; readonly overrides: RunOverrides | undefined }, ConfigureRefusal> {
  const input = { globalDir: deps.globalDir, workspaceRoot, now: () => deps.clocks.monotonic.now(), builtinLaunch: deps.codeIntelligenceLaunch ?? null };
  let saved: SavedRunProfile | null = null;
  if (options?.runProfile === 'unreadable') return err({ reason: 'Which run profile this session was started with cannot be read, because the store that holds it is not open. Open its workspace again and continue from there.', code: 'unloaded' });
  const held = options?.runProfile ?? null;
  if (held) {
    // PD-CONFIG-021 clause 4: a session known to have a profile never continues without it, whatever became of the record.
    try {
      if (held.record !== null) saved = parseRunProfileRecord(held.record);
    } catch { /* Refused below, as a missing record is. */ }
    if (saved === null) return err({ reason: `This session was started with the run profile “${held.name}”, and its saved settings cannot be read. Start a new session with the profile you want; continuing here would use other settings.`, code: 'unloaded' });
  }
  const loaded = options?.launch ? loadProfileConfiguration(input, options.profileName) : loadConfiguration({ ...input, savedProfile: saved ?? undefined });
  // PD-CONFIG-021: a profile's own refusal names no file to repair by hand; it says what to do about the run instead.
  const cannotContinue = (why: string): string => `This session cannot continue with its run profile “${held?.name ?? ''}”: ${why}. Restore that in the configuration, or start a new session.`;
  if (!loaded.ok && basename(loaded.error.file) === PROFILE_FILE) {
    return err({ reason: held ? cannotContinue(loaded.error.message) : `The run profile cannot be used: ${loaded.error.message}`, code: 'unloaded' });
  }
  // REQ-CONFIG-478 names the first problem; REQ-MCP-002 requires EVERY defect reported, so the rest follow it.
  if (!loaded.ok) return err({ reason: `The configuration could not be loaded: ${renderFatal(loaded.error)}${loaded.error.lines.length > 1 ? ` All problems: ${loaded.error.lines.join(' | ')}` : ''}`, code: 'unloaded' });
  // PD-CONFIG-021 clause 1: an open iteration goes on as the persona it ran as, so that is the entry role here, for the preview and the
  // run alike, and what was chosen for this run lands on it. One the configuration no longer has is told in `prepareRun`.
  const goesOnAs = loaded.value.profile && options?.entryPersona !== undefined && loaded.value.personas[options.entryPersona] !== undefined ? options.entryPersona : undefined;
  let overrides = goesOnAs === undefined ? options?.overrides : { ...options?.overrides, persona: goesOnAs };
  const withdrawals: string[] = [];
  // A persona is looked up by the overlay, which leaves an unknown one out; for a choice made for this run that would be silent.
  // A session that held a choice for its next run lets one that the configuration has since lost go with a message.
  const wantedRole = overrides?.persona;
  if (wantedRole !== undefined && loaded.value.personas[wantedRole] === undefined) {
    if (held === null) return err({ reason: `The persona '${wantedRole}' chosen for this run is not configured.`, cfg: loaded.value });
    const { persona: _persona, model: _model, reasoning: _reasoning, ...rest } = overrides ?? {};
    overrides = Object.keys(rest).length === 0 ? undefined : rest;
    withdrawals.push(`run profile: the persona '${wantedRole}' chosen for the next run is no longer configured; the run goes on as '${loaded.value.defaultPersona}' (PD-CONFIG-021)`);
  }
  // The choices are over a profile's values (clause 1). With none in force they would move a run the person sees named by the configuration.
  if (!loaded.value.profile && Object.keys(overrides ?? {}).length > 0) return err({ reason: 'What was chosen for this run was chosen over a run profile, and the run is on Standard now. Choose again, then start it.', cfg: loaded.value, code: 'unloaded' });
  const live = overlayLiveState(loaded.value, { ...deps.liveState(workspaceRoot), ...liveStateOfOverrides(overrides) });
  if (!live.ok) return err({ reason: `The configuration could not be applied with the current settings: ${renderFatal(live.error)}`, cfg: loaded.value, code: 'unloaded' });
  const applied = withdrawals.length === 0 ? live.value : { ...live.value, profileWithdrawals: [...(live.value.profileWithdrawals ?? []), ...withdrawals] };
  if (saved === null) return ok({ loaded: loaded.value, live: applied, saved, overrides });
  const usable = withoutLostServers(applied, saved);
  if (!usable.ok) return err({ reason: cannotContinue(usable.error), cfg: live.value, code: 'unloaded' });
  return ok({ loaded: loaded.value, live: usable.value, saved, overrides });
}

/**
 * PD-CONFIG-021 clause 2: what the composer shows for a run under a profile, read by the path a start reads it by, so the chips
 * cannot name a model the run would not take. It leases, starts and records nothing.
 */
export function previewRun(workspaceRoot: string, deps: ConfigureDeps, options: ConfigurationChoice): Result<ConfigSnapshot, ConfigureRefusal> {
  const read = configurationOf(workspaceRoot, deps, options);
  if (!read.ok) return read;
  const { live } = read.value;
  const needs = profileNeeds(read.value, options.moneyStop ?? live.moneySlider.stop, deps, read.value.overrides, options.entryModel);
  return needs.refusal === null ? ok(snapshotOf(live)) : err({ reason: needs.refusal, cfg: live });
}

/** What a profiled run needs before it can start. */
interface ProfileNeeds {
  /** Why it cannot, for the person asking for it; null where nothing it can reach is in the way. */
  readonly refusal: string | null;
  /** What the configuration holds that is wrong and that this run cannot reach: said in the log, as on Standard. */
  readonly beside: readonly string[];
  /** Harmless findings a reachable role carries: noted in the log as on Standard, refusing nothing. */
  readonly noted: readonly string[];
  /** The sign-in providers of the models it can reach, each to be leased. */
  readonly providers: readonly string[];
}

/**
 * PD-CONFIG-021 clause 4: whether the profile's run can have what it needs, asked before anything starts and answered alike to the
 * preview and to the start. Only what the run can reach counts (`runReach`): until 2026-12-23 every problem of the configuration
 * refused every profile, so one expired sign-in took away the profile kept for just that case. The money slider can move a role
 * the profile left open to another tier once the intent is known, so each reading its stop can yield is asked.
 */
function profileNeeds({ loaded, live, saved }: { readonly loaded: LoadedConfiguration; readonly live: LoadedConfiguration; readonly saved: SavedRunProfile | null }, stop: MoneyStop, deps: ConfigureDeps, overrides: RunOverrides | undefined, entryModel?: string): ProfileNeeds {
  if (!live.profile) return { refusal: null, beside: [], noted: [], providers: [] };
  const scripted = scriptedDialect(deps.env);
  const wrong = new Set<string>();
  const beside = new Set<string>();
  const noted = new Set<string>();
  const providers = new Set<string>();
  const levers = moneyLeversOf(live, loaded);
  const quiet = (): void => undefined;
  for (const cfg of new Set((['unknown', 'answer', 'large_build'] as const).map((hold) => appliedConfiguration(live, resolveMoneyStop(levers, stop, hold), quiet)))) {
    const reach = runReach(cfg, personaResolverFor(cfg, scripted, quiet), deps.env);
    const roles = reach.roles;
    const models = new Map(reach.models);
    if (entryModel !== undefined && !models.has(entryModel)) models.set(entryModel, 'the model chosen over ACP for this run');
    for (const { about, message, advisory } of cfg.referentialProblems) {
      // PD-CONFIG-021 clause 4: a finding that removes nothing the run would use is only noted, exactly as on Standard.
      if (advisory === true) { noted.add(message); continue; }
      // A model the run reaches is judged below, where it can be said what needs it.
      if (about.kind === 'model') { if (!models.has(about.name)) beside.add(message); continue; }
      const needed = about.kind === 'run' || (about.kind === 'role' ? roles.has(about.role) : about.slot === 'small_model' || about.slot === 'default_summary_model');
      (needed ? wrong : beside).add(message);
    }
    for (const [name, by] of models) {
      const entry = cfg.models[name];
      // A reasoning strength makes a synthetic copy of the entry it is laid on, so the entry's own key is the one named and compared.
      const key = syntheticOriginOf(name, cfg.syntheticOrigins);
      if (!entry) { wrong.add(`Configure the missing model ${key} in Settings → Models. It is used by ${by}.`); continue; }
      const ref = modelRefOf(cfg, name, scripted);
      if (!ref) { wrong.add(`Check model and provider for ${key} in Settings → Models. It is used by ${by}.`); continue; }
      // One the session never held is a choice made for this run (`overrides`), not a change behind a key it did hold.
      const chosenNow = overrides?.model === key && saved?.models[key] === undefined;
      if (saved && !chosenNow && saved.models[key] !== modelIdentity(entry)) { wrong.add(`The saved profile model ${key} changed. Restore its original provider and endpoint before continuing.`); continue; }
      const real = !scripted && !isScriptedProvider(ref.providerId);
      if (entry.auth_provider) {
        if (!cfg.authenticatedProviders.includes(entry.auth_provider)) wrong.add(`Sign in to ${entry.auth_provider} in Settings → Models. Its model ${key} is used by ${by}.`);
        else if (real) providers.add(entry.auth_provider);
      } else if (real && !entry.api_key && ((entry.api_key_env && !deps.env[entry.api_key_env]) || (!entry.base_url && entry.provider === 'openai'))) {
        wrong.add(`Configure the API key for ${key} in Settings → Models. It is used by ${by}.`);
      }
    }
    for (const role of roles) {
      const persona = cfg.personas[role];
      if (persona === undefined) continue;
      if (persona.custom_tools.length > 0 && cfg.profileOrigins?.[JSON.stringify(['personas', role, 'custom_tools'])] === PROFILE_FILE) wrong.add(`No custom tool executor for ${role}: ${persona.custom_tools.join(', ')}.`);
      for (const name of persona.mcp_servers) {
        const server = cfg.mcp.servers[name];
        if (assignedByProfile(cfg, role, name) && (!server?.entry.enabled || !server.availability.available || server.unresolved.length > 0)) wrong.add(`Check MCP server ${name} for ${role} in Settings.`);
      }
    }
  }
  return { refusal: wrong.size === 0 ? null : `Profile ${live.profile.name}: ${[...wrong].join(' ')}`, beside: [...beside].filter((m) => !wrong.has(m)), noted: [...noted].filter((m) => !wrong.has(m) && !beside.has(m)), providers: [...providers] };
}

/** Load and validate once, before the asynchronous credential lease. */
export function prepareRun(workspaceRoot: string, attended: boolean, deps: ConfigureDeps, boardPermissions?: 'permissive', options?: PrepareOptions): Result<PreparedRun, ConfigureRefusal> {
  const read = configurationOf(workspaceRoot, deps, options);
  if (!read.ok) return read;
  const { loaded, live, saved } = read.value;
  /*
   * PD-ORCH-021: the money slider's stop for this run — the session's own, else the configured default — and the levers it reads,
   * from the configuration before any stop is applied, with the files' own to tell a live edit from a saved one. The strategy is
   * applied here, since it decides whether the run classifies; every other lever waits for the intent (`runSpendOf`). A
   * retrospective is no run and reads no stop.
   */
  const stop: MoneyStop = options?.moneyStop ?? live.moneySlider.stop;
  const spendWarnings: string[] = [];
  const started = options?.retrospective === true ? live : strategyAtStart(live, moneyLeversOf(live, loaded), stop, (m) => spendWarnings.push(m));
  // REQ-TRACE-470: this grant is confined to the launch and includes the Tier C opt-in.
  const granted: LoadedConfiguration = boardPermissions === 'permissive'
    ? { ...started, runtime: { ...started.runtime, permission_mode: 'autonomous', allow_unsandboxed_autonomous: true } }
    : started;
  /*
   * ADR-0022's start-time gate (REQ-SANDBOX-094, -095, -097). It sits HERE — before the credential
   * lease, before the session row, before the session lock — because REQ-SANDBOX-097 requires the
   * availability decision be settled before the run does anything else, and REQ-SANDBOX-095 requires
   * that no usable session and no shell able to run a command outside confinement be left behind.
   * Refusing here leaves nothing to clean up, which is the strongest form of that.
   *
   * The refusal travels as REQ-EVENTS-021's reason, so it becomes the run's one `result` of status
   * error, carrying the backend's own reason AND remediation as unaltered substrings
   * (REQ-EVENTS-024, REQ-SANDBOX-126). Mode `off` is not a failure (REQ-SANDBOX-092) and does no
   * probing at all (REQ-SANDBOX-074).
   *
   * A retrospective's setup (`PrepareOptions.retrospective`) does not pass through it: the gate protects the shell a run would
   * open, and a retrospective is no run — it starts no session, opens no shell and runs no tool, its one request going to its own
   * model (PD-LIBRARY-002, ADR-0065 decision 5). Its setup never reaches a run (`retrospectiveSetup` caches nothing), so no run
   * records a confinement fact from it (REQ-SANDBOX-094), and the configured mode stays as the file states it. Until 2026-10-15 it
   * was gated, and refused wherever the run host had not yet settled the verdict — `peek()` is null until a run start or
   * Settings asks — or where confinement is unavailable
   * (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-confinement-is-requested.md).
   */
  const verdict = deps.confinement?.() ?? null;
  let moded: LoadedConfiguration = granted;
  if (options?.retrospective !== true) {
    const mode = effectiveSandboxMode(granted.runtime.sandbox_mode, options?.sandboxMode);
    if (!mode.ok) return err({ reason: mode.error, cfg: granted, code: 'confinement' });
    if (mode.value !== 'off' && verdict?.available !== true) {
      return err({ reason: renderUnavailability(verdict ?? { available: false, backend: 'unavailable', reason: '', remediation: '' }), cfg: granted, code: 'confinement' });
    }
    // The override is folded into the captured configuration, so the run, its snapshot and its audit
    // all read one mode rather than the file's and the dialog's separately (REQ-SANDBOX-104, -122).
    if (granted.runtime.sandbox_mode !== mode.value) moded = { ...granted, runtime: { ...granted.runtime, sandbox_mode: mode.value } };
  }
  const warnings: string[] = [...moded.warnings.map((w) => `configuration: ${w}`), ...(live.profileWithdrawals ?? []), ...spendWarnings];
  const needs = profileNeeds(read.value, stop, deps, read.value.overrides, options?.entryModel);
  if (needs.refusal !== null) return err({ reason: needs.refusal, cfg: moded });
  warnings.push(...needs.beside.map((m) => `configuration: ${m} (this run does not reach it)`));
  warnings.push(...needs.noted.map((m) => `configuration: ${m}`));
  // Under a profile REQ-CONFIG-246's refusal is the one above: it stops the run for what the run needs, watched or not.
  if (!moded.profile && moded.referential.length > 0) {
    const lines = moded.referential.map((m) => `configuration: ${m}`);
    // REQ-CONFIG-246: with no person present, referential errors are always fatal to the run. A retrospective is no run, and
    // its setup reads no attendedness: the lines are its warnings whatever `attended` holds, written to the log at its capture
    // (PD-LIBRARY-002 revision 6, OQ-363). Until 2026-10-20 they refused it with no presenter.
    if (!attended && options?.retrospective !== true) return err({ reason: `The configuration has ${countNoun(moded.referential.length, 'unresolved reference')} and no one is present to correct ${moded.referential.length === 1 ? 'it' : 'them'}: ${moded.referential.join('; ')}`, cfg: moded });
    warnings.push(...lines);
  }
  const scripted = scriptedDialect(deps.env);
  const personas = personaResolverFor(moded, scripted, (m) => warnings.push(m));
  /*
   * PD-ORCH-005 clause 4: a continue that resumes an open iteration sets the run up as the persona its root ran as,
   * folded into the captured configuration so the entry role, its model tier and the log read one persona. A persona the
   * configuration no longer knows cannot be restored: the run is set up as the entry role, and says so — refusing left a
   * crashed session no way on (found by phase 4's second review).
   */
  const wanted = options?.entryPersona;
  // Under a run profile `configurationOf` has settled it, for the preview too; a built-in role the session lost is not brought back.
  const restored = wanted !== undefined && (moded.profile ? moded.defaultPersona === wanted : personas.resolve(wanted) !== null) ? wanted : undefined;
  if (wanted !== undefined && restored === undefined) warnings.push(`configuration: the open iteration's root ran as '${wanted}', which this configuration no longer knows; it resumes as the entry role '${moded.defaultPersona}' (PD-ORCH-005).`);
  const cfg: LoadedConfiguration = restored === undefined ? moded : { ...moded, defaultPersona: restored };
  const entryRole = personas.resolve(cfg.defaultPersona);
  /*
   * PD-LIBRARY-002 revision 6 (OQ-363, ruled 2026-10-20 under R-072): a `default_persona` naming no role this build knows refuses
   * a run (word for word below) and not a retrospective, which sends nothing to the entry role. Its setup is completed on the
   * retrospective's own model (`retrospectiveOf`) as an entry role with no usable model is: the configured persona name kept, no
   * role's system text, that model's `models:` entry for the credential, timeout and retries. Where no retrospective model
   * resolves either, the pass is refused as `no-model`. Until 2026-10-20 the run's refusal stood for the retrospective too.
   */
  let personaStandIn: ReturnType<typeof retrospectiveOf> = null;
  if (!entryRole) {
    if (options?.retrospective !== true) return err({ reason: `default_persona '${cfg.defaultPersona}' names no role this build knows.`, cfg });
    personaStandIn = retrospectiveOf(cfg, scripted);
    if (personaStandIn === null) return err({ reason: `default_persona '${cfg.defaultPersona}' names no role this build knows, and no retrospective model resolves (retrospective_model, then medium_model).`, cfg, code: 'no-model' });
    deps.log(`configuration: default_persona '${cfg.defaultPersona}' names no role this build knows; a retrospective sends nothing to it, so its setup is completed on its own model '${personaStandIn.key}' (PD-LIBRARY-002)`);
  }
  const statedModelName = entryRole ? cfg.personas[cfg.defaultPersona]?.model ?? null : null;
  const stated = entryRole ? entryRole.persona.modelRef ?? modelRefOf(cfg, statedModelName, scripted) : null;
  // A retrospective's setup takes its own model where the entry role has none it could use (`PrepareOptions.retrospective`).
  const standIn = personaStandIn ?? (stated === null && options?.retrospective === true ? retrospectiveOf(cfg, scripted) : null);
  const model = stated ?? standIn?.model ?? null;
  const why = (): string => {
    const named = statedModelName === null ? undefined : cfg.models[statedModelName];
    return statedModelName === null ? `role ${cfg.defaultPersona} names no model` : !named ? `model '${statedModelName}' is not a configured model` : `model '${statedModelName}' (provider ${named.provider}) has no base_url and this build knows no endpoint for that provider`;
  };
  if (!model) return err({ reason: `No usable model is configured for the entry role, so the run was refused before it started: ${why()}.`, cfg, code: 'no-model' });
  if (standIn !== null && personaStandIn === null) deps.log(`configuration: the entry role ${cfg.defaultPersona} has no usable model (${why()}); a retrospective sends nothing to it, so its setup is completed on its own model '${standIn.key}' (PD-LIBRARY-002)`);
  const entryModelName = standIn?.key ?? statedModelName;
  const entry = entryModelName ? cfg.models[entryModelName] : undefined;
  const roleModelKey = entryRole ? entryRole.persona.modelKey : undefined;
  const snapshotRead = readProjectSnapshot(join(deps.globalDir, PROJECT_SETTINGS_FILE), () => undefined);
  // PD-MCP-006 clause 8 with PD-CONFIG-022 clause 4: a model an ACP client chose is the model the run takes; where it cannot
  // resolve or its login is missing, the run is refused rather than started on another model unsaid.
  if (options?.entryModel !== undefined && !cfg.profile) {
    const key = options.entryModel;
    const chosen = cfg.models[key];
    const ref = chosen === undefined ? null : modelRefOf(cfg, key, scripted);
    if (chosen === undefined || ref === null) return err({ reason: `The model ${key} chosen over ACP for this run is not usable in this configuration.`, cfg });
    const real = !scripted && !isScriptedProvider(ref.providerId);
    if (real && chosen.auth_provider && !cfg.authenticatedProviders.includes(chosen.auth_provider)) {
      return err({ reason: `Sign in to ${chosen.auth_provider} in Settings → Models. Its model ${key} was chosen for this run.`, cfg });
    }
    if (real && !chosen.auth_provider && !chosen.api_key && ((chosen.api_key_env && !deps.env[chosen.api_key_env]) || (!chosen.base_url && chosen.provider === 'openai'))) {
      return err({ reason: `Configure the API key for ${key} in Settings → Models. It was chosen for this run.`, cfg });
    }
  }
  const authProviders = authProvidersOf(cfg);
  const isScripted = scripted || isScriptedProvider(model.providerId);
  const entryAuthProvider = isScripted ? null : entry?.auth_provider ?? null;
  const retrospective = retrospectiveOf(cfg, scripted);
  const retrospectiveAuthProvider = retrospective === null || scripted || isScriptedProvider(retrospective.model.providerId) ? null : cfg.models[retrospective.key]?.auth_provider ?? null;
  return ok({ ...(cfg.profile ? { profileProviders: needs.providers } : {}), authProviders, entryAuthProvider, retrospectiveAuthProvider, complete: (leasedAtStart) => {
    // Read per request: a bearer main renewed while the run lasts replaces the one the run started with (REQ-PROVIDER-068).
    const current = (): Readonly<Record<string, string>> => deps.leasedCredentials?.overlay(leasedAtStart) ?? leasedAtStart;
    const bearers = leasedAtStart;
    // The sign-in provider behind each model reference, for the headers that provider's API needs (REQ-PROVIDER-070/076).
    const signInProviderOf = new Map<string, string>();
    for (const name of Object.keys(cfg.models)) {
      const ref = modelRefOf(cfg, name, scripted);
      const provider = cfg.models[name]?.auth_provider;
      if (ref && provider && !signInProviderOf.has(credentialKey(ref))) signInProviderOf.set(credentialKey(ref), provider);
    }
    // The codex subscription endpoint keeps no response and takes the system text as the body's own `instructions`
    // (REQ-PROVIDER-151: a contract the product consumes; found by the first run against it, ADR-0030's note of 2026-11-20).
    const responsesShapeFor = (ref: ModelRef): { stateless: boolean; instructionsInBody: boolean } | undefined =>
      (signInProviderOf.get(credentialKey(ref)) === 'codex' ? { stateless: true, instructionsInBody: true } : undefined);
    const headersFor = (ref: ModelRef): Readonly<Record<string, string>> | undefined => {
      const provider = signInProviderOf.get(credentialKey(ref));
      return provider === undefined ? undefined : deps.leasedCredentials?.headersFor(provider);
    };
    const runtime = runtimeFromConfiguration(cfg, verdict, deps.sharedQuotaCaps?.() ?? {});
    // The adapter's idle bound (REQ-CONFIG-115) is re-armed from the run host's own timer port, never a global.
    const http: ModelClient = isScripted ? deps.scriptedClient() : new AiSdkModelClient({ baseUrl: model.baseUrl ?? PROVIDER_BASE_URLS['openai']!, onRequest: (i) => deps.onRequest(i), headersFor, responsesShapeFor, timers: deps.clocks.timers, monotonic: deps.clocks.monotonic });
    // PD-PROVIDER-002: a model of the local-sdk provider has no endpoint (REQ-PROVIDER-005); its calls go to the local tool's client.
    const local = isScripted ? undefined : deps.claudeCli;
    const client: ModelClient = local === undefined ? http : { stream: (req) => (req.model.providerId === LOCAL_SDK_PROVIDER ? local.stream(req) : http.stream(req)) };
    const backend: AgentBackend = new DefaultAgentBackend(client);
    const entryCredential = isScripted ? async () => '' : credentialResolver(entry, deps.env, current);
    const setup: ModelSetup = {
      backend,
      summariser: summariserOf(cfg, scripted),
      // PD-TOOLS-022: the advisor every agent of this run may consult, or null.
      advisor: advisorOf(cfg, scripted, runtime.modelTimeoutS),
      // Part AH (ADR-0060): the compressing pass's model; the section's figures travel beside it on the setup.
      compression: {
        model: compressorOf(cfg, scripted), timeoutMs: cfg.compressor.timeout_seconds * 1000,
        charsPerToken: cfg.compressor.chars_per_token, preserveRecentTurns: cfg.compressor.preserve_recent_turns,
        triggerFor: compressionTriggerFor(cfg, scripted),
      },
      config: {
        ...RUN_CONFIG_DEFAULTS,
        persona: cfg.defaultPersona,
        // A retrospective completed on its own model for an unknown persona (revision 6) carries no role's system text.
        systemPrompt: entryRole ? entryRole.persona.systemPrompt : '',
        model,
        // REQ-CONFIG-094 (live-run finding D5): the run's model's `models:` key, which a child on the run's model is recorded under.
        ...(roleModelKey !== undefined ? { modelKey: roleModelKey } : entryModelName !== null ? { modelKey: syntheticOriginOf(entryModelName, cfg.syntheticOrigins) } : {}),
        thinking: entryRole ? entryRole.persona.thinking ?? thinkingOf(entry) : personaStandIn?.thinking ?? thinkingOf(entry),
        modelTimeoutMs: Math.round((entry?.timeout ?? runtime.modelTimeoutS) * 1000),
        modelRetries: entry?.num_retries ?? RUN_CONFIG_DEFAULTS.modelRetries,
        iterationLimit: runtime.iterationLimit,
        transientRetries: runtime.transientRetries,
        validationRetries: runtime.validationRetries,
        llmResponseTimeoutMs: Math.round(runtime.llmResponseTimeoutS * 1000),
        consecutiveRetryLimit: runtime.consecutiveRetryLimit,
        credentialFor: credentialFactory(cfg, scripted, deps.env, current, entryCredential, (m) => warnings.push(m)),
      },
    };
    const tier = entryTierOf(cfg);
    const resolvedSystemPrompts = Object.fromEntries(Object.keys(cfg.personas).map((role) => [role, personas.resolve(role)?.persona.systemPrompt ?? '']));
    // PD-CONFIG-021: the agents get this text as it is; only the audit's copy of it is masked.
    const profileInstructions = cfg.profile ? saved?.instructions ?? options?.instructionsFor?.(cfg.profile.instructions) ?? cfg.profile.instructions ?? '' : undefined;
    const configurationSnapshot = launchConfigurationSnapshot(cfg, resolvedSystemPrompts, profileInstructions);
    // Before the money slider and the board's grant, which are this launch's own and not the profile's.
    const runProfile = options?.launch && profileInstructions !== undefined ? runProfileRecord(live, resolvedSystemPrompts, profileInstructions) : null;
    // Part Q: the catalogue the same-tier rule reads, with the snapshot's per-provider picks as the discovered roles.
    const catalogue = catalogueOf(cfg, scripted, bearers, snapshotRead.ok ? snapshotRead.value : null);
    const fallbackName = cfg.slots.fallback_model;
    const fallbackRef = modelRefOf(cfg, fallbackName, scripted);
    const fallbackModel: ModelChoice | null = fallbackRef && fallbackName ? { model: fallbackRef, thinking: thinkingOf(cfg.models[fallbackName]), ...settingsOf(cfg.models[fallbackName]) } : null;
    // The entry model's `auth_provider` is written `sign-in=`: main's application log runs every line through the one
    // redaction pass (REQ-TOOLS-171), which reads `auth_provider=` as a credential assignment and masks the provider id.
    deps.log(`configuration: loaded in ${cfg.loadMs === null ? '?' : cfg.loadMs.toFixed(1)} ms; entry ${cfg.defaultPersona} on ${model.providerId}/${model.modelId}${model.baseUrl ? ` at ${model.baseUrl}` : ''}; sign-in=${entry?.auth_provider ?? 'none'}; tier=${tier ?? 'undetermined'}; slots: small=${cfg.slots.small_model ?? '-'} fallback=${cfg.slots.fallback_model ?? '-'} summary=${cfg.slots.default_summary_model ?? '-'}; permission_mode=${runtime.permissionMode}; strategy=${cfg.delegationStrategy}; breaker=${cfg.circuitBreaker.enabled ? 'on' : 'off'}; catalogue=${catalogue.map((c) => `${c.key}[${c.provider}:${c.roles.map((r) => r[0]).join('') || '-'}${c.usable ? '' : ',unleased'}]`).join(' ')}; llm_response_timeout=${runtime.llmResponseTimeoutS} s; child_timeout=${(runtime.childTimeoutMs ?? 0) / 1000} s; improvement_collector_timeout=${cfg.runtime.improvement_collector_timeout} s`);
    // REQ-MONITOR-142 / REQ-ORCH-091 (d): a mid-run switch resolves a `models:` key the same way the entry model was, or says why not.
    const models = (key: string): ModelLookup => {
      const e = cfg.models[key];
      if (!e) return { ok: false, reason: `'${key}' is not a configured model` };
      const ref = modelRefOf(cfg, key, scripted);
      if (!ref) return { ok: false, reason: `model '${key}' (provider ${e.provider}) has no base_url and this build knows no endpoint for that provider` };
      if (!isScripted && e.auth_provider && !bearers[e.auth_provider]) return { ok: false, reason: `provider ${e.auth_provider} is not authenticated for this run` };
      return { ok: true, key, choice: { model: ref, thinking: thinkingOf(e), ...settingsOf(e) } };
    };
    // PD-ORCH-021: what each stop yields over this run's configuration, with this launch's own folds laid over each re-resolve.
    const fold = (c: LoadedConfiguration): LoadedConfiguration => ({
      ...c, defaultPersona: cfg.defaultPersona,
      runtime: { ...c.runtime, permission_mode: cfg.runtime.permission_mode, allow_unsandboxed_autonomous: cfg.runtime.allow_unsandboxed_autonomous, sandbox_mode: cfg.runtime.sandbox_mode },
    });
    const spendBase: LoadedConfiguration = { ...live, defaultPersona: cfg.defaultPersona };
    const spend = options?.retrospective === true ? undefined : runSpendOf({
      cfg: spendBase, levers: moneyLeversOf(spendBase, loaded), startStop: stop, fold,
      personasOf: (c) => personaResolverFor(c, scripted, (m) => warnings.push(m)), warn: (m) => warnings.push(m),
    });
    return { cfg, model: setup, runtime, configurationSnapshot, ...(live.profileWithdrawals?.length ? { profileWithdrawals: live.profileWithdrawals } : {}), ...(runProfile ? { runProfile } : {}), ...(profileInstructions === undefined ? {} : { profileInstructions }), ...(spend === undefined ? {} : { spend }), retentionCap: runtime.retentionCap, personas, models, warnings, scripted: isScripted, authProviders, entryAuthProvider, tier, resilience: { catalogue, fallbackModel, ...(fallbackModel && fallbackName ? { fallbackKey: fallbackName } : {}) }, modelContext: modelContextsOf(cfg) };
  } });
}
