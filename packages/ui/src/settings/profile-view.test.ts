import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { ModelsSettings, PersonasSettings, type ConfigSettingsProps } from './ConfigSettings.js';
import { applyChange, applyProfileSlot, effectiveSlot, pendingFrom, slotModelPick, type PendingSettings } from './config-state.js';
import { modelsSnapshot, PROVIDER_ROWS, providersProps } from './models-page.test-support.js';
import { ProfileNote, type ProfileDraft } from './ProfileEditor.js';
import { asConfigured, profileStates, underProfile, unsetInProfile } from './profile-view.js';
import { setupAttention } from './Setup.js';

/**
 * PD-CONFIG-021 clauses 2 and 3 on the pages PD-CONFIG-020, PD-CONFIG-002 revision 2 and PD-CONFIG-011 revision 2 draw: with a
 * profile as the target, what a slot follows, the tier a persona stands under and who needs a provider are the profile's.
 * The fixture is `models-page.test-support.ts`: Large `opus`, Medium `env-model`, Small `ds41`, Fallback following Small.
 */
type Agents = Record<string, unknown>;
const portable = (agents: Agents, more: Agents = {}): string => JSON.stringify({ version: 1, name: 'Night', agents, ...more });
const withProfile = (saved: string, over: Partial<ConfigSnapshot> = {}, activeDefault: string | null = null): ConfigSnapshot => modelsSnapshot({
  models: ['opus', 'gpt-g', 'env-model', 'ds41', 'discovered-x', 'r1', 'tiny', 'deep'],
  modelProviders: { opus: 'claude-code', 'gpt-g': 'codex', 'env-model': null, ds41: 'openai-compatible--ds41', 'discovered-x': 'codex', r1: 'gone', tiny: 'aaa', deep: 'deepseek' },
  runProfiles: { entries: [{ name: 'Night', revision: 1, portable: saved, stamp: 's' }], stamp: 'all', names: ['Night'], activeDefault, global: activeDefault },
  ...over,
});
const outcome = async () => ({ ok: true as const });
const props = (snapshot: ConfigSnapshot, draft: ProfileDraft | null, pending: PendingSettings = pendingFrom(snapshot)): ConfigSettingsProps => ({
  snapshot, pending, dirty: false, loading: false, error: null, serviceAvailable: true, providers: providersProps(PROVIDER_ROWS), onChange: () => undefined, onSave: outcome, onDiscard: () => undefined, onSetField: outcome,
  saveProfile: async () => null, profileDraft: [draft, () => undefined],
});
const editing = (agents: Agents): ProfileDraft => ({ original: 'Night', stamp: 's', text: portable(agents) });
const uploadCompressor = (s: ConfigSnapshot): ConfigSnapshot => ({ ...s, compressorModel: 'large_model' });
const models = (p: ConfigSettingsProps): string => renderToStaticMarkup(createElement(ModelsSettings, p));
const personas = (p: ConfigSettingsProps): string => renderToStaticMarkup(createElement(PersonasSettings, p));
const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const slotRow = (html: string, slot: string): string => new RegExp(`<tr data-slot="${slot}"[\\s\\S]*?</tr>`).exec(html)?.[0] ?? '';
const personaRow = (html: string, id: string): string => new RegExp(`<tr data-persona="${id}"[\\s\\S]*?</tr>`).exec(html)?.[0] ?? '';
const providerRow = (html: string, id: string): string => new RegExp(`<tr data-provider="${id}"[\\s\\S]*?</tr>`).exec(html)?.[0] ?? '';
const groupOf = (html: string, id: string): string => text(/<th scope="rowgroup"[^>]*>([\s\S]*?)<\/th>/.exec([...html.matchAll(/<tbody>[\s\S]*?<\/tbody>/g)].map((m) => m[0]).find((b) => b.includes(`data-persona="${id}"`)) ?? '')?.[1] ?? '');

describe('Settings › Models with a run profile as the target (PD-CONFIG-021 clause 3)', () => {
  it('a slot that follows a stand-in the profile states shows the profile\'s model, and one the profile states follows none', () => {
    const snapshot = withProfile(portable({}));
    const html = models(props(snapshot, editing({ small_model: 'r1', advisor_model: 'deep' })));
    expect(text(slotRow(html, 'small_model'))).toMatch(/Set by this profile Remove from profile/);
    expect(text(slotRow(html, 'fallback_model'))).toMatch(/r1.*Inherited from Small/);
    expect(slotRow(html, 'advisor_model')).toContain('data-origin="profile"');
    expect(slotRow(html, 'advisor_model')).not.toContain('Inherited from Large');
    // The unsaved edits of the settings beneath are the ones the profile stands on.
    const pending = applyChange(pendingFrom(snapshot), { kind: 'slot', slot: 'small_model', value: 'tiny' });
    expect(effectiveSlot('fallback_model', underProfile(snapshot, pending, {}).snapshot, underProfile(snapshot, pending, {}).pending)).toMatchObject({ model: 'tiny', follows: 'small_model' });
  });

  it('names where an inherited value comes from and offers no removal of a workspace override', () => {
    const html = models(props(withProfile(portable({})), editing({})));
    expect(text(slotRow(html, 'large_model'))).toMatch(/Workspace override/);
    expect(html).not.toContain('Remove override');
    expect(models(props(withProfile(portable({})), null))).toContain('Remove override: large_model');
  });

  it('counts the personas that follow a tier under the profile, those only it defines included', () => {
    const html = models(props(withProfile(portable({})), editing({ personas: { tester: { model: 'large_model' }, scout: { model: 'medium_model' } } })));
    expect(text(slotRow(html, 'large_model'))).toContain('Used by 3 personas');
    expect(text(slotRow(html, 'medium_model'))).toContain('Used by 1 persona');
  });

  it('says who needs a provider under the profile, and names the other targets that use one it does not', () => {
    const agents = { large_model: 'deep', personas: { architect: { model: 'large_model' } } };
    const edited = models(props(withProfile(portable(agents)), editing(agents)));
    expect(text(providerRow(edited, 'deepseek'))).toMatch(/Not signed in.*Required for Orchestrator orchestrator · Large, Advisor/);
    // Only Standard still signs in to Claude Code, and that is said rather than "No model uses these".
    expect(text(providerRow(edited, 'claude-code'))).toMatch(/Not signed in.*Standard settings/);
    const standard = models(props(withProfile(portable(agents)), null));
    expect(text(providerRow(standard, 'claude-code'))).toContain('Required for Orchestrator');
    expect(text(providerRow(standard, 'deepseek'))).toMatch(/Not signed in.*Run profile Night/);
    expect(text(standard)).not.toContain('Standard settings Paste');
  });

  it('answers a sign-in reference at the row of a provider only a profile uses (PD-CONFIG-020 clause 5)', () => {
    const message = 'models.deep: auth_provider \'deepseek\' names no authenticated provider';
    const over = { referential: [message], signInReferences: { [message]: 'deepseek' } };
    expect(models(props(withProfile(portable({ large_model: 'deep' }), over), null))).not.toContain('Unresolved references');
    expect(models(props(withProfile(portable({}), over), null))).toContain('Unresolved references');
  });

  it('can hold a slot on the very model it inherits, so a later change beneath does not move it', () => {
    const agents: Agents = {};
    applyProfileSlot(agents, slotModelPick('large_model', 'opus', 'opus', null, ['high'], null));
    expect(agents).toEqual({ large_model: 'opus' });
    const row = slotRow(models(props(withProfile(portable({})), editing(agents))), 'large_model');
    expect(row).toContain('data-origin="profile"');
  });

  it('a slot naming another one takes that one\'s model, and a circle names none', () => {
    const snapshot = withProfile(portable({}));
    const read = (agents: Agents, slot: 'fallback_model' | 'large_model') => { const v = underProfile(snapshot, pendingFrom(snapshot), agents); return effectiveSlot(slot, v.snapshot, v.pending).model; };
    expect(read({ fallback_model: 'large_model', large_model: 'deep' }, 'fallback_model')).toBe('deep');
    expect(read({ large_model: 'medium_model', medium_model: 'large_model' }, 'large_model')).toBeNull();
  });
});

describe('Settings › Personas with a run profile as the target (PD-CONFIG-021 clause 3)', () => {
  it('keeps a persona where the saved profile has it, says where the draft moves it, and offers the way back', () => {
    const snapshot = withProfile(portable({}));
    const drafted = personas(props(snapshot, editing({ personas: { tester: { model: 'large_model', thinking: 'high' } } })));
    expect(groupOf(drafted, 'tester')).toMatch(/^Medium env-model/);
    expect(text(personaRow(drafted, 'tester'))).toMatch(/Set by this profile Remove from profile Not saved · Moves to Large after Save/);
    expect(personaRow(drafted, 'tester')).toContain('aria-label="Remove from profile: reasoning of tester"');
    const agents = { large_model: 'deep', personas: { tester: { model: 'large_model' } } };
    const saved = personas(props(withProfile(portable(agents)), editing(agents)));
    expect(groupOf(saved, 'tester')).toMatch(/^Large deep 3 personas/);
    expect(personaRow(saved, 'tester')).not.toContain('Not saved');
  });

  it('shows a persona only the draft JSON defines at once, without waiting for Save', () => {
    const row = personaRow(personas(props(withProfile(portable({})), editing({ personas: { scout: { model: 'large_model' } } }))), 'scout');
    expect(row).not.toBe('');
    expect(text(row)).toContain('As configured');
    expect(row).toContain('data-origin="profile"');
  });

  it('shows the configured value and its origin where the profile says nothing, with no Unset or Remove override', () => {
    const row = personaRow(personas(props(withProfile(portable({})), editing({}))), 'architect');
    expect(text(row)).toMatch(/opus.*Workspace override/);
    expect(row).toContain('As configured (opus)');
    expect(row).not.toContain('Remove override');
  });
});

describe('the pages a default profile states values of (PD-CONFIG-021 clause 2)', () => {
  const agents = { runtime: { permission_mode: 'autonomous' }, rotaris: { delegation_strategy: 'swarm' }, personas: { tester: { system_prompt: 'Test.', read_only: true } } };
  it('names the profile and what it sets, on the pages concerned alone', () => {
    const snapshot = withProfile(portable(agents, { instructions: 'Small steps.' }), {}, 'Night');
    expect(profileStates(snapshot, 'permissions')).toEqual({ name: 'Night', states: ['the permission mode (autonomous)', 'the permissions of Tester'] });
    expect(profileStates(snapshot, 'instructions')?.states).toEqual(['shared instructions, given after the instruction files', 'the role prompt of Tester']);
    expect(profileStates(snapshot, 'delegation')?.states).toEqual(['the delegation strategy (swarm)']);
    expect(profileStates(snapshot, 'mcp')).toBeNull();
    expect(text(renderToStaticMarkup(createElement(ProfileNote, { snapshot, page: 'permissions' })))).toMatch(/^Runs here start on the run profile Night\. It sets the permission mode \(autonomous\); the permissions of Tester, whatever this page says\./);
    expect(models(props(snapshot, null))).toContain('Runs here start on the run profile Night.');
  });
  it('says nothing while runs start on Standard', () => {
    const snapshot = withProfile(portable(agents));
    expect(renderToStaticMarkup(createElement(ProfileNote, { snapshot, page: 'permissions' }))).toBe('');
    expect(models(props(snapshot, null))).not.toContain('Runs here start on');
  });
  it('Setup names a catalog that cannot be read, since runs that name no profile wait for it', () => {
    const attention = (over: Partial<ConfigSnapshot>) => setupAttention({ config: props(modelsSnapshot(over), null), storeHeld: null, providerSignedIn: true });
    expect(attention({ profileError: 'broken' })).toMatchObject([{ id: 'run-profiles', kind: 'blocks', page: 'models' }]);
    expect(attention({})).toEqual([]);
  });
});

it('PD-CONFIG-021: names an inherited provider default without a clipped parenthetical', () => {
  expect(asConfigured('provider_default')).toBe('As configured');
  expect(asConfigured('high')).toBe('As configured (High)');
});

describe('PD-CONFIG-021: what a profile leaves to the configuration', () => {
  it('names unset roles, slots and the circuit-breaker models with the model a run under it takes', () => {
    const snapshot = uploadCompressor(withProfile(portable({})));
    const view = unsetInProfile(snapshot, pendingFrom(snapshot), { small_model: 'r1', large_model: 'deep', personas: { tester: { model: 'large_model' } } });
    expect(view.slots.map((s) => [s.id, s.model])).toEqual([
      ['default_summary_model', 'discovered-x'], ['improvement_collector_model', 'env-model'], ['retrospective_model', 'r1'],
      ['advisor_model', 'deep'], ['medium_model', 'env-model'], ['fallback_model', 'r1'],
    ]);
    expect(view.roles.find((r) => r.id === 'orchestrator')?.model).toBe('deep');
    expect(view.roles.some((r) => r.id === 'tester')).toBe(false);
    expect(view.breaker).toEqual([
      { id: 'circuit_breaker_model', name: 'Circuit breaker', model: 'r1' },
      { id: 'compressor_model', name: 'Compressor', model: 'deep' },
    ]);
    const html = renderToStaticMarkup(createElement(ModelsSettings, props(snapshot, editing({ small_model: 'r1', large_model: 'deep', personas: { tester: { model: 'large_model' } } }))));
    expect(html).toContain('data-profile-unset');
    expect(text(html)).toContain('Model slots · Summaries: discovered-x · Improvement analysis: env-model');
    expect(text(html)).toContain('Circuit breaker: r1 · Compressor: deep');
  });
});
