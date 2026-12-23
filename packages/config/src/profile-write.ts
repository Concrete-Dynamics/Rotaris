// PD-CONFIG-021: workspace-service writer. Serialize across workspace processes before comparing revisions.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, renameSync, rmdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { DesktopSavePayload } from '@rotaris/contracts';
import { probePid, replaceDocumentSync } from '@rotaris/platform';
import { importRunProfile, readProfileCatalog } from './profile-catalog.js';
import { removeRunProfile, parseProfileCatalog, PROFILE_FILE, selectRunProfile, type ProfileCatalog, type RunProfile } from './run-profiles.js';

type Change = NonNullable<DesktopSavePayload['profileChange']>;

/** What a change was made against: the whole catalog for a default, the one profile for an edit or a deletion of it. */
export function profileStamp(state: ProfileCatalog | RunProfile): string {
  return createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

/**
 * A draft stands against its own profile alone, so another window's new default or other profile does not cost the user the
 * draft. A new profile stands against nothing: its name is checked with the catalog it joins.
 */
function checkCurrent(catalog: ProfileCatalog, change: Change): void {
  const op = change.operation;
  if (op.kind === 'put' && op.original === undefined) return;
  const name = op.kind === 'put' ? op.original : op.kind === 'delete' ? op.name : undefined;
  const held = name === undefined ? catalog : catalog.profiles.find((p) => p.name === name);
  if (held === undefined) throw new Error('That profile was renamed or deleted elsewhere. Reload Settings before saving.');
  if (profileStamp(held) !== change.stamp) throw new Error(name === undefined ? 'Profiles changed. Reload Settings before saving.' : 'That profile changed elsewhere. Reload Settings before saving.');
}

const errno = (error: unknown): string => (error instanceof Error && 'code' in error ? String(error.code) : '');

/**
 * The lock is a directory holding one directory named for its owner. It is built aside and renamed into place, so no crash
 * leaves a lock without an owner to ask about; one that is empty was left by an earlier build or a release cut short, and is
 * nobody's. The answer releases it.
 */
function claimLock(lock: string): () => void {
  const owner = `${process.pid}-${randomUUID()}`;
  const aside = `${lock}-${randomUUID()}`;
  mkdirSync(join(aside, owner), { recursive: true });
  const claim = (): void => {
    // Removes an empty lock and nothing else: a held one refuses.
    try { rmdirSync(lock); } catch (error) { if (errno(error) !== 'ENOENT') throw error; }
    renameSync(aside, lock);
  };
  try {
    try { claim(); } catch {
      // Only one contender can remove a dead holder's directory, and it cannot remove a successor's.
      const entries = readdirSync(lock);
      const holder = entries[0] ?? '';
      const pid = Number(holder.split('-')[0]);
      if (entries.length !== 1 || !/^[1-9]\d*-[0-9a-f-]{36}$/.test(holder) || pid > 2147483647 || probePid(pid) !== 'dead') throw new Error('busy');
      rmdirSync(join(lock, holder));
      claim();
    }
  } catch {
    rmSync(aside, { recursive: true, force: true });
    throw new Error('Profile catalog busy. Reload Settings and try again.');
  }
  return () => {
    rmdirSync(join(lock, owner));
    // Empty now, so a waiting writer may already have taken its place.
    try { rmdirSync(lock); } catch { /* It is that writer's. */ }
  };
}

function edit(catalog: ProfileCatalog, root: string, op: Change['operation']): ProfileCatalog {
  if (op.kind === 'repair') throw new Error('Catalog is already valid.');
  if (op.kind === 'delete') {
    const target = selectRunProfile(catalog, root, op.name);
    if (!op.confirmed || !target) throw new Error('Confirm profile deletion.');
    return removeRunProfile(catalog, target.id);
  }
  if (op.kind === 'put') {
    const previous = op.original === undefined ? null : selectRunProfile(catalog, root, op.original);
    const draft = importRunProfile(op.portable, previous?.id ?? randomUUID());
    const profiles = previous
      ? catalog.profiles.map((p) => p.id === previous.id ? { ...draft, revision: previous.revision + 1 } : p)
      : [...catalog.profiles, draft];
    return { ...catalog, profiles };
  }
  const id = op.name == null ? null : selectRunProfile(catalog, root, op.name)?.id ?? null;
  if (op.scope === 'global') return { ...catalog, defaultId: id };
  const workspaces = { ...catalog.workspaces };
  if (op.name === undefined) delete workspaces[resolve(root)];
  else workspaces[resolve(root)] = id;
  return { ...catalog, workspaces };
}

export function writeProfileChange(dir: string, root: string, change: Change): void {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, PROFILE_FILE);
  const release = claimLock(path + '.lock');
  try {
    if (change.operation.kind === 'repair' && change.operation.confirmed) {
      // Only a still-invalid catalog can be moved. Never overwrite another writer's repair or discard its bytes.
      try { readProfileCatalog(dir); } catch {
        renameSync(path, path + '.invalid-' + randomUUID());
        return;
      }
      throw new Error('Catalog is already valid. Reload Settings.');
    }
    const current = readProfileCatalog(dir);
    checkCurrent(current, change);
    const next = parseProfileCatalog(JSON.stringify(edit(current, root, change.operation)));
    const written = replaceDocumentSync(path, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
    if (!written.ok) throw new Error('Cannot write the profile catalog.');
  } finally { release(); }
}
