import { describe, expect, it } from 'vitest';
import type { ModeComparison, ProcessReply, RunHostRequest } from '@rotaris/contracts';
import type { CommandAt, CommandContext, MainWindowState } from './context.js';
import { permissionsCommands } from './permissions.js';

/** PD-CONFIG-015 revision 2 §6: main relays the comparison to the run host, which holds the gate, and names no workspace. */
function facet(reply: (req: RunHostRequest) => ProcessReply) {
  const asked: RunHostRequest[] = [];
  const runHost: CommandContext['runHost'] = { request: async (req) => { asked.push(req); return reply(req); } };
  return { commands: permissionsCommands({ runHost }), asked };
}

const noWorkspace: CommandAt = { w: { workspaceId: null, workspace: '(no workspace)' } as unknown as MainWindowState, senderId: 1, awaitWorkspace: async () => undefined };
const comparison: ModeComparison = {
  rows: [{ id: 'force-push', label: 'Force-push', call: 'git push --force origin main', verdicts: { restricted: 'deny', ask: 'deny', autonomous: 'deny' } }],
  readOnlyTools: ['read_file'],
};

describe('permissions.modes, driven without a process behind it', () => {
  it('asks the run host with no workspace and answers its comparison', async () => {
    const { commands, asked } = facet(() => ({ kind: 'permissions.modes', comparison }));
    expect(await commands['permissions.modes']({ kind: 'permissions.modes' }, noWorkspace)).toEqual({ ok: true, value: comparison });
    expect(asked).toEqual([{ kind: 'permissions.modes' }]);
  });

  it('turns a refusal into the page’s sentence with the run host’s words beside it', async () => {
    const { commands } = facet(() => ({ kind: 'refused', code: 'host.down', headline: 'The run host is not running' }));
    expect(await commands['permissions.modes']({ kind: 'permissions.modes' }, noWorkspace)).toEqual({
      ok: false, code: 'host.down', headline: 'The comparison could not be read', detail: 'The run host is not running',
    });
  });
});
