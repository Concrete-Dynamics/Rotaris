import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readSnapshot } from '@rotaris/config';
import type { CommandOutcome, CommandRequest, ConfigSnapshot, ProcessReply, RunHostRequest, RunOverrides } from '@rotaris/contracts';
import { asSessionId, millis, type Clocks } from '@rotaris/kernel';
import type * as Platform from '@rotaris/platform';
import { migrateStore, openStore } from '@rotaris/store';
import { useShellState } from '@rotaris/ui';
import { chooseForNextRun, expiredChoices, nextEntryOf, nextStart, previewRequest } from '../renderer/next-run.js';
import { createSessionActions } from '../renderer/session-actions.js';
import { dispatch } from './dispatch.js';
import { createRunHost, type RunHost } from './host.js';
import type * as Tools from './tools.js';

/** The run host's timers, directories and tool ports, held so that a test ends what it started and reads no file of this machine. */
const held = vi.hoisted(() => ({ root: '', timers: new Set<{ cancel: () => void }>(), ports: null as Parameters<typeof Tools.createToolPort>[1] | null }));
vi.mock('./tools.js', async (importOriginal) => {
  const real = await importOriginal<typeof Tools>();
  return { ...real, createToolPort: (...args: Parameters<typeof Tools.createToolPort>) => { held.ports = args[1]; return real.createToolPort(...args); } };
});
vi.mock('@rotaris/platform', async (importOriginal) => {
  const real = await importOriginal<typeof Platform>();
  return {
    ...real,
    resolveUserDirs: () => ({ ...real.resolveUserDirs(), config: join(held.root, 'global'), data: join(held.root, 'data') }),
    nodeClocks: (): Clocks => {
      const clocks = real.nodeClocks();
      const kept = <T extends { cancel: () => void }>(timer: T): T => { held.timers.add(timer); return timer; };
      return { ...clocks, monotonic: clocks.monotonic, wall: clocks.wall, timers: { after: (ms, fn) => kept(clocks.timers.after(ms === PACED ? millis(0) : ms, fn)), every: (ms, fn) => kept(clocks.timers.every(ms, fn)) } };
    },
  };
});

/** The scripted client streams its answer one word per this many milliseconds, which is nothing a test here reads. */
const PACED = 120;

/**
 * PD-CONFIG-021 from the chip to the model port. The renderer's resolution and its actions, the run host as its process builds it
 * (`createRunHost`, the wiring no other test reaches) and the dispatch over a real store; between them this file does only what
 * main does for these commands, naming the workspace and the session. What a run took is read where the scripted client was called.
 */
describe('PD-CONFIG-021 — the model shown is the model that runs', () => {
  let root: string;
  let calls: string;
  let host: RunHost;
  let posted: { event?: { kind: string; sessionId?: string; title?: string; message?: string }; ask?: number; request?: { kind: string; profileName?: string | null } }[];
  let asked: { kind: string; profileName?: string | null }[];
  let followed: string | null;
  let minted = 0;
  const parentPort = (process as { parentPort?: unknown }).parentPort;

  const MODELS = ['local', 'paid', 'standard'];
  const DOCS = '  docs: { type: http, url: "http://127.0.0.1:9/mcp", enabled: true }\n';
  /** The entry role opens as the scripted client's `orchestrator` does, so that `ROTARIS_SCRIPT` is its script. */
  const files = (servers = '', more = ''): void => {
    writeFileSync(join(root, '.rotaris', 'agents.yaml'), `default_persona: coding-agent\nmcp_servers:\n  code_intelligence: { enabled: false }\n${servers}models:\n${MODELS.map((m) => `  ${m}: { provider: openai-compatible, model_id: ${m}, base_url: "https://${m}.example/v1" }\n`).join('')}${['small', 'medium', 'large'].map((s) => `${s}_model: standard\n`).join('')}default_summary_model: standard\npersonas:\n  coding-agent: { model: standard, system_prompt: "You are the orchestrator of this test." }\n  second: { name: Second, tools: [read_file], model: standard, system_prompt: "You are the orchestrator of this test." }\n${more}`);
  };
  const catalog = (defaultId: string | null, names: readonly (readonly [string, string, Record<string, unknown>?])[] = [['Local', 'local'], ['Strong', 'paid']]): void => {
    writeFileSync(join(root, 'global', 'run-profiles.json'), JSON.stringify({ version: 1, defaultId, workspaces: {}, profiles: names.map(([name, model, role]) => ({ id: name.toLowerCase(), name, revision: 1, agents: { personas: { 'coding-agent': { model, ...role } } } })) }));
  };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'rotaris-journey-'));
    held.root = root;
    for (const dir of ['.rotaris', 'global', 'data', 'nobody']) mkdirSync(join(root, dir));
    calls = join(root, 'calls.jsonl');
    writeFileSync(calls, '');
    vi.stubEnv('ROTARIS_MODEL_DIALECT', 'scripted');
    vi.stubEnv('ROTARIS_CAPTURE_MODEL_REQUESTS', calls);
    vi.stubEnv('ROTARIS_CIRCUIT_BREAKER', 'off');
    for (const name of ['HOME', 'MACHINE']) vi.stubEnv(`ROTARIS_CAPTURE_SKILLS_${name}`, join(root, 'nobody'));
    vi.stubEnv('ROTARIS_SCRIPT', 'answer');
    files();
    catalog('local');
    const db = openStore(join(root, 'workspace.db'));
    migrateStore(db);
    db.close();
    posted = [];
    asked = [];
    followed = null;
    (process as { parentPort?: unknown }).parentPort = {
      on: () => undefined,
      postMessage: (m: (typeof posted)[number]) => {
        posted.push(m);
        if (m.ask === undefined) return;
        asked.push(m.request!);
        queueMicrotask(() => { const waiting = host.pendingAsks.get(m.ask!); host.pendingAsks.delete(m.ask!); waiting?.cancel(); waiting?.resolve({ kind: 'refused', code: 'test.main', headline: 'main is not here' }); });
      },
    };
    host = createRunHost();
    await ask({ kind: 'workspace.opened', workspaceId: 'ws', workspaceRoot: root, storeFile: join(root, 'workspace.db') });
  });
  afterEach(async () => {
    vi.stubEnv('ROTARIS_SCRIPT', 'answer');
    host.sessions.stopActiveIn(root);
    if (followed) await host.sessions.running(asSessionId(followed));
    await ask({ kind: 'workspace.closing', workspaceId: 'ws' });
    await host.endClaudeCli();
    for (const timer of held.timers) timer.cancel();
    held.timers.clear();
    (process as { parentPort?: unknown }).parentPort = parentPort;
    const shell = useShellState.getState();
    shell.setPendingProfile(undefined);
    shell.dropPendingOverrides();
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });

  const ask = (req: RunHostRequest): Promise<ProcessReply> => dispatch(req, host);
  /** Main's half of the commands the composer sends: the workspace, the minted session id, and the reply as an outcome. */
  const bridge = {
    command: async (req: CommandRequest): Promise<CommandOutcome> => {
      if (req.kind === 'session.subscribe') return { ok: true, value: null };
      if (req.kind === 'config.setField') throw new Error('a choice under a profile wrote the configuration');
      const reply = await ask({ ...req, ...(req.kind === 'session.start' ? { workspaceId: 'ws', sessionId: `S${++minted}` } : req.kind === 'config.preview' ? { workspaceId: 'ws' } : {}) } as RunHostRequest);
      if (reply.kind === 'refused') return { ok: false, code: reply.code, headline: reply.headline, ...(reply.detail === undefined ? {} : { detail: reply.detail }) };
      return { ok: true, value: reply.kind === 'config.snapshot' ? reply.snapshot : reply.kind === 'control.result' ? reply.result : reply };
    },
  };
  const actions = createSessionActions({ bridge, replica: { getState: () => ({ sessionId: followed, follow: (id) => { followed = id; } }) } });

  const session = () => {
    if (followed === null) return null;
    const profileName = host.stores.get('ws')!.dal!.getRunProfile(asSessionId(followed))?.name;
    return { id: followed, ...(profileName === undefined ? {} : { profileName }) };
  };
  /** The composer as `useNextRun` draws it. */
  const composer = async (): Promise<{ model: string; persona: string; reasoning: string; snapshot: ConfigSnapshot; start: ReturnType<typeof nextStart>; expired: string | null; underProfile: boolean }> => {
    const { pendingProfile, pendingOverrides } = useShellState.getState();
    const saved = readSnapshot(join(root, 'global'), root);
    const start = followed === null ? nextStart(saved.runProfiles, pendingProfile, pendingOverrides) : {};
    const request = previewRequest(session(), start);
    const preview = request === null ? null : await bridge.command(request);
    if (preview && !preview.ok) throw new Error(preview.detail ?? preview.headline);
    const snapshot = preview === null ? saved : preview.value as ConfigSnapshot;
    const { model, persona, reasoning } = nextEntryOf(snapshot, null);
    return { model, persona, reasoning, snapshot, start, expired: expiredChoices(pendingOverrides, start), underProfile: request !== null };
  };
  const chip = async (choice: RunOverrides): Promise<void> => {
    expect(await chooseForNextRun({ ...(await composer()), refresh: () => undefined }, choice, { override: actions.overrideNextRun, write: async () => { throw new Error('a choice under a profile wrote the configuration'); } })).toEqual({ ok: true });
  };
  const ran = (): string[] => readFileSync(calls, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as { who: string; model: string }).filter((call) => call.who === 'orchestrator').map((call) => call.model.replace('openai-compatible/', ''));
  /** Sends what the composer shows and answers with the models the run's entry agent called. */
  const send = async (): Promise<string[]> => {
    const before = ran().length;
    const { start } = await composer();
    expect(await actions.submitPrompt('go', [], start)).toEqual({ ok: true });
    await host.sessions.running(asSessionId(followed!));
    return [...new Set(ran().slice(before))];
  };
  const shownThenRun = async (): Promise<string> => {
    const { model } = await composer();
    expect(await send()).toEqual([model]);
    return model;
  };

  it('B1 — for a new session, whatever became of the profile a choice was made under', async () => {
    expect(await shownThenRun()).toBe('local');
    followed = null;
    await chip({ model: 'paid' });
    expect(await shownThenRun()).toBe('paid');

    // The review's sequence: a choice under the default profile, and then the default is Standard.
    for (const [change, model] of [
      [() => catalog(null), 'standard'],
      [() => catalog('strong', [['Strong', 'paid']]), 'paid'],
      [() => useShellState.getState().setPendingProfile(null), 'standard'],
      [() => useShellState.getState().setPendingProfile('Strong'), 'paid'],
    ] as const) {
      followed = null;
      catalog('local');
      await chip({ model: model === 'paid' ? 'standard' : 'paid' });
      change();
      expect((await composer()).expired).toContain('“Local”');
      expect(await shownThenRun()).toBe(model);
      expect(host.stores.get('ws')!.dal!.getRunProfile(asSessionId(followed!))?.name).toBe(model === 'paid' ? 'Strong' : undefined);
    }
  });

  it('B1 — a default moved after the composer was drawn does not reach the run it announced', async () => {
    const { start, model } = await composer();
    catalog('strong');
    expect(await actions.submitPrompt('go', [], start)).toEqual({ ok: true });
    await host.sessions.running(asSessionId(followed!));
    expect(new Set(ran())).toEqual(new Set([model]));
  });

  it('B1 — the run host takes no choice for a run on Standard, at a start or for a session', async () => {
    expect(await bridge.command({ kind: 'session.start', prompt: 'go', profileName: null, runOverrides: { model: 'paid' } })).toMatchObject({ ok: false, detail: expect.stringContaining('Standard') });
    catalog(null);
    expect(await shownThenRun()).toBe('standard');
    expect(await bridge.command({ kind: 'session.overrideNextRun', sessionId: followed!, runOverrides: { model: 'paid' } })).toMatchObject({ ok: false, code: 'session.no-profile' });
    expect(await shownThenRun()).toBe('standard');
  });

  it('F5 — for a session with a profile: a choice lasts through a stop and its continue, and ends with the run', async () => {
    expect(await shownThenRun()).toBe('local');
    catalog(null, []);
    expect(await shownThenRun()).toBe('local');
    await chip({ model: 'paid' });
    vi.stubEnv('ROTARIS_SCRIPT', 'fresh:hang');
    expect((await composer()).model).toBe('paid');
    const before = ran().length;
    expect(await actions.submitPrompt('go', [], {})).toEqual({ ok: true });
    await vi.waitFor(() => { expect(ran().slice(before)).toEqual(['paid']); }, 10_000);
    // Chosen while it runs: for the run after it, unless this one is stopped and it is this one that goes on.
    await chip({ reasoning: 'high' });
    expect((await composer()).model).toBe('local');
    expect(await actions.stopRun(true)).toEqual({ ok: true });
    await host.sessions.running(asSessionId(followed!));
    vi.stubEnv('ROTARIS_SCRIPT', 'fresh:answer');
    expect((await composer()).model).toBe('paid');
    const stopped = ran().length;
    expect(await actions.continueSession()).toEqual({ ok: true });
    await host.sessions.running(asSessionId(followed!));
    expect(new Set(ran().slice(stopped))).toEqual(new Set(['paid']));
    expect(await shownThenRun()).toBe('local');
  });

  /** Two personas on two models, which is what tells one entry role from the other: `coding-agent` opens, `second` is chosen. */
  const twoPersonas = (entry: string, second: string): void => {
    const roles = { 'coding-agent': { model: entry }, second: { model: second } };
    writeFileSync(join(root, 'global', 'run-profiles.json'), JSON.stringify({ version: 1, defaultId: 'two', workspaces: {}, profiles: [{ id: 'two', name: 'Two', revision: 1, agents: { personas: roles } }] }));
  };
  const pick = async (choice: RunOverrides) => chooseForNextRun({ ...(await composer()), refresh: () => undefined }, choice, { override: actions.overrideNextRun, write: async () => { throw new Error('a choice under a profile wrote the configuration'); } });
  /** Sends the prompt, does what `during` does while the first model call hangs, and stops the run with its iteration open. */
  const stopMidRun = async (during?: () => Promise<void>): Promise<void> => {
    vi.stubEnv('ROTARIS_SCRIPT', 'fresh:hang');
    const before = ran().length;
    expect(await actions.submitPrompt('go', [], (await composer()).start)).toEqual({ ok: true });
    await vi.waitFor(() => { expect(ran().length).toBeGreaterThan(before); }, 10_000);
    await during?.();
    expect(await actions.stopRun(true)).toEqual({ ok: true });
    await host.sessions.running(asSessionId(followed!));
    vi.stubEnv('ROTARIS_SCRIPT', 'fresh:answer');
  };
  const reopened = async (): Promise<void> => {
    await ask({ kind: 'workspace.closing', workspaceId: 'ws' });
    host = createRunHost();
    await ask({ kind: 'workspace.opened', workspaceId: 'ws', workspaceRoot: root, storeFile: join(root, 'workspace.db') });
    expect(await ask({ kind: 'session.resume', workspaceId: 'ws', sessionId: followed! })).toMatchObject({ kind: 'session.resumed' });
  };
  const WAYS = {
    'Continue': () => actions.continueSession(),
    'continue without the paused agents': () => actions.continueSession('continue', { withoutPaused: true }),
    'a message': () => actions.submitPrompt('and then', [], {}),
    'a retry': () => actions.retryRun(''),
  } as const;
  /** What the composer shows, and that the way taken runs on just that. */
  const goesOn = async (way: keyof typeof WAYS): Promise<{ persona: string; model: string }> => {
    const { persona, model } = await composer();
    const before = ran().length;
    expect(await WAYS[way]()).toEqual(way === 'a retry' ? { ok: true, resubmitted: 'last-prompt' } : { ok: true });
    await host.sessions.running(asSessionId(followed!));
    expect(new Set(ran().slice(before)), way).toEqual(new Set([model]));
    return { persona, model };
  };
  const said = () => posted.flatMap((m) => (m.event?.kind === 'notice.publish' ? [m.event] : []));

  it.each(Object.keys(WAYS) as (keyof typeof WAYS)[])('R1 — an open iteration, by %s: another persona is refused, a model is taken, and what is shown runs', async (way) => {
    twoPersonas('paid', 'local');
    await stopMidRun();
    expect(await composer()).toMatchObject({ persona: 'coding-agent', model: 'paid' });
    expect(await pick({ persona: 'second' })).toEqual({ ok: false, reason: expect.stringContaining('goes on as “coding-agent”') });
    expect(await composer()).toMatchObject({ persona: 'coding-agent', model: 'paid' });
    await chip({ model: 'local' });
    // The persona it has, chosen again, takes nothing away from the model chosen for it.
    await chip({ persona: 'coding-agent' });
    expect(await goesOn(way)).toEqual({ persona: 'coding-agent', model: 'local' });
    // Nothing is open any more, so another persona can be chosen, and is the one that starts.
    await chip({ persona: 'second' });
    await chip({ model: 'standard' });
    expect(await goesOn('a message')).toEqual({ persona: 'second', model: 'standard' });
    expect(await goesOn('a message')).toEqual({ persona: 'coding-agent', model: 'paid' });
  });

  it.each(Object.keys(WAYS) as (keyof typeof WAYS)[])('R1 — an iteration opened as another persona than the session\'s, by %s, after the run host was started again', async (way) => {
    twoPersonas('local', 'paid');
    expect(await shownThenRun()).toBe('local');
    await chip({ persona: 'second' });
    await stopMidRun();
    expect(await composer()).toMatchObject({ persona: 'second', model: 'paid' });
    await reopened();
    expect(await composer()).toMatchObject({ persona: 'second', model: 'paid' });
    expect(await pick({ persona: 'coding-agent' })).toMatchObject({ ok: false });
    expect(await goesOn(way)).toEqual({ persona: 'second', model: 'paid' });
    expect(await goesOn('a message')).toEqual({ persona: 'coding-agent', model: 'local' });
    // With a choice of its own after the restart: it lands on the persona that goes on.
    await chip({ persona: 'second' });
    await stopMidRun();
    await reopened();
    await chip({ model: 'standard' });
    expect(await goesOn(way)).toEqual({ persona: 'second', model: 'standard' });
  });

  it('R1 — an iteration whose persona the configuration lost goes on as the entry role, in the chip and in the run', async () => {
    twoPersonas('local', 'paid');
    expect(await shownThenRun()).toBe('local');
    await chip({ persona: 'second' });
    await stopMidRun();
    await reopened();
    const file = join(root, '.rotaris', 'agents.yaml');
    const valid = readFileSync(file, 'utf8');
    // While nobody can tell which persona goes on, no other one is held for it.
    writeFileSync(file, 'models: [');
    expect(await bridge.command({ kind: 'session.overrideNextRun', sessionId: followed!, runOverrides: { persona: 'coding-agent' } })).toMatchObject({ ok: false, code: 'config.profile' });
    writeFileSync(file, valid.replace(/\n {2}second: .*/, ''));
    expect(await goesOn('Continue')).toEqual({ persona: 'coding-agent', model: 'local' });
  });

  it('R1 — what a crash left open is shown and goes on as its own persona, though the store still calls the run live', async () => {
    twoPersonas('local', 'paid');
    expect(await shownThenRun()).toBe('local');
    await chip({ persona: 'second' });
    await stopMidRun();
    await reopened();
    const dal = host.stores.get('ws')!.dal!;
    dal.db.prepare("UPDATE sessions SET execution_status = 'running' WHERE session_id = ?").run(followed);
    expect(dal.getSession(asSessionId(followed!))?.execution_status).toBe('running');
    expect(await pick({ persona: 'coding-agent' })).toMatchObject({ ok: false });
    await chip({ reasoning: 'high' });
    expect(await goesOn('Continue')).toEqual({ persona: 'second', model: 'paid' });
  });

  it('R1 and S1 — a persona chosen while a run is live that is then stopped is let go and said, and the run keeps its model', async () => {
    twoPersonas('local', 'standard');
    expect(await shownThenRun()).toBe('local');
    await chip({ model: 'paid' });
    await stopMidRun(async () => {
      await chip({ persona: 'second' });
      await chip({ model: 'local' });
      expect(await composer()).toMatchObject({ persona: 'second', model: 'local' });
    });
    expect(await composer()).toMatchObject({ persona: 'coding-agent', model: 'paid' });
    await vi.waitFor(() => { expect(said()).toHaveLength(1); });
    expect(said()[0]).toMatchObject({ sessionId: followed, title: expect.stringContaining('no longer applies'), message: expect.stringMatching(/“coding-agent”.*“second” with model “local”/) });
    expect(await goesOn('Continue')).toEqual({ persona: 'coding-agent', model: 'paid' });
    expect(said()).toHaveLength(1);
    // Of a run that finishes, the choice is the next run's, with nothing to say.
    expect(await goesOn('a message')).toEqual({ persona: 'coding-agent', model: 'local' });
  });

  it('S1 — a setup no run follows uses no choice up', async () => {
    twoPersonas('local', 'standard');
    expect(await shownThenRun()).toBe('local');
    await chip({ model: 'paid' });
    await stopMidRun();
    expect(await ask({ kind: 'session.authRecovery', sessionId: followed! })).toMatchObject({ kind: 'session.authRecovery' });
    await chip({ reasoning: 'high' });
    expect(await composer()).toMatchObject({ model: 'paid', reasoning: 'high' });
    expect(await goesOn('Continue')).toEqual({ persona: 'coding-agent', model: 'paid' });
  });

  it('S1 — a run parked at its plan gate or message limit keeps its choices under a further one', async () => {
    for (const [runtime, status, on] of [
      ['  run_start_mode: plan\n', 'awaiting_plan_decision', () => actions.planDecision('approve', '')],
      ['  message_limit: 1\n', 'paused_message_limit', () => actions.continueSession('double')],
    ] as const) {
      followed = null;
      files('', `runtime:\n${runtime}`);
      twoPersonas('local', 'standard');
      await stopMidRun();
      await chip({ model: 'paid' });
      vi.stubEnv('ROTARIS_SCRIPT', 'fresh:answer');
      expect(await actions.submitPrompt('and then', [], {})).toEqual({ ok: true });
      await host.sessions.running(asSessionId(followed!));
      expect(host.stores.get('ws')!.dal!.getSession(asSessionId(followed!))?.execution_status).toBe(status);
      await chip({ reasoning: 'high' });
      const { model, reasoning } = await composer();
      expect([model, reasoning], status).toEqual(['paid', 'high']);
      const before = ran().length;
      expect(await on()).toEqual({ ok: true });
      await host.sessions.running(asSessionId(followed!));
      expect(new Set(ran().slice(before)), status).toEqual(new Set(['paid']));
    }
  });

  it('S1 — the persona a new session is shown to start as, chosen again, keeps the model chosen for it', async () => {
    twoPersonas('local', 'standard');
    await chip({ model: 'paid' });
    await chip({ persona: 'coding-agent' });
    expect(await shownThenRun()).toBe('paid');
  });

  describe('V1 — each run is given its own servers, tools, skills and instructions, whatever ran before or beside it', () => {
    /** Two real servers with the same tools, so a name does not tell them apart: each says its own in the section it is listed under. */
    const FIXTURE = join(import.meta.dirname, '../../scripts/fixtures/mcp-fixture-server.mjs');
    const SERVERS = ['docs', 'tickets'].map((name) => `  ${name}: { command: ${JSON.stringify(process.execPath)}, args: [${JSON.stringify(FIXTURE)}] }\n`).join('');
    const TESTER = '  tester: { model: standard, system_prompt: "You test." }\nruntime: { permission_mode: autonomous, allow_unsandboxed_autonomous: true }\n';
    type Given = { servers: string[]; echo: boolean; tools: string[]; skills: string[]; instructions: string[] };
    /** What a role's calls were given, per model: each profile here has a model of its own, which is what names the run of a call. */
    const given = (model: string, who: 'orchestrator' | 'child'): Given => {
      const lines = readFileSync(calls, 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as { who: string; model: string; system: string; tools: string[] });
      const of = lines.filter((call) => call.who === who && call.model.endsWith(`/${model}`));
      expect(of.length, `${who} on ${model}`).toBeGreaterThan(0);
      const all = of.map(({ system, tools }) => ({
        servers: ['docs', 'tickets'].filter((name) => system.includes(`**\`${name}\`**`)),
        echo: tools.includes('echo'),
        tools: ['read_file', 'glob', 'grep'].filter((name) => tools.includes(name)),
        skills: ['alpha', 'beta'].filter((name) => system.includes(`BODY-${name}`)),
        instructions: ['FILE-RULE', 'LOCAL-RULE', 'STRONG-RULE'].filter((rule) => system.includes(rule)),
      }));
      for (const one of all) expect(one).toEqual(all[0]);
      return all[0]!;
    };
    const RUNS = {
      Local: { model: 'local', skill: 'alpha', entry: { servers: ['docs'], echo: true, tools: ['read_file', 'glob'], skills: ['alpha'], instructions: ['FILE-RULE', 'LOCAL-RULE'] }, child: { servers: ['tickets'], echo: true, tools: ['read_file'], skills: ['alpha'], instructions: ['FILE-RULE', 'LOCAL-RULE'] } },
      Strong: { model: 'paid', skill: 'beta', entry: { servers: ['tickets'], echo: true, tools: ['read_file', 'grep'], skills: ['beta'], instructions: ['FILE-RULE', 'STRONG-RULE'] }, child: { servers: ['docs'], echo: true, tools: ['grep'], skills: ['beta'], instructions: ['FILE-RULE', 'STRONG-RULE'] } },
      Standard: { model: 'standard', skill: null, entry: { servers: [], echo: false, tools: ['read_file', 'glob', 'grep'], skills: [], instructions: ['FILE-RULE'] }, child: { servers: [], echo: false, tools: ['read_file', 'glob', 'grep'], skills: [], instructions: ['FILE-RULE'] } },
    } as const;
    /** `alike`: the profiles state no tools, so all three runs reserve the same native names and only the servers tell them apart. */
    let alike = false;
    const ALL = ['read_file', 'glob', 'grep'];
    const lay = (sameTools: boolean): void => {
      alike = sameTools;
      files(SERVERS, TESTER);
      const file = join(root, '.rotaris', 'agents.yaml');
      writeFileSync(file, readFileSync(file, 'utf8').replace('coding-agent: { ', 'coding-agent: { tools: [delegate, read_file, glob, grep], '));
      writeFileSync(join(root, 'AGENTS.md'), 'FILE-RULE\n');
      for (const name of ['alpha', 'beta']) {
        mkdirSync(join(root, '.agents', 'skills', name), { recursive: true });
        writeFileSync(join(root, '.agents', 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: The ${name} skill.\n---\nBODY-${name}\n`);
      }
      const stated = ({ tools, ...rest }: Record<string, unknown>) => (sameTools ? rest : { tools, ...rest });
      const profile = (name: string, model: string, instructions: string, entry: Record<string, unknown>, tester: Record<string, unknown>) => ({ id: name.toLowerCase(), name, revision: 1, instructions, agents: { personas: { 'coding-agent': { model, ...stated(entry) }, tester: { model, ...stated(tester) } } } });
      writeFileSync(join(root, 'global', 'run-profiles.json'), JSON.stringify({ version: 1, defaultId: null, workspaces: {}, profiles: [
        profile('Local', 'local', 'LOCAL-RULE', { tools: ['delegate', 'read_file', 'glob'], mcp_servers: ['docs'] }, { tools: ['read_file'], mcp_servers: ['tickets'] }),
        profile('Strong', 'paid', 'STRONG-RULE', { tools: ['delegate', 'read_file', 'grep'], mcp_servers: ['tickets'] }, { tools: ['grep'], mcp_servers: ['docs'] }),
      ] }));
      vi.stubEnv('ROTARIS_SCRIPT', 'fresh:delegate:tester:look,answer');
      vi.stubEnv('ROTARIS_CHILD_SCRIPT', 'answer');
    };
    const start = async (name: keyof typeof RUNS): Promise<string> => {
      const { skill } = RUNS[name];
      if (skill !== null) expect(await ask({ kind: 'skills.forceLoad', workspaceRoot: root, name: skill })).toMatchObject({ kind: 'skills.state' });
      const reply = await bridge.command({ kind: 'session.start', prompt: 'go', profileName: name === 'Standard' ? null : name });
      expect(reply).toMatchObject({ ok: true });
      return (reply as { value: { sessionId: string } }).value.sessionId;
    };
    const ended = async (id: string): Promise<void> => { await host.sessions.running(asSessionId(id)); };
    const check = (name: keyof typeof RUNS): void => {
      const { model, entry, child } = RUNS[name];
      expect(given(model, 'orchestrator'), name).toEqual({ ...entry, ...(alike ? { tools: ALL } : {}) });
      expect(given(model, 'child'), `${name}, its tester`).toEqual({ ...child, ...(alike ? { tools: ALL } : {}) });
    };

    it.each([
      [['Local', 'Strong', 'Standard'], true], [['Standard', 'Local', 'Strong'], true], [['Standard', 'Strong', 'Local'], false],
    ] as const)('one after the other: %s (the same native tools: %s)', async (order, sameTools) => {
      lay(sameTools);
      for (const name of order) { await ended(await start(name)); check(name); }
    }, 60_000);

    it.each([true, false])('all at once, and each once more when it goes on (the same native tools: %s)', async (sameTools) => {
      lay(sameTools);
      // The scripted client keeps one place for the entry agents of all its runs, so each finds a delegation from wherever it joins.
      vi.stubEnv('ROTARIS_SCRIPT', `fresh:${'delegate:tester:look,'.repeat(4)}answer`);
      const names = sameTools ? ['Local', 'Strong', 'Standard'] as const : ['Standard', 'Local', 'Strong'] as const;
      const ids: string[] = [];
      for (const name of names) ids.push(await start(name));
      await Promise.all(ids.map(ended));
      for (const name of names) check(name);
      writeFileSync(calls, '');
      // Sessions on one base tree go on one at a time, which is the product's own rule.
      for (const id of ids) {
        expect(await bridge.command({ kind: 'session.prompt', sessionId: id, prompt: 'and then' })).toMatchObject({ ok: true });
        await ended(id);
      }
      for (const name of names) check(name);
    }, 60_000);
  });

  it('H1 and H2 — a session stopped in its first moments, opened again by another run host, holds its profile and tools', async () => {
    catalog('local', [['Local', 'local', { tools: ['read_file', 'glob'] }]]);
    vi.stubEnv('ROTARIS_SCRIPT', 'hang');
    expect(await actions.submitPrompt('go', [], (await composer()).start)).toEqual({ ok: true });
    expect(await actions.stopRun(true)).toEqual({ ok: true });
    await host.sessions.running(asSessionId(followed!));
    catalog(null, []);
    await ask({ kind: 'workspace.closing', workspaceId: 'ws' });
    host = createRunHost();
    await ask({ kind: 'workspace.opened', workspaceId: 'ws', workspaceRoot: root, storeFile: join(root, 'workspace.db') });
    expect(await ask({ kind: 'session.resume', workspaceId: 'ws', sessionId: followed! })).toMatchObject({ kind: 'session.resumed' });
    vi.stubEnv('ROTARIS_SCRIPT', 'fresh:answer');
    expect(await shownThenRun()).toBe('local');
    const last = JSON.parse(readFileSync(calls, 'utf8').trimEnd().split('\n').filter((line) => line.includes('"who":"orchestrator"')).at(-1)!) as { tools: string[] };
    expect(last.tools).toEqual(expect.arrayContaining(['read_file', 'glob']));
    expect(last.tools).not.toContain('write_file');
  });

  it('F4 — a session that goes on without a server says so once, after the reply that says it started', async () => {
    files(DOCS);
    catalog('local', [['Local', 'local', { mcp_servers: ['docs'] }]]);
    expect(await shownThenRun()).toBe('local');
    const notices = () => posted.flatMap((m) => (m.event?.kind === 'notice.publish' ? [m.event] : []));
    expect(notices()).toEqual([]);
    files();
    expect(await shownThenRun()).toBe('local');
    await vi.waitFor(() => { expect(notices()).toHaveLength(1); });
    expect(notices()[0]).toMatchObject({ sessionId: followed, title: expect.stringContaining('run profile'), message: expect.stringMatching(/coding-agent.*docs/) });
    expect(await shownThenRun()).toBe('local');
    await new Promise((done) => { setTimeout(done, 20); });
    expect(notices()).toHaveLength(1);
  });

  it('F7 — a session whose store is not open is refused, never set up on Standard', async () => {
    expect(await shownThenRun()).toBe('local');
    await ask({ kind: 'workspace.closeStore', workspaceId: 'ws' });
    expect(host.heldBy(root, followed!).runProfile).toBe('unreadable');
    const calledBefore = ran().length;
    expect(await actions.submitPrompt('go', [], {})).toMatchObject({ ok: false, reason: expect.stringContaining('cannot be read') });
    expect(ran()).toHaveLength(calledBefore);
    await ask({ kind: 'workspace.release', workspaceId: 'ws' });
    expect(host.heldBy(root, 'no-such-session').runProfile).toBe('unreadable');
  });

  it('F2 — a session an agent asks for is asked for on its parent\'s profile, by the name it has now, and never on the default', async () => {
    /** What main is asked for when the entry agent of the followed session calls `start_session` and `switch_workspace`. */
    const askedOf = async (sessionId: string): Promise<(string | null | undefined)[]> => {
      asked = [];
      await held.ports!.sessionStart!(root, sessionId).start({ prompt: 'the other half', branch: undefined });
      await held.ports!.workspaceSwitch!(root, sessionId).request('/elsewhere', 'carry on');
      expect(asked.map((request) => request.kind)).toEqual(['session.agentStart', 'workspace.agentSwitch']);
      return asked.map((request) => request.profileName);
    };
    expect(await shownThenRun()).toBe('local');
    expect(await askedOf(followed!)).toEqual(['Local', 'Local']);
    // The default moves to a paid profile, and the parent's is renamed; then it is deleted, and its name is what gets refused.
    catalog('strong', [['Local', 'local'], ['Strong', 'paid']]);
    const file = join(root, 'global', 'run-profiles.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"name":"Local"', '"name":"Cheap"'));
    expect(await askedOf(followed!)).toEqual(['Cheap', 'Cheap']);
    catalog('strong', [['Strong', 'paid']]);
    expect(await askedOf(followed!)).toEqual(['Local', 'Local']);
    expect(await bridge.command({ kind: 'session.start', prompt: 'go', profileName: 'Local' })).toMatchObject({ ok: false, detail: expect.stringContaining('Unknown run profile “Local”') });
    // A session on Standard hands Standard on, and one whose profile cannot be read starts nothing.
    followed = null;
    useShellState.getState().setPendingProfile(null);
    expect(await shownThenRun()).toBe('standard');
    expect(await askedOf(followed!)).toEqual([null, null]);
    asked = [];
    expect(await held.ports!.sessionStart!(root, 'no-such-session').start({ prompt: 'x', branch: undefined })).toMatchObject({ ok: false });
    expect(await held.ports!.workspaceSwitch!(root, 'no-such-session').request('/elsewhere', undefined)).toMatchObject({ ok: false });
    expect(asked).toEqual([]);
  });
});
