import { relayTerminalCommand } from '../terminal.js';
import { type CommandOutcome, type CommandRequest } from '@rotaris/contracts';
import { redact } from '@rotaris/kernel';
import { type CommandAt, type CommandContext, type CommandHandlers } from './context.js';
import { t } from '@rotaris/i18n';

/**
 * WINDOWS AND TERMINALS — the auxiliary windows main opens beside a main window, and the seven terminal
 * commands that travel to the run host shape for shape (Part AL, REQ-TOOLS-128; ADR-0048 for modality).
 * A payload command answers for the window that sent it; everything else answers for its owner.
 */
export function windowsCommands(
  ctx: Pick<CommandContext, 'log' | 'measurePersonaPaint' | 'ownerOfAuxiliary' | 'runHost' | 'terminalWindowCommand' | 'windowFor'>,
): Pick<CommandHandlers, 'terminal.streams' | 'terminal.sendKeys' | 'terminal.resize' | 'terminal.interrupt' | 'terminal.endInput' | 'terminal.kill' | 'terminal.audit' | 'window.openTerminal' | 'window.terminalPayload' | 'window.terminalSession' | 'window.terminalAutoOpen' | 'window.showWorkspace' | 'window.openPersona' | 'window.personaPayload' | 'window.modality'> {
  const { log, measurePersonaPaint, ownerOfAuxiliary, runHost, terminalWindowCommand, windowFor } = ctx;
  // Part AL — the seven `terminal.*` commands travel to the run host shape for shape (`main/terminal.ts`, REQ-TOOLS-128).
  const onTerminalStreams = (req: Extract<CommandRequest, { kind: 'terminal.streams' | 'terminal.sendKeys' | 'terminal.resize' | 'terminal.interrupt' | 'terminal.endInput' | 'terminal.kill' | 'terminal.audit' }>): CommandOutcome | Promise<CommandOutcome> => {
    return relayTerminalCommand(req, runHost, log);
  };
  // The same block's second half (wave 2): the terminal WINDOW's five commands, answered by the registry built above `runCommand`.
  const onWindowOpenTerminal = (req: Extract<CommandRequest, { kind: 'window.openTerminal' | 'window.terminalPayload' | 'window.terminalSession' | 'window.terminalAutoOpen' | 'window.showWorkspace' }>, { senderId }: CommandAt): CommandOutcome | Promise<CommandOutcome> => {
    return terminalWindowCommand(req, senderId);
  };
  return {
    'terminal.streams': onTerminalStreams,
    'terminal.sendKeys': onTerminalStreams,
    'terminal.resize': onTerminalStreams,
    'terminal.interrupt': onTerminalStreams,
    'terminal.endInput': onTerminalStreams,
    'terminal.kill': onTerminalStreams,
    'terminal.audit': onTerminalStreams,
    'window.openTerminal': onWindowOpenTerminal,
    'window.terminalPayload': onWindowOpenTerminal,
    'window.terminalSession': onWindowOpenTerminal,
    'window.terminalAutoOpen': onWindowOpenTerminal,
    'window.showWorkspace': onWindowOpenTerminal,
    'window.openPersona': async (req, { w }) => {
      // REQ-SHELL-072: an unknown agent — here, no followed session for it to belong to — is a silent no-op; the renderer
      // sends the command only for an id its replica holds (the reading in ADR-0048's note).
      if (w.followedSessionId === null) { log(`persona window for ${req.agentId} not opened: no session is followed`); return { ok: true, value: { opened: false } }; }
      const shownAt = Date.now();
      const wasVisible = w.personaWindows.entry(req.persona)?.win.isVisible() ?? false;
      const entry = await w.personaWindows.open(req.persona, req.agentId, req.focusSteer ?? false);
      if (!wasVisible) measurePersonaPaint(req.persona, entry.win, shownAt);
      return { ok: true, value: { opened: true, reused: wasVisible } };
    },
    'window.personaPayload': (_req, { senderId }) => {
      // A3: from the persona window itself, so its owner is found through the registries rather than assumed.
      const owner = ownerOfAuxiliary(senderId);
      const entry = owner?.personaWindows.bySender(senderId);
      if (!owner || !entry) return { ok: false, code: 'window.unknown', headline: t('main.commands.windows.thisWindowIsNotAPersonaWindow') };
      return { ok: true, value: { persona: entry.persona, sessionId: owner.followedSessionId, select: owner.personaWindows.takeSelection(senderId) } };
    },
    'window.modality': (req, { w, senderId }) => {
      // ADR-0048's application modality, second execution (Part W): the main window's palette or keyboard help is open or
      // closed; every persona window of the family stops taking input, or takes it again. Only the main window may say so.
      if (windowFor(senderId) === undefined) return { ok: false, code: 'window.notMain', headline: t('main.commands.windows.onlyTheMainWindowRegistersAnApplication') };
      const n = w.personaWindows.setFamilyModal(req.active);
      log(`application modality ${req.active ? 'on' : 'off'}: ${n} persona window(s) ${req.active ? 'disabled' : 'enabled'} (ADR-0048)`);
      return { ok: true, value: { windows: n } };
    },
  };
}

/**
 * PD-SHELL-003 — commands from the product-drawn main-window frame; R-091's `window.reload` and OQ-475's `window.recovered`,
 * from any window.
 */
export function windowCommands(
  ctx: Pick<CommandContext, 'log' | 'windowFor' | 'reloadWindow'>,
): Pick<CommandHandlers, 'window.state' | 'window.minimize' | 'window.toggleMaximize' | 'window.close' | 'window.reload' | 'window.recovered'> {
  const forMain = (senderId: number, act: () => CommandOutcome): CommandOutcome => (
    ctx.windowFor(senderId) === undefined
      ? { ok: false, code: 'window.notMain', headline: t('main.commands.windows.onlyAMainWindowControlsItsFrame') }
      : act()
  );
  return {
    'window.state': (_req, { w, senderId }) => forMain(senderId, () => ({ ok: true as const, value: { maximized: w.win.isMaximized() } })),
    'window.minimize': (_req, { w, senderId }) => forMain(senderId, () => { w.win.minimize(); return { ok: true as const }; }),
    'window.toggleMaximize': (_req, { w, senderId }) => forMain(senderId, () => {
      const restore = w.win.isMaximized();
      if (restore) w.win.unmaximize(); else w.win.maximize();
      return { ok: true as const, value: { maximized: !restore } };
    }),
    // BrowserWindow.close emits the existing guarded close event; destroy would bypass it.
    'window.close': (_req, { w, senderId }) => forMain(senderId, () => { w.win.close(); return { ok: true as const }; }),
    // R-091 (hardening §3.2 row 4): the render-failure boundary's "Reload this window" — from ANY window of the application,
    // since every window's root is wrapped, and always for the sender itself, never the main window it answers for.
    'window.reload': (_req, { senderId }) => (ctx.reloadWindow(senderId)
      ? { ok: true as const }
      : { ok: false, code: 'window.gone', headline: t('main.commands.windows.thisWindowCanNoLongerBeReloaded') }),
    /*
     * OQ-475 (ruled 2026-11-04; REQ-NOTIFY-003, PD-MONITOR-002): an error React recovered from by drawing the tree again — the
     * window looks as it did and nothing was lost — is ONE `warning` line in main's log and nothing else: no notice (it would
     * ask for attention in the bell, PD-NOTIFY-002), no record in a run's timeline (REQ-NOTIFY-268), so this facet is not even handed
     * the notice store. `warning` is PD-MONITOR-002's level for a degraded, uninterrupted condition, at the default threshold.
     * The text crossed from a renderer, so it passes the one redaction pass (REQ-TOOLS-171) here again; the pass is idempotent.
     */
    'window.recovered': (req, { senderId }) => {
      const detail = redact(req.detail);
      ctx.log(`window ${senderId} recovered from a drawing error; React drew it again and nothing is shown (OQ-475): ${redact(req.error)}${detail === '' ? '' : `\n${detail}`}`, 'warn');
      return { ok: true as const };
    },
  };
}
