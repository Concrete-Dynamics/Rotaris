import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { enterWorktreeTool, exitWorktreeTool, type WorktreeMovePort } from './worktree.js';
import { startSessionTool, type SessionStartPort } from './start-session.js';
import type { ToolContext } from './types.js';

const ctx = {} as ToolContext;

function moves(answer?: Awaited<ReturnType<WorktreeMovePort['enter']>>) {
  const asked: unknown[] = [];
  const p: WorktreeMovePort = {
    enter: async (r) => { asked.push({ enter: r }); return answer ?? { ok: true, path: r.path ?? '/repo/.rotaris/worktrees/S', branch: r.branch ?? 'rotaris/session/S' }; },
    exit: async (r) => { asked.push({ exit: r }); return answer ?? { ok: true, path: '/repo', branch: null }; },
  };
  return { p, asked };
}

describe('enter_worktree and exit_worktree hand the move to main and move nothing themselves (PD-GIT-004)', () => {
  it('reads a relative path against the working root, and refuses branch and path together or a bad branch before asking', async () => {
    const { p, asked } = moves();
    const tool = enterWorktreeTool(p, resolve('/repo'));
    await tool.execute({ path: '../other-tree' }, ctx);
    expect(asked).toEqual([{ enter: { branch: undefined, path: resolve('/other-tree'), prompt: undefined } }]);
    expect((await tool.execute({ path: '/x', branch: 'b' }, ctx)).isError).toBe(true);
    expect((await tool.execute({ branch: 'bad..name' }, ctx)).isError).toBe(true);
    expect(asked).toHaveLength(1);
  });

  it('says the move waits for the run\'s end, and whether the session continues there', async () => {
    const { p } = moves();
    const withPrompt = await enterWorktreeTool(p, resolve('/repo')).execute({ branch: 'feature/x', prompt: 'carry on' }, ctx);
    expect(withPrompt.isError).toBe(false);
    expect(withPrompt.text).toContain('on branch feature/x when this run ends');
    expect(withPrompt.text).toContain('continues there');
    const exit = await exitWorktreeTool(p).execute({ remove: true }, ctx);
    expect(exit.text).toContain('waits there for the user');
    expect(exit.text).toContain('The worktree is removed after the move');
  });

  it('answers main\'s refusal as an error that names it', async () => {
    const { p } = moves({ ok: false, error: 'not a worktree of this repository' });
    const r = await enterWorktreeTool(p, resolve('/repo')).execute({ path: '/nope' }, ctx);
    expect(r.isError).toBe(true);
    expect(r.text).toContain('not a worktree of this repository');
  });
});

describe('start_session hands the start to main (PD-ORCH-025)', () => {
  it('passes the prompt and branch on, and names the started session', async () => {
    const asked: unknown[] = [];
    const port: SessionStartPort = { start: async (r) => { asked.push(r); return { ok: true, sessionId: 'S2', branch: r.branch ?? null }; } };
    const r = await startSessionTool(port).execute({ prompt: ' Build it. ', branch: 'feature/export' }, ctx);
    expect(asked).toEqual([{ prompt: 'Build it.', branch: 'feature/export' }]);
    expect(r.text).toContain('Session S2 started on branch feature/export');
  });

  it('answers main\'s refusal as an error', async () => {
    const port: SessionStartPort = { start: async () => ({ ok: false, error: 'A session an agent started cannot start another session' }) };
    const r = await startSessionTool(port).execute({ prompt: 'x' }, ctx);
    expect(r.isError).toBe(true);
    expect(r.text).toContain('cannot start another');
  });
});
