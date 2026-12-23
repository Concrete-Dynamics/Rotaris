import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadConfiguration } from './load.js';
import { chooseRunProfile, exportRunProfile, importRunProfile, loadProfileConfiguration } from './profile-catalog.js';
import { PROFILE_FILE } from './run-profiles.js';

const profile = { id: 'private-id', revision: 2, name: 'Planning', agents: { large_model: 'planner' } };

it('PD-CONFIG-020 loads only the user catalog; unknown selections and malformed catalogs fail closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-'));
  try {
    const opts = { globalDir: root, workspaceRoot: join(root, 'project'), keepIgnored: false, env: {} };
    const base = loadConfiguration(opts);
    expect(base.ok).toBe(true);
    expect(loadProfileConfiguration(opts)).toEqual(base);
    expect(loadProfileConfiguration(opts, 'missing')).toMatchObject({ ok: false, error: { message: 'Unknown run profile “missing”. Available: none.' } });
    const path = join(root, PROFILE_FILE);
    writeFileSync(path, JSON.stringify({ version: 1, profiles: [profile], defaultId: profile.id, workspaces: {} }));
    // A model it names is judged by the run that reaches it (`runReach`), so the load answers with the problem rather than refusing.
    const about = { kind: 'model', name: 'planner' };
    expect(loadProfileConfiguration(opts)).toMatchObject({ ok: true, value: { referentialProblems: expect.arrayContaining([{ about, message: expect.stringContaining('names no configured model') }]) } });
    const models = join(root, 'models.yml');
    writeFileSync(models, 'models:\n  planner: { provider: openai, model_id: test, auth_provider: missing }\n');
    expect(loadProfileConfiguration(opts)).toMatchObject({ ok: true, value: { referentialProblems: expect.arrayContaining([{ about, message: expect.stringContaining('names no authenticated provider') }]) } });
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

it('PD-CONFIG-020 names what a caller could have asked for, and takes an explicit Standard over a catalog it cannot read', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-'));
  try {
    const path = join(root, PROFILE_FILE);
    expect(chooseRunProfile(root, root)).toEqual({ ok: true, name: null, available: [] });
    writeFileSync(path, JSON.stringify({ version: 1, profiles: [profile, { ...profile, id: 'two', name: 'Local' }], defaultId: 'two', workspaces: {} }));
    const available = ['Planning', 'Local'];
    expect(chooseRunProfile(root, root)).toEqual({ ok: true, name: 'Local', available });
    expect(chooseRunProfile(root, root, 'Planning')).toEqual({ ok: true, name: 'Planning', available });
    expect(chooseRunProfile(root, root, null)).toEqual({ ok: true, name: null, available });
    expect(chooseRunProfile(root, root, 'Strong')).toEqual({ ok: false, reason: 'Unknown run profile “Strong”. Available: Planning, Local.' });
    writeFileSync(path, 'not JSON');
    expect(chooseRunProfile(root, root, null)).toEqual({ ok: true, name: null, available: [] });
    for (const requested of [undefined, 'Planning']) expect(chooseRunProfile(root, root, requested)).toEqual({ ok: false, reason: 'Invalid run profile catalog JSON' });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
