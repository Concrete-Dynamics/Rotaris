import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadConfiguration } from './load.js';
import { exportRunProfile, importRunProfile, loadProfileConfiguration } from './profile-catalog.js';
import { PROFILE_FILE } from './run-profiles.js';

const profile = { id: 'private-id', revision: 2, name: 'Planning', agents: { large_model: 'planner' } };

it('PD-CONFIG-020 loads only the user catalog; unknown selections and malformed catalogs fail closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-'));
  try {
    const opts = { globalDir: root, workspaceRoot: join(root, 'project'), keepIgnored: false, env: {} };
    const base = loadConfiguration(opts);
    expect(base.ok).toBe(true);
    expect(loadProfileConfiguration(opts)).toEqual(base);
    expect(loadProfileConfiguration(opts, 'missing')).toMatchObject({ ok: false, error: { message: 'Unknown run profile' } });
    const path = join(root, PROFILE_FILE);
    writeFileSync(path, JSON.stringify({ version: 1, profiles: [profile], defaultId: profile.id, workspaces: {} }));
    expect(loadProfileConfiguration(opts)).toMatchObject({ ok: false, error: { path: 'large_model' } });
    const models = join(root, 'models.yml');
    writeFileSync(models, 'models:\n  planner: { provider: openai, model_id: test, auth_provider: missing }\n');
    expect(loadProfileConfiguration(opts)).toMatchObject({ ok: false, error: { message: expect.stringContaining('Sign in') } });
    writeFileSync(models, 'models:\n  planner: { provider: openai, model_id: test }\n');
    expect(loadProfileConfiguration(opts)).toMatchObject({ ok: true, value: { slots: { large_model: 'planner' } } });
    rmSync(models);
    expect(loadConfiguration(opts)).toEqual(base);
    writeFileSync(path, 'password=example');
    expect(loadProfileConfiguration(opts)).toMatchObject({ ok: false, error: { message: 'Invalid run profile catalog JSON' } });
    expect(loadProfileConfiguration(opts, null)).toEqual(base);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('PD-CONFIG-020 round-trips sparse data with fresh identity and rejects unsafe input in both directions', () => {
  const text = exportRunProfile(profile);
  expect(text).not.toContain(profile.id);
  expect(importRunProfile(text, 'new')).toEqual({ ...profile, id: 'new', revision: 1 });
  expect(() => exportRunProfile({ ...profile, instructions: 'token=example' })).toThrow();
  expect(() => importRunProfile(JSON.stringify({ version: 1, name: 'Test', agents: { hooks: {} } }), 'new')).toThrow();
  expect(() => importRunProfile(JSON.stringify({ version: 1, ...profile }), 'new')).toThrow();
});
