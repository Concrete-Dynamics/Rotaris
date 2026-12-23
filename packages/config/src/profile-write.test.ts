import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readProfileCatalog } from './profile-catalog.js';
import { profileStamp, writeProfileChange } from './profile-write.js';
import { PROFILE_FILE, selectRunProfile } from './run-profiles.js';

it('PD-CONFIG-020 persists Standard separately from inheritance and refuses stale writes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    const profile = { id: 'one', name: 'Planning', revision: 1, agents: {} };
    writeFileSync(join(dir, PROFILE_FILE), JSON.stringify({ version: 1, profiles: [profile], workspaces: {} }));
    const read = () => readProfileCatalog(dir);
    const stamp = profileStamp(read());
    writeProfileChange(dir, dir, { stamp, operation: { kind: 'default', scope: 'global', name: 'Planning' } });
    expect(() => writeProfileChange(dir, dir, { stamp, operation: { kind: 'default', scope: 'workspace' } })).toThrow('changed');
    writeProfileChange(dir, dir, { stamp: profileStamp(read()), operation: { kind: 'default', scope: 'workspace', name: null } });
    expect(selectRunProfile(read(), dir)).toBeNull();
    expect(selectRunProfile(read(), join(dir, 'other'))).toEqual(profile);
    writeProfileChange(dir, dir, { stamp: profileStamp(read()), operation: { kind: 'default', scope: 'workspace' } });
    expect(selectRunProfile(read(), dir)).toEqual(profile);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
