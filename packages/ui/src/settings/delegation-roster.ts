import { t } from '@rotaris/i18n';
import { DELEGATION_TOOL, declaredToolsOf, mayDelegate, NOT_DELEGATION_TARGETS, ROLE_SPAWN_ALIASES, type ConfigSnapshot } from '@rotaris/contracts';
import type { PendingChange, PendingSettings } from './config-state.js';

/**
 * PD-CONFIG-016 revision 2: Settings › Delegation's "Who may delegate", as data — one row per configured persona that is
 * not reserved, whether it may start other agents, and which.
 *
 * Nothing here invents a fact about a role. Whether a persona delegates is the delegation tool's presence in its DECLARED
 * tools (REQ-TOOLS-002); whom it may start is its `delegates_to` (REQ-CONFIG-101); the reserved personas are the
 * contract's `NOT_DELEGATION_TARGETS` (OQ-228).
 *
 * **An empty list narrows nothing** (OQ-229): it means "any persona". The page therefore offers that as a choice of its
 * own beside "only these", and never lets the last named target be switched off, which would turn a narrow list into
 * "any". A list naming its own persona is a delegation cycle the loader reports at every load (REQ-CONFIG-232), so
 * choosing "only these" starts from every persona but the row's own.
 */

/** OQ-228: the three personas the product runs itself, in the contract's own order. Never a target and never a row. */
export const RESERVED_PERSONAS: readonly string[] = Object.freeze(Object.keys(NOT_DELEGATION_TARGETS));

/** One persona another may start. */
export interface DelegationTarget {
  readonly id: string;
  /** Whether the engine admits this delegation. */
  readonly permits: boolean;
  /** REQ-CONFIG-103: the parent's `tool_restrictions` narrow the tools this child receives. */
  readonly narrowed: boolean;
}

export interface DelegationRow {
  readonly role: string;
  /** REQ-ORCH-034: the spawn alias that resolves to this role, when one does. */
  readonly alias: string | null;
  /** Whether the role declares the delegation tool, as the screen's pending state leaves it. */
  readonly delegating: boolean;
  /** Whether this page or Tools holds an unsaved change of either list. */
  readonly changed: boolean;
  /** The role's `delegates_to` as the pending state leaves it; empty means any persona (OQ-229). */
  readonly stated: readonly string[];
  /** The role's DECLARED tools under the pending edit (`declaredToolsOf`). */
  readonly declaredTools: readonly string[];
  /** Whether the saved configuration gives the role any tool, so that an empty list would mean something else. */
  readonly hadTools: boolean;
  readonly targets: readonly DelegationTarget[];
}

/** PD-CONFIG-016: the one scope the page writes these lists at — the workspace file (REQ-CONFIG-463). */
export const DELEGATION_EDIT_SCOPE = 'workspace' as const;

/** REQ-ORCH-034: the alias that resolves to `role`. */
export function delegationAliasOf(role: string): string | null {
  for (const [alias, target] of Object.entries(ROLE_SPAWN_ALIASES)) if (target === role) return alias;
  return null;
}

/** The delegation cycles the loader reported for the saved configuration (REQ-CONFIG-232). */
export function delegationCyclesOf(snapshot: ConfigSnapshot): readonly string[] {
  return [...snapshot.referential, ...snapshot.warnings].filter((message) => message.startsWith('delegation cycle'));
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((name, i) => name === b[i]);

/** Every configured persona but the reserved ones, in the configuration's own order: a switch never moves a row. */
export function delegationRowsOf(snapshot: ConfigSnapshot, pending: PendingSettings | null): readonly DelegationRow[] {
  const roles = snapshot.roles.filter((role) => !RESERVED_PERSONAS.includes(role.role));
  return roles.map((role) => {
    const edit = pending?.roles[role.role]?.[DELEGATION_EDIT_SCOPE];
    const declaredTools = edit?.tools === undefined ? role.declaredTools : declaredToolsOf(role.role, edit.tools);
    const stated = edit?.delegatesTo ?? role.delegatesTo;
    const delegating = mayDelegate(declaredTools);
    return {
      role: role.role, alias: delegationAliasOf(role.role), delegating, stated, declaredTools, hadTools: role.declaredTools.length > 0,
      changed: delegating !== mayDelegate(role.declaredTools) || !sameList(stated, role.delegatesTo),
      targets: roles.map((target) => ({
        id: target.role,
        permits: delegating && (stated.length === 0 || stated.includes(target.role)),
        narrowed: role.toolRestrictions?.[target.role] !== undefined,
      })),
    };
  });
}

/** What the row says of whom the persona may start. */
export function delegationSummaryOf(row: DelegationRow): string {
  if (!row.delegating) return t('settings.delegationRoster.worksAlone');
  if (row.stated.length === 0) return t('settings.delegationRoster.anyPersona');
  const named = row.targets.filter((t) => t.permits).map((t) => t.id);
  return named.length === 0 ? t('settings.delegationRoster.noConfiguredPersona') : named.length <= 3 ? named.join(', ') : t('settings.delegationRoster.andMore', { named: named.slice(0, 2).join(', '), n: named.length - 2 });
}

type RoleChange = Extract<PendingChange, { kind: 'role' }>;

/**
 * The change the row's switch makes: the persona's `tools` written WHOLE, with the delegation tool or without it, because
 * REQ-CONFIG-101 replaces the list. `delegates_to` is left alone, so switching back on finds the same targets. `null`
 * where the delegation tool is the persona's only one: an empty list would hand it its built-in tools back.
 */
export function delegatePressChange(row: DelegationRow, on: boolean): RoleChange | null {
  const rest = row.declaredTools.filter((tool) => tool !== DELEGATION_TOOL);
  if (!on && rest.length === 0 && row.hadTools) return null;
  return { kind: 'role', role: row.role, scope: DELEGATION_EDIT_SCOPE, tools: on ? [...rest, DELEGATION_TOOL] : rest };
}

/** The change "Any persona" and "Only these" make. The narrow list starts from every persona but the row's own. */
export function targetModeChange(row: DelegationRow, only: boolean): RoleChange | null {
  if (only === row.stated.length > 0) return null;
  const others = row.targets.map((t) => t.id).filter((id) => id !== row.role);
  if (only && others.length === 0) return null;
  return { kind: 'role', role: row.role, scope: DELEGATION_EDIT_SCOPE, delegatesTo: only ? others : [] };
}

export const DELEGATION_LAST_TARGET_REASON = () => t('settings.delegationRoster.theLastPersonaStaysOnTo');

/** The change one target's checkbox makes, or `null` where it would empty the list (OQ-229). */
export function targetPressChange(row: DelegationRow, target: string): RoleChange | null {
  const next = row.stated.includes(target) ? row.stated.filter((t) => t !== target) : [...row.stated, target];
  return next.length === 0 ? null : { kind: 'role', role: row.role, scope: DELEGATION_EDIT_SCOPE, delegatesTo: next };
}
