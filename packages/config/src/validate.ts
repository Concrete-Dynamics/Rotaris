import { PUBLIC_TOOL_NAMES } from '@rotaris/contracts';
import { isTierAlias, MODEL_SLOTS, type ModelSlot } from './keys.js';
import type { ModelEntry } from './sections/models.js';
import type { PersonaEntry } from './sections/personas.js';
import { MISSING_REQUIRED, type Problem } from './sections/field.js';

/**
 * The two validation stages (REQ-CONFIG-229): schema problems are fatal and rendered one line per problem
 * (REQ-CONFIG-237, with the models gathering of REQ-CONFIG-238); referential problems are a message list
 * in REQ-CONFIG-231/232's order that never raises. The fatal report carries what REQ-CONFIG-478 requires:
 * the file, its scope, the key path, and that this build does not recognise it.
 */
export function renderProblems(problems: readonly Problem[]): string[] {
  const lines: string[] = [];
  const missingByModel = new Map<string, string[]>();
  for (const p of problems) {
    const m = /^models\.([^.]+)\.([^.]+)$/.exec(p.path);
    if (m && p.message === MISSING_REQUIRED) {
      const fields = missingByModel.get(m[1]!) ?? [];
      fields.push(m[2]!);
      missingByModel.set(m[1]!, fields);
      continue;
    }
    const message = p.message.replace(/\bfield required\b/g, MISSING_REQUIRED);
    lines.push(`${p.path === '' ? 'config' : p.path}: ${message}`);
  }
  if (missingByModel.size > 0) {
    const models = [...missingByModel.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, fields]) => `${name} (${[...new Set(fields)].sort().join(', ')})`);
    lines.push(`models with missing required fields: ${models.join('; ')}`);
    lines.push('a models: entry is replaced as a whole across configuration scopes, so an override of a model has to repeat provider and model_id even when only some other field is being changed');
  }
  return lines.length > 0 ? lines : ['the configuration is invalid'];
}

export interface FatalLoadReport {
  /** REQ-CONFIG-478: the offending file, by full path and by scope. */
  readonly file: string;
  readonly scope: 'global' | 'workspace';
  /** The rejected key or value's full path within the file; empty when the file itself is the fault. */
  readonly path: string;
  readonly message: string;
  readonly kind: 'unreadable' | 'encoding' | 'syntax' | 'top-level' | 'schema';
  /** Every problem of the load, rendered per REQ-CONFIG-237. */
  readonly lines: readonly string[];
}

/** REQ-CONFIG-478: what the report conveys, in one rendering a notice or a log can carry. */
export function renderFatal(report: FatalLoadReport): string {
  const where = report.path === '' ? report.file : `${report.file} at ${report.path}`;
  const remedy = report.kind === 'schema'
    ? 'This build does not recognise it. Correcting or removing that key in the named file and loading again is sufficient; nothing else needs to change.'
    : 'Correcting the named file and loading again is sufficient; nothing else needs to change.';
  return `${where} (${report.scope} scope): ${report.message}. ${remedy}`;
}

export interface ReferentialInput {
  readonly defaultPersona: string;
  readonly slots: Readonly<Record<ModelSlot, string | null>>;
  readonly models: Readonly<Record<string, ModelEntry>>;
  readonly personas: Readonly<Record<string, PersonaEntry>>;
  readonly compressorModel: string;
  /** Configured tool servers by name — the merged `mcp_servers` map (REQ-MCP-105). */
  readonly toolServers?: readonly string[];
  readonly publicToolNames?: readonly string[];
  /** REQ-CONFIG-034: the snapshot providers marked authenticated; empty means the sign-in hint applies. */
  readonly authenticatedProviders?: readonly string[];
}

/**
 * REQ-CONFIG-230 / REQ-WORKSPACE-133: appended to an unconfigured-model message whenever no authenticated provider
 * snapshot exists; it names no command. (Until Part K no snapshot existed and the hint always applied.)
 */
export const SIGN_IN_HINT = 'authenticate a model provider in Settings → Models before a model can be chosen';

/** A referential message that says only that a model's sign-in provider is not authenticated, with the model and the provider. */
export interface SignInReference {
  readonly model: string;
  readonly provider: string;
  readonly message: string;
}

/**
 * REQ-CONFIG-083 / REQ-PROVIDER-092: a model that names a sign-in provider must name one the snapshot marks authenticated.
 * One rule for the referential list and for the snapshot that tells Settings › Models which of its messages are these
 * (PD-CONFIG-020 clause 5), so the two never disagree on a message's words.
 */
export function signInReferences(models: Readonly<Record<string, ModelEntry>>, authenticatedProviders: readonly string[]): SignInReference[] {
  const authenticated = new Set(authenticatedProviders);
  const hint = authenticated.size === 0 ? `; ${SIGN_IN_HINT}` : '';
  return Object.entries(models).flatMap(([model, entry]) => (entry.auth_provider !== null && !authenticated.has(entry.auth_provider)
    ? [{ model, provider: entry.auth_provider, message: `models.${model}: auth_provider '${entry.auth_provider}' names no authenticated provider${hint}` }]
    : []));
}

/**
 * What a referential message is about, so that a reader can tell one its run can meet from one it cannot (PD-CONFIG-021 clause 4):
 * a model under the name it was referred to by, a role, a slot that names nothing, or the run as a whole.
 */
export type ReferentialSubject =
  | { readonly kind: 'model'; readonly name: string }
  | { readonly kind: 'role'; readonly role: string }
  | { readonly kind: 'slot'; readonly slot: ModelSlot }
  | { readonly kind: 'run' };
export interface ReferentialProblem { readonly about: ReferentialSubject; readonly message: string; /** A finding Standard only notes: it removes nothing a run would use. */ readonly advisory?: true }

/** The messages of `referentialProblems`, in its order. */
export function referentialMessages(input: ReferentialInput): string[] {
  return referentialProblems(input).map((p) => p.message);
}

/** REQ-CONFIG-231/232: the problems, in order; empty means valid. Never throws. */
export function referentialProblems(input: ReferentialInput): ReferentialProblem[] {
  const problems: ReferentialProblem[] = [];
  const say = (about: ReferentialSubject, message: string, advisory?: true): void => { problems.push({ about, message, ...(advisory === true ? { advisory: true as const } : {}) }); };
  const model = (name: string): ReferentialSubject => ({ kind: 'model', name });
  const models = input.models;
  const servers = new Set(input.toolServers ?? []);
  const accepted = [...(input.publicToolNames ?? PUBLIC_TOOL_NAMES)].sort();
  const acceptedSet = new Set(accepted);
  const modelKnown = (name: string | null): boolean => name !== null && Object.prototype.hasOwnProperty.call(models, name);

  const authenticated = new Set(input.authenticatedProviders ?? []);
  const hint = authenticated.size === 0 ? `; ${SIGN_IN_HINT}` : '';
  if (Object.keys(models).length === 0) say({ kind: 'run' }, `no models are configured${hint}`);
  for (const reference of signInReferences(models, input.authenticatedProviders ?? [])) say(model(reference.model), reference.message);

  for (const [role, persona] of Object.entries(input.personas)) {
    const its: ReferentialSubject = { kind: 'role', role };
    if (!modelKnown(persona.model)) say(model(persona.model), `persona ${role}: model '${persona.model}' names no configured model`);
    if (persona.summary_model !== null && !modelKnown(persona.summary_model)) say(model(persona.summary_model), `persona ${role}: summary_model '${persona.summary_model}' names no configured model`);
    for (const target of persona.delegates_to) if (!Object.prototype.hasOwnProperty.call(input.personas, target)) say(its, `persona ${role}: delegates_to '${target}' names no configured role`, true);
    // REQ-MCP-103 / REQ-MCP-104: the forms the requirements fix, naming persona and server.
    for (const server of persona.mcp_servers) if (!servers.has(server)) say(its, `Persona '${role}' references unknown MCP server '${server}'`);
    for (const server of Object.keys(persona.mcp_tools ?? {})) if (!persona.mcp_servers.includes(server)) say(its, `Persona '${role}' grants MCP tools for server '${server}', which it does not carry in mcp_servers; the grant confers nothing (REQ-MCP-104)`, true);
    const all = [...persona.tools, ...persona.custom_tools];
    const duplicates = [...new Set(all.filter((name, i) => all.indexOf(name) !== i))].sort();
    if (duplicates.length > 0) say(its, `persona ${role}: tools named more than once across tools and custom_tools: ${duplicates.join(', ')}`, true);
    for (const name of persona.tools) if (!acceptedSet.has(name) && !servers.has(name)) say(its, `persona ${role}: tool '${name}' is neither an accepted public tool name nor a configured tool server; accepted names: ${accepted.join(', ')}`);
  }

  if (!Object.prototype.hasOwnProperty.call(input.personas, input.defaultPersona)) say({ kind: 'run' }, `default_persona '${input.defaultPersona}' names no existing role`);
  const summary = input.slots.default_summary_model;
  if (summary === null) say({ kind: 'slot', slot: 'default_summary_model' }, `default_summary_model is unset${hint}`);
  else if (!modelKnown(summary)) say(model(summary), `default_summary_model '${summary}' names no configured model`);
  for (const tier of ['small_model', 'medium_model', 'large_model'] as const) {
    const v = input.slots[tier];
    if (v === null) say({ kind: 'slot', slot: tier }, `${tier} is unset${hint}`);
    else if (!modelKnown(v)) say(model(v), `${tier} '${v}' names no configured model${isTierAlias(v) ? ' (a tier alias that registered no substitution)' : ''}`);
  }
  const fallback = input.slots.fallback_model;
  if (fallback !== null && !modelKnown(fallback)) say(model(fallback), `fallback_model '${fallback}' names no configured model`);
  if (!modelKnown(input.compressorModel)) say(model(input.compressorModel), `compressor.model '${input.compressorModel}' names no configured model`);

  // Delegation cycles, reported as the cycle path sliced from the first repetition.
  const reported = new Set<string>();
  const visit = (role: string, path: string[]): void => {
    const at = path.indexOf(role);
    if (at !== -1) {
      const cycle = [...path.slice(at), role];
      const key = [...new Set(cycle)].sort().join('|');
      if (!reported.has(key)) { reported.add(key); say({ kind: 'role', role }, `delegation cycle: ${cycle.join(' → ')}`); }
      return;
    }
    const persona = input.personas[role];
    if (!persona) return;
    for (const next of persona.delegates_to) visit(next, [...path, role]);
  };
  for (const role of Object.keys(input.personas)) visit(role, []);

  return problems;
}

export { MODEL_SLOTS };
