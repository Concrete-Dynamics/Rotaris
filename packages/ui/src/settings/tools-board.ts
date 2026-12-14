import { DELEGATION_TOOL, declaredToolsOf, PERMISSION_PRESETS, PUBLIC_TOOL_NAMES, TOOL_IMPLEMENTATIONS, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import type { PendingChange, PendingRoleFields, PendingSettings } from './config-state.js';

/**
 * PD-CONFIG-019 (R-157): Settings › Tools' board, as data.
 *
 * The page drew the MCP servers, the hooks and a read-only inventory and no way to give a persona a tool; the chosen
 * `04-entwurf` direction draws a shelf of tool cards, the chosen persona's list, and a card deposited on the list. The
 * board here is that direction with its two contradictions resolved by the directive, and **nothing in this file
 * invents a fact about a role or a run**:
 *
 * **The read side is the RUN's policy.** The direction draws approval, egress, roots and the two limits as per-tool
 * controls, and its own `data-info-keys` annotate every one of them with run-wide keys — the annotation is the reading.
 * The four facts below are read from the snapshot and drawn as the run's; the board writes none of them, and the
 * snapshot gained the three fields it did not carry (`additional_read_only_roots`, `tool_call_timeout`,
 * `approval_timeout_seconds`) as READ fields so this file composes none of them either (PD-CONFIG-019 clause 3).
 *
 * **The write side is one act.** Adding or removing a public tool name on the chosen persona's list writes
 * `personas.<role>.tools` WHOLE — the persona's declared list plus or minus the name — because REQ-CONFIG-101 replaces
 * a capability list wholesale and a partial write would state a set neither the file nor the screen meant. It travels
 * as a role edit of destination 1 at the workspace scope, through the EXISTING pending store and its one Save
 * (PD-CONFIG-019 clause 5). `pointerToolChange` and `keyboardToolChange` are the same function's answer, so the two
 * inputs cannot disagree about the write.
 *
 * **The states are read, never composed** (PD-CONFIG-019 clause 4): a name's state is one of a closed set, each member
 * a fact the contract, the loader or the MCP listing already reads. The three server-backed words the direction drew —
 * the inert grant (REQ-MCP-058), the server's own denial (REQ-MCP-056) and "carried as a server" as an act — have no
 * per-server tool listing in this build and are drawn nowhere; the inert grant is demanded as a loader projection and
 * the whole vocabulary question is OQ-560.
 */

/** PD-CONFIG-019 clause 5: the one scope the board writes at — the per-field path's own default (REQ-CONFIG-463). */
export const TOOL_BOARD_EDIT_SCOPE = 'workspace' as const;

/** PD-CONFIG-019 clause 2: what the shelf says of a name with no executor behind it (REQ-TOOLS-004, REQ-CONFIG-277). */
export const NO_EXECUTOR_NOTE = 'Declared, with no executor registered in this build; agents are not offered it.';
/** PD-CONFIG-019 clause 4: the sentence a `delegate` entry carries — its presence is the Delegation matrix's case. */
export const DELEGATION_TOOL_NOTE = 'The delegation tool is set on its row of Settings › Delegation; this board neither adds nor removes it (PD-CONFIG-016).';
/** PD-CONFIG-019 clause 4: a list entry that is not one of this build's public names is kept as the file states it. */
export const NOT_A_PUBLIC_NAME_NOTE = 'Not one of this build’s public tool names; the board states what the file holds and never drops it quietly.';
/** PD-CONFIG-019 clause 4: a list entry that names a configured tool server (REQ-MCP-039). */
export const SERVER_NAME_NOTE = 'A configured tool server’s name in the tool list: the run carries it as a server and warns that it belongs in `mcp_servers` (REQ-MCP-039).';

/** PD-CONFIG-019 clause 2: the shelf, sorted as REQ-CONFIG-277 fixes it, with each entry's state for the persona. */
export type ShelfState = 'listed' | 'addable' | 'delegation' | 'no-executor';

export interface ShelfEntry {
  readonly name: string;
  /** REQ-CONFIG-277's description: the runtime target, or the no-executor sentence. */
  readonly description: string;
  readonly state: ShelfState;
  /** Whether the board offers the add control for this entry (false for `delegate` and for a name with no executor). */
  readonly addable: boolean;
  /** The entry's accessible description — the tool, the persona and why it cannot be added where it cannot. */
  readonly descriptionText: string;
}

/** PD-CONFIG-019 clause 4: a list card's state, one of the closed set each member of which has a fact behind it. */
export type CardState = 'listed' | 'delegation' | 'no-executor' | 'server' | 'unknown';

export interface ToolCard {
  readonly name: string;
  readonly description: string;
  readonly state: CardState;
  /** REQ-CONFIG-277's description or the note the state carries. */
  readonly note: string;
  /** Whether the card carries its removal (false for `delegate`, whose presence is PD-CONFIG-016's case). */
  readonly removable: boolean;
  /** Whether the name reached the list through an unsaved edit of this board. */
  readonly added: boolean;
}

export interface ToolShelf {
  readonly entries: readonly ShelfEntry[];
  /** The public names this build declares (the contract's count, never a literal). */
  readonly publicNames: number;
}

/** PD-CONFIG-019 clause 3: one run-wide fact, drawn at every card of the list and named as the run's. */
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
 * PD-CONFIG-019 clause 3: the four facts every card of the list states, each named as the run's and each read from the
 * snapshot. No control reaches them and nothing here is stored per tool.
 */
export function runPolicyOf(snapshot: ConfigSnapshot): readonly RunFact[] {
  const r = snapshot.runtime;
  const preset = (PERMISSION_PRESETS as readonly string[]).includes(r.permission_mode) ? r.permission_mode : 'restricted';
  const roots = `${r.sandbox_writable_roots.length} writable · ${r.additional_read_only_roots.length} read-only`;
  return [
    {
      id: 'approval',
      label: 'The run’s approval stage',
      value: PRESET_WORD[preset] ?? preset,
      explanation: 'The stage the run starts at: Restricted refuses, Ask asks before a call runs, Autonomous allows. It is the run’s, set in Settings › Permissions, and the same for every tool.',
    },
    {
      id: 'egress',
      label: 'The run’s network egress',
      value: `${EGRESS_WORD[r.network_egress_policy] ?? r.network_egress_policy} · ${r.network_allowed_hosts.length} allowed · ${r.network_denied_hosts.length} denied`,
      explanation: 'What the run does with a call that leaves this machine: Allow lets it through, Ask holds a foreign host, Deny refuses it. The two host lists decide first. It is the run’s, not this tool’s.',
    },
    {
      id: 'roots',
      label: 'The run’s roots',
      value: `${roots} · outside ${r.allow_outside_workspace ? 'allowed' : 'refused'}`,
      explanation: 'The writable roots a call may write under, the additional read-only roots it may read outside the workspace, and whether reading outside the workspace is allowed at all. All three are the run’s (REQ-CONFIG-468).',
    },
    {
      id: 'limits',
      label: 'The run’s limits',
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

/** PD-CONFIG-019 clause 5: one input's press on a name — the act, before either input has a shape. */
export interface ToolPress {
  readonly kind: 'add' | 'remove';
  readonly tool: string;
}

/**
 * PD-CONFIG-019 clause 5: the ONE answer a press makes, whether it came from a keyboard or from a pointer: the pending
 * change that writes the persona's list whole, or `null` where the press means nothing (the delegation tool, whose
 * presence is the Delegation matrix's case; an add of a name the list already holds). Both inputs call this function —
 * there is no second implementation that could disagree.
 */
export function toolPressChange(persona: string, tools: readonly string[], press: ToolPress): Extract<PendingChange, { kind: 'role' }> | null {
  if (press.tool === DELEGATION_TOOL) return null;
  if (press.kind === 'add') {
    if (tools.includes(press.tool)) return null;
    return { kind: 'role', role: persona, scope: TOOL_BOARD_EDIT_SCOPE, tools: [...tools, press.tool] };
  }
  return { kind: 'role', role: persona, scope: TOOL_BOARD_EDIT_SCOPE, tools: tools.filter((name) => name !== press.tool) };
}

/** The keyboard route's change — the same function's answer as the pointer's (PD-CONFIG-019 clause 8). */
export function keyboardToolChange(persona: string, tools: readonly string[], press: ToolPress) {
  return toolPressChange(persona, tools, press);
}
/** The pointer route's change — the drag or the press; identical by construction. */
export function pointerToolChange(persona: string, tools: readonly string[], press: ToolPress) {
  return toolPressChange(persona, tools, press);
}

/** PD-CONFIG-019 clause 4: the shelf, with each entry's state for the persona drawn from the contract. */
export function toolShelfOf(snapshot: ConfigSnapshot | null, pending: PendingSettings | null, persona: string): ToolShelf {
  const role = snapshot?.roles.find((r) => r.role === persona) ?? null;
  const listed = role === null ? [] : effectiveToolsOf(role, pending);
  const entries: ShelfEntry[] = [...PUBLIC_TOOL_NAMES]
    .sort((a, b) => a.localeCompare(b))
    .map((name) => {
      const description = TOOL_IMPLEMENTATIONS[name] ?? NO_EXECUTOR_NOTE;
      const inList = listed.includes(name);
      const state: ShelfState = name === DELEGATION_TOOL ? 'delegation' : TOOL_IMPLEMENTATIONS[name] === null ? 'no-executor' : inList ? 'listed' : 'addable';
      const addable = state === 'addable';
      const descriptionText = state === 'delegation' ? DELEGATION_TOOL_NOTE : state === 'no-executor' ? NO_EXECUTOR_NOTE : inList ? `Already in ${persona}’s tool list.` : `Adds ${name} to ${persona}’s tool list, unsaved until Save.`;
      return { name, description, state, addable, descriptionText };
    });
  return { entries, publicNames: PUBLIC_TOOL_NAMES.length };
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
      const state: CardState = name === DELEGATION_TOOL ? 'delegation' : noExecutor ? 'no-executor' : serverNames.includes(name) ? 'server' : isPublic ? 'listed' : 'unknown';
      const note = state === 'delegation' ? DELEGATION_TOOL_NOTE : state === 'no-executor' ? NO_EXECUTOR_NOTE : state === 'server' ? SERVER_NAME_NOTE : state === 'unknown' ? NOT_A_PUBLIC_NAME_NOTE : TOOL_IMPLEMENTATIONS[name as keyof typeof TOOL_IMPLEMENTATIONS] ?? '';
      return { name, description: isPublic ? TOOL_IMPLEMENTATIONS[name as keyof typeof TOOL_IMPLEMENTATIONS] ?? NO_EXECUTOR_NOTE : NOT_A_PUBLIC_NAME_NOTE, state, note, removable: name !== DELEGATION_TOOL, added: !declared.includes(name) };
    });
}

/** PD-CONFIG-019 clause 6: the four counts the board can read, and nothing else. */
export interface ToolBoardCounts {
  /** The chosen persona's declared list as the screen holds it. */
  readonly declared: number;
  /** The public names this build declares (REQ-TOOLS-001's closed vocabulary). */
  readonly publicNames: number;
  /** How many of the declared names this build registers no executor behind. */
  readonly withoutExecutor: number;
  /** How many tool servers are configured (the MCP listing's rows); `null` while the listing has not arrived. */
  readonly servers: number | null;
}

export function toolCountsOf(snapshot: ConfigSnapshot | null, pending: PendingSettings | null, persona: string, serverNames: readonly string[] | null): ToolBoardCounts {
  const role = snapshot?.roles.find((r) => r.role === persona) ?? null;
  const listed = role === null ? [] : effectiveToolsOf(role, pending);
  return {
    declared: listed.length,
    publicNames: PUBLIC_TOOL_NAMES.length,
    withoutExecutor: listed.filter((name) => TOOL_IMPLEMENTATIONS[name as keyof typeof TOOL_IMPLEMENTATIONS] === null).length,
    servers: serverNames === null ? null : serverNames.length,
  };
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
  return { kind: 'role', role: persona, scope: TOOL_BOARD_EDIT_SCOPE, tools: next };
}
