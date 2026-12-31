import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import { pathKey } from './canonical.js';
import { localAppDataDirectory, xdgBaseDirectory } from './dirs.js';
import { guardedRead, replaceDocument, replaceDocumentSync } from './document.js';

/** REQ-STARTUP-129 / REQ-SHELL-163: the three diagnostics capture levels, exactly; `off` is the default. */
export const DIAGNOSTICS_LEVELS = ['off', 'light', 'deep'] as const;
export type DiagnosticsLevel = (typeof DIAGNOSTICS_LEVELS)[number];

export const PREFERENCE_KEYS = {
  'appearance/theme': { type: 'string', default: undefined, owner: 'REQ-SHELL-128', coerce: (value: unknown) => typeof value === 'string' ? value : undefined },
  /**
   * Set, until 2026-12-16, once the first-launch theme dialog was answered or dismissed. Neither read nor written since:
   * the theme is chosen in the first-launch setup (PD-WORKSPACE-010 clause 7, revision 3). Registered still, so a profile
   * that holds it stays valid (REQ-SHELL-006's table).
   */
  'appearance/themeChosen': { type: 'boolean', default: false, owner: 'REQ-SHELL-128', coerce: (value: unknown) => value === true || value === 'true' },
  // PD-CONFIG-012: with nothing stored the Settings view opens on Setup; a stored value is a page, or a category from before the pages.
  'interface/settingsTab': { type: 'string', default: 'setup', owner: 'REQ-CONFIG-271', coerce: (value: unknown) => typeof value === 'string' ? value : 'setup' },
  /** PD-SHELL-024: the interface language, a tag or `system`. An unknown tag is kept here and resolved where it is drawn. */
  'interface/language': { type: 'string', default: 'system', owner: 'PD-SHELL-024', coerce: (value: unknown) => typeof value === 'string' && value !== '' && value.length <= 35 ? value : 'system' },
  'ui/reduced_motion': { type: 'boolean', default: undefined, owner: 'REQ-SHELL-135', coerce: (value: unknown) => value === true || value === 'true' ? true : value === false || value === 'false' ? false : undefined },
  /**
   * REQ-SHELL-069 with REQ-SHELL-006's table: the pane layouts, as the table registers them — ONE schema-version stamp,
   * `panels/version`, covering every stored layout, and per view `panels/{view-key}/state` (the sizes) and
   * `panels/{view-key}/panes` (the pane count). The views that store one are `PANE_LAYOUT_VIEWS`: the Overview's two-pane
   * split, the Git view's two columns (REQ-GIT-076/153), the Library's Prompts tab (REQ-LIBRARY-106; no `{view}.{arrangement}`
   * suffix, since the Library carries one arrangement) and the Workspace's transcript/composer divider (REQ-CHAT-010). A
   * layout is read and written whole through `PreferenceStore.readLayout` / `writeLayout`. Until 2026-10-14 each was one
   * object `{ version, panes, sizes }` under `panels/<view>`, which the table does not list; a value found there is carried
   * over once (`carryOverRenamedKeys`).
   */
  'panels/version': { type: 'number', default: undefined, owner: 'REQ-SHELL-069', coerce: (value: unknown) => tolerantInteger(value) },
  'panels/overview/state': { type: 'object', default: undefined, owner: 'REQ-SHELL-069', coerce: (value: unknown) => paneSizes(value) },
  'panels/overview/panes': { type: 'number', default: undefined, owner: 'REQ-SHELL-069', coerce: (value: unknown) => tolerantInteger(value) },
  'panels/git/state': { type: 'object', default: undefined, owner: 'REQ-SHELL-069', coerce: (value: unknown) => paneSizes(value) },
  'panels/git/panes': { type: 'number', default: undefined, owner: 'REQ-SHELL-069', coerce: (value: unknown) => tolerantInteger(value) },
  'panels/library/state': { type: 'object', default: undefined, owner: 'REQ-SHELL-069', coerce: (value: unknown) => paneSizes(value) },
  'panels/library/panes': { type: 'number', default: undefined, owner: 'REQ-SHELL-069', coerce: (value: unknown) => tolerantInteger(value) },
  'panels/workspace/state': { type: 'object', default: undefined, owner: 'REQ-SHELL-069', coerce: (value: unknown) => paneSizes(value) },
  'panels/workspace/panes': { type: 'number', default: undefined, owner: 'REQ-SHELL-069', coerce: (value: unknown) => tolerantInteger(value) },
  // PD-SHELL-022 clause 1: the open sidebar's width, one pane, keyed `sidebar` — the one key that names no view.
  'panels/sidebar/state': { type: 'object', default: undefined, owner: 'PD-SHELL-022', coerce: (value: unknown) => paneSizes(value) },
  'panels/sidebar/panes': { type: 'number', default: undefined, owner: 'PD-SHELL-022', coerce: (value: unknown) => tolerantInteger(value) },
  /**
   * REQ-SHELL-073 / REQ-MONITOR-072: "agent pop-out" — an ordinary agent click opens the persona window; default off; persists
   * across windows and restarts. The key and default are REQ-CONFIG-405's and REQ-SHELL-006's table's; until 2026-10-14 it was
   * stored as `interface/agentPopOut`, which neither registers, and a value stored there is carried over once (`RENAMED_KEYS`).
   */
  'interface/agentPopout': { type: 'boolean', default: false, owner: 'REQ-CONFIG-405', coerce: (value: unknown) => value === true || value === 'true' },
  /**
   * REQ-CHAT-067 (Part Z): the tool-grouping display setting, default **ON** — the one member of REQ-CHAT-067's
   * pair whose default is on. A desktop preference written user-wide (REQ-CONFIG-405) and explicitly NOT part of
   * the YAML configuration surface, unlike REQ-CHAT-166's four caps, which are workspace configuration.
   * An absent or unusable value reads as ON, which is the declared default rather than a coercion accident.
   * The key is the one REQ-CONFIG-405 and REQ-SHELL-006's table register; until 2026-10-14 it was stored as
   * `display/groupTools`, which neither registers, and a value stored there is carried over once (`RENAMED_KEYS`).
   */
  'display/groupToolCalls': { type: 'boolean', default: true, owner: 'REQ-CHAT-067', coerce: (value: unknown) => value !== false && value !== 'false' },
  /**
   * Part AA — REQ-CHAT-167 registers this key BY NAME ("stored in the desktop preference store under the
   * registered key `display/showReasoning`"), REQ-SHELL-006 being the registration this list is. Default **off**,
   * so reasoning rows summarize per REQ-CHAT-062 and reveal nothing until asked. Written user-wide like every
   * desktop preference (REQ-CONFIG-405) and not part of the YAML configuration surface.
   */
  'display/showReasoning': { type: 'boolean', default: false, owner: 'REQ-CHAT-167', coerce: (value: unknown) => value === true || value === 'true' },
  /** REQ-CHAT-067: auto-collapse all but the most recent tool-call/result pair; default **off**; a desktop preference, not YAML. */
  'display/autoCollapseTools': { type: 'boolean', default: false, owner: 'REQ-CHAT-067', coerce: (value: unknown) => value === true || value === 'true' },
  // Part AK2
  /**
   * Spec 08 §Persisted state (Part AK′; REQ-TRACE-301): the requirements board's PERSON-level keys — "a property of
   * the person" — registered here by name because REQ-SHELL-006 makes this table the only place a key exists. The
   * filter's six dimensions (REQ-TRACE-290), the sort order (287), the grouping axis (293) and whether blocked cards
   * gather into a column of their own (241) are all strings the board reads once at mount; a stored sort or axis
   * this build no longer offers is reverted by `ui-core`'s `sortOrderOf`/`axisOf` (REQ-TRACE-302), not here, so the
   * store stays a store. `requirements/blocked_column` reads as true for ANY value other than the string `false`,
   * case-insensitively (the table's own rule), and boolean reads tolerate however the backend spelled them.
   *
   * The last three are REQ-CONFIG-405's — the released-run elevation switch, its silenced disclosure and the
   * answer-wait budget (REQ-TRACE-467..474) — registered with this family because the plan reserves `requirements/*`
   * for this part; Part AP reads them and this part never does. Column folds are the one PER-WORKSPACE key of the
   * table and are the parametrised family below.
   */
  'requirements/filter/text': { type: 'string', default: '', owner: 'REQ-TRACE-290', coerce: (value: unknown) => (typeof value === 'string' ? value : '') },
  'requirements/filter/epic': { type: 'string', default: '', owner: 'REQ-TRACE-290', coerce: (value: unknown) => (typeof value === 'string' ? value : '') },
  'requirements/filter/source': { type: 'string', default: '', owner: 'REQ-TRACE-290', coerce: (value: unknown) => (typeof value === 'string' ? value : '') },
  'requirements/filter/lifecycle': { type: 'string', default: '', owner: 'REQ-TRACE-290', coerce: (value: unknown) => (typeof value === 'string' ? value : '') },
  'requirements/filter/health': { type: 'string', default: '', owner: 'REQ-TRACE-290', coerce: (value: unknown) => (typeof value === 'string' ? value : '') },
  'requirements/filter/priority': { type: 'string', default: '', owner: 'REQ-TRACE-290', coerce: (value: unknown) => (typeof value === 'string' ? value : '') },
  'requirements/sort': { type: 'string', default: 'priority', owner: 'REQ-TRACE-287', coerce: (value: unknown) => (typeof value === 'string' && value !== '' ? value : 'priority') },
  'requirements/blocked_column': { type: 'boolean', default: true, owner: 'REQ-TRACE-241', coerce: (value: unknown) => !(value === false || (typeof value === 'string' && value.trim().toLowerCase() === 'false')) },
  'requirements/axis': { type: 'string', default: 'delivery', owner: 'REQ-TRACE-293', coerce: (value: unknown) => (typeof value === 'string' && value !== '' ? value : 'delivery') },
  'requirements/fullPermissionRuns': { type: 'boolean', default: true, owner: 'REQ-CONFIG-405', coerce: (value: unknown) => !(value === false || (typeof value === 'string' && value.trim().toLowerCase() === 'false')) },
  /**
   * PD-MCP-006 clause 2 (ADR-0069 point 4): the ACP surface's switch, default OFF, persisted user-wide until the user
   * switches it off. Only a literal `true` turns it on: a damaged or foreign value reads as off.
   */
  'acp/enabled': { type: 'boolean', default: false, owner: 'PD-MCP-006', coerce: (value: unknown) => value === true },
  /** PD-NOTIFY-004 clause 4: desktop notifications while no window has focus, on until switched off. */
  'notifications/desktop': { type: 'boolean', default: true, owner: 'PD-NOTIFY-004', coerce: (value: unknown) => value !== false && value !== 'false' },
  'requirements/fullPermissionNoticeSuppressed': { type: 'boolean', default: false, owner: 'REQ-CONFIG-405', coerce: (value: unknown) => value === true || (typeof value === 'string' && value.trim().toLowerCase() === 'true') },
  'requirements/answerWaitSeconds': { type: 'number', default: 0, owner: 'REQ-CONFIG-405', coerce: (value: unknown) => { const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN; return Number.isFinite(n) && n >= 0 ? n : 0; } },
  /**
   * Part AL2 — REQ-SHELL-109: the terminal window's auto-open preference, default **off**, persisted user-wide like every
   * desktop preference (REQ-CONFIG-405) and never YAML. Written by the terminal window's own control through
   * `window.terminalAutoOpen` (main resolves the key, as it does for the composer draft) and read by main's frame
   * observer: a stream that changes while running and the window is closed opens it without taking focus. The key is the
   * one REQ-CONFIG-405 and REQ-SHELL-006's table register ("auto-open the terminal window when a command starts"); until
   * 2026-10-14 it was stored as `terminal/autoOpen`, a namespace the table does not have, and a value stored there is carried
   * over once (`RENAMED_KEYS`).
   */
  'interface/terminalPopout': { type: 'boolean', default: false, owner: 'REQ-CONFIG-405', coerce: (value: unknown) => value === true || value === 'true' },
  /**
   * REQ-CONFIG-405 / REQ-GIT-153: whether the post-merge worktree cleanup prompt of REQ-GIT-135 is offered, default **on**.
   * The ONE key naming that behaviour — the prompt's own "Don't ask again" affordance and the Interface control of
   * REQ-CONFIG-400 write the same key, and no second key names it anywhere in the product (REQ-CONFIG-405's last sentence).
   * It is user-scoped and never YAML (REQ-GIT-153): what the prompt offers does not change what any run does. Registered
   * here because REQ-SHELL-006 makes this table the only place a key exists, and REQ-GIT-153 has this domain mint none.
   * The prompt itself is owed: REQ-GIT-135 is not built, so an absent value reads as the declared default **on**, which is
   * what that requirement relies on.
   */
  'interface/worktreeCleanupPrompt': { type: 'boolean', default: true, owner: 'REQ-CONFIG-405', coerce: (value: unknown) => value !== false && value !== 'false' },
  /**
   * Stage B — REQ-STARTUP-146 owns this key and REQ-SHELL-006 makes this table the only place it exists. It is
   * the one key here that decides what a launch OPENS (REQ-SHELL-010 (b)), and the reason REQ-SHELL-006 keeps
   * this store unreplicated: it holds a path that describes *this* machine.
   *
   * The default `undefined` means nothing has been opened yet, which is a different state from a remembered path
   * that no longer names a directory — REQ-WORKSPACE-007 forbids overwriting the latter, so that check belongs to
   * the resolution in main and NOT here. This coerce answers `undefined` only for a value that is not a usable
   * string at all; it never inspects the filesystem, because a store that reported "no workspace" for a folder on
   * a detached drive would silently lose the user's project.
   *
   * Written by MAIN alone: it is deliberately absent from `PREFERENCE_COMMAND_KEYS`, so no renderer can set it.
   */
  'workspace/lastOpened': { type: 'string', default: undefined, owner: 'REQ-STARTUP-146', coerce: (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value : undefined) },
  /**
   * REQ-STARTUP-146's second key, REQ-STARTUP-116/117's meaning (the updater, first-release-plan.md §4.6, 2026-09-28):
   * the ONE waved-off update version — a single version string, never a list. Written by main alone, when the update
   * offer naming that version is dismissed and before it is cleared; read at every check, where an offer of exactly
   * that version is silently ignored and any newer version notifies again. Absent means nothing was waved off.
   *
   * Like `workspace/lastOpened` it is deliberately absent from `PREFERENCE_COMMAND_KEYS`, so no renderer can read or
   * write it. Nothing in this store disables the check itself: REQ-STARTUP-111 forbids such a key, and this is not one.
   */
  'updates/dismissedVersion': { type: 'string', default: undefined, owner: 'REQ-STARTUP-146', coerce: (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value : undefined) },
  /**
   * PD-WORKSPACE-010: where the first-launch setup stands for this installation. Absent means it was never begun, `started`
   * that a first launch began it and nothing has ended it, `done` that it was carried through or skipped. Written by main
   * alone (`apps/desktop/src/main/onboarding.ts`), so it is absent from `PREFERENCE_COMMAND_KEYS`: a renderer ends the
   * setup through `onboarding.finish` and can store no state of its own. Any other stored value reads as absent.
   */
  'onboarding/state': { type: 'string', default: undefined, owner: 'PD-WORKSPACE-010', coerce: (value: unknown): 'started' | 'done' | undefined => (value === 'started' || value === 'done' ? value : undefined) },
  /**
   * REQ-SHELL-163 owns both diagnostics keys and REQ-STARTUP-129 makes this store their one source: the capture level,
   * `off` where nothing is stored or the stored value is not one of the three, and the output base, unset meaning the
   * default location of REQ-STARTUP-131. Neither is in `PREFERENCE_COMMAND_KEYS`: Settings › About writes the level
   * through `diagnostics.setLevel`, which carries only the three, and the folder only from the platform chooser main opens
   * (`diagnostics.chooseOutputDir`), so no renderer can store a path it typed. Main reads both when it builds a main window
   * (`apps/desktop/src/main/diagnostics.ts`), so a change reaches the windows built afterwards and never a running capture.
   */
  'diagnostics/level': { type: 'string', default: 'off', owner: 'REQ-SHELL-163', coerce: (value: unknown): DiagnosticsLevel => (DIAGNOSTICS_LEVELS.includes(value as DiagnosticsLevel) ? value as DiagnosticsLevel : 'off') },
  'diagnostics/outputDir': { type: 'string', default: undefined, owner: 'REQ-SHELL-163', coerce: (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value : undefined) },
} as const;

/**
 * Part AK2 — REQ-TRACE-312/313 (spec 08 §Persisted state): `workspaces/<key>/requirementColumnFolds`, the board's
 * column folds, "remembered per workspace, keyed by the workspace's resolved absolute path with a literal fallback
 * key when the board has no workspace". The SECOND parametrised family of this table, shaped exactly like the
 * composer draft's: `<key>` is `workspaceKey`'s digest of the path (a path carries both separators and REQ-SHELL-006's
 * keys are slash-namespaced), or the literal `default` when no workspace is open. The value is ONE JSON object string
 * mapping column key to boolean, keys sorted (REQ-TRACE-313), written whole so two windows resolve by last writer
 * wins; the default `{}` is the table's own. Reading never raises: a non-string reads as `{}`, and `ui-core`'s
 * `parseFolds` turns an unparseable string into no folds (REQ-TRACE-315).
 */
const REQUIREMENT_FOLDS = { type: 'string', default: '{}', owner: 'REQ-TRACE-312', coerce: (value: unknown) => (typeof value === 'string' ? value : '{}') } as const;
const REQUIREMENT_FOLDS_KEY = /^workspaces\/(?:[0-9a-f]{16}|default)\/requirementColumnFolds$/;
export type RequirementColumnFoldsKey = `workspaces/${string}/requirementColumnFolds`;
/** REQ-TRACE-312's "literal fallback key when the board has no workspace". */
export const REQUIREMENT_FOLDS_NO_WORKSPACE = 'default';
export function requirementColumnFoldsKey(workspacePath: string | undefined, platform: NodeJS.Platform = process.platform): RequirementColumnFoldsKey {
  return `workspaces/${workspacePath === undefined || workspacePath === '' ? REQUIREMENT_FOLDS_NO_WORKSPACE : workspaceKey(workspacePath, platform)}/requirementColumnFolds`;
}

/**
 * REQ-SHELL-159 / REQ-CHAT-015 / REQ-NOTIFY-066 (Part AB): the per-workspace composer draft. It is the FIRST
 * **parametrised** row of this table, and the distinction matters because REQ-SHELL-006 closes the key set.
 * What REQ-SHELL-159 registers is literally `workspaces/{workspace-key}/composerDraft` — a template — so what
 * is closed is the family and its shape, and the only way to mint a member is `composerDraftKey`, which takes
 * a workspace path. A caller cannot spell one by hand and reach `PreferenceStore`: `preferenceEntry` refuses
 * a key that is neither in the table above nor a member of this family, which keeps "a key that does not
 * appear in that table does not exist" true of a family as it is of a literal.
 *
 * The default is the empty string, REQ-SHELL-159's own. The 400 ms write debounce and its four flush points
 * are the CALLER's (ADR-0042's decision: "ordinary keys may be debounced; the composer draft uses the 400 ms
 * debounce with its four named flush points"), and are not this store's business — the store writes when it
 * is told to, whole or not at all.
 */
const COMPOSER_DRAFT = { type: 'string', default: '', owner: 'REQ-SHELL-159', coerce: (value: unknown) => (typeof value === 'string' ? value : '') } as const;
const COMPOSER_DRAFT_KEY = /^workspaces\/[0-9a-f]{16}\/composerDraft$/;
export type ComposerDraftKey = `workspaces/${string}/composerDraft`;

/**
 * REQ-SHELL-159 keys the draft "by workspace path"; REQ-SHELL-006 makes keys slash-namespaced. A workspace
 * path carries both separators and, on Windows, a colon, so embedding one would make the namespace ambiguous
 * and the key unparseable. The key is therefore a stable digest of `pathKey` — the identity spelling every other
 * per-workspace comparison in this product uses (W-27, ADR-0058 rule 6), case-folded on Windows — which is a
 * function of the path and so is "keyed by workspace path", while two different workspaces can never collide onto
 * one draft and two spellings of ONE workspace can never split it in two (REQ-CHAT-015).
 */
export function workspaceKey(workspacePath: string, platform: NodeJS.Platform = process.platform): string {
  return createHash('sha256').update(pathKey(workspacePath, platform)).digest('hex').slice(0, 16);
}
export function composerDraftKey(workspacePath: string, platform: NodeJS.Platform = process.platform): ComposerDraftKey {
  return `workspaces/${workspaceKey(workspacePath, platform)}/composerDraft`;
}

/** REQ-SHELL-006: the registry entry for a key, or a refusal — the runtime half of "an unregistered key does not exist". */
export function preferenceEntry(key: PreferenceKey): { readonly coerce: (value: unknown) => unknown } {
  if (key in PREFERENCE_KEYS) return PREFERENCE_KEYS[key as keyof typeof PREFERENCE_KEYS];
  if (COMPOSER_DRAFT_KEY.test(key)) return COMPOSER_DRAFT;
  if (REQUIREMENT_FOLDS_KEY.test(key)) return REQUIREMENT_FOLDS; // Part AK2 — the second family, registered above.
  throw new Error(`preference key ${key} is not registered (REQ-SHELL-006)`);
}
export interface PaneLayout { readonly version: 1; readonly panes: number; readonly sizes: readonly number[] }

/** REQ-SHELL-069: "integer values are parsed tolerantly, so a value returned as a string is accepted". */
function tolerantInteger(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  return Number.isInteger(n) ? n : undefined;
}
/** A stored layout state: the pane sizes, each a finite number (a string read tolerantly); anything else reads as none. */
function paneSizes(value: unknown): readonly number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const sizes = value.map((v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN));
  return sizes.every((n) => Number.isFinite(n)) ? sizes : undefined;
}

/**
 * The views whose pane layout this build stores (REQ-SHELL-069's lower-cased view names of REQ-SHELL-023), and since
 * PD-SHELL-022 the sidebar's, keyed `sidebar`: the sidebar stands beside every view and belongs to none, so its width is
 * one layout of one pane, the open sidebar's width, and not a part of any view's.
 */
export const PANE_LAYOUT_VIEWS = ['overview', 'git', 'library', 'workspace', 'sidebar'] as const;
export type PaneLayoutView = (typeof PANE_LAYOUT_VIEWS)[number];
/**
 * REQ-SHELL-069: each view's current pane count, the figure a stored `panels/{view-key}/panes` is compared against before
 * its layout is applied ("the stored pane count differs from the view's current pane count" restores the defaults). Every
 * view has two panes today: the Overview's split, the Git view's two columns (REQ-GIT-076), the Library's Prompts tab
 * (REQ-LIBRARY-106) and the Workspace's transcript/composer divider (REQ-CHAT-010). A view that gains a pane changes its
 * figure here, beside the component that draws it, so a layout written for the old count is refused rather than applied.
 * The Workspace has four since PD-SHELL-017 revision 2 (2026-11-18): the two heights, then the Run panel's and the
 * inspector's widths, 0 for a folded panel — since PD-SHELL-022 the width the user dragged each to. The sidebar has one
 * (PD-SHELL-022): the open sidebar's width.
 * Until 2026-10-14 main read every view against a literal 2
 * (`docs/archive/defects/the-pane-layout-read-assumes-two-panes-for-every-view.md`).
 */
export const PANE_LAYOUT_PANES: Readonly<Record<PaneLayoutView, number>> = { overview: 2, git: 2, library: 2, workspace: 4, sidebar: 1 };
/** The schema-version stamp REQ-SHELL-069 fixes for every stored layout. */
export const PANE_LAYOUT_VERSION_KEY = 'panels/version' as const;
export function paneLayoutKeys(view: PaneLayoutView): { readonly state: `panels/${PaneLayoutView}/state`; readonly panes: `panels/${PaneLayoutView}/panes` } {
  return { state: `panels/${view}/state`, panes: `panels/${view}/panes` };
}

export function coercePaneLayout(value: unknown, panes: number): PaneLayout | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as { version?: unknown; panes?: unknown; sizes?: unknown };
  if (v.version !== 1 || v.panes !== panes || !Array.isArray(v.sizes) || v.sizes.length !== panes || !v.sizes.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  return { version: 1, panes, sizes: [...(v.sizes as number[])] };
}
export type PreferenceKey = keyof typeof PREFERENCE_KEYS | ComposerDraftKey | RequirementColumnFoldsKey; // Part AK2: the folds family.
export type PreferenceValue<K extends PreferenceKey> = K extends keyof typeof PREFERENCE_KEYS ? ReturnType<(typeof PREFERENCE_KEYS)[K]['coerce']> : string;

export interface PreferenceRootEnv { readonly platform: NodeJS.Platform; readonly env: Readonly<Record<string, string | undefined>>; readonly home: string; }

/**
 * ADR-0042: benchmark override, configuration home, then the platform's machine-local settings location. The configuration
 * home (`XDG_CONFIG_HOME`, REQ-UIBENCH-039) is honoured on Linux alone, as OQ-33 was ruled (R-071): on Windows and macOS
 * the benchmark-private variable carries the same job. That is the branch `resolveUserDirs` reads it on, so the preference
 * store and the rest of the per-user state never part, and through the same reading (`xdgBaseDirectory`: an empty or relative
 * value takes the default; on Windows `localAppDataDirectory`, the same for `LOCALAPPDATA`; both are REQ-STARTUP-147's
 * platform-convention directory variables since its amendment of 2026-10-13, OQ-247). Until fin22 it was read before the platform branch, on every platform
 * (`docs/archive/defects/the-preference-root-honours-xdg-config-home-on-every-platform.md`).
 */
export function resolvePreferenceRoot(e: PreferenceRootEnv = { platform: process.platform, env: process.env, home: homedir() }): string {
  // The platform is a PARAMETER, so the separator comes from IT and not from the host — the same rule
  // `canonicalPath` and `resolveUserDirs` follow, and for the same reason.
  const { join } = e.platform === 'win32' ? win32 : posix;
  const overridden = e.env['ROTARIS_PREFERENCES_ROOT'];
  if (overridden) return overridden;
  if (e.platform === 'win32') return join(localAppDataDirectory(e.env['LOCALAPPDATA'], join(e.home, 'AppData', 'Local')), 'Rotaris', 'Rotaris');
  if (e.platform === 'darwin') return join(e.home, 'Library', 'Application Support', 'Rotaris', 'Rotaris');
  return join(xdgBaseDirectory(e.env['XDG_CONFIG_HOME'], join(e.home, '.config')), 'Rotaris', 'Rotaris');
}

type DocumentShape = Partial<Record<PreferenceKey, unknown>>;
// Top-level keys sorted so two writes of the same state are byte-identical. NOT the replacer-array form: a key list
// handed to JSON.stringify filters every level, so the first nested value (a pane layout, REQ-SHELL-069) was written
// as `{}` and read back as nothing stored — found on ADR-0042's second execution.
const serialise = (document: DocumentShape): string => `${JSON.stringify(Object.fromEntries(Object.entries(document).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))), null, 2)}\n`;

/**
 * Keys this build once stored under a name the specification does not register, by the registered key that replaced each.
 * The old name is never a key of the table above, so nothing can read or write it; a value found under it in the file is
 * carried over to the registered key the first time the file is read or written (a value already stored under the
 * registered key wins) and the old name is removed, so it is read once. REQ-SHELL-006: "a key that does not appear in that
 * table does not exist" — the carry-over is the one place the old name is spelled.
 */
export const RENAMED_KEYS: Readonly<Record<string, PreferenceKey>> = {
  // docs/archive/defects/the-tool-grouping-preference-is-stored-under-a-key-the-specification-does-not-register.md
  'display/groupTools': 'display/groupToolCalls',
  // docs/archive/defects/the-agent-pop-out-terminal-auto-open-and-pane-layout-preferences-are-stored-under-unregistered-keys.md
  'interface/agentPopOut': 'interface/agentPopout',
  'terminal/autoOpen': 'interface/terminalPopout',
};

/**
 * The document with every renamed key carried over to its registered name; `moved` is whether anything changed. A pane layout
 * this build once stored as one object under `panels/<view>` is split into the registered `panels/<view>/state` and
 * `panels/<view>/panes`, the stamp `panels/version` becoming 1 where none is stored; only an object at version 1 is carried,
 * a layout already stored under the registered keys wins, and the old name is removed either way.
 */
function carryOverRenamedKeys(document: DocumentShape): { readonly document: DocumentShape; readonly moved: boolean } {
  let moved = false;
  const next: Record<string, unknown> = { ...document };
  for (const [old, registered] of Object.entries(RENAMED_KEYS)) {
    if (!(old in next)) continue;
    if (!(registered in next)) next[registered] = next[old];
    delete next[old];
    moved = true;
  }
  for (const view of PANE_LAYOUT_VIEWS) {
    const old = `panels/${view}`;
    if (!(old in next)) continue;
    const stored = next[old] as { version?: unknown; panes?: unknown; sizes?: unknown } | null;
    const keys = paneLayoutKeys(view);
    // Each old object carried its own version, and one at any version but 1 was never applied; the registered keys share one
    // stamp. So only an object at version 1 (read tolerantly, REQ-SHELL-069) is carried, and the stamp it sets is the integer 1:
    // an object at another version, or none, is dropped and decides no other view's layout. Until 2026-10-14 the first old
    // object's version became the stamp unchecked
    // (docs/archive/defects/the-pane-layout-carry-over-stamps-every-layout-with-the-first-old-objects-version.md).
    if (stored !== null && typeof stored === 'object' && tolerantInteger(stored.version) === 1 && !(keys.state in next) && !(keys.panes in next)) {
      next[keys.state] = stored.sizes;
      next[keys.panes] = stored.panes;
      if (!(PANE_LAYOUT_VERSION_KEY in next)) next[PANE_LAYOUT_VERSION_KEY] = 1;
    }
    delete next[old];
    moved = true;
  }
  return { document: next, moved };
}

export class PreferenceStore {
  readonly file: string;
  /**
   * The platform decides the separator of the one path this store builds — the same rule
   * `resolveUserDirs` and `dataLayout` follow. In production it is always the host's own, so the
   * parameter is one callers pass only when asking for another platform's answer.
   */
  constructor(readonly root: string, platform: NodeJS.Platform = process.platform) {
    this.file = (platform === 'win32' ? win32 : posix).join(root, 'preferences.json');
  }

  private document(): DocumentShape {
    const read = guardedRead<DocumentShape>(this.file, (raw) => JSON.parse(raw) as DocumentShape);
    const stored = read.state === 'readable' && read.value && typeof read.value === 'object' ? read.value : {};
    const carried = carryOverRenamedKeys(stored);
    if (carried.moved) {
      // Written back at once, so the old name is read this one time. A file that cannot be written keeps it, and the next
      // read carries it over again: the value is never lost, only not yet moved.
      replaceDocumentSync(this.file, serialise(carried.document), { createParent: true });
    }
    return carried.document;
  }

  read<K extends PreferenceKey>(key: K): PreferenceValue<K> {
    return preferenceEntry(key).coerce(this.document()[key]) as PreferenceValue<K>;
  }

  async write<K extends PreferenceKey>(key: K, value: PreferenceValue<K>): Promise<void> {
    preferenceEntry(key); // REQ-SHELL-006: the gate is the same on the way in as on the way out.
    const document = this.document();
    if (value === undefined) delete document[key]; else document[key] = value;
    const result = await replaceDocument(this.file, serialise(document), { createParent: true });
    if (!result.ok) throw new Error(`${result.error.headline}: ${result.error.detail ?? result.error.code}`);
  }

  /**
   * REQ-SHELL-069: a view's stored layout, or `undefined` — the declared defaults restored — when nothing is stored, the
   * stored version is not 1, the stored pane count differs from the view's `panes`, or the stored state is empty or not the
   * pane count's length.
   */
  readLayout(view: PaneLayoutView, panes: number): PaneLayout | undefined {
    const document = this.document();
    const keys = paneLayoutKeys(view);
    if (tolerantInteger(document[PANE_LAYOUT_VERSION_KEY]) !== 1) return undefined;
    if (tolerantInteger(document[keys.panes]) !== panes) return undefined;
    const sizes = paneSizes(document[keys.state]);
    if (sizes === undefined || sizes.length === 0 || sizes.length !== panes) return undefined;
    return { version: 1, panes, sizes };
  }

  /** REQ-SHELL-069: a view's layout written whole — its state, its pane count and the one version stamp — in one replacement. */
  async writeLayout(view: PaneLayoutView, layout: PaneLayout): Promise<void> {
    const valid = coercePaneLayout(layout, layout.panes);
    if (valid === undefined) throw new Error(`a pane layout for ${view} must be version 1 with one finite size per pane (REQ-SHELL-069)`);
    const document = this.document();
    const keys = paneLayoutKeys(view);
    document[PANE_LAYOUT_VERSION_KEY] = 1;
    document[keys.panes] = valid.panes;
    document[keys.state] = [...valid.sizes];
    const result = await replaceDocument(this.file, serialise(document), { createParent: true });
    if (!result.ok) throw new Error(`${result.error.headline}: ${result.error.detail ?? result.error.code}`);
  }

  writeThemeSync(value: string): void {
    const document = this.document();
    document['appearance/theme'] = value;
    const result = replaceDocumentSync(this.file, serialise(document), { createParent: true });
    if (!result.ok) throw new Error(`${result.error.headline}: ${result.error.detail ?? result.error.code}`);
  }
}
