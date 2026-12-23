// PD-CONFIG-021: a catalog contains sparse agents.yaml patches, never resolved credentials or server definitions.
import { resolve } from 'node:path';
import { DELEGATION_STRATEGY_NAMES, PERMISSION_PRESETS } from '@rotaris/contracts';
import { redact } from '@rotaris/kernel';
import { MODEL_SLOTS, thinkingKeyOf, REASONING_LEVELS } from './keys.js';
import { isPlainMap, type PlainMap } from './merge.js';
import { readPersonaEntry, permissionModeFallbackOf } from './sections/personas.js';
import type { ProblemSink } from './sections/field.js';

export const PROFILE_FILE = 'run-profiles.json';

export interface RunProfile {
  readonly id: string;
  readonly revision: number;
  readonly name: string;
  readonly agents: PlainMap;
  readonly instructions?: string;
}

export interface ProfileCatalog {
  readonly version: 1;
  readonly profiles: readonly RunProfile[];
  readonly defaultId?: string | null;
  readonly workspaces: Readonly<Record<string, string | null>>;
}

const slots = new Set<string>(['default_persona', ...MODEL_SLOTS]);
const thinking = new Set<string>(MODEL_SLOTS.map(thinkingKeyOf));
const levels = new Set<string>(REASONING_LEVELS);

/** Whether a field, by its path, is one a profile can state: what a session restored with one holds. */
export function inProfileVocabulary(path: readonly string[]): boolean {
  const [head = '', field] = path;
  return slots.has(head) || thinking.has(head) || head === 'personas' || (head === 'runtime' && field === 'permission_mode') || (head === 'rotaris' && field === 'delegation_strategy');
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function safeText(value: string): boolean {
  return redact(value) === value && !/(?:api[_-]?key|password|token|secret|authorization)\s*[:=]\s*\S|Bearer\s+\S|-----BEGIN [^-]*PRIVATE KEY-----/i.test(value);
}

function inspect(value: unknown, depth = 0): void {
  check(depth < 12, 'Profile nesting exceeds the limit');
  if (typeof value === 'string') check(safeText(value), 'Remove credential material from the profile');
  if (Array.isArray(value)) {
    for (const item of value) inspect(item, depth + 1);
  } else if (isPlainMap(value)) {
    for (const [key, item] of Object.entries(value)) {
      check(!Object.hasOwn(Object.prototype, key) && key !== 'prototype' && safeText(key), 'Unsafe profile key');
      inspect(item, depth + 1);
    }
  }
}

function validateAgents(agents: PlainMap): void {
  for (const [key, value] of Object.entries(agents)) {
    if (key === 'runtime') {
      check(isPlainMap(value) && Object.keys(value).length === 1 && PERMISSION_PRESETS.some((v) => v === value['permission_mode']), 'A profile runtime can only restrict permission_mode');
    } else if (key === 'rotaris') {
      check(isPlainMap(value) && Object.keys(value).length === 1 && DELEGATION_STRATEGY_NAMES.some((v) => v === value['delegation_strategy']), 'Invalid profile delegation strategy');
    } else if (slots.has(key)) check(typeof value === 'string' && value.trim(), 'Expected a model or persona reference');
    // Null is a statement, not an omission: the provider's default in place of an inherited strength.
    else if (thinking.has(key)) check(value === null || (typeof value === 'string' && levels.has(value)), 'Invalid profile reasoning');
    else {
      check(key === 'personas' && isPlainMap(value), 'Unsupported profile setting');
      for (const [role, patch] of Object.entries(value)) {
        check(role.trim() && isPlainMap(patch), 'Invalid profile persona');
        check(patch['system_prompt_file'] == null && patch['model_family_variants'] == null, 'Profile prompts must be inline');
        check(permissionModeFallbackOf(patch['permission_mode']) === null, 'Invalid profile permissions');
        const sink: ProblemSink = { errors: [], warnings: [] };
        // Required fields can be inherited. Placeholders are only for checking the sparse patch.
        readPersonaEntry(role, { name: role, model: 'inherited', ...patch }, sink);
        check(!sink.errors.length && !sink.warnings.length, 'Invalid profile persona fields');
      }
    }
  }
}

export function parseRunProfile(value: unknown): RunProfile {
  inspect(value);
  check(isPlainMap(value) && Object.keys(value).every((key) => ['id', 'revision', 'name', 'agents', 'instructions'].includes(key)), 'Invalid profile fields');
  const { id, revision, name, agents, instructions } = value;
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id), 'Invalid profile id');
  check(typeof name === 'string' && name.trim() === name && name.length && name.length <= 100 && name.toLowerCase() !== 'standard' && !/[\r\n]/.test(name), 'Invalid profile name');
  check(typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0, 'Invalid profile revision');
  check(instructions === undefined || typeof instructions === 'string', 'Invalid profile instructions');
  check(isPlainMap(agents), 'Expected profile settings');
  validateAgents(agents);
  return { id, revision, name, agents, ...(instructions === undefined ? {} : { instructions }) };
}

export function parseProfileCatalog(text: string): ProfileCatalog {
  const value: unknown = JSON.parse(text);
  check(isPlainMap(value) && value['version'] === 1 && Array.isArray(value['profiles']) && isPlainMap(value['workspaces']), 'Invalid profile catalog');
  check(Object.keys(value).every((key) => ['version', 'profiles', 'workspaces', 'defaultId'].includes(key)), 'Unknown catalog field');
  const profiles = value['profiles'].map(parseRunProfile);
  const ids = new Set(profiles.map((profile) => profile.id));
  check(ids.size === profiles.length && new Set(profiles.map((profile) => profile.name.toLowerCase())).size === profiles.length, 'Duplicate profile');
  const reference = (id: unknown): string | null => {
    check(id === null || (typeof id === 'string' && ids.has(id)), 'Unknown profile reference');
    return id;
  };
  const roots = new Map<string, string | null>();
  for (const [root, id] of Object.entries(value['workspaces'])) {
    check(root.trim(), 'Missing workspace root');
    const key = resolve(root);
    check(!roots.has(key), 'Duplicate workspace root');
    roots.set(key, reference(id));
  }
  const workspaces = Object.fromEntries(roots);
  return { version: 1, profiles, workspaces, defaultId: reference(value['defaultId'] ?? null) };
}

// undefined inherits; explicit null selects Standard, even when a named default exists.
export function selectRunProfile(catalog: ProfileCatalog, root: string, name?: string | null): RunProfile | null {
  if (name === null) return null;
  const key = resolve(root);
  const id = Object.hasOwn(catalog.workspaces, key) ? catalog.workspaces[key] : catalog.defaultId;
  if (name === undefined && id == null) return null;
  const selected = catalog.profiles.find((p) => name === undefined ? p.id === id : p.name === name);
  if (!selected) throw new Error(unknownProfile(name, catalog.profiles));
  return selected;
}

/** The refusal of a name the catalog does not hold, with those it does: a caller of ACP or MCP sees no list to pick from. */
function unknownProfile(name: string | undefined, profiles: readonly RunProfile[]): string {
  const names = profiles.map((p) => p.name).join(', ');
  return `Unknown run profile${name === undefined ? '' : ` “${name}”`}. Available: ${names === '' ? 'none' : names}.`;
}

export function removeRunProfile(catalog: ProfileCatalog, id: string): ProfileCatalog {
  check(catalog.profiles.some((p) => p.id === id), 'Unknown run profile');
  return {
    version: 1, profiles: catalog.profiles.filter((p) => p.id !== id),
    defaultId: catalog.defaultId === id ? null : catalog.defaultId ?? null,
    workspaces: Object.fromEntries(Object.entries(catalog.workspaces).map(([root, ref]) => [root, ref === id ? null : ref])),
  };
}
