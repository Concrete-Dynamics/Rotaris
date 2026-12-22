import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProcessReply, ServiceAsk } from '@rotaris/contracts';
import { nodeClocks } from '@rotaris/platform';
import { deleteSession, type SessionActionDeps } from './session-actions.js';

/** PD-GIT-007 clause 4: the start snapshot goes with the session, whose worktree may be gone long before it. */
describe('deleting a session removes its refs through a tree of the repository that is still there', () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'rotaris-delete-')); });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  const del = async (workspaceRoot: string, treeRoot: string) => {
    const asked: ServiceAsk[] = [];
    const logs: string[] = [];
    const deps = {
      clocks: nodeClocks(), log: (m: string) => { logs.push(m); },
      ask: async (a: ServiceAsk): Promise<ProcessReply> => { asked.push(a); return { kind: 'checkpoint.namespaceDeleted', deleted: 1 }; },
      sessions: { prepareDelete: () => ({ kind: 'ready', treeRoot, unreadable: null, checkpoints: 0 }), completeDelete: () => ({ existed: true, filesRemoved: true, filesDetail: null }) },
    } as unknown as SessionActionDeps;
    return { reply: await deleteSession(deps, {} as never, workspaceRoot, 'S1'), asked, logs };
  };

  it('its own tree while it stands, the project folder once the worktree is gone', async () => {
    expect((await del(root, root)).asked).toEqual([{ kind: 'checkpoint.deleteNamespace', workspaceRoot: root, treeRoot: root, sessionId: 'S1' }]);
    const gone = await del(root, join(root, '.rotaris', 'worktrees', 'S1'));
    expect(gone.asked).toEqual([{ kind: 'checkpoint.deleteNamespace', workspaceRoot: root, treeRoot: root, sessionId: 'S1' }]);
    expect(gone.reply).toMatchObject({ kind: 'session.deleted', refsDeleted: 1, refsLeft: null });
  });

  it('with neither there, the refs are said to remain (REQ-GIT-151)', async () => {
    const moved = join(root, 'moved');
    const r = await del(moved, join(moved, 'tree'));
    expect(r.asked).toEqual([]);
    expect(r.reply).toMatchObject({ kind: 'session.deleted', refsLeft: `refs/rotaris/checkpoints/S1/ in ${moved} (the tree is not there)` });
  });
});
