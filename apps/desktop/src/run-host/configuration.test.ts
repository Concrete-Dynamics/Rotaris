import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeClock, redact } from '@rotaris/kernel';
import { advisorOf, authProvidersOf, classifierSlotsOf, configureRun, previewRun, credentialFactory, improvementCollectorOf, modelRefOf, postRunAnalystOf, prepareRun, restingCatalogueOf, retrospectiveOf, contextLimitsOf, credentialResolver, egressReader, entryTierOf, personaResolverFor, reasoningEffortsOf, runtimeFromConfiguration } from './configuration.js';
import { childModelKey } from '@rotaris/engine';
import { nodeClocks } from '@rotaris/platform';
import { loadConfiguration, readModelEntry, readSnapshot, type LiveState, type ModelEntry } from '@rotaris/config';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { dispatch } from './dispatch.js';
import type { RunHost } from './host.js';

/**
 * ADR-0030 at the run-host root: a model naming an `auth_provider` resolves the bearer main leased, per request;
 * the providers a run needs are collected from every configured model; the entry tier is the slot alias.
 */
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'rotaris-rh-cfg-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const NOW = '2026-09-05T10:00:00.000Z';
const SNAPSHOT = `version: 1
providers:
  openai-compatible--openrouter:
    id: openai-compatible--openrouter
    display_name: OpenRouter
    family: openai-compatible
    base_url: https://openrouter.ai/api/v1
    authenticated: true
    large_model: openai-compatible--openrouter/anthropic/claude-haiku-4.5
    medium_model: openai-compatible--openrouter/anthropic/claude-haiku-4.5
    small_model: openai-compatible--openrouter/anthropic/claude-haiku-4.5
    discovered_at: ${NOW}
    models:
      - { id: openai-compatible--openrouter/anthropic/claude-haiku-4.5, capabilities: {}, limits: {}, pricing: {}, discovered_at: ${NOW} }
`;

function deps(bearers: Record<string, string>) {
  const clocks = new FakeClock();
  return {
    clocks, globalDir: join(dir, 'config'), env: {}, scriptedClient: () => { throw new Error('not scripted'); }, onRequest: () => {}, log: () => {}, liveState: () => ({}),
    bearers: () => bearers,
  };
}

describe('the run host resolves the leased bearer for a snapshot model', () => {
  it('the entry model names its auth_provider; the resolver reads the leased map per request; the tier is the slot alias', async () => {
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'config', 'project_settings.yaml'), SNAPSHOT);
    const leased: Record<string, string> = {};
    const r = configureRun(join(dir, 'ws'), true, deps(leased));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.authProviders).toEqual(['openai-compatible--openrouter']);
    expect(r.value.entryAuthProvider).toBe('openai-compatible--openrouter');
    expect(r.value.tier).toBe('large');
    expect(r.value.model.config.model).toMatchObject({ providerId: 'openai-compatible', modelId: 'anthropic/claude-haiku-4.5', baseUrl: 'https://openrouter.ai/api/v1' });
    const entryModel = r.value.model.config.model;
    expect(await r.value.model.config.credentialFor(entryModel)()).toBe('');
    leased['openai-compatible--openrouter'] = 'sk-or-leased';
    expect(await r.value.model.config.credentialFor(entryModel)()).toBe('sk-or-leased');
    expect(authProvidersOf(r.value.cfg)).toEqual(['openai-compatible--openrouter']);
    expect(entryTierOf(r.value.cfg)).toBe('large');
  });
  it('REQ-TOOLS-171: the configuration line names the entry model\'s sign-in in words the redaction pass leaves legible', () => {
    // Main's application log runs every line through `redact()`; written `auth_provider=`, the provider id came out `***`.
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'config', 'project_settings.yaml'), SNAPSHOT);
    const logged: string[] = [];
    const r = configureRun(join(dir, 'ws'), true, { ...deps({}), log: (m: string) => { logged.push(m); } });
    expect(r.ok).toBe(true);
    const line = logged.find((m) => m.startsWith('configuration: loaded in')) ?? '';
    expect(line).toContain('; sign-in=openai-compatible--openrouter; tier=large;');
    expect(redact(line)).toBe(line);
  });
  it('ADR-0030 per model: two providers each lease their own bearer; an api_key_env model beside them keeps its key; an unleased slot is skipped', async () => {
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'config', 'project_settings.yaml'), SNAPSHOT);
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), `models:
  second:
    provider: openai-compatible
    model_id: tiny
    base_url: https://second.example/v1
    auth_provider: openai-compatible--second
  keyed:
    provider: openai
    model_id: gpt-x
    api_key_env: KEYED
small_model: second
default_summary_model: keyed
`);
    const leased: Record<string, string> = { 'openai-compatible--openrouter': 'bearer-one', 'openai-compatible--second': 'bearer-two' };
    const d = { ...deps(leased), env: { KEYED: 'from-env' } };
    const r = configureRun(join(dir, 'ws'), true, d);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.authProviders).toEqual(['openai-compatible--openrouter', 'openai-compatible--second']);
    const f = r.value.model.config.credentialFor;
    expect(await f(r.value.model.config.model)()).toBe('bearer-one');
    expect(await f({ providerId: 'openai-compatible', modelId: 'tiny', dialect: 'chat', baseUrl: 'https://second.example/v1' })()).toBe('bearer-two');
    expect(await f({ providerId: 'openai', modelId: 'gpt-x', dialect: 'chat', baseUrl: 'https://api.openai.com/v1' })()).toBe('from-env');
    // a reference no entry produced: the entry model's credential, once warned
    expect(await f({ providerId: 'openai-compatible', modelId: 'unknown', dialect: 'chat', baseUrl: 'https://second.example/v1' })()).toBe('bearer-one');
    expect((r.value.warnings ?? []).filter((w) => /no models: entry produced/.test(w)).length).toBe(1);
    // REQ-CONFIG-065: the summariser on its own slot
    expect(r.value.model.summariser?.model).toMatchObject({ providerId: 'openai', modelId: 'gpt-x' });
    // REQ-ORCH-009: a slot whose provider was not leased is skipped with a warning; the next slot answers
    const warnings: string[] = [];
    const slots = classifierSlotsOf(r.value.cfg, false, { 'openai-compatible--openrouter': 'bearer-one' }, (m) => warnings.push(m));
    expect(slots.small).toBeNull();
    expect(slots.summary?.modelId).toBe('gpt-x');
    expect(warnings[0]).toMatch(/small_model names second, whose provider openai-compatible--second is not authenticated/);
    expect(classifierSlotsOf(r.value.cfg, false).small?.modelId).toBe('tiny');
  });
  it('a model without auth_provider keeps api_key over api_key_env', async () => {
    const entry = { provider: 'openai', model_id: 'x', api_key: null, api_key_env: 'K', auth_provider: null } as unknown as ModelEntry;
    expect(await credentialResolver(entry, { K: 'from-env' }, () => ({}))()).toBe('from-env');
    expect(await credentialResolver({ ...entry, api_key: 'inline' }, { K: 'from-env' })()).toBe('inline');
  });
});

describe('the egress reader (ADR-0023, REQ-SANDBOX-038/118, REQ-TOOLS-089)', () => {
  it('reads the saved files at each call — a saved edit is seen by the next read, no restart; the cost is measured', async () => {
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'config', 'project_settings.yaml'), SNAPSHOT);
    const file = join(dir, 'ws', '.rotaris', 'agents.yaml');
    writeFileSync(file, 'runtime:\n  network_egress_policy: deny\n  network_allowed_hosts: [ "*.example.com", docs.example ]\n  tool_call_timeout: 7\n');
    const read = egressReader(join(dir, 'config'), join(dir, 'ws'), nodeClocks());
    const first = await read();
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.policy).toEqual({ denied: [], allowed: ['*.example.com', 'docs.example'], defaultDisposition: 'deny' });
    expect(first.toolCallTimeoutS).toBe(7);
    writeFileSync(file, 'runtime:\n  network_egress_policy: allow\n  network_denied_hosts: [ blocked.example ]\n');
    const second = await read();
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.policy).toEqual({ denied: ['blocked.example'], allowed: [], defaultDisposition: 'allow' });
    // REQ-CONFIG-115's default when the key is absent — the run level, never the executor's 10.0 s
    expect(second.toolCallTimeoutS).toBe(30);
    // the cost of one read — a YAML parse of two files plus the snapshot; stated for the record, bounded loosely
    const samples: number[] = [];
    for (let i = 0; i < 20; i += 1) samples.push((await read()).loadMs);
    const median = [...samples].sort((a, b) => a - b)[10] ?? 0;
    console.log(`egress policy read: median ${median.toFixed(2)} ms over ${samples.length} reads (min ${Math.min(...samples).toFixed(2)}, max ${Math.max(...samples).toFixed(2)})`);
    expect(median).toBeLessThan(250);
    // REQ-SANDBOX-032: a fatal file refuses the read, fail closed
    writeFileSync(file, 'runtime: [\n');
    const fatal = await read();
    expect(fatal.ok).toBe(false);
    if (fatal.ok) return;
    expect(fatal.reason).toMatch(/agents\.yaml/);
  });
  it('the live state is not consulted: only what is saved reaches the policy', async () => {
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    const read = egressReader(join(dir, 'config'), join(dir, 'ws'), nodeClocks());
    const r = await read();
    expect(r.ok && r.policy.defaultDisposition).toBe('ask');
    expect(r.ok && r.toolCallTimeoutS).toBe(30);
  });
});

/**
 * PD-ORCH-004's progress rule reads the stall window: `runtime.child_stall_timeout` reaches the run, and a role's own
 * `stall_timeout` substitutes for it on that role's children and no others (REQ-CONFIG-108).
 */
describe('the stall window reaches the run (PD-ORCH-004, REQ-CONFIG-108, REQ-CONFIG-113)', () => {
  it('the runtime key is handed over in milliseconds, and only the role that states its own carries it', () => {
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), `default_persona: coding-agent
models:
  selected:
    provider: openai
    model_id: first
    api_key: k
large_model: selected
medium_model: selected
small_model: selected
personas:
  coding-agent:
    name: Coding agent
    model: selected
    stall_timeout: 30
  tester:
    name: Tester
    model: selected
runtime:
  child_stall_timeout: 45
  graceful_pause_tool_deadline: 12
`);
    const loaded = loadConfiguration({ globalDir: join(dir, 'global'), workspaceRoot: join(dir, 'ws') });
    if (!loaded.ok) throw new Error('configuration');
    expect(runtimeFromConfiguration(loaded.value).childStallTimeoutMs).toBe(45_000);
    // REQ-ORCH-134 / PD-ORCH-005 clause 2: the pause's tool deadline reaches the run.
    expect(runtimeFromConfiguration(loaded.value).pauseToolDeadlineMs).toBe(12_000);
    const personas = personaResolverFor(loaded.value, true, () => undefined);
    expect(personas.resolve('coding-agent')!.persona.stallTimeoutMs).toBe(30_000);
    expect(personas.resolve('tester')!.persona.stallTimeoutMs).toBeUndefined();
  });
});

/** REQ-CONFIG-107 / REQ-TOOLS-152: the persona-level setting that forces `suppress_auto_context`'s omission reaches the engine's persona. */
describe('skip_auto_sibling_context reaches the persona (REQ-CONFIG-107, REQ-TOOLS-152)', () => {
  it('REQ-CONFIG-107: only the role that states it true carries it; the default (false) carries nothing', () => {
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), `default_persona: coding-agent
models:
  selected:
    provider: openai
    model_id: first
    api_key: k
large_model: selected
medium_model: selected
small_model: selected
personas:
  coding-agent:
    name: Coding agent
    model: selected
    skip_auto_sibling_context: true
  tester:
    name: Tester
    model: selected
    skip_auto_sibling_context: false
`);
    const loaded = loadConfiguration({ globalDir: join(dir, 'global'), workspaceRoot: join(dir, 'ws') });
    if (!loaded.ok) throw new Error('configuration');
    const personas = personaResolverFor(loaded.value, true, () => undefined);
    expect(personas.resolve('coding-agent')!.persona.skipAutoSiblingContext).toBe(true);
    expect(personas.resolve('tester')!.persona.skipAutoSiblingContext).toBeUndefined();
    expect(personas.resolve('verifier')!.persona.skipAutoSiblingContext).toBeUndefined();
  });
});

describe('can_publish_artifacts reaches the persona (REQ-CONFIG-106, OQ-212)', () => {
  it('REQ-CONFIG-106: the flag is carried where a role states it, and is false everywhere else, built-in roles included', () => {
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), `default_persona: orchestrator
models:
  selected:
    provider: openai
    model_id: first
    api_key: k
large_model: selected
medium_model: selected
small_model: selected
personas:
  orchestrator:
    name: Orchestrator
    model: selected
    can_publish_artifacts: true
  planner:
    name: Planner
    model: selected
`);
    const loaded = loadConfiguration({ globalDir: join(dir, 'global'), workspaceRoot: join(dir, 'ws') });
    if (!loaded.ok) throw new Error('configuration');
    const personas = personaResolverFor(loaded.value, true, () => undefined);
    expect(personas.resolve('orchestrator')!.persona.canPublishArtifacts).toBe(true);
    expect(personas.resolve('planner')!.persona.canPublishArtifacts).toBe(false);
    expect(personas.resolve('verifier')!.persona.canPublishArtifacts).toBe(false);
  });
});

/**
 * PD-ORCH-005 clause 4: a continue that resumes an open iteration restores its root with its identity, persona
 * included, so the run is set up as the persona that root ran as — even when `default_persona` has changed since.
 */
describe('a resumed root is set up as the persona it ran as (PD-ORCH-005 clause 4, found by phase 4\'s review)', () => {
  const agents = `default_persona: coding-agent
models:
  selected:
    provider: openai
    model_id: first
    api_key: k
large_model: selected
medium_model: selected
small_model: selected
personas:
  coding-agent:
    name: Coding agent
    model: selected
  tester:
    name: Tester
    model: selected
`;

  it('the entry persona given replaces default_persona for that run; absent, default_persona stands', () => {
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), agents);
    const resumed = configureRun(join(dir, 'ws'), true, deps({}), { entryPersona: 'tester' });
    expect(resumed.ok && resumed.value.model.config.persona).toBe('tester');
    const fresh = configureRun(join(dir, 'ws'), true, deps({}));
    expect(fresh.ok && fresh.value.model.config.persona).toBe('coding-agent');
  });

  it('a persona the configuration no longer knows cannot be restored: the run is set up as the entry role, and says so (found by phase 4\'s second review — a refusal left a crashed session no way on)', () => {
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), agents);
    const r = configureRun(join(dir, 'ws'), true, deps({}), { entryPersona: 'gone-role' });
    expect(r.ok && r.value.model.config.persona).toBe('coding-agent');
    expect(r.ok && r.value.warnings).toContain("configuration: the open iteration's root ran as 'gone-role', which this configuration no longer knows; it resumes as the entry role 'coding-agent' (PD-ORCH-005).");
  });
});

describe('an agent compresses at the capacity of the entry it runs on (REQ-CONFIG-134, REQ-MONITOR-078)', () => {
  // One served model under three keys: as discovery folded it in, stating no limit, and as two entries the user wrote for it.
  const BOX = `version: 1
providers:
  openai-compatible--box:
    id: openai-compatible--box
    display_name: Box
    family: openai-compatible
    base_url: http://127.0.0.1:8001/v1
    authenticated: true
    discovered_at: ${NOW}
    models:
      - { id: openai-compatible--box/ds41, capabilities: {}, limits: {}, pricing: {}, discovered_at: ${NOW} }
`;
  const entry = (threshold: string) => `{ provider: openai-compatible--box, model_id: ds41, base_url: 'http://127.0.0.1:8001/v1', max_input_tokens: 983040${threshold} }`;
  const YAML = `large_model: wide
personas:
  orchestrator: { thinking: high }
models:
  wide: ${entry(', context_compression_threshold: 900000')}
  narrow: ${entry(', context_compression_threshold: 40000')}
  plain: ${entry('')}
`;
  const configured = () => {
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'config', 'project_settings.yaml'), BOX);
    writeFileSync(join(dir, 'config', 'agents.yaml'), YAML);
    const r = configureRun(join(dir, 'ws'), true, deps({ 'openai-compatible--box': 'any' }));
    if (!r.ok) throw new Error(r.error.reason);
    return r.value;
  };
  const triggerOf = (run: ReturnType<typeof configured>, key: string) => {
    const r = run.models?.(key);
    if (!r?.ok) throw new Error(`${key} did not resolve`);
    return run.model.compression!.triggerFor(r.choice.model);
  };

  it('the entry the run was started on states the capacity, though a discovered entry names the same model first', () => {
    const run = configured();
    expect(run.model.compression!.triggerFor(run.model.config.model)).toMatchObject({ capacity: 900_000, tokens: 540_000, advertisedInputLimit: 983_040 });
  });

  it('entries that name one model at one endpoint each keep their own capacity', () => {
    const run = configured();
    expect(triggerOf(run, 'wide').capacity).toBe(900_000);
    expect(triggerOf(run, 'narrow').capacity).toBe(40_000);
    expect(triggerOf(run, 'plain')).toMatchObject({ capacity: 265_000, advertisedInputLimit: 983_040 }); // no threshold of its own: the smaller of limit and default
    expect(triggerOf(run, 'openai-compatible--box/ds41')).toMatchObject({ capacity: 265_000, advertisedInputLimit: null });
  });

  it('a reference no entry stands behind resolves against the configured default', () => {
    expect(configured().model.compression!.triggerFor({ providerId: 'elsewhere', modelId: 'ds41', dialect: 'chat' })).toMatchObject({ capacity: 265_000, advertisedInputLimit: null });
  });
});

/**
 * Live-run finding D5 (REQ-CONFIG-094, REQ-MONITOR-049, REQ-MONITOR-020): a child is recorded under the `models:` key of
 * the model it runs on, so the cap and the context limit configuration states under that key are found. The live run's
 * shape: a qualified key whose model id is the bare name, a role on a synthetic copy, a role on the run's model.
 */
describe('a child is recorded under its model\'s models: key (live-run finding D5)', () => {
  const KEY = 'openai-compatible--katalyst/qwen3.8-flash-next';
  const agents = `default_persona: orchestrator
models:
  ${KEY}:
    provider: openai-compatible
    model_id: qwen3.8-flash-next
    base_url: https://katalyst.example/v1
    api_key: k
    max_input_tokens: 262144
    max_parallel: 2
large_model: ${KEY}
medium_model: ${KEY}
small_model: ${KEY}
personas:
  orchestrator:
    name: Orchestrator
    model: ${KEY}
  coding-agent:
    name: Coding agent
    model: ${KEY}
    thinking: low
`;

  it('REQ-CONFIG-094: the role\'s key (a synthetic copy unwrapped) and the run\'s key are the qualified key, under which the cap and the limit are found', () => {
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), agents);
    const r = configureRun(join(dir, 'ws'), true, deps({}));
    if (!r.ok) throw new Error(r.error.reason);
    const run = r.value.model.config;
    expect(run.model.modelId).toBe('qwen3.8-flash-next');
    expect(run.modelKey).toBe(KEY);
    const personas = r.value.personas!;
    // The role on a synthetic copy (REQ-CONFIG-081) counts against the entry it was copied from.
    expect(r.value.cfg.personas['coding-agent']?.model).toBe('__persona__:coding-agent');
    expect(personas.resolve('coding-agent')!.persona.modelKey).toBe(KEY);
    const coder = childModelKey(personas.resolve('coding-agent')!.persona, run);
    // A role configuration does not name runs on the run's model, and is recorded under the run's key.
    const tester = childModelKey(personas.resolve('tester')!.persona, run);
    expect([coder, tester]).toEqual([KEY, KEY]);
    const runtime = runtimeFromConfiguration(r.value.cfg);
    expect(runtime.modelCapFor!(coder)).toBe(2);
    expect(contextLimitsOf(r.value.cfg)[coder]).toBe(262_144);
    // What was recorded before: the bare id, under which nothing is configured.
    expect(runtime.modelCapFor!('qwen3.8-flash-next')).toBeNull();
    expect(contextLimitsOf(r.value.cfg)['qwen3.8-flash-next']).toBeUndefined();
  });

  it('REQ-CONFIG-094: two keys naming the same provider model never share a count — a role on a synthetic copy is recorded under the key it was copied from, the run under its own', () => {
    const ALPHA = 'openai-compatible--alpha/qwen';
    const BETA = 'openai-compatible--beta/qwen';
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), `default_persona: orchestrator
models:
  ${ALPHA}:
    provider: openai-compatible
    model_id: qwen
    base_url: https://alpha.example/v1
    api_key: k
    max_input_tokens: 32768
    max_parallel: 1
  ${BETA}:
    provider: openai-compatible
    model_id: qwen
    base_url: https://beta.example/v1
    api_key: k
    max_input_tokens: 131072
    max_parallel: 4
large_model: ${ALPHA}
medium_model: ${ALPHA}
small_model: ${ALPHA}
personas:
  orchestrator:
    name: Orchestrator
    model: ${BETA}
    thinking: high
  coding-agent:
    name: Coding agent
    model: ${BETA}
    thinking: low
`);
    const r = configureRun(join(dir, 'ws'), true, deps({}));
    if (!r.ok) throw new Error(r.error.reason);
    const run = r.value.model.config;
    expect(r.value.cfg.personas['orchestrator']?.model).toBe('__persona__:orchestrator');
    expect(run.modelKey).toBe(BETA);
    const coder = childModelKey(r.value.personas!.resolve('coding-agent')!.persona, run);
    expect(coder).toBe(BETA);
    const runtime = runtimeFromConfiguration(r.value.cfg);
    expect(runtime.modelCapFor!(coder)).toBe(4);
    expect(contextLimitsOf(r.value.cfg)[coder]).toBe(131_072);
  });

  it('PD-PROVIDER-001: a model stating no max_parallel carries its provider\'s declared cap, handed in from the catalogue; a stated one replaces it', () => {
    // Until fin22 configuration filled in `deepseek` 3 and `claude-code` 2 by name (`defaultMaxParallel`).
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), `default_persona: orchestrator
models:
  ds:
    provider: deepseek
    model_id: deepseek-chat
    base_url: https://api.deepseek.com/v1
    api_key: k
  ds-wide:
    provider: deepseek
    model_id: deepseek-chat
    base_url: https://api.deepseek.com/v1
    api_key: k
    max_parallel: 6
  ds-free:
    provider: deepseek
    model_id: deepseek-chat
    base_url: https://api.deepseek.com/v1
    api_key: k
    max_parallel: null
large_model: ds
medium_model: ds
small_model: ds
`);
    const r = configureRun(join(dir, 'ws'), true, deps({}));
    if (!r.ok) throw new Error(r.error.reason);
    const declared = runtimeFromConfiguration(r.value.cfg, null, { deepseek: 3, 'claude-code': 2 });
    expect(declared.modelCapFor!('ds')).toBe(3);
    expect(declared.modelCapFor!('ds-wide')).toBe(6);
    expect(declared.modelCapFor!('ds-free')).toBeNull();
    expect(declared.modelCapFor!('not-configured')).toBeNull();
    // Nothing declared, nothing capped: the number is the catalogue's, not configuration's.
    expect(runtimeFromConfiguration(r.value.cfg).modelCapFor!('ds')).toBeNull();
  });
});

/*
 * REQ-CHAT-006 / REQ-SESSION-026, fin8's verifier finding: a resting session's record reads its workspace's catalogue
 * through `restingCatalogueOf`, which must be the catalogue a run would read and must do nothing a run start does.
 */
describe('a resting session reads the catalogue a run would, as a read (REQ-CHAT-006, REQ-SESSION-026)', () => {
  it('the same catalogue as configureRun, with no log line, no bearer needed and no .gitignore written', () => {
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'ws'), { recursive: true });
    writeFileSync(join(dir, 'config', 'project_settings.yaml'), SNAPSHOT);
    const logged: string[] = [];
    const read = restingCatalogueOf(join(dir, 'ws'), { ...deps({}), log: (m: string) => { logged.push(m); } } as Parameters<typeof restingCatalogueOf>[1]);
    expect(logged).toEqual([]);
    expect(existsSync(join(dir, 'ws', '.gitignore'))).toBe(false);
    const run = configureRun(join(dir, 'ws'), true, deps({}));
    if (!run.ok) throw new Error(run.error.reason);
    expect(read).toEqual(run.value.resilience?.catalogue);
    expect(read!.length).toBeGreaterThan(0);
  });

  it('a configuration that does not load reads as null, never a refusal', () => {
    mkdirSync(join(dir, 'config'), { recursive: true });
    writeFileSync(join(dir, 'config', 'agents.yaml'), 'models: [this is: not a map');
    expect(restingCatalogueOf(join(dir, 'ws'), deps({}))).toBeNull();
  });
});

/*
 * PD-CONFIG-020 clause 2: the three background passes read their stand-in from the one rule in contracts. These pin what each
 * resolved before the literals moved there: its own slot where one is stated, else its stand-in with the stand-in's level.
 */
describe('improvement, retrospective and advisor resolve as before (PD-CONFIG-020, REQ-LIBRARY-040, PD-LIBRARY-002, PD-TOOLS-022)', () => {
  const load = (agents: string) => {
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), agents);
    const r = loadConfiguration({ globalDir: join(dir, 'config'), workspaceRoot: join(dir, 'ws'), keepIgnored: false });
    if (!r.ok) throw new Error(r.error.lines.join(' | '));
    return r.value;
  };
  it('unstated, each takes its stand-in\'s model and level: Medium, Medium, Large', () => {
    const cfg = load('medium_model_thinking: high\nlarge_model_thinking: low\nimprovement_collector_model_thinking: max\n');
    expect(improvementCollectorOf(cfg, false)).toMatchObject({ key: '__startup_slot__:medium_model', model: { providerId: 'openai', modelId: 'gpt-4o-mini' }, thinking: 'high' });
    expect(retrospectiveOf(cfg, false)).toMatchObject({ key: '__startup_slot__:medium_model', model: { providerId: 'openai', modelId: 'gpt-4o-mini' }, thinking: 'high' });
    expect(advisorOf(cfg, false, 600)).toMatchObject({ label: 'gpt-4o', model: { providerId: 'openai', modelId: 'gpt-4o' }, thinking: 'low', maxUses: 3 });
  });
  it('stated, each takes its own slot and its own level', () => {
    const cfg = load('medium_model_thinking: high\nimprovement_collector_model: gpt-4o\nimprovement_collector_model_thinking: low\nretrospective_model: gpt-4o\nadvisor_model: gpt-4o-mini\nadvisor_model_thinking: max\n');
    expect(improvementCollectorOf(cfg, false)).toMatchObject({ key: '__startup_slot__:improvement_collector_model', model: { modelId: 'gpt-4o' }, thinking: 'low' });
    expect(retrospectiveOf(cfg, false)).toMatchObject({ key: 'gpt-4o', model: { modelId: 'gpt-4o' } });
    expect(advisorOf(cfg, false, 600)).toMatchObject({ label: 'gpt-4o-mini', model: { modelId: 'gpt-4o-mini' }, thinking: 'max' });
  });
});

/*
 * PD-CONFIG-020 clause 4 and PD-CONFIG-002 revision 2: Settings › Models says which provider the entry role requires from the
 * snapshot's `modelProviders`; that must name the provider the launch check reads (`entryAuthProvider`), pending picks included.
 */
describe('modelProviders of the entry model equals entryAuthProvider (PD-CONFIG-020, PD-CONFIG-002)', () => {
  const ENDPOINT = 'models:\n  second:\n    provider: openai-compatible\n    model_id: tiny\n    base_url: https://second.example/v1\n    auth_provider: openai-compatible--second\n';
  const isolated = () => ({ home: join(dir, 'home'), machineDir: join(dir, 'machine'), platform: 'linux' as const });
  /** The entry role's model as the page reads it: the tier it follows, with a pending pick of that tier first. */
  const entryModelOf = (snap: ConfigSnapshot, picks: Readonly<Record<string, string>> = {}): string => {
    const role = snap.roles.find((r) => r.role === snap.defaultPersona)!;
    const stated = role.rawModel ?? role.builtInDefault ?? role.effectiveModel;
    return picks[stated] ?? snap.slots.find((s) => s.slot === stated)?.value ?? stated;
  };
  const check = (agents: string | null, snapshot: string | null, live: LiveState = {}) => {
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    if (snapshot !== null) writeFileSync(join(dir, 'config', 'project_settings.yaml'), snapshot);
    if (agents !== null) writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), agents);
    const run = configureRun(join(dir, 'ws'), true, { ...deps({}), liveState: () => live });
    if (!run.ok) throw new Error(run.error.reason);
    const snap = readSnapshot(join(dir, 'config'), join(dir, 'ws'), undefined, isolated());
    const picks = Object.fromEntries(Object.entries(live.slots ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string'));
    return { required: snap.modelProviders[entryModelOf(snap, picks)], entryAuthProvider: run.value.entryAuthProvider };
  };
  it('a discovered model', () => {
    expect(check(null, SNAPSHOT)).toEqual({ required: 'openai-compatible--openrouter', entryAuthProvider: 'openai-compatible--openrouter' });
  });
  it('a discovered model under a live overlay of large_model', () => {
    expect(check(ENDPOINT, SNAPSHOT, { slots: { large_model: 'second' } })).toEqual({ required: 'openai-compatible--second', entryAuthProvider: 'openai-compatible--second' });
  });
  it('a user endpoint', () => {
    expect(check(`${ENDPOINT}large_model: second\nlarge_model_thinking: high\n`, null)).toEqual({ required: 'openai-compatible--second', entryAuthProvider: 'openai-compatible--second' });
  });
  it('an env-key model', () => {
    expect(check(null, null)).toEqual({ required: null, entryAuthProvider: null });
  });
});

/*
 * OQ-189's ruling (R-071, PD-MONITOR-007): the post-run analyst follows the session's override — the artifact naming the
 * override's key — and is skipped where its pair is held out of quota. Until 2026-10-06 the configured model was called.
 */
describe('run-host/configuration — the post-run analyst\'s model (REQ-LIBRARY-037, OQ-189, PD-MONITOR-007)', () => {
  const ref = (id: string) => ({ providerId: 'p', modelId: id, dialect: 'chat' as const });
  const collector = { key: 'medium', model: ref('medium'), thinking: 'high' as const };
  it('as configured when the session leaves the pair alone; the override\'s model and key where one replaced it', () => {
    expect(postRunAnalystOf(collector, (c) => ({ ok: true, model: c.model, thinking: c.thinking }))).toEqual({ ok: true, key: 'medium', model: ref('medium'), thinking: 'high' });
    expect(postRunAnalystOf(collector, () => ({ ok: true, model: ref('other'), thinking: 'unset', key: 'other' }))).toEqual({ ok: true, key: 'other', model: ref('other'), thinking: 'unset' });
  });
  it('not ok, with the reason, where the pair is held out of quota', () => {
    expect(postRunAnalystOf(collector, () => ({ ok: false, reason: 'p/medium is held out of quota for this session' }))).toEqual({ ok: false, reason: 'p/medium is held out of quota for this session' });
  });
});

/**
 * OQ-229 (ruled 2026-10-07 under R-072): a `delegates_to` that names any persona is carried onto the persona and narrows its
 * delegations; and four shapes a person could misread are logged once at run setup, the loader's referential messages unchanged.
 */
describe('delegates_to reaches the persona, and its misreadable shapes are logged (OQ-229, REQ-CONFIG-101)', () => {
  it('carries a non-empty list, and logs a reserved entry, a list without delegate, a list leaving no target and a stated empty list', () => {
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), `default_persona: orchestrator
models:
  selected:
    provider: openai
    model_id: first
    api_key: k
large_model: selected
medium_model: selected
small_model: selected
personas:
  orchestrator:
    name: orchestrator
    model: selected
    delegates_to: [coding-agent, gatekeeper]
  planner:
    name: planner
    model: selected
    delegates_to: [codebase-analyst]
  lead:
    name: lead
    model: selected
    tools: [read_file, delegate]
    delegates_to: [gatekeeper]
  helper:
    name: helper
    model: selected
    tools: [read_file, delegate]
    delegates_to: []
`);
    const loaded = loadConfiguration({ globalDir: join(dir, 'global'), workspaceRoot: join(dir, 'ws') });
    if (!loaded.ok) throw new Error('configuration');
    const logged: string[] = [];
    const personas = personaResolverFor(loaded.value, true, (m) => logged.push(m));
    expect(personas.resolve('orchestrator')!.persona.delegatesTo).toEqual(['coding-agent', 'gatekeeper']);
    expect(personas.resolve('helper')!.persona.delegatesTo).toBeUndefined();
    expect(personas.resolve('tester')!.persona.delegatesTo).toBeUndefined();
    expect(logged).toEqual([
      "persona orchestrator: delegates_to names 'gatekeeper', a persona the product runs itself (verification-gate authoring), which is not a delegation target; the entry permits nothing (OQ-228, OQ-229)",
      'persona planner: delegates_to has no effect, since its tools hold no delegate (REQ-CONFIG-101, OQ-229)',
      "persona lead: delegates_to names 'gatekeeper', a persona the product runs itself (verification-gate authoring), which is not a delegation target; the entry permits nothing (OQ-228, OQ-229)",
      'persona lead: delegates_to (gatekeeper) leaves it no delegation target, so every delegation it makes is refused (REQ-CONFIG-101, OQ-229)',
      'persona helper: delegates_to is stated empty, which narrows nothing; leave delegate out of its tools to stop it delegating (REQ-CONFIG-101, OQ-229)',
    ]);
    expect(personas.delegationTargets()).not.toContain('intent-classifier');
    expect(personas.delegationTargets()).not.toContain('gatekeeper');
    expect(personas.delegationTargets()).toContain('lead');
  });
});

/*
 * OQ-312 (ruled 2026-10-14 under R-072, no directive): a packaged build answers no `provider: scripted` entry. The provider is
 * the scripted client's only behind the build-time flag (`isScriptedProvider`), so with `__ROTARIS_SEAMS__` false a `scripted`
 * entry with no `base_url` is a provider this build knows no endpoint for (REQ-EVENTS-021/019), and one with a `base_url` is an
 * OpenAI-compatible provider name authenticated as configured. Until the repair the provider was tested bare, and a shipped build
 * answered it with the scripted client's fixed script and no credential
 * (docs/archive/defects/a-packaged-build-answers-a-scripted-provider-entry-with-the-scripted-client.md).
 */
describe('a packaged build answers no provider: scripted entry (OQ-312, REQ-EVENTS-021, REQ-CONFIG-478)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const packaged = () => { vi.stubGlobal('__ROTARIS_SEAMS__', false); };
  // `scripts/package.mjs`'s rule 4 (b) configuration until OQ-312: every slot the scripted model.
  const SCRIPTED_ONLY = 'models:\n  scripted: { provider: scripted, model_id: scripted }\nsmall_model: scripted\nmedium_model: scripted\nlarge_model: scripted\nruntime:\n  permission_mode: autonomous\nrotaris:\n  delegation_strategy: single\n';
  const write = (text: string) => {
    mkdirSync(join(dir, 'ws', '.rotaris'), { recursive: true });
    writeFileSync(join(dir, 'ws', '.rotaris', 'agents.yaml'), text);
  };
  const scriptedClientCalls = () => {
    const calls = { n: 0 };
    return { calls, d: { ...deps({}), scriptedClient: () => { calls.n += 1; throw new Error('the scripted client was asked for'); } } };
  };

  it('a scripted entry with no base_url is refused with the no-endpoint reason, and the scripted client is never asked for', () => {
    packaged();
    write(SCRIPTED_ONLY);
    const { calls, d } = scriptedClientCalls();
    const r = prepareRun(join(dir, 'ws'), true, d);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('no-model');
    expect(r.error.reason).toBe("No usable model is configured for the entry role, so the run was refused before it started: model 'scripted' (provider scripted) has no base_url and this build knows no endpoint for that provider.");
    expect(calls.n).toBe(0);
  });

  it('a scripted entry with a base_url is an OpenAI-compatible provider name, authenticated with its configured key', async () => {
    packaged();
    write('models:\n  scripted: { provider: scripted, model_id: stub, base_url: "http://127.0.0.1:9/v1", api_key: configured-key }\nsmall_model: scripted\nmedium_model: scripted\nlarge_model: scripted\n');
    const { calls, d } = scriptedClientCalls();
    const r = configureRun(join(dir, 'ws'), true, d);
    if (!r.ok) throw new Error(r.error.reason);
    expect(calls.n).toBe(0);
    expect(r.value.scripted).toBe(false);
    expect(r.value.model.config.model).toMatchObject({ providerId: 'scripted', modelId: 'stub', baseUrl: 'http://127.0.0.1:9/v1' });
    expect(await r.value.model.config.credentialFor(r.value.model.config.model)()).toBe('configured-key');
  });

  it('a scripted slot or child under a real entry yields no reference and no empty-key credential', async () => {
    packaged();
    write(`default_persona: orchestrator
models:
  real: { provider: openai, model_id: gpt-x, api_key: real-key }
  scripted: { provider: scripted, model_id: scripted }
large_model: real
medium_model: real
small_model: scripted
personas:
  orchestrator:
    name: Orchestrator
    model: real
  coding-agent:
    name: Coding agent
    model: scripted
`);
    const { calls, d } = scriptedClientCalls();
    const r = configureRun(join(dir, 'ws'), true, d);
    if (!r.ok) throw new Error(r.error.reason);
    expect(calls.n).toBe(0);
    expect(modelRefOf(r.value.cfg, 'scripted', false)).toBeNull();
    expect(classifierSlotsOf(r.value.cfg, false).small).toBeNull();
    expect(r.value.personas!.resolve('coding-agent')!.persona.modelRef).toBeUndefined();
    // A reference naming the provider is no entry's: the entry model's credential answers it, never an empty key.
    const warned: string[] = [];
    const f = credentialFactory(r.value.cfg, false, {}, () => ({}), async () => 'real-key', (m) => warned.push(m));
    expect(await f({ providerId: 'scripted', modelId: 'scripted', dialect: 'chat' })()).toBe('real-key');
    expect(warned).toEqual(['credential lease: no models: entry produced scripted/scripted; the entry model\'s credential is used for it']);
  });

  it('in a build with the seams, the same entry is still the scripted client\'s, with no credential (every proof\'s path)', async () => {
    write(SCRIPTED_ONLY);
    const { calls, d } = scriptedClientCalls();
    const prepared = prepareRun(join(dir, 'ws'), true, d);
    if (!prepared.ok) throw new Error(prepared.error.reason);
    expect(prepared.value.entryAuthProvider).toBeNull();
    expect(() => prepared.value.complete({})).toThrow('the scripted client was asked for');
    expect(calls.n).toBe(1);
    const loaded = loadConfiguration({ globalDir: join(dir, 'config'), workspaceRoot: join(dir, 'ws') });
    if (!loaded.ok) throw new Error('configuration');
    expect(modelRefOf(loaded.value, 'scripted', false)).toMatchObject({ providerId: 'scripted', modelId: 'scripted' });
    const f = credentialFactory(loaded.value, false, {}, () => ({}), async () => 'entry', () => {});
    expect(await f({ providerId: 'scripted', modelId: 'scripted', dialect: 'chat' })()).toBe('');
  });
});

describe('PD-CONFIG-007 (REQ-CONFIG-092 extended): the effort table a model reference carries to dispatch', () => {
  const entry = (over: Partial<ModelEntry>): ModelEntry => ({ ...readModelEntry('m', { provider: 'acme', model_id: 'm1', base_url: 'http://127.0.0.1:1/v1' }, { errors: [], warnings: [] })!, ...over });
  it('the map spells a level, off without one sends nothing, max goes as xhigh', () => {
    const t = reasoningEffortsOf(entry({ reasoning_effort_map: { off: 'none', high: 'HIGH' } }));
    expect(t).toMatchObject({ off: 'none', low: 'low', high: 'HIGH', xhigh: 'xhigh', max: 'xhigh', unset: null });
    expect(reasoningEffortsOf(entry({}))['off']).toBeNull();
  });
  it('an explicit reasoning_effort is sent for every level, unset included', () => {
    const t = reasoningEffortsOf(entry({ reasoning_effort: 'medium' }));
    for (const level of ['off', 'low', 'max', 'unset'] as const) expect(t[level]).toBe('medium');
  });
});

/**
 * PD-CONFIG-022: the run host serves every open workspace, and until 2026-12-23 it held one live state for all of them. A Settings
 * page open on one project then set the permission mode, the models and the limits another project's runs started with.
 */
describe('an open Settings page reaches the runs of its own workspace alone, and loosens none of their guards (PD-CONFIG-022)', () => {
  const project = (name: string, runtime: string): string => {
    const root = join(dir, name);
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), `models:\n  one: { provider: openai, model_id: one, api_key: k }\n  two: { provider: openai, model_id: two, api_key: k }\nlarge_model: one\nruntime: ${runtime}\n`);
    return root;
  };
  /** What a run of `root` starts with, after the pages in `published` handed their values over as main sends them. */
  const starts = async (root: string, published: readonly (readonly [string, LiveState])[]) => {
    const host = { log: () => undefined, liveStates: new Map<string, LiveState>() } as unknown as RunHost;
    for (const [workspaceRoot, state] of published) expect(await dispatch({ kind: 'config.liveState', workspaceRoot, state: state as Record<string, unknown> }, host)).toEqual({ kind: 'ack' });
    const configuration = { ...deps({}), liveState: (of: string) => host.liveStates.get(of) ?? {} };
    const run = configureRun(root, false, configuration, { launch: true, profileName: null });
    if (!run.ok) throw new Error(run.error.reason);
    // The preview is what ACP and the composer report: it has to name the mode the run gets.
    const shown = previewRun(root, configuration, { launch: true, profileName: null });
    expect(shown.ok && [shown.value.runtime.permission_mode, shown.value.runtime.allow_outside_workspace, shown.value.runtime.run_start_mode]).toEqual([run.value.runtime.permissionMode, run.value.runtime.allowOutsideWorkspace, run.value.runtime.runStartMode]);
    const { cfg } = run.value;
    return { outside: run.value.runtime.allowOutsideWorkspace, start: run.value.runtime.runStartMode, mode: run.value.runtime.permissionMode, iterations: cfg.runtime.max_iterations, large: cfg.slots.large_model, strategy: cfg.delegationStrategy, breaker: cfg.circuitBreaker.enabled };
  };

  it('a page open on another project moves nothing of a restricted one: not its mode, models, limits or strategy', async () => {
    const restricted = project('restricted', '{ permission_mode: restricted, max_iterations: 7 }');
    const other = project('other', '{ permission_mode: ask }');
    const alone = await starts(restricted, []);
    expect(alone).toMatchObject({ mode: 'restricted', iterations: 7, large: 'one' });
    const page: LiveState = { slots: { large_model: 'two' }, runtime: { permission_mode: 'autonomous', max_iterations: 40, allow_outside_workspace: true, run_start_mode: 'plan' }, delegationStrategy: 'single', circuitBreakerEnabled: false };
    expect(await starts(restricted, [[other, page]])).toEqual(alone);
    // Its own project's next run still takes what the page holds, short of what loosens a guard (REQ-CONFIG-262).
    expect(await starts(other, [[other, page]])).toEqual({ outside: false, start: 'plan', mode: 'ask', iterations: 40, large: 'two', strategy: 'single', breaker: true });
  });

  it('a page open on the restricted project itself does not widen it, saved or not', async () => {
    const root = project('restricted', '{ permission_mode: restricted }');
    for (const draft of ['ask', 'autonomous'] as const) expect((await starts(root, [[root, { runtime: { permission_mode: draft } }]])).mode).toBe('restricted');
  });

  it('access outside the workspace, the plan gate and the circuit breaker are not loosened by its own page either, and are tightened at once', async () => {
    const guarded = project('guarded', '{ permission_mode: ask, allow_outside_workspace: false, run_start_mode: plan }\ncircuit_breaker: { enabled: true }');
    const looser: LiveState = { runtime: { allow_outside_workspace: true, run_start_mode: 'auto' }, circuitBreakerEnabled: false };
    expect(await starts(guarded, [[guarded, looser]])).toMatchObject({ outside: false, start: 'plan', breaker: true });
    const open = project('open', '{ permission_mode: ask, allow_outside_workspace: true, run_start_mode: auto }\ncircuit_breaker: { enabled: false }');
    expect(await starts(open, [])).toMatchObject({ outside: true, start: 'auto', breaker: false });
    const stricter: LiveState = { runtime: { allow_outside_workspace: false, run_start_mode: 'plan' }, circuitBreakerEnabled: true };
    expect(await starts(open, [[open, stricter]])).toMatchObject({ outside: false, start: 'plan', breaker: true });
  });

  it('a stricter mode picked there and not saved binds the next run, and is what is reported', async () => {
    const root = project('ask', '{ permission_mode: ask }');
    expect((await starts(root, [[root, { runtime: { permission_mode: 'restricted' } }]])).mode).toBe('restricted');
  });
});
