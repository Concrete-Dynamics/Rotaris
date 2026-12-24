import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asSessionId, FakeClock, mintMachineId } from '@rotaris/kernel';
import { CommandRequestSchema, RunHostRequestSchema } from '@rotaris/contracts';
import type { LiveState } from '@rotaris/config';
import { Sessions } from '@rotaris/engine';
import { answer, DefaultAgentBackend, ScriptedModelClient } from '@rotaris/model';
import { forgetSpelling, migrateStore, openStore, StoreDal } from '@rotaris/store';
import type { AvailabilityVerdict } from '@rotaris/agent-tools';
import { prepareRun, retrospectiveOf, type ConfiguredRun, type ConfigureDeps } from './configuration.js';
import { launchSession, leasedSetup, leaseForContinuation, LeaseReportLog, type LaunchRequest } from './launch.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('launch configuration ownership (REQ-TRACE-470/471, REQ-SESSION-138)', () => {
  let dir: string;
  let dal: StoreDal;
  let sessions: Sessions;
  let configuration: ConfigureDeps;
  let live: LiveState;
  let holdPreflight: Promise<void>;
  const setups = new Map<string, ConfiguredRun>();
  const file = (root: string) => join(root, '.rotaris', 'agents.yaml');
  const save = (root: string, model = 'first', mode = 'ask') => {
    mkdirSync(join(root, '.rotaris'), { recursive: true });
    mkdirSync(join(root, 'prompts'), { recursive: true });
    writeFileSync(join(root, 'prompts', 'coding.md'), 'Resolved coding prompt.');
    writeFileSync(file(root), `default_persona: coding-agent\nmodels:\n  selected:\n    provider: openai\n    model_id: ${model}\n    api_key: config-secret\n    auth_provider: provider-one\nlarge_model: selected\nmedium_model: selected\nsmall_model: selected\npersonas:\n  coding-agent:\n    name: Coding agent\n    model: selected\n    system_prompt_file: prompts/coding.md\nruntime:\n  permission_mode: ${mode}\n  max_iterations: 1\n  allow_unsandboxed_autonomous: false\ncompressor:\n  threshold_percentage: 71\nhooks:\n  - event: session_end\n    command: notify --token hook-secret\nmcp_servers:\n  remote:\n    type: http\n    url: https://user:url-secret@example.test/mcp\n    headers:\n      Authorization: Bearer header-secret\n`);
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rotaris-launch-'));
    const db = openStore(join(dir, 'workspace.db'));
    migrateStore(db);
    dal = new StoreDal(db);
    const clocks = new FakeClock();
    live = { runtime: { permission_mode: 'ask', max_iterations: 17 } };
    setups.clear();
    holdPreflight = Promise.resolve();
    configuration = { clocks, globalDir: join(dir, 'global'), env: {}, scriptedClient: () => { throw new Error('unexpected scripted configuration'); }, onRequest: () => {}, log: () => {}, liveState: () => live, bearers: () => ({}) };
    sessions = new Sessions({
      clocks, pid: 500, host: mintMachineId('0000000000000000000000000000000a'), retentionCap: 20_000,
      warn: () => {}, mintSessionId: () => 'unused', model: null,
      configure: () => { throw new Error('a prepared launch reloaded configuration'); },
      attended: () => false,
      preflight: async () => {
        await holdPreflight;
        return { intent: { category: 'moderate_feature', confidence: null, reason: 'scripted', fallback: true, carried_over: false }, grant: 'none', route: 'work', resolvedPlaybooks: {}, playbookFor: () => '', budgetCell: null, warnings: [] };
      },
      publisher: { increment: () => {}, snapshot: () => {} },
      sessionFilesDir: (_store, id) => join(dir, 'sessions', id),
    });
    save(dir);
  });
  afterEach(async () => {
    await Promise.all([...setups.keys()].map((id) => sessions.running(asSessionId(id))).filter((run) => run !== null));
    dal.db.close();
    forgetSpelling(dir);
    rmSync(dir, { recursive: true, force: true });
  });
  const launch = (id: string, leaseCredentials: (providers: readonly string[]) => Promise<Readonly<Record<string, string>>>, board = false, root = dir) => {
    const req: LaunchRequest = { kind: 'session.start', workspaceId: root, sessionId: id, prompt: 'answer', ...(board ? { boardPermissions: 'permissive' } : {}) };
    return launchSession(req, {
      workspaceRoot: root, attended: true, configuration, leaseCredentials,
      start: (setup) => {
        setups.set(id, setup);
        // The production configuration and session writer run; the provider adapter answers locally.
        return sessions.start(dal, root, req.prompt, { sessionId: id, setup: { ...setup, model: { ...setup.model, backend: new DefaultAgentBackend(new ScriptedModelClient([answer('done')])) } } });
      },
    });
  };

  it('PD-CONFIG-021 restores a profiled launch from its session after catalog deletion', async () => {
    mkdirSync(configuration.globalDir, { recursive: true });
    const path = join(configuration.globalDir, 'run-profiles.json');
    const profile = { id: 'one', name: 'Planning', revision: 1, instructions: 'Plan first', agents: { large_model: 'selected', large_model_thinking: 'high', personas: { 'coding-agent': { tools: ['read_file'] }, gatekeeper: { mcp_servers: ['docs'] } } } };
    writeFileSync(path, JSON.stringify({ version: 1, profiles: [profile], defaultId: profile.id, workspaces: {} }));
    writeFileSync(file(dir), readFileSync(file(dir), 'utf8').replace('    auth_provider: provider-one', '').replace('threshold_percentage: 71', 'model: selected').concat('default_summary_model: selected\n'));
    const globalAgents = join(configuration.globalDir, 'agents.yaml');
    const server = 'mcp_servers:\n  docs: { type: http, url: "https://docs.example/mcp", enabled: true }\n';
    writeFileSync(globalAgents, server);
    writeFileSync(join(dir, 'prompts', 'coding.md'), 'Resolved coding prompt. Secret: never print it.');
    const baseText = readFileSync(file(dir), 'utf8');
    writeFileSync(file(dir), baseText.replace('api_key: config-secret', 'api_key_env: MISSING_PROFILE_KEY'));
    expect(await launch('no-key', async () => ({}))).toMatchObject({ kind: 'refused', detail: expect.stringContaining('API key') });
    writeFileSync(file(dir), baseText);
    const catalogText = readFileSync(path, 'utf8');
    writeFileSync(path, catalogText.replace('"tools":["read_file"]', '"mcp_servers":["not-configured"]'));
    expect(await launch('missing-server', async () => ({}))).toMatchObject({ kind: 'refused', detail: expect.stringContaining('not-configured') });
    writeFileSync(path, catalogText);
    const result = await launch('profiled', async () => ({}));
    if (result.kind === 'refused') throw new Error(result.detail);
    expect(result.kind).toBe('session.started');
    const id = asSessionId('profiled');
    await sessions.running(id);
    const audit = dal.getLaunchAudit(id)?.payload;
    expect(audit).toContain('Plan first');
    expect(audit).not.toContain('config-secret');
    const runProfile = dal.getRunProfile(id);
    expect(runProfile?.record).not.toContain('config-secret');
    rmSync(path);
    writeFileSync(join(dir, 'prompts', 'coding.md'), 'Changed');
    writeFileSync(file(dir), baseText.replace('name: Coding agent', 'name: Coding agent\n    read_only: true\n    purpose: New purpose'));
    const resumed = prepareRun(dir, true, configuration, undefined, { runProfile });
    if (!resumed.ok) throw new Error(resumed.error.reason);
    const setup = resumed.value.complete({});
    expect(setup.cfg.profile?.name).toBe('Planning');
    expect(setup.cfg.models[setup.cfg.slots.large_model!]).toMatchObject({ model_id: 'first', thinking: 'high' });
    expect(setup.cfg.personas['gatekeeper']?.mcp_servers).toEqual(['docs']);
    writeFileSync(globalAgents, server.replace('enabled: true', 'enabled: false'));
    // Switched off since: the session goes on without it and says so (clause 2 as clarified 2026-12-23); only a launch refuses.
    const without = prepareRun(dir, true, configuration, undefined, { runProfile });
    if (!without.ok) throw new Error(without.error.reason);
    expect(without.value.complete({})).toMatchObject({ cfg: { personas: { gatekeeper: { mcp_servers: [] } } }, profileWithdrawals: [expect.stringMatching(/gatekeeper.*docs/)] });
    writeFileSync(globalAgents, server);
    expect(setup.cfg.personas['coding-agent']?.tools).toEqual(['read_file']);
    expect(setup.personas?.resolve('coding-agent')?.persona.systemPrompt).toBe('Resolved coding prompt. Secret: never print it.');
    expect(setup.cfg.personas['coding-agent']).toMatchObject({ read_only: true, purpose: null });
    writeFileSync(file(dir), baseText.replace('name: Coding agent', 'name: Coding agent\n    tools: [glob]'));
    expect(prepareRun(dir, true, configuration, undefined, { runProfile })).toMatchObject({ ok: false, error: { reason: expect.stringContaining('revoked') } });
    writeFileSync(file(dir), baseText);
    writeFileSync(file(dir), readFileSync(file(dir), 'utf8').replace('model_id: first', 'model_id: changed'));
    expect(prepareRun(dir, true, configuration, undefined, { runProfile })).toMatchObject({ ok: false, error: { reason: expect.stringContaining('changed') } });
  });

  it('PD-CONFIG-021 refuses an expired provider lease even after profile deletion', async () => {
    mkdirSync(configuration.globalDir, { recursive: true });
    const path = join(configuration.globalDir, 'run-profiles.json');
    writeFileSync(path, JSON.stringify({ version: 1, defaultId: 'p', workspaces: {}, profiles: [{ name: 'Planning', id: 'p', revision: 1, agents: {} }] }));
    writeFileSync(join(configuration.globalDir, 'project_settings.yaml'), `version: 1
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
    discovered_at: 2026-09-05T10:00:00.000Z
    models:
      - { id: openai-compatible--openrouter/anthropic/claude-haiku-4.5, capabilities: {}, limits: {}, pricing: {}, discovered_at: 2026-09-05T10:00:00.000Z }
`);
    writeFileSync(file(dir), readFileSync(file(dir), 'utf8').replace('provider-one', 'openai-compatible--openrouter').replace('threshold_percentage: 71', 'model: selected').concat('default_summary_model: selected\n'));
    const result = await launch('leased-profile', async () => ({ 'openai-compatible--openrouter': 'mock-lease' }));
    if (result.kind === 'refused') throw new Error(result.detail);
    const id = asSessionId('leased-profile');
    await sessions.running(id);
    const audit = dal.getLaunchAudit(id)?.payload;
    expect(audit).toContain('Planning');
    expect(audit).not.toContain('mock-lease');
    rmSync(path);
    expect(await leaseForContinuation(dir, { workspaceRoot: dir, attended: true, configuration, leaseCredentials: async () => ({}) }, { runProfile: dal.getRunProfile(id) }))
      .toMatchObject({ kind: 'refused', reply: { code: 'session.provider-auth' } });
  });

  it('overlapping board and composer starts retain their captured settings across a delayed lease', async () => {
    const waiting = deferred<Readonly<Record<string, string>>>();
    const lease = vi.fn(() => waiting.promise);
    const saved = readFileSync(file(dir), 'utf8');
    const board = launch('board', lease, true);
    expect(lease).toHaveBeenCalledWith(['provider-one']);
    expect(live).toEqual({ runtime: { permission_mode: 'ask', max_iterations: 17 } });
    live = { runtime: { permission_mode: 'restricted', max_iterations: 23 } };
    save(dir, 'second');
    expect(await launch('composer', async () => ({ 'provider-one': 'composer-bearer' }))).toMatchObject({ kind: 'session.started' });
    waiting.resolve({ 'provider-one': 'board-bearer' });
    expect(await board).toMatchObject({ kind: 'session.started' });
    const b = setups.get('board')!;
    const c = setups.get('composer')!;
    expect(b.runtime).toMatchObject({ permissionMode: 'autonomous', allowUnsandboxedAutonomous: true, iterationLimit: 17 });
    expect(c.runtime).toMatchObject({ permissionMode: 'restricted', allowUnsandboxedAutonomous: false, iterationLimit: 23 });
    expect(b.model.config.model.modelId).toBe('first');
    expect(c.model.config.model.modelId).toBe('second');
    expect(await b.model.config.credentialFor(b.model.config.model)()).toBe('board-bearer');
    expect(await c.model.config.credentialFor(c.model.config.model)()).toBe('composer-bearer');
    expect(b.resilience?.catalogue.find((entry) => entry.key === 'selected')?.usable).toBe(true);
    await Promise.all([sessions.running(asSessionId('board')), sessions.running(asSessionId('composer'))]);
    expect(dal.getSession(asSessionId('board'))?.permission_mode).toBe('autonomous');
    expect(dal.getSession(asSessionId('composer'))?.permission_mode).toBe('restricted');
    expect(JSON.parse(dal.getLaunchAudit(asSessionId('board'))!.payload)).toMatchObject({ permission_mode: 'autonomous', config_snapshot: {
      default_persona: 'coding-agent',
      runtime: { permission_mode: 'autonomous', allow_unsandboxed_autonomous: true, max_iterations: 17 },
      compressor: { threshold_percentage: 71 },
      models: { selected: { api_key: '[redacted]' } },
      personas: { 'coding-agent': { system_prompt_file: 'prompts/coding.md', resolved_system_prompt: 'Resolved coding prompt.' } },
      hooks: { entries: [{ command: 'notify --token ***' }] },
      mcp_servers: { remote: { headers: { Authorization: '[redacted]' } } },
    } });
    expect(JSON.parse(dal.getLaunchAudit(asSessionId('composer'))!.payload)).toMatchObject({ permission_mode: 'restricted', config_snapshot: { runtime: { permission_mode: 'restricted', allow_unsandboxed_autonomous: false, max_iterations: 23 } } });
    expect(dal.getLaunchAudit(asSessionId('board'))!.payload).not.toContain('board-bearer');
    expect(dal.getLaunchAudit(asSessionId('board'))!.payload).not.toContain('config-secret');
    expect(dal.getLaunchAudit(asSessionId('board'))!.payload).not.toContain('hook-secret');
    expect(dal.getLaunchAudit(asSessionId('board'))!.payload).not.toContain('header-secret');
    expect(dal.getLaunchAudit(asSessionId('board'))!.payload).not.toContain('url-secret');
    expect(live).toEqual({ runtime: { permission_mode: 'restricted', max_iterations: 23 } });
    expect(readFileSync(file(dir), 'utf8')).toBe(saved.replace('first', 'second'));
  });

  it('two workspaces retain their model and permission configuration when leases finish in reverse order', async () => {
    const other = join(dir, 'other');
    save(other, 'other-model');
    const waiting = deferred<Readonly<Record<string, string>>>();
    const board = launch('board', () => waiting.promise, true);
    await launch('other', async () => ({ 'provider-one': 'other-bearer' }), false, other);
    waiting.resolve({ 'provider-one': 'board-bearer' });
    await board;
    expect(setups.get('other')?.runtime.permissionMode).toBe('ask');
    expect(setups.get('other')?.model.config.model.modelId).toBe('other-model');
    expect(setups.get('board')?.runtime.permissionMode).toBe('autonomous');
  });

  it.each(['missing', 'throwing'] as const)('a %s credential lease refuses the board launch and preserves settings for the next run', async (failure) => {
    const saved = readFileSync(file(dir), 'utf8');
    const reply = await launch('refused', async () => { if (failure === 'throwing') throw new Error('lease failed'); return {}; }, true);
    expect(reply).toMatchObject({ kind: 'refused', code: 'session.provider-auth' });
    expect(setups.size).toBe(0);
    expect(dal.getSession(asSessionId('refused'))).toBeUndefined();
    await launch('next', async () => ({ 'provider-one': 'next-bearer' }));
    expect(setups.get('next')?.runtime).toMatchObject({ permissionMode: 'ask', allowUnsandboxedAutonomous: false, iterationLimit: 17 });
    expect(live).toEqual({ runtime: { permission_mode: 'ask', max_iterations: 17 } });
    expect(readFileSync(file(dir), 'utf8')).toBe(saved);
  });

  it('a thrown session start preserves live settings and saved configuration', async () => {
    const saved = readFileSync(file(dir), 'utf8');
    await expect(launchSession({ kind: 'session.start', workspaceId: dir, prompt: 'answer', boardPermissions: 'permissive' }, {
      workspaceRoot: dir, attended: true, configuration,
      leaseCredentials: async () => ({ 'provider-one': 'bearer' }),
      start: () => { throw new Error('store failed'); },
    })).rejects.toThrow('store failed');
    expect(live).toEqual({ runtime: { permission_mode: 'ask', max_iterations: 17 } });
    expect(readFileSync(file(dir), 'utf8')).toBe(saved);
  });

  it('a prompt rejected during an active run preserves its prepared setup', async () => {
    const waiting = deferred<void>();
    holdPreflight = waiting.promise;
    try {
      await launch('active', async () => ({ 'provider-one': 'bearer' }), true);
      // The configure adapter throws if a refused prompt attempts another load.
      expect(sessions.prompt(asSessionId('active'), 'another prompt')).toMatchObject({ ok: false, error: { code: 'run-active' } });
    } finally {
      waiting.resolve();
    }
  });

  /**
   * REQ-NOTIFY-060/061 with REQ-SANDBOX-095/097/120: a confinement mode the host cannot deliver (no confinement service
   * is wired here, which the gate reads as unavailable) is refused before any lease or session, as its own class —
   * `session.confinement` — carrying the backend's wording as the detail. It read `session.configuration` before the
   * repair, so main could not tell it from any other configuration refusal.
   */
  it('a refused confinement mode is refused as its own class, before a lease or a session', async () => {
    writeFileSync(file(dir), readFileSync(file(dir), 'utf8').replace('  allow_unsandboxed_autonomous: false\n', '  allow_unsandboxed_autonomous: false\n  sandbox_mode: workspace-write\n'));
    const lease = vi.fn(async () => ({ 'provider-one': 'bearer' }));
    const refused = await launch('confined', lease);
    expect(refused).toMatchObject({ kind: 'refused', code: 'session.confinement', headline: 'The run was refused before it started' });
    expect(refused.kind === 'refused' ? refused.detail : '').not.toBe('');
    expect(lease).not.toHaveBeenCalled();
    expect(setups.size).toBe(0);
  });

  /**
   * REQ-SANDBOX-122 with REQ-SANDBOX-048: the session row records the mode in force when it is created — here the workspace
   * configuration's `runtime.sandbox_mode: workspace-write`, with no launch override. It read `off` before the repair,
   * because only `StartOptions.sandboxMode` reached `SessionWriter.create`; a run with the mode off still records `off`.
   */
  it('the session row records the effective sandbox mode from configuration, and off when unconfigured (REQ-SANDBOX-122)', async () => {
    configuration = { ...configuration, confinement: () => ({ available: true, backend: 'bubblewrap', reason: '', remediation: '' }) };
    const original = readFileSync(file(dir), 'utf8');
    writeFileSync(file(dir), original.replace('  allow_unsandboxed_autonomous: false\n', '  allow_unsandboxed_autonomous: false\n  sandbox_mode: workspace-write\n'));
    expect(await launch('confined', async () => ({ 'provider-one': 'bearer' }))).toMatchObject({ kind: 'session.started' });
    await sessions.running(asSessionId('confined'));
    expect(dal.getSession(asSessionId('confined'))!.sandbox_mode).toBe('workspace-write');
    writeFileSync(file(dir), original);
    expect(await launch('unconfined', async () => ({ 'provider-one': 'bearer' }))).toMatchObject({ kind: 'session.started' });
    await sessions.running(asSessionId('unconfined'));
    expect(dal.getSession(asSessionId('unconfined'))!.sandbox_mode).toBe('off');
  });

  it('fatal configuration refuses before requesting credentials or creating a session', async () => {
    writeFileSync(file(dir), 'runtime: [invalid]\n');
    const lease = vi.fn(async () => ({ 'provider-one': 'bearer' }));
    expect(await launch('invalid', lease, true)).toMatchObject({ kind: 'refused', code: 'session.configuration' });
    expect(lease).not.toHaveBeenCalled();
    expect(setups.size).toBe(0);
    expect(live).toEqual({ runtime: { permission_mode: 'ask', max_iterations: 17 } });
  });

  /*
   * OQ-312 (ruled 2026-10-14 under R-072): in a packaged build (`__ROTARIS_SEAMS__` false) a `provider: scripted` entry with no
   * `base_url` is a provider the build knows no endpoint for, refused before any lease or session (REQ-EVENTS-021/019).
   */
  it('a packaged build refuses a scripted entry as no model before a lease, and starts no session (OQ-312)', async () => {
    vi.stubGlobal('__ROTARIS_SEAMS__', false);
    try {
      writeFileSync(file(dir), 'models:\n  scripted: { provider: scripted, model_id: scripted }\nsmall_model: scripted\nmedium_model: scripted\nlarge_model: scripted\n');
      const lease = vi.fn(async () => ({}));
      expect(await launch('scripted', lease)).toEqual({ kind: 'refused', code: 'session.no-model', headline: 'No model configured', detail: 'Choose a model in Settings before starting a run.' });
      expect(lease).not.toHaveBeenCalled();
      expect(setups.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('the grant crosses the main-to-host contract and is stripped from a renderer start', () => {
    const request = { kind: 'session.start', workspaceId: dir, prompt: 'answer', boardPermissions: 'permissive' };
    expect(RunHostRequestSchema.parse(request)).toHaveProperty('boardPermissions', 'permissive');
    expect(CommandRequestSchema.parse(request)).not.toHaveProperty('boardPermissions');
    expect(RunHostRequestSchema.safeParse({ ...request, boardPermissions: 'anything' }).success).toBe(false);
  });
});

describe('the continuation lease (REQ-PROVIDER-066; a defect note, removed once repaired)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rotaris-lease-'));
    mkdirSync(join(dir, '.rotaris'), { recursive: true });
    writeFileSync(join(dir, '.rotaris', 'agents.yaml'), `models:\n  selected:\n    provider: openai\n    model_id: m\n    auth_provider: provider-one\nlarge_model: selected\n`);
  });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  const deps = (leaseCredentials: (providers: readonly string[]) => Promise<Readonly<Record<string, string>>>) => ({
    workspaceRoot: dir, attended: true, configuration: {
      clocks: new FakeClock(), globalDir: join(dir, 'global'), env: {}, scriptedClient: () => { throw new Error('not scripted'); },
      onRequest: () => {}, log: () => {}, liveState: () => ({}), bearers: () => ({}),
    }, leaseCredentials,
  });

  it('a lease main resolves publishes the fresh bearers the continuation run will read per request', async () => {
    const seen: string[][] = [];
    const r = await leaseForContinuation(dir, deps(async (providers) => { seen.push([...providers]); return { 'provider-one': 'fresh-bearer' }; }));
    expect(r).toEqual({ kind: 'leased', bearers: { 'provider-one': 'fresh-bearer' } });
    expect(seen).toEqual([['provider-one']]);
  });

  it('an entry provider main cannot resolve refuses with REQ-WORKSPACE-137\'s sentence, as a launch does', async () => {
    const r = await leaseForContinuation(dir, deps(async () => ({})));
    expect(r).toMatchObject({ kind: 'refused', reply: { kind: 'refused', code: 'session.provider-auth' } });
  });

  it('a lease main does not answer refuses, as a launch does — the entry provider is unresolved', async () => {
    const r = await leaseForContinuation(dir, deps(async () => { throw new Error('main did not answer'); }));
    expect(r).toMatchObject({ kind: 'refused', reply: { kind: 'refused', code: 'session.provider-auth' } });
  });

  it('REQ-PROVIDER-068: the opening report is whole, an unchanged one is silent, and only a change is said', () => {
    const lines: string[] = [];
    const reports = new LeaseReportLog();
    const unresolved = { authenticated: ['openrouter'], unresolved: { codex: 'Authentication expired; re-authentication required.', copilot: 'Authentication required' } };
    // The launch: the whole report, which is the one REQ-PROVIDER-068 requires.
    reports.report(dir, unresolved, (m) => lines.push(m));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('leased for openrouter');
    expect(lines[0]).toContain('codex (Authentication expired; re-authentication required.)');
    // Three continuations over state that has not moved: a prompt, a plan decision and a continue.
    for (let i = 0; i < 3; i += 1) reports.report(dir, unresolved, (m) => lines.push(m));
    expect(lines).toHaveLength(1);
    // A provider that authenticated since is said, and only it.
    reports.report(dir, { authenticated: ['openrouter', 'codex'], unresolved: { copilot: 'Authentication required' } }, (m) => lines.push(m));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe(`credentials (workspace ${dir}): codex is authenticated`);
    // A reason that changed is said too; another workspace root keeps its own opening report.
    reports.report(dir, { authenticated: ['openrouter', 'codex'], unresolved: { copilot: 'Authentication expired; re-authentication required.' } }, (m) => lines.push(m));
    expect(lines[2]).toContain('copilot is unresolved — Authentication expired');
    reports.report(`${dir}-other`, unresolved, (m) => lines.push(m));
    expect(lines[3]).toContain(`(workspace ${dir}-other)`);
    expect(lines[3]).toContain('leased for openrouter');
    // A lease main did not answer reports nothing at all, and leaves the remembered report alone.
    reports.report(dir, null, (m) => lines.push(m));
    expect(lines).toHaveLength(4);
  });

  /*
   * PD-LIBRARY-002 with ADR-0030 (the live run at ce5f952, F2): a retrospective's setup is completed over the bearers its own
   * lease returned, whatever the workspace's last published map holds (`configuration.bearers`, empty here, as it is in a launch
   * no run has leased in).
   */
  it('leasedSetup: the setup a retrospective runs on sends the bearer it leased, not the empty map a launch with no run holds', async () => {
    const r = await leasedSetup(dir, deps(async () => ({ 'provider-one': 'fresh-bearer' })));
    expect(r.kind).toBe('configured');
    if (r.kind !== 'configured') return;
    expect(r.bearers).toEqual({ 'provider-one': 'fresh-bearer' });
    expect(await r.setup.model.config.credentialFor(r.setup.model.config.model)()).toBe('fresh-bearer');
  });

  /*
   * PD-LIBRARY-002 revision 5 (OQ-300, ruled under R-072): the retrospective's refusal takes REQ-WORKSPACE-137's code and headline
   * with a detail naming the retrospective, which continues no run; the continuation keeps its own sentence.
   */
  it('leasedSetup: a retrospective model\'s provider main cannot resolve refuses with the retrospective\'s sentence, and a configuration that will not load says why', async () => {
    // The fixture's one model on the medium tier too, so the retrospective resolves to it (`retrospectiveOf`).
    writeFileSync(join(dir, '.rotaris', 'agents.yaml'), `models:\n  selected:\n    provider: openai\n    model_id: m\n    auth_provider: provider-one\nlarge_model: selected\nmedium_model: selected\n`);
    expect(await leasedSetup(dir, deps(async () => ({})))).toEqual({ kind: 'refused', reply: { kind: 'refused', code: 'session.provider-auth', headline: 'Provider authentication required', detail: 'Authenticate at least one configured provider before running a retrospective.' } });
    expect(await leaseForContinuation(dir, deps(async () => ({})))).toEqual({ kind: 'refused', reply: { kind: 'refused', code: 'session.provider-auth', headline: 'Provider authentication required', detail: 'Authenticate at least one configured provider before continuing this run.' } });
    writeFileSync(join(dir, '.rotaris', 'agents.yaml'), 'runtime: [invalid]\n');
    const lease = vi.fn(async () => ({ 'provider-one': 'fresh-bearer' }));
    expect(await leasedSetup(dir, deps(lease))).toMatchObject({ kind: 'unconfigured', reason: expect.stringMatching(/^The configuration could not be loaded/) });
    expect(lease).not.toHaveBeenCalled();
  });

  /*
   * PD-LIBRARY-002 with ADR-0030 and REQ-PROVIDER-066 (docs/archive/defects/a-retrospectives-lease-checks-the-entry-roles-provider-not-the-retrospective-models.md):
   * a retrospective authenticates as a run does, and a run's lease refuses on the provider its own first request needs. The
   * retrospective's only request goes to its own model — `retrospective_model`, then `medium_model` (`retrospectiveOf`) — so its
   * lease refuses on that model's provider, never on the entry role's. Until the repair it checked the entry role's provider.
   */
  describe('leasedSetup refuses on the retrospective model\'s provider, not the entry role\'s', () => {
    const twoProviders = (retrospective: string) => writeFileSync(join(dir, '.rotaris', 'agents.yaml'), `models:
  entry:
    provider: openai
    model_id: entry-model
    auth_provider: provider-one
  analyst:
    provider: openai-compatible
    model_id: analyst-model
    base_url: https://two.example/v1
    auth_provider: provider-two
large_model: entry
medium_model: ${retrospective === 'medium' ? 'analyst' : 'entry'}
small_model: entry
${retrospective === 'slot' ? 'retrospective_model: analyst\n' : ''}`);

    for (const shape of ['slot', 'medium'] as const) {
      it(`its own provider signed in and the entry role's signed out: configured, on the bearer it leased (${shape === 'slot' ? 'retrospective_model' : 'medium_model'})`, async () => {
        twoProviders(shape);
        const seen: string[][] = [];
        const r = await leasedSetup(dir, deps(async (providers) => { seen.push([...providers]); return { 'provider-two': 'analyst-bearer' }; }));
        expect(seen).toEqual([['provider-one', 'provider-two']]);
        expect(r.kind).toBe('configured');
        if (r.kind !== 'configured') return;
        const collector = retrospectiveOf(r.setup.cfg, r.setup.scripted);
        expect(collector?.key).toBe('analyst');
        expect(await r.setup.model.config.credentialFor(collector!.model)()).toBe('analyst-bearer');
      });

      it(`its own provider signed out and the entry role's signed in: refused at the gesture with the retrospective's sentence (${shape === 'slot' ? 'retrospective_model' : 'medium_model'})`, async () => {
        twoProviders(shape);
        expect(await leasedSetup(dir, deps(async () => ({ 'provider-one': 'entry-bearer' })))).toEqual({ kind: 'refused', reply: { kind: 'refused', code: 'session.provider-auth', headline: 'Provider authentication required', detail: 'Authenticate at least one configured provider before running a retrospective.' } });
      });
    }

    it('a retrospective model naming no sign-in provider needs none: the lease refuses nothing although the entry role\'s is unresolved', async () => {
      // The fixture of this block's beforeEach states no medium_model, so the retrospective resolves to the shipped medium default,
      // a model authenticated by its key rather than a sign-in: nothing it sends needs provider-one's credential.
      const r = await leasedSetup(dir, deps(async () => ({})));
      expect(r.kind).toBe('configured');
      if (r.kind !== 'configured') return;
      const collector = retrospectiveOf(r.setup.cfg, r.setup.scripted);
      expect(collector).not.toBeNull();
      expect(r.setup.cfg.models[collector!.key]?.auth_provider ?? null).toBeNull();
      expect(await leaseForContinuation(dir, deps(async () => ({})))).toMatchObject({ kind: 'refused' });
    });

    it('a continuation still refuses on the entry role\'s provider, whatever the retrospective\'s', async () => {
      twoProviders('slot');
      expect(await leaseForContinuation(dir, deps(async () => ({ 'provider-two': 'analyst-bearer' })))).toMatchObject({ kind: 'refused', reply: { code: 'session.provider-auth', detail: 'Authenticate at least one configured provider before continuing this run.' } });
      expect(await leaseForContinuation(dir, deps(async () => ({ 'provider-one': 'entry-bearer' })))).toEqual({ kind: 'leased', bearers: { 'provider-one': 'entry-bearer' } });
    });
  });

  /*
   * PD-LIBRARY-002 with ADR-0030 and REQ-PROVIDER-066 (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-the-entry-role-has-no-usable-model.md):
   * the retrospective sends nothing to the entry role's model, so an entry role with no usable model does not refuse it — its
   * setup is completed on its own model (`retrospectiveOf`). Until the repair `prepareRun`'s `no-model` refusal on the entry
   * role became `unconfigured`, which `retrospective.capture` answered "The workspace configuration could not be loaded".
   */
  describe('an entry role with no usable model does not refuse a retrospective whose own model resolves', () => {
    // `entry` names a provider this build knows no endpoint for and states no base_url, so the entry role's model does not resolve.
    const brokenEntry = (retrospective: 'slot' | 'medium' | 'none') => writeFileSync(join(dir, '.rotaris', 'agents.yaml'), `models:
  entry:
    provider: acme-unknown
    model_id: entry-model
  analyst:
    provider: openai-compatible
    model_id: analyst-model
    base_url: https://two.example/v1
    auth_provider: provider-two
large_model: entry
medium_model: ${retrospective === 'medium' ? 'analyst' : 'entry'}
small_model: entry
${retrospective === 'slot' ? 'retrospective_model: analyst\n' : ''}`);

    for (const shape of ['slot', 'medium'] as const) {
      it(`configured on the retrospective's own model, over the bearer it leased (${shape === 'slot' ? 'retrospective_model' : 'medium_model'})`, async () => {
        brokenEntry(shape);
        const r = await leasedSetup(dir, deps(async () => ({ 'provider-two': 'analyst-bearer' })));
        expect(r).toMatchObject({ kind: 'configured' });
        if (r.kind !== 'configured') return;
        const collector = retrospectiveOf(r.setup.cfg, r.setup.scripted);
        expect(collector?.key).toBe('analyst');
        expect(await r.setup.model.config.credentialFor(collector!.model)()).toBe('analyst-bearer');
        // The run start keeps its refusal: the entry role's model is what a run calls first (REQ-WORKSPACE-137).
        expect(await leaseForContinuation(dir, deps(async () => ({ 'provider-two': 'analyst-bearer' })))).toEqual({ kind: 'leased', bearers: {} });
      });
    }

    it('with no resolvable retrospective model either, the pass is refused for that reason — not as an unloadable configuration — and nothing is leased', async () => {
      brokenEntry('none');
      const lease = vi.fn(async () => ({ 'provider-two': 'analyst-bearer' }));
      expect(await leasedSetup(dir, deps(lease))).toMatchObject({ kind: 'no-model', reason: expect.stringMatching(/^No usable model is configured for the entry role/) });
      expect(lease).not.toHaveBeenCalled();
    });
  });

  /*
   * PD-LIBRARY-002 (ADR-0065 decision 5) with REQ-SANDBOX-094/095/097 and REQ-NOTIFY-254
   * (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-confinement-is-requested.md): ADR-0022's
   * start-time gate is a run start's — it protects the shell a run would open — and a retrospective opens none, runs no tool and
   * starts no session. Until the repair `leasedSetup` prepared through the gate, which read the run host's verdict as unavailable
   * before a run start or Settings had settled it (`confinement.peek()` null), and turned that refusal — like every refusal but
   * `no-model` — into `unconfigured`, which the capture answered "The workspace configuration could not be loaded".
   */
  describe('a retrospective is not refused by the confinement gate, and a configuration that loaded is never called unloadable', () => {
    const confined = (extra = '') => writeFileSync(join(dir, '.rotaris', 'agents.yaml'), `models:\n  selected:\n    provider: openai\n    model_id: m\n    auth_provider: provider-one\nlarge_model: selected\nmedium_model: selected\n${extra}runtime:\n  sandbox_mode: workspace-write\n`);
    const withVerdict = (verdict: AvailabilityVerdict | null, lease: (providers: readonly string[]) => Promise<Readonly<Record<string, string>>>) => {
      const base = deps(lease);
      return { ...base, configuration: { ...base.configuration, confinement: () => verdict } };
    };
    const unavailable: AvailabilityVerdict = { available: false, backend: 'bubblewrap', reason: 'bwrap was not found on PATH.', remediation: 'Install bubblewrap.' };

    for (const [label, verdict] of [['not yet settled (no run start, no Settings read)', null], ['settled unavailable', unavailable], ['settled available', { available: true, backend: 'bubblewrap', reason: '', remediation: '' } as AvailabilityVerdict]] as const) {
      it(`sandbox_mode workspace-write, the verdict ${label}: configured, over the bearer it leased`, async () => {
        confined();
        const lease = vi.fn(async () => ({ 'provider-one': 'analyst-bearer' }));
        const r = await leasedSetup(dir, withVerdict(verdict, lease));
        expect(r).toMatchObject({ kind: 'configured' });
        if (r.kind !== 'configured') return;
        const collector = retrospectiveOf(r.setup.cfg, r.setup.scripted);
        expect(collector?.key).toBe('selected');
        expect(await r.setup.model.config.credentialFor(collector!.model)()).toBe('analyst-bearer');
        // The configured mode is kept as the file states it: the retrospective reads the configuration, it does not rewrite it.
        expect(r.setup.cfg.runtime.sandbox_mode).toBe('workspace-write');
      });
    }

    it('the run start keeps the gate: the same configuration and verdict refuse a run as `confinement` (REQ-SANDBOX-095)', () => {
      confined();
      const r = prepareRun(dir, true, withVerdict(null, async () => ({})).configuration);
      expect(r).toMatchObject({ ok: false, error: { code: 'confinement' } });
    });

    /*
     * PD-LIBRARY-002 revision 6 (OQ-363, ruled 2026-10-20 under R-072): of a configuration that loads, a retrospective is refused
     * only where no retrospective model resolves (`no-model`) and by revision 5's lease refusal. A `default_persona` naming no role
     * this build knows leaves the pass's setup completed on its own model, with no role's system text, and the log says so; and
     * referential errors are warnings for the pass whatever the presenter (REQ-CONFIG-246 binds a run, and the pass is none).
     * Until 2026-10-20 both refused it, answered `retrospective.configuration`.
     */
    const logged = (base: ReturnType<typeof withVerdict>, lines: string[]) => ({ ...base, configuration: { ...base.configuration, log: (m: string) => { lines.push(m); } } });

    it('a default_persona naming no role this build knows is completed on the retrospective\'s own model, over the bearer it leased (revision 6)', async () => {
      confined('default_persona: nobody-at-all\n');
      const lines: string[] = [];
      const lease = vi.fn(async () => ({ 'provider-one': 'analyst-bearer' }));
      const r = await leasedSetup(dir, logged(withVerdict(null, lease), lines));
      expect(r).toMatchObject({ kind: 'configured' });
      if (r.kind !== 'configured') return;
      expect(lease).toHaveBeenCalledWith(['provider-one']);
      const collector = retrospectiveOf(r.setup.cfg, r.setup.scripted);
      expect(collector?.key).toBe('selected');
      expect(await r.setup.model.config.credentialFor(collector!.model)()).toBe('analyst-bearer');
      // No role's system text: the pass sends the analyst's own, and nothing of a role it does not know.
      expect(r.setup.model.config.systemPrompt).toBe('');
      expect(r.setup.model.config.persona).toBe('nobody-at-all');
      expect(lines).toContain("configuration: default_persona 'nobody-at-all' names no role this build knows; a retrospective sends nothing to it, so its setup is completed on its own model 'selected' (PD-LIBRARY-002)");
    });

    it('referential errors with no one present (REQ-CONFIG-246) do not refuse a retrospective: they are its warnings (revision 6)', async () => {
      confined('default_persona: nobody-at-all\n');
      const base = withVerdict(null, async () => ({ 'provider-one': 'analyst-bearer' }));
      const r = await leasedSetup(dir, { ...base, attended: false });
      expect(r).toMatchObject({ kind: 'configured' });
      if (r.kind !== 'configured') return;
      expect(r.setup.warnings).toContainEqual(expect.stringContaining("configuration: default_persona 'nobody-at-all' names no existing role"));
    });

    it('referential errors alone, the entry role known, do not refuse an unattended retrospective (revision 6)', async () => {
      confined('small_model: nothing-configured\n');
      const base = withVerdict(null, async () => ({ 'provider-one': 'analyst-bearer' }));
      const r = await leasedSetup(dir, { ...base, attended: false });
      expect(r).toMatchObject({ kind: 'configured' });
      if (r.kind !== 'configured') return;
      expect((r.setup.warnings ?? []).some((w) => w.startsWith('configuration: ') && w.includes('nothing-configured'))).toBe(true);
    });

    it('an unknown default_persona with no resolvable retrospective model is refused as `no-model`, and nothing is leased', async () => {
      // `medium_model` stated and naming nothing: an unset one resolves to the shipped default.
      writeFileSync(join(dir, '.rotaris', 'agents.yaml'), 'default_persona: nobody-at-all\nmodels:\n  selected:\n    provider: openai\n    model_id: m\n    auth_provider: provider-one\nlarge_model: selected\nmedium_model: nothing-configured\nruntime:\n  sandbox_mode: workspace-write\n');
      const lease = vi.fn(async () => ({ 'provider-one': 'analyst-bearer' }));
      expect(await leasedSetup(dir, withVerdict(null, lease))).toEqual({ kind: 'no-model', reason: "default_persona 'nobody-at-all' names no role this build knows, and no retrospective model resolves (retrospective_model, then medium_model)." });
      expect(lease).not.toHaveBeenCalled();
    });

    it('the run start keeps both refusals word for word: the unknown persona, and referential errors with no one present', async () => {
      // No sandbox_mode, so the confinement gate does not answer first.
      writeFileSync(join(dir, '.rotaris', 'agents.yaml'), 'default_persona: nobody-at-all\nmodels:\n  selected:\n    provider: openai\n    model_id: m\n    auth_provider: provider-one\nlarge_model: selected\nmedium_model: selected\n');
      for (const [attended, detail] of [[true, /names no role this build knows/], [false, /no one is present to correct/]] as const) {
        const lease = vi.fn(async () => ({ 'provider-one': 'bearer' }));
        const start = vi.fn(() => { throw new Error('a refused run was started'); });
        const r = await launchSession({ kind: 'session.start', workspaceId: dir, prompt: 'answer' }, { ...deps(lease), attended, start });
        expect(r).toMatchObject({ kind: 'refused', code: 'session.configuration', headline: 'The run was refused before it started' });
        expect(r.kind === 'refused' ? r.detail : '').toMatch(detail);
        expect(lease).not.toHaveBeenCalled();
        expect(start).not.toHaveBeenCalled();
      }
    });

    it('a configuration that will not load is still `unconfigured`, its reason the loader\'s', async () => {
      writeFileSync(join(dir, '.rotaris', 'agents.yaml'), 'runtime: [invalid]\n');
      expect(await leasedSetup(dir, withVerdict(null, async () => ({})))).toMatchObject({ kind: 'unconfigured', reason: expect.stringMatching(/^The configuration could not be loaded/) });
    });
  });

  /*
   * REQ-SANDBOX-097 with REQ-SANDBOX-095/071
   * (docs/archive/defects/a-continuation-before-the-confinement-verdict-settles-is-refused-as-confinement-unavailable.md): the
   * continuation's lease prepares the run through ADR-0022's start-time gate, which reads the cached verdict synchronously, so
   * it settles that verdict first, as `launchSession` does. Until 2026-10-20 it did not: before any run start or Settings read
   * had settled it, the gate read `null`, the preparation was refused, nothing was leased, and the engine's `configure` then
   * refused the continuation "No OS-level confinement can be used on this host." with no reason and no remediation.
   */
  describe('the continuation lease settles the confinement verdict before it prepares the run (REQ-SANDBOX-097)', () => {
    const slowConfinement = (settled: AvailabilityVerdict) => {
      let cached: AvailabilityVerdict | null = null;
      return {
        peek: () => cached,
        settle: async (): Promise<AvailabilityVerdict> => {
          if (cached === null) { await new Promise((done) => setTimeout(done, 15)); cached = settled; }
          return cached;
        },
      };
    };
    const confinedDeps = (confinement: ReturnType<typeof slowConfinement>, lease: (providers: readonly string[]) => Promise<Readonly<Record<string, string>>>) => {
      writeFileSync(join(dir, '.rotaris', 'agents.yaml'), 'models:\n  selected:\n    provider: openai\n    model_id: m\n    auth_provider: provider-one\nlarge_model: selected\nruntime:\n  sandbox_mode: workspace-write\n');
      const base = deps(lease);
      return { ...base, configuration: { ...base.configuration, confinement: () => confinement.peek() }, settleConfinement: confinement.settle };
    };

    it('a verdict that settles available after a delay: the continuation is prepared and leased', async () => {
      const lease = vi.fn(async () => ({ 'provider-one': 'fresh-bearer' }));
      const d = confinedDeps(slowConfinement({ available: true, backend: 'bubblewrap', reason: '', remediation: '' }), lease);
      expect(await leaseForContinuation(dir, d)).toEqual({ kind: 'leased', bearers: { 'provider-one': 'fresh-bearer' } });
      expect(lease).toHaveBeenCalledWith(['provider-one']);
      expect(prepareRun(dir, true, d.configuration)).toMatchObject({ ok: true });
    });

    it('a verdict that settles unavailable: nothing is leased, and the run\'s configure refuses with the reason and the remediation', async () => {
      const lease = vi.fn(async () => ({ 'provider-one': 'fresh-bearer' }));
      const d = confinedDeps(slowConfinement({ available: false, backend: 'bubblewrap', reason: 'bwrap was not found on PATH.', remediation: 'Install bubblewrap.' }), lease);
      expect(await leaseForContinuation(dir, d)).toEqual({ kind: 'leased', bearers: {} });
      expect(lease).not.toHaveBeenCalled();
      const r = prepareRun(dir, true, d.configuration);
      expect(r).toMatchObject({ ok: false, error: { code: 'confinement', reason: 'bwrap was not found on PATH.\nInstall bubblewrap.' } });
    });
  });

  it('a configuration that will not load leases nothing — setupFor refuses with its real report instead', async () => {
    writeFileSync(join(dir, '.rotaris', 'agents.yaml'), 'runtime: [invalid]\n');
    const lease = vi.fn(async () => ({ 'provider-one': 'fresh-bearer' }));
    const r = await leaseForContinuation(dir, deps(lease));
    expect(r).toEqual({ kind: 'leased', bearers: {} });
    expect(lease).not.toHaveBeenCalled();
  });
});
