import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { Button as DesignButton } from '../design-system/index.js';
import type { HooksSettingsProps } from '../HooksSettings.js';
import type { ConfigSettingsProps } from './ConfigSettings.js';
import type { McpSettingsProps } from './McpSettings.js';
import { SETTINGS_PAGES, type SettingsPageId } from './pages.js';
import { projectInitCard } from './project-init.js';
import type { ProjectInitSettingsProps } from './ProjectSettings.js';
import type { SkillsSettingsProps } from './SkillsSettings.js';

/**
 * PD-CONFIG-012 clause 2: the Setup page. It states three things and holds no setting of its own: what stands between
 * this workspace and a run (or waits on the user), what differs from the built-in defaults, and what the workspace
 * holds. Every line opens the page that holds what it names.
 */
export interface SetupAttention {
  readonly id: string;
  /** `blocks`: a run cannot start. `waits`: something declared cannot work until the user acts. */
  readonly kind: 'blocks' | 'waits';
  readonly title: string;
  readonly detail: string;
  readonly page: SettingsPageId;
  readonly action: string;
}

/** What needs attention, the blocking items first; each from a fact another page already draws. */
export function setupAttention(input: {
  readonly config?: ConfigSettingsProps | undefined;
  readonly mcp?: McpSettingsProps | undefined;
  readonly projectInit?: Pick<ProjectInitSettingsProps, 'state'> | undefined;
  readonly storeHeld: 'missing' | 'corrupt' | null;
  readonly providerSignedIn: boolean | null;
}): readonly SetupAttention[] {
  const out: SetupAttention[] = [];
  const snapshot = input.config?.snapshot ?? null;
  if (snapshot !== null && !snapshot.loadOk) out.push({ id: 'config', kind: 'blocks', title: t('settings.setup.configurationCouldNotBeLoaded'), detail: snapshot.fatal ?? '', page: 'models', action: t('settings.setup.openModels') });
  if (snapshot?.profileError !== undefined) out.push({ id: 'run-profiles', kind: 'blocks', title: t('settings.setup.theRunProfilesCouldNotBe'), detail: t('settings.setup.aRunThatNamesNoneWaits'), page: 'models', action: t('settings.setup.openModels') });
  if (input.providerSignedIn === false) out.push({ id: 'provider', kind: 'blocks', title: t('settings.setup.noModelProviderIsSignedIn'), detail: t('settings.setup.runsCannotStartUntilOneIs'), page: 'models', action: t('settings.setup.addAProvider') });
  if (input.storeHeld === 'missing') out.push({ id: 'store', kind: 'blocks', title: t('settings.setup.theSessionStoreIsNotIn'), detail: t('settings.setup.restoreABackupOrStartA'), page: 'store', action: t('settings.setup.openSessionStore') });
  if (input.storeHeld === 'corrupt') out.push({ id: 'store', kind: 'blocks', title: t('settings.setup.theSessionStoreFailedItsIntegrity'), detail: t('settings.setup.restoreABackupOrSetThe'), page: 'store', action: t('settings.setup.openSessionStore') });
  const search = input.mcp?.listing?.rows.find((row) => row.name === 'web_search') ?? null;
  if (search !== null && search.unresolved.length > 0) out.push({ id: 'web-search', kind: 'waits', title: t('settings.setup.webSearchNeedsAKey'), detail: search.availabilityDetail, page: 'mcp', action: t('settings.setup.setUp') });
  const init = input.projectInit?.state ?? null;
  if (init !== null) {
    // PD-WORKSPACE-013 revision 2: the verdict's own attention, so Setup, the glyph and its description read one function.
    const card = projectInitCard(init.view, init.labels);
    if (card.attention !== null) out.push({ id: 'init', kind: 'waits', title: card.attention, detail: card.headline, page: 'initialization', action: t('common.open') });
  }
  if (snapshot !== null && snapshot.loadOk) {
    const runtimeFallback = snapshot.runtime.permissionModeFallback ?? null;
    const roleFallbacks = snapshot.roles.filter((r) => r.permissionModeFallback !== null);
    const totalFallbacks = (runtimeFallback !== null ? 1 : 0) + roleFallbacks.length;
    if (totalFallbacks > 0) {
      const parts: string[] = [];
      if (runtimeFallback !== null) parts.push(t('settings.setup.runDefault', { runtimeFallback }));
      for (const r of roleFallbacks) parts.push(`${r.role} "${r.permissionModeFallback}"`);
      out.push({
        id: 'permissions-fallback',
        kind: 'waits',
        title: totalFallbacks === 1 ? t('settings.setup.onePermissionModeFellBackTo') : t('settings.setup.permissionModesFellBackToRestricted', { totalFallbacks }),
        detail: t('settings.setup.unrecognisedValueFellBackToRestricted', { parts: parts.join(', ') }),
        page: 'permissions',
        action: t('settings.setup.openPermissions'),
      });
    }
  }
  return out;
}

/** The labels of the runtime keys the pages draw; a key with no label is stated as the file writes it. */
const RUNTIME_LABELS: Readonly<Record<string, readonly [string, SettingsPageId]>> = {
  get max_depth() { return [t('settings.setup.depthCap'), 'delegation'] as const; }, get max_active_children() { return [t('settings.setup.fanOutLimit'), 'delegation'] as const; }, get child_timeout() { return [t('settings.setup.perAgentTimeout'), 'delegation'] as const; },
  get max_iterations() { return [t('settings.setup.iterationCap'), 'runs'] as const; }, get run_start_mode() { return [t('settings.setup.runStartMode'), 'runs'] as const; }, get keep_going() { return [t('settings.setup.keepGoing'), 'runs'] as const; },
  get permission_mode() { return [t('common.permissionMode'), 'permissions'] as const; }, get allow_outside_workspace() { return [t('common.allowOutsideWorkspace'), 'permissions'] as const; },
  get sandbox_mode() { return [t('settings.setup.sandboxMode'), 'permissions'] as const; }, get sandbox_writable_roots() { return [t('settings.setup.writableRoots'), 'permissions'] as const; }, get sandbox_network_access() { return [t('settings.setup.allowNetworkInSandbox'), 'permissions'] as const; },
  get egress_policy() { return [t('settings.setup.egressPolicy'), 'permissions'] as const; }, get egress_allow() { return [t('settings.setup.allowedHosts'), 'permissions'] as const; }, get egress_deny() { return [t('settings.setup.deniedHosts'), 'permissions'] as const; },
  get improvement_collector_enabled() { return [t('settings.setup.improvementLoop'), 'review'] as const; }, get improvement_collector_timeout() { return [t('settings.setup.improvementAnalysisTimeout'), 'review'] as const; },
  get memory_diagnostics_enabled() { return [t('settings.setup.memoryDiagnostics'), 'runs'] as const; },
  get event_retention_per_session() { return [t('common.eventsPerSession'), 'store'] as const; },
  get session_log_level() { return [t('common.sessionLogVerbosity'), 'store'] as const; },
};
const stated = (value: unknown): string => Array.isArray(value) ? `${value.length} ${t('settings.setup.nPluralOneOther', { n: value.length })}` : typeof value === 'boolean' ? (value ? t('settings.setup.on') : t('settings.setup.off')) : String(value);

export interface SetupChange { readonly label: string; readonly value: string; readonly scope: 'workspace' | 'global'; readonly page: SettingsPageId; readonly code: boolean }

/** What a configuration file states in place of a built-in default: slots, roles, runtime and store settings, as the snapshot reports their origin. */
export function changedFromDefaults(snapshot: ConfigSnapshot | null): readonly SetupChange[] {
  if (snapshot === null || !snapshot.loadOk) return [];
  const out: SetupChange[] = [];
  for (const slot of snapshot.slots) {
    if ((slot.origin === 'workspace' || slot.origin === 'global') && slot.value !== null) out.push({ label: slot.slot, value: slot.value, scope: slot.origin, page: 'models', code: true });
  }
  for (const role of snapshot.roles) {
    if ((role.modelOrigin === 'workspace' || role.modelOrigin === 'global') && role.rawModel !== null) out.push({ label: t('settings.setup.model', { role: role.role }), value: role.rawModel, scope: role.modelOrigin, page: 'personas', code: true });
    if ((role.thinkingOrigin === 'workspace' || role.thinkingOrigin === 'global') && role.rawThinking !== null) out.push({ label: t('settings.setup.reasoning', { role: role.role }), value: role.rawThinking, scope: role.thinkingOrigin, page: 'personas', code: true });
    if (role.permissionModeOrigin === 'workspace' || role.permissionModeOrigin === 'global') out.push({ label: t('settings.setup.permissionMode', { role: role.role }), value: role.permissionModeFallback !== null ? `${role.permissionModeFallback} → restricted` : (role.permissionMode ?? 'inherit'), scope: role.permissionModeOrigin, page: 'permissions', code: true });
    if (role.readOnlyOrigin === 'workspace' || role.readOnlyOrigin === 'global') out.push({ label: t('settings.setup.readOnly', { role: role.role }), value: role.readOnly ? 'on' : 'off', scope: role.readOnlyOrigin, page: 'permissions', code: true });
    if (role.canPublishArtifactsOrigin === 'workspace' || role.canPublishArtifactsOrigin === 'global') out.push({ label: t('settings.setup.publishArtifacts', { role: role.role }), value: role.canPublishArtifacts ? 'on' : 'off', scope: role.canPublishArtifactsOrigin, page: 'permissions', code: true });
    if ((role.toolRestrictionsOrigin === 'workspace' || role.toolRestrictionsOrigin === 'global') && role.toolRestrictions !== null) out.push({ label: t('settings.setup.toolRestrictions', { role: role.role }), value: Object.keys(role.toolRestrictions).join(', '), scope: role.toolRestrictionsOrigin, page: 'permissions', code: true });
  }
  for (const scope of ['workspace', 'global'] as const) {
    const raw = snapshot.rawRuntime[scope];
    if (raw === null) continue;
    for (const [key, value] of Object.entries(raw)) {
      if (scope === 'global' && snapshot.rawRuntime.workspace !== null && key in snapshot.rawRuntime.workspace) continue;
      const named = RUNTIME_LABELS[key];
      out.push({ label: named?.[0] ?? key, value: stated(value), scope, page: named?.[1] ?? 'runs', code: named === undefined });
    }
  }
  if (snapshot.storeConfig !== undefined) {
    const storeRows: readonly { readonly key: 'checkpointsEnabled' | 'checkpointsMaxPerSession' | 'checkpointsIncludeUntracked' | 'worktreeStorageSubpath'; readonly label: string }[] = [
      { key: 'checkpointsEnabled', label: t('common.automaticCheckpoints') },
      { key: 'checkpointsMaxPerSession', label: t('common.checkpointsPerSession') },
      { key: 'checkpointsIncludeUntracked', label: t('common.includeUntrackedFiles') },
      { key: 'worktreeStorageSubpath', label: t('common.worktreeStorageFolder') },
    ];
    for (const scope of ['workspace', 'global'] as const) {
      const scopeVals = snapshot.storeConfig[scope];
      for (const { key, label } of storeRows) {
        if (scopeVals[key] === undefined) continue;
        if (scope === 'global' && snapshot.storeConfig.workspace[key] !== undefined) continue;
        const val = scopeVals[key];
        const formatted = key === 'checkpointsEnabled' ? (val === null ? t('settings.setup.isolated') : val ? t('settings.setup.all') : t('common.off')) : stated(val);
        out.push({ label, value: formatted, scope, page: 'store', code: false });
      }
    }
  }
  return out;
}

export interface SetupCount { readonly label: string; readonly value: string; readonly page: SettingsPageId }

/** What the workspace holds, as the pages that list it count it; a count not yet read is left out. */
export function workspaceCounts(input: { readonly config?: ConfigSettingsProps | undefined; readonly mcp?: McpSettingsProps | undefined; readonly skills?: Omit<SkillsSettingsProps, 'workspace'> | undefined; readonly hooks?: HooksSettingsProps | undefined }): readonly SetupCount[] {
  const out: SetupCount[] = [];
  const snapshot = input.config?.snapshot ?? null;
  if (snapshot !== null && snapshot.loadOk) {
    out.push({ label: t('common.personas'), value: String(snapshot.roles.length), page: 'personas' });
    out.push({ label: t('settings.setup.instructionFiles'), value: String(snapshot.instructions.length), page: 'instructions' });
  }
  const skills = input.skills?.state ?? null;
  if (skills !== null) out.push({ label: t('settings.setup.portableSkills'), value: skills.skipped.length === 0 ? String(skills.skills.length) : t('settings.setup.skipped', { n: skills.skills.length, n2: skills.skipped.length }), page: 'instructions' });
  const rows = input.mcp?.listing?.rows ?? null;
  if (rows !== null) out.push({ label: t('settings.setup.toolServers'), value: t('settings.setup.on2', { n: rows.length, n2: rows.filter((r) => r.enabled && !r.overridden).length }), page: 'mcp' });
  return out;
}

export function SetupPage({ attention, changed, counts, onOpen }: { readonly attention: readonly SetupAttention[]; readonly changed: readonly SetupChange[]; readonly counts: readonly SetupCount[]; readonly onOpen: (page: SettingsPageId, label?: string) => void }) {
  const pageLabel = (id: SettingsPageId) => SETTINGS_PAGES.find((p) => p.id === id)!.label;
  return (
    <div className="settings__section setup" data-testid="settings-setup">
      {attention.length === 0
        ? <p className="setup__clear" role="status" data-testid="setup-clear"><Msg id="settings.setup.nothingNeedsAttention" values={{ i: <i className="ph ph-check-circle" aria-hidden="true" /> }} /></p>
        : (
          <ul className="setup__attention" aria-label={t('settings.setup.needsAttention')}>
            {attention.map((item, index) => (
              <li key={item.id} className="setup__item" data-setup-item={item.id} data-kind={item.kind}>
                <i className={`ph ${item.kind === 'blocks' ? 'ph-x-circle' : 'ph-warning'} setup__glyph`} role="img" aria-label={item.kind === 'blocks' ? t('settings.setup.blocksRuns') : t('settings.setup.needsAttention')} title={item.kind === 'blocks' ? t('settings.setup.blocksRuns') : t('settings.setup.needsAttention')} />
                <span className="setup__title" title={item.detail}>{item.title}</span>
                <DesignButton type="button" className={index === 0 && item.kind === 'blocks' ? 'btn btn-primary' : 'btn btn-secondary'} aria-description={item.detail} onClick={() => onOpen(item.page, item.id === 'web-search' ? t('settings.setup.webSearch') : undefined)}>{item.action}</DesignButton>
              </li>
            ))}
          </ul>
        )}
      <div className="setup__columns">
        <section aria-labelledby="setup-changed">
          <h2 className="settings__subtitle" id="setup-changed">{t('settings.setup.changed')}</h2>
          {changed.length === 0
            ? <p className="text-tertiary setup__none" data-testid="setup-unchanged">{t('settings.setup.everythingIsAtItsBuiltIn')}</p>
            : (
              <ul className="setup__list">
                {changed.map((c) => (
                  <li key={`${c.scope}:${c.label}`}>
                    <DesignButton type="button" className="setup__line" aria-description={t('settings.setup.setInTheConfigurationOpens', { scope: c.scope, pageLabel: pageLabel(c.page) })} onClick={() => onOpen(c.page, c.label)}>
                      <span className={c.code ? 'mono' : undefined}>{c.label}</span>
                      <span className="setup__value"><span className="mono">{c.value}</span><i className={`ph ${c.scope === 'workspace' ? 'ph-folder' : 'ph-user'}`} role="img" aria-label={c.scope === 'workspace' ? t('settings.setup.setForThisWorkspace') : t('settings.setup.setInYourGlobalConfiguration')} title={c.scope === 'workspace' ? t('settings.setup.setForThisWorkspace') : t('settings.setup.setInYourGlobalConfiguration')} /></span>
                    </DesignButton>
                  </li>
                ))}
              </ul>
            )}
        </section>
        <section aria-labelledby="setup-workspace">
          <h2 className="settings__subtitle" id="setup-workspace">{t('common.workspace')}</h2>
          <ul className="setup__list">
            {counts.map((c) => (
              <li key={c.label}>
                <DesignButton type="button" className="setup__line" aria-description={t('settings.setup.opens', { pageLabel: pageLabel(c.page) })} onClick={() => onOpen(c.page, c.label)}>
                  <span>{c.label}</span><span className="setup__value mono">{c.value}<i className="ph ph-caret-right" aria-hidden="true" /></span>
                </DesignButton>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
