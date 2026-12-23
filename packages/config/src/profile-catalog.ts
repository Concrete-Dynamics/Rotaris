import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { err, type Result } from '@rotaris/kernel';
import { MODEL_SLOTS } from './keys.js';
import { resolveSlotBase } from './slots.js';
import { canonicaliseRoles, isPlainMap } from './merge.js';
import { loadConfiguration, type LoadedConfiguration, type LoadOptions } from './load.js';
import { parseProfileCatalog, parseRunProfile, PROFILE_FILE, selectRunProfile, type ProfileCatalog, type RunProfile } from './run-profiles.js';
import { parseRunProfileRecord } from './profile-record.js';
import type { FatalLoadReport } from './validate.js';

// PD-CONFIG-020: user-owned catalog only. Never discover an executable configuration in a checkout.
export function readProfileCatalog(globalDir: string): ProfileCatalog {
  let text: string;
  try {
    text = readFileSync(join(globalDir, PROFILE_FILE), 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { version: 1, profiles: [], workspaces: {} };
    throw new Error('Cannot read the run profile catalog');
  }
  try {
    return parseProfileCatalog(text);
  } catch (error) {
    // JSON parser diagnostics can quote the offending input, including a pasted credential.
    if (error instanceof SyntaxError) throw new Error('Invalid run profile catalog JSON');
    throw error;
  }
}

export type ProfileChoice = { readonly ok: true; readonly name: string | null; readonly available: readonly string[] } | { readonly ok: false; readonly reason: string };

/**
 * PD-CONFIG-020 clause 5: the profile a caller's start would take, and the names it could have asked for. Standard asks nothing
 * of the catalog, so one that cannot be read refuses every choice but that.
 */
export function chooseRunProfile(globalDir: string, workspaceRoot: string, requested?: string | null): ProfileChoice {
  try {
    const catalog = readProfileCatalog(globalDir);
    return { ok: true, name: selectRunProfile(catalog, workspaceRoot, requested)?.name ?? null, available: catalog.profiles.map((p) => p.name) };
  } catch (error) {
    if (requested === null) return { ok: true, name: null, available: [] };
    return { ok: false, reason: error instanceof Error ? error.message : 'Cannot read the run profile catalog' };
  }
}

/**
 * PD-CONFIG-020 clause 2: the name a session's profile has now, for a session its agent starts, which runs on the same one. The
 * record says which profile it was, so a rename is followed; one no longer in the catalog keeps its old name, and the start is
 * then refused by it. Null, for a session on Standard, is Standard for the new one too, never the default.
 */
export function inheritedProfileName(globalDir: string, held: { readonly name: string; readonly record: string | null } | null): string | null {
  if (held === null) return null;
  try {
    const { id } = parseRunProfileRecord(held.record ?? '').profile;
    return readProfileCatalog(globalDir).profiles.find((profile) => profile.id === id)?.name ?? held.name;
  } catch {
    return held.name;
  }
}

/** Only launch and preview opt in. Saved-policy readers, including live egress, never resolve a profile. */
export function loadProfileConfiguration(
  opts: Omit<LoadOptions, 'profile'>,
  name?: string | null,
): Result<LoadedConfiguration, FatalLoadReport> {
  let profile: RunProfile | null = null;
  if (name !== null) {
    try {
      profile = selectRunProfile(readProfileCatalog(opts.globalDir), opts.workspaceRoot, name);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Cannot select run profile';
      return err({ file: join(opts.globalDir, PROFILE_FILE), scope: 'global', path: 'profiles', message, kind: 'schema', lines: [message] });
    }
  }
  const result = loadConfiguration({ ...opts, profile });
  if (!result.ok || !profile) return result;
  const cfg = result.value;
  const fail = (path: string, reason: string): Result<LoadedConfiguration, FatalLoadReport> => {
    const message = 'Profile ' + profile.name + ' — ' + path + ': ' + reason;
    return err({ file: join(opts.globalDir, PROFILE_FILE), scope: 'global', path, message, kind: 'schema', lines: [message] });
  };
  const models = new Map<string, string | null>();
  for (const slot of MODEL_SLOTS) {
    if (Object.hasOwn(profile.agents, slot)) models.set(slot, resolveSlotBase(cfg.slots, slot).base);
  }
  const personas = canonicaliseRoles(profile.agents)['personas'];
  if (isPlainMap(personas)) {
    for (const role of Object.keys(personas)) {
      const persona = cfg.personas[role];
      if (!persona) return fail('personas.' + role, 'Unknown persona');
      const path = 'personas.' + role + '.';
      models.set(path + 'model', persona.model);
      if (persona.summary_model) models.set(path + 'summary_model', persona.summary_model);
      if (persona.fallback_model) models.set(path + 'fallback_model', persona.fallback_model);
    }
  }
  for (const [path, model] of models) {
    if (!model || !Object.hasOwn(cfg.models, model)) return fail(path, 'Configure the missing model in Settings → Models: ' + (model ?? 'unresolved'));
    const provider = cfg.models[model]?.auth_provider;
    if (provider && !cfg.authenticatedProviders.includes(provider)) return fail(path, 'Sign in to ' + provider + ' in Settings → Models');
  }
  return result;
}

/** Export just the sparse portable content. Identity, defaults and workspace paths belong to the receiving user. */
export function exportRunProfile(profile: RunProfile): string {
  const { name, agents, instructions } = parseRunProfile(profile);
  return JSON.stringify({ version: 1, name, agents, instructions }, null, 2);
}

export function importRunProfile(text: string, id: string): RunProfile {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('Invalid run profile JSON');
  }
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1 || 'id' in value || 'revision' in value) {
    throw new Error('Invalid portable run profile');
  }
  const { version: _version, ...payload } = value;
  return parseRunProfile({ ...payload, id, revision: 1 });
}
