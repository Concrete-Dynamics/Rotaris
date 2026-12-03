import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPolicy, evaluate } from '../policy.js';
import { switchWorkspaceTool, type WorkspaceSwitchPort } from './switch-workspace.js';
import type { ToolContext } from './types.js';

const ctx = {} as ToolContext;

function port(answer?: Awaited<ReturnType<WorkspaceSwitchPort['request']>>) {
  const asked: { path: string; prompt: string | undefined }[] = [];
  const p: WorkspaceSwitchPort = { request: async (path, prompt) => { asked.push({ path, prompt }); return answer ?? { ok: true, path }; } };
  return { p, asked };
}

describe('switch_workspace hands the folder to main and changes nothing itself (PD-WORKSPACE-012)', () => {
  it('reads a relative path against the agent\'s working root and passes an absolute one on', async () => {
    const { p, asked } = port();
    const tool = switchWorkspaceTool(p, resolve('/work/here'));
    await tool.execute({ path: '../there' }, ctx);
    await tool.execute({ path: resolve('/elsewhere') }, ctx);
    expect(asked.map((a) => a.path)).toEqual([resolve('/work/there'), resolve('/elsewhere')]);
  });

  it('says the change waits for the run\'s end, and whether a session starts there', async () => {
    const { p, asked } = port();
    const tool = switchWorkspaceTool(p, resolve('/work'));
    const withPrompt = await tool.execute({ path: resolve('/b'), prompt: 'carry on' }, ctx);
    expect(withPrompt.isError).toBe(false);
    expect(withPrompt.text).toContain('when this run ends');
    expect(withPrompt.text).toContain('A new session starts there');
    const bare = await tool.execute({ path: resolve('/b'), prompt: '   ' }, ctx);
    expect(bare.text).toContain('No session starts there');
    expect(asked.map((a) => a.prompt)).toEqual(['carry on', undefined]);
  });

  it('answers main\'s refusal as an error that names it', async () => {
    const { p } = port({ ok: false, error: '/nope is not a folder' });
    const r = await switchWorkspaceTool(p, resolve('/work')).execute({ path: '/nope' }, ctx);
    expect(r.isError).toBe(true);
    expect(r.text).toContain('/nope is not a folder');
  });

  it('is ruled before every preset, rule and session approval: asked when attended, denied when not', () => {
    const request = { toolName: 'switch_workspace', args: { path: '/b' }, persona: 'orchestrator', commandFacet: null } as never;
    for (const preset of ['autonomous', 'ask', 'restricted'] as const) {
      const policy = buildPolicy({ preset, workspaceRoot: resolve('/work') });
      const env = (attended: boolean) => ({ attended, publicTool: () => true, workspaceRoot: resolve('/work') }) as never;
      expect(evaluate(policy, [], request, env(true))).toMatchObject({ decision: 'ask', ruleId: 'builtin:workspace-switch' });
      expect(evaluate(policy, [], request, env(false))).toMatchObject({ decision: 'deny', ruleId: 'builtin:workspace-switch' });
    }
  });
});
