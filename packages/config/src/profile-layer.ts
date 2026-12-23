// PD-CONFIG-021: how a selected profile, or the one a session was started with, joins the scope files' layers.
import { BUILT_IN_COORDINATOR_ONLY_ROLES, declaredToolsOf, DELEGATION_STRATEGY_NAMES, isDelegationTarget, PERMISSION_PRESETS, presetRank, PUBLIC_TOOL_NAMES, type DelegationStrategyName } from '@rotaris/contracts';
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

/** What was withdrawn leaves the role nothing it could run on: the entry role refuses the run, any other leaves the session. */
class RoleUnusable extends Error {}

const PUBLIC_TOOLS: ReadonlySet<string> = new Set(PUBLIC_TOOL_NAMES);

/**
 * PD-CONFIG-021 clause 2: a resumed run keeps what its profile assigned. Only a withdrawal narrows it: a tool, target, server
 * or grant the scope files stated at launch and have since taken away, or a server no file configures any more (`servers` are
 * those that are). An unchanged or widened file changes nothing, and narrowing is said rather than silent. A role left with no
 * tool at all is unusable, since an empty list means the built-in set.
 */
function applyWithdrawals(role: string, edit: PlainMap, before: PlainMap, now: PlainMap, roles: readonly string[], servers: ReadonlySet<string>, warnings: string[]): void {
  const say = (what: string, gone: readonly string[]): void => {
    if (gone.length > 0) warnings.push(`run profile: ${what} withdrawn from ${role} since this session started: ${gone.join(', ')} (PD-CONFIG-021)`);
  };
  const held = declaredToolsOf(role, names(edit['tools']));
  const tools = remaining(held, new Set(declaredToolsOf(role, names(before['tools']))), new Set(declaredToolsOf(role, names(now['tools']))), held)!
    // A name that is no public tool was a configured server's when the session started (REQ-CONFIG-231).
    .filter((tool) => PUBLIC_TOOLS.has(tool) || servers.has(tool));
  if (tools.length !== held.length) {
    if (tools.length === 0) throw new RoleUnusable(`Tool access revoked for ${role}: its tools were withdrawn from the configuration since this session started`);
    say('tools', held.filter((t) => !tools.includes(t)));
    edit['tools'] = tools;
  }
  for (const key of ['custom_tools', 'mcp_servers'] as const) {
    const list = names(edit[key]);
    const left = remaining(list, setOf(before[key]), setOf(now[key]), list)!.filter((name) => key !== 'mcp_servers' || servers.has(name));
    if (left.length === list.length) continue;
    say(key === 'mcp_servers' ? 'MCP servers' : 'custom tools', list.filter((t) => !left.includes(t)));
    edit[key] = left;
  }
  const allowed = targets(edit['delegates_to']);
  const others = roles.filter((name) => name !== role && isDelegationTarget(name));
  const delegates = remaining(allowed === null ? null : [...allowed], targets(before['delegates_to']), targets(now['delegates_to']), others);
  if (delegates !== null && delegates.length !== allowed?.size) {
    // An empty list would restrict nothing (OQ-229), so the last target taken away cannot be written as one.
    if (delegates.length === 0) throw new RoleUnusable(`Delegation revoked for ${role}: its targets were withdrawn from the configuration since this session started`);
    say('delegation targets', (allowed === null ? others : [...allowed]).filter((t) => !delegates.includes(t)));
    edit['delegates_to'] = delegates;
  }
  const grants = fields(edit['mcp_tools']);
  // A grant on a server the role has lost would only name a server it does not carry (REQ-MCP-104).
  const carried = new Set(names(edit['mcp_servers']));
  const kept: PlainMap = Object.fromEntries(Object.entries(grants).filter(([server]) => carried.has(server)));
  for (const server of names(edit['mcp_servers'])) {
    // A server the files never gave the role granted it nothing, so nothing of it can be withdrawn.
    const was = names(before['mcp_servers']).includes(server) ? listed(fields(before['mcp_tools'])[server]) : new Set<string>();
    const is = names(now['mcp_servers']).includes(server) ? listed(fields(now['mcp_tools'])[server]) : null;
    const mine = Array.isArray(grants[server]) ? names(grants[server]) : null;
    // A grant emptied since the launch withdraws the server's tools as a whole, the profile's own additions among them.
    const emptied = is?.size === 0 && was?.size !== 0;
    const left = emptied ? [] : remaining(mine, was, is, []);
    if (left === null || (mine !== null && left.length === mine.length)) continue;
    if (left.length === 0) {
      say('MCP servers', [server]);
      edit['mcp_servers'] = names(edit['mcp_servers']).filter((name) => name !== server);
      delete kept[server];
      continue;
    }
    say(`MCP tools of ${server}`, mine === null ? ['all but ' + left.join(', ')] : mine.filter((t) => !left.includes(t)));
    kept[server] = left;
  }
  if (Object.hasOwn(edit, 'mcp_tools') || Object.keys(kept).length > 0) edit['mcp_tools'] = kept;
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

/** Whether the global or the workspace files said anything of the role when the session started; a built-in's or the profile's own words are not theirs to take back. */
function statedByFiles(role: string, saved: SavedRunProfile): boolean {
  return Object.entries(saved.origins).some(([path, source]) => {
    if (source !== 'Global' && source !== 'Workspace') return false;
    const [head, name] = JSON.parse(path) as unknown[];
    return head === 'personas' && name === role;
  });
}

/**
 * PD-CONFIG-021 clause 2, over every role the session holds. A role the files have removed, or left unusable, leaves the session
 * and is said; only the entry role refuses, since the run is that role's. The rest stop delegating to a role that left, which can
 * leave one of them with nobody to delegate to, so this goes on until nothing more leaves.
 */
function withdrawFromSession(personas: PlainMap, saved: SavedRunProfile, roles: PlainMap, servers: ReadonlySet<string>, entryRole: string | null, warnings: string[]): void {
  const gone = new Set<string>();
  const leave = (role: string, why: string): void => {
    if (role === entryRole) throw new Error(why);
    delete personas[role];
    gone.add(role);
    warnings.push(`run profile: ${role} left out of this session: ${why} (PD-CONFIG-021)`);
  };
  const held = Object.entries(personas).filter((entry): entry is [string, PlainMap] => isPlainMap(entry[1]));
  for (const [role, edit] of held) {
    if (!Object.hasOwn(roles, role) && statedByFiles(role, saved)) {
      leave(role, `The persona ${role} was removed from the configuration since this session started`);
      continue;
    }
    // What it says goes with it where the role leaves: only one reason is of use.
    const said: string[] = [];
    try {
      applyWithdrawals(role, edit, fields(saved.base[role]), fields(roles[role]), held.map(([name]) => name), servers, said);
      warnings.push(...said);
    } catch (error) {
      if (!(error instanceof RoleUnusable)) throw error;
      leave(role, error.message);
    }
  }
  for (let before = -1; before !== gone.size;) {
    before = gone.size;
    for (const [role, edit] of held) {
      if (gone.has(role)) continue;
      const targeted = names(edit['delegates_to']);
      const left = targeted.filter((target) => !gone.has(target));
      if (left.length === targeted.length) continue;
      // An empty list would restrict nothing (OQ-229), which would widen what the role may start.
      if (left.length === 0) { leave(role, `Delegation revoked for ${role}: every role it delegates to has left this session`); continue; }
      edit['delegates_to'] = left;
    }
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
 * PD-CONFIG-021 clause 1: a list a profile states replaces the one beneath it, and for a role's servers that takes the inherited
 * grants on the servers it no longer names with them. A grant the profile states itself is left as it is, to be judged as written.
 */
export function dropReplacedGrants(patch: PlainMap, merged: PlainMap, origins?: Map<string, string>): void {
  for (const [role, edit] of Object.entries(fields(patch['personas']))) {
    if (!isPlainMap(edit) || !Object.hasOwn(edit, 'mcp_servers') || Object.hasOwn(edit, 'mcp_tools')) continue;
    const carried = new Set(names(edit['mcp_servers']));
    const grants = fields(fields(fields(merged['personas'])[role])['mcp_tools']);
    for (const server of Object.keys(grants)) {
      if (carried.has(server)) continue;
      delete grants[server];
      origins?.delete(JSON.stringify(['personas', role, 'mcp_tools', server]));
    }
  }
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
  if (saved) withdrawFromSession(fields(patch['personas']), saved, roles, new Set(Object.keys(fields(merged['mcp_servers']))), mode(patch['default_persona']), warnings);
  for (const [role, edit] of Object.entries(fields(patch['personas']))) {
    if (!isPlainMap(edit)) continue;
    const now = fields(roles[role]);
    if (saved) {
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
