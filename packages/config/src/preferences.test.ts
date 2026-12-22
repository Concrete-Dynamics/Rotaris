import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfiguration, type LoadedConfiguration } from './load.js';
import { CONFIG_ORIGINS, SLOT_STAND_INS } from '@rotaris/contracts';
import { builtInDefaults } from './defaults.js';
import { rolePreferences, slotPreferences, type SlotPreference } from './preferences.js';

const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'rotaris-preferences-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/**
 * Two registered openai-compatible endpoints serving one model id — the live run's shape: both entries have provider
 * `openai-compatible` and model id `qwen`, and `alpha` sorts (and so is inserted) first. Only `beta` suggests a slot.
 */
const TWO_ENDPOINTS = `version: 1
providers:
  openai-compatible--alpha:
    id: openai-compatible--alpha
    display_name: Alpha
    authenticated: true
    base_url: https://alpha.example/v1
    discovered_at: 2026-09-29T10:00:00.000Z
    models:
      - { id: openai-compatible--alpha/qwen, capabilities: {}, limits: {}, pricing: {}, discovered_at: 2026-09-29T10:00:00.000Z }
  openai-compatible--beta:
    id: openai-compatible--beta
    display_name: Beta
    authenticated: true
    base_url: https://beta.example/v1
    small_model: openai-compatible--beta/qwen
    discovered_at: 2026-09-29T10:00:00.000Z
    models:
      - { id: openai-compatible--beta/qwen, capabilities: {}, limits: {}, pricing: {}, discovered_at: 2026-09-29T10:00:00.000Z }
`;

function loadTwoEndpoints(agents: string): LoadedConfiguration {
  const globalDir = join(tmp(), 'config');
  const workspaceRoot = join(tmp(), 'ws');
  mkdirSync(globalDir, { recursive: true });
  mkdirSync(join(workspaceRoot, '.rotaris'), { recursive: true });
  writeFileSync(join(globalDir, 'project_settings.yaml'), TWO_ENDPOINTS);
  writeFileSync(join(workspaceRoot, '.rotaris', 'agents.yaml'), agents);
  const r = loadConfiguration({ globalDir, workspaceRoot, keepIgnored: false });
  if (!r.ok) throw new Error(`load failed: ${r.error.lines.join(' | ')}`);
  return r.value;
}

describe('the read-back unwraps a synthetic copy to the models: key it was copied from (REQ-CONFIG-253, REQ-CONFIG-255, REQ-CONFIG-094)', () => {
  it('REQ-CONFIG-253: a slot the files do not state, carrying a reasoning level, reads back as its own endpoint, not the other endpoint serving the same model id', () => {
    const c = loadTwoEndpoints('small_model_thinking: high\n');
    // The fixture really is the collision: two keys, one provider model, and the slot a synthetic copy of the second.
    expect(c.models['openai-compatible--alpha/qwen']).toMatchObject({ provider: 'openai-compatible', model_id: 'qwen' });
    expect(c.models['openai-compatible--beta/qwen']).toMatchObject({ provider: 'openai-compatible', model_id: 'qwen' });
    expect(c.slots.small_model).toBe('__startup_slot__:small_model');
    const small = slotPreferences(c).find((p) => p.slot === 'small_model')!;
    expect(small).toMatchObject({ value: 'openai-compatible--beta/qwen', thinking: 'high' });
  });

  it('REQ-CONFIG-341: a slot the snapshot supplied, whose reasoning level a file states, reads back with origin discovered', () => {
    const c = loadTwoEndpoints('small_model_thinking: high\n');
    // The snapshot supplied the slot, and the reasoning level made the loader wrap it in a synthetic copy (REQ-CONFIG-076).
    expect(c.discoveredSlots).toEqual({ small_model: 'openai-compatible--beta/qwen' });
    expect(c.slots.small_model).toBe('__startup_slot__:small_model');
    const small = slotPreferences(c).find((p) => p.slot === 'small_model')!;
    expect(small).toEqual({ slot: 'small_model', value: 'openai-compatible--beta/qwen', origin: 'discovered', thinking: 'high', thinkingOrigin: 'workspace', follows: null, afterRemoval: null });
  });

  it('REQ-CONFIG-341: a slot the snapshot did not supply, whose reasoning level a file states, stays default', () => {
    const c = loadTwoEndpoints('large_model_thinking: high\n');
    expect(c.discoveredSlots).toEqual({ small_model: 'openai-compatible--beta/qwen' });
    const large = slotPreferences(c).find((p) => p.slot === 'large_model')!;
    expect(large).toMatchObject({ origin: 'default', thinking: 'high' });
  });

  it('REQ-CONFIG-255: a role with a reasoning level on the second endpoint reads back its effective model on that endpoint', () => {
    const c = loadTwoEndpoints('personas:\n  verifier:\n    model: openai-compatible--beta/qwen\n    thinking: low\n  tester:\n    model: openai-compatible--alpha/qwen\n    thinking: high\n');
    expect(c.personas['verifier']?.model).toBe('__persona__:verifier');
    const roles = Object.fromEntries(rolePreferences(c).map((r) => [r.role, r]));
    expect(roles['verifier']).toMatchObject({ rawModel: 'openai-compatible--beta/qwen', effectiveModel: 'openai-compatible--beta/qwen', rawThinking: 'low' });
    expect(roles['tester']).toMatchObject({ rawModel: 'openai-compatible--alpha/qwen', effectiveModel: 'openai-compatible--alpha/qwen', rawThinking: 'high' });
  });

  it('REQ-CONFIG-255: a role with no reasoning level keeps its own key unchanged', () => {
    const c = loadTwoEndpoints('personas:\n  verifier:\n    model: openai-compatible--beta/qwen\n');
    const verifier = rolePreferences(c).find((r) => r.role === 'verifier')!;
    expect(verifier.effectiveModel).toBe('openai-compatible--beta/qwen');
  });
});

/**
 * Defect note `the-scope-column-names-the-built-in-origin-built-in-not-default.md`: REQ-CONFIG-341 fixes the Scope
 * column's origin vocabulary at exactly `workspace`, `global`, `discovered` and `default`, `default` marking a built-in
 * value. The read-back named that fourth member `built-in`, and Settings → Models drew the word as it arrived.
 */
describe('the origin vocabulary is the one REQ-CONFIG-341 states (REQ-CONFIG-341, REQ-CONFIG-031)', () => {
  it('REQ-CONFIG-341: the vocabulary is exactly workspace, global, discovered and default, in the layer order', () => {
    expect([...CONFIG_ORIGINS]).toEqual(['workspace', 'global', 'discovered', 'default']);
  });
  it('REQ-CONFIG-341: a slot and a role field no file and no snapshot states read back as default', () => {
    const c = loadTwoEndpoints('small_model_thinking: high\n');
    const slots = Object.fromEntries(slotPreferences(c).map((p) => [p.slot, p]));
    // `large_model` is stated by no file and the snapshot supplies only `small_model`.
    expect(slots['large_model']).toMatchObject({ origin: 'default' });
    expect(slots['small_model']).toMatchObject({ origin: 'discovered' });
    const tester = rolePreferences(c).find((r) => r.role === 'tester')!;
    expect(tester).toMatchObject({ rawModel: null, modelOrigin: 'default', rawThinking: null, thinkingOrigin: 'default', inherited: true });
    for (const p of slotPreferences(c)) expect(CONFIG_ORIGINS).toContain(p.origin);
    for (const r of rolePreferences(c)) { expect(CONFIG_ORIGINS).toContain(r.modelOrigin); expect(CONFIG_ORIGINS).toContain(r.thinkingOrigin); }
  });
});

/** A snapshot whose one provider suggests the summary slot as well as the small one. */
const SUMMARY_DISCOVERED = `version: 1
providers:
  openai-compatible--beta:
    id: openai-compatible--beta
    display_name: Beta
    authenticated: true
    base_url: https://beta.example/v1
    small_model: openai-compatible--beta/qwen
    default_summary_model: openai-compatible--beta/tiny
    discovered_at: 2026-09-29T10:00:00.000Z
    models:
      - { id: openai-compatible--beta/qwen, capabilities: {}, limits: {}, pricing: {}, discovered_at: 2026-09-29T10:00:00.000Z }
      - { id: openai-compatible--beta/tiny, capabilities: {}, limits: {}, pricing: {}, discovered_at: 2026-09-29T10:00:00.000Z }
`;

function loadLayers(layers: { workspace?: string; global?: string; snapshot?: string }): Readonly<Record<string, SlotPreference>> {
  const globalDir = join(tmp(), 'config');
  const workspaceRoot = join(tmp(), 'ws');
  mkdirSync(globalDir, { recursive: true });
  mkdirSync(join(workspaceRoot, '.rotaris'), { recursive: true });
  if (layers.snapshot !== undefined) writeFileSync(join(globalDir, 'project_settings.yaml'), layers.snapshot);
  if (layers.global !== undefined) writeFileSync(join(globalDir, 'agents.yaml'), layers.global);
  if (layers.workspace !== undefined) writeFileSync(join(workspaceRoot, '.rotaris', 'agents.yaml'), layers.workspace);
  const r = loadConfiguration({ globalDir, workspaceRoot, keepIgnored: false });
  if (!r.ok) throw new Error(`load failed: ${r.error.lines.join(' | ')}`);
  return Object.fromEntries(slotPreferences(r.value).map((p) => [p.slot, p]));
}

describe('PD-CONFIG-020: a slot says what it follows and what applies once its workspace override is removed', () => {
  it('the built-in layer agrees with the stand-in rule: Fallback and Summaries name Small, the three background slots state nothing', () => {
    const d = builtInDefaults();
    expect(d['fallback_model']).toBe(SLOT_STAND_INS.fallback_model.from);
    expect(d['default_summary_model']).toBe(SLOT_STAND_INS.default_summary_model.from);
    for (const slot of ['improvement_collector_model', 'retrospective_model', 'advisor_model'] as const) expect(d[slot]).toBeNull();
  });

  it('fallback with no layer follows small_model', () => {
    const slots = loadLayers({ workspace: 'small_model: gpt-4o\n' });
    expect(slots['fallback_model']).toMatchObject({ value: 'gpt-4o', origin: 'default', follows: 'small_model', afterRemoval: null });
    expect(slots['default_summary_model']).toMatchObject({ origin: 'default', follows: 'small_model' });
    expect(slots['improvement_collector_model']).toMatchObject({ value: null, origin: 'default', follows: 'medium_model' });
    expect(slots['retrospective_model']).toMatchObject({ value: null, origin: 'default', follows: 'medium_model' });
    expect(slots['advisor_model']).toMatchObject({ value: null, origin: 'default', follows: 'large_model' });
    // A tier follows nothing, and a slot a layer states follows nothing either.
    expect(slots['large_model']).toMatchObject({ origin: 'default', follows: null });
    expect(slots['small_model']).toMatchObject({ origin: 'workspace', follows: null });
  });

  it('a discovered summary follows nothing', () => {
    const slots = loadLayers({ snapshot: SUMMARY_DISCOVERED });
    expect(slots['default_summary_model']).toMatchObject({ value: 'openai-compatible--beta/tiny', origin: 'discovered', follows: null });
    expect(slots['fallback_model']).toMatchObject({ value: 'openai-compatible--beta/qwen', origin: 'default', follows: 'small_model' });
  });

  it('afterRemoval of a workspace override over a global one is the global value with origin global', () => {
    const slots = loadLayers({ global: 'large_model: gpt-4o-mini\n', workspace: 'large_model: gpt-4o\n' });
    expect(slots['large_model']).toMatchObject({ value: 'gpt-4o', origin: 'workspace' });
    expect(slots['large_model']!.afterRemoval).toEqual({ value: 'gpt-4o-mini', origin: 'global', follows: null, thinking: null, thinkingOrigin: 'default' });
    // Only a workspace value can be removed here.
    const global = loadLayers({ global: 'large_model: gpt-4o-mini\n' });
    expect(global['large_model']).toMatchObject({ origin: 'global', afterRemoval: null });
  });

  it('afterRemoval names the discovered value, the built-in value, or the stand-in that applies once the key is gone', () => {
    const discovered = loadLayers({ snapshot: SUMMARY_DISCOVERED, workspace: 'small_model: gpt-4o\n' });
    expect(discovered['small_model']!.afterRemoval).toEqual({ value: 'openai-compatible--beta/qwen', origin: 'discovered', follows: null, thinking: null, thinkingOrigin: 'default' });
    const builtIn = loadLayers({ workspace: 'large_model: gpt-4o-mini\nsmall_model: gpt-4o\nfallback_model: gpt-4o-mini\n' });
    expect(builtIn['large_model']!.afterRemoval).toEqual({ value: 'gpt-4o', origin: 'default', follows: null, thinking: null, thinkingOrigin: 'default' });
    expect(builtIn['fallback_model']!.afterRemoval).toEqual({ value: 'gpt-4o', origin: 'default', follows: 'small_model', thinking: null, thinkingOrigin: 'default' });
  });

  it('a removal takes the workspace reasoning key with it only where the reasoning follows afterwards (amendment 6)', () => {
    // The advisor's reasoning follows Large once nothing states the slot, so its workspace level goes with the override.
    const follows = loadLayers({ global: 'advisor_model_thinking: low\n', workspace: 'advisor_model: gpt-4o-mini\nadvisor_model_thinking: high\n' });
    expect(follows['advisor_model']).toMatchObject({ origin: 'workspace', thinking: 'high', thinkingOrigin: 'workspace' });
    expect(follows['advisor_model']!.afterRemoval).toEqual({ value: null, origin: 'default', follows: 'large_model', thinking: 'low', thinkingOrigin: 'global' });
    // Over a Global model the workspace level still applies, so it stays.
    const stays = loadLayers({ global: 'advisor_model: gpt-4o\n', workspace: 'advisor_model: gpt-4o-mini\nadvisor_model_thinking: high\n' });
    expect(stays['advisor_model']!.afterRemoval).toEqual({ value: 'gpt-4o', origin: 'global', follows: null, thinking: 'high', thinkingOrigin: 'workspace' });
    // Fallback's reasoning never follows Small, so its own level stays even when the model does.
    const fallback = loadLayers({ workspace: 'fallback_model: gpt-4o\nfallback_model_thinking: high\n' });
    expect(fallback['fallback_model']!.afterRemoval).toEqual({ value: 'gpt-4o-mini', origin: 'default', follows: 'small_model', thinking: 'high', thinkingOrigin: 'workspace' });
  });

  it('thinkingOrigin is workspace for a workspace `_thinking` key', () => {
    const slots = loadLayers({ global: 'medium_model_thinking: low\nlarge_model_thinking: low\n', workspace: 'large_model_thinking: high\n' });
    expect(slots['large_model']).toMatchObject({ thinking: 'high', thinkingOrigin: 'workspace' });
    expect(slots['medium_model']).toMatchObject({ thinking: 'low', thinkingOrigin: 'global' });
    expect(slots['small_model']).toMatchObject({ thinking: null, thinkingOrigin: 'default' });
  });
});
