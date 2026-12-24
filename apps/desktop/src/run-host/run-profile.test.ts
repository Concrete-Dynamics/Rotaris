import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asSessionId, FakeClock, mintMachineId } from '@rotaris/kernel';
import type { LiveState } from '@rotaris/config';
import { Sessions } from '@rotaris/engine';
import { answer, DefaultAgentBackend, ScriptedModelClient } from '@rotaris/model';
import { forgetSpelling, migrateStore, openStore, StoreDal } from '@rotaris/store';
import type { ConfigSnapshot, MoneyStop, RunOverrides, SessionSnapshot } from '@rotaris/contracts';
import { prepareRun, previewRun, type ConfiguredRun, type ConfigureDeps } from './configuration.js';
import { launchSession, leaseForContinuation, type LaunchRequest } from './launch.js';

/** PD-CONFIG-021: a profiled session from its launch to a later run, over the production configuration, launch and store. */
describe('PD-CONFIG-021 — a run profile across a session', () => {
  let dir: string;
  let dal: StoreDal;
  let sessions: Sessions;
  let configuration: ConfigureDeps;
  let live: LiveState;
  let holdPreflight: Promise<void>;
  let published: SessionSnapshot | null;
  const started = new Map<string, ConfiguredRun>();

  const MODELS = `models:
  paid: { provider: openai-compatible, model_id: paid, base_url: "https://paid.example/v1" }
  local: { provider: openai-compatible, model_id: local, base_url: "https://local.example/v1" }
small_model: paid
medium_model: paid
large_model: paid
default_summary_model: paid
`;
  const workspace = (personas = '', extra = ''): void => {
    writeFileSync(join(dir, '.rotaris', 'agents.yaml'), `default_persona: coding-agent\n${MODELS}${extra}${personas === '' ? '' : `personas:\n${personas}`}`);
  };
  const catalog = (agents: Record<string, unknown>, instructions?: string): void => {
    writeFileSync(join(configuration.globalDir, 'run-profiles.json'), JSON.stringify({ version: 1, defaultId: 'p', workspaces: {}, profiles: [{ id: 'p', name: 'Local', revision: 1, agents, ...(instructions === undefined ? {} : { instructions }) }] }));
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rotaris-profile-'));
    mkdirSync(join(dir, '.rotaris'));
    mkdirSync(join(dir, 'global'));
    const db = openStore(join(dir, 'workspace.db'));
    migrateStore(db);
    dal = new StoreDal(db);
    const clocks = new FakeClock();
    live = {};
    published = null;
    started.clear();
    holdPreflight = Promise.resolve();
    configuration = { clocks, globalDir: join(dir, 'global'), env: {}, scriptedClient: () => { throw new Error('unexpected scripted configuration'); }, onRequest: () => {}, log: () => {}, liveState: () => live, bearers: () => ({}) };
    sessions = new Sessions({
      clocks, pid: 500, host: mintMachineId('0000000000000000000000000000000b'), retentionCap: 20_000, warn: () => {}, mintSessionId: () => 'unused', model: null, attended: () => false,
      configure: () => { throw new Error('a prepared launch reloaded configuration'); },
      preflight: async () => {
        await holdPreflight;
        return { intent: { category: 'moderate_feature', confidence: null, reason: 'scripted', fallback: true, carried_over: false }, grant: 'none', route: 'work', resolvedPlaybooks: {}, playbookFor: () => '', budgetCell: null, warnings: [] };
      },
      publisher: { increment: () => {}, snapshot: (s) => { published = s; } }, sessionFilesDir: (_store, id) => join(dir, 'sessions', id),
    });
    workspace();
  });
  afterEach(async () => {
    await Promise.all([...started.keys()].map((id) => sessions.running(asSessionId(id))).filter((run) => run !== null));
    dal.db.close();
    forgetSpelling(dir);
    rmSync(dir, { recursive: true, force: true });
  });

  const launch = async (id: string, moneyStop?: MoneyStop, instructionsFor?: (text: string | undefined) => string, chosen: Partial<LaunchRequest> = {}): Promise<ConfiguredRun> => {
    const req: LaunchRequest = { kind: 'session.start', workspaceId: dir, sessionId: id, prompt: 'answer', ...(moneyStop === undefined ? {} : { moneyStop }), ...chosen };
    const reply = await launchSession(req, {
      workspaceRoot: dir, attended: true, configuration, leaseCredentials: async () => ({}), ...(instructionsFor === undefined ? {} : { instructionsFor }),
      start: (setup) => {
        started.set(id, setup);
        return sessions.start(dal, dir, req.prompt, { sessionId: id, setup: { ...setup, model: { ...setup.model, backend: new DefaultAgentBackend(new ScriptedModelClient([answer('done')])) } } });
      },
    });
    if (reply.kind === 'refused') throw new Error(`${reply.headline}: ${reply.detail}`);
    return started.get(id)!;
  };
  /** What the run host does at the session's next prompt: its row says what it was started with, and that is restored. */
  const later = (id: string, moneyStop?: MoneyStop) => prepareRun(dir, true, configuration, undefined, { runProfile: dal.getRunProfile(asSessionId(id)), ...(moneyStop === undefined ? {} : { moneyStop }) });
  const resumed = (id: string, moneyStop?: MoneyStop): ConfiguredRun => {
    const r = later(id, moneyStop);
    if (!r.ok) throw new Error(r.error.reason);
    return r.value.complete({});
  };
  const entryModel = (run: ConfiguredRun): string => run.model.config.model.modelId;

  describe('H1 — the choice is durable from the session\'s first moment', () => {
    it.each(['stopped', 'crashed'] as const)('a session %s during the classification keeps its profile', async (end) => {
      catalog({ personas: { 'coding-agent': { model: 'local' } } });
      let release!: () => void;
      holdPreflight = new Promise<void>((done) => { release = done; });
      const run = await launch('early');
      expect(entryModel(run)).toBe('local');
      // The classification is still under way: no launch audit exists, and nothing after this moment is needed.
      expect(dal.getLaunchAudit(asSessionId('early'))).toBeUndefined();
      if (end === 'stopped') sessions.stopActiveIn(dir);
      const again = resumed('early');
      expect(again.cfg.profile?.name).toBe('Local');
      expect(entryModel(again)).toBe('local');
      release();
      await sessions.running(asSessionId('early'));
      if (end === 'stopped') expect(dal.getLaunchAudit(asSessionId('early'))).toBeUndefined();
      expect(entryModel(resumed('early'))).toBe('local');
    });

    it.each([['missing', null], ['unreadable', '{'], ['of another version', '{"version":9}'], ['cut', '{"version":1,"profile":{"id":"p","name":"Local","revision":1}}']])('a session whose record is %s is refused, never continued on Standard', async (_what, record) => {
      catalog({ personas: { 'coding-agent': { model: 'local' } } });
      await launch('damaged');
      await sessions.running(asSessionId('damaged'));
      if (record === null) dal.db.prepare('DELETE FROM session_profiles').run();
      else dal.db.prepare('UPDATE session_profiles SET payload = ?').run(record);
      expect(later('damaged')).toMatchObject({ ok: false, error: { reason: expect.stringContaining('“Local”') } });
      const lease = await leaseForContinuation(dir, { workspaceRoot: dir, attended: true, configuration, leaseCredentials: async () => ({}) }, { runProfile: dal.getRunProfile(asSessionId('damaged')) });
      expect(lease).toMatchObject({ kind: 'refused', reply: { code: 'session.configuration' } });
    });

    it('a Standard session records no profile, and a later default does not reach it', async () => {
      await launch('plain');
      await sessions.running(asSessionId('plain'));
      expect(dal.getRunProfile(asSessionId('plain'))).toBeNull();
      catalog({ personas: { 'coding-agent': { model: 'local' } } });
      expect(resumed('plain').cfg.profile).toBeUndefined();
      expect(entryModel(resumed('plain'))).toBe('paid');
    });
  });

  describe('H2 and M2 — a resume keeps what the profile assigned, and only a withdrawal narrows it', () => {
    const LIMITED = '  coding-agent: { tools: [read_file], delegates_to: [tester] }\n';
    const start = async (agents: Record<string, unknown>, personas = LIMITED): Promise<void> => {
      workspace(personas);
      catalog(agents);
      await launch('s');
      await sessions.running(asSessionId('s'));
    };
    const role = (name = 'coding-agent') => resumed('s').cfg.personas[name]!;

    it.each([
      { field: 'tools', value: ['read_file', 'write_file'] },
      { field: 'tools', value: ['glob'] },
      { field: 'delegates_to', value: ['tester', 'verifier'] },
      { field: 'delegates_to', value: ['verifier'] },
    ])('$field $value over a stated list stays whole while the files stand', async ({ field, value }) => {
      await start({ personas: { 'coding-agent': { [field]: value } } });
      expect(started.get('s')!.cfg.personas['coding-agent']).toMatchObject({ [field]: value });
      expect(role()).toMatchObject({ [field]: value });
      workspace('  coding-agent: { tools: [read_file, glob, write_file], delegates_to: [tester, verifier, architect] }\n');
      expect(role()).toMatchObject({ [field]: value });
    });

    it('a tool the files take away goes, is said, and refuses once nothing is left', async () => {
      await start({ personas: { 'coding-agent': { tools: ['read_file', 'glob'] } } }, '  coding-agent: { tools: [read_file, write_file] }\n');
      workspace('  coding-agent: { tools: [write_file] }\n');
      expect(role().tools).toEqual(['glob']);
      expect(resumed('s').warnings?.join('\n')).toMatch(/tools withdrawn from coding-agent.*read_file/);
      await sessions.running(asSessionId('s'));
      catalog({ personas: { 'coding-agent': { tools: ['write_file'] } } });
      await launch('t');
      await sessions.running(asSessionId('t'));
      workspace('  coding-agent: { tools: [glob] }\n');
      expect(later('t')).toMatchObject({ ok: false, error: { reason: expect.stringContaining('Tool access revoked for coding-agent') } });
    });

    it('a delegation target the files take away goes, and the last one is a refusal, not an empty list', async () => {
      await start({ personas: { 'coding-agent': { delegates_to: ['tester', 'verifier'] } } });
      workspace('  coding-agent: { tools: [read_file], delegates_to: [architect] }\n');
      expect(role().delegates_to).toEqual(['verifier']);
      catalog({});
      workspace(LIMITED);
      await launch('t');
      await sessions.running(asSessionId('t'));
      workspace('  coding-agent: { tools: [read_file], delegates_to: [architect] }\n');
      expect(later('t')).toMatchObject({ ok: false, error: { reason: expect.stringContaining('Delegation revoked for coding-agent') } });
    });

    it('an extension of the files neither refuses the session nor reaches it', async () => {
      await start({ personas: { librarian: { model: 'local' } } }, '');
      const before = resumed('s').cfg;
      const widened = [...before.personas['tester']!.mcp_tools!['code_intelligence']!, 'one_more'];
      workspace(`  librarian: { mcp_servers: [web_search, browser, code_intelligence] }\n  tester: { mcp_tools: { code_intelligence: [${widened.join(', ')}] }, purpose: Later }\n  newcomer: { name: New, model: paid }\n`);
      const after = resumed('s').cfg;
      expect(after.personas['librarian']).toEqual(before.personas['librarian']);
      expect(after.personas['tester']).toEqual({ ...before.personas['tester'] });
      expect(after.personas).not.toHaveProperty('newcomer');
    });

    it('a tools list written later narrows the built-in set it replaces, without refusing', async () => {
      await start({ personas: { librarian: { model: 'local' } } }, '');
      workspace('  coding-agent: { tools: [read_file, glob] }\n');
      expect([...role().tools].sort()).toEqual(['glob', 'read_file']);
    });

    it('a publishing grant removed later is withdrawn, and one never given stays refused at the launch', async () => {
      await start({ personas: { 'coding-agent': { model: 'local' } } }, '  coding-agent: { can_publish_artifacts: true }\n');
      expect(role().can_publish_artifacts).toBe(true);
      workspace();
      expect(role().can_publish_artifacts).toBe(false);
      catalog({ personas: { 'coding-agent': { can_publish_artifacts: true } } });
      await expect(launch('t')).rejects.toThrow('cannot relax');
    });

    it('rights lowered later bind the session: the permission modes, read-only and the tool restrictions', async () => {
      await start({ runtime: { permission_mode: 'ask' }, personas: { 'coding-agent': { permission_mode: 'ask', tool_restrictions: { tester: ['read_file', 'glob'] } } } }, '');
      expect(role().tool_restrictions).toEqual({ tester: ['read_file', 'glob'] });
      workspace('  coding-agent: { read_only: true, permission_mode: restricted, tool_restrictions: { tester: [glob], verifier: [read_file] } }\n', 'runtime: { permission_mode: restricted }\n');
      expect(resumed('s').runtime.permissionMode).toBe('restricted');
      expect(role()).toMatchObject({ read_only: true, permission_mode: 'restricted', tool_restrictions: { tester: ['glob'], verifier: ['read_file'] } });
    });

    it('a mode widened later does not widen the session', async () => {
      await start({ personas: { 'coding-agent': { model: 'local' } } }, '');
      workspace('', 'runtime: { permission_mode: autonomous }\n');
      expect(resumed('s').runtime.permissionMode).toBe('ask');
      live = { runtime: { permission_mode: 'restricted' } };
      expect(resumed('s').runtime.permissionMode).toBe('restricted');
    });
  });

  describe('F1 and F4 — what the files have taken away since the launch goes and is said; only an unusable entry role refuses', () => {
    const SERVERS = (docs: string): string => `mcp_servers:\n${docs}  other: { type: http, url: "https://other.example/mcp", enabled: true }\n`;
    const DOCS = '  docs: { type: http, url: "https://docs.example/mcp", enabled: true }\n';
    const begin = async (agents: Record<string, unknown>, personas = '', extra = ''): Promise<void> => {
      workspace(personas, extra);
      catalog(agents);
      await launch('s');
      await sessions.running(asSessionId('s'));
    };
    const said = (): string => resumed('s').profileWithdrawals?.join('\n') ?? '';
    const HELPER = '  helper: { name: Helper, model: paid, tools: [read_file] }\n';

    it('F1 — a persona removed from the files leaves the session, and one nobody uses refuses nothing', async () => {
      await begin({ personas: { 'coding-agent': { model: 'local' } } }, HELPER);
      expect(resumed('s').cfg.personas).toHaveProperty('helper');
      expect(said()).toBe('');
      workspace();
      expect(later('s')).toMatchObject({ ok: true });
      expect(resumed('s').cfg.personas).not.toHaveProperty('helper');
      expect(said()).toMatch(/helper.*removed/);
      expect(entryModel(resumed('s'))).toBe('local');
      // Put back, it is the session's again as it was: nothing of the removal was written.
      workspace(HELPER);
      expect(resumed('s').cfg.personas['helper']?.tools).toEqual(['read_file']);
    });

    it('L1 — a held persona the configuration has lost is let go with a message, so the session continues without a restart', async () => {
      await begin({ personas: { 'coding-agent': { model: 'local' } } }, '  second: { name: Second, model: paid }\n');
      workspace();
      const options = { runProfile: dal.getRunProfile(asSessionId('s')), overrides: { persona: 'second', model: 'paid', strategy: 'single' as const } };
      const preview = previewRun(dir, configuration, options);
      expect(preview.ok).toBe(true);
      if (preview.ok) expect(preview.value.defaultPersona).toBe('coding-agent');
      const prepared = prepareRun(dir, true, configuration, undefined, options);
      expect(prepared.ok).toBe(true);
      if (!prepared.ok) return;
      const run = prepared.value.complete({});
      expect(run.profileWithdrawals?.join('\n')).toMatch(/persona 'second'.*no longer configured/);
      expect(run.cfg.defaultPersona).toBe('coding-agent');
      expect(entryModel(run)).toBe('local');
      expect(run.cfg.delegationStrategy).toBe('single');
    });

    it('F1 — the others stop delegating to it, and the entry role itself cannot be done without', async () => {
      const team = (helper: string): string => `${helper}  coding-agent: { delegates_to: [tester, helper], tool_restrictions: { helper: [read_file] } }\n`;
      await begin({ personas: { 'coding-agent': { model: 'local' } } }, team(HELPER));
      workspace('  coding-agent: { delegates_to: [tester, helper], tool_restrictions: { helper: [read_file] } }\n');
      expect(resumed('s').cfg.personas['coding-agent']!.delegates_to).toEqual(['tester']);
      catalog({ default_persona: 'helper' });
      workspace(HELPER);
      await launch('t');
      await sessions.running(asSessionId('t'));
      workspace();
      expect(later('t')).toMatchObject({ ok: false, error: { reason: expect.stringMatching(/“Local”.*helper/) } });
    });

    it('F1 — a role left with no tool, or with nobody to delegate to, goes the same way where it is not the entry role', async () => {
      await begin({ personas: { 'coding-agent': { model: 'local' }, helper: { model: 'local' } } }, HELPER);
      workspace('  helper: { name: Helper, model: paid, tools: [glob] }\n');
      expect(resumed('s').cfg.personas).not.toHaveProperty('helper');
      expect(said()).toMatch(/helper/);
    });

    it.each([
      ['removed', SERVERS('')],
      ['disabled', SERVERS(DOCS.replace('enabled: true', 'enabled: false'))],
      ['left without a value it needs', SERVERS(DOCS.replace('docs.example', '${ROTARIS_TEST_ABSENT}'))],
    ])('F4 — a server the profile assigned and since %s is left out, and said', async (_what, after) => {
      await begin({ personas: { 'coding-agent': { mcp_servers: ['docs', 'other'], mcp_tools: { docs: ['lookup'] } } } }, '', SERVERS(DOCS));
      expect(resumed('s').cfg.personas['coding-agent']!.mcp_servers).toEqual(['docs', 'other']);
      workspace('', after);
      expect(later('s')).toMatchObject({ ok: true });
      const role = resumed('s').cfg.personas['coding-agent']!;
      expect(role.mcp_servers).toEqual(['other']);
      expect(role.mcp_tools ?? {}).not.toHaveProperty('docs');
      expect(said()).toMatch(/coding-agent.*docs/);
      expect(previewRun(dir, configuration, { runProfile: dal.getRunProfile(asSessionId('s')) })).toMatchObject({ ok: true });
      workspace('', SERVERS(DOCS));
      expect(resumed('s').cfg.personas['coding-agent']!.mcp_servers).toEqual(['docs', 'other']);
    });

    it('F4 — a launch still refuses a server the profile assigns and cannot have', async () => {
      workspace('', SERVERS(''));
      catalog({ personas: { 'coding-agent': { mcp_servers: ['docs'] } } });
      await expect(launch('s')).rejects.toThrow('docs');
    });

    it('F4 — an entry role that worked through that server alone cannot go on without it', async () => {
      const reader = '  reader: { name: Reader, model: paid }\n';
      await begin({ default_persona: 'reader', personas: { reader: { mcp_servers: ['docs'] } } }, reader, SERVERS(DOCS));
      workspace(reader, SERVERS(DOCS.replace('enabled: true', 'enabled: false')));
      expect(later('s')).toMatchObject({ ok: false, error: { reason: expect.stringMatching(/reader.*docs/) } });
      expect(previewRun(dir, configuration, { runProfile: dal.getRunProfile(asSessionId('s')) })).toMatchObject({ ok: false });
    });

    it('F4 — a server the files take from the role goes with the grant on it', async () => {
      const grant = '  coding-agent: { mcp_servers: [docs, other], mcp_tools: { docs: [lookup] } }\n';
      await begin({ personas: { 'coding-agent': { model: 'local' } } }, grant, SERVERS(DOCS));
      workspace('  coding-agent: { mcp_servers: [other] }\n', SERVERS(DOCS));
      expect(resumed('s').cfg.personas['coding-agent']).toMatchObject({ mcp_servers: ['other'] });
    });
  });

  describe('H3 — no stop of the money slider moves what the profile states', () => {
    const AGENTS = { rotaris: { delegation_strategy: 'orchestrator' }, personas: { orchestrator: { model: 'local' }, 'coding-agent': { model: 'local' } } };
    it.each(['money_saver', 'small_budget', 'regular', 'strong_budget', 'token_burner'] as const)('%s, at the launch and on a resume', async (stop) => {
      writeFileSync(join(dir, '.rotaris', 'agents.yaml'), MODELS);
      catalog(AGENTS);
      const first = await launch('s', stop);
      await sessions.running(asSessionId('s'));
      for (const run of [first, resumed('s', stop)]) {
        const personas = run.spend!.at(stop, 'large_feature').personas;
        for (const name of ['orchestrator', 'coding-agent']) expect(personas.resolve(name)?.persona.modelKey).toBe('local');
        expect(run.cfg.delegationStrategy).toBe('orchestrator');
      }
    });

    it('still moves a field the profile leaves open, on a resume as at the launch', async () => {
      writeFileSync(join(dir, '.rotaris', 'agents.yaml'), MODELS);
      catalog({ personas: { 'coding-agent': { model: 'local' } } });
      const first = await launch('s', 'money_saver');
      await sessions.running(asSessionId('s'));
      expect(first.cfg.delegationStrategy).toBe('single');
      expect(resumed('s', 'money_saver').cfg.delegationStrategy).toBe('single');
      // The stop is the session's, not the profile's: back on Regular, the strategy is what the launch was configured with.
      expect(resumed('s', 'regular').cfg.delegationStrategy).toBe('orchestrator');
    });
  });

  it('M1 — the agents get the instructions and prompts as written, first and later; only the audit is masked', async () => {
    const rule = 'Secret: never print it. API token: never write it to a log.';
    workspace(`  coding-agent: { system_prompt: "${rule}" }\n`);
    catalog({}, 'Work in small steps');
    const first = await launch('s', undefined, (text) => `<!-- source: AGENTS.md -->\n${rule}\n\n${text}`);
    await sessions.running(asSessionId('s'));
    writeFileSync(join(configuration.globalDir, 'run-profiles.json'), '{}');
    workspace();
    for (const run of [first, resumed('s')]) {
      expect(run.profileInstructions).toBe(`<!-- source: AGENTS.md -->\n${rule}\n\nWork in small steps`);
      expect(run.personas?.resolve('coding-agent')?.persona.systemPrompt).toBe(rule);
    }
    const audit = dal.getLaunchAudit(asSessionId('s'))!.payload;
    expect(audit).toContain('Work in small steps');
    expect(audit).not.toContain('never print it. API token: never');
  });

  describe('H4 — the composer names what the run takes, and a choice over the profile is that run\'s alone', () => {
    const PROFILE = { rotaris: { delegation_strategy: 'lead' }, personas: { 'coding-agent': { model: 'local', thinking: 'high' } } };
    const shown = (options: Parameters<typeof previewRun>[2]): Pick<ConfigSnapshot, 'defaultPersona' | 'delegationStrategy'> & { model: string; reasoning: string | null; levers: ConfigSnapshot['moneyLevers'] } => {
      const r = previewRun(dir, configuration, options);
      if (!r.ok) throw new Error(r.error.reason);
      const role = r.value.roles.find((x) => x.role === r.value.defaultPersona)!;
      return { defaultPersona: r.value.defaultPersona, delegationStrategy: r.value.delegationStrategy, model: role.effectiveModel, reasoning: role.rawThinking, levers: r.value.moneyLevers };
    };

    it('a preview is the launch\'s own reading: the profile\'s values, and the money slider\'s with the profile as their source', async () => {
      catalog(PROFILE);
      const preview = shown({ launch: true });
      expect(preview).toMatchObject({ defaultPersona: 'coding-agent', model: 'local', reasoning: 'high', delegationStrategy: 'lead' });
      expect(preview.levers!.strategy).toEqual({ value: 'lead', origin: 'profile' });
      expect(preview.levers!.roles.find((r) => r.role === 'coding-agent')!.model).toEqual({ value: 'local', origin: 'profile' });
      const run = await launch('s');
      expect(entryModel(run)).toBe(preview.model);
      expect(run.cfg.delegationStrategy).toBe(preview.delegationStrategy);
      expect(shown({ launch: true, profileName: null })).toMatchObject({ model: 'paid', delegationStrategy: 'orchestrator' });
    });

    it('a choice wins over the profile, is held by its session, and no file learns of it', async () => {
      catalog(PROFILE);
      const file = join(dir, '.rotaris', 'agents.yaml');
      const before = readFileSync(file, 'utf8');
      const runOverrides: RunOverrides = { model: 'paid', reasoning: 'low', strategy: 'single' };
      expect(shown({ launch: true, overrides: runOverrides })).toMatchObject({ model: 'paid', reasoning: 'low', delegationStrategy: 'single' });
      const run = await launch('s', 'token_burner', undefined, { runOverrides });
      await sessions.running(asSessionId('s'));
      expect(entryModel(run)).toBe('paid');
      expect(run.cfg.delegationStrategy).toBe('single');
      expect(readFileSync(file, 'utf8')).toBe(before);
      // The launch's effective values are the session's (clause 2), and the next choice goes over those.
      const runProfile = dal.getRunProfile(asSessionId('s'));
      expect(shown({ runProfile })).toMatchObject({ model: 'paid', reasoning: 'low', delegationStrategy: 'single' });
      expect(shown({ runProfile, overrides: { model: 'local' } })).toMatchObject({ model: 'local', delegationStrategy: 'single' });
      const next = prepareRun(dir, true, configuration, undefined, { runProfile, overrides: { model: 'local' } });
      expect(next.ok && entryModel(next.value.complete({}))).toBe('local');
      expect(shown({ runProfile })).toMatchObject({ model: 'paid' });
    });

    it('another persona starts on its own model; one nobody configured is refused, not left out', () => {
      catalog(PROFILE);
      expect(shown({ launch: true, overrides: { persona: 'tester' } })).toMatchObject({ defaultPersona: 'tester', model: 'paid', reasoning: null });
      expect(previewRun(dir, configuration, { launch: true, overrides: { persona: 'nobody' } })).toMatchObject({ ok: false, error: { reason: "The persona 'nobody' chosen for this run is not configured." } });
      expect(previewRun(dir, configuration, { launch: true, overrides: { model: 'nothing' } })).toMatchObject({ ok: false, error: { reason: expect.stringContaining('nothing') } });
    });

    it('a profile that cannot be used says why instead of showing Standard', () => {
      catalog({ personas: { 'coding-agent': { model: 'absent' } } });
      expect(previewRun(dir, configuration, { launch: true })).toMatchObject({ ok: false, error: { reason: expect.stringContaining('absent') } });
    });
  });

  describe('V2 — only what the run can reach stands in its way, and the composer says so before the start', () => {
    const LOGIN = '  needs: { provider: openai, model_id: needs, auth_provider: codex }\n';
    /** `extra` is laid beside the models; the entry role and `tester` run on the profile's `local`, and nothing else of the base needs a login. */
    const base = (extra = '', personas = ''): void => {
      writeFileSync(join(dir, '.rotaris', 'agents.yaml'), `default_persona: coding-agent\n${MODELS.replace('models:\n', `models:\n${LOGIN}`)}${extra}personas:\n  coding-agent: { tools: [read_file, delegate], delegates_to: [tester] }\n  tester: { tools: [read_file] }\n${personas}`);
    };
    const LOCAL = { small_model: 'local', medium_model: 'local', large_model: 'local', default_summary_model: 'local', fallback_model: 'local', personas: { 'coding-agent': { model: 'local' }, tester: { model: 'local' } } };
    const local = (over: Record<string, unknown> = {}, roles: Record<string, unknown> = {}): void => { catalog({ ...LOCAL, ...over, personas: { ...LOCAL.personas, ...roles } }); };
    /** Why the composer says it cannot start, and why the launch refuses: the one sentence, and nothing asked of main for it. */
    const refusal = async (chosen: Partial<LaunchRequest> = {}): Promise<string | null> => {
      const preview = previewRun(dir, configuration, { launch: true, overrides: chosen.runOverrides });
      const said = preview.ok ? null : preview.error.reason;
      const leased: string[][] = [];
      const reply = await launchSession({ kind: 'session.start', workspaceId: dir, sessionId: 'refused', prompt: 'go', ...chosen }, {
        workspaceRoot: dir, attended: false, configuration, leaseCredentials: async (ids) => { leased.push([...ids]); return {}; },
        start: () => ({ ok: true, value: asSessionId('refused') }),
      });
      if (said === null) expect(reply).toEqual({ kind: 'session.started', sessionId: 'refused' });
      else { expect(reply).toMatchObject({ kind: 'refused', code: 'session.configuration', detail: said }); expect(leased).toEqual([]); }
      return said;
    };

    it('a model with no login that nothing of the run uses refuses nothing, watched or not, and is noted', async () => {
      base();
      local();
      expect(await refusal()).toBeNull();
      const run = await launch('s');
      expect(entryModel(run)).toBe('local');
      expect(run.warnings?.filter((w) => w.includes('models.needs'))).toEqual([expect.stringContaining('this run does not reach it')]);
      await sessions.running(asSessionId('s'));
      expect(entryModel(resumed('s'))).toBe('local');
      // On Standard with nobody present every such problem still refuses (REQ-CONFIG-246), and with a person none does.
      expect(prepareRun(dir, false, configuration, undefined, { launch: true, profileName: null })).toMatchObject({ ok: false });
      expect(prepareRun(dir, true, configuration, undefined, { launch: true, profileName: null })).toMatchObject({ ok: true });
    });

    it('harmless referential findings of a reached role are noted as on Standard, and refuse nothing', async () => {
      base();
      local({}, { 'coding-agent': { model: 'local', tools: ['read_file', 'read_file'], delegates_to: ['nobody'], mcp_servers: [], mcp_tools: { other: ['x'] } } });
      expect(await refusal()).toBeNull();
      const run = await launch('s');
      const entries = run.warnings ?? [];
      expect(entries).toContain("configuration: persona coding-agent: delegates_to 'nobody' names no configured role");
      expect(entries).toContain("configuration: Persona 'coding-agent' grants MCP tools for server 'other', which it does not carry in mcp_servers; the grant confers nothing (REQ-MCP-104)");
      expect(entries).toContain('configuration: persona coding-agent: tools named more than once across tools and custom_tools: read_file');
      await sessions.running(asSessionId('s'));
    });

    it('PD-MCP-006 clause 8 — a model the ACP client chose is required, so its missing login refuses the launch and the continuation instead of the profile model', async () => {
      base();
      local();
      const leased: string[][] = [];
      const reply = await launchSession({ kind: 'session.start', workspaceId: dir, sessionId: 'acp', prompt: 'go', entryModel: 'needs' }, {
        workspaceRoot: dir, attended: true, configuration, leaseCredentials: async (ids) => { leased.push([...ids]); return {}; },
        start: () => ({ ok: true, value: asSessionId('acp') }),
      });
      expect(reply).toMatchObject({ kind: 'refused', code: 'session.configuration', detail: expect.stringMatching(/^Profile Local: Sign in to codex in Settings → Models\. Its model needs is used by /) });
      expect(leased).toEqual([]);
      // The continuation is refused by the same reading, never continuing on the profile's own model.
      await launch('s');
      await sessions.running(asSessionId('s'));
      const continued = prepareRun(dir, true, configuration, undefined, { runProfile: dal.getRunProfile(asSessionId('s')), entryModel: 'needs' });
      expect(continued).toMatchObject({ ok: false, error: { reason: expect.stringMatching(/Sign in to codex.*needs/) } });
    });

    it.each([
      ['the entry persona', {}, { 'coding-agent': { model: 'needs' } }, '', 'the persona coding-agent'],
      ['a delegation', {}, { tester: { model: 'needs' } }, '', 'the persona tester'],
      ['a delegation, under a reasoning strength', {}, { tester: { model: 'needs', thinking: 'high' } }, '', 'the persona tester'],
      ['a delegated role\'s fallback', {}, { tester: { model: 'local', fallback_model: 'needs' } }, '', 'the persona tester as its fallback'],
      ['the classification', { small_model: 'needs' }, {}, 'circuit_breaker: { enabled: false }\ncompressor: { model: paid }\n', 'small_model'],
      ['the fallback', { fallback_model: 'needs' }, {}, '', 'fallback_model'],
      ['the summaries', { default_summary_model: 'needs' }, {}, '', 'default_summary_model'],
      ['the compression', {}, {}, 'compressor: { model: needs }\n', 'the context compression'],
      ['the circuit breaker', {}, {}, 'circuit_breaker: { model: needs }\n', 'the circuit breaker'],
      ['the advisor', { advisor_model: 'needs' }, {}, '', 'the advisor'],
      ['the advisor\'s tier', { large_model: 'needs' }, {}, '', 'the advisor'],
      ['the analysis after the run', { improvement_collector_model: 'needs' }, {}, '', 'the improvement analysis'],
    ])('one the run reaches by %s refuses it, naming the login, the model and its use', async (_way, over, roles, extra, by) => {
      base(extra);
      local(over, roles);
      const said = await refusal();
      expect(said).toMatch(/^Profile Local: Sign in to codex in Settings → Models\. Its model needs is used by /);
      expect(said).toContain(`is used by ${by}`);
      expect(said!.match(/Sign in/g)).toHaveLength(1);
    });

    it.each([
      ['a role nobody delegates to', {}, { reviewer: { model: 'needs' } }, '', '  reviewer: { name: reviewer, tools: [read_file], model: local }\n'],
      ['any delegated role where the run delegates nothing', { rotaris: { delegation_strategy: 'single' } }, { tester: { model: 'needs' } }, '', ''],
      ['a role beneath one that cannot delegate', {}, { tester: { model: 'local', delegates_to: ['reviewer'] }, reviewer: { model: 'needs' } }, '', '  reviewer: { name: reviewer, tools: [read_file], model: local }\n'],
      ['a role deeper than the depth limit', {}, { tester: { model: 'local', tools: ['delegate'], delegates_to: ['reviewer'] }, reviewer: { model: 'needs' } }, 'runtime: { max_depth: 1 }\n', '  reviewer: { name: reviewer, tools: [read_file], model: local }\n'],
      ['the circuit breaker, switched off', {}, {}, 'circuit_breaker: { enabled: false, model: needs }\n', ''],
      ['the advisor, switched off', { advisor_model: 'needs' }, {}, 'advisor: { enabled: false }\n', ''],
      ['the analysis, switched off', { improvement_collector_model: 'needs' }, {}, 'runtime: { improvement_collector_enabled: false }\n', ''],
      ['a retrospective a person starts', { retrospective_model: 'needs' }, {}, '', ''],
    ])('one behind %s refuses nothing', async (_what, over, roles, extra, personas) => {
      base(extra, personas);
      local(over, roles);
      expect(await refusal()).toBeNull();
    });

    it('a role reached only through another one counts, and so does one under any strategy that hands out workflows', async () => {
      const reviewer = '  reviewer: { name: reviewer, tools: [read_file], model: local }\n';
      base('', reviewer);
      local({}, { tester: { model: 'local', tools: ['delegate'], delegates_to: ['reviewer'] }, reviewer: { model: 'needs' } });
      expect(await refusal()).toContain('the persona reviewer');
      local({ rotaris: { delegation_strategy: 'lead' } }, { tester: { model: 'local', delegates_to: ['reviewer'] }, reviewer: { model: 'needs' } });
      expect(await refusal()).toContain('the persona reviewer');
    });

    it('a choice for this run is judged with it: one that leads to the model refuses, one that leads away from it does not', async () => {
      base();
      local();
      expect(await refusal({ runOverrides: { model: 'needs' } })).toContain('the persona coding-agent');
      local({}, { 'coding-agent': { model: 'needs' } });
      expect(await refusal()).toContain('the persona coding-agent');
      expect(await refusal({ runOverrides: { model: 'local' } })).toBeNull();
    });

    it('the money slider\'s stop is judged with the tier it moves an open role to', async () => {
      // `tester` states no model, so it stands on its built-in tier and the stop may move it.
      base('advisor: { enabled: false }\n');
      const file = join(dir, '.rotaris', 'agents.yaml');
      writeFileSync(file, readFileSync(file, 'utf8').replace('large_model: paid', 'large_model: needs'));
      catalog({ personas: { 'coding-agent': { model: 'local' } } });
      const at = (moneyStop: MoneyStop) => prepareRun(dir, true, configuration, undefined, { launch: true, moneyStop });
      expect(at('regular')).toMatchObject({ ok: true });
      expect(at('token_burner')).toMatchObject({ ok: false, error: { reason: expect.stringMatching(/codex.*the persona tester/) } });
    });

    it('a server or a missing model refuses the same way: only where the run gets to it', async () => {
      const reviewer = '  reviewer: { name: reviewer, tools: [read_file], model: local }\n';
      const off = 'mcp_servers:\n  docs: { type: http, url: "https://docs.example/mcp", enabled: false }\n';
      base(off, reviewer);
      local({}, { reviewer: { model: 'gone', mcp_servers: ['docs', 'nowhere'] } });
      expect(await refusal()).toBeNull();
      local({}, { tester: { model: 'gone' } });
      expect(await refusal()).toBe('Profile Local: Configure the missing model gone in Settings → Models. It is used by the persona tester.');
      local({}, { tester: { model: 'local', mcp_servers: ['docs'] } });
      expect(await refusal()).toBe('Profile Local: Check MCP server docs for tester in Settings.');
      local({}, { tester: { model: 'local', mcp_servers: ['nowhere'] } });
      expect(await refusal()).toContain("Persona 'tester' references unknown MCP server 'nowhere'");
    });

    it('a login that has run out since: the lease refuses for a model the run reaches, and asks nothing of the other', async () => {
      writeFileSync(join(configuration.globalDir, 'project_settings.yaml'), 'version: 1\nproviders:\n  codex:\n    id: codex\n    display_name: Codex\n    family: openai\n    authenticated: true\n    discovered_at: 2026-09-05T10:00:00.000Z\n    models: []\n');
      base();
      const file = join(dir, '.rotaris', 'agents.yaml');
      writeFileSync(file, readFileSync(file, 'utf8').replace('model_id: needs, ', 'model_id: needs, base_url: "https://needs.example/v1", '));
      const reply = (id: string) => launchSession({ kind: 'session.start', workspaceId: dir, sessionId: id, prompt: 'go' }, {
        workspaceRoot: dir, attended: true, configuration, leaseCredentials: async () => ({}), start: () => ({ ok: true, value: asSessionId(id) }),
      });
      // `reviewer` holds the model and nobody delegates to it.
      writeFileSync(file, readFileSync(file, 'utf8').concat('  reviewer: { name: reviewer, tools: [read_file], model: local }\n'));
      local({}, { reviewer: { model: 'needs' } });
      expect(await reply('a')).toEqual({ kind: 'session.started', sessionId: 'a' });
      local({}, { tester: { model: 'needs' } });
      expect(await reply('b')).toMatchObject({ kind: 'refused', code: 'session.provider-auth', detail: expect.stringContaining('codex') });
    });
  });

  it('N9 — a session names its profile while its request is being classified', async () => {
    catalog({ personas: { 'coding-agent': { model: 'local' } } });
    let release!: () => void;
    holdPreflight = new Promise<void>((done) => { release = done; });
    await launch('s');
    expect(dal.getLaunchAudit(asSessionId('s'))).toBeUndefined();
    sessions.attach(asSessionId('s'));
    release();
    expect(published!.session).toMatchObject({ profileName: 'Local', profileSources: expect.arrayContaining(['Coding agent · model: local — profile Local']) });
  });

  it('names every source by what it is, so no path of this machine is recorded', async () => {
    writeFileSync(join(configuration.globalDir, 'project_settings.yaml'), 'version: 1\nproviders:\n  openai-compatible--openrouter:\n    id: openai-compatible--openrouter\n    display_name: OpenRouter\n    family: openai-compatible\n    base_url: https://openrouter.ai/api/v1\n    authenticated: true\n    discovered_at: 2026-09-05T10:00:00.000Z\n    models:\n      - { id: openai-compatible--openrouter/a, capabilities: {}, limits: {}, pricing: {}, discovered_at: 2026-09-05T10:00:00.000Z }\n');
    catalog({ personas: { 'coding-agent': { model: 'local' } } });
    await launch('s');
    await sessions.running(asSessionId('s'));
    const { origins } = JSON.parse(dal.getRunProfile(asSessionId('s'))!.record!) as { origins: Record<string, string> };
    expect(new Set(Object.values(origins))).toEqual(new Set(['built-in defaults', 'Discovery', 'Workspace', 'run-profiles.json']));
    expect(dal.getLaunchAudit(asSessionId('s'))!.payload).not.toContain('project_settings.yaml');
  });

  it('refuses to continue on another model behind the same key, and compares no credential in an endpoint', async () => {
    const url = (user: string) => MODELS.replace('https://local.example/v1', `https://${user}@local.example/v1`);
    writeFileSync(join(dir, '.rotaris', 'agents.yaml'), `default_persona: coding-agent\n${url('someone')}`);
    catalog({ personas: { 'coding-agent': { model: 'local' } } });
    await launch('s');
    await sessions.running(asSessionId('s'));
    expect(entryModel(resumed('s'))).toBe('local');
    expect(dal.getRunProfile(asSessionId('s'))?.record).not.toContain('someone');
    writeFileSync(join(dir, '.rotaris', 'agents.yaml'), readFileSync(join(dir, '.rotaris', 'agents.yaml'), 'utf8').replace('model_id: local', 'model_id: other'));
    expect(later('s')).toMatchObject({ ok: false, error: { reason: expect.stringContaining('changed') } });
  });
});
