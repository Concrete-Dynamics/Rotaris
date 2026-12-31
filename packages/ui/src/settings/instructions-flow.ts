import { t } from '@rotaris/i18n';
import { instructionFileStates, isBuiltInRole, type ConfigSnapshot, type InstructionFileState, type InstructionStateName, type RoleView, type SkillInvocationModeName, type SkillLoadModeName, type SkillsState } from '@rotaris/contracts';
import { sameValue, type PendingChange, type PendingSettings } from './config-state.js';

/**
 * PD-CONFIG-017 revision 2 (R-154): Settings › Instructions answers first. A strip names, for the persona it selects, the
 * parts the engine assembles in their order — role prompt, playbook, instruction files, skills, the note about Rotaris's own
 * folders — each with what the settings select for it; the sections follow. This module is that page as data.
 *
 * **A part states only what the snapshot or the contract holds.** Prompt origins are not in the snapshot, so the role prompt
 * names the merged saved source and marks an edit "unsaved" rather than guessing what Save will leave (finding 25). A file
 * states what the settings make of it, never that a run read it.
 *
 * **The one editable part writes three fields and claims an effect for two of them.** A role's inline `system_prompt` and
 * its `system_prompt_file` are read by the run host's persona resolver, in that order (`REQ-CONFIG-100`);
 * `model_family_variants` is parsed and stored and read by nothing in this build.
 */

/** PD-CONFIG-017: the scope the editor opens on; the workspace file is destination 1's own default (REQ-CONFIG-463). */
export const INSTRUCTIONS_EDIT_SCOPE = 'workspace' as const;

/** The three sources a role's prompt may come from, in the precedence the run host resolves them (REQ-CONFIG-100). */
export type PromptSource = 'inline' | 'file' | 'builtin';

/** The source control's three options, in the order the drawn direction offers them. */
export const PROMPT_SOURCES: readonly { readonly source: PromptSource; readonly label: string }[] = Object.freeze([
  { source: 'builtin', get label() { return t('settings.instructionsFlow.builtIn'); } },
  { source: 'file', get label() { return t('settings.instructionsFlow.file'); } },
  { source: 'inline', get label() { return t('settings.instructionsFlow.inline'); } },
]);

/**
 * PD-CONFIG-017 clause 4: why an empty inline prompt is refused where the empty string would otherwise be stored.
 * The run host reads a falsy `system_prompt` as unstated and falls through to `system_prompt_file`
 * (`apps/desktop/src/run-host/configuration.ts`), so a stored empty string would leave this screen drawing "Inline"
 * while the agent received the file.
 */
export const INLINE_EMPTY_REASON = () => t('settings.instructionsFlow.anEmptyInlinePromptIsNot');

/** PD-CONFIG-017 clause 4: why choosing "File" with no path writes nothing. */
export const FILE_NEEDS_PATH_REASON = () => t('settings.instructionsFlow.aPromptFileNeedsAPath');

/** REQ-ORCH-009: the classifier is told its own fixed prompt; no part of this page reaches it. */
export const INTENT_CLASSIFIER = 'intent-classifier';

/** The three prompt values as the screen shows them: the pending edit where one exists, the file's value otherwise. */
export interface PromptValues {
  readonly systemPrompt: string | null;
  readonly systemPromptFile: string | null;
  readonly modelFamilyVariants: Readonly<Record<string, string>> | null;
  /** Whether the pending state carries an edit of this role at the scope. */
  readonly edited: boolean;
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

/**
 * The strip's role-prompt part and the section head: the merged SAVED source, and "· unsaved" while either scope holds an
 * edit of the text or the path that differs from it (r2 #1). A persona the files add has no built-in prompt
 * (`run-host/configuration.ts`), so nothing stated is "none" for it.
 */
export function promptSourceWord(role: RoleView, pending: PendingSettings | null): string {
  const source = promptSourceOf(role);
  const word = source === 'inline' ? t('settings.instructionsFlow.yourText2') : source === 'file' ? t('settings.instructionsFlow.file2', { systemPromptFile: role.systemPromptFile ?? '' }) : isBuiltInRole(role.role) ? t('settings.instructionsFlow.builtIn2') : t('common.none');
  const edits = pending?.roles[role.role];
  const unsaved = [edits?.workspace, edits?.global].some((e) => e !== undefined
    && ((e.systemPrompt !== undefined && e.systemPrompt !== role.systemPrompt) || (e.systemPromptFile !== undefined && e.systemPromptFile !== role.systemPromptFile)));
  return unsaved ? t('settings.instructionsFlow.unsaved', { word }) : word;
}

/** The facts line's last clause: what the edited layer's prompt replaces. A persona with no built-in prompt replaces none. */
export function promptReplacesWord(values: PromptValues, builtIn: boolean): string {
  const source = promptSourceOf(values);
  if (source === 'inline' && promptSourceOf({ systemPrompt: null, systemPromptFile: values.systemPromptFile }) === 'file') return t('settings.instructionsFlow.yourTextReplacesTheFile');
  if (source === 'inline' && builtIn) return t('settings.instructionsFlow.yourTextReplacesTheBuiltIn');
  if (source === 'file' && builtIn) return t('settings.instructionsFlow.theFileReplacesTheBuiltIn');
  return t('settings.instructionsFlow.replacesNothing');
}

/** Finding 18: every built-in role gets a playbook picked per task (`run-host/intent.ts`); a persona the files add gets none. */
export function playbookWord(role: string): string {
  return isBuiltInRole(role) ? t('settings.instructionsFlow.pickedPerTask') : t('settings.instructionsFlow.noneForThisPersona');
}

/** Finding 19: the run's goal and override reach the entry persona alone; the MCP section reaches any persona given tools. */
export function thenLine(role: string, entry: string): string {
  return role === entry ? t('settings.instructionsFlow.thenWhenARunHasThem') : t('settings.instructionsFlow.thenMCPToolsWhenThePersona');
}

/** One instruction file as the page states it: the settings' outcome (C7) and whether its switch is unsaved. */
export interface InstructionFileOutcome {
  readonly state: InstructionFileState;
  readonly unsaved: boolean;
}

/**
 * PD-CONFIG-017 revision 2 §1: each file's outcome under the PENDING policy, by `contracts`' one rule, and "unsaved" where
 * its own switch differs from the saved one, whatever the outcome (r2 #2). A configuration that did not load uses nothing.
 */
export function instructionFileOutcomes(snapshot: ConfigSnapshot, pending: Readonly<Record<string, InstructionStateName>> | undefined): Readonly<Record<string, InstructionFileOutcome>> {
  const saved = snapshot.instructionsPolicy.overrides;
  const policy = { ...saved, ...pending };
  const states = instructionFileStates(snapshot.instructions, policy, snapshot.loadOk && snapshot.injectAgentsMd);
  return Object.fromEntries(snapshot.instructions.map((f) => [f.id, {
    state: states[f.id] ?? { kind: 'not-used' },
    unsaved: (policy[f.id] ?? 'on') !== (saved[f.id] ?? 'on'),
  }]));
}

export const UNLOADED_WORD = () => t('settings.instructionsFlow.noneTheConfigurationDidNotLoad');

/** The strip's instruction-files part. */
export function instructionFilesWord(snapshot: ConfigSnapshot, pending: Readonly<Record<string, InstructionStateName>> | undefined): string {
  if (!snapshot.loadOk) return UNLOADED_WORD();
  if (!snapshot.injectAgentsMd) return t('settings.instructionsFlow.noneInstructionFilesAreOff');
  const used = Object.values(instructionFileOutcomes(snapshot, pending)).filter((o) => o.state.kind === 'used').length;
  return used === 0 ? t('settings.instructionsFlow.noneSelected') : t('settings.instructionsFlow.selected', { used });
}

/** The skill policy the screen holds, as `SkillsSettings` reads it. */
export interface SkillsPending {
  readonly enabled: boolean;
  readonly overrides: Readonly<Record<string, SkillLoadModeName>>;
  readonly invocationOverrides: Readonly<Record<string, SkillInvocationModeName>>;
}

/**
 * The strip's skills part, from the PENDING policy over the discovered rows: a skill is listed by name when it loads on
 * demand and is not manual-only, and given in full when it loads always (REQ-WORKSPACE-061/062, the rule `resolveSkills`
 * applies). A session's forced load is not a policy and moves nothing here.
 */
export function skillsWord(state: SkillsState | null, pending: SkillsPending | undefined, loadOk: boolean): string {
  if (!loadOk) return UNLOADED_WORD();
  if (!(pending?.enabled ?? state?.enabled ?? true)) return t('settings.instructionsFlow.switchedOff');
  if (state === null) return t('settings.instructionsFlow.notReadYet');
  let listed = 0;
  let full = 0;
  for (const row of state.skills) {
    const load = pending?.overrides[row.name] ?? row.loadMode;
    const invocation = pending?.invocationOverrides[row.name] ?? row.invocationMode;
    if (load === 'name-only' && invocation !== 'manual-only') listed += 1;
    if (load === 'on') full += 1;
  }
  const words = [...(listed > 0 ? [t('settings.instructionsFlow.listedByName', { listed })] : []), ...(full > 0 ? [t('settings.instructionsFlow.givenInFull', { full })] : [])];
  return words.length === 0 ? t('settings.instructionsFlow.noneGiven') : words.join(', ');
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
      : { ok: false, change: null, reason: FILE_NEEDS_PATH_REASON() };
  }
  return typeof values.systemPrompt === 'string' && values.systemPrompt.trim() !== ''
    ? change({ systemPrompt: values.systemPrompt })
    : { ok: false, change: null, reason: INLINE_EMPTY_REASON() };
}

/**
 * PD-CONFIG-017 clause 4: the change an edit of the inline text makes. A non-empty text sets it; an **emptied** field
 * removes the inline key rather than storing the empty string the run host reads as unstated.
 */
export function inlineTextChange(role: string, scope: 'workspace' | 'global', text: string): Extract<PendingChange, { kind: 'role' }> {
  return { kind: 'role', role, scope, systemPrompt: text.trim() === '' ? null : text };
}

/**
 * PD-CONFIG-017: a prompt field the change writes back to its saved value is no edit (review built-instructions-1, finding 3).
 * It is named in `takeBack` instead of written, and `applyChange` drops its pending edit, so typing and then clearing a field
 * leaves the form clean and Save writes nothing for it.
 */
export function takenBack(change: Extract<PendingChange, { kind: 'role' }>, saved: Pick<RoleView, 'systemPrompt' | 'systemPromptFile' | 'modelFamilyVariants'>): Extract<PendingChange, { kind: 'role' }> {
  const back = (['systemPrompt', 'systemPromptFile', 'modelFamilyVariants'] as const).filter((key) => change[key] !== undefined && sameValue(change[key], saved[key]));
  if (back.length === 0) return change;
  const kept = Object.fromEntries(Object.entries(change).filter(([key]) => !(back as readonly string[]).includes(key))) as Extract<PendingChange, { kind: 'role' }>;
  return { ...kept, takeBack: back };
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
