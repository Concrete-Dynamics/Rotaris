import { describe, expect, it } from 'vitest';
import { SESSION_START_WAIT_MS, type ProcessReply, type ServiceAsk } from '@rotaris/contracts';
import { sessionStartPort } from './agent-session-ports.js';

/** PD-ORCH-025 with PD-GIT-007 clause 8: a port that gives up before main does reports a failure while the session starts. */
describe('start_session waits for main as long as main may take', () => {
  it('asks with the bound derived from main\'s own waits', async () => {
    const asked: { request: ServiceAsk; bound: number }[] = [];
    const reply: ProcessReply = { kind: 'session.agentStarted', sessionId: 'S-2', branch: 'rotaris/session/S-2' };
    const port = sessionStartPort({ workspaceRoot: '/repo', sessionId: 'S-1', log: () => undefined, ask: (request, bound) => { asked.push({ request, bound: Number(bound) }); return Promise.resolve(reply); } });
    expect(await port.start({ prompt: 'build it' })).toMatchObject({ ok: true, sessionId: 'S-2' });
    expect(asked).toEqual([{ request: { kind: 'session.agentStart', workspaceRoot: '/repo', sessionId: 'S-1', prompt: 'build it' }, bound: SESSION_START_WAIT_MS }]);
  });
});
