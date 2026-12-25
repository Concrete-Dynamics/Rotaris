import { t } from '@rotaris/i18n';
import type { BrowserWindow } from 'electron';
import { CHANNEL, CONTRACT_SCHEMA_VERSION, type CommandOutcome, type CommandRequest, type ConfigSnapshot } from '@rotaris/contracts';
import { canonicalPath, samePath } from '@rotaris/platform';
import { millis } from '@rotaris/kernel';
import { announceConfig, configFamily, type ConfigFamilyView } from '../config-broadcast.js';
import { isEmptyLiveState, type LiveStateArbiter } from '../live-state.js';
import { refusal, type CommandAt, type CommandContext, type CommandHandlers } from './context.js';

/**
 * `config:changed` for one workspace's reloaded snapshot, to each main window and its family (`configFamily`: its persona and
 * terminal windows) as its own workspace reads (`announceConfig`): the holders of `root` take `snapshot`, every other family
 * its own workspace's snapshot read again from its service.
 */
export function configAnnouncer(
  mainWindows: { ordered(): readonly (ConfigFamilyView<BrowserWindow> & { readonly workspace: string })[] },
  services: CommandContext['services'],
  configFatal?: CommandContext['configFatal'],
): (root: string, snapshot: ConfigSnapshot) => Promise<void> {
  // OQ-279: every load this announcement makes or carries is a load of that workspace — a clean one clears its fatal-load
  // notice, a fatal one raises it (once per load generation).
  const observe = (root: string, snapshot: ConfigSnapshot): void => { if (configFatal) void configFatal.observe(root, snapshot); };
  const readOwn = async (workspace: string): Promise<ConfigSnapshot | null> => {
    const own = canonicalPath(workspace);
    const svc = services.get(own);
    if (!svc) return null;
    const r = await svc.link.request({ kind: 'config.read', workspaceRoot: own }, millis(10_000));
    if (r.kind !== 'config.snapshot') return null;
    observe(own, r.snapshot);
    return r.snapshot;
  };
  return (root, snapshot) => { observe(canonicalPath(root), snapshot); return announceConfig(root, snapshot, mainWindows.ordered().map((m) => ({
    workspace: m.workspace,
    send: (s) => { for (const win of configFamily(m)) if (!win.isDestroyed()) win.webContents.send(CHANNEL.configChanged, { v: CONTRACT_SCHEMA_VERSION, snapshot: s }); },
  })), { samePath, readOwn }); };
}

/**
 * CONFIGURATION — the layered read, one field written, and the live state a running session is subject to
 * (ADR-0036/0037, REQ-CONFIG-*). The file is the workspace service's; main asks for the resolved view and
 * never parses YAML of its own.
 */
export function configCommands(
  ctx: Pick<CommandContext, 'configFatal' | 'log' | 'mainWindows' | 'raiseNotice' | 'services' | 'runHost'> & { readonly liveState: LiveStateArbiter },
): Pick<CommandHandlers, 'config.read' | 'config.preview' | 'repository.read' | 'config.save' | 'config.setField' | 'config.liveState' | 'config.undoAgentChange'> {
  const { configFatal, log, liveState, mainWindows, raiseNotice, services, runHost } = ctx;
  const announce = configAnnouncer(mainWindows, services, configFatal);
  const onConfigSave = async (req: Extract<CommandRequest, { kind: 'config.save' | 'config.setField' }>, { w }: CommandAt): Promise<CommandOutcome> => {
    // ADR-0037 Tier A: the service writes and loads again; every window repopulates from the reloaded snapshot (decision 4 of the plan for REQ-CONFIG-423)
    // — its own workspace's: the holders of this one take it, every other window its own read again (`announceConfig`).
    if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.config.openAWorkspaceBeforeChangingIts') };
    const svc = services.get(canonicalPath(w.workspace));
    if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
    const root = canonicalPath(w.workspace);
    const workspaceId = w.workspaceId;
    const runtimePatch = req.kind === 'config.save' ? req.save.runtime : req.patch['runtime'];
    const explicitCollectorEnable = runtimePatch !== null && typeof runtimePatch === 'object'
      && (runtimePatch as Record<string, unknown>)['improvement_collector_enabled'] === true;
    if (explicitCollectorEnable) {
      const current = await svc.link.request({ kind: 'config.read', workspaceRoot: root }, millis(10_000));
      if (current.kind === 'config.snapshot') {
        const slots = new Map<string, string | null>(current.snapshot.slots.map((slot) => [slot.slot, slot.value]));
        // PD-CONFIG-020 clause 3: a null slot removes the workspace override, leaving what the layers beneath give it.
        const afterRemoval = (slot: string): string | null => current.snapshot.slots.find((s) => s.slot === slot)?.afterRemoval?.value ?? null;
        if (req.kind === 'config.save') for (const [slot, value] of Object.entries(req.save.slots ?? {})) slots.set(slot, value === null ? afterRemoval(slot) : value);
        if (!slots.get('improvement_collector_model') && !slots.get('medium_model')) {
          return { ok: false, code: 'config.improvement-model', headline: t('main.commands.config.mediumModelMustBeConfiguredTo') };
        }
      }
    }
    const r = await svc.link.request(req.kind === 'config.save' ? { kind: 'config.save', workspaceRoot: root, save: req.save } : { kind: 'config.setField', workspaceRoot: root, ...(req.scope ? { scope: req.scope } : {}), patch: req.patch }, millis(30_000));
    if (r.kind !== 'config.snapshot') { if (r.kind === 'refused') raiseNotice('error', r.headline, r.detail); return refusal(r, t('main.commands.config.theConfigurationCouldNotBeWritten')); }
    void announce(root, r.snapshot);
    log(`configuration ${req.kind === 'config.save' ? 'saved' : 'field written'} for ${root}`);
    /*
     * PD-CONFIG-006: a written `mcp_servers` field changes what the run host's cached resolution of this workspace
     * holds (`configure` at every run start), and the MCP category's listing reads that cache. The run host is asked
     * to drop it and read the file again — main drives, the run host never writes. A refusal to reload leaves no
     * stale entry behind (the cache was dropped first), so the write itself is still a success and is reported as one;
     * the next `mcp.list` answers from a fresh read either way.
     */
    const mcpTouched = req.kind === 'config.setField' ? req.patch['mcp_servers'] : undefined;
    if (mcpTouched !== undefined && mcpTouched !== null && typeof mcpTouched === 'object' && !Array.isArray(mcpTouched)) {
      const reload = await runHost.request({ kind: 'mcp.reload', workspaceId }, millis(30_000));
      if (reload.kind !== 'ack') log(`the run host could not reload ${root} after a tool-server write: ${reload.kind === 'refused' ? `${reload.headline}${reload.detail === undefined ? '' : ` — ${reload.detail}`}` : reload.kind}`, 'warn');
    }
    return { ok: true, value: r.snapshot };
  };
  return {
    'config.read': async (_req, { w, awaitWorkspace }) => {
      // Part Q's first execution: the renderer asks for the configuration as it mounts, before the argv workspace has opened; without
      // this wait the answer was `workspace.none`, the run header's model list stayed empty (REQ-MONITOR-144) and the wait header
      // had no "Change model" to offer. `repository.read` already waited; this read did not.
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.config.openAWorkspaceBeforeReadingIts') };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      const r = await svc.link.request({ kind: 'config.read', workspaceRoot: canonicalPath(w.workspace) }, millis(10_000));
      return r.kind === 'config.snapshot' ? { ok: true, value: r.snapshot } : refusal(r, t('main.commands.config.theConfigurationCouldNotBeRead'));
    },
    /*
     * PD-CONFIG-021 clause 2: answered by the run host and not the workspace service, since it is the process a start resolves
     * its configuration in: the settings screen's live values and a session's held profile are there and nowhere else.
     */
    'config.preview': async (req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.config.openAWorkspaceBeforeReadingIts') };
      const r = await runHost.request({
        kind: 'config.preview', workspaceId: w.workspaceId, ...(req.sessionId === undefined ? {} : { sessionId: req.sessionId }),
        ...(req.profileName === undefined ? {} : { profileName: req.profileName }), ...(req.runOverrides === undefined ? {} : { runOverrides: req.runOverrides }),
      }, millis(10_000));
      if (r.kind === 'config.snapshot') return { ok: true, value: r.snapshot };
      // The reason alone, since the composer and the status strip draw it as it stands and a strip shows no more than its beginning.
      return r.kind === 'refused' && r.detail !== undefined ? { ok: false, code: r.code, headline: r.headline, detail: r.detail } : refusal(r, t('main.commands.config.theRunProfileCouldNotBe'));
    },
    'repository.read': async (_req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.config.openAWorkspaceBeforeReadingIts2') };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      // REQ-GIT-102: five reads at 15 s each is the bound; the request waits for all of them.
      const r = await svc.link.request({ kind: 'repository.read', workspaceRoot: canonicalPath(w.workspace) }, millis(80_000));
      if (r.kind !== 'repository.state') return refusal(r, t('main.commands.config.theRepositoryCouldNotBeRead'));
      // PD-MONITOR-002, live-run finding a71-9: the read's line is the workspace service's, which performed it; main relays
      // the answer and does not write the same fact a second time.
      return { ok: true, value: r.state };
    },
    /*
     * PD-CONFIG-014 revision 3 (clause 7): the transcript row's Undo. The same write the `configure` tool makes
     * (`config.agentWrite`, the workspace service the one writer, the load after it), with the compare-and-set that keeps a
     * stale row from undoing a later change; the reloaded snapshot is announced as any configuration write is.
     */
    'config.undoAgentChange': async (req, { w }) => {
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.config.openAWorkspaceBeforeChangingIts') };
      const root = canonicalPath(w.workspace);
      const svc = services.get(root);
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      const r = await svc.link.request({ kind: 'config.agentWrite', workspaceRoot: root, scope: req.scope, key: req.setting, ...(req.stated ? { value: req.before ?? null } : {}), expect: { value: req.after } }, millis(30_000));
      if (r.kind !== 'config.agentWritten') {
        if (r.kind === 'refused' && r.code === 'config.changed') return { ok: false, code: 'config.changed', headline: t('main.commands.config.notUndoneWasChangedSince', { setting: req.setting, detail: (r.detail ?? '').replace(/^.*?: /, '') }) };
        return refusal(r, t('main.commands.config.notUndoneCouldNotBeWritten', { setting: req.setting }));
      }
      void announce(root, r.snapshot);
      log(`configuration key ${req.setting} undone for ${root} (an agent's change, put back by the user)`);
      return { ok: true };
    },
    'config.save': onConfigSave,
    'config.setField': onConfigSave,
    'config.liveState': async (req, { w }) => {
      /*
       * ADR-0037 Tier B: what the Settings screen changed reaches the run host ahead of the next run start of the workspace
       * THIS window holds (PD-CONFIG-022: named here, since a renderer may not name one), and an EMPTY state is the screen
       * LETTING GO. Which window owns a workspace's live state is decided in
       * `live-state.ts`, at this the one place every window's write passes (REQ-SHELL-020: with two main windows a
       * withdrawal that simply forwarded the empty state would clear a screen still open in the other); a guard on
       * the renderer side is one the renderer cannot apply, since it cannot see the other windows.
       */
      if (isEmptyLiveState(req.state) || !w.workspaceId || w.workspace === '(no workspace)') { liveState.release(w.wcId); return { ok: true }; }
      liveState.publish(w.wcId, canonicalPath(w.workspace), req.state);
      return { ok: true };
    },
  };
}
