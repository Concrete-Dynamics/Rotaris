import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

it('PD-CONFIG-020 creates, duplicates, renames and deletes without rewriting user YAML', () => {
  const dir = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    const read = () => readProfileCatalog(dir);
    const stampFor = (operation: Parameters<typeof writeProfileChange>[2]['operation']): string => {
      const name = operation.kind === 'put' ? operation.original : operation.kind === 'delete' ? operation.name : undefined;
      return profileStamp(read().profiles.find((p) => p.name === name) ?? read());
    };
    const save = (operation: Parameters<typeof writeProfileChange>[2]['operation']) =>
      writeProfileChange(dir, dir, { stamp: stampFor(operation), operation });
    const text = (name: string) => JSON.stringify({ version: 1, name, agents: { medium_model: 'planner' } });
    save({ kind: 'put', portable: text('One') });
    save({ kind: 'put', portable: text('Two') });
    expect(read().profiles[0]?.id).not.toBe(read().profiles[1]?.id);
    save({ kind: 'default', scope: 'global', name: 'Two' });
    save({ kind: 'default', scope: 'workspace', name: 'One' });
    save({ kind: 'put', original: 'One', portable: text('Three') });
    expect(selectRunProfile(read(), dir)).toMatchObject({ name: 'Three', revision: 2 });
    expect(() => save({ kind: 'put', portable: text('Two') })).toThrow();
    expect(() => save({ kind: 'put', portable: text('password=bad') })).toThrow();
    save({ kind: 'delete', name: 'Three', confirmed: true });
    expect(selectRunProfile(read(), dir)).toBeNull();
    expect(selectRunProfile(read(), join(dir, 'other'))?.name).toBe('Two');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('PD-CONFIG-020 recovers a malformed catalog without losing bytes or resetting a valid catalog', () => {
  const dir = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    writeFileSync(join(dir, PROFILE_FILE), 'invalid JSON');
    const recover = () => writeProfileChange(dir, dir, { stamp: '', operation: { kind: 'repair', confirmed: true } });
    recover();
    expect(readProfileCatalog(dir).profiles).toEqual([]);
    const backup = readdirSync(dir).find((file) => file.startsWith(PROFILE_FILE + '.invalid-'));
    expect(readFileSync(join(dir, backup!), 'utf8')).toBe('invalid JSON');
    expect(recover).toThrow('already valid');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('PD-CONFIG-020 never reclaims a live profile writer', () => {
  const dir = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    const lock = join(dir, PROFILE_FILE + '.lock');
    const holder = String(process.pid) + '-00000000-0000-0000-0000-000000000000';
    mkdirSync(join(lock, holder), { recursive: true });
    expect(() => writeProfileChange(dir, dir, { stamp: '', operation: { kind: 'repair', confirmed: true } })).toThrow('busy');
    expect(readdirSync(lock)).toEqual([holder]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('PD-CONFIG-020 a draft stands against its own profile: a new default elsewhere keeps it, a change of that profile refuses it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    const read = () => readProfileCatalog(dir);
    const text = (name: string, model = 'a') => JSON.stringify({ version: 1, name, agents: { medium_model: model } });
    const put = (stamp: string, portable: string, original?: string) => writeProfileChange(dir, dir, { stamp, operation: { kind: 'put', portable, ...(original === undefined ? {} : { original }) } });
    put('', text('One'));
    const draft = profileStamp(read().profiles[0]!);
    // Another window: a second profile, and a default.
    put('', text('Two'));
    writeProfileChange(dir, dir, { stamp: profileStamp(read()), operation: { kind: 'default', scope: 'global', name: 'One' } });
    put(draft, text('One', 'b'), 'One');
    expect(read().profiles[0]).toMatchObject({ revision: 2, agents: { medium_model: 'b' } });
    expect(() => put(draft, text('One', 'c'), 'One')).toThrow('That profile changed elsewhere');
    expect(() => writeProfileChange(dir, dir, { stamp: draft, operation: { kind: 'delete', name: 'One', confirmed: true } })).toThrow('That profile changed elsewhere');
    expect(() => put(draft, text('Three'), 'Gone')).toThrow('renamed or deleted elsewhere');
    expect(read().profiles.map((p) => p.name)).toEqual(['One', 'Two']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('PD-CONFIG-020 an ownerless lock and a dead writer\'s are taken over, and nothing is left behind', () => {
  const dir = mkdtempSync(join(tmpdir(), 'profiles-'));
  try {
    const lock = join(dir, PROFILE_FILE + '.lock');
    const put = (name: string) => writeProfileChange(dir, dir, { stamp: '', operation: { kind: 'put', portable: JSON.stringify({ version: 1, name, agents: {} }) } });
    // What a crash between the two directories left; every later write then read "busy".
    mkdirSync(lock);
    put('One');
    const ended = spawnSync(process.execPath, ['-e', '']).pid;
    mkdirSync(join(lock, `${ended}-00000000-0000-0000-0000-000000000000`), { recursive: true });
    put('Two');
    expect(readProfileCatalog(dir).profiles.map((p) => p.name)).toEqual(['One', 'Two']);
    expect(readdirSync(dir)).toEqual([PROFILE_FILE]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
