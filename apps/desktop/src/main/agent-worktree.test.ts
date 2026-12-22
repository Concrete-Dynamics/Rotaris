import { describe, expect, it } from 'vitest';
import { NEW_WORKTREE_NOTE, type ProcessReply, type WorktreeBinding } from '@rotaris/contracts';
import { continuationPrompt, createAgentWorktree, worktreeKey, type AgentWorktreeAsk } from './agent-worktree.js';
import type { WorktreeBindRequest } from './session-start.js';

const binding = (path: string, branch: string, created = true): WorktreeBinding => ({ worktree_path: path, branch, base_branch: 'main', base_revision: 'abc', created_by_session: created, merge_status: 'ready', integration_session_id: null });

function harness(options: { readonly rebound?: ProcessReply; readonly removed?: ProcessReply; readonly previous?: WorktreeBinding | null; readonly taken?: readonly string[] } = {}) {
  const calls: string[] = [];
  const notices: string[] = [];
  const coordinator = createAgentWorktree({
    canonicalPath: (path) => path.replace(/\/+$/, ''),
    bind: async (root, request: WorktreeBindRequest) => {
      if ('attach' in request) { calls.push(`attach:${request.attach.path}`); return { ok: true, binding: binding(request.attach.path, 'other', false) }; }
      calls.push(`create:${request.isolation.branch}@${request.isolation.key}`);
      if (options.taken?.includes(request.isolation.key)) return { ok: false, code: 'worktree.create', headline: `Worktree path already exists: ${request.isolation.key}` };
      return { ok: true, binding: binding(`${root}/.rotaris/worktrees/${request.isolation.key}`, request.isolation.branch) };
    },
    remove: async (_root, path) => { calls.push(`remove:${path}`); return options.removed ?? { kind: 'worktree.removed', path }; },
    rebind: async (sessionId, worktree) => { calls.push(`rebind:${sessionId}:${worktree?.worktree_path ?? 'base'}`); return options.rebound ?? { kind: 'session.worktreeRebound', previous: options.previous ?? null }; },
    continueSession: async (sessionId, prompt) => { calls.push(`prompt:${sessionId}:${prompt.split('\n')[0]}`); return { kind: 'ack' }; },
    raiseNotice: (severity, headline) => { notices.push(`${severity}:${headline}`); },
    log: () => undefined,
  });
  return { coordinator, calls, notices };
}

const enter = (over: Partial<Extract<AgentWorktreeAsk, { kind: 'worktree.agentEnter' }>> = {}): AgentWorktreeAsk => ({ kind: 'worktree.agentEnter', workspaceRoot: '/repo', sessionId: 's1', prompt: 'carry on', ...over });

describe('an agent\'s worktree move is made at once and carried out at its run\'s end (PD-GIT-004)', () => {
  it('creates the session\'s default worktree at once, and moves nothing while the run goes on', async () => {
    const h = harness();
    expect(await h.coordinator.held(enter())).toEqual({ kind: 'worktree.agentHeld', path: '/repo/.rotaris/worktrees/s1', branch: 'rotaris/session/s1' });
    expect(h.calls).toEqual(['create:rotaris/session/s1@s1']);
    expect(h.coordinator.pending()).toEqual(['s1']);
  });

  it('rebinds the session when its run completed, then continues it there with the agent\'s prompt', async () => {
    const h = harness();
    await h.coordinator.held(enter({ branch: 'feature/x' }));
    await h.coordinator.runEnded('s1', 'completed');
    expect(h.calls.slice(1)).toEqual([`rebind:s1:/repo/.rotaris/worktrees/${worktreeKey('s1', 'feature/x')}`, `prompt:s1:This session now works in the worktree /repo/.rotaris/worktrees/${worktreeKey('s1', 'feature/x')} on branch feature/x.`]);
    expect(h.coordinator.pending()).toEqual([]);
  });

  it('drops the move on any other end, removes the tree it created, and says so', async () => {
    const h = harness();
    await h.coordinator.held(enter());
    await h.coordinator.runEnded('s1', 'stopped');
    expect(h.calls).toEqual(['create:rotaris/session/s1@s1', 'remove:/repo/.rotaris/worktrees/s1']);
    expect(h.notices).toEqual(['info:The session stayed where it was']);
  });

  it('a later call replaces the earlier one and removes the tree only the earlier one created', async () => {
    const h = harness();
    await h.coordinator.held(enter());
    await h.coordinator.held(enter({ path: '/elsewhere' }));
    expect(h.calls).toEqual(['create:rotaris/session/s1@s1', 'attach:/elsewhere', 'remove:/repo/.rotaris/worktrees/s1']);
  });

  it('exit moves back to the workspace folder and removes the created tree it left; a refusal of the run host keeps everything', async () => {
    const h = harness({ previous: binding('/repo/.rotaris/worktrees/s1', 'rotaris/session/s1') });
    await h.coordinator.held({ kind: 'worktree.agentExit', workspaceRoot: '/repo', sessionId: 's1', remove: true });
    await h.coordinator.runEnded('s1', 'completed');
    expect(h.calls).toEqual(['rebind:s1:base', 'remove:/repo/.rotaris/worktrees/s1']);
    const refused = harness({ rebound: { kind: 'refused', code: 'session.base-tree-busy', headline: 'The session did not move', detail: 'Another run is working in the workspace folder' } });
    await refused.coordinator.held({ kind: 'worktree.agentExit', workspaceRoot: '/repo', sessionId: 's1', remove: true, prompt: 'x' });
    await refused.coordinator.runEnded('s1', 'completed');
    expect(refused.calls).toEqual(['rebind:s1:base']);
    expect(refused.notices).toEqual(['warning:The session stayed where it was']);
  });

  it('keeps a left tree with uncommitted work, and says so', async () => {
    const h = harness({ previous: binding('/repo/wt', 'b'), removed: { kind: 'refused', code: 'worktree.remove', headline: 'the worktree has uncommitted changes' } });
    await h.coordinator.held({ kind: 'worktree.agentExit', workspaceRoot: '/repo', sessionId: 's1', remove: true });
    await h.coordinator.runEnded('s1', 'completed');
    expect(h.notices).toEqual(['info:The worktree was kept']);
  });

  it('names a branch\'s worktree folder apart from the session\'s default one, and says where the session now works', () => {
    expect(worktreeKey('0123456789', undefined)).toBe('0123456789');
    expect(worktreeKey('0123456789', 'Feature/Export CSV')).toBe('01234567-feature-export-csv');
    expect(continuationPrompt(null, '/repo', 'go')).toBe('This session now works in the workspace folder /repo.\n\ngo');
    // PD-GIT-007 clause 6: a new tree says what it lacks; an existing one the agent entered does not.
    expect(continuationPrompt(binding('/t', 'b'), '/repo', 'go')).toBe(`This session now works in the worktree /t on branch b.\n\n${NEW_WORKTREE_NOTE}\n\ngo`);
    expect(continuationPrompt(binding('/t', 'b', false), '/repo', 'go')).toBe('This session now works in the worktree /t on branch b.\n\ngo');
  });

  it('a session that already has the worktree of its id gets its default one in the next free folder (PD-GIT-007)', async () => {
    const h = harness({ taken: ['s1', 's1-2'] });
    expect(await h.coordinator.held(enter())).toMatchObject({ kind: 'worktree.agentHeld', path: '/repo/.rotaris/worktrees/s1-3' });
    expect(h.calls).toEqual(['create:rotaris/session/s1@s1', 'create:rotaris/session/s1@s1-2', 'create:rotaris/session/s1@s1-3']);
  });
});
