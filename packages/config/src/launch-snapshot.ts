import { PERSONA_ENTRY_KEYS } from './sections/personas.js';
import { isPlainMap } from './merge.js';
import { parseRunProfile, type RunProfile } from './run-profiles.js';
import { MODEL_SLOTS, thinkingKeyOf } from './keys.js';
import { redact } from '@rotaris/kernel';
import { mergeProfileInstructions } from './instructions.js';
import type { LoadedConfiguration } from './load.js';

const MASKED = '[redacted]';
const MASKED_MAP_KEYS = new Set(['env', 'headers']);
const MASKED_VALUE_KEYS = new Set(['api_key', 'password', 'secret', 'token', 'authorization', 'cookie', 'credential', 'bearer']);

function secretFree(value: unknown, key = ''): unknown {
  if (MASKED_VALUE_KEYS.has(key.toLowerCase())) return value === null ? null : MASKED;
  if (Array.isArray(value)) return value.map((entry) => secretFree(entry));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [childKey, child] of Object.entries(value as Readonly<Record<string, unknown>>)) {
      if (MASKED_MAP_KEYS.has(key.toLowerCase())) out[childKey] = MASKED;
      else out[childKey] = secretFree(child, childKey);
    }
    return out;
  }
  return typeof value === 'string' ? redact(value) : value;
}

/**
 * REQ-SESSION-138: the full effective configuration made durable with the launch audit.
 * Runtime-only inputs such as credentials and MCP secret values stay outside this value; every
 * remaining string also passes through the shared deterministic redactor.
 */
export function launchConfigurationSnapshot(
  cfg: LoadedConfiguration,
  resolvedSystemPrompts: Readonly<Record<string, string>>,
  resolvedInstructions?: string,
): Readonly<Record<string, unknown>> {
  const personas = Object.fromEntries(Object.entries(cfg.personas).map(([role, persona]) => [role, {
    ...persona,
    resolved_system_prompt: resolvedSystemPrompts[role] ?? persona.system_prompt ?? '',
  }]));
  const mcpServers = Object.fromEntries(Object.entries(cfg.mcp.servers).map(([name, server]) => [name, {
    ...server.entry,
    origin: server.origin,
  }]));
  return secretFree({
    ...(cfg.profile ? {
      profile: cfg.profile,
      // Replay slot inputs, not the reserved model names synthesized by slot reasoning.
      profile_slots: Object.fromEntries(MODEL_SLOTS.map((slot) => [slot, cfg.merged[slot] ?? null])),
      profile_mcp_base: cfg.profileMcpBase,
      profile_origins: Object.fromEntries(Object.entries(cfg.profileOrigins ?? {}).map(([field, source]) => [
        field, source === cfg.files.global.agents || source === cfg.files.global.models ? 'Global'
          : source === cfg.files.workspace.agents || source === cfg.files.workspace.models ? 'Workspace' : source,
      ])),
      // Preserve presence (omission and an explicit empty list have different semantics).
      profile_personas: Object.fromEntries(Object.keys(cfg.personas).map((role) => {
        const roles = cfg.merged['personas'];
        const entry = isPlainMap(roles) ? roles[role] : undefined;
        return [role, isPlainMap(entry) ? Object.fromEntries(PERSONA_ENTRY_KEYS.filter((key) => Object.hasOwn(entry, key)).map((key) => [key, entry[key]])) : {}];
      })),
      instructions: cfg.instructions,
      resolved_instructions: resolvedInstructions ?? mergeProfileInstructions([], { readFile: () => '' }, () => {}, cfg.profile.instructions),
    } : {}), // PD-CONFIG-020
    default_persona: cfg.defaultPersona,
    slots: cfg.slots,
    slot_thinking: cfg.slotThinking,
    models: cfg.models,
    personas,
    runtime: cfg.runtime,
    compressor: cfg.compressor,
    circuit_breaker: cfg.circuitBreaker,
    advisor: cfg.advisor,
    checkpoints: cfg.checkpoints,
    requirements: cfg.requirements,
    display: cfg.display,
    skills: cfg.skills,
    hooks: cfg.hooks,
    worktree_storage_subpath: cfg.worktreeStorageSubpath,
    inject_agents_md: cfg.injectAgentsMd,
    delegation_strategy: cfg.delegationStrategy,
    resolved_persona_model_tiers: cfg.resolvedPersonaModelTiers,
    authenticated_providers: cfg.authenticatedProviders,
    discovered_slots: cfg.discoveredSlots,
    mcp_servers: mcpServers,
  }) as Readonly<Record<string, unknown>>;
}

/** PD-CONFIG-020: replay only the profile vocabulary, never credentials, hooks, sandbox or server definitions. */
export function profileFromAudit(payload: string): { profile: RunProfile; mcpBase: Record<string, unknown> | undefined; instructions: string; origins: Record<string, unknown>; models: Record<string, unknown> } | null {
  const audit: unknown = JSON.parse(payload);
  if (!isPlainMap(audit)) throw new Error('Invalid launch audit');
  const snapshot = audit['config_snapshot'];
  if (!isPlainMap(snapshot) || !Object.hasOwn(snapshot, 'profile')) return null;
  const metadata = snapshot['profile'];
  const origins = snapshot['profile_origins'];
  if (!isPlainMap(origins)) throw new Error('Missing profile sources');
  const models = snapshot['models'];
  if (!isPlainMap(models)) throw new Error('Missing profile models');
  const slots = snapshot['profile_slots'] ?? snapshot['slots'];
  const mcpBase = snapshot['profile_mcp_base'];
  const levels = snapshot['slot_thinking'];
  const raw = snapshot['profile_personas'];
  const resolved = snapshot['personas'];
  const instructions = snapshot['resolved_instructions'];
  if (!isPlainMap(metadata) || !isPlainMap(slots) || !isPlainMap(levels) || !isPlainMap(raw) || !isPlainMap(resolved) || typeof instructions !== 'string') throw new Error('Incomplete profile snapshot');
  const agents: Record<string, unknown> = { default_persona: snapshot['default_persona'] };
  const runtime = snapshot['runtime'];
  if (isPlainMap(runtime) && typeof runtime['permission_mode'] === 'string') agents['runtime'] = { permission_mode: runtime['permission_mode'] };
  agents['rotaris'] = { delegation_strategy: snapshot['delegation_strategy'] };
  for (const slot of MODEL_SLOTS) {
    agents[slot] = slots[slot] ?? null;
    agents[thinkingKeyOf(slot)] = levels[slot] ?? null;
  }
  agents['personas'] = Object.fromEntries(Object.entries(raw).map(([role, entry]) => {
    const persona = resolved[role];
    if (!isPlainMap(entry) || !isPlainMap(persona)) throw new Error('Invalid saved persona');
    if (Object.hasOwn(Object.prototype, role) || role === 'prototype' || typeof persona['resolved_system_prompt'] !== 'string') throw new Error('Invalid saved role');
    const fields = Object.fromEntries(PERSONA_ENTRY_KEYS.filter((key) => key !== 'system_prompt_file' && key !== 'model_family_variants' && Object.hasOwn(entry, key)).map((key) => [key, entry[key]]));
    return [role, { ...fields, system_prompt: persona['resolved_system_prompt'] }];
  }));
  // A file's already-redacted prompt is not a portable import. Its content must not decide whether a session resumes.
  const identity = parseRunProfile({ ...metadata, agents: {} });
  return { profile: { ...identity, agents }, mcpBase: isPlainMap(mcpBase) ? mcpBase : undefined, instructions, models, origins };
}
