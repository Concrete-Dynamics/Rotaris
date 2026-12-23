import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mergeProfileInstructions } from './instructions.js';
import { overlayLiveState } from './tiers.js';
import { mergeLayers } from './merge.js';
import { loadConfiguration } from './load.js';
import { launchConfigurationSnapshot } from './launch-snapshot.js';
import { parseRunProfileRecord, runProfileRecord } from './profile-record.js';
import { parseProfileCatalog, parseRunProfile, removeRunProfile, selectRunProfile } from './run-profiles.js';

const make = (name: string, model: string, tool: string) => ({
  id: name, name, revision: 1, instructions: 'Work in ' + name,
  agents: { large_model: model, personas: { writer: { model, tools: [tool], system_prompt: name } } },
});
const first = make('First', 'alpha', 'read_file');
const second = make('Second', 'beta', 'glob');
const catalog = parseProfileCatalog(JSON.stringify({ version: 1, profiles: [first, second], defaultId: first.id, workspaces: { project: second.id } }));

describe('PD-CONFIG-020 run profiles', () => {
  it('distinguishes inheritance and Standard across deletion and restart', () => {
    expect(selectRunProfile(catalog, 'other')).toEqual(first);
    expect(selectRunProfile(catalog, 'project')).toEqual(second);
    expect(selectRunProfile(catalog, 'project', first.name)).toEqual(first);
    expect(selectRunProfile(catalog, 'project', null)).toBeNull();
    expect(() => selectRunProfile(catalog, 'project', 'missing')).toThrow('Unknown');
    const next = parseProfileCatalog(JSON.stringify(removeRunProfile(catalog, second.id)));
    expect(selectRunProfile(next, 'project/')).toBeNull();
    expect(() => parseProfileCatalog(JSON.stringify({ ...catalog, workspaces: { project: null, 'project/': first.id } }))).toThrow('Duplicate workspace');
    expect(selectRunProfile(next, 'other')).toEqual(first);
  });

  it.each([{ hooks: {} }, { models: {} }, { display: {} }, { mcp_servers: {} },
    { personas: { writer: { system_prompt_file: '/outside' } } },
    { personas: { writer: { token: 'example' } } },
    { personas: { writer: { system_prompt: 'password=example' } } },
    JSON.parse('{"personas":{"__proto__":{"tools":[]}}}'),
  ])('refuses non-portable or unsafe settings %#', (agents) => {
    expect(() => parseRunProfile({ ...first, agents })).toThrow();
  });

  it('attributes only surviving fields, including equal writes and null clears', () => {
    const sources = new Map<string, string>();
    mergeLayers([
      { source: 'base', value: { personas: { 'role.a': { name: 'A', tools: ['glob'], tool_restrictions: { old: [] } } } } },
      { source: 'profile', value: { personas: { 'role.a': { tools: ['glob'], tool_restrictions: { next: [] }, system_prompt: null } } } },
    ], undefined, sources);
    const origin = (...path: string[]) => sources.get(JSON.stringify(['personas', 'role.a', ...path]));
    expect(origin('name')).toBe('base');
    expect(origin('tools')).toBe('profile');
    expect(origin('system_prompt')).toBe('profile');
    expect(origin('tool_restrictions', 'old')).toBeUndefined();
    expect(origin('tool_restrictions', 'next')).toBe('profile');
  });

  it('overlays workspace fields, inherits siblings and freezes the launch record', () => {
    const root = mkdtempSync(join(tmpdir(), 'profiles-'));
    try {
      const opts = { globalDir: root, workspaceRoot: join(root, 'project'), keepIgnored: false, env: {} };
      mkdirSync(join(opts.workspaceRoot, '.rotaris'), { recursive: true });
      writeFileSync(join(root, 'agents.yaml'), 'large_model: global\npersonas:\n  writer: {name: Author, model: base}\n');
      writeFileSync(join(opts.workspaceRoot, '.rotaris', 'agents.yaml'), 'large_model: workspace\n');
      const base = loadConfiguration(opts);
      expect(loadConfiguration({ ...opts, profile: null })).toEqual(base);
      if (!base.ok) throw new Error(base.error.message);
      expect(base.value.slots.large_model).toBe('workspace');
      expect(launchConfigurationSnapshot(base.value, {})).not.toHaveProperty('profile');
      for (const profile of [first, second]) {
        const result = loadConfiguration({ ...opts, profile });
        if (!result.ok) throw new Error(result.error.message);
        expect(result.value.slots.large_model).toBe(profile.agents.large_model);
        expect(result.value.personas['writer']).toMatchObject({ name: 'Author', ...profile.agents.personas.writer });
        const live = overlayLiveState(result.value, { slots: { large_model: 'workspace', small_model: 'live' }, entryRole: 'writer', sessionModel: 'explicit' });
        if (!live.ok) throw new Error(live.error.message);
        expect(live.value.slots.large_model).toBe(profile.agents.large_model);
        expect(live.value.profileOrigins?.[JSON.stringify(['small_model'])]).toBe('live settings');
        expect(live.value.personas['writer']?.model).toBe('explicit');
        expect(live.value.profileOrigins?.[JSON.stringify(['personas', 'writer', 'model'])]).toBe('run override');
        let saved = 'workspace text';
        const files = [{ id: 'one', name: 'one', source: 'workspace', path: '/instructions' }];
        const ports = { readFile: () => saved };
        const merged = mergeProfileInstructions(files, ports, () => {}, live.value.profile?.instructions);
        const snapshot = launchConfigurationSnapshot(live.value, {}, merged);
        saved = 'changed';
        expect(snapshot['resolved_instructions']).toBe('<!-- source: /instructions -->\nworkspace text\n\n<!-- source: profile:instructions -->\n' + profile.instructions);
        expect(snapshot['instructions']).toEqual(live.value.instructions);
        expect(mergeProfileInstructions(files, ports, () => {}, profile.instructions, { total: 45 })).not.toContain(profile.instructions);
        expect(snapshot['profile']).toEqual({ name: profile.name, id: profile.id, revision: 1, instructions: profile.instructions });
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

it('PD-CONFIG-020 an imported profile cannot relax a restricted workspace role', () => {
  const root = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    mkdirSync(join(root, '.rotaris'));
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), 'personas:\n  writer: { name: Writer, model: base, permission_mode: restricted, read_only: true }\n');
    const limited = loadConfiguration({ globalDir: join(root, 'user'), workspaceRoot: root, profile: { ...first, agents: { runtime: { permission_mode: 'restricted' }, rotaris: { delegation_strategy: 'single' } } } });
    if (!limited.ok) throw new Error(limited.error.message);
    expect(overlayLiveState(limited.value, { runtime: { permission_mode: 'autonomous' }, delegationStrategy: 'swarm' })).toMatchObject({ ok: true, value: { runtime: { permission_mode: 'restricted' }, delegationStrategy: 'single' } });
    expect(loadConfiguration({ globalDir: join(root, 'user'), workspaceRoot: root, profile: { ...first, agents: { runtime: { permission_mode: 'autonomous' } } } })).toMatchObject({ ok: false });
    for (const writer of [{ permission_mode: 'autonomous' }, { permission_mode: null }, { read_only: false }, { can_publish_artifacts: true }]) {
      const result = loadConfiguration({ globalDir: join(root, 'user'), workspaceRoot: root, profile: { ...first, agents: { personas: { writer } } } });
      expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('cannot relax') } });
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('PD-CONFIG-020 retains profile MCP assignments until the files empty the grant, which takes the server', () => {
  const root = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    const opts = { globalDir: root, workspaceRoot: join(root, 'project'), env: {} };
    const personas = { gatekeeper: { mcp_servers: ['docs'] }, tester: { mcp_tools: { code_intelligence: ['lookup'] } } };
    const file = join(root, 'agents.yaml');
    const base = 'mcp_servers:\n  docs: { type: http, url: "https://docs.example/mcp", enabled: true }\n';
    writeFileSync(file, base);
    const start = loadConfiguration({ ...opts, profile: { ...first, agents: { personas } } });
    if (!start.ok) throw new Error(start.error.message);
    const live = overlayLiveState(start.value, {});
    if (!live.ok) throw new Error(live.error.message);
    const savedProfile = parseRunProfileRecord(runProfileRecord(live.value, {}, '')!.record);
    const resume = () => loadConfiguration({ ...opts, savedProfile });
    const restored = resume();
    if (!restored.ok) throw new Error(restored.error.message);
    expect(restored.value.personas['gatekeeper']?.mcp_servers).toEqual(['docs']);
    expect(restored.value.personas['tester']?.mcp_tools).toEqual({ code_intelligence: ['lookup'] });
    writeFileSync(file, base + 'personas:\n  tester: { mcp_tools: { code_intelligence: [] } }\n');
    const emptied = resume();
    if (!emptied.ok) throw new Error(emptied.error.message);
    expect(emptied.value.personas['tester']?.mcp_servers).not.toContain('code_intelligence');
    expect(emptied.value.personas['tester']?.mcp_tools ?? {}).not.toHaveProperty('code_intelligence');
    expect(emptied.value.profileWithdrawals?.join()).toMatch(/tester.*code_intelligence/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('PD-CONFIG-020 equal live settings preserve persisted sources', () => {
  const root = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    writeFileSync(join(root, 'agents.yaml'), 'small_model: alpha\nsmall_model_thinking: high\nruntime: { max_depth: 4 }\npersonas:\n  writer: { name: Writer, model: alpha }\n');
    const start = loadConfiguration({ globalDir: root, workspaceRoot: root, profile: { ...first, agents: {} } });
    if (!start.ok) throw new Error(start.error.message);
    const live = overlayLiveState(start.value, { slots: { small_model: 'alpha' }, slotThinking: { small_model: 'high' }, runtime: { max_depth: 4 } });
    if (!live.ok) throw new Error(live.error.message);
    expect(live.value.profileOrigins).toEqual(start.value.profileOrigins);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

/** One workspace file and one profile, loaded as a launch loads them. */
function loadWith(yaml: string, agents: Record<string, unknown>): ReturnType<typeof loadConfiguration> {
  const root = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    mkdirSync(join(root, '.rotaris'));
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), yaml);
    return loadConfiguration({ globalDir: join(root, 'user'), workspaceRoot: root, env: {}, keepIgnored: false, profile: { ...first, agents } });
  } finally { rmSync(root, { recursive: true, force: true }); }
}

it('PD-CONFIG-020 stating a flag the files leave unset is no relaxation, except for the built-in coordinator', () => {
  const unset = 'personas:\n  tester: { purpose: Tests }\n';
  expect(loadWith(unset, { personas: { tester: { read_only: false, coordinator_only: false } } })).toMatchObject({ ok: true, value: { personas: { tester: { read_only: false } } } });
  for (const flag of ['read_only', 'coordinator_only']) {
    for (const value of [false, null]) expect(loadWith(`personas:\n  tester: { ${flag}: true }\n`, { personas: { tester: { [flag]: value } } })).toMatchObject({ ok: false, error: { message: expect.stringContaining('cannot relax') } });
  }
  // `orchestrator` coordinates without a file saying so (REQ-ORCH-029), so clearing that is a relaxation there.
  expect(loadWith('', { personas: { orchestrator: { coordinator_only: false } } })).toMatchObject({ ok: false });
  expect(loadWith('personas:\n  orchestrator: { coordinator_only: false }\n', { personas: { orchestrator: { coordinator_only: false } } })).toMatchObject({ ok: true });
});

it('PD-CONFIG-020 a profile\'s MCP servers replace the role\'s as any other list does, the grants on the others with them', () => {
  const docs = 'mcp_servers:\n  docs: { type: http, url: "https://docs.example/mcp", enabled: true }\n';
  // `coding-agent` carries `code_intelligence` with a grant from the built-in table.
  for (const servers of [['docs'], [], ['docs', 'code_intelligence']]) {
    const r = loadWith(docs, { personas: { 'coding-agent': { mcp_servers: servers } } });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value.personas['coding-agent']?.mcp_servers).toEqual(servers);
    expect(Object.keys(r.value.personas['coding-agent']?.mcp_tools ?? {})).toEqual(servers.filter((s) => s === 'code_intelligence'));
    expect(r.value.referential.join()).not.toContain('grants MCP tools');
    expect(Object.keys(r.value.profileOrigins ?? {}).filter((path) => path.startsWith('["personas","coding-agent","mcp_tools"')).length).toBe(servers.includes('code_intelligence') ? 1 : 0);
  }
  // A grant the profile itself states for a server it leaves out is its own mistake, and still said.
  const own = loadWith(docs, { personas: { 'coding-agent': { mcp_servers: ['docs'], mcp_tools: { code_intelligence: ['lookup'] } } } });
  expect(own.ok && own.value.referential.join()).toContain('grants MCP tools');
});

it('PD-CONFIG-020 a slot reasoning of null states the provider\'s default over an inherited strength', () => {
  const inherited = 'large_model_thinking: high\nsmall_model_thinking: low\n';
  const r = loadWith(inherited, { large_model_thinking: null });
  if (!r.ok) throw new Error(r.error.message);
  expect(r.value.slotThinking).toMatchObject({ large_model: null, small_model: 'low' });
  expect(r.value.profileOrigins?.[JSON.stringify(['large_model_thinking'])]).toBe('run-profiles.json');
  expect(() => parseRunProfile({ ...first, agents: { large_model_thinking: '' } })).toThrow('Invalid profile reasoning');
});

it('PD-CONFIG-020 a profile\'s instructions keep their room, and an oversized context file is what gets cut', () => {
  const files = [{ id: 'one', name: 'one', source: 'workspace', path: '/large' }];
  const warnings: string[] = [];
  const merged = mergeProfileInstructions(files, { readFile: () => Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n') }, (m) => warnings.push(m), 'Work in small steps', { total: 400 });
  expect(merged).toMatch(/^<!-- source: \/large -->\nline 0\n/);
  expect(merged.endsWith('<!-- source: profile:instructions -->\nWork in small steps')).toBe(true);
  expect(Buffer.byteLength(merged, 'utf8')).toBeLessThanOrEqual(400);
  expect(warnings.join()).toContain('/large was cut back');
});
