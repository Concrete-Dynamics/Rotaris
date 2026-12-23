import { describe, expect, it } from 'vitest';
import { ServiceAskSchema, type CommandOutcome } from '@rotaris/contracts';
import { createAgentWorkspaceSwitch, type AgentSwitchAsk } from './agent-workspace-switch.js';

function harness(options: { readonly directories?: readonly string[]; readonly switched?: CommandOutcome; readonly started?: CommandOutcome } = {}) {
  const calls: string[] = [];
  const notices: string[] = [];
  const directories = new Set(options.directories ?? ['/a', '/b']);
  const coordinator = createAgentWorkspaceSwitch({
    canonicalPath: (path) => path.replace(/\/+$/, ''),
    isDirectory: (path) => directories.has(path),
    switchFrom: async (from, target) => { calls.push(`switch:${from}>${target}`); return options.switched ?? { ok: true, value: { workspace: target, wcId: 7 } }; },
    start: async (wcId, prompt, profileName) => { calls.push(`start:${wcId}:${prompt}${profileName === null ? '' : `:${profileName}`}`); return options.started ?? { ok: true, value: { sessionId: 's2' } }; },
    raiseNotice: (severity, headline, _detail, project) => { notices.push(`${severity}:${headline} (${project})`); },
    log: () => undefined,
  });
  return { coordinator, calls, notices };
}

const ask = (over: Partial<AgentSwitchAsk> = {}): AgentSwitchAsk => ({ kind: 'workspace.agentSwitch', workspaceRoot: '/a', sessionId: 's1', path: '/b/', prompt: 'carry on', profileName: null, ...over });

describe('an agent\'s workspace change is held for its run\'s end and carried out by main (PD-WORKSPACE-012)', () => {
  it('holds a folder that exists, canonical, and opens nothing while the run goes on', () => {
    const h = harness();
    expect(h.coordinator.held(ask())).toEqual({ kind: 'workspace.agentSwitchHeld', path: '/b' });
    expect(h.coordinator.pending()).toEqual(['s1']);
    expect(h.calls).toEqual([]);
  });

  it('refuses a path that is no folder, and the workspace the session already lives in', () => {
    const h = harness();
    expect(h.coordinator.held(ask({ path: '/missing' }))).toMatchObject({ kind: 'refused', code: 'workspace.notDirectory' });
    expect(h.coordinator.held(ask({ path: '/a/' }))).toMatchObject({ kind: 'refused', code: 'workspace.unchanged' });
    expect(h.coordinator.pending()).toEqual([]);
  });

  it('switches from the session\'s workspace when its run completed, then starts the session asked for in that window', async () => {
    const h = harness();
    h.coordinator.held(ask());
    await h.coordinator.runEnded('s1', 'completed');
    expect(h.calls).toEqual(['switch:/a>/b', 'start:7:carry on']);
    expect(h.coordinator.pending()).toEqual([]);
  });

  it('PD-CONFIG-021: the session it starts runs on the asking session\'s run profile, whatever the new workspace\'s default', async () => {
    const h = harness();
    h.coordinator.held(ask({ profileName: 'Local' }));
    await h.coordinator.runEnded('s1', 'completed');
    expect(h.calls).toEqual(['switch:/a>/b', 'start:7:carry on:Local']);
    expect(ServiceAskSchema.safeParse({ ...ask(), profileName: undefined }).success).toBe(false);
  });

  it('starts no session where the agent gave no prompt', async () => {
    const h = harness();
    h.coordinator.held(ask({ prompt: undefined }));
    await h.coordinator.runEnded('s1', 'completed');
    expect(h.calls).toEqual(['switch:/a>/b']);
  });

  it('keeps the last folder a run asked for', async () => {
    const h = harness({ directories: ['/a', '/b', '/c'] });
    h.coordinator.held(ask());
    h.coordinator.held(ask({ path: '/c', prompt: undefined }));
    await h.coordinator.runEnded('s1', 'completed');
    expect(h.calls).toEqual(['switch:/a>/c']);
  });

  it('drops the switch and says so when the run came to rest any other way, a pause included', async () => {
    for (const status of ['failed', 'stopped', 'interrupted', 'paused', 'paused_message_limit']) {
      const h = harness();
      h.coordinator.held(ask());
      await h.coordinator.runEnded('s1', status);
      expect(h.calls).toEqual([]);
      expect(h.notices).toEqual(['info:The workspace was not changed (/a)']);
      expect(h.coordinator.pending()).toEqual([]);
    }
  });

  it('ignores the end of a run that asked for nothing', async () => {
    const h = harness();
    h.coordinator.held(ask());
    await h.coordinator.runEnded('other', 'completed');
    expect(h.calls).toEqual([]);
  });

  it('starts nothing where a gate declined the change or the open failed', async () => {
    for (const switched of [{ ok: true, value: { cancelled: true } }, { ok: false, code: 'workspace.openFailed', headline: 'no' }] as CommandOutcome[]) {
      const h = harness({ switched });
      h.coordinator.held(ask());
      await h.coordinator.runEnded('s1', 'completed');
      expect(h.calls).toEqual(['switch:/a>/b']);
    }
  });

  it('tells the user when the session for the new workspace could not be started', async () => {
    const h = harness({ started: { ok: false, code: 'x', headline: 'refused' } });
    h.coordinator.held(ask());
    await h.coordinator.runEnded('s1', 'completed');
    expect(h.notices).toEqual(['warning:The session for the new project was not started (/b)']);
  });
});
