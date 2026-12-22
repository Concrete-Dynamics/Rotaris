import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProcessReply, ServiceAsk, WorktreeBinding } from '@rotaris/contracts';
import { asSessionId, err, FakeClock, millis, ok } from '@rotaris/kernel';
import type { StoreDal } from '@rotaris/store';
import { dispatch } from './dispatch.js';
import type { RunHost } from './host.js';
import { LISTS_CHANGED_WAIT, listsPublisher, unlandedCounter } from './session-lists.js';

/** PD-SESSION-007: the run host's hop between main's requests and the engine, and between the engine and the service's Git. */
describe('the run host\u2019s side of the session lists (PD-SESSION-007)', () => {
  const dal = {} as StoreDal;
  function host(over: Record<string, unknown> = {}) {
    const calls: unknown[][] = [];
    const lines: string[] = [];
    const record = (name: string, answer: unknown) => (_dal: unknown, ...args: unknown[]) => { calls.push([name, ...args]); return answer; };
    const sessions = { list: record('list', []), tidyLists: record('tidy', undefined), organise: record('organise', ok(undefined)), treeRemoved: record('treeRemoved', undefined), treeHolders: record('treeHolders', ['S']), ...over };
    return { calls, lines, h: { stores: new Map([['ws', { dal, root: '/ws' }]]), sessions, log: (m: string) => { lines.push(m); } } as unknown as RunHost };
  }

  it('clause 7: tidies before it lists for a window, writes nothing for any other reader, and lists all the same when tidying fails', async () => {
    const window = host();
    expect(await dispatch({ kind: 'session.list', workspaceId: 'ws', followed: ['S-1'] }, window.h)).toEqual({ kind: 'session.list', sessions: [] });
    expect(window.calls).toEqual([['tidy', '/ws', new Set(['S-1']), false], ['list', '/ws']]);
    const opened = host();
    await dispatch({ kind: 'session.list', workspaceId: 'ws', followed: [], recount: true }, opened.h);
    expect(opened.calls[0]).toEqual(['tidy', '/ws', new Set(), true]);
    const caller = host();
    await dispatch({ kind: 'session.list', workspaceId: 'ws' }, caller.h);
    expect(caller.calls).toEqual([['list', '/ws']]);
    const failing = host({ tidyLists: () => { throw new Error('disk full'); } });
    expect((await dispatch({ kind: 'session.list', workspaceId: 'ws', followed: [] }, failing.h)).kind).toBe('session.list');
    expect(failing.lines.join()).toContain('disk full');
  });

  it('clauses 5 to 7: an act is acknowledged or refused with the engine\u2019s reason', async () => {
    const fine = host();
    const change = { act: 'rename', name: 'Importer' } as const;
    expect(await dispatch({ kind: 'session.organise', workspaceId: 'ws', sessionId: 'S', change }, fine.h)).toEqual({ kind: 'ack' });
    expect(fine.calls).toEqual([['organise', '/ws', 'S', change]]);
    const refusing = host({ organise: () => err({ code: 'run-active', reason: 'It runs.' }) });
    expect(await dispatch({ kind: 'session.organise', workspaceId: 'ws', sessionId: 'S', change: { act: 'archive', archived: true } }, refusing.h)).toEqual({ kind: 'refused', code: 'session.run-active', headline: 'It runs.' });
    expect(await dispatch({ kind: 'session.organise', workspaceId: 'other', sessionId: 'S', change }, fine.h)).toMatchObject({ kind: 'refused', code: 'workspace.not-open' });
  });

  it('clause 1: the sessions of a tree are named while it stands, whichever way its path is spelled, and told once it is gone', async () => {
    const real = realpathSync(mkdtempSync(join(tmpdir(), 'rotaris-holders-')));
    try {
      mkdirSync(join(real, 'ws', 'tree'), { recursive: true });
      symlinkSync(join(real, 'ws'), join(real, 'link'), 'junction');
      const matched: boolean[] = [];
      const h = host({ treeHolders: (_dal: unknown, root: string, path: string, same: (a: string, b: string) => boolean) => { matched.push(same(join(real, 'ws', 'tree'), path), same(join(real, 'ws'), path)); return root === '/ws' ? ['S'] : []; } });
      expect(await dispatch({ kind: 'session.treeHolders', workspaceId: 'ws', path: join(real, 'link', 'tree') }, h.h)).toEqual({ kind: 'session.treeHolders', sessionIds: ['S'] });
      expect(matched).toEqual([true, false]);
      expect(await dispatch({ kind: 'session.treeRemoved', workspaceId: 'ws', sessionIds: ['S'] }, h.h)).toEqual({ kind: 'ack' });
      expect(h.calls).toEqual([['treeRemoved', ['S']]]);
    } finally { rmSync(real, { recursive: true, force: true }); }
  });

  it('twenty moves of the lists are one word to the windows, and a later move is another', () => {
    const clocks = new FakeClock();
    let told = 0;
    const lists = listsPublisher(clocks.timers, () => { told++; });
    for (let i = 0; i < 20; i++) lists.changed();
    expect(told).toBe(0);
    clocks.advance(LISTS_CHANGED_WAIT);
    expect(told).toBe(1);
    clocks.advance(millis(60_000));
    expect(told).toBe(1);
    lists.changed();
    clocks.advance(LISTS_CHANGED_WAIT);
    expect(told).toBe(2);
  });

  it('a session moves the lists when it starts, rests or waits for the user, whoever follows it, and at no other snapshot', () => {
    const clocks = new FakeClock();
    let told = 0;
    const lists = listsPublisher(clocks.timers, () => { told++; });
    const moves = (session: Record<string, unknown>): boolean => {
      const before = told;
      lists.observe({ session: { id: 'S-1', executionStatus: 'running', pendingApprovals: [], pendingQuestions: [], ...session } });
      clocks.advance(LISTS_CHANGED_WAIT);
      return told > before;
    };
    expect(moves({})).toBe(true);
    expect(moves({})).toBe(false);
    expect(moves({ id: 'S-2' })).toBe(true);
    expect(moves({ executionStatus: 'background' })).toBe(false);
    expect(moves({ executionStatus: 'completed' })).toBe(true);
    expect(moves({ executionStatus: 'completed' })).toBe(false);
    lists.observe(null);
    clocks.advance(LISTS_CHANGED_WAIT);
    expect(told).toBe(3);
  });

  it('clause 1: a count is asked of the workspace service for the binding, and no answer is no count', async () => {
    const asked: ServiceAsk[] = [];
    const binding = { worktree_path: '/ws/t', base_revision: 'abc' } as WorktreeBinding;
    const count = (reply: ProcessReply) => unlandedCounter(async (request) => { asked.push(request); return reply; })({ sessionId: asSessionId('S'), workspaceRoot: '/ws', binding });
    expect(await count({ kind: 'worktree.unlandedCounted', files: 3 })).toEqual(ok(3));
    expect(asked).toEqual([{ kind: 'worktree.unlanded', workspaceRoot: '/ws', binding }]);
    expect(await count({ kind: 'worktree.unlandedCounted', files: null, detail: 'bad object' })).toEqual(err('bad object'));
    expect(await count({ kind: 'refused', code: 'x', headline: 'no service' })).toEqual(err('no service'));
  });
});
