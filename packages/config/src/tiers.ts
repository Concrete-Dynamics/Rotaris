import { CONTEXT_SIZE_RANGE, isContextSize, loosensGuard, MONEY_STOPS, type MoneyStop, type RunOverrides } from '@rotaris/contracts';
import { ok, type Result } from '@rotaris/kernel';
import { inProfileVocabulary, PROFILE_FILE } from './run-profiles.js';
import { clonePlain, isPlainMap, type PlainMap } from './merge.js';
import { MODEL_SLOTS, REASONING_LEVELS, ROLE_REASONING_LEVELS, thinkingKeyOf, type ModelSlot, type ReasoningLevel, type RoleReasoning } from './keys.js';
import { DELEGATION_STRATEGIES, resolveMerged, type DelegationStrategy, type LoadedConfiguration } from './load.js';
import { validateRuntimeField, type RuntimeSection } from './sections/runtime.js';
import { readCompressorSection } from './sections/compressor.js';
import { readCircuitBreakerSection } from './circuit-breaker-section.js';
import { typeName, type Problem, type ProblemSink } from './sections/field.js';
import type { FatalLoadReport } from './validate.js';

/**
 * ADR-0037 — when a configuration change takes effect.
 *
 * Tier A is a call: a writer, then the load again (the workspace service's).
 * Tier B is THIS pure function, applied at run start in the run host: the loaded configuration's merged
 * document is copied, what the workspace's Settings page changed is laid on top, and the loader's own passes
 * run over the result (`resolveMerged`) — REQ-CONFIG-262/263 "exactly as the loader does".
 * Tier C is the absence of a mechanism: everything outside A and B is read at the next load
 * (REQ-CONFIG-265), and nothing here watches a file.
 */
/**
 * PD-CONFIG-003 adds `child_timeout`: the per-agent timeout is a delegation limit and commits as the depth cap and fan-out
 * limit do. Revision 2 adds `improvement_collector_timeout`: the one Runtime control whose on-screen value the next run did not
 * read (REQ-CONFIG-262). The list is the desktop save's runtime keys less the six confinement and egress fields, which
 * REQ-SANDBOX-118 keeps to the file (`writers.test.ts` pins the equality).
 */
export const TIER_B_RUNTIME_KEYS = ['permission_mode', 'max_depth', 'max_active_children', 'child_timeout', 'max_iterations', 'allow_outside_workspace', 'improvement_collector_enabled', 'improvement_collector_timeout', 'keep_going', 'run_start_mode'] as const;
export type TierBRuntimeKey = (typeof TIER_B_RUNTIME_KEYS)[number];

export interface LiveState {
  /** The slots the screen changed; a slot the store holds empty leaves the file's value (REQ-CONFIG-256's rule, applied live too). */
  readonly slots?: Partial<Record<ModelSlot, string | null>>;
  readonly slotThinking?: Partial<Record<ModelSlot, ReasoningLevel | null>>;
  /** The composer's role selector: the run's default role, only when that role exists (REQ-CONFIG-263). */
  readonly entryRole?: string;
  /** A session-wide model override for the entry role only; children keep their own models. */
  readonly sessionModel?: string | null;
  readonly sessionThinking?: RoleReasoning | null;
  /** PD-CONFIG-021: a strategy chosen for the run itself, over a profile's; `delegationStrategy` is the settings screen's, beneath it. */
  readonly sessionStrategy?: DelegationStrategy;
  readonly delegationStrategy?: DelegationStrategy;
  /** PD-ORCH-021: the screen's default stop, saved or not. A session holding its own stop is not moved by it. */
  readonly moneySlider?: MoneyStop;
  readonly runtime?: Partial<Pick<RuntimeSection, TierBRuntimeKey>>;
  readonly circuitBreakerEnabled?: boolean;
  readonly compressorThresholdPercentage?: number;
  /** PD-MONITOR-014 clause 1: the screen's default context size, saved or not. */
  readonly contextSize?: number;
}

/** The refusal both write paths of the default context size give (PD-MONITOR-014 clause 1). */
export const CONTEXT_SIZE_FAULT = `must be an integer between ${CONTEXT_SIZE_RANGE.min} and ${CONTEXT_SIZE_RANGE.max}`;

/**
 * REQ-CONFIG-111 applied to Tier B: the load's own schema over each value `overlayLiveState` would lay on the merged
 * document, by the dotted path the loader would report it at. The run host refuses a `config.liveState` that has any
 * (`dispatch.ts`) and keeps the state it held, so no value reaches `resolveMerged` below that the load would reject: a
 * fault there is the files', and `statingFile` can only name a file. Until 2026-10-14 the handover installed the state
 * unchecked, and a live `max_depth: 0` was refused at run start in the name of a scope file that held 4
 * (docs/archive/defects/a-live-setting-the-load-schema-rejects-is-reported-in-a-scope-file-that-does-not-hold-it.md).
 * A runtime key outside Tier B is not overlaid, so it is not checked; a slot's empty string leaves the file's value.
 */
export function liveStateProblems(live: LiveState): readonly Problem[] {
  const problems: Problem[] = [];
  const sink: ProblemSink = { errors: problems, warnings: [] };
  const oneOf = (path: string, value: unknown, accepted: readonly string[], nullable: boolean): void => {
    if (value === undefined || (nullable && value === null)) return;
    if (typeof value === 'string' && accepted.includes(value)) return;
    problems.push({ path, message: `'${typeof value === 'string' ? value : typeName(value)}' is not an accepted value; expected one of: ${accepted.join(', ')}` });
  };
  for (const slot of MODEL_SLOTS) {
    const model = live.slots?.[slot];
    if (model !== undefined && model !== null && typeof model !== 'string') problems.push({ path: slot, message: `must be a string or null, got ${typeName(model)}` });
    oneOf(thinkingKeyOf(slot), live.slotThinking?.[slot], REASONING_LEVELS, true);
  }
  if (live.entryRole !== undefined && typeof live.entryRole !== 'string') problems.push({ path: 'default_persona', message: `must be a string, got ${typeName(live.entryRole)}` });
  // The session override's path names the role the state hands over where it names one (fin46's review, accept1-17); with none,
  // the override lands on the configured default role, which this check does not read, so the path keeps the placeholder.
  const role = typeof live.entryRole === 'string' && live.entryRole !== '' ? live.entryRole : '<entry role>';
  if (live.sessionModel !== undefined && live.sessionModel !== null && typeof live.sessionModel !== 'string') problems.push({ path: `personas.${role}.model`, message: `must be a string, got ${typeName(live.sessionModel)}` });
  oneOf(`personas.${role}.thinking`, live.sessionThinking, ROLE_REASONING_LEVELS, true);
  oneOf('rotaris.delegation_strategy', live.delegationStrategy, DELEGATION_STRATEGIES, false);
  oneOf('rotaris.money_slider', live.moneySlider, MONEY_STOPS, false);
  for (const key of TIER_B_RUNTIME_KEYS) {
    const value = live.runtime?.[key];
    if (value !== undefined) problems.push(...validateRuntimeField(key, value));
  }
  if (live.circuitBreakerEnabled !== undefined) readCircuitBreakerSection({ enabled: live.circuitBreakerEnabled }, sink);
  if (live.compressorThresholdPercentage !== undefined) readCompressorSection({ threshold_percentage: live.compressorThresholdPercentage }, sink);
  if (live.contextSize !== undefined && !isContextSize(live.contextSize)) problems.push({ path: 'compressor.default_threshold', message: CONTEXT_SIZE_FAULT });
  return problems;
}

/** PD-CONFIG-021 clause 1: the composer's choices for one run, as the explicit session choices this overlay lays over a profile. */
export function liveStateOfOverrides(overrides: RunOverrides | undefined): LiveState {
  if (overrides === undefined) return {};
  return {
    ...(overrides.persona === undefined ? {} : { entryRole: overrides.persona }), ...(overrides.model === undefined ? {} : { sessionModel: overrides.model }),
    ...(overrides.reasoning === undefined ? {} : { sessionThinking: overrides.reasoning }), ...(overrides.strategy === undefined ? {} : { sessionStrategy: overrides.strategy }),
  };
}

export function overlayLiveState(config: LoadedConfiguration, live: LiveState): Result<LoadedConfiguration, FatalLoadReport> {
  const top: PlainMap = clonePlain(config.merged);
  // PD-CONFIG-021: settings-store values are below the profile, explicit session choices above it.
  const origins = config.profileOrigins ? { ...config.profileOrigins } : undefined;
  const setting = (target: PlainMap, key: string, value: unknown, ...parent: string[]) => {
    if (origins && (target[key] ?? null) !== value) origins[JSON.stringify([...parent, key])] = 'live settings';
    target[key] = value;
  };
  // A session that restored its profile holds the whole vocabulary: the settings store moves none of it (clause 2).
  const pinned = (...path: string[]) => config.profileHeld === true ? inProfileVocabulary(path) : origins?.[JSON.stringify(path)] === PROFILE_FILE;
  const mark = (...path: string[]) => { if (origins) origins[JSON.stringify(path)] = 'run override'; };
  const personas = isPlainMap(top['personas']) ? (top['personas'] as Record<string, unknown>) : {};

  for (const slot of MODEL_SLOTS) {
    const wanted = live.slots?.[slot];
    if (pinned(slot)) {
      const level = live.slotThinking?.[slot];
      if (level !== undefined && !pinned(thinkingKeyOf(slot))) { setting(top, thinkingKeyOf(slot), level); }
      continue;
    }
    if (wanted === undefined || wanted === '') continue;
    const previous = typeof top[slot] === 'string' ? (top[slot]) : null;
    setting(top, slot, wanted);
    // REQ-CONFIG-263: a role whose model equals the slot name or the slot's previous value follows the new value (first match wins).
    if (wanted !== null) {
      for (const [name, role] of Object.entries(personas)) {
        if (pinned('personas', name, 'model')) continue;
        if (!isPlainMap(role)) continue;
        if (role['model'] === slot) continue; // an alias follows the slot through substitution
        if (previous !== null && role['model'] === previous) { setting(role, 'model', wanted, 'personas', name); }
      }
    }
    const thinking = live.slotThinking?.[slot];
    if (thinking !== undefined && !pinned(thinkingKeyOf(slot))) { setting(top, thinkingKeyOf(slot), thinking); }
  }
  for (const slot of MODEL_SLOTS) {
    const thinking = live.slotThinking?.[slot];
    if (thinking !== undefined && !pinned(thinkingKeyOf(slot)) && live.slots?.[slot] === undefined) { setting(top, thinkingKeyOf(slot), thinking); }
  }

  let defaultPersona = typeof top['default_persona'] === 'string' ? (top['default_persona']) : config.defaultPersona;
  if (live.entryRole !== undefined && isPlainMap(personas[live.entryRole])) { defaultPersona = live.entryRole; top['default_persona'] = live.entryRole; mark('default_persona'); }
  const entry = personas[defaultPersona];
  if (isPlainMap(entry)) {
    if (live.sessionModel !== undefined && live.sessionModel !== null && live.sessionModel !== '') { entry['model'] = live.sessionModel; mark('personas', defaultPersona, 'model'); }
    if (live.sessionThinking !== undefined) { entry['thinking'] = live.sessionThinking; mark('personas', defaultPersona, 'thinking'); }
  }

  if (live.runtime) {
    const runtime = isPlainMap(top['runtime']) ? (top['runtime']) : {};
    for (const key of TIER_B_RUNTIME_KEYS) {
      const value = live.runtime[key];
      if (value === undefined) continue;
      // PD-CONFIG-022 clause 3: a guard loosened and not saved confers nothing until Save. A stricter one binds, a mode over a
      // profile's own too.
      const guard = key === 'permission_mode' || key === 'allow_outside_workspace' || key === 'run_start_mode';
      if (guard && loosensGuard(key, value, runtime[key])) continue;
      if (key === 'permission_mode' || !pinned('runtime', key)) setting(runtime, key, value, 'runtime');
    }
    top['runtime'] = runtime;
  }
  if (live.circuitBreakerEnabled !== undefined) {
    const cb = isPlainMap(top['circuit_breaker']) ? (top['circuit_breaker']) : {};
    if (!loosensGuard('circuit_breaker', live.circuitBreakerEnabled, cb['enabled'])) setting(cb, 'enabled', live.circuitBreakerEnabled, 'circuit_breaker');
    top['circuit_breaker'] = cb;
  }
  if (live.compressorThresholdPercentage !== undefined) {
    const c = isPlainMap(top['compressor']) ? (top['compressor']) : {};
    setting(c, 'threshold_percentage', live.compressorThresholdPercentage, 'compressor');
    top['compressor'] = c;
  }
  if (live.contextSize !== undefined) {
    const c = isPlainMap(top['compressor']) ? (top['compressor']) : {};
    setting(c, 'default_threshold', live.contextSize, 'compressor');
    top['compressor'] = c;
  }

  // The load's `raw` scope documents go with the overlaid document, so a fault the passes find names the scope file that
  // stated it (REQ-CONFIG-478, `statingFile`). A fault on a value the overlay supplied would be named the same way, in a
  // file that does not hold it; none reaches here from the product, since the run host installs only a live state
  // `liveStateProblems` passes (REQ-CONFIG-111). A caller that skips that check gets the files' attribution.
  const strategy = live.sessionStrategy ?? (pinned('rotaris', 'delegation_strategy') ? config.delegationStrategy : live.delegationStrategy ?? config.delegationStrategy);
  if (live.sessionStrategy !== undefined) mark('rotaris', 'delegation_strategy');
  else if (origins && strategy !== config.delegationStrategy) origins[JSON.stringify(['rotaris', 'delegation_strategy'])] = 'live settings';
  const resolved = resolveAgain(origins ? { ...config, profileOrigins: origins } : config, top, strategy);
  // PD-ORCH-021: an unsaved stop on the screen is a choice the user made, as a saved one is: the workspace's, where it differs.
  if (!resolved.ok || live.moneySlider === undefined || live.moneySlider === resolved.value.moneySlider.stop) return resolved;
  return ok({ ...resolved.value, moneySlider: { stop: live.moneySlider, origin: 'workspace', warnings: resolved.value.moneySlider.warnings } });
}

/**
 * The loader's own passes over a document an overlay produced from `config.merged`, with everything else the load read kept
 * as it was: Tier B's live state above, and PD-ORCH-021's money-slider stop (`applyMoneyResolution`) laid over its result.
 */
export function resolveAgain(config: LoadedConfiguration, top: PlainMap, delegationStrategy: DelegationStrategy): Result<LoadedConfiguration, FatalLoadReport> {
  const result = resolveMerged(top, {
    workspaceRoot: config.workspaceRoot, hooks: config.hooks, files: config.files, raw: config.raw,
    delegationStrategy, loadMs: config.loadMs, authenticatedProviders: config.authenticatedProviders, discoveredSlots: config.discoveredSlots,
    snapshotCapabilities: config.snapshotCapabilities,
    snapshotLimits: config.snapshotLimits,
    mcp: config.mcpInputs,
  });
  if (!result.ok || !config.profile) return result;
  return ok({
    ...result.value, profile: config.profile, ...(config.profileHeld ? { profileHeld: true } : {}),
    ...(config.profileBase ? { profileBase: config.profileBase } : {}), ...(config.profileOrigins ? { profileOrigins: config.profileOrigins } : {}),
    ...(config.profileWithdrawals ? { profileWithdrawals: config.profileWithdrawals } : {}),
  });
}
