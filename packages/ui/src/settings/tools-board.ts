import { declaredToolsOf, PERMISSION_PRESETS, PUBLIC_TOOL_NAMES, TOOL_IMPLEMENTATIONS, type ConfigSnapshot, type PublicToolName, type RoleView } from '@rotaris/contracts';
import { TOOL_CATALOGUE } from './tool-catalogue.js';
import type { PendingChange, PendingRoleFields, PendingSettings } from './config-state.js';

/**
 * PD-CONFIG-019 revision 2: Settings › Tools as data — one entry per public tool, whether the chosen persona has it, and
 * the change a press makes.
 *
 * **One act.** Switching a tool writes `personas.<role>.tools` WHOLE (REQ-CONFIG-101 replaces a capability list) as a role
 * edit at the workspace scope, through the one pending store and its one Save. The delegation tool is a tool like any
 * other here: Settings › Delegation writes the same field at the same scope, so the two pages cannot disagree.
 *
 * **The states are read, never composed**: from the contract, the snapshot and the MCP listing (OQ-560 asks for the rest).
 * The run's policy is the RUN's; nothing is stored per tool.
 */
/** PD-CONFIG-019 clause 5: the one scope the board writes at — the per-field path's own default (REQ-CONFIG-463). */
export const TOOL_BOARD_EDIT_SCOPE = 'workspace' as const;

/** PD-CONFIG-019 clause 2: what the shelf says of a name with no executor behind it (REQ-TOOLS-004, REQ-CONFIG-277). */
export const NO_EXECUTOR_NOTE = 'Declared, with no executor registered in this build; agents are not offered it.';
/** PD-CONFIG-019 clause 4: a list entry that is not one of this build's public names is kept as the file states it. */
export const NOT_A_PUBLIC_NAME_NOTE = 'Not one of this build’s tools. It stays because the file lists it; switch it off to remove it.';
/** PD-CONFIG-019 clause 4: a list entry that names a configured tool server (REQ-MCP-039). */
export const SERVER_NAME_NOTE = 'The name of an MCP server, which belongs under mcp_servers and not in the tool list.';

/** PD-CONFIG-019 clause 2: every public tool in the catalogue's order, with each entry's state for the persona. */
export type ShelfState = 'listed' | 'addable' | 'no-executor';

export interface ShelfEntry {
  readonly name: PublicToolName;
  /** REQ-CONFIG-277's description: the runtime target, or the no-executor sentence. */
  readonly description: string;
  readonly state: ShelfState;
}

/** PD-CONFIG-019 clause 4: a list card's state, one of the closed set each member of which has a fact behind it. */
export type CardState = 'listed' | 'no-executor' | 'server' | 'unknown';

export interface ToolCard {
  readonly name: string;
  readonly description: string;
  readonly state: CardState;
  /** REQ-CONFIG-277's description or the note the state carries. */
  readonly note: string;
  /** Whether the name reached the list through an unsaved edit of this board. */
  readonly added: boolean;
}

/** PD-CONFIG-019 clause 3: one run-wide fact, stated once for all the tools. */
export interface RunFact {
  readonly id: 'approval' | 'egress' | 'roots' | 'limits';
  readonly label: string;
  readonly value: string;
  readonly explanation: string;
}

/** The three approval words REQ-TOOLS-041's vocabulary gives, spelled as the surface shows them. */
const PRESET_WORD: Readonly<Record<string, string>> = Object.freeze({ restricted: 'Restricted', ask: 'Ask', autonomous: 'Autonomous' });
const EGRESS_WORD: Readonly<Record<string, string>> = Object.freeze({ allow: 'Allow', ask: 'Ask', deny: 'Deny' });

/** `0` is an unlimited wait (REQ-CONFIG-126/REQ-TOOLS-055): never shown as "0 seconds". */
export function secondsPhrase(seconds: number): string {
  return seconds === 0 ? 'no deadline' : `${seconds} s`;
}

/**
 * PD-CONFIG-019 clause 3: the four facts that hold for every tool of a run, each read from the
 * snapshot. No control reaches them and nothing here is stored per tool.
 */
export function runPolicyOf(snapshot: ConfigSnapshot): readonly RunFact[] {
  const r = snapshot.runtime;
  const preset = (PERMISSION_PRESETS as readonly string[]).includes(r.permission_mode) ? r.permission_mode : 'restricted';
  const roots = `${r.sandbox_writable_roots.length} writable · ${r.additional_read_only_roots.length} read-only`;
  return [
    {
      id: 'approval',
      label: 'Approval',
      value: PRESET_WORD[preset] ?? preset,
      explanation: 'The stage the run starts at: Restricted refuses, Ask asks before a call runs, Autonomous allows. It is the run’s, set in Settings › Permissions, and the same for every tool.',
    },
    {
      id: 'egress',
      label: 'Network',
      value: `${EGRESS_WORD[r.network_egress_policy] ?? r.network_egress_policy} · ${r.network_allowed_hosts.length} allowed · ${r.network_denied_hosts.length} denied`,
      explanation: 'What the run does with a call that leaves this machine: Allow lets it through, Ask holds a foreign host, Deny refuses it. The two host lists decide first. It is the run’s, not this tool’s.',
    },
    {
      id: 'roots',
      label: 'Folders',
      value: `${roots} · outside ${r.allow_outside_workspace ? 'allowed' : 'refused'}`,
      explanation: 'The writable roots a call may write under, the additional read-only roots it may read outside the workspace, and whether reading outside the workspace is allowed at all. All three are the run’s (REQ-CONFIG-468).',
    },
    {
      id: 'limits',
      label: 'Time limits',
      value: `${secondsPhrase(r.tool_call_timeout)} per call · ${secondsPhrase(r.approval_timeout_seconds)} per question`,
      explanation: 'A call is abandoned at the tool-call timeout, and an approval or a question waits at most the approval timeout — or without a deadline where that is 0. Both are the run’s (REQ-CONFIG-115, REQ-CONFIG-126).',
    },
  ];
}

/** The pending edit for one role at the board's scope, or undefined where the user has touched nothing. */
export function editOf(pending: PendingSettings | null, role: string): PendingRoleFields | undefined {
  return pending?.roles[role]?.[TOOL_BOARD_EDIT_SCOPE];
}

/**
 * PD-CONFIG-019 clause 5: the list a role holds once the pending edit is saved — REQ-CONFIG-101's `tools` where the
 * user has touched it, else the declared list (`declaredToolsOf`: the stated list, else the built-in declaration).
 */
export function effectiveToolsOf(role: RoleView, pending: PendingSettings | null): readonly string[] {
  const edit = editOf(pending, role.role);
  return edit?.tools ?? declaredToolsOf(role.role, role.tools);
}

/** Why the last tool cannot be switched off (`toolPressChange`). */
export const LAST_TOOL_NOTE = 'The last tool stays on: with none listed, the persona would get its built-in tools back.';

/** PD-CONFIG-019 clause 5: one input's press on a name — the act, before either input has a shape. */
export interface ToolPress {
  readonly kind: 'add' | 'remove';
  readonly tool: string;
}

/**
 * PD-CONFIG-019 clause 5: the ONE answer a press makes, whether it came from a keyboard or from a pointer: the pending
 * change that writes the persona's list whole, or `null` where the press means nothing: an add of a name the list
 * already holds, or the removal of the last one. An empty `tools` states nothing, so the persona would fall back to its
 * built-in tools (`declaredToolsOf`): the opposite of the press. Where the saved list (`declared`) is itself empty, an
 * empty list is that list again, and the press takes the edit back.
 */
export function toolPressChange(persona: string, tools: readonly string[], press: ToolPress, declared: readonly string[] = tools): Extract<PendingChange, { kind: 'role' }> | null {
  if (press.kind === 'add') {
    if (tools.includes(press.tool)) return null;
    return { kind: 'role', role: persona, scope: TOOL_BOARD_EDIT_SCOPE, tools: [...tools, press.tool] };
  }
  const rest = tools.filter((name) => name !== press.tool);
  return rest.length === 0 && declared.length > 0 ? null : { kind: 'role', role: persona, scope: TOOL_BOARD_EDIT_SCOPE, tools: rest };
}

/** PD-CONFIG-019 clause 4: the shelf, with each entry's state for the persona drawn from the contract. */
export function toolShelfOf(snapshot: ConfigSnapshot | null, pending: PendingSettings | null, persona: string): readonly ShelfEntry[] {
  const role = snapshot?.roles.find((r) => r.role === persona) ?? null;
  const listed = role === null ? [] : effectiveToolsOf(role, pending);
  return (Object.keys(TOOL_CATALOGUE) as PublicToolName[]).map((name) => ({
    name,
    description: TOOL_IMPLEMENTATIONS[name] ?? NO_EXECUTOR_NOTE,
    state: TOOL_IMPLEMENTATIONS[name] === null ? 'no-executor' : listed.includes(name) ? 'listed' : 'addable',
  }));
}

/**
 * PD-CONFIG-019 clause 4: the chosen persona's list as cards. The declared list is the list; a name the contract does
 * not declare stays with its own note, and the state words come from the contract and the MCP listing alone.
 */
export function toolCardsOf(snapshot: ConfigSnapshot | null, pending: PendingSettings | null, persona: string, serverNames: readonly string[]): readonly ToolCard[] {
  const role = snapshot?.roles.find((r) => r.role === persona) ?? null;
  if (role === null) return [];
  const declared = declaredToolsOf(role.role, role.tools);
  const listed = effectiveToolsOf(role, pending);
  return listed.map((name) => {
      const isPublic = (PUBLIC_TOOL_NAMES as readonly string[]).includes(name);
      const noExecutor = TOOL_IMPLEMENTATIONS[name as keyof typeof TOOL_IMPLEMENTATIONS] === null;
      const state: CardState = noExecutor ? 'no-executor' : serverNames.includes(name) ? 'server' : isPublic ? 'listed' : 'unknown';
      const note = state === 'no-executor' ? NO_EXECUTOR_NOTE : state === 'server' ? SERVER_NAME_NOTE : state === 'unknown' ? NOT_A_PUBLIC_NAME_NOTE : TOOL_IMPLEMENTATIONS[name as keyof typeof TOOL_IMPLEMENTATIONS] ?? '';
      return { name, description: isPublic ? TOOL_IMPLEMENTATIONS[name as keyof typeof TOOL_IMPLEMENTATIONS] ?? NO_EXECUTOR_NOTE : NOT_A_PUBLIC_NAME_NOTE, state, note, added: !declared.includes(name) };
    });
}

/** One unsaved change of one persona's list, as REQ-CONFIG-101's whole-list write leaves it. */
export interface UnsavedListEdit {
  readonly persona: string;
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/**
 * PD-CONFIG-019 clause 8: every persona whose list the store holds an unsaved edit for, with the names added and
 * removed against the persona's declared list — so the board can say whose list is unsaved when the chooser has moved
 * away from it. The store is keyed by role, so an edit at persona A survives a switch to B; this function is what
 * keeps it readable.
 */
export function unsavedListEdits(pending: PendingSettings | null, roles: readonly RoleView[]): readonly UnsavedListEdit[] {
  if (pending === null) return [];
  return roles.flatMap((role) => {
    const edit = editOf(pending, role.role);
    if (edit?.tools === undefined) return [];
    const declared = declaredToolsOf(role.role, role.tools);
    const { added, removed } = listChanges(declared, edit.tools);
    return added.length === 0 && removed.length === 0 ? [] : [{ persona: role.role, added, removed }];
  });
}

/** The names added to and removed from a list, order-preserving: what an unsaved edit did. */
export function listChanges(before: readonly string[], after: readonly string[]): { readonly added: readonly string[]; readonly removed: readonly string[] } {
  return { added: after.filter((name) => !before.includes(name)), removed: before.filter((name) => !after.includes(name)) };
}

/**
 * PD-CONFIG-019 clause 8: taking ONE change back — the other changes of that list standing as they stand. The answer
 * is the persona's declared list plus the additions, minus the removals, with the taken-back change left out (its name
 * re-inserted where it was removed, dropped where it was added).
 */
export function takeBackToolChange(persona: string, snapshot: ConfigSnapshot | null, pending: PendingSettings | null, press: ToolPress): Extract<PendingChange, { kind: 'role' }> | null {
  const role = snapshot?.roles.find((r) => r.role === persona) ?? null;
  if (role === null) return null;
  const declared = declaredToolsOf(role.role, role.tools);
  const listed = effectiveToolsOf(role, pending);
  const { added, removed } = listChanges(declared, listed);
  if (press.kind === 'add' && !added.includes(press.tool)) return null;
  if (press.kind === 'remove' && !removed.includes(press.tool)) return null;
  const keptAdded = added.filter((name) => name !== press.tool);
  const keptRemoved = removed.filter((name) => name !== press.tool);
  const next = declared.filter((name) => !keptRemoved.includes(name)).concat(keptAdded.filter((name) => !declared.includes(name)));
  // The removals left without this addition would empty the list, which cannot be stated: the whole edit goes back.
  return { kind: 'role', role: persona, scope: TOOL_BOARD_EDIT_SCOPE, tools: next.length === 0 ? declared : next };
}
