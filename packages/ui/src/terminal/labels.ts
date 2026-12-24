import { t } from '@rotaris/i18n';
import type { TerminalStreamMeta } from '@rotaris/contracts';

/**
 * Part AM — every string the terminal window and its tabs show, in one place: REQ-SHELL-082 (tab labels and
 * tooltips), 083 (the empty state), 087 (the header), 088 (the controls' names and descriptions), 089/090/091/094
 * (the four banners and the ended reason), 092 (the kill dialog), 099 (the grid's description), 081 (the window
 * title, for wave 2's `main/windows.ts`). Where the specification fixes a string it is written verbatim; the rest
 * follows the design's copy voice (README §1.11).
 */
export const TAB_LABEL_MAX = 28;
export const COMMAND_LABEL_MAX = 90;
export const BACKGROUND_ID_MAX = 12;

/** Elide to at most `max` characters, the last of them the ellipsis. */
export function elide(text: string, max: number): string {
  const flat = text.replace(/\s+/gu, ' ').trim();
  const chars = Array.from(flat);
  return chars.length <= max ? flat : `${chars.slice(0, Math.max(0, max - 1)).join('')}…`;
}

/** REQ-SHELL-082: a raw stream identifier never appears; an unknown stream is "Terminal". */
export function displayNameOf(meta: Pick<TerminalStreamMeta, 'displayName'> | null | undefined): string {
  const name = meta?.displayName?.trim() ?? '';
  return name === '' ? t('terminal.labels.terminal') : name;
}

/** REQ-SHELL-082: the background stream's display name — the run host builds it; the rule lives here for the tests. */
export function backgroundDisplayName(sessionId: string): string {
  return t('terminal.labels.backgroundSession', { elide: elide(sessionId, BACKGROUND_ID_MAX) });
}

export function tabLabel(meta: Pick<TerminalStreamMeta, 'command' | 'displayName'> | null | undefined): string {
  const command = meta?.command?.trim() ?? '';
  return command === '' ? displayNameOf(meta) : elide(command, TAB_LABEL_MAX);
}

/** REQ-SHELL-087: "running", "exit {code}", or "exited" when the code is unknown. */
export function outcomeLabel(meta: Pick<TerminalStreamMeta, 'running' | 'exitCode'>): string {
  if (meta.running) return t('terminal.labels.running');
  return meta.exitCode === undefined ? t('terminal.labels.exited') : t('terminal.labels.exit', { exitCode: meta.exitCode });
}

/** REQ-SHELL-082: "{name} · running" while the command runs, "{name} · exit N" once it has ended. */
export function tabTooltip(meta: Pick<TerminalStreamMeta, 'running' | 'exitCode' | 'displayName'>): string {
  return `${displayNameOf(meta)} · ${outcomeLabel(meta)}`;
}

/** REQ-SHELL-087: "$ {command}" elided at 90 characters; with no command known, the display name stands alone. */
export function commandLabel(meta: Pick<TerminalStreamMeta, 'command' | 'displayName'>): { readonly text: string; readonly full: string } {
  const command = meta.command?.trim() ?? '';
  if (command === '') { const name = displayNameOf(meta); return { text: name, full: name }; }
  return { text: `$ ${elide(command, COMMAND_LABEL_MAX)}`, full: `$ ${command}` };
}

/** REQ-SHELL-081. */
export function terminalWindowTitle(sessionLabel: string | null | undefined): string {
  const label = sessionLabel?.trim() ?? '';
  return label === '' ? t('terminal.labels.rotarisTerminal') : t('terminal.labels.rotarisTerminal2', { label });
}

export const TABLIST_NAME = () => t('terminal.labels.terminalSessions');
export const GRID_NAME = () => t('terminal.labels.terminalOutput');

/** REQ-SHELL-099. */
export const GRID_DESCRIPTION = Object.freeze({
  get armed() { return t('terminal.labels.liveOutputOfTheRunningCommand'); },
  get readOnly() { return t('terminal.labels.liveOutputOfTheRunningCommand2'); },
});

/** REQ-SHELL-087. */
export const HEADER = Object.freeze({
  get statusName() { return t('terminal.labels.commandStatus'); },
  get commandName() { return t('terminal.labels.command'); },
  get truncationLabel() { return t('terminal.labels.earlierOutputDropped'); },
  get truncationName() { return t('terminal.labels.scrollbackLimitReached'); },
  get truncationTooltip() { return t('terminal.labels.thisTerminalProducedMoreOutputThan'); },
  get outcomeName() { return t('terminal.labels.commandOutcome'); },
});

/** REQ-SHELL-088 / REQ-SHELL-089 / REQ-SHELL-091. */
export const CONTROLS = Object.freeze({
  get takeControl() { return t('terminal.labels.takeControl'); },
  get releaseControl() { return t('terminal.labels.releaseControl'); },
  get takeControlName() { return t('terminal.labels.takeControlOfThisTerminal'); },
  get takeControlDescription() { return t('terminal.labels.keystrokeForwardingIsOffByDefault'); },
  get interrupt() { return t('terminal.labels.interruptCtrlC'); },
  get interruptName() { return t('terminal.labels.interruptTheRunningCommand'); },
  get endInput() { return t('terminal.labels.endInputCtrlD'); },
  get endInputName() { return t('terminal.labels.sendEndOfInputToThe'); },
  get helpName() { return t('terminal.labels.inputAvailability'); },
  get helpAvailable() { return t('terminal.labels.interruptAndEndInputNeedNo'); },
  get copyAll() { return t('terminal.labels.copyAll'); },
  get copyAllName() { return t('terminal.labels.copyAllTerminalOutput'); },
  get kill() { return t('terminal.labels.kill'); },
  get killName() { return t('terminal.labels.killTheProcessBehindThisTerminal'); },
  get killDescription() { return t('terminal.labels.terminatesTheRunningProcessAsksFor'); },
  get endedReason() { return t('terminal.labels.theProcessHasEndedSoIt'); },
});

/** REQ-SHELL-092. */
export const KILL_DIALOG = Object.freeze({
  get title() { return t('terminal.labels.killThisCommand'); },
  get body() { return t('terminal.labels.theProcessBehindThisTerminalIs'); },
  get confirm() { return t('terminal.labels.killCommand'); },
  lines(command: string | undefined): readonly string[] {
    const named = (command?.trim() ?? '') === '' ? t('terminal.labels.theCommandRunningInThisTerminal') : `$ ${command!.trim()}`;
    return [named, t('terminal.labels.theAgentReadsTheKilledCommands'), t('terminal.labels.anythingTheCommandHadNotWritten')];
  },
});

/** REQ-SHELL-083. */
export const EMPTY_STATE = Object.freeze({
  get title() { return t('terminal.labels.noTerminalYet'); },
  get body() { return t('terminal.labels.aTerminalAppearsHereAsSoon'); },
  get action() { return t('terminal.labels.goToWorkspace'); },
  maxWidthPx: 460,
});

/** REQ-SHELL-094's attempt phrases. */
export type Attempt = 'send that key' | `send ${string}` | 'interrupt the command' | "end the command's input" | 'kill the process';

/** An attempt as the banner says it; the attempt itself stays the value the window passes about. */
function attemptWords(attempt: Attempt): string {
  switch (attempt) {
    case 'send that key': return t('terminal.labels.sendThatKey');
    case 'interrupt the command': return t('terminal.labels.interruptTheCommand');
    case "end the command's input": return t('terminal.labels.endTheCommandsInput');
    case 'kill the process': return t('terminal.labels.killTheProcess');
    default: return t('terminal.labels.sendKey', { key: attempt.slice('send '.length) });
  }
}

export type BannerSeverity = 'info' | 'warning';
export interface BannerText { readonly severity: BannerSeverity; readonly title: string; readonly body: string; readonly action?: string | undefined }

/** REQ-SHELL-089 / 090 / 091 / 094 — the four banners, one slot per tab, the newest replacing whatever occupied it. */
export const BANNERS = Object.freeze({
  control: (): BannerText => ({ severity: 'warning', title: t('terminal.labels.youHaveControl'), body: t('terminal.labels.youAreTypingIntoTheAgents') }),
  readOnly: (): BannerText => ({ severity: 'info', title: t('terminal.labels.thisTerminalIsReadOnly'), body: t('terminal.labels.itBelongsToTheAgentTake'), action: t('terminal.labels.takeControl') }),
  exited: (outcome: string): BannerText => ({ severity: 'info', title: t('terminal.labels.processExited'), body: t('terminal.labels.theOutputStaysReadableAndCopyable', { outcome }) }),
  refused: (attempt: Attempt): BannerText => ({ severity: 'warning', title: t('terminal.labels.theTerminalDidNotTakeThat'), body: t('terminal.labels.rotarisCouldNotTheProcessMay', { attempt: attemptWords(attempt) }) }),
});

/** The transcript preview's caption (mockup craft; the wording is the design's). */
export const PREVIEW = Object.freeze({
  get live() { return t('terminal.labels.liveScreen'); },
  get caption() { return t('terminal.labels.readOnlyPreviewTakeControlIn'); },
  get openName() { return t('terminal.labels.openThisTerminal'); },
});
