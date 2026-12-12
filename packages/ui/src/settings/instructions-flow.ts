import type { ConfigSnapshot, InstructionStateName, RoleView } from '@rotaris/contracts';
import type { PendingChange, PendingRoleFields, PendingSettings } from './config-state.js';

/**
 * PD-CONFIG-017 (R-154): Settings › Instructions' flow of the prompt assembly, as data.
 *
 * The page drew an inventory of instruction files and nothing else. The approved direction (`04-entwurf` of
 * `docs/design/mockup/settings-instructions/`) draws the **order** in which the engine builds an agent's system prompt
 * — the six stages below — and seats the one edit surface at the stage it changes, the role's own prompt.
 *
 * **Nothing here invents a fact.** The order is `REQ-WORKSPACE-060`'s context units (workspace context, the skill
 * catalogue, the force-loaded skill bodies, persona memory) with `PD-TOOLS-012` revision 2's product statement after
 * them, and the role's prompt and playbook before them; the run override layer and the MCP section follow the role's
 * instructions (`REQ-ORCH-025`, `REQ-MCP-101`). What each stage *states* is read off the snapshot or the contract and
 * is never a size, a token count, a lock or an activity mark the snapshot does not carry.
 *
 * **Persona memory is named as unpublished on purpose.** It is a slot in the context order nothing in this build
 * appends to: `PD-CONFIG-017` clause 5 makes that the stage's whole statement rather than a row of zero bytes.
 *
 * **The one editable stage writes three fields and claims an effect for two of them.** A role's inline
 * `system_prompt` and its `system_prompt_file` are read by the run host's persona resolver, in that order
 * (`REQ-CONFIG-100`); `model_family_variants` is parsed and stored and **read by nothing** in this build, so the
 * surface stores it and states no effect for it (the directive records that).
 */

/** PD-CONFIG-017: the scope the editor opens on; the workspace file is destination 1's own default (REQ-CONFIG-463). */
export const INSTRUCTIONS_EDIT_SCOPE = 'workspace' as const;

/** The three sources a role's prompt may come from, in the precedence the run host resolves them (REQ-CONFIG-100). */
export type PromptSource = 'inline' | 'file' | 'builtin';

/** The source control's three options, in the order the drawn direction offers them. */
export const PROMPT_SOURCES: readonly { readonly source: PromptSource; readonly label: string }[] = Object.freeze([
  { source: 'builtin', label: 'Built in' },
  { source: 'file', label: 'File' },
  { source: 'inline', label: 'Inline' },
]);

export const PROMPT_SOURCE_LABEL: Readonly<Record<PromptSource, string>> = Object.freeze({
  builtin: 'Built in', file: 'File', inline: 'Inline',
});

/**
 * PD-CONFIG-017 clause 4: why an empty inline prompt is refused where the empty string would otherwise be stored.
 * The run host reads a falsy `system_prompt` as unstated and falls through to `system_prompt_file`
 * (`apps/desktop/src/run-host/configuration.ts`), so a stored empty string would leave this screen drawing "Inline"
 * while the agent received the file. The sentence is the same one the surface shows and the directive quotes.
 */
export const INLINE_EMPTY_REASON =
  'An empty inline prompt is not stored: the run host reads an empty system_prompt as unstated and falls through to the prompt ' +
  'file, so the screen would say "Inline" while the agent received the file. Pick another source, or empty the field on purpose ' +
  'to remove the inline prompt.';

/** PD-CONFIG-017 clause 4: why choosing "File" with no path writes nothing. */
export const FILE_NEEDS_PATH_REASON =
  'A prompt file needs a path: type one, or choose another source. The path is a value — this screen never reads, creates or ' +
  'deletes the file it names.';

/** The six stages of the prompt assembly, in the order the engine builds it. */
export interface InstructionStage {
  readonly key: 'role' | 'playbook' | 'context' | 'skills' | 'memory' | 'statement';
  readonly title: string;
  /** What the stage contributes, in one clause. */
  readonly detail: string;
  /** The key(s) of `REQ-CONFIG-100`'s prompt fields, or the file/section the stage is read from, for the stage's hint. */
  readonly keys: string;
}

export const INSTRUCTION_STAGES: readonly InstructionStage[] = Object.freeze([
  {
    key: 'role',
    title: 'Role system prompt',
    detail: 'The role’s own instructions, before anything else: an inline prompt, else the prompt file it names, else the built-in role’s prompt.',
    keys: 'personas.<role>.system_prompt · system_prompt_file',
  },
  {
    key: 'playbook',
    title: 'Playbook cell',
    detail: 'The role’s playbook — eight slots, resolved by role, classified intent and model tier, with a workspace or global override in playbooks/ re-wording a slot.',
    keys: 'playbooks/',
  },
  {
    key: 'context',
    title: 'Workspace context',
    detail: 'The instruction files that reach every agent, in discovery order, each wrapped in its own source comment; an enabled override file suppresses its own base file and nothing else.',
    keys: 'instructions.overrides',
  },
  {
    key: 'skills',
    title: 'Skill catalogue and force-loaded bodies',
    detail: 'The listed skills, one line each, then the bodies of the skills set to load always, appended in full without their frontmatter.',
    keys: 'skills.enabled · skills.overrides · skills.invocation_overrides',
  },
  {
    key: 'memory',
    title: 'Persona memory',
    detail: 'A reserved slot in the context order. Nothing in this build appends it to a prompt, so the stage reserves the place and claims nothing.',
    keys: '(reserved — not built)',
  },
  {
    key: 'statement',
    title: 'Product statement and run override',
    detail: 'The product statement naming the application’s own workspace directories comes last among the always-active units; the MCP section and the run override layer follow the role’s instructions where either applies.',
    keys: 'PD-TOOLS-012 revision 2 · REQ-ORCH-025 · REQ-MCP-101',
  },
]);

/** The three prompt values as the screen shows them: the pending edit where one exists, the file's value otherwise. */
export interface PromptValues {
  readonly systemPrompt: string | null;
  readonly systemPromptFile: string | null;
  readonly modelFamilyVariants: Readonly<Record<string, string>> | null;
  /** Whether the pending state carries an edit of this role at the scope (what marks the stage unsaved). */
  readonly edited: boolean;
}

/** The pending edit of one role at one scope, or undefined where the user has touched nothing there. */
export function promptEditOf(pending: PendingSettings | null, role: string, scope: 'workspace' | 'global'): PendingRoleFields | undefined {
  return pending?.roles[role]?.[scope];
}

/** The role's prompt values under the pending state. */
export function promptValuesOf(role: RoleView | undefined, pending: PendingSettings | null, scope: 'workspace' | 'global'): PromptValues {
  const edit = role === undefined ? undefined : pending?.roles[role.role]?.[scope];
  return {
    systemPrompt: edit?.systemPrompt !== undefined ? edit.systemPrompt : role?.systemPrompt ?? null,
    systemPromptFile: edit?.systemPromptFile !== undefined ? edit.systemPromptFile : role?.systemPromptFile ?? null,
    modelFamilyVariants: edit?.modelFamilyVariants !== undefined ? edit.modelFamilyVariants : role?.modelFamilyVariants ?? null,
    edited: edit !== undefined && (edit.systemPrompt !== undefined || edit.systemPromptFile !== undefined || edit.modelFamilyVariants !== undefined),
  };
}

/**
 * REQ-CONFIG-100 with the run host's own rule: a stated inline prompt wins over a prompt file, which wins over the
 * built-in role's prompt. The test is the run host's — a non-empty string — so this reads the same question the
 * resolver answers.
 */
export function promptSourceOf(values: Pick<PromptValues, 'systemPrompt' | 'systemPromptFile'>): PromptSource {
  if (typeof values.systemPrompt === 'string' && values.systemPrompt.trim() !== '') return 'inline';
  if (typeof values.systemPromptFile === 'string' && values.systemPromptFile.trim() !== '') return 'file';
  return 'builtin';
}

/** Whether a stated key is replaced by one above it — the relationship the page states beside the edited layer. */
export function promptReplacementOf(values: PromptValues): { readonly replaces: 'file' | 'builtin' | null; readonly fileStands: boolean } {
  const source = promptSourceOf(values);
  return { replaces: source === 'inline' ? (values.systemPromptFile === null ? 'builtin' : 'file') : null, fileStands: source === 'file' };
}

/** The variant rows the editor draws: the map's entries in the file's own order, then one empty row to add another. */
export function variantRowsOf(values: PromptValues): readonly { readonly family: string; readonly variant: string }[] {
  return Object.entries(values.modelFamilyVariants ?? {}).map(([family, variant]) => ({ family, variant }));
}

/** PD-CONFIG-017 clause 4: the source press's own plan — what it writes, or why it writes nothing. */
export interface SourcePressPlan {
  readonly ok: boolean;
  readonly change: Extract<PendingChange, { kind: 'role' }> | null;
  readonly reason: string | null;
}

/**
 * PD-CONFIG-017 clause 3/4: the change a press on the source control makes, or the reason it makes none.
 *
 * *Built in* clears both keys. *File* keeps the path the role already names (or the one already typed) and clears the
 * inline prompt; with no path at all the press is **refused** rather than writing a file source that names no file.
 * *Inline* keeps the text already typed; with none it is refused, because a stored empty inline prompt is exactly the
 * lie clause 4 exists to prevent.
 */
export function sourcePressPlan(role: string, scope: 'workspace' | 'global', values: PromptValues, source: PromptSource): SourcePressPlan {
  const change = (fields: Partial<Extract<PendingChange, { kind: 'role' }>>) => ({ ok: true as const, change: { kind: 'role' as const, role, scope, ...fields }, reason: null });
  if (source === 'builtin') return change({ systemPrompt: null, systemPromptFile: null });
  if (source === 'file') {
    return typeof values.systemPromptFile === 'string' && values.systemPromptFile.trim() !== ''
      ? change({ systemPrompt: null, systemPromptFile: values.systemPromptFile })
      : { ok: false, change: null, reason: FILE_NEEDS_PATH_REASON };
  }
  return typeof values.systemPrompt === 'string' && values.systemPrompt.trim() !== ''
    ? change({ systemPrompt: values.systemPrompt })
    : { ok: false, change: null, reason: INLINE_EMPTY_REASON };
}

/**
 * PD-CONFIG-017 clause 4: the change an edit of the inline text makes. A non-empty text sets it; an **emptied** field
 * removes the inline key (the sentence the directive fixes) rather than storing the empty string the run host reads as
 * unstated.
 */
export function inlineTextChange(role: string, scope: 'workspace' | 'global', text: string): Extract<PendingChange, { kind: 'role' }> {
  return { kind: 'role', role, scope, systemPrompt: text.trim() === '' ? null : text };
}

/** PD-CONFIG-017 clause 3: the change the path field makes; an emptied field removes the key. */
export function promptFilePathChange(role: string, scope: 'workspace' | 'global', path: string): Extract<PendingChange, { kind: 'role' }> {
  return { kind: 'role', role, scope, systemPromptFile: path.trim() === '' ? null : path };
}

/**
 * PD-CONFIG-017 clause 6: the change the variant rows make, the map written WHOLE. A map that has become empty removes
 * the key where neither file states one; where a lower layer does state one, the empty map is sent, because a map is
 * replaced wholesale and stating none is the only way to clear that layer's (REQ-CONFIG-100, REQ-CONFIG-258's rule).
 */
export function variantsChange(
  role: string,
  scope: 'workspace' | 'global',
  rows: readonly { readonly family: string; readonly variant: string }[],
  fileStatesOne: boolean,
): Extract<PendingChange, { kind: 'role' }> {
  const map: Record<string, string> = {};
  for (const row of rows) if (row.family.trim() !== '') map[row.family.trim()] = row.variant;
  return { kind: 'role', role, scope, modelFamilyVariants: Object.keys(map).length === 0 && !fileStatesOne ? null : map };
}

/** The stage-3 summary: how many instruction files reach agents and how many the screen holds off (PD-WORKSPACE-002). */
export function instructionFileCounts(snapshot: ConfigSnapshot | null, pending: Readonly<Record<string, InstructionStateName>> | undefined): { readonly total: number; readonly off: number } {
  const policy = snapshot?.instructionsPolicy.overrides ?? {};
  const rows = snapshot?.instructions ?? [];
  return { total: rows.length, off: rows.filter((row) => (pending?.[row.id] ?? policy[row.id] ?? 'on') === 'off').length };
}

/**
 * The stage-4 summary, read off `skills:` as the files resolve it (REQ-CONFIG-166..169). The DISCOVERED skills are the
 * run host's catalogue and are not in the snapshot, so this states the policy the snapshot holds and no catalogue the
 * page cannot see.
 */
export function skillPolicySummary(snapshot: ConfigSnapshot | null): string {
  const skills = snapshot?.skills;
  if (skills === undefined) return 'No configuration is loaded.';
  if (!skills.enabled) return 'Skills are switched off for this workspace, so no catalogue and no body is carried.';
  const loads = Object.keys(skills.overrides).length;
  const invocations = Object.keys(skills.invocation_overrides).length;
  return `${loads === 1 ? '1 skill' : `${loads} skills`} carry a load-mode policy · ${invocations === 1 ? '1 skill' : `${invocations} skills`} carry an invocation policy`;
}
