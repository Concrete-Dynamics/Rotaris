import { enforcedDepth, SLOT_STAND_INS } from '@rotaris/contracts';
import type { LoadedConfiguration } from '@rotaris/config';
import { delegationTargetsFor, type Persona, type PersonaResolver } from '@rotaris/engine';
import { canStartAgents } from './tools.js';

/** What one run can call upon. */
export interface RunReach {
  /** The entry role, and every role a delegation can lead to from it. */
  readonly roles: ReadonlySet<string>;
  /** Every model a request of the run can go to, under the name it is referred to by, with what takes the run there. */
  readonly models: ReadonlyMap<string, string>;
}

/**
 * PD-CONFIG-021 clause 4: a profiled launch stops for a model, a login or a server the run REQUIRES, so what a run can reach is
 * decided here and nowhere else; the composer's preview, a launch, a continuation and the lease all read it.
 *
 * A model is reached by a role (its own, and the one it falls back to), by the run's helpers (the classification of the request
 * and its ladder, the summaries, the compression, the circuit breaker, the advisor) and by the analysis that follows the run.
 * Not reached: a role no delegation leads to; a role's `summary_model`, which nothing reads; `retrospective_model` and
 * `gatekeeper_model`, which serve passes a person starts; and the same-tier stand-ins of REQ-NOTIFY-082, which the run takes only
 * from providers it holds a login for.
 */
export function runReach(cfg: LoadedConfiguration, personas: PersonaResolver, env: Readonly<Record<string, string | undefined>> = {}): RunReach {
  const roles = reachedRoles(cfg, personas);
  const models = new Map<string, string>();
  const add = (name: string | null | undefined, by: string): void => { if (name && !models.has(name)) models.set(name, by); };
  for (const role of roles) {
    add(cfg.personas[role]?.model, `the persona ${role}`);
    add(cfg.personas[role]?.fallback_model, `the persona ${role} as its fallback`);
  }
  // PD-CONFIG-020 clause 2: a slot nothing states takes its stand-in's model, by the rule the passes themselves read.
  const { slots } = cfg;
  add(slots.small_model, 'small_model, which classifies the request');
  add(slots.fallback_model, 'fallback_model');
  add(slots.default_summary_model, 'default_summary_model, which writes the summaries');
  add(cfg.compressor.model, 'the context compression');
  if (cfg.circuitBreaker.enabled && env['ROTARIS_CIRCUIT_BREAKER'] !== 'off') add(cfg.circuitBreaker.model, 'the circuit breaker');
  if (cfg.advisor.enabled && cfg.advisor.max_uses > 0) add(slots.advisor_model || slots[SLOT_STAND_INS.advisor_model.from], 'the advisor');
  if (cfg.runtime.improvement_collector_enabled) add(slots.improvement_collector_model || slots[SLOT_STAND_INS.improvement_collector_model.from], 'the improvement analysis after the run');
  return { roles, models };
}

/** Breadth first, so a role is met at the least depth it can have before the depth limit is asked. */
function reachedRoles(cfg: LoadedConfiguration, personas: PersonaResolver): ReadonlySet<string> {
  const reached = new Set<string>();
  const expanded = new Set<string>();
  const limit = enforcedDepth(cfg.runtime.max_depth);
  const queue: { readonly role: string; readonly parent: Persona | null; readonly depth: number }[] = [{ role: cfg.defaultPersona, parent: null, depth: 0 }];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const { role, parent, depth } = next;
    reached.add(role);
    const persona = personas.resolve(role)?.persona;
    if (persona === undefined || expanded.has(role) || depth >= limit || !canStartAgents(persona, parent, cfg.delegationStrategy, depth === 0)) continue;
    expanded.add(role);
    for (const target of delegationTargetsFor(personas, persona)) if (!expanded.has(target)) queue.push({ role: target, parent: persona, depth: depth + 1 });
  }
  return reached;
}
