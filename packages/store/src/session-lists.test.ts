import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asSessionId, mintWorkspaceId } from '@rotaris/kernel';
import { forgetSpelling, openWorkspaceStore, StoreDal } from './index.js';

/** PD-SESSION-007 clause 8: what the session lists store on the listing record. */
describe('store — v41: a session\u2019s place in the lists (PD-SESSION-007)', () => {
  const sid = asSessionId('S-1');
  const BINDING = JSON.stringify({ worktree_path: '/ws/.rotaris/worktrees/a' });
  let root = '';
  let opened: ReturnType<typeof openWorkspaceStore>;
  let dal: StoreDal;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'rotaris-lists-'));
    opened = openWorkspaceStore(root, mintWorkspaceId('00000000000000000000000000000071'), '/ws');
    dal = new StoreDal(opened.db);
    dal.upsertSession({ session_id: sid, execution_status: 'completed', workspace_root: '/ws', created_at: 't0', updated_at: 't0', worktree: BINDING });
  });
  afterEach(() => { opened.db.close(); forgetSpelling(opened.dir); rmSync(root, { recursive: true, force: true }); });

  const lists = () => {
    const r = dal.getSession(sid)!;
    return { name: r.user_name, title: r.title, pinned: r.pinned, archived: r.archived_at, restored: r.restored_at, files: r.unlanded_files, updated: r.updated_at };
  };
  const fresh = { name: null, title: null, pinned: 0, archived: null, restored: null, files: null, updated: 't0' };

  it('starts unnamed, unpinned, in the lists and unmeasured, and no act moves the update the lists are ordered by', () => {
    expect(lists()).toEqual(fresh);
    dal.setSessionName(sid, 'Importer');
    dal.setSessionPinned(sid, true);
    expect(dal.setUnlandedFiles(sid, BINDING, 3)).toBe(true);
    expect(dal.archiveSession(sid, 't1')).toBe(true);
    expect(lists()).toEqual({ name: 'Importer', title: null, pinned: 1, archived: 't1', restored: null, files: 3, updated: 't0' });
    dal.setSessionName(sid, null);
    dal.setSessionPinned(sid, false);
    expect(lists()).toMatchObject({ name: null, pinned: 0 });
  });

  it('archives once and keeps the date; a user bringing it back is dated, a new prompt bringing it back is not', () => {
    expect(dal.restoreSession(sid, 't1')).toBe(false);
    expect(lists().restored).toBeNull();
    dal.archiveSession(sid, 't1');
    expect(dal.archiveSession(sid, 't2')).toBe(false);
    expect(lists().archived).toBe('t1');
    expect(dal.restoreSession(sid, 't3')).toBe(true);
    expect(lists()).toMatchObject({ archived: null, restored: 't3' });
    dal.archiveSession(sid, 't4');
    dal.restoreSession(sid, null);
    expect(lists()).toMatchObject({ archived: null, restored: null });
  });

  it('stores a count for the binding it was measured on alone, says when the stored one moved, and a new binding is unmeasured', () => {
    expect(dal.setUnlandedFiles(sid, null, 9)).toBe(false);
    expect(dal.setUnlandedFiles(sid, BINDING, 3)).toBe(true);
    expect(dal.setUnlandedFiles(sid, BINDING, 3)).toBe(false);
    expect(lists().files).toBe(3);
    dal.setSessionWorktree(sid, null, 't5');
    expect(lists()).toMatchObject({ files: null, updated: 't5' });
    expect(dal.setUnlandedFiles(sid, BINDING, 3)).toBe(false);
    expect(lists().files).toBeNull();
  });
});
