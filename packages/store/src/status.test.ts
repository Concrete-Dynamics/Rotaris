import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asSessionId, mintWorkspaceId } from '@rotaris/kernel';
import {
  CURRENT_SCHEMA_VERSION,
  establishWorkspaceId,
  forgetSpelling,
  openWorkspaceStore,
  readStoreStatus,
  SESSIONS_DIR,
  StoreDal,
  storeDir,
  storeFile,
} from './index.js';

let root: string;
let ws: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'rotaris-store-status-'));
  ws = mkdtempSync(join(tmpdir(), 'rotaris-ws-status-'));
});

afterEach(() => {
  for (const dir of [root, ws]) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      /* scratch cleanup on Windows */
    }
  }
});

describe('PD-SESSION-006 — readStoreStatus read-only store telemetry', () => {
  it('measures schema, journal mode, session/checkpoint/event peaks, logs, displaced copies, and active worktrees on an open store', () => {
    const ident = establishWorkspaceId(ws);
    if (ident.state !== 'readable') throw new Error('expected readable workspace id');
    const id = ident.id;
    const open = openWorkspaceStore(root, id, ws);
    try {
      const dal = new StoreDal(open.db);
      const s1 = asSessionId('S-status-1');
      const s2 = asSessionId('S-status-2');
      dal.upsertSession({
        session_id: s1,
        execution_status: 'completed',
        workspace_root: ws,
        created_at: '2026-12-12T10:00:00.000Z',
        updated_at: '2026-12-12T10:05:00.000Z',
        worktree: JSON.stringify({ path: join(ws, '.rotaris', 'worktrees', 'wt-a'), branch: 'rotaris/s1' }),
      });
      dal.upsertSession({
        session_id: s2,
        execution_status: 'completed',
        workspace_root: ws,
        created_at: '2026-12-12T10:10:00.000Z',
        updated_at: '2026-12-12T10:15:00.000Z',
      });

      for (let seq = 1; seq <= 3; seq++) {
        dal.insertCheckpoint({
          session_id: s1,
          sequence: seq,
          ref: `refs/rotaris/checkpoints/${s1}/${seq}`,
          commit_id: '0123456789abcdef0123456789abcdef01234567',
          created_at: '2026-12-12T10:01:00.000Z',
          iteration: seq,
          child_name: '',
          files: '["README.md"]',
          kind: 'turn',
        });
      }
      dal.insertCheckpoint({
        session_id: s2,
        sequence: 1,
        ref: `refs/rotaris/checkpoints/${s2}/1`,
        commit_id: 'fedcba9876543210fedcba9876543210fedcba98',
        created_at: '2026-12-12T10:11:00.000Z',
        iteration: 1,
        child_name: '',
        files: '[]',
        kind: 'turn',
      });

      for (let ord = 1; ord <= 2; ord++) {
        dal.insertEvent(s1, ord, 'status', '2026-12-12T10:01:00.000Z', 1, 1, '{"k":"status"}');
      }
      for (let ord = 1; ord <= 5; ord++) {
        dal.insertEvent(s2, ord, 'status', '2026-12-12T10:11:00.000Z', 1, 1, '{"k":"status"}');
      }

      const sessionsRoot = join(storeDir(root, id), SESSIONS_DIR);
      mkdirSync(join(sessionsRoot, s1), { recursive: true });
      mkdirSync(join(sessionsRoot, s2), { recursive: true });
      writeFileSync(join(sessionsRoot, s1, 'session.log'), 'alpha\n');
      writeFileSync(join(sessionsRoot, s2, 'session.log'), 'beta-line\n');

      mkdirSync(join(root, `${id}.displaced-2026-12-11T00-00-00-000Z`), { recursive: true });
      mkdirSync(join(root, `${id}.displaced-2026-12-12T00-00-00-000Z`), { recursive: true });
      mkdirSync(join(root, `${mintWorkspaceId('000000000000000000000000000000aa')}.displaced-2026-12-12T00-00-00-000Z`), { recursive: true });

      mkdirSync(join(ws, '.rotaris', 'worktrees', 'wt-a'), { recursive: true });
      mkdirSync(join(ws, '.rotaris', 'worktrees', 'wt-b'), { recursive: true });
      mkdirSync(join(ws, '.rotaris', 'worktrees', '.ignored'), { recursive: true });

      const dalMetrics = dal.storeMetrics();
      expect(dalMetrics).toEqual({
        sessionCount: 2,
        isolatedSessionCount: 1,
        maxCheckpointsPerSession: 3,
        maxEventsPerSession: 5,
      });

      const status = readStoreStatus({
        workspacesRoot: root,
        workspaceRoot: ws,
        open,
        worktreeStorageSubpath: 'worktrees',
      });

      expect(status.workspaceId).toBe(id);
      expect(status.storeHealth).toBe('healthy');
      expect(status.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(status.journalMode).toBe('WAL');
      expect(status.storeBytes).toBeGreaterThan(0);
      expect(status.sessionCount).toBe(2);
      expect(status.isolatedSessionCount).toBe(1);
      expect(status.maxCheckpointsPerSession).toBe(3);
      expect(status.maxEventsPerSession).toBe(5);
      expect(status.activeWorktrees).toBe(2);
      expect(status.sessionLogCount).toBe(2);
      expect(status.sessionLogBytes).toBe(Buffer.byteLength('alpha\n') + Buffer.byteLength('beta-line\n'));
      expect(status.displacedCopies).toBe(2);
      expect(status.activeRuns).toBe(0);
    } finally {
      open.db.close();
      forgetSpelling(open.dir);
    }
  });

  it('never creates or opens a missing or corrupt held store while still counting displaced copies and worktrees (REQ-SESSION-202)', () => {
    const ident = establishWorkspaceId(ws);
    if (ident.state !== 'readable') throw new Error('expected readable workspace id');
    const id = ident.id;
    const place = storeDir(root, id);
    mkdirSync(place, { recursive: true });
    writeFileSync(join(place, 'origin.txt'), `${ws}\n`);
    mkdirSync(join(root, `${id}.displaced-2026-12-12T01-00-00-000Z`), { recursive: true });
    mkdirSync(join(ws, '.rotaris', 'custom-trees', 'wt-1'), { recursive: true });

    const missing = readStoreStatus({
      workspacesRoot: root,
      workspaceRoot: ws,
      open: null,
      worktreeStorageSubpath: 'custom-trees',
      held: 'missing',
    });

    expect(missing.workspaceId).toBe(id);
    expect(missing.storeHealth).toBe('missing');
    expect(missing.schemaVersion).toBeNull();
    expect(missing.journalMode).toBeNull();
    expect(missing.sessionCount).toBe(0);
    expect(missing.maxCheckpointsPerSession).toBe(0);
    expect(missing.maxEventsPerSession).toBe(0);
    expect(missing.displacedCopies).toBe(1);
    expect(missing.activeWorktrees).toBe(1);
    expect(existsSync(storeFile(root, id))).toBe(false);

    const corrupt = readStoreStatus({
      workspacesRoot: root,
      workspaceRoot: ws,
      open: null,
      worktreeStorageSubpath: 'custom-trees',
      held: 'corrupt',
    });
    expect(corrupt.storeHealth).toBe('corrupt');
    expect(corrupt.schemaVersion).toBeNull();
    expect(corrupt.journalMode).toBeNull();
    expect(existsSync(storeFile(root, id))).toBe(false);
  });

  it('returns safe zeroes for an unopened or blank workspace and refuses path-escaping worktree subpaths', () => {
    const empty = readStoreStatus({
      workspacesRoot: root,
      workspaceRoot: '',
      open: null,
      worktreeStorageSubpath: '../outside',
    });
    expect(empty).toEqual({
      workspaceId: null,
      storeHealth: 'unopened',
      schemaVersion: null,
      journalMode: null,
      storeBytes: 0,
      sessionCount: 0,
      isolatedSessionCount: 0,
      maxCheckpointsPerSession: 0,
      maxEventsPerSession: 0,
      activeWorktrees: 0,
      sessionLogBytes: 0,
      sessionLogCount: 0,
      displacedCopies: 0,
      activeRuns: 0,
    });
  });
});
