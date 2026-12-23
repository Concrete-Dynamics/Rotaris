// PD-CONFIG-020: how a selected profile, or the one a session was started with, joins the scope files' layers.
import { BUILT_IN_COORDINATOR_ONLY_ROLES, declaredToolsOf, DELEGATION_STRATEGY_NAMES, isDelegationTarget, PERMISSION_PRESETS, presetRank, type DelegationStrategyName } from '@rotaris/contracts';
import { canonicaliseRoles, clonePlain, isPlainMap, mergeLayers, type Layer, type PlainMap } from './merge.js';
import { keyClass } from './keys.js';
import { parseRunProfile, type RunProfile } from './run-profiles.js';

/** The scope files' own assignments for each role, kept so a later run can tell a withdrawal from an unchanged file. */
export type ProfileBase = Readonly<Record<string, PlainMap>>;

/** What a session holds of its profile (`profile-record.ts` writes and reads it). */
export interface SavedRunProfile {
  /** Identity, instructions and the effective settings of the launch, in the profile vocabulary. */
  readonly profile: RunProfile;
  readonly base: ProfileBase;
  readonly origins: Readonly<Record<string, string>>;
  /** Each model key's identity: provider, model id, endpoint and sign-in provider, digested. */
  readonly models: Readonly<Record<string, string>>;
  /** The composed instructions exactly as the first run's agents were given them. */
  readonly instructions: string;
}

export interface ProfileLayer {
  readonly metadata: Omit<RunProfile, 'agents'>;
  readonly patch: PlainMap;
  readonly base: ProfileBase;
  readonly strategy: DelegationStrategyName | null;
  readonly warnings: readonly string[];
}

const ASSIGNMENTS = ['tools', 'custom_tools', 'mcp_servers', 'mcp_tools', 'delegates_to', 'tool_restrictions'] as const;

const fields = (value: unknown): PlainMap => (isPlainMap(value) ? value : {});
const names = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

/** What a file grants for one field; null grants everything. */
type Grant = ReadonlySet<string> | null;
const setOf = (value: unknown): Grant => new Set(names(value));
/** An absent list restricts nothing (`mcp_tools`, `tool_restrictions`); an empty one grants nothing. */
const listed = (value: unknown): Grant => (Array.isArray(value) ? new Set(names(value)) : null);
/** OQ-229: a `delegates_to` that names nobody restricts nothing. */
const targets = (value: unknown): Grant => (names(value).length > 0 ? new Set(names(value)) : null);

/** A withdrawal is something the files granted at launch and no longer grant. What only the profile granted is not theirs to miss. */
function withdrawn(before: Grant, now: Grant, item: string): boolean {
  return now !== null && !now.has(item) && (before === null || before.has(item));
}

/** `held` null holds everything; the answer is null while that stands, and otherwise the names left. */
function remaining(held: readonly string[] | null, before: Grant, now: Grant, universe: readonly string[]): string[] | null {
  if (held !== null) return held.filter((item) => !withdrawn(before, now, item));
  if (now === null || (before !== null && [...before].every((item) => now.has(item)))) return null;
  return before === null ? [...now] : universe.filter((item) => !withdrawn(before, now, item));
}

/**
 * PD-CONFIG-020 clause 2: a resumed run keeps what its profile assigned. Only a withdrawal narrows it: a tool, target, server
 * or grant the scope files stated at launch and have since taken away. An unchanged or widened file changes nothing, and
 * narrowing is said rather than silent. A role left with no tool at all is refused, since an empty list means the built-in set.
 */
function applyWithdrawals(role: string, edit: PlainMap, before: PlainMap, now: PlainMap, roles: readonly string[], warnings: string[]): void {
  const say = (what: string, gone: readonly string[]): void => {
    if (gone.length > 0) warnings.push(`run profile: ${what} withdrawn from ${role} since this session started: ${gone.join(', ')} (PD-CONFIG-020)`);
  };
  const held = declaredToolsOf(role, names(edit['tools']));
  const tools = remaining(held, new Set(declaredToolsOf(role, names(before['tools']))), new Set(declaredToolsOf(role, names(now['tools']))), held)!;
  if (tools.length !== held.length) {
    if (tools.length === 0) throw new Error(`Tool access revoked for ${role}: its tools were withdrawn from the configuration since this session started`);
    say('tools', held.filter((t) => !tools.includes(t)));
    edit['tools'] = tools;
  }
  for (const key of ['custom_tools', 'mcp_servers'] as const) {
    const list = names(edit[key]);
    const left = remaining(list, setOf(before[key]), setOf(now[key]), list)!;
    if (left.length === list.length) continue;
    say(key === 'mcp_servers' ? 'MCP servers' : 'custom tools', list.filter((t) => !left.includes(t)));
    edit[key] = left;
  }
  const allowed = targets(edit['delegates_to']);
  const others = roles.filter((name) => name !== role && isDelegationTarget(name));
  const delegates = remaining(allowed === null ? null : [...allowed], targets(before['delegates_to']), targets(now['delegates_to']), others);
  if (delegates !== null && delegates.length !== allowed?.size) {
    // An empty list would restrict nothing (OQ-229), so the last target taken away cannot be written as one.
    if (delegates.length === 0) throw new Error(`Delegation revoked for ${role}: its targets were withdrawn from the configuration since this session started`);
    say('delegation targets', (allowed === null ? others : [...allowed]).filter((t) => !delegates.includes(t)));
    edit['delegates_to'] = delegates;
  }
  const grants = fields(edit['mcp_tools']);
  const kept: PlainMap = { ...grants };
  for (const server of names(edit['mcp_servers'])) {
    // A server the files never gave the role granted it nothing, so nothing of it can be withdrawn.
    const was = names(before['mcp_servers']).includes(server) ? listed(fields(before['mcp_tools'])[server]) : new Set<string>();
    const is = names(now['mcp_servers']).includes(server) ? listed(fields(now['mcp_tools'])[server]) : null;
    const mine = Array.isArray(grants[server]) ? names(grants[server]) : null;
    // A grant emptied since the launch withdraws the server's tools as a whole, the profile's own additions among them.
    const emptied = is?.size === 0 && was?.size !== 0;
    const left = emptied ? [] : remaining(mine, was, is, []);
    if (left === null || (mine !== null && left.length === mine.length)) continue;
    if (left.length === 0) throw new Error(`MCP grants of ${server} withdrawn from ${role} since this session started`);
    say(`MCP tools of ${server}`, mine === null ? ['all but ' + left.join(', ')] : mine.filter((t) => !left.includes(t)));
    kept[server] = left;
  }
  if (Object.keys(kept).length > 0) edit['mcp_tools'] = kept;
  const limits = fields(edit['tool_restrictions']);
  const narrowed: PlainMap = { ...limits };
  for (const child of new Set([...Object.keys(limits), ...Object.keys(fields(now['tool_restrictions']))])) {
    const left = remaining(Array.isArray(limits[child]) ? names(limits[child]) : null, listed(fields(before['tool_restrictions'])[child]), listed(fields(now['tool_restrictions'])[child]), []);
    if (left !== null) narrowed[child] = left;
  }
  if (Object.keys(narrowed).length > 0) edit['tool_restrictions'] = narrowed;
  if (now['read_only'] === true) edit['read_only'] = true;
  if (now['coordinator_only'] === true) edit['coordinator_only'] = true;
  if (edit['can_publish_artifacts'] === true && now['can_publish_artifacts'] !== true) {
    say('artifact publishing', ['can_publish_artifacts']);
    edit['can_publish_artifacts'] = false;
  }
}

const mode = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Whether a fresh profile's role would hold more than the files allow; the built-in coordinator is one unless a file says otherwise. */
function relaxes(role: string, edit: PlainMap, before: PlainMap, sessionMode: string | null): boolean {
  const pin = mode(before['permission_mode']) ?? sessionMode;
  const coordinator = Object.hasOwn(before, 'coordinator_only') ? before['coordinator_only'] === true : BUILT_IN_COORDINATOR_ONLY_ROLES.has(role);
  return (Object.hasOwn(edit, 'permission_mode') && presetRank(mode(edit['permission_mode']) ?? sessionMode) > presetRank(pin))
    || (Object.hasOwn(edit, 'read_only') && edit['read_only'] !== true && before['read_only'] === true)
    || (Object.hasOwn(edit, 'coordinator_only') && edit['coordinator_only'] !== true && coordinator)
    || (edit['can_publish_artifacts'] === true && before['can_publish_artifacts'] !== true)
    || (Object.hasOwn(edit, 'tool_restrictions') && before['tool_restrictions'] != null
      && JSON.stringify(edit['tool_restrictions']) !== JSON.stringify(before['tool_restrictions']));
}

/**
 * The layer over `layers` (the built-ins, the snapshot, global and workspace). A profile confers no wider authority than the
 * files do: a fresh one that would is refused, and a restored one is brought down to what the files allow now.
 */
export function profileLayer(layers: readonly Layer[], selected: RunProfile | null, saved?: SavedRunProfile): ProfileLayer {
  const { agents, ...metadata } = saved?.profile ?? parseRunProfile(selected);
  const patch = canonicaliseRoles(clonePlain(agents));
  const merged = mergeLayers(layers, keyClass).value;
  const roles = fields(merged['personas']);
  const sessionMode = mode(fields(merged['runtime'])['permission_mode']);
  const warnings: string[] = [];
  const run = patch['runtime'];
  if (isPlainMap(run) && presetRank(mode(run['permission_mode'])) > presetRank(sessionMode)) {
    if (!saved) throw new Error('Profile cannot relax workspace permission mode');
    delete patch['runtime'];
  }
  let strategy: DelegationStrategyName | null = null;
  if (isPlainMap(patch['rotaris'])) {
    const stated = patch['rotaris']['delegation_strategy'];
    strategy = DELEGATION_STRATEGY_NAMES.find((value) => value === stated) ?? null;
    if (strategy === null) throw new Error('Invalid profile delegation strategy');
    delete patch['rotaris'];
  }
  const edits = Object.entries(fields(patch['personas'])).filter((entry): entry is [string, PlainMap] => isPlainMap(entry[1]));
  for (const [role, edit] of edits) {
    const now = fields(roles[role]);
    if (saved) {
      applyWithdrawals(role, edit, fields(saved.base[role]), now, edits.map(([name]) => name), warnings);
      const pin = mode(now['permission_mode']) ?? sessionMode;
      if (presetRank(pin) < presetRank(mode(edit['permission_mode']) ?? sessionMode)) edit['permission_mode'] = PERMISSION_PRESETS[presetRank(pin)];
    } else if (relaxes(role, edit, now, sessionMode)) throw new Error('Profile cannot relax permission or tool restrictions for ' + role);
  }
  // Every role, not only those the profile names: the session holds all of them, so each needs its own point of comparison.
  const base = Object.fromEntries(Object.keys({ ...roles, ...fields(patch['personas']) }).map((role) => {
    const entry = fields(roles[role]);
    return [role, Object.fromEntries(ASSIGNMENTS.filter((key) => Object.hasOwn(entry, key)).map((key) => [key, entry[key]]))];
  }));
  return { metadata, patch, base, strategy, warnings };
}
