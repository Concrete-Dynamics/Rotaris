import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ServiceAskSchema, type CommandOutcome } from '@rotaris/contracts';
import { createAgentSessions, MAX_RUNNING_PER_SESSION, type AgentStartAsk } from './agent-sessions.js';

function harness(outcome?: CommandOutcome) {
  const starts: string[] = [];
  let n = 0;
  const coordinator = createAgentSessions({
    canonicalPath: (path) => path.replace(/\/+$/, ''),
    start: async (root, prompt, branch, profileName) => { n += 1; starts.push(`${root}|${prompt}|${branch ?? ''}|${profileName ?? 'Standard'}`); return outcome ?? { ok: true, value: { sessionId: `c${n}`, branch: branch ?? `rotaris/session/c${n}` } }; },
    log: () => undefined,
  });
  return { coordinator, starts };
}

const ask = (over: Partial<AgentStartAsk> = {}): AgentStartAsk => ({ kind: 'session.agentStart', workspaceRoot: '/repo/', sessionId: 'p', prompt: 'Build the export.', profileName: null, ...over });

describe('an agent\'s separate session is started by main, one level deep and bounded (PD-ORCH-025)', () => {
  it('starts the session in the asking session\'s workspace and answers its id and branch', async () => {
    const h = harness();
    expect(await h.coordinator.started(ask({ branch: 'feature/export' }))).toEqual({ kind: 'session.agentStarted', sessionId: 'c1', branch: 'feature/export' });
    expect(h.starts).toEqual(['/repo|Build the export.|feature/export|Standard']);
  });

  it('PD-CONFIG-021: starts it on the asking session\'s run profile, Standard included, and never leaves that to the default', async () => {
    const h = harness();
    await h.coordinator.started(ask({ profileName: 'Local' }));
    await h.coordinator.started(ask());
    expect(h.starts).toEqual(['/repo|Build the export.||Local', '/repo|Build the export.||Standard']);
    expect(ServiceAskSchema.safeParse({ ...ask(), profileName: undefined }).success).toBe(false);
    // Main's root hands both asks' profile to the start coordinator; it runs under Electron alone, so its source is what is read.
    const root = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(root).toMatch(/start: async \(wcId, prompt, profileName\) => \{[^}]*\}[\s\S]{0,200}startSessionRun\(runHostProjection, \{[^}]*prompt, profileName, window/);
    expect(root).toMatch(/start: async \(workspaceRoot, prompt, branch, profileName\) => \{[\s\S]{0,700}startSessionRun\(runHostProjection, \{[^}]*prompt, profileName, sessionId, isolation/);
  });

  it('refuses a start from a session an agent started', async () => {
    const h = harness();
    await h.coordinator.started(ask());
    expect(await h.coordinator.started(ask({ sessionId: 'c1' }))).toMatchObject({ kind: 'refused', code: 'session.agent-start-nested' });
  });

  it('holds at most the bound running per session, and counts a session out when its run ends', async () => {
    const h = harness();
    for (let i = 0; i < MAX_RUNNING_PER_SESSION; i += 1) await h.coordinator.started(ask());
    expect(await h.coordinator.started(ask())).toMatchObject({ kind: 'refused', code: 'session.agent-start-bound' });
    h.coordinator.runEnded('c1');
    expect(await h.coordinator.started(ask())).toMatchObject({ kind: 'session.agentStarted' });
  });

  it('answers the start coordinator\'s refusal as its own', async () => {
    const h = harness({ ok: false, code: 'session.worktree', headline: 'could not create the worktree' });
    expect(await h.coordinator.started(ask())).toMatchObject({ kind: 'refused', code: 'session.worktree', headline: 'could not create the worktree' });
  });
});
