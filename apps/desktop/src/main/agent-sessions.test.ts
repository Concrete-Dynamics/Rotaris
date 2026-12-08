import { describe, expect, it } from 'vitest';
import type { CommandOutcome } from '@rotaris/contracts';
import { createAgentSessions, MAX_RUNNING_PER_SESSION, type AgentStartAsk } from './agent-sessions.js';

function harness(outcome?: CommandOutcome) {
  const starts: string[] = [];
  let n = 0;
  const coordinator = createAgentSessions({
    canonicalPath: (path) => path.replace(/\/+$/, ''),
    start: async (root, prompt, branch) => { n += 1; starts.push(`${root}|${prompt}|${branch ?? ''}`); return outcome ?? { ok: true, value: { sessionId: `c${n}`, branch: branch ?? `rotaris/session/c${n}` } }; },
    log: () => undefined,
  });
  return { coordinator, starts };
}

const ask = (over: Partial<AgentStartAsk> = {}): AgentStartAsk => ({ kind: 'session.agentStart', workspaceRoot: '/repo/', sessionId: 'p', prompt: 'Build the export.', ...over });

describe('an agent\'s separate session is started by main, one level deep and bounded (PD-ORCH-025)', () => {
  it('starts the session in the asking session\'s workspace and answers its id and branch', async () => {
    const h = harness();
    expect(await h.coordinator.started(ask({ branch: 'feature/export' }))).toEqual({ kind: 'session.agentStarted', sessionId: 'c1', branch: 'feature/export' });
    expect(h.starts).toEqual(['/repo|Build the export.|feature/export']);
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
