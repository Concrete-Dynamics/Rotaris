import { t } from '@rotaris/i18n';
import { PRIMARY_VIEWS, type ViewId } from '@rotaris/contracts';
import { openTerminalWindow } from '../terminal/host.js'; // Part AL2
import { compressFromPalette } from '../slash/host.js'; // Part AO
import { clearAllNotifications, openGeneralWorkspace, openProjectFolderInNewWindow, startRetrospective } from '../workspace-host.js'; // Stage C — PD-SHELL-001; Part AT — PD-LIBRARY-002
import { toggleReasoningBodies } from '../display-host.js'; // REQ-CHAT-167

/**
 * REQ-SHELL-048 — the window's ONE vocabulary of named actions, presented three ways: the command palette
 * (REQ-SHELL-051..053), the keyboard-help dialog (REQ-SHELL-054) and the composer's slash catalogue (REQ-SHELL-056,
 * REQ-CHAT-028; `../slash/catalogue.ts`, Part AN), which mirrors THIS table under `slashName`, its normal form, and not
 * the reverse. (Until 2026-10-13 this called the catalogue "later" and "not built".) The table is REQ-SHELL-049's, minus what this window cannot yet carry out (REQ-SHELL-048's last
 * sentence); every omission is recorded in `OMITTED_COMMANDS` with its reason, so nothing is dropped quietly.
 *
 * Escape is NOT a command (REQ-SHELL-048): it is a contextual dismissal with the scope of REQ-SHELL-055, handled by
 * the window keydown handler in `useCommandShortcuts` and named in keyboard help by a prose line only.
 *
 * Chords are written in the spec's own form — `Ctrl+K`, `Ctrl+,`, `Ctrl+Return`, `F1`, a trailing `++` for the plus
 * key (REQ-SHELL-057) — and rendered per platform by `Kbd` (`Ctrl` on Windows and Linux, the command symbol on macOS).
 */
export interface CommandContext {
  readonly activeView: ViewId;
  switchView(id: ViewId): void;
  openSettings(category: string): void;
  openLibrary(tab: 'proposals'): void;
  openPalette(): void;
  openKeyboardHelp(): void;
  /** PD-NOTIFY-002: the bell's panel. */
  openNotifications(): void;
  /** REQ-CHAT-002 / REQ-SHELL-049: after the switch to Workspace, put the caret in the composer once it is mounted. */
  focusComposer(): void;
  /** REQ-SHELL-049 / REQ-SHELL-050: the window-wide fallback submit — only while the send control is enabled. */
  submitRun(): void;
  /**
   * REQ-SHELL-049 / REQ-CHAT-074: after the switch to Workspace, open the transcript pane's search panel once the pane
   * is mounted (the pane registers its opener in `shell-state`), or put the caret back in it where it is already open.
   */
  openTranscriptSearch(): void;
}

export interface Command {
  readonly id: string;
  readonly label: string;
  /** The written chord, absent for a palette-only entry (REQ-SHELL-049's "About & Legal"). */
  readonly shortcut?: string;
  /** REQ-SHELL-053: everyday words the palette matches on and NEVER displays. */
  readonly keywords: readonly string[];
  available(ctx: CommandContext): boolean;
  run(ctx: CommandContext): void;
}

/** REQ-SHELL-048: an entry of REQ-SHELL-049 this window cannot carry out, so no surface presents it — with the reason. */
export interface OmittedCommand {
  readonly label: string;
  readonly shortcut: string | null;
  readonly reason: string;
}

const VIEW_KEYWORDS: Record<ViewId, readonly string[]> = {
  // PD-MONITOR-009: the delegation graph and the agent table stand on the Overview, so the words that found Mission find it.
  overview: ['dashboard', 'home', 'summary', 'start', 'agents', 'delegation', 'tree', 'team', 'mission'],
  workspace: ['chat', 'composer', 'transcript', 'run', 'conversation'],
  requirements: ['board', 'reqs', 'backlog', 'stories'],
  git: ['branch', 'worktree', 'checkpoints', 'repository', 'commits', 'source'],
  library: ['artifacts', 'proposals', 'skills', 'documents'],
  settings: ['preferences', 'config', 'configuration', 'options'],
};

const always = (): boolean => true;

export const COMMANDS: readonly Command[] = [
  // REQ-SHELL-049 as PD-SHELL-015 narrows it: Ctrl+1 … Ctrl+6 open the six views in view order, labelled "Open {Label}"; Ctrl+7 is bound to nothing.
  ...PRIMARY_VIEWS.map((view, index): Command => ({
    id: `view.${view.id}`,
    get label() { return t('commands.registry.open', { label: view.label }); },
    shortcut: `Ctrl+${index + 1}`,
    keywords: VIEW_KEYWORDS[view.id],
    available: always,
    run: (ctx) => ctx.switchView(view.id),
  })),
  // REQ-SHELL-049 names no label for Ctrl+K ("opens the command palette"); "Open command palette" is the reading taken.
  { id: 'palette.open', get label() { return t('commands.registry.openCommandPalette'); }, shortcut: 'Ctrl+K', keywords: ['commands', 'actions', 'search', 'find'], available: always, run: (ctx) => ctx.openPalette() },
  // REQ-SHELL-049: Ctrl+, "Open Settings" — the same label as Ctrl+6's entry (PD-SHELL-015) and a second row; both are the record's.
  { id: 'settings.open', get label() { return t('commands.registry.openSettings'); }, shortcut: 'Ctrl+,', keywords: VIEW_KEYWORDS.settings, available: always, run: (ctx) => ctx.switchView('settings') },
  // REQ-SHELL-049 / REQ-CHAT-074: Ctrl+F "Search transcript" — switches to Workspace, then opens the pane's search panel.
  // This entry is the ONE binding of Ctrl+F: the pane's own window listener is gone and `/search` runs this command, so
  // the chord works from every view, is listed by the palette and keyboard help, and is never handled twice.
  { id: 'transcript.search', get label() { return t('commands.registry.searchTranscript'); }, shortcut: 'Ctrl+F', keywords: ['find', 'search', 'transcript', 'look up', 'match', 'text'], available: always, run: (ctx) => { ctx.switchView('workspace'); ctx.openTranscriptSearch(); } },
  // REQ-SHELL-049 / REQ-CHAT-002: Ctrl+L "Focus run prompt" — switches to Workspace, then the caret goes to the composer.
  { id: 'composer.focus', get label() { return t('commands.registry.focusRunPrompt'); }, shortcut: 'Ctrl+L', keywords: ['prompt', 'composer', 'chat', 'type', 'message', 'input'], available: always, run: (ctx) => { ctx.switchView('workspace'); ctx.focusComposer(); } },
  // REQ-SHELL-049 / REQ-SHELL-050: Ctrl+Return "Start or continue run" — switches to Workspace, submits only while the send control is enabled.
  { id: 'run.submit', get label() { return t('commands.registry.startOrContinueRun'); }, shortcut: 'Ctrl+Return', keywords: ['send', 'go', 'execute', 'submit', 'launch'], available: always, run: (ctx) => { ctx.switchView('workspace'); ctx.submitRun(); } },
  // REQ-SHELL-049 / REQ-SHELL-054: F1 "Show keyboard help".
  { id: 'help.keyboard', get label() { return t('commands.registry.showKeyboardHelp'); }, shortcut: 'F1', keywords: ['shortcuts', 'keys', 'hotkeys', 'bindings', 'keyboard'], available: always, run: (ctx) => ctx.openKeyboardHelp() },
  // REQ-SHELL-138 / REQ-SHELL-049: "About & Legal" is palette-only, no shortcut; it opens Settings on the About tab.
  { id: 'about.open', get label() { return t('commands.registry.aboutLegal'); }, keywords: ['version', 'licence', 'license', 'legal', 'credits', 'notices', 'diagnostics'], available: always, run: (ctx) => ctx.openSettings('about') },
  // REQ-LIBRARY-174: the durable route to proposals appears in every surface backed by this one vocabulary.
  { id: 'library.proposals', get label() { return t('common.improvementProposals'); }, keywords: ['review', 'post-run', 'suggestions', 'library'], available: always, run: (ctx) => ctx.openLibrary('proposals') },
  // Part AK2 — REQ-TRACE-390: the board's move control is reached by the platform's primary modifier with M, registered
  // HERE rather than bound privately by the view, so a collision is settled in one place and the chord stays
  // re-bindable; every sentence that names it reads `commandById('requirements.move').shortcut`. The command does
  // nothing but place focus on the control: it shows the Requirements view (the control lives there) and focuses
  // `[data-req-move]` now or two frames on, the way `focusComposer` waits for the Workspace view to mount.
  { id: 'requirements.move', get label() { return t('commands.registry.moveRequirement'); }, shortcut: 'Ctrl+M', keywords: ['move', 'requirement', 'board', 'release', 'column', 'transition'], available: always, run: (ctx) => { ctx.switchView('requirements'); if (typeof document === 'undefined') return; const focus = () => { const el = document.querySelector<HTMLElement>('[data-req-move]'); if (el) el.focus(); return el !== null; }; if (!focus()) requestAnimationFrame(() => requestAnimationFrame(() => { focus(); })); } },
  // Part AL2 — REQ-SHELL-049 / REQ-SHELL-080: Ctrl+Shift+T "Open terminal". The context is the shell's and carries no
  // terminal, so the entry opens through the terminal host's module-level opener (`terminal/host.tsx`), which the
  // Workspace's provider registers; in a window with no host (an auxiliary window) it does nothing, and is still listed
  // because REQ-SHELL-108 keeps the feature discoverable from a cold start.
  { id: 'terminal.open', get label() { return t('commands.registry.openTerminal'); }, shortcut: 'Ctrl+Shift+T', keywords: ['terminal', 'shell', 'console', 'pty', 'command', 'output'], available: always, run: () => { openTerminalWindow(); } },
  // Part AO — REQ-MONITOR-097 / REQ-MONITOR-271: the palette's `compress`, listed always and refused with "No run is active."
  // when run while no run executes (the palette hides an unavailable entry, so "listed with its reason" is the refusal on
  // activation); its slash mirror is `/compress-context`, beside the built-in `/compress` (REQ-CHAT-028's rule keeps both).
  { id: 'run.compress', get label() { return t('commands.registry.compressContext'); }, keywords: ['compress', 'context', 'condense', 'compact', 'memory'], available: always, run: () => compressFromPalette() },
  // Part AT — PD-LIBRARY-002: the third of the retrospective's three surfaces. Listed always, on the terms
  // `Open terminal` above states: a window with no starter bound does nothing, and the refusals a workspace
  // can meet — no model, nothing to read — arrive as notices rather than as a hidden entry.
  { id: 'improvements.retrospective', get label() { return t('commands.registry.runWorkspaceRetrospective'); }, keywords: ['retrospective', 'improve', 'history', 'insights', 'review', 'proposals', 'look back'], available: always, run: () => { startRetrospective(); } },
  // Stage C — PD-SHELL-001: one of the add route's exactly two gestures (the other is the chip with the platform's
  // secondary-activation modifier held). Shortcut-less and labelled as the directive words it. Registering it HERE
  // rather than binding it privately is what puts it in the keyboard help and the composer's slash catalogue too,
  // by construction: REQ-SHELL-048 makes this table the window's one action vocabulary. In a window with no opener
  // bound — an auxiliary window — it does nothing, on the same terms as `Open terminal` above.
  { id: 'workspace.chooseNewWindow', get label() { return t('commands.registry.openProjectFolderInANew'); }, keywords: ['project', 'folder', 'workspace', 'window', 'open', 'second', 'another'], available: always, run: () => { openProjectFolderInNewWindow(); } },
  // PD-WORKSPACE-011: the one route back to the general workspace once a project has been opened, since its folder is
  // the product's own and no chooser leads there. Shortcut-less; main runs the replacement's gates.
  { id: 'workspace.openGeneral', get label() { return t('commands.registry.workWithoutAProject'); }, keywords: ['project', 'workspace', 'none', 'general', 'computer', 'machine', 'close', 'folder'], available: always, run: () => { openGeneralWorkspace(); } },
  // REQ-CHAT-167: the reasoning-visibility preference from the palette, and through REQ-CHAT-028's mirror from slash as
  // `/toggle-reasoning-bodies`. Shortcut-less (REQ-SHELL-049 gives it no chord). It flips `display/showReasoning` and
  // reports the new state through the renderer's binding (`display-host.ts`); a window with nothing bound does nothing,
  // on the terms `Open terminal` above states. Settings → Display is the third surface and writes the same key.
  { id: 'display.toggleReasoning', get label() { return t('commands.registry.toggleReasoningBodies'); }, keywords: ['reasoning', 'thinking', 'thoughts', 'show', 'hide', 'display', 'preference'], available: always, run: () => { void toggleReasoningBodies(); } },
  // PD-NOTIFY-002: the bell from the keyboard. Shortcut-less, since REQ-SHELL-049's list of chords is closed.
  { id: 'notifications.show', get label() { return t('commands.registry.showNotifications'); }, keywords: ['bell', 'alerts', 'errors', 'messages', 'notices'], available: always, run: (ctx) => ctx.openNotifications() },
  { id: 'notifications.clear', get label() { return t('commands.registry.clearAllNotifications'); }, keywords: ['bell', 'dismiss', 'remove', 'empty', 'notices'], available: always, run: () => { clearAllNotifications(); } },
];

/** REQ-SHELL-048's last sentence applied to REQ-SHELL-049's table: what is not offered, and why. Owed, not dropped. */
// 2026-10-13 (fin41, N71): "Search transcript" (Ctrl+F) and "Toggle reasoning bodies" left this list. Their reasons —
// no search panel, an unregistered `display/showReasoning` — had been false since Parts Z and AA, and the entries stayed
// withheld until the defect note `docs/archive/defects/search-transcript-and-the-reasoning-toggle-are-withheld-for-reasons-no-longer-true.md` was repaired.
export const OMITTED_COMMANDS: readonly OmittedCommand[] = [
  { get label() { return t('commands.registry.openDemoWindow'); }, shortcut: null, get reason() { return t('commands.registry.noDemoModeExistsYetREQ'); } },
];

export function commandById(id: string): Command | undefined {
  return COMMANDS.find((c) => c.id === id);
}

/** REQ-SHELL-049: every shortcut-bearing command — the keyboard-help rows and the chords the window handler listens for. */
export function shortcutCommands(commands: readonly Command[] = COMMANDS): readonly (Command & { readonly shortcut: string })[] {
  return commands.filter((c): c is Command & { readonly shortcut: string } => typeof c.shortcut === 'string' && c.shortcut.length > 0);
}

/**
 * REQ-SHELL-052: a case-folded substring match over the label, the hidden keywords and the identifier; an empty query
 * matches everything. Order is the table's (the first row is auto-selected by the palette whenever results exist).
 */
export function filterCommands(query: string, commands: readonly Command[] = COMMANDS): readonly Command[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === '') return commands;
  return commands.filter((c) => c.label.toLocaleLowerCase().includes(needle) || c.id.toLocaleLowerCase().includes(needle) || c.keywords.some((k) => k.toLocaleLowerCase().includes(needle)));
}

/**
 * REQ-SHELL-052: activation closes the dialog FIRST and then runs the command. The palette passes a `close` that removes
 * the dialog synchronously (a flushed render) and restores focus; the command runs after that returns, so a command
 * that moves focus or changes the view sees no dialog in its way. Escape is `close` alone (REQ-SHELL-055).
 */
export function activateCommand(command: Command, ctx: CommandContext, close: () => void): void {
  close();
  command.run(ctx);
}

/**
 * REQ-CHAT-028's normal form for the slash catalogue's mirror of a palette entry: the label lower-cased, each run of
 * characters outside `[a-z0-9:_.-]` collapsed to one `-`. (REQ-SHELL-056's skill-name reduction is a different rule for
 * generated entries and is not this function.) Consumed by the slash catalogue's palette mirror (`../slash/catalogue.ts`);
 * until 2026-10-13 this said it was not consumed yet.
 */
export function slashName(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9:_.-]+/g, '-');
}

/** REQ-CHAT-028: the mirrored entry's description — the label with ` (<shortcut>)` appended where a shortcut exists. */
export function slashDescription(command: Command): string {
  return command.shortcut ? `${command.label} (${command.shortcut})` : command.label;
}

export type KeyboardPlatform = 'windows' | 'linux' | 'mac';

/** REQ-SHELL-057: the host's own key names — `Ctrl` on Windows and Linux, the command symbol on macOS. */
export function detectPlatform(platformString: string | undefined = globalThis.navigator?.platform): KeyboardPlatform {
  const p = (platformString ?? '').toLowerCase();
  if (p.startsWith('mac') || p.includes('iphone') || p.includes('ipad')) return 'mac';
  if (p.includes('linux')) return 'linux';
  return 'windows';
}

/**
 * REQ-SHELL-057: a chord string is split on `+`; a trailing `++` denotes the plus key. Returns the key names in
 * writing order, or null for a sequence that cannot be parsed (empty parts, nothing at all), which is then shown verbatim.
 */
export function parseChord(chord: string): readonly string[] | null {
  if (chord.length === 0) return null;
  let body = chord;
  let plus = false;
  if (body.endsWith('++')) { body = body.slice(0, -2); plus = true; }
  const parts = body === '' ? [] : body.split('+');
  if (parts.some((p) => p.length === 0)) return null;
  const keys = plus ? [...parts, '+'] : parts;
  return keys.length === 0 ? null : keys;
}

const MAC_NAMES: Record<string, string> = { Ctrl: '⌘', Alt: '⌥', Shift: '⇧', Return: '↩' };

/** REQ-SHELL-057: the platform-formatted key names, one per keycap; the wrapper's accessible name is `join('+')` of these. */
export function platformKeys(chord: string, platform: KeyboardPlatform): readonly string[] | null {
  const keys = parseChord(chord);
  if (keys === null) return null;
  return platform === 'mac' ? keys.map((k) => MAC_NAMES[k] ?? k) : keys;
}

/** REQ-SHELL-057: the whole written sequence as ONE accessible name — a three-key chord is never three labels. */
export function formatChord(chord: string, platform: KeyboardPlatform): string {
  const keys = platformKeys(chord, platform);
  return keys === null ? chord : keys.join('+');
}

/** REQ-SHELL-058: a tooltip sentence becomes the accessible description with the platform-formatted chord in parentheses. */
export function describeWithShortcut(sentence: string, chord: string | undefined, platform: KeyboardPlatform): string {
  return chord ? `${sentence} (${formatChord(chord, platform)})` : sentence;
}

/** The subset of a keyboard event the matcher reads, so it is testable without a DOM. */
export interface ChordEvent {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

const KEY_ALIASES: Record<string, string> = { return: 'enter', esc: 'escape', space: ' ', plus: '+' };

/**
 * REQ-SHELL-049 / REQ-SHELL-165: a chord matches EXACTLY — the primary modifier (Ctrl; the command key on macOS) as the
 * chord says, Shift only where the chord says, never Alt, never the other primary. A chord the host consumed never
 * reaches here and nothing compensates; a chord that does not match falls through to the browser untouched.
 */
export function chordMatches(chord: string, event: ChordEvent, platform: KeyboardPlatform = 'windows'): boolean {
  const keys = parseChord(chord);
  if (keys === null) return false;
  const modifiers = new Set<string>();
  let main: string | null = null;
  for (const k of keys) {
    if (k === 'Ctrl' || k === 'Shift' || k === 'Alt') modifiers.add(k);
    else main = k;
  }
  if (main === null) return false;
  const primary = platform === 'mac' ? event.metaKey : event.ctrlKey;
  const otherPrimary = platform === 'mac' ? event.ctrlKey : event.metaKey;
  if (primary !== modifiers.has('Ctrl')) return false;
  if (event.shiftKey !== modifiers.has('Shift')) return false;
  if (event.altKey !== modifiers.has('Alt')) return false;
  if (otherPrimary) return false;
  const want = main.toLowerCase();
  const got = event.key.toLowerCase();
  return got === (KEY_ALIASES[want] ?? want);
}

/** The first shortcut-bearing command whose chord the event matches, or null. */
export function commandForEvent(event: ChordEvent, platform: KeyboardPlatform = 'windows', commands: readonly Command[] = COMMANDS): Command | null {
  for (const c of shortcutCommands(commands)) if (chordMatches(c.shortcut, event, platform)) return c;
  return null;
}
