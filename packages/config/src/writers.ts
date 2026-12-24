import { readFileSync, rmSync } from 'node:fs';
import { isMap, isNode, isScalar, type Document, type Node, type YAMLMap } from 'yaml';
import { CONTEXT_SIZE_RANGE, isContextSize, LEGACY_ROLE_ALIASES, VerifierSectionSchema, worktreeSubpathProblem, type DesktopSaveRuntimeKey, type DictationConfigView, type MoneyStop, type PermissionPreset, type StoreFieldEditsPayload, type StoreSavePayload } from '@rotaris/contracts';
import { err, millis, ok, type Result, type Timers } from '@rotaris/kernel';
import { replaceDocument, replaceDocumentSync, type RetryLadder } from '@rotaris/platform';
import { parseConfig, plainOf } from './document.js';
import { overlaySection, type MapOps, type PlainMap } from './merge.js';
import { MODEL_SLOTS, thinkingKeyOf, type ModelSlot, type ReasoningLevel, type RoleReasoning } from './keys.js';
import { validateRuntimeField } from './sections/runtime.js';
import { worktreeStorageCollision } from './sections/requirements.js';
import type { DelegationStrategy } from './load.js';

/**
 * ADR-0036's four writers — the bootstrap (REQ-CONFIG-025..030), the scoped per-field path
 * (REQ-CONFIG-441..444), the desktop save (REQ-CONFIG-256..260) and the startup model-preference path
 * (REQ-CONFIG-248..255). None is interchangeable with another; all four edit the parsed document IN PLACE
 * and re-emit it, so comments, blank lines and key order survive (REQ-CONFIG-252), and all four go
 * through ADR-0004's replace primitive. The per-field writer overlays through the loader's own
 * `overlaySection`, here over the YAML tree — the one merge, two adapters.
 *
 * Mode 0644 (REQ-CONFIG-444): applied where the platform has POSIX modes; a no-op on Windows, and stated.
 */
export const CONFIG_FILE_MODE = 0o644;
/** ADR-0004's ladder for a rename over a briefly-held target (Windows, D-06); the domain's own constants. */
export const CONFIG_WRITE_LADDER: RetryLadder = { delays: [millis(20), millis(60), millis(180)] };

export type WriteRefusal =
  | { readonly code: 'unreadable'; readonly file: string; readonly fault: string }
  | { readonly code: 'not-a-mapping'; readonly file: string; readonly fault: string }
  | { readonly code: 'invalid'; readonly file: string; readonly fault: string }
  | { readonly code: 'write-failed'; readonly file: string; readonly fault: string }
  /** PD-CONFIG-014 revision 3: an Undo's compare-and-set found the setting changed since; `holds` is its value now. */
  | { readonly code: 'changed'; readonly file: string; readonly fault: string; readonly holds?: unknown };

export interface WriteOutcome {
  readonly file: string;
  readonly text: string;
}

/**
 * REQ-CONFIG-025: the scope-independent starter document. Its comment header is REQ-WORKSPACE-038's three lines, one
 * fact each: a minimal starting configuration, an override of the built-in personas, models and tool servers, and
 * real models wired up by authenticating a provider in the Settings Models category (REQ-WORKSPACE-152). The wording
 * is the implementation's; the header shipped before 2026-10-03 carried only the second fact
 * (`docs/archive/defects/the-starter-agents-yaml-header-never-says-models-are-wired-up-by-authenticating-a-provider.md`).
 * After `default_persona` come exactly the twelve explicitly-null keys REQ-CONFIG-025 enumerates (REQ-WORKSPACE-038). The
 * retrospective slot and its companion (PD-LIBRARY-002) are not among them: that directive names neither requirement, so
 * it does not govern the starter, and until 2026-10-06 the starter wrote them as a thirteenth and fourteenth null
 * (`docs/archive/defects/the-starter-agents-yaml-writes-fourteen-explicit-nulls-where-the-specification-names-twelve.md`).
 * Every one is replace-if-not-null (REQ-CONFIG-041), so the slot still resolves exactly as before.
 */
export function starterDocument(defaultPersona = 'orchestrator'): string {
  return [
    '# A minimal starting configuration for this scope; anything left null or absent is inherited from the layer below.',
    '# Editing it overrides the built-in personas, models and tool servers; sections merge per field, lists whole.',
    '# Real models are wired up by authenticating a provider in the Models category of Settings.',
    `default_persona: ${defaultPersona}`,
    'default_summary_model: null',
    'default_summary_model_thinking: null',
    'large_model: null',
    'large_model_thinking: null',
    'medium_model: null',
    'medium_model_thinking: null',
    'small_model: null',
    'small_model_thinking: null',
    'fallback_model: null',
    'fallback_model_thinking: null',
    'improvement_collector_model: null',
    'improvement_collector_model_thinking: null',
    '',
  ].join('\n');
}

export type BootstrapOutcome = 'written' | 'exists' | 'declined-directory' | 'declined-not-utf8';

/** REQ-CONFIG-026/028: absent or blank → written; a directory or undecodable bytes → declined and reported; never clobbers. */
export function bootstrapConfigFile(file: string, opts: { overwrite?: boolean; defaultPersona?: string } = {}): Result<BootstrapOutcome, WriteRefusal> {
  let bytes: Buffer | null = null;
  try {
    bytes = readFileSync(file);
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code;
    if (code === 'EISDIR') return ok('declined-directory');
    if (code !== 'ENOENT' && code !== 'ENOTDIR') return err({ code: 'unreadable', file, fault: String(cause) });
  }
  if (bytes !== null) {
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return ok('declined-not-utf8'); }
    if (text.trim() !== '' && !opts.overwrite) return ok('exists');
  }
  const r = replaceDocumentSync(file, starterDocument(opts.defaultPersona), { mode: CONFIG_FILE_MODE, createParent: true });
  return r.ok ? ok('written') : err({ code: 'write-failed', file, fault: r.error.detail ?? r.error.headline });
}

/** REQ-CONFIG-442: an unparseable file, or one that is not a mapping, refuses the write naming the file and the fault. */
function openDocument(file: string): Result<{ doc: Document.Parsed; root: YAMLMap | null; existed: boolean }, WriteRefusal> {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file));
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      const empty = parseConfig('');
      return empty.ok ? ok({ doc: empty.value.doc, root: null, existed: false }) : err({ code: 'unreadable', file, fault: empty.error.reason });
    }
    if (code === undefined) return err({ code: 'unreadable', file, fault: 'the file is not UTF-8 text' });
    return err({ code: 'unreadable', file, fault: String(cause) });
  }
  const parsed = parseConfig(text);
  if (!parsed.ok) return err({ code: 'unreadable', file, fault: `YAML syntax error: ${parsed.error.reason}` });
  if (parsed.value.root === null && parsed.value.topLevelType !== 'null') return err({ code: 'not-a-mapping', file, fault: `top-level content is a ${parsed.value.topLevelType}, not a mapping` });
  return ok({ doc: parsed.value.doc, root: parsed.value.root, existed: true });
}

/** The tree adapter for the shared overlay: keys read from pairs, values set as nodes, lower values cloned. */
function yamlOps(doc: Document): MapOps<YAMLMap> {
  return {
    isMap: (v): v is YAMLMap => isMap(v),
    keys: (m) => m.items.map((p) => String(plainOf(p.key as Node))),
    get: (m, k) => m.get(k, true),
    set: (m, k, v) => { m.set(k, isNode(v) ? v : doc.createNode(v)); },
    clone: (v) => (isNode(v) ? v.clone() : v),
  };
}

function rootOf(doc: Document): YAMLMap {
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- tsc refuses the node's type without it.
  if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as never;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- tsc does not narrow `doc.contents` across the assignment above.
  return doc.contents as YAMLMap;
}

/** REQ-CONFIG-441/443: overlay the patch per field, recursively, on the document tree; nothing else moves. */
export function overlayDocument(doc: Document, patch: PlainMap): void {
  const root = rootOf(doc);
  const ops = yamlOps(doc);
  const patchNode = doc.createNode(patch);
  if (isMap(patchNode)) overlaySection(root, patchNode, ops);
}

async function commit(file: string, doc: Document, timers: Timers | undefined): Promise<Result<WriteOutcome, WriteRefusal>> {
  const text = doc.toString({ lineWidth: 0 });
  const r = timers
    ? await replaceDocument(file, text, { mode: CONFIG_FILE_MODE, createParent: true, ladder: CONFIG_WRITE_LADDER, timers })
    : replaceDocumentSync(file, text, { mode: CONFIG_FILE_MODE, createParent: true });
  return r.ok ? ok({ file, text }) : err({ code: 'write-failed', file, fault: r.error.detail ?? r.error.headline });
}

export interface WriterDeps {
  /** ADR-0006: the retry ladder runs on the caller's timers; absent means one synchronous attempt. */
  readonly timers?: Timers;
}

/**
 * The scoped per-field write path (REQ-CONFIG-441..444): the writer for a surface that changes part of a
 * section — the diagnostics toggle, the composer's permission-mode control (REQ-CONFIG-288).
 */
export async function writeConfigFields(file: string, patch: PlainMap, deps: WriterDeps = {}): Promise<Result<WriteOutcome, WriteRefusal>> {
  const opened = openDocument(file);
  if (!opened.ok) return opened;
  // REQ-CONFIG-111: a runtime value a surface writes is validated on assignment, before any file is touched.
  const runtime = patch['runtime'];
  if (runtime !== undefined && runtime !== null && typeof runtime === 'object' && !Array.isArray(runtime)) {
    for (const [key, value] of Object.entries(runtime as PlainMap)) {
      const problems = validateRuntimeField(key, value);
      if (problems.length > 0) return err({ code: 'invalid', file, fault: `${problems[0]!.path}: ${problems[0]!.message}` });
    }
  }
  overlayDocument(opened.value.doc, patch);
  return commit(file, opened.value.doc, deps.timers);
}

/** PD-CONFIG-014: what `writeConfigKey` found and wrote — the key's stated value before, and the file's text before. */
export interface KeyWriteOutcome extends WriteOutcome {
  /** Whether the file stated the key before the write. */
  readonly stated: boolean;
  /** The stated value before the write, as plain data; undefined where `stated` is false. */
  readonly before: unknown;
  /** The file's text before the write, or null where there was no file: what a refused load restores. */
  readonly previousText: string | null;
}

/**
 * PD-CONFIG-014 clause 2: one key of one `agents.yaml`, through the scoped per-field path (REQ-CONFIG-441) — the key's
 * segments become a one-path patch overlaid per field, so comments, order and every other key stay as they are; `value`
 * undefined REMOVES the key instead (an Undo of a key the file did not state). An unparseable file is refused unwritten
 * (REQ-CONFIG-442), and a `runtime:` value is validated on assignment (REQ-CONFIG-111), as `writeConfigFields` does.
 */
export async function writeConfigKey(file: string, segments: readonly string[], value: unknown, deps: WriterDeps = {}, expect?: { readonly value: unknown }): Promise<Result<KeyWriteOutcome, WriteRefusal>> {
  if (segments.length === 0) return err({ code: 'invalid', file, fault: 'no key was named' });
  let previousText: string | null;
  try { previousText = readFileSync(file, 'utf8'); } catch { previousText = null; }
  const opened = openDocument(file);
  if (!opened.ok) return opened;
  const doc = opened.value.doc;
  const stated = doc.hasIn(segments as string[]);
  const beforeNode = stated ? doc.getIn(segments as string[], true) : undefined;
  const before = beforeNode === undefined ? undefined : isNode(beforeNode) ? plainOf(beforeNode) : beforeNode;
  // PD-CONFIG-014 revision 3: an Undo writes only while the file still holds what the change wrote.
  if (expect !== undefined && (!stated || !sameValue(before, expect.value))) {
    return err({ code: 'changed', file, fault: stated ? `it holds ${JSON.stringify(before)} now` : 'it is no longer set in that file', ...(stated ? { holds: before } : {}) });
  }
  if (value === undefined) {
    if (stated) doc.deleteIn(segments as string[]);
  } else {
    if (segments[0] === 'runtime' && segments.length === 2) {
      const problems = validateRuntimeField(segments[1]!, value);
      if (problems.length > 0) return err({ code: 'invalid', file, fault: `${problems[0]!.path}: ${problems[0]!.message}` });
    }
    // A scalar replacing a scalar keeps its node, so the comment written on that line stays with it (REQ-CONFIG-252): the
    // first execution replaced the node and lost `permission_mode: autonomous # keep`'s comment (2026-11-22).
    if (isScalar(beforeNode) && (value === null || typeof value !== 'object')) {
      beforeNode.value = value;
      const r = await commit(file, doc, deps.timers);
      return r.ok ? ok({ ...r.value, stated, before, previousText }) : r;
    }
    let patch: unknown = value;
    for (let i = segments.length - 1; i >= 0; i -= 1) patch = { [segments[i]!]: patch };
    // A value that is itself a mapping REPLACES what the key held rather than overlaying it, so a set states exactly what
    // it names: the overlay is per field above the key and whole at it.
    if (stated && isMap(beforeNode) && value !== null && typeof value === 'object' && !Array.isArray(value)) doc.deleteIn(segments as string[]);
    overlayDocument(doc, patch as PlainMap);
  }
  const r = await commit(file, doc, deps.timers);
  return r.ok ? ok({ ...r.value, stated, before, previousText }) : r;
}

/** Two plain values equal as data (YAML's plain form: scalars, lists and mappings), key order aside. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => sameValue(x, (b as unknown[])[i]));
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** PD-CONFIG-014 clause 2: put a file back exactly as `writeConfigKey` found it, after a load refused what it wrote. */
export async function restoreConfigText(file: string, previousText: string | null, deps: WriterDeps = {}): Promise<Result<void, WriteRefusal>> {
  if (previousText === null) {
    try { rmSync(file, { force: true }); return ok(undefined); } catch (cause) { return err({ code: 'write-failed', file, fault: String(cause) }); }
  }
  const r = deps.timers
    ? await replaceDocument(file, previousText, { mode: CONFIG_FILE_MODE, createParent: true, ladder: CONFIG_WRITE_LADDER, timers: deps.timers })
    : replaceDocumentSync(file, previousText, { mode: CONFIG_FILE_MODE, createParent: true });
  return r.ok ? ok(undefined) : err({ code: 'write-failed', file, fault: r.error.detail ?? r.error.headline });
}

/** REQ-LIBRARY-009/063: gate proposals use the running verifier-section schema and the scoped config writer. */
export async function writeVerifierSection(file: string, section: unknown, deps: WriterDeps = {}): Promise<Result<WriteOutcome & { changed: boolean }, WriteRefusal>> {
  const parsed = VerifierSectionSchema.safeParse(section);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    return err({ code: 'invalid', file, fault: `verifier.${issue.path.join('.')}: ${issue.message}` });
  }
  const opened = openDocument(file);
  if (!opened.ok) return opened;
  const before = plainOf(opened.value.doc.contents) as PlainMap;
  const current = before['verifier'];
  const currentParsed = VerifierSectionSchema.safeParse(current);
  if (currentParsed.success && JSON.stringify(currentParsed.data) === JSON.stringify(parsed.data)) return ok({ file, text: opened.value.doc.toString({ lineWidth: 0 }), changed: false });
  const written = await writeConfigFields(file, { verifier: parsed.data }, deps);
  return written.ok ? ok({ ...written.value, changed: true }) : written;
}

export type RoleEditScope = 'workspace' | 'global';

/** One role's field edits at one layer: what `applyRoleEdit` writes into one document. */
export interface RoleFieldEdits {
  /** A model to write; null removes the key (REQ-CONFIG-041); absent leaves the key. */
  readonly model?: string | null;
  readonly thinking?: RoleReasoning | null;
  /** REQ-CONFIG-341: an unset removes the key at the edited scope. */
  readonly unsetModel?: boolean;
  readonly unsetThinking?: boolean;
  /** PD-CONFIG-015: per-role permission overrides (`null` explicitly clears a lower layer; `unset*` removes the key). */
  readonly permissionMode?: PermissionPreset | null;
  readonly unsetPermissionMode?: boolean;
  readonly readOnly?: boolean;
  readonly unsetReadOnly?: boolean;
  readonly canPublishArtifacts?: boolean;
  readonly unsetCanPublishArtifacts?: boolean;
  /**
   * PD-CONFIG-016: the role's `delegates_to` written WHOLE — the list is a capability list REQ-CONFIG-101 replaces
   * wholesale, so a partial overlay of it would state a set neither the file nor the screen meant. An empty array is
   * written as the empty list, which is the state OQ-229 reads as "narrows nothing"; the screen only sends one where it
   * means to state it.
   */
  readonly delegatesTo?: readonly string[];
  /** PD-CONFIG-016: the role's `tools` written whole, the delegation tool among them when the row was promoted. */
  readonly tools?: readonly string[];
  /**
   * PD-CONFIG-017: the role's three prompt fields (REQ-CONFIG-100). `systemPrompt` and `systemPromptFile` are sparse
   * like the fields above — a stated value writes the key, `unset*` removes it — and a stated `systemPrompt` is never
   * empty, which the schema refuses rather than the writer (an empty inline prompt makes the run host read the file
   * anyway, so the screen removes the key instead of stating emptiness). `systemPromptFile` is a path VALUE: nothing
   * here reads, creates or deletes a file.
   */
  readonly systemPrompt?: string;
  readonly unsetSystemPrompt?: boolean;
  readonly systemPromptFile?: string;
  readonly unsetSystemPromptFile?: boolean;
  /**
   * PD-CONFIG-017: the role's `model_family_variants` written WHOLE — a map a configuration replaces wholesale, so a
   * partial overlay would state a map neither the file nor the screen meant. An empty map replaces a lower layer's map
   * with none; `unsetModelFamilyVariants` removes the key where the screen means to state no map at all.
   */
  readonly modelFamilyVariants?: Readonly<Record<string, string>>;
  readonly unsetModelFamilyVariants?: boolean;

}

/**
 * REQ-CONFIG-259: "Role edits carry a per-field scope"; REQ-CONFIG-341: an Unset records "a pending unset of (role, field,
 * scope)". One role's edits are held per scope, and each field's edit at a scope is written in that scope's file: a model
 * unset at the workspace and a reasoning unset at the global layer each land where they were made, and so do a model
 * unset at the workspace and a model picked at the global layer (defect note
 * `a-roles-pending-edits-at-two-scopes-save-at-the-last-scope-only.md`; until 2026-10-02 one `scope` routed the whole entry,
 * and then one scope per field still dropped the first of two edits of one field at two scopes).
 */
export interface RoleEdit {
  readonly workspace?: RoleFieldEdits;
  readonly global?: RoleFieldEdits;
}

/** The part of a role edit made at `scope`, or undefined when no field was edited there. */
/** PD-SESSION-006 (R-149): one scope's edits on Settings › Session store. */
export type StoreFieldEdits = StoreFieldEditsPayload;
export type StoreEdit = StoreSavePayload;

function hasStoreEdits(edit: StoreFieldEdits | undefined): boolean {
  if (edit === undefined) return false;
  return edit.checkpointsEnabled !== undefined
    || edit.unsetCheckpointsEnabled === true
    || edit.checkpointsMaxPerSession !== undefined
    || edit.unsetCheckpointsMaxPerSession === true
    || edit.checkpointsIncludeUntracked !== undefined
    || edit.unsetCheckpointsIncludeUntracked === true
    || edit.worktreeStorageSubpath !== undefined
    || edit.unsetWorktreeStorageSubpath === true
    || edit.eventRetentionPerSession !== undefined
    || edit.unsetEventRetentionPerSession === true
    || edit.sessionLogLevel !== undefined
    || edit.unsetSessionLogLevel === true;
}

function validateStoreEdits(file: string, edit: StoreFieldEdits | undefined): WriteRefusal | null {
  if (edit === undefined) return null;
  if (edit.checkpointsMaxPerSession !== undefined && (!Number.isInteger(edit.checkpointsMaxPerSession) || edit.checkpointsMaxPerSession < 1)) {
    return { code: 'invalid', file, fault: 'checkpoints.max_per_session: must be an integer >= 1' };
  }
  if (edit.worktreeStorageSubpath !== undefined) {
    const basic = worktreeSubpathProblem(edit.worktreeStorageSubpath, process.platform);
    if (basic !== null) return { code: 'invalid', file, fault: `worktree_storage_subpath: ${basic}` };
    const collision = worktreeStorageCollision(edit.worktreeStorageSubpath);
    if (collision !== null) return { code: 'invalid', file, fault: `worktree_storage_subpath: ${collision}` };
  }
  if (edit.eventRetentionPerSession !== undefined) {
    const problems = validateRuntimeField('event_retention_per_session', edit.eventRetentionPerSession);
    if (problems.length > 0) return { code: 'invalid', file, fault: `${problems[0]!.path}: ${problems[0]!.message}` };
  }
  if (edit.sessionLogLevel !== undefined) {
    if (edit.sessionLogLevel.trim() === '') return { code: 'invalid', file, fault: 'runtime.session_log_level: must not be blank' };
    const problems = validateRuntimeField('session_log_level', edit.sessionLogLevel);
    if (problems.length > 0) return { code: 'invalid', file, fault: `${problems[0]!.path}: ${problems[0]!.message}` };
  }
  return null;
}

function applyStoreEdit(doc: Document, root: YAMLMap, edit: StoreFieldEdits): void {
  const writesCp = edit.checkpointsEnabled !== undefined || edit.checkpointsMaxPerSession !== undefined || edit.checkpointsIncludeUntracked !== undefined;
  const unsetsCp = edit.unsetCheckpointsEnabled === true || edit.unsetCheckpointsMaxPerSession === true || edit.unsetCheckpointsIncludeUntracked === true;
  if (writesCp || unsetsCp) {
    const existingCp = root.get('checkpoints', true);
    const cp = writesCp ? ensureMapping(root, 'checkpoints', doc) : (isMap(existingCp) ? existingCp : null);
    if (cp !== null) {
      if (edit.unsetCheckpointsEnabled) cp.delete('enabled');
      else if (edit.checkpointsEnabled !== undefined) cp.set('enabled', doc.createNode(edit.checkpointsEnabled));
      if (edit.unsetCheckpointsMaxPerSession) cp.delete('max_per_session');
      else if (edit.checkpointsMaxPerSession !== undefined) cp.set('max_per_session', doc.createNode(edit.checkpointsMaxPerSession));
      if (edit.unsetCheckpointsIncludeUntracked) cp.delete('include_untracked');
      else if (edit.checkpointsIncludeUntracked !== undefined) cp.set('include_untracked', doc.createNode(edit.checkpointsIncludeUntracked));
      if (cp.items.length === 0) root.delete('checkpoints');
    }
  }
  if (edit.unsetWorktreeStorageSubpath) root.delete('worktree_storage_subpath');
  else if (edit.worktreeStorageSubpath !== undefined) root.set('worktree_storage_subpath', doc.createNode(edit.worktreeStorageSubpath.trim()));

  const writesRt = edit.eventRetentionPerSession !== undefined || edit.sessionLogLevel !== undefined;
  const unsetsRt = edit.unsetEventRetentionPerSession === true || edit.unsetSessionLogLevel === true;
  if (writesRt || unsetsRt) {
    const existingRt = root.get('runtime', true);
    const rt = writesRt ? ensureMapping(root, 'runtime', doc) : (isMap(existingRt) ? existingRt : null);
    if (rt !== null) {
      if (edit.unsetEventRetentionPerSession) rt.delete('event_retention_per_session');
      else if (edit.eventRetentionPerSession !== undefined) rt.set('event_retention_per_session', doc.createNode(edit.eventRetentionPerSession));
      if (edit.unsetSessionLogLevel) rt.delete('session_log_level');
      else if (edit.sessionLogLevel !== undefined) rt.set('session_log_level', doc.createNode(edit.sessionLogLevel.trim()));
      if (rt.items.length === 0) root.delete('runtime');
    }
  }
}

/**
 * REQ-CONFIG-252: the comment a file opens with is held on the first pair of its mapping, so an edit that removes
 * every key the file states would take the user's own header with them. It is read before the edits and carried
 * onto the emptied document, which is where a reader still finds it.
 */
function leadingCommentOf(root: YAMLMap): string | null {
  const first = root.items[0] as { key?: { commentBefore?: string | null } | null } | undefined;
  const before = first?.key?.commentBefore ?? null;
  return typeof before === 'string' && before.trim() !== '' ? before : null;
}

function roleEditAt(edit: RoleEdit, scope: RoleEditScope): RoleFieldEdits | undefined {
  const at = edit[scope];
  if (at === undefined) return undefined;
  const model = at.model !== undefined || at.unsetModel === true;
  const thinking = at.thinking !== undefined || at.unsetThinking === true;
  const permissions = at.permissionMode !== undefined || at.unsetPermissionMode === true || at.readOnly !== undefined || at.unsetReadOnly === true || at.canPublishArtifacts !== undefined || at.unsetCanPublishArtifacts === true;
  // PD-CONFIG-016: the two delegation lists are edits too, and an entry holding one is an entry this scope writes.
  const lists = at.delegatesTo !== undefined || at.tools !== undefined;
  // PD-CONFIG-017: so are a persona's three prompt fields, each of which may state a value or remove a key.
  const prompts = at.systemPrompt !== undefined || at.unsetSystemPrompt === true || at.systemPromptFile !== undefined || at.unsetSystemPromptFile === true || at.modelFamilyVariants !== undefined || at.unsetModelFamilyVariants === true;
  return model || thinking || permissions || lists || prompts ? at : undefined;

}

export interface DesktopSave {
  readonly slots?: Partial<Record<ModelSlot, string | null>>;
  readonly slotThinking?: Partial<Record<ModelSlot, ReasoningLevel | null>>;
  /** REQ-CONFIG-256's closed list of runtime keys (`DESKTOP_SAVE_RUNTIME_KEYS`, PD-CONFIG-003 revision 2). */
  readonly runtime?: Partial<Record<DesktopSaveRuntimeKey, unknown>>;
  readonly circuitBreakerEnabled?: boolean;
  /** PD-ORCH-018 clause 9: the changed review keys of `circuit_breaker:`, under the file's own names; an absent key is left as the file states it. */
  readonly circuitBreakerReview?: PlainMap;
  /** PD-TOOLS-022 clause 8: the changed keys of `advisor:`, under the file's own names. */
  readonly advisor?: PlainMap;
  readonly compressorThresholdPercentage?: number;
  /** PD-MONITOR-014 clause 1: `compressor.default_threshold`, into the global file unless the workspace file states the key. */
  readonly contextSize?: number;
  readonly delegationStrategy?: DelegationStrategy;
  /** PD-ORCH-021 clause 1: `rotaris.money_slider`, into the workspace file as the strategy is. */
  readonly moneySlider?: MoneyStop;
  readonly display?: PlainMap;
  /**
   * REQ-CONFIG-256/258 (ADR-0063): the three `skills` keys, into the WORKSPACE file only. A map value of
   * `null` removes that skill's key, which is how REQ-CONFIG-258's sparse rule reaches the document — the
   * screen decides which of the two a baseline choice is, because only it knows whether a lower layer
   * states a policy for that skill.
   */
  readonly skills?: {
    readonly enabled?: boolean | undefined;
    readonly overrides?: Readonly<Record<string, string | null>> | undefined;
    readonly invocationOverrides?: Readonly<Record<string, string | null>> | undefined;
  };
  /**
   * PD-WORKSPACE-002: the `instructions.overrides` map, into the WORKSPACE file only. A map value of
   * `null` removes that file's key, which is how the sparse rule reaches the document — the screen
   * decides which of the two a baseline choice is, because only it knows whether a lower layer
   * states a policy for that file.
   */
  readonly instructions?: {
    readonly overrides?: Readonly<Record<string, string | null>> | undefined;
  };
  /** OQ-457: the changed `dictation:` keys, into the WORKSPACE file only. A value of `null` removes that key. */
  readonly dictation?: { readonly [K in keyof DictationConfigView]?: string | null | undefined };
  /** PD-SESSION-006 (R-149): per-scope edits for the six Settings › Session store rules. */
  readonly store?: StoreEdit;
  readonly roles?: Readonly<Record<string, RoleEdit>>;
}

export interface DesktopSaveOutcome {
  readonly workspace: WriteOutcome;
  readonly global: WriteOutcome | null;
}

const SIX_SECURITY_KEYS = ['sandbox_mode', 'sandbox_writable_roots', 'sandbox_allow_network', 'network_egress_policy', 'network_allowed_hosts', 'network_denied_hosts'] as const;

function ensureMapping(root: YAMLMap, key: string, doc: Document): YAMLMap {
  const existing = root.get(key, true);
  // REQ-CONFIG-257: a pre-existing non-mapping value at a section the save writes into is replaced with a fresh mapping.
  if (isMap(existing)) return existing;
  const fresh = doc.createNode({}) as YAMLMap;
  root.set(key, fresh);
  return fresh;
}

function applyRoleEdit(doc: Document, root: YAMLMap, role: string, edit: RoleFieldEdits): void {
  const canonical = LEGACY_ROLE_ALIASES[role] ?? role;
  const personas = ensureMapping(root, 'personas', doc);
  // REQ-CONFIG-251: a legacy alias key whose canonical name is now present is deleted.
  for (const [alias, target] of Object.entries(LEGACY_ROLE_ALIASES)) if (target === canonical && personas.has(alias)) personas.delete(alias);
  const entry = ensureMapping(personas, canonical, doc);
  // A written null overrides nothing (REQ-CONFIG-041): a role-model edit carrying null — the model
  // selector's baseline option — is the unset spelling at the edited scope and removes the key, the
  // same discipline as unsetModel. Writing `model: null` literally would produce an entry the persona
  // reader rejects (REQ-CONFIG-098 requires name and model as strings) and fail the whole load.
  if (edit.unsetModel || edit.model === null) entry.delete('model');
  else if (edit.model !== undefined) entry.set('model', doc.createNode(edit.model));
  if (edit.unsetThinking) entry.delete('thinking');
  else if (edit.thinking !== undefined) entry.set('thinking', doc.createNode(edit.thinking));
  if (edit.unsetPermissionMode) entry.delete('permission_mode');
  else if (edit.permissionMode !== undefined) entry.set('permission_mode', doc.createNode(edit.permissionMode));
  if (edit.unsetReadOnly) entry.delete('read_only');
  else if (edit.readOnly !== undefined) entry.set('read_only', doc.createNode(edit.readOnly));
  if (edit.unsetCanPublishArtifacts) entry.delete('can_publish_artifacts');
  else if (edit.canPublishArtifacts !== undefined) entry.set('can_publish_artifacts', doc.createNode(edit.canPublishArtifacts));
  // PD-CONFIG-016: the two capability lists, each set whole (REQ-CONFIG-101). `set` writes an explicit sequence node,
  // so a stated empty list stands as `delegates_to: []` in the file rather than vanishing.
  if (edit.delegatesTo !== undefined) entry.set('delegates_to', doc.createNode([...edit.delegatesTo]));
  if (edit.tools !== undefined) entry.set('tools', doc.createNode([...edit.tools]));
  // PD-CONFIG-017: the three prompt fields (REQ-CONFIG-100). The two strings are sparse — a value writes the key, an
  // unset removes it — and the variants map is set whole, so a stated empty map stands as `model_family_variants: {}`
  // (which replaces a lower layer's map with none) rather than vanishing.
  if (edit.unsetSystemPrompt) entry.delete('system_prompt');
  else if (edit.systemPrompt !== undefined) entry.set('system_prompt', doc.createNode(edit.systemPrompt));
  if (edit.unsetSystemPromptFile) entry.delete('system_prompt_file');
  else if (edit.systemPromptFile !== undefined) entry.set('system_prompt_file', doc.createNode(edit.systemPromptFile));
  if (edit.unsetModelFamilyVariants) entry.delete('model_family_variants');
  else if (edit.modelFamilyVariants !== undefined) entry.set('model_family_variants', doc.createNode({ ...edit.modelFamilyVariants }));

  if (entry.items.length === 0) personas.delete(canonical);
  if (personas.items.length === 0) root.delete('personas');
}

/**
 * The desktop save (REQ-CONFIG-256..260): the enumerated key set into the workspace file — a slot only when
 * non-empty, a null slot (PD-CONFIG-020) or companion removing the key — and the global file additionally for global-scoped role
 * edits. Validated before any file is touched (REQ-CONFIG-260): the first complaint, one sentence.
 */
export async function saveDesktop(files: { workspace: string; global: string }, save: DesktopSave, deps: WriterDeps = {}): Promise<Result<DesktopSaveOutcome, WriteRefusal>> {
  // Validation first, over every runtime value the save carries (the six security values included).
  for (const [key, value] of Object.entries(save.runtime ?? {})) {
    const problems = validateRuntimeField(key, value);
    if (problems.length > 0) return err({ code: 'invalid', file: files.workspace, fault: (SIX_SECURITY_KEYS as readonly string[]).includes(key) ? problems[0]!.message.split('\n')[0]! : `${problems[0]!.path}: ${problems[0]!.message}` });
  }
  if (save.compressorThresholdPercentage !== undefined && (!Number.isInteger(save.compressorThresholdPercentage) || save.compressorThresholdPercentage < 1 || save.compressorThresholdPercentage > 100)) {
    return err({ code: 'invalid', file: files.workspace, fault: 'compressor.threshold_percentage: must be an integer between 1 and 100' });
  }
  if (save.contextSize !== undefined && !isContextSize(save.contextSize)) {
    return err({ code: 'invalid', file: files.global, fault: `compressor.default_threshold: must be an integer between ${CONTEXT_SIZE_RANGE.min} and ${CONTEXT_SIZE_RANGE.max}` });
  }
  const wsStoreProblem = validateStoreEdits(files.workspace, save.store?.workspace);
  if (wsStoreProblem !== null) return err(wsStoreProblem);
  const globalStoreProblem = validateStoreEdits(files.global, save.store?.global);
  if (globalStoreProblem !== null) return err(globalStoreProblem);
  const ws = openDocument(files.workspace);
  if (!ws.ok) return ws.error.code === 'not-a-mapping' ? err({ ...ws.error, fault: `the workspace agents.yaml is not a mapping (${ws.error.fault})` }) : ws;
  // REQ-CONFIG-259/341: each field at the layer it was edited at — the workspace's part of every role edit, then the global's.
  const atScope = (scope: RoleEditScope) => Object.entries(save.roles ?? {}).flatMap(([role, e]) => { const part = roleEditAt(e, scope); return part === undefined ? [] : [[role, part] as const]; });
  const workspaceEdits = atScope('workspace');
  const globalEdits = atScope('global');
  let global: { doc: Document.Parsed; leadingComment: string | null } | null = null;
  const hasGlobalStore = hasStoreEdits(save.store?.global);
  // PD-MONITOR-014 clause 1: the default is every project's, so it goes to the global file; a workspace that states the key
  // would shadow a value written there, so its own is the one changed.
  const contextSizeInWorkspace = save.contextSize !== undefined && ws.value.doc.hasIn(['compressor', 'default_threshold']);
  const contextSizeInGlobal = save.contextSize !== undefined && !contextSizeInWorkspace;
  if (globalEdits.length > 0 || hasGlobalStore || contextSizeInGlobal) {
    const g = openDocument(files.global);
    if (!g.ok) return g.error.code === 'not-a-mapping' ? err({ ...g.error, fault: `the global agents.yaml is not a mapping (${g.error.fault})` }) : g;
    global = { doc: g.value.doc, leadingComment: leadingCommentOf(rootOf(g.value.doc)) };
  }

  const doc = ws.value.doc;
  const root = rootOf(doc);
  const wsLeadingComment = leadingCommentOf(root);
  for (const slot of MODEL_SLOTS) {
    const value = save.slots?.[slot];
    // PD-CONFIG-020 clause 3: a null slot is a removed override, and deletes the key; an empty one leaves it alone.
    if (value === null) root.delete(slot);
    else if (value !== undefined && value !== '') root.set(slot, doc.createNode(value));
    const thinking = save.slotThinking?.[slot];
    if (thinking === null) root.delete(thinkingKeyOf(slot));
    else if (thinking !== undefined) root.set(thinkingKeyOf(slot), doc.createNode(thinking));
  }
  if (save.runtime && Object.keys(save.runtime).length > 0) {
    const runtime = ensureMapping(root, 'runtime', doc);
    for (const [key, value] of Object.entries(save.runtime)) runtime.set(key, doc.createNode(value));
  }
  if (save.circuitBreakerEnabled !== undefined) ensureMapping(root, 'circuit_breaker', doc).set('enabled', doc.createNode(save.circuitBreakerEnabled));
  if (save.circuitBreakerReview && Object.keys(save.circuitBreakerReview).length > 0) {
    const breaker = ensureMapping(root, 'circuit_breaker', doc);
    for (const [key, value] of Object.entries(save.circuitBreakerReview)) if (value !== undefined) breaker.set(key, doc.createNode(value));
  }
  if (save.advisor && Object.keys(save.advisor).length > 0) {
    const advisor = ensureMapping(root, 'advisor', doc);
    for (const [key, value] of Object.entries(save.advisor)) if (value !== undefined) advisor.set(key, doc.createNode(value));
  }
  if (save.compressorThresholdPercentage !== undefined) ensureMapping(root, 'compressor', doc).set('threshold_percentage', doc.createNode(save.compressorThresholdPercentage));
  if (contextSizeInWorkspace) ensureMapping(root, 'compressor', doc).set('default_threshold', save.contextSize);
  if (save.delegationStrategy !== undefined) ensureMapping(root, 'rotaris', doc).set('delegation_strategy', doc.createNode(save.delegationStrategy));
  if (save.moneySlider !== undefined) ensureMapping(root, 'rotaris', doc).set('money_slider', doc.createNode(save.moneySlider));
  if (save.display && Object.keys(save.display).length > 0) {
    // REQ-CONFIG-256: written per field, so a display key this screen does not offer stays as the file states it.
    const display = ensureMapping(root, 'display', doc);
    for (const [key, value] of Object.entries(save.display)) display.set(key, doc.createNode(value));
  }
  // REQ-CONFIG-256/258 (ADR-0063): the three `skills` keys, per field and per skill name. A null value
  // DELETES that skill's entry, which is REQ-CONFIG-258's sparse rule reaching the document; a map left
  // empty by the deletions is removed with it, so a workspace that states no policy carries no `skills:`.
  if (save.skills && Object.keys(save.skills).length > 0) {
    const skills = ensureMapping(root, 'skills', doc);
    if (save.skills.enabled !== undefined) skills.set('enabled', doc.createNode(save.skills.enabled));
    const writeMap = (key: 'overrides' | 'invocation_overrides', entries: Readonly<Record<string, string | null>> | undefined): void => {
      if (!entries || Object.keys(entries).length === 0) return;
      const map = ensureMapping(skills, key, doc);
      for (const [name, mode] of Object.entries(entries)) {
        if (mode === null) map.delete(name);
        else map.set(name, doc.createNode(mode));
      }
      if (map.items.length === 0) skills.delete(key);
    };
    writeMap('overrides', save.skills.overrides);
    writeMap('invocation_overrides', save.skills.invocationOverrides);
    if (skills.items.length === 0) root.delete('skills');
  }
  // PD-WORKSPACE-002: the `instructions.overrides` map, per file identity. A null value DELETES that
  // file's entry, which is the sparse rule reaching the document; a map left empty by the deletions is
  // removed with it, so a workspace that states no policy carries no `instructions:`.
  if (save.instructions && Object.keys(save.instructions).length > 0) {
    const instructions = ensureMapping(root, 'instructions', doc);
    const entries = save.instructions.overrides;
    if (entries && Object.keys(entries).length > 0) {
      const map = ensureMapping(instructions, 'overrides', doc);
      for (const [id, state] of Object.entries(entries)) {
        if (state === null) map.delete(id);
        else map.set(id, doc.createNode(state));
      }
      if (map.items.length === 0) instructions.delete('overrides');
    }
    if (instructions.items.length === 0) root.delete('instructions');
  }
  // OQ-457: one key each; a section left empty by the removals is removed with them.
  if (save.dictation && Object.keys(save.dictation).length > 0) {
    const dictation = ensureMapping(root, 'dictation', doc);
    for (const [key, value] of Object.entries(save.dictation)) {
      if (value === null || value === undefined) dictation.delete(key);
      else dictation.set(key, doc.createNode(value));
    }
    if (dictation.items.length === 0) root.delete('dictation');
  }
  for (const [role, edit] of workspaceEdits) applyRoleEdit(doc, root, role, edit);
  if (hasStoreEdits(save.store?.workspace)) applyStoreEdit(doc, root, save.store!.workspace!);
  if (global) {
    const globalRoot = rootOf(global.doc);
    for (const [role, edit] of globalEdits) applyRoleEdit(global.doc, globalRoot, role, edit);
    if (contextSizeInGlobal) ensureMapping(globalRoot, 'compressor', global.doc).set('default_threshold', save.contextSize);
    if (hasGlobalStore) applyStoreEdit(global.doc, globalRoot, save.store!.global!);
    if (globalRoot.items.length === 0 && global.leadingComment !== null) global.doc.commentBefore = global.leadingComment;
  }

  // REQ-CONFIG-252: an edit that unsets every key leaves the file's own leading comment where the user wrote it.
  if (root.items.length === 0 && wsLeadingComment !== null) doc.commentBefore = wsLeadingComment;
  const wrote = await commit(files.workspace, doc, deps.timers);
  if (!wrote.ok) return wrote;
  let wroteGlobal: WriteOutcome | null = null;
  if (global) {
    const g = await commit(files.global, global.doc, deps.timers);
    if (!g.ok) return g;
    wroteGlobal = g.value;
  }
  return ok({ workspace: wrote.value, global: wroteGlobal });
}

export interface ModelPreferences {
  readonly slots?: Partial<Record<string, string | null>>;
  readonly thinking?: Partial<Record<string, ReasoningLevel | null>>;
  readonly roles?: Readonly<Record<string, { readonly model?: string | null; readonly thinking?: RoleReasoning | null; readonly unsetModel?: boolean; readonly unsetThinking?: boolean }>>;
}

/**
 * The startup model-preference path (REQ-CONFIG-248..252): bootstraps a missing file at either scope with
 * the same starter, touches only the slot keys, their companions and the role mapping, and rejects an
 * unknown slot name naming it (REQ-CONFIG-249). A slot set to null is written as null; a companion set to
 * null removes the key (REQ-CONFIG-250).
 */
export async function writeModelPreferences(file: string, prefs: ModelPreferences, deps: WriterDeps = {}): Promise<Result<WriteOutcome, WriteRefusal>> {
  for (const name of [...Object.keys(prefs.slots ?? {}), ...Object.keys(prefs.thinking ?? {})]) {
    if (!(MODEL_SLOTS as readonly string[]).includes(name)) return err({ code: 'invalid', file, fault: `unknown model slot '${name}'; accepted: ${MODEL_SLOTS.join(', ')}` });
  }
  const booted = bootstrapConfigFile(file);
  if (!booted.ok) return booted;
  if (booted.value === 'declined-directory' || booted.value === 'declined-not-utf8') return err({ code: 'unreadable', file, fault: booted.value === 'declined-directory' ? 'the path is a directory' : 'the file is not UTF-8 text' });
  const opened = openDocument(file);
  if (!opened.ok) return opened;
  const doc = opened.value.doc;
  const root = rootOf(doc);
  for (const [slot, value] of Object.entries(prefs.slots ?? {})) if (value !== undefined) root.set(slot, doc.createNode(value));
  for (const [slot, level] of Object.entries(prefs.thinking ?? {})) {
    const key = thinkingKeyOf(slot as ModelSlot);
    if (level === null) root.delete(key);
    else if (level !== undefined) root.set(key, doc.createNode(level));
  }
  for (const [role, edit] of Object.entries(prefs.roles ?? {})) applyRoleEdit(doc, root, role, edit);
  return commit(file, doc, deps.timers);
}
