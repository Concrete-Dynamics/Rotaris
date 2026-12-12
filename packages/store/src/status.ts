import { readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { WorkspaceId } from '@rotaris/kernel';
import { WORKSPACE_SCOPE_DIR } from '@rotaris/platform';
import { readOpenStoreMetrics } from './dal.js';
import { ORIGIN_FILE, SESSIONS_DIR, STORE_FILE, storeDir } from './layout.js';
import { readWorkspaceId, type ResolvedStore } from './resolve.js';

/**
 * PD-SESSION-006 (R-149): read-only observed status of a workspace's session store for Settings › Session store.
 *
 * Strictly read-only: NEVER creates or opens a SQLite file on disk. When `open` is supplied (the workspace service's
 * already-open healthy handle) and `held` is absent, SQLite schema version, journal mode and aggregate session/checkpoint/
 * event counts are queried from `open.db`. Filesystem sizes, session logs, displaced copies and active worktree folders
 * are measured defensively so missing or unreadable paths read as zero rather than throwing.
 */
export interface StoreStatusData {
  readonly workspaceId: string | null;
  readonly storeHealth: 'healthy' | 'missing' | 'corrupt' | 'unopened';
  readonly schemaVersion: number | null;
  readonly journalMode: string | null;
  readonly storeBytes: number;
  readonly sessionCount: number;
  readonly isolatedSessionCount: number;
  readonly maxCheckpointsPerSession: number;
  readonly maxEventsPerSession: number;
  readonly activeWorktrees: number;
  readonly sessionLogBytes: number;
  readonly sessionLogCount: number;
  readonly displacedCopies: number;
  readonly activeRuns: number;
}

export interface ReadStoreStatusInput {
  readonly workspacesRoot: string;
  readonly workspaceRoot: string;
  readonly open: ResolvedStore | null;
  readonly worktreeStorageSubpath: string;
  readonly held?: 'missing' | 'corrupt' | undefined;
}

const SESSION_LOG_FILENAME = 'session.log';

function fileSizeOrZero(path: string): number {
  try {
    const st = statSync(path);
    return st.isFile() ? st.size : 0;
  } catch {
    return 0;
  }
}

function directoryBytes(dir: string): number {
  let total = 0;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) total += directoryBytes(full);
    else if (entry.isFile()) total += fileSizeOrZero(full);
  }
  return total;
}

function sessionLogStats(sessionsRoot: string): { readonly bytes: number; readonly count: number } {
  let bytes = 0;
  let count = 0;
  let entries;
  try {
    entries = readdirSync(sessionsRoot, { withFileTypes: true });
  } catch {
    return { bytes: 0, count: 0 };
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const logPath = join(sessionsRoot, entry.name, SESSION_LOG_FILENAME);
    try {
      const st = statSync(logPath);
      if (st.isFile()) {
        count += 1;
        bytes += st.size;
      }
    } catch {
      /* session has no log file yet */
    }
  }
  return { bytes, count };
}

function countDisplacedCopies(workspacesRoot: string, id: WorkspaceId): number {
  const prefix = `${id}.displaced-`;
  let count = 0;
  try {
    for (const entry of readdirSync(workspacesRoot)) {
      if (entry.startsWith('.')) continue;
      if (entry.startsWith(prefix)) count += 1;
    }
  } catch {
    return 0;
  }
  return count;
}

function countWorktreeDirs(workspaceRoot: string, subpath: string): number {
  if (workspaceRoot.trim() === '') return 0;
  const sub = subpath.trim() === '' ? 'worktrees' : subpath.trim();
  if (isAbsolute(sub) || /^[\\/]/.test(sub) || /^[A-Za-z]:/.test(sub) || sub.split(/[\\/]/).includes('..')) return 0;
  const rotaris = resolve(workspaceRoot, WORKSPACE_SCOPE_DIR);
  const target = resolve(rotaris, sub);
  const rel = relative(rotaris, target);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return 0;
  try {
    return readdirSync(target, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).length;
  } catch {
    return 0;
  }
}

export function readStoreStatus(input: ReadStoreStatusInput): StoreStatusData {
  const { workspacesRoot, workspaceRoot, open, worktreeStorageSubpath, held } = input;
  let id: WorkspaceId | null = open?.id ?? null;
  if (id === null && workspaceRoot.trim() !== '') {
    const read = readWorkspaceId(workspaceRoot);
    if (read.state === 'readable') id = read.id;
  }

  const storeHealth: StoreStatusData['storeHealth'] = held === 'missing'
    ? 'missing'
    : held === 'corrupt'
      ? 'corrupt'
      : open !== null
        ? 'healthy'
        : 'unopened';

  let schemaVersion: number | null = null;
  let journalMode: string | null = null;
  let sessionCount = 0;
  let isolatedSessionCount = 0;
  let maxCheckpointsPerSession = 0;
  let maxEventsPerSession = 0;

  if (open !== null && held === undefined) {
    try {
      const uv = Number(open.db.pragma('user_version', { simple: true }));
      schemaVersion = Number.isInteger(uv) && uv >= 0 ? uv : null;
      const jm = open.db.pragma('journal_mode', { simple: true });
      journalMode = typeof jm === 'string' && jm.trim() !== '' ? jm.trim().toUpperCase() : null;
      const metrics = readOpenStoreMetrics(open.db);
      sessionCount = metrics.sessionCount;
      isolatedSessionCount = metrics.isolatedSessionCount;
      maxCheckpointsPerSession = metrics.maxCheckpointsPerSession;
      maxEventsPerSession = metrics.maxEventsPerSession;
    } catch {
      /* never throw from a read-only status inspection */
    }
  }

  let storeBytes = 0;
  let sessionLogBytes = 0;
  let sessionLogCount = 0;
  let displacedCopies = 0;

  if (id !== null) {
    const dir = storeDir(workspacesRoot, id);
    const sessionsRoot = join(dir, SESSIONS_DIR);
    storeBytes = fileSizeOrZero(join(dir, STORE_FILE))
      + fileSizeOrZero(join(dir, `${STORE_FILE}-wal`))
      + fileSizeOrZero(join(dir, `${STORE_FILE}-shm`))
      + fileSizeOrZero(join(dir, ORIGIN_FILE))
      + directoryBytes(sessionsRoot);
    const logs = sessionLogStats(sessionsRoot);
    sessionLogBytes = logs.bytes;
    sessionLogCount = logs.count;
    displacedCopies = countDisplacedCopies(workspacesRoot, id);
  }

  const activeWorktrees = countWorktreeDirs(workspaceRoot, worktreeStorageSubpath);

  return {
    workspaceId: id,
    storeHealth,
    schemaVersion,
    journalMode,
    storeBytes,
    sessionCount,
    isolatedSessionCount,
    maxCheckpointsPerSession,
    maxEventsPerSession,
    activeWorktrees,
    sessionLogBytes,
    sessionLogCount,
    displacedCopies,
    activeRuns: 0,
  };
}
