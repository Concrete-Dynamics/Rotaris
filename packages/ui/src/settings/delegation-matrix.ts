import { DELEGATION_TOOL, declaredToolsOf, mayDelegate, NOT_DELEGATION_TARGETS, ROLE_SPAWN_ALIASES, toolChannelsOf, type ConfigSnapshot, type RoleView, type ToolChannels } from '@rotaris/contracts';
import type { PendingChange, PendingRoleFields, PendingSettings } from './config-state.js';

/**
 * PD-CONFIG-016 (R-151): Settings › Delegation's matrix, as data.
 *
 * The page drew a form and no matrix; the approved direction 1 draws the delegation graph itself — one row per
 * configured persona that is not reserved, one column per delegation target, three further locked columns, and a cell
 * that says whether that edge exists. Nothing here invents a fact about a role: the delegating state is the delegation
 * tool's presence in the role's DECLARED tools (REQ-TOOLS-002, the rule the run host resolves from), the edges are the
 * role's `delegates_to` (REQ-CONFIG-101: "roles this one may spawn"), and the three reserved personas are the contract's
 * own `NOT_DELEGATION_TARGETS` (OQ-228).
 *
 * **A press selects; one control in the inspector writes.** The matrix's cells state an edge and are pressed to READ it:
 * the drawn direction's own cell press writes nothing (its `matrix-body` handler only moves the selection), and the
 * only two capability lists this surface states are written elsewhere — the target list by the inspector's edge control,
 * the tool list by the leaf row's checkbox. That is why the states below carry no gesture of their own.
 *
 * **An empty list narrows nothing** (REQ-CONFIG-101 as OQ-229 rules it). A role that states no `delegates_to` may
 * delegate to every target, so its cells are not "gaps": they are `open`, drawn distinctly and named in the legend and
 * the inspector, and the edge control on such a row writes the whole effective list on its first press — the only write
 * that records what the empty list already meant without taking a target away from the user unasked.
 *
 * **The diagonal is not a rule.** The drawn direction marks the cell where a row meets its own column as "not
 * permissible"; the runtime enforces no such thing, and OQ-229's own cost note reads a list naming its own persona as a
 * configuration a user may keep ("for example to keep a child orchestrator"), which the loader reports as a delegation
 * cycle at every load (REQ-CONFIG-232) rather than refusing. A surface may state only what the runtime does, so the
 * diagonal is drawn as the ordinary cell it is: its own column. The directive records the departure.
 */

/** OQ-228: the three personas the product runs itself, in the contract's own order. Never a target; always a locked column. */
export const DELEGATION_LOCKED_TARGETS: readonly { readonly id: string; readonly reason: string }[] =
  Object.freeze(Object.entries(NOT_DELEGATION_TARGETS).map(([id, reason]) => Object.freeze({ id, reason })));

/** What one cell of the matrix states. */
export type DelegationCellState =
  /** The role's list names the target: the delegation is admitted. */
  | 'allowed'
  /** The list is empty, which narrows nothing (OQ-229): the delegation is admitted without being named. */
  | 'open'
  /** The list names others and not this one: the engine refuses this delegation. */
  | 'gap'
  /** The target is one of the three the specification reserves (OQ-228). */
  | 'locked'
  /** The parent declares no delegation tool, so no edge from it can exist. */
  | 'leaf';

export interface DelegationCell {
  readonly target: string;
  readonly state: DelegationCellState;
  /** Whether the engine admits this delegation. */
  readonly permits: boolean;
  /** Whether the parent's stated list names the target. */
  readonly listed: boolean;
  /** REQ-CONFIG-103: the parent's `tool_restrictions` narrow the tools this child receives under this call. */
  readonly narrowed: boolean;
  /** The cell's accessible name. */
  readonly label: string;
  /** The cell's description, drawn in the document beside the cell (never a title attribute alone). */
  readonly description: string;
}

/** One delegation target: a configured persona that is not reserved (OQ-228). */
export interface DelegationTarget {
  readonly id: string;
  /** REQ-ORCH-034: the spawn alias that resolves to this target, when the target exists and one does. */
  readonly alias: string | null;
  /** REQ-TOOLS-002: the channels the target's DECLARED tools hold, for the inspector's readout. */
  readonly channels: ToolChannels;
  /** Whether the target itself delegates — a target may be a parent in its own row. */
  readonly delegating: boolean;
}

export interface DelegationRow {
  readonly role: string;
  /** REQ-ORCH-034: the spawn alias that resolves to this role, when one does. */
  readonly alias: string | null;
  /** Whether the role declares the delegation tool, as the screen's pending state leaves it. */
  readonly delegating: boolean;
  /**
   * The promotion the screen holds and has not saved: `set` where the file's declaration holds no delegation tool and
   * this edit adds it, `null` where screen and file agree. It is what the ↑ mark names.
   */
  readonly toolChange: 'set' | null;
  /** The role's `delegates_to` as the screen's pending state leaves it; empty narrows nothing (OQ-229). */
  readonly stated: readonly string[];
  /** The role's DECLARED tools under the pending edit (`declaredToolsOf`). */
  readonly declaredTools: readonly string[];
  readonly channels: ToolChannels;
  /** How many of this row's cells the stated list names. */
  readonly listed: number;
  /** True where the empty list is what admits the edges (OQ-229). */
  readonly open: boolean;
  readonly cells: readonly DelegationCell[];
}

export interface DelegationCounts {
  readonly delegating: number;
  readonly leaves: number;
  readonly locked: number;
}

export interface DelegationMatrixView {
  readonly rows: readonly DelegationRow[];
  readonly delegating: readonly DelegationRow[];
  readonly leaves: readonly DelegationRow[];
  readonly targets: readonly DelegationTarget[];
  readonly locked: readonly { readonly id: string; readonly reason: string }[];
  readonly counts: DelegationCounts;
}

/** PD-CONFIG-016: the one scope the matrix writes at — the workspace file, the per-field path's own default (REQ-CONFIG-463). */
export const DELEGATION_EDIT_SCOPE = 'workspace' as const;

/**
 * PD-CONFIG-016: the legend, one entry per state the matrix can draw. Read off the same states the cells carry, so a
 * drawn state with no entry (or an entry for none) is visible in one place.
 */
export const DELEGATION_LEGEND: readonly { readonly state: DelegationCellState | 'narrowed' | 'promoted'; readonly label: string; readonly description: string }[] = Object.freeze([
  { state: 'allowed', label: 'Allowed', description: 'The role’s target list names this persona, so the delegation is admitted (REQ-CONFIG-101).' },
  { state: 'narrowed', label: 'Tool filter active', description: 'The role narrows the tools of this child: it receives only the tools the role’s restriction list grants (REQ-CONFIG-103).' },
  { state: 'gap', label: 'Refused', description: 'The role’s target list names other personas and not this one, so the engine refuses the delegation (OQ-229).' },
  { state: 'open', label: 'Open', description: 'No target list is stated, which narrows nothing: every target is admitted until a list is written (OQ-229).' },
  { state: 'locked', label: 'Reserved', description: 'A persona the product runs itself; no role may delegate to it (OQ-228).' },
  { state: 'leaf', label: 'Leaf', description: 'The role declares no delegation tool, so it starts no agent of its own.' },
  { state: 'promoted', label: 'Promoted', description: 'The delegation tool is set for this row here and is not saved yet.' },
] as const);

/** The glyph each state draws, named once so the cells and the legend cannot drift apart. */
export const DELEGATION_MARKS: Readonly<Record<string, string>> = Object.freeze({
  allowed: 'ph-check',
  open: 'ph-asterisk',
  gap: '',
  locked: 'ph-lock-simple',
  leaf: 'ph-leaf',
  promoted: 'ph-arrow-up',
  narrowed: 'ph-terminal-window',
});

/** REQ-ORCH-034: the alias that resolves to `role` — the alias's target is a configured persona, so it resolves. */
export function delegationAliasOf(role: string): string | null {
  for (const [alias, target] of Object.entries(ROLE_SPAWN_ALIASES)) if (target === role) return alias;
  return null;
}

/**
 * PD-CONFIG-016: the facts the page's own status strip states, all read off the snapshot and the contract — the three
 * aliases REQ-ORCH-034 defines, narrowed to those whose target the configuration holds; the count of delegation cycles
 * the loader reported (REQ-CONFIG-232, which refuses an unattended run and is not this screen's to clear); and the scope
 * and file the page writes at.
 */
export interface DelegationStatus {
  readonly valid: boolean;
  readonly cycles: number;
  readonly aliases: readonly { readonly alias: string; readonly target: string }[];
  readonly scope: string;
  readonly file: string;
}

export function delegationStatusOf(snapshot: ConfigSnapshot): DelegationStatus {
  const messages = [...snapshot.referential, ...snapshot.warnings];
  return {
    valid: snapshot.loadOk && snapshot.fatal === null && snapshot.referential.length === 0,
    cycles: messages.filter((message) => message.startsWith('delegation cycle')).length,
    aliases: Object.entries(ROLE_SPAWN_ALIASES).filter(([, target]) => snapshot.roles.some((role) => role.role === target)).map(([alias, target]) => ({ alias, target })),
    scope: DELEGATION_EDIT_SCOPE,
    file: snapshot.files.workspace,
  };
}

/** The pending edit for one role at the matrix's scope, or undefined where the user has touched nothing. */
function editOf(pending: PendingSettings | null, role: string): PendingRoleFields | undefined {
  return pending?.roles[role]?.[DELEGATION_EDIT_SCOPE];
}

/** REQ-TOOLS-002 with PD-CONFIG-016: the declared tools a role would hold once the pending edit is saved. */
function declaredToolsUnder(role: RoleView, edit: PendingRoleFields | undefined): readonly string[] {
  if (edit?.tools === undefined) return role.declaredTools;
  return declaredToolsOf(role.role, edit.tools);
}

function cellOf(row: { readonly role: string; readonly stated: readonly string[]; readonly delegating: boolean; readonly narrows: (target: string) => boolean }, target: string): DelegationCell {
  const description = (text: string): string => `${row.role} → ${target}: ${text}`;
  if (!row.delegating) return { target, state: 'leaf', permits: false, listed: false, narrowed: false, label: `${row.role} declares no delegation tool`, description: description('the row is a leaf') };
  const listed = row.stated.includes(target);
  const open = row.stated.length === 0;
  const state: DelegationCellState = listed ? 'allowed' : open ? 'open' : 'gap';
  const narrowed = (listed || open) && row.narrows(target);
  const words = state === 'allowed' ? 'allowed' : state === 'open' ? 'allowed (no target list stated, which narrows nothing)' : 'refused (not in its target list)';
  return { target, state, permits: listed || open, listed, narrowed, label: `${row.role} → ${target}: ${words}${narrowed ? ', with a tool filter' : ''}`, description: description(words) };
}

/**
 * The whole matrix: the targets, the locked columns, and every configured role as a row, grouped by whether it
 * delegates under the screen's pending state.
 */
export function delegationMatrixOf(snapshot: ConfigSnapshot, pending: PendingSettings | null): DelegationMatrixView {
  const locked = DELEGATION_LOCKED_TARGETS;
  const lockedIds = new Set(locked.map((l) => l.id));
  // OQ-228: a reserved persona is never a target, whatever the configuration states about it. The columns keep the
  // configuration's own order, so the matrix reads in the order the file does.
  const targetViews = snapshot.roles.filter((r) => !lockedIds.has(r.role));
  const targetIds = targetViews.map((r) => r.role);
  const targets: readonly DelegationTarget[] = targetViews.map((r) => ({
    id: r.role,
    alias: delegationAliasOf(r.role),
    channels: toolChannelsOf(declaredToolsUnder(r, editOf(pending, r.role))),
    delegating: mayDelegate(declaredToolsUnder(r, editOf(pending, r.role))),
  }));

  // OQ-228: a reserved persona is drawn as one of the three locked columns and never as a row — it is a persona the
  // product runs itself, so it takes no part in delegation in either direction. It is therefore not counted among the
  // rows either, which is what makes the counts the page states add up.
  const rows: readonly DelegationRow[] = targetViews.map((role) => {
    const edit = editOf(pending, role.role);
    const declaredTools = declaredToolsUnder(role, edit);
    const stated = edit?.delegatesTo ?? role.delegatesTo;
    const delegating = mayDelegate(declaredTools);
    const fileDelegates = mayDelegate(role.declaredTools);
    const narrows = (target: string): boolean => role.toolRestrictions?.[target] !== undefined;
    const cellRow = { role: role.role, stated, delegating, narrows };
    return {
      role: role.role,
      alias: delegationAliasOf(role.role),
      delegating,
      toolChange: delegating && !fileDelegates ? 'set' : null,
      stated,
      declaredTools,
      channels: toolChannelsOf(declaredTools),
      listed: targetIds.filter((t) => stated.includes(t)).length,
      open: delegating && stated.length === 0,
      cells: targetIds.map((t) => cellOf(cellRow, t)),
    };
  });

  const delegating = rows.filter((r) => r.delegating);
  const leaves = rows.filter((r) => !r.delegating);
  return { rows, delegating, leaves, targets, locked, counts: { delegating: delegating.length, leaves: leaves.length, locked: locked.length } };
}

/** The row of a matrix view, or undefined for a name the configuration no longer holds. */
export function rowOf(view: DelegationMatrixView, role: string): DelegationRow | undefined {
  return view.rows.find((r) => r.role === role);
}

/**
 * The reasons a press on a cell is refused, written once so the inspector's control and the directive say the same.
 */
export const DELEGATION_LAST_TARGET_REASON = 'The last admitted target cannot be removed: an empty list narrows nothing, so the role would then reach every target. Remove the delegation tool instead.';
export const DELEGATION_LEAF_REASON = 'A leaf persona delegates to no one: set the delegation tool on its row first.';
export const DELEGATION_RESERVED_REASON = 'A persona the product runs itself is never a delegation target.';

/** PD-CONFIG-016: what a press on one edge writes, or why it writes nothing. */
export interface EdgePressPlan {
  readonly ok: boolean;
  /** The list the file is to hold afterwards; empty where the press is refused. */
  readonly delegatesTo: readonly string[];
  readonly reason: string | null;
}

/**
 * PD-CONFIG-016: the `delegates_to` the inspector's one edge control writes. A press on an edge the engine admits
 * REMOVES the target from the effective set — for a row whose list is empty that is every target but this one, stated in
 * full, because the empty list's meaning has to reach the file before a target can be taken out of it (OQ-229). A press
 * on a refused edge adds the target to the stated list. Both write a list the file then holds in plain sight
 * (REQ-CONFIG-101).
 *
 * **The last admitted target is never removed.** An empty `delegates_to` is "narrows nothing", not "may reach no one"
 * (REQ-CONFIG-101 as OQ-229 rules it): a press that emptied the list would hand the role every target at once, which is
 * the opposite of the press. The press is refused, in words, and the role's delegation tool is named as the act that
 * means it.
 */
export function edgePressPlan(row: DelegationRow, targets: readonly string[], target: string): EdgePressPlan {
  if (!row.delegating) return { ok: false, delegatesTo: [], reason: DELEGATION_LEAF_REASON };
  if (DELEGATION_LOCKED_TARGETS.some((l) => l.id === target)) return { ok: false, delegatesTo: [], reason: DELEGATION_RESERVED_REASON };
  const open = row.stated.length === 0;
  if (!open && !row.stated.includes(target)) return { ok: true, delegatesTo: [...row.stated, target], reason: null };
  const next = (open ? [...targets] : [...row.stated]).filter((t) => t !== target);
  if (next.length === 0) return { ok: false, delegatesTo: [], reason: DELEGATION_LAST_TARGET_REASON };
  return { ok: true, delegatesTo: next, reason: null };
}

/** PD-CONFIG-016: the pending change the inspector's edge control makes, or `null` where it writes nothing. */
export function edgePressChange(row: DelegationRow, targets: readonly string[], target: string): Extract<PendingChange, { kind: 'role' }> | null {
  const plan = edgePressPlan(row, targets, target);
  return plan.ok ? { kind: 'role', role: row.role, scope: DELEGATION_EDIT_SCOPE, delegatesTo: [...plan.delegatesTo] } : null;
}

/**
 * PD-CONFIG-016: the `tools` list a promotion writes. Setting the delegation tool states the role's whole declaration
 * with it — the built-in declaration where the file states none — because `tools` is a capability list REQ-CONFIG-101
 * replaces wholesale: writing the one name alone would silently narrow the role to it. There is no demotion: the control
 * stands on a leaf row and sets the tool, and taking the tool out of a persona stays a file edit, so no act of this
 * surface states a tool list the file never held.
 */
export function toolsAfterPromotion(row: DelegationRow): readonly string[] {
  return row.declaredTools.includes(DELEGATION_TOOL) ? row.declaredTools : [...row.declaredTools, DELEGATION_TOOL];
}

/** PD-CONFIG-016: the pending change the leaf row's checkbox makes. */
export function toolPressChange(row: DelegationRow): Extract<PendingChange, { kind: 'role' }> {
  return { kind: 'role', role: row.role, scope: DELEGATION_EDIT_SCOPE, tools: [...toolsAfterPromotion(row)] };
}

/** The state word the inspector's sub-line states for the selected edge. */
export function edgeStateWords(row: DelegationRow, target: string): string {
  if (DELEGATION_LOCKED_TARGETS.some((l) => l.id === target)) return 'Reserved persona — not a delegation target';
  if (!row.delegating) return 'Leaf parent — it declares no delegation tool';
  const cell = row.cells.find((c) => c.target === target);
  if (cell === undefined) return 'No such target';
  if (cell.state === 'allowed') return cell.narrowed ? 'Allowed · tool filter active' : 'Allowed';
  if (cell.state === 'open') return 'Allowed · no target list stated, which narrows nothing';
  return 'Refused · not in its target list';
}
