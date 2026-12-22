import { describe, expect, it } from 'vitest';
import type { GitViewState, ProcessReply, RunHostRequest, WorkspaceServiceRequest } from '@rotaris/contracts';
import { canonicalPath } from '@rotaris/platform';
import { gitCommands } from './git.js';
import type { CommandAt, CommandContext, MainWindowState } from './context.js';

/**
 * PD-MONITOR-002, live-run finding a71-9: one fact, one emitter. The workspace service performs the Git view's reads and
 * writes their line ("git view: N reads in M ms (…)", `workspace-service/index.ts`); main relays the answer to the window
 * and does not write the same line again. Driven with a plain object where the service's link was.
 */
const ROOT = '/work/project';
const view: GitViewState = {
  workspaceRoot: ROOT, gitAvailable: true, isRepository: true, branch: 'main', detached: false, upstream: null,
  ahead: 0, behind: 0, uncommitted: 0, additions: 0, deletions: 0, files: 0, baseBranch: 'main', worktrees: [], history: [],
  failed: [], reads: 9, readMs: 73,
};

function harness(state: GitViewState) {
  const lines: string[] = [];
  const asked: WorkspaceServiceRequest[] = [];
  const link = { request: async (req: WorkspaceServiceRequest) => { asked.push(req); return { kind: 'git.state', state }; } };
  const services = new Map([[canonicalPath(ROOT), { link }]]) as unknown as CommandContext['services'];
  const facet = gitCommands({ log: (m) => { lines.push(m); }, raiseNoticeKeyed: () => true, services, runHost: { request: async () => ({ kind: 'ack' }) } });
  const at: CommandAt = { w: { workspaceId: 'ws-1', workspace: ROOT, followedSessionId: null } as MainWindowState, senderId: 1, awaitWorkspace: async () => undefined };
  return { facet, at, lines, asked };
}

describe('git.read — the Git view, relayed from the workspace service', () => {
  it('answers with the service\'s state and writes no "git view" line of its own (the service wrote it)', async () => {
    const h = harness(view);
    const out = await h.facet['git.read']({ kind: 'git.read' }, h.at);
    expect(out).toEqual({ ok: true, value: view });
    expect(h.asked).toEqual([{ kind: 'git.view', workspaceRoot: canonicalPath(ROOT) }]);
    expect(h.lines.filter((l) => l.startsWith('git view:'))).toEqual([]);
  });

  it('still says the notice it raises when Git is missing — that line is main\'s own fact', async () => {
    const h = harness({ ...view, gitAvailable: false, isRepository: false, branch: null, baseBranch: null });
    await h.facet['git.read']({ kind: 'git.read' }, h.at);
    expect(h.lines).toEqual(['notice: Working without Git']);
  });
});

/** PD-SESSION-007 clause 1: a session has nothing to review in a worktree the user deleted. */
describe('worktree.remove tells the run host the tree is gone', () => {
  const PATH = '/work/project/.rotaris/worktrees/one';
  function remove(answers: ProcessReply, runHostAnswers: (r: RunHostRequest) => Promise<ProcessReply>) {
    const told: (RunHostRequest | 'removed')[] = [];
    const lines: string[] = [];
    const services = new Map([[canonicalPath(ROOT), { link: { request: async () => { told.push('removed'); return answers; } } }]]) as unknown as CommandContext['services'];
    const facet = gitCommands({ log: (m) => { lines.push(m); }, raiseNoticeKeyed: () => true, services, runHost: { request: async (r) => { told.push(r); return runHostAnswers(r); } } });
    const at: CommandAt = { w: { workspaceId: 'ws-1', workspace: ROOT, followedSessionId: null } as MainWindowState, senderId: 1, awaitWorkspace: async () => undefined };
    return { told, lines, outcome: Promise.resolve(facet['worktree.remove']({ kind: 'worktree.remove', path: PATH, force: false }, at)) };
  }

  it('after the deletion, and not after a refused one; an unanswered word never undoes the deletion', async () => {
    const holders = { kind: 'session.treeHolders' as const, sessionIds: ['S-1'] };
    const done = remove({ kind: 'worktree.removed', path: PATH }, async (r) => (r.kind === 'session.treeHolders' ? holders : { kind: 'ack' }));
    expect(await done.outcome).toEqual({ ok: true, value: { path: PATH } });
    expect(done.told).toEqual([{ kind: 'session.treeHolders', workspaceId: 'ws-1', path: PATH }, 'removed', { kind: 'session.treeRemoved', workspaceId: 'ws-1', sessionIds: ['S-1'] }]);
    const refused = remove({ kind: 'refused', code: 'git', headline: 'no' }, async () => holders);
    expect((await refused.outcome).ok).toBe(false);
    expect(refused.told).toEqual([{ kind: 'session.treeHolders', workspaceId: 'ws-1', path: PATH }, 'removed']);
    const nobody = remove({ kind: 'worktree.removed', path: PATH }, async () => ({ ...holders, sessionIds: [] }));
    expect((await nobody.outcome).ok).toBe(true);
    expect(nobody.told.at(-1)).toBe('removed');
    const silent = remove({ kind: 'worktree.removed', path: PATH }, async () => { throw new Error('no answer'); });
    expect((await silent.outcome).ok).toBe(true);
    expect(silent.lines.at(-1)).toContain('no answer');
  });
});
