// PD-CONFIG-020: workspace-service writer. Serialize across workspace processes before comparing revisions.
import { createHash } from 'node:crypto';
import { mkdirSync, rmdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { DesktopSavePayload } from '@rotaris/contracts';
import { replaceDocumentSync } from '@rotaris/platform';
import { readProfileCatalog } from './profile-catalog.js';
import { parseProfileCatalog, PROFILE_FILE, selectRunProfile, type ProfileCatalog } from './run-profiles.js';

export function profileStamp(catalog: ProfileCatalog): string {
  return createHash('sha256').update(JSON.stringify(catalog)).digest('hex');
}

type Change = NonNullable<DesktopSavePayload['profileChange']>;
function edit(catalog: ProfileCatalog, root: string, op: Change['operation']): ProfileCatalog {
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
  try { mkdirSync(lock); } catch { throw new Error('Profile catalog busy. Reload Settings and try again.'); }
  try {
    const current = readProfileCatalog(dir);
    if (profileStamp(current) !== change.stamp) throw new Error('Profiles changed. Reload Settings before saving.');
    const next = parseProfileCatalog(JSON.stringify(edit(current, root, change.operation)));
    const written = replaceDocumentSync(path, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
    if (!written.ok) throw new Error('Cannot write the profile catalog.');
  } finally { rmdirSync(lock); }
}
