import { languagesOffered, resolveLanguage, setLanguage, t } from '@rotaris/i18n';
import { BrowserWindow, Notification, app, nativeTheme, shell } from 'electron';
import { CHANNEL, CONTRACT_SCHEMA_VERSION, type DisplayPreferenceKey } from '@rotaris/contracts';
import { buildIdentifier, thirdPartyLicensesPath } from '../about.js';
import { productVersion } from '../version.js';
import { scopeFiles } from '@rotaris/config';
import { composerDraftKey, PANE_LAYOUT_PANES, PANE_LAYOUT_VIEWS, paneLayoutKeys, type PaneLayoutView } from '@rotaris/platform';
import { homedir } from 'node:os';
import { millis, redact } from '@rotaris/kernel';
import { openFile } from '../open-folder.js';
import { type CommandContext, type CommandHandlers } from './context.js';

/** REQ-SHELL-069: the view a pane layout's registered state key names, or null for any other preference key. */
function paneLayoutViewOf(key: string): PaneLayoutView | null {
  return PANE_LAYOUT_VIEWS.find((view) => paneLayoutKeys(view).state === key) ?? null;
}

/**
 * THE SHELL — the facts a window asks for when it paints, the links it may open, the theme, the remembered
 * preferences, the composer draft and the notices (REQ-SHELL-*, REQ-CHAT-076). The scheme check on an
 * external link lives here and nowhere else: transcript text is model-authored, so only http and https open.
 */
/**
 * Channel 14 — REQ-CHAT-167 ("global to the transcript — changing it changes every reasoning row at once") and
 * REQ-CONFIG-403 (each Display toggle wired to the stored preference and "a live re-render notification"), with PD-CONFIG-004,
 * which extends both and puts the third switch (`display/showReasoning`) under that same live re-render: a transcript
 * display preference main has just stored is announced to EVERY live window, the way `theme.set` announces the theme, so
 * a persona window or a second main window already open redraws its rows under the new value rather than the one it
 * booted with. The window that wrote it receives it too and folds the same value it already holds. Until 2026-10-14 the
 * value reached only the writer's own store
 * (`docs/archive/defects/an-open-persona-window-keeps-the-display-preferences-it-booted-with.md`).
 */
export function announceDisplayPreference(key: DisplayPreferenceKey, value: boolean, windows: readonly BrowserWindow[] = BrowserWindow.getAllWindows()): number {
  let sent = 0;
  for (const window of windows) {
    if (window.isDestroyed()) continue;
    // A window whose frame is gone is shed, never thrown on (the channel invariant in the seams view).
    try { window.webContents.send(CHANNEL.displayChanged, { v: CONTRACT_SCHEMA_VERSION, preference: key, value }); sent += 1; } catch { /* a disposed frame */ }
  }
  return sent;
}

/** PD-SHELL-024: the language of main's notices, native dialogs and window titles. A notice already raised keeps its words. */
export function adoptLanguage(stored: string | undefined): void {
  setLanguage(resolveLanguage(stored, app.getPreferredSystemLanguages(), languagesOffered(__ROTARIS_SEAMS__)));
}

export function shellCommands(
  ctx: Pick<CommandContext, 'capturing' | 'clocks' | 'currentTheme' | 'initialization' | 'log' | 'mainWindows' | 'noticeWindows' | 'notices' | 'preferences' | 'processes' | 'requirementsPreferenceKey' | 'runHost' | 'services' | 'setTheme' | 'themeBackground' | 'updater' | 'userDirs'>,
): Pick<CommandHandlers, 'shell.hello' | 'shell.openExternal' | 'shell.openThirdPartyLicenses' | 'shell.openConfigFile' | 'theme.get' | 'theme.set' | 'prefs.get' | 'prefs.set' | 'composer.readDraft' | 'composer.writeDraft' | 'notice.close' | 'notice.list' | 'notice.openProject' | 'notice.read' | 'notice.remove' | 'notice.report'> {
  const { capturing, clocks, currentTheme, initialization, log, mainWindows, noticeWindows, notices, preferences, processes, requirementsPreferenceKey, runHost, services, setTheme, themeBackground, updater, userDirs } = ctx;
  return {
    'shell.hello': async (_req, { w }) => {
      const cb = w.workspaceId
        ? await runHost.request({ kind: 'circuit_breaker.status', workspaceId: w.workspaceId }, millis(5_000))
        : { kind: 'circuit_breaker.status' as const, enabled: process.env['ROTARIS_CIRCUIT_BREAKER'] !== 'off' };
      // REQ-SHELL-140 (Part AG): the About page's product card reads its four local facts from here; it makes no
      // request of its own and none of these leaves the machine (REQ-SHELL-139, REQ-CONFIG-398). The version is the
      // application manifest's, never Electron's (REQ-STARTUP-007, REQ-STARTUP-158; `version.ts`).
      return { ok: true, value: {
        version: productVersion(), workspace: w.workspace, processes: [...processes, ...services.keys()].map((p) => `svc:${p}`),
        circuitBreakerArmed: cb.kind === 'circuit_breaker.status' && cb.enabled,
        // REQ-SHELL-041: the strip follows the saved `circuit_breaker.enabled` from the configuration snapshot after this
        // boot answer; the host override is the one input the snapshot does not carry, so it travels here.
        circuitBreakerHostOff: process.env['ROTARIS_CIRCUIT_BREAKER'] === 'off',
        build: buildIdentifier(), standalone: app.isPackaged, thirdPartyLicenses: thirdPartyLicensesPath() !== null,
        // Stage B — REQ-WORKSPACE-149 rule 1: home collapsing is a DISPLAY rule, so the renderer needs to know
        // where home is. It cannot ask the platform itself (no `node:os` in a sandboxed renderer, ADR-0051), and
        // the collapse must never reach the tooltip, the accessible description or anything handed to the host,
        // which is why what travels is home itself rather than an already-collapsed label.
        home: homedir(),
        // PD-WORKSPACE-011: the window stands on the general workspace, so the chrome names that and not a folder.
        general: mainWindows.isGeneral(w.workspace),
        // PD-NOTIFY-004 clause 5: the switch in Settings › Appearance says so where the system shows none.
        desktopNotifications: Notification.isSupported(),
      } };
    },
    /**
     * Part AA — REQ-CHAT-076: an `http(s)` link in transcript text opens in the SYSTEM BROWSER, the opening is
     * acknowledged and a failure is reported rather than passing silently. The renderer is sandboxed and never
     * navigates (ADR-0051); main is the only process that hands a URL to the platform.
     *
     * **The scheme is checked here and nowhere else.** Transcript text is model-authored, so a `file:`,
     * `javascript:` or shell-registered scheme reaching `shell.openExternal` would run at the reader's expense
     * on their machine. Only `http:` and `https:` are opened; everything else, and anything that is not a URL
     * at all, is refused with the target named.
     */
    'shell.openExternal': async (req) => {
      let parsed: URL;
      try { parsed = new URL(req.url); }
      catch { return { ok: false, code: 'link.unreadable', headline: t('main.commands.shell.thatLinkCouldNotBeOpened'), detail: t('main.commands.shell.isNotAWebAddress', { url: req.url }) }; }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, code: 'link.scheme', headline: t('main.commands.shell.thatLinkCouldNotBeOpened'), detail: t('main.commands.shell.onlyHttpAndHttpsLinksOpen', { protocol: parsed.protocol.replace(':', '') }) };
      }
      // Verification seam (only with ROTARIS_CAPTURE_PNG): `record` opens nothing and reports success, `fail`
      // reports the platform refusal, so both halves of the requirement are exercised without launching a browser.
      const scripted = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_OPEN_EXTERNAL'] : undefined;
      if (scripted === 'fail') { log(`capture: open-external REFUSED ${parsed.href}`); return { ok: false, code: 'link.failed', headline: t('main.commands.shell.thatLinkCouldNotBeOpened'), detail: 'The system browser refused to open it (scripted).' }; }
      if (scripted === 'record') { log(`capture: open-external ${parsed.href}`); return { ok: true, value: { url: parsed.href } }; }
      try { await shell.openExternal(parsed.href); }
      catch (cause) { return { ok: false, code: 'link.failed', headline: t('main.commands.shell.thatLinkCouldNotBeOpened'), detail: cause instanceof Error ? cause.message : String(cause) }; }
      log(`opened externally: ${parsed.href}`);
      return { ok: true, value: { url: parsed.href } };
    },
    /**
     * Part AG — REQ-SHELL-142: the third-party licence bundle opens as a **local** file, so it takes its own
     * command rather than the scheme-guarded external opener beside it. Main resolves the path; the renderer
     * never names one. With no bundle the refusal is the ordinary case for this build, not an error.
     */
    'shell.openThirdPartyLicenses': async () => {
      const path = thirdPartyLicensesPath();
      if (path === null) return { ok: false, code: 'licenses.absent', headline: t('main.commands.shell.noThirdPartyLicenseBundle'), detail: t('main.commands.shell.thisBuildDoesNotCarryA') };
      const scripted = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_OPEN_EXTERNAL'] : undefined;
      if (scripted === 'fail') { log(`capture: open-licenses REFUSED ${path}`); return { ok: false, code: 'licenses.failed', headline: t('main.commands.shell.theLicenseBundleCouldNotBe'), detail: 'The system refused to open it (scripted).' }; }
      if (scripted === 'record') { log(`capture: open-licenses ${path}`); return { ok: true, value: { path } }; }
      // REQ-SHELL-142's failed open includes an opener that never answers: bounded, as the strip's open-folder is.
      const opened = await openFile(path, (p) => shell.openPath(p), clocks.timers);
      if (!opened.ok) return { ok: false, code: 'licenses.failed', headline: t('main.commands.shell.theLicenseBundleCouldNotBe'), detail: opened.reason };
      log(`opened licenses: ${path}`);
      return { ok: true, value: { path } };
    },
    /**
     * REQ-CONFIG-437 with REQ-CONFIG-350/464 (B2, 2026-11-09): the guided `web_search` card's `Open the file`. The
     * renderer names no path and carries no field — main resolves the asking window's own workspace configuration
     * file (`<workspace>/.rotaris/agents.yaml`, the exact path the MCP listing answers as `configFile`) and hands it
     * to the platform opener, bounded exactly as the licence bundle's open is. Opening a file for reading authors
     * nothing (REQ-CONFIG-464); the file's own edit stays the user's.
     */
    'shell.openConfigFile': async (_req, { w }) => {
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.shell.openAWorkspaceBeforeOpeningIts') };
      const path = scopeFiles(userDirs.config, w.workspace).workspace.agents;
      const scripted = __ROTARIS_SEAMS__ && capturing ? process.env['ROTARIS_CAPTURE_OPEN_EXTERNAL'] : undefined;
      if (scripted === 'fail') { log(`capture: open-config REFUSED ${path}`); return { ok: false, code: 'config.open-failed', headline: t('main.commands.shell.theConfigurationFileCouldNotBe'), detail: `${path} — the system refused to open it (scripted).` }; }
      if (scripted === 'record') { log(`capture: open-config ${path}`); return { ok: true, value: { path } }; }
      const opened = await openFile(path, (p) => shell.openPath(p), clocks.timers);
      if (!opened.ok) { log(`the configuration file could not be opened: ${path} — ${opened.reason}`); return { ok: false, code: 'config.open-failed', headline: t('main.commands.shell.theConfigurationFileCouldNotBe'), detail: `${path} — ${opened.reason}` }; }
      log(`opened the configuration file: ${path}`);
      return { ok: true, value: { path } };
    },
    'theme.get': () => {
      return { ok: true, value: { name: currentTheme().name } };
    },
    'theme.set': (req) => {
      // The theme is main's, not this module's: `setTheme` replaces the one main holds and hands it back, so the
      // capture host and the next window built read the same theme this command has just applied.
      const theme = setTheme(req.name);
      preferences.writeThemeSync(theme.name);
      nativeTheme.themeSource = theme.dark ? 'dark' : 'light';
      const background = themeBackground();
      for (const window of BrowserWindow.getAllWindows()) {
        if (window.isDestroyed()) continue;
        window.setBackgroundColor(background);
        window.webContents.send(CHANNEL.themeChanged, { v: CONTRACT_SCHEMA_VERSION, name: theme.name });
      }
      log(`theme applied ${theme.name} to every live window`);
      return { ok: true, value: { name: theme.name } };
    },
    'prefs.get': (req) => {
      // REQ-SHELL-069: a pane layout is read whole from the table's three keys, its view named by its state key, against
      // THAT view's current pane count (`PANE_LAYOUT_PANES`), not one figure for every view.
      const layoutView = paneLayoutViewOf(req.key);
      if (layoutView !== null) return { ok: true, value: { value: preferences.readLayout(layoutView, PANE_LAYOUT_PANES[layoutView]) } };
      return { ok: true, value: { value: preferences.read(requirementsPreferenceKey(req.key)) } };
    },
    'prefs.set': async (req) => {
      const layoutView = paneLayoutViewOf(req.key);
      if (layoutView !== null) {
        if (typeof req.value !== 'object') return { ok: false, code: 'preference.type', headline: 'A pane layout requires a layout record' };
        await preferences.writeLayout(layoutView, req.value);
      } else if (req.key === 'ui/reduced_motion' || req.key === 'appearance/themeChosen') {
        if (typeof req.value !== 'boolean') return { ok: false, code: 'preference.type', headline: 'Reduce motion requires a boolean value' };
        await preferences.write(req.key, req.value);
      } else if (req.key === 'interface/agentPopout' || req.key === 'interface/terminalPopout' || req.key === 'interface/worktreeCleanupPrompt' || req.key === 'notifications/desktop' || req.key === 'display/showReasoning' || req.key === 'display/autoCollapseTools') {
        // Part AA: REQ-CHAT-167's `display/showReasoning` and REQ-CHAT-067's `display/autoCollapseTools`, both booleans and both off by default.
        // PD-SHELL-021: the Interface toggles of REQ-CONFIG-400 reached from Settings › Appearance — the agent pop-out
        // (REQ-SHELL-073), the terminal auto-open (REQ-SHELL-109; the same ONE key the terminal window's own control writes
        // through `window.terminalAutoOpen`, REQ-CONFIG-405) and the post-merge worktree prompt (REQ-GIT-135/153, default on).
        if (typeof req.value !== 'boolean') return { ok: false, code: 'preference.type', headline: 'This display preference requires a boolean value' };
        await preferences.write(req.key, req.value);
        // The three `display/` keys ride REQ-CHAT-167's announcement so every open window follows a change made in one of
        // them; the `interface/` toggles are read where they act (a persona window's pop-out, main's frame observer), so
        // none of them is announced and `displayPreferencePatch` keeps refusing a payload that names one.
        if (req.key === 'display/showReasoning' || req.key === 'display/autoCollapseTools') announceDisplayPreference(req.key, req.value);
      } else if (req.key === 'display/groupToolCalls') {
        // REQ-CHAT-067 (Part Z): the tool-grouping switch, default on.
        if (typeof req.value !== 'boolean') return { ok: false, code: 'preference.type', headline: 'Tool grouping requires a boolean value' };
        await preferences.write(req.key, req.value);
        announceDisplayPreference(req.key, req.value);
      } else if (req.key === 'interface/language') {
        // PD-SHELL-024: per user, like the theme, and announced to every window, main's own notices and dialogs included.
        if (typeof req.value !== 'string' || !/^[A-Za-z][A-Za-z0-9-]{1,34}$/.test(req.value)) return { ok: false, code: 'preference.type', headline: 'The language requires a language tag' };
        await preferences.write(req.key, req.value);
        adoptLanguage(req.value);
        for (const window of BrowserWindow.getAllWindows()) {
          if (window.isDestroyed()) continue;
          try { window.webContents.send(CHANNEL.languageChanged, { v: CONTRACT_SCHEMA_VERSION, language: req.value }); } catch { /* a disposed frame */ }
        }
        // The setup tasks' names are main's words and stand in every window's state.
        await initialization.republish().catch((cause: unknown) => { log(`the initialization state was not announced again after the language changed: ${String(cause)}`, 'warn'); });
      } else {
        if (typeof req.value !== 'string') return { ok: false, code: 'preference.type', headline: 'The Settings category requires a string value' };
        await preferences.write(requirementsPreferenceKey(req.key), req.value);
      }
      return { ok: true };
    },
    /**
     * REQ-CHAT-015 / REQ-SHELL-159 (Part AB): the per-workspace composer draft. Main resolves the key from the
     * workspace IT has open — the renderer names none — so a draft can only ever be read or written against the
     * workspace whose window asked, and the isolation REQ-CHAT-015 requires is a property of this seam rather
     * than of the caller. With no workspace open there is no draft: the read answers the empty default and the
     * write is a silent no-op, which is the state a window is in before its first workspace opens.
     */
    'composer.readDraft': (_req, { w }) => {
      if (w.workspace === '(no workspace)') return { ok: true, value: { text: '' } };
      return { ok: true, value: { text: preferences.read(composerDraftKey(w.workspace)) } };
    },
    'composer.writeDraft': async (req, { w }) => {
      if (w.workspace === '(no workspace)') return { ok: true };
      await preferences.write(composerDraftKey(w.workspace), req.text);
      return { ok: true };
    },
    /** PD-NOTIFY-002 clause 9: entries removed one by one or by "Clear all". */
    'notice.remove': async (req) => {
      // REQ-STARTUP-116/117: removing the update offer FIRST records the offered version as waved off; the updater knows which
      // entry is its own, and records nothing for any other.
      for (const id of req.noticeIds) await updater.noticeDismissed(id);
      await notices.remove(req.noticeIds);
      return { ok: true };
    },
    /** Clause 8: a panel closed over these entries. */
    'notice.read': async (req) => { await notices.read(req.noticeIds); return { ok: true }; },
    /** Clause 7: the user closed the entry's acknowledgement. It records no version (PD-SHELL-005 revision 4). */
    'notice.close': async (req) => { await notices.close(req.noticeId); return { ok: true }; },
    /** Clause 5: open the project of a notice announced where no window held it. The window names the entry, never a folder. */
    'notice.openProject': async (req) => {
      const project = notices.entry(req.noticeId)?.project ?? null;
      if (project === null) return { ok: false, code: 'notice.gone', headline: t('main.commands.shell.thisNotificationIsNoLongerListed') };
      const reached = await mainWindows.reach(project);
      if (!reached.ok) return reached.outcome;
      log(`notice #${req.noticeId}: ${reached.added ? 'added' : 'surfaced'} window ${reached.window.wcId} for ${project} (PD-NOTIFY-002)`);
      return { ok: true, value: { window: reached.window.wcId, added: reached.added } };
    },
    // Part AO — `notice.report`: a renderer surface raising a persistent notice through the ONE store (ADR-0049 decision B's
    // missing entry for a renderer, defect fifty-seven); the record of REQ-NOTIFY-268 and the scoping of REQ-NOTIFY-028 apply
    // as to every other publication. And `prompts.roots.read`: REQ-CHAT-160's three roots, read by the workspace service.
    /**
     * PD-NOTIFY-002: the entries the asking main window's bell lists, once the store's chain has applied every publication
     * accepted before the question. The window listens from here on, so what no window could announce is announced now.
     */
    'notice.list': async (_req, { senderId }) => {
      await notices.settled();
      const opened = noticeWindows.open(senderId, notices.entries());
      if (opened === null) return { ok: false, code: 'window.notMain', headline: t('main.commands.shell.onlyAMainWindowHasABell') };
      void notices.windowReady(opened.holds);
      return { ok: true, value: opened.list };
    },
    /*
     * R-091 (hardening §3.2 row 4): a renderer's own failure — a component that threw while drawing, which its root's error
     * options report (`renderer/render-failure.ts`) — arrives here at `error`. The line is written at the notice's own level
     * (`error`, `warning` → `warn`, anything else `info`), with the detail for a warning or an error, so a renderer's failure is
     * ONE `error` line in main's log carrying its stack, beside the notice. The text crossed from a renderer, so it passes the
     * one redaction pass (REQ-TOOLS-171) here too before it is stored or written; the pass is idempotent.
     */
    'notice.report': async (req) => {
      const message = req.message === undefined ? undefined : redact(req.message);
      const detail = req.detail === undefined ? undefined : redact(req.detail);
      const title = redact(req.title);
      const r = await notices.report({ severity: req.severity, title, ...(message === undefined ? {} : { message }), ...(detail === undefined ? {} : { detail }), persistent: req.persistent, ...(req.sessionId === undefined ? {} : { sessionId: req.sessionId }) });
      const level = req.severity === 'error' ? 'error' : req.severity === 'warning' ? 'warn' : 'info';
      log(`notice from the renderer: ${req.severity} "${title}" → #${r.id}${level !== 'info' && detail !== undefined && detail !== '' ? `
${detail}` : ''}`, level);
      return { ok: true, value: { id: r.id } };
    },
  };
}
