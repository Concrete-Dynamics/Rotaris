// PD-CONFIG-020: workspace-service writer. Serialize across workspace processes before comparing revisions.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { DesktopSavePayload } from '@rotaris/contracts';
import { probePid, replaceDocumentSync } from '@rotaris/platform';
import { importRunProfile, readProfileCatalog } from './profile-catalog.js';
import { removeRunProfile, parseProfileCatalog, PROFILE_FILE, selectRunProfile, type ProfileCatalog } from './run-profiles.js';

export function profileStamp(catalog: ProfileCatalog): string {
  return createHash('sha256').update(JSON.stringify(catalog)).digest('hex');
}

type Change = NonNullable<DesktopSavePayload['profileChange']>;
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
  const lock = path + '.lock';
  // A unique owner directory lets only one contender remove a dead holder; it cannot remove a successor.
  const owner = join(lock, String(process.pid) + '-' + randomUUID());
  try {
    try { mkdirSync(lock); } catch {
      const entries = readdirSync(lock);
      const old = entries[0] ?? '';
      const pid = Number(old.split('-')[0]);
      if (entries.length !== 1 || !/^[1-9]\d*-[0-9a-f-]{36}$/.test(old) || pid > 2147483647 || probePid(pid) !== 'dead') throw new Error('busy');
      rmdirSync(join(lock, old));
      rmdirSync(lock);
      mkdirSync(lock);
    }
    mkdirSync(owner);
  } catch { throw new Error('Profile catalog busy. Reload Settings and try again.'); }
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
    if (profileStamp(current) !== change.stamp) throw new Error('Profiles changed. Reload Settings before saving.');
    const next = parseProfileCatalog(JSON.stringify(edit(current, root, change.operation)));
    const written = replaceDocumentSync(path, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
    if (!written.ok) throw new Error('Cannot write the profile catalog.');
  } finally { rmdirSync(owner); rmdirSync(lock); }
}
