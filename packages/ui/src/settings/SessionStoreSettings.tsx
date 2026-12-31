import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { useState, type ReactNode } from 'react';
import {
  SESSION_LOG_LEVEL_NAMES,
  STORE_CONFIG_DEFAULT,
  worktreeSubpathProblem,
  type StoreConfigResolved,
  type StoreStatus,
} from '@rotaris/contracts';
import {
  Button as DesignButton,
  Input as DesignInput,
  MeterBar,
  SegmentedControl,
  Select as DesignSelect,
  StatusDot,
  Table as DesignTable,
  ToggleSwitch,
  type ValueOrigin,
} from '../design-system/index.js';
import type { ConfigSettingsProps } from './ConfigSettings.js';
import {
  storeEffectiveState,
  storeFieldUpdate,
  storePendingDiffs,
  storeResetScopeFields,
  type StoreRuleKey,
} from './config-state.js';
import { Hint, Origin, SettingsTitle } from './page.js';

/**
 * PD-SESSION-006 (R-149): Settings › Session store — the Rules Ledger (03-rules-ledger).
 *
 * One dense aligned ledger with edit-scope switch (Workspace | Global), row filters (All, Changed, Read-only),
 * Reset to defaults, three ruled groups (Checkpoints, Retention and logs, Store actions and bindings), observed
 * store telemetry beside each rule, silent built-in defaults with origin marks for overrides/locks, and a bottom
 * pending-changes summary strip before Save.
 */
export interface SessionStoreDiscoverySummary {
  readonly signedIn: number;
  readonly models: number;
  readonly assignedSlots: number;
  readonly totalSlots: number;
}

export interface SessionStoreSettingsProps {
  readonly workspace: string | null;
  readonly config?: ConfigSettingsProps | undefined;
  readonly storeStatus?: StoreStatus | null | undefined;
  readonly discoverySummary?: SessionStoreDiscoverySummary | null | undefined;
  readonly storeHeld: 'missing' | 'corrupt' | null;
  readonly runActive: boolean;
  readonly busyAction: 'backup' | 'restore' | 'establish' | null;
  readonly message: string | null;
  readonly onBackup: () => void;
  readonly onRestore: () => void;
  readonly onEstablishStore?: (() => void) | undefined;
}

type LedgerScope = 'workspace' | 'global';
type LedgerFilter = 'all' | 'changed' | 'readonly';

const CHECKPOINTS_MODE_OPTIONS = [
  { value: 'isolated', get label() { return t('settings.sessionStoreSettings.isolated'); } },
  { value: 'all', get label() { return t('settings.sessionStoreSettings.all'); } },
  { value: 'off', get label() { return t('settings.sessionStoreSettings.off'); } },
] as const;

const LOG_LEVEL_LABELS: Readonly<Record<string, string>> = {
  get ERROR() { return t('settings.sessionStoreSettings.error'); },
  get WARNING() { return t('settings.sessionStoreSettings.warning'); },
  get INFO() { return t('settings.sessionStoreSettings.info'); },
  get DEBUG() { return t('settings.sessionStoreSettings.debug'); },
};

/** Format byte sizes cleanly with tabular-friendly figures (B, KB, MB, GB). */
export function formatStoreBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return t('settings.sessionStoreSettings.kB', { bytes: (bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0) });
  if (bytes < 1024 * 1024 * 1024) return t('settings.sessionStoreSettings.mB', { bytes: (bytes / (1024 * 1024)).toFixed(1) });
  return t('settings.sessionStoreSettings.gB', { bytes: (bytes / (1024 * 1024 * 1024)).toFixed(2) });
}

/** Compact count for large retention limits and observed event peaks (e.g. 18420 → 18.4k, 20000 → 20k). */
export function formatCompactCount(count: number): string {
  if (!Number.isFinite(count) || count < 0) return '0';
  if (count < 1000) return String(Math.round(count));
  const k = count / 1000;
  return Number.isInteger(k) || k >= 100 ? `${Math.round(k)}k` : `${k.toFixed(1)}k`;
}

export function meterToneFor(value: number, limit: number): 'accent' | 'waiting' | 'danger' {
  if (limit <= 0) return 'accent';
  const ratio = value / limit;
  if (ratio >= 0.95) return 'danger';
  if (ratio >= 0.8) return 'waiting';
  return 'accent';
}

function checkpointsModeValue(enabled: boolean | null): 'isolated' | 'all' | 'off' {
  return enabled === null ? 'isolated' : enabled ? 'all' : 'off';
}

function checkpointsModeFromString(value: string): boolean | null {
  return value === 'all' ? true : value === 'off' ? false : null;
}

function schemaAndJournalLabel(status: StoreStatus): string {
  const parts: string[] = [];
  if (status.schemaVersion !== null) parts.push(t('settings.sessionStoreSettings.sQLiteV', { schemaVersion: status.schemaVersion }));
  if (status.journalMode !== null && status.journalMode !== '') parts.push(status.journalMode);
  return parts.length > 0 ? parts.join(' · ') : 'SQLite';
}

function logLevelOptionsFor(stored: string): readonly { readonly value: string; readonly label: string }[] {
  const base = SESSION_LOG_LEVEL_NAMES.map((level) => ({ value: level, label: LOG_LEVEL_LABELS[level] ?? level }));
  // REQ-CONFIG-318: preserve any unrecognized stored value rather than silently overwriting it.
  if (stored !== '' && !base.some((o) => o.value === stored)) {
    return [...base, { value: stored, label: stored }];
  }
  return base;
}

function originWordsFor(origin: ValueOrigin, isPending: boolean): string | undefined {
  if (!isPending) return undefined;
  if (origin === 'workspace') return t('settings.sessionStoreSettings.unsavedChangeForThisWorkspace');
  if (origin === 'global') return t('settings.sessionStoreSettings.unsavedChangeInYourGlobalConfiguration');
  return t('settings.sessionStoreSettings.unsavedResetToBuiltInDefault');
}

function LedgerColGroup() {
  return (
    <colgroup>
      <col className="store-ledger__col-setting" />
      <col className="store-ledger__col-value" />
      <col className="store-ledger__col-observed" />
      <col className="store-ledger__col-origin" />
    </colgroup>
  );
}

export function SessionStoreSettings({
  workspace,
  config,
  storeStatus = null,
  discoverySummary = null,
  storeHeld,
  runActive,
  busyAction,
  message,
  onBackup,
  onRestore,
  onEstablishStore,
}: SessionStoreSettingsProps) {
  const [scope, setScope] = useState<LedgerScope>('workspace');
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [maxCpDraft, setMaxCpDraft] = useState<string | null>(null);
  const [eventsDraft, setEventsDraft] = useState<string | null>(null);

  const snapshot = config?.snapshot ?? null;
  const pending = config?.pending ?? null;
  const loadFailed = snapshot !== null && !snapshot.loadOk;
  const editable = config !== undefined && pending !== null && config.serviceAvailable && !loadFailed;
  const noWorkspace = workspace === null;

  const eff = storeEffectiveState(snapshot, pending);
  const pendingDiffs = storePendingDiffs(snapshot, pending);

  // Value shown for a rule in the active edit scope: workspace sees effective workspace > global > default;
  // global sees global > default so editing Global never echoes a workspace-only override as Global's value.
  const shownValue = <K extends StoreRuleKey>(key: K): StoreConfigResolved[K] => (
    scope === 'workspace'
      ? eff.resolved[key]
      : ((eff.global[key] !== undefined ? eff.global[key] : STORE_CONFIG_DEFAULT[key]) as StoreConfigResolved[K])
  );

  const originFor = (key: StoreRuleKey): ValueOrigin => {
    if (scope === 'workspace') return eff.origins[key];
    return eff.global[key] !== undefined ? 'global' : 'default';
  };

  const pendingAtScope = (key: StoreRuleKey): boolean => {
    const edit = pending?.storeEdits[scope];
    if (edit === undefined) return false;
    const unsetName = `unset${key[0]!.toUpperCase()}${key.slice(1)}` as keyof typeof edit;
    return edit[key] !== undefined || edit[unsetName] === true;
  };

  const setRule = <K extends StoreRuleKey>(key: K, value: StoreConfigResolved[K]) => {
    if (!config || !pending) return;
    const fields = storeFieldUpdate(snapshot, pending, scope, key, value);
    config.onChange({ kind: 'store', scope, fields });
  };

  const switchScope = (next: string) => {
    if (next !== 'workspace' && next !== 'global') return;
    setScope(next);
    setMaxCpDraft(null);
    setEventsDraft(null);
  };

  const handleReset = () => {
    if (!config || !pending) return;
    const fields = storeResetScopeFields(snapshot, pending, scope);
    config.onChange({ kind: 'store', scope, fields });
    setMaxCpDraft(null);
    setEventsDraft(null);
  };

  const checkpointsEnabled = shownValue('checkpointsEnabled');
  const maxCheckpoints = shownValue('checkpointsMaxPerSession');
  const includeUntracked = shownValue('checkpointsIncludeUntracked');
  const worktreeSubpath = shownValue('worktreeStorageSubpath');
  const eventRetention = shownValue('eventRetentionPerSession');
  const sessionLogLevel = shownValue('sessionLogLevel');

  const worktreeError = worktreeSubpathProblem(worktreeSubpath);

  const ruleKeys: readonly StoreRuleKey[] = [
    'checkpointsEnabled',
    'checkpointsMaxPerSession',
    'checkpointsIncludeUntracked',
    'worktreeStorageSubpath',
    'eventRetentionPerSession',
    'sessionLogLevel',
  ];

  const isRuleChanged = (key: StoreRuleKey): boolean => pendingAtScope(key) || originFor(key) !== 'default';
  const canReset = editable && ruleKeys.some((key) => !Object.is(shownValue(key), STORE_CONFIG_DEFAULT[key]) || originFor(key) === scope || pendingAtScope(key));

  const effectiveActiveRuns = Math.max(runActive ? 1 : 0, storeStatus?.activeRuns ?? 0);
  const restoreBlockedReason = noWorkspace
    ? t('settings.sessionStoreSettings.openAWorkspaceFirst')
    : effectiveActiveRuns > 0
      ? t('settings.sessionStoreSettings.finishTheActiveRunFirst')
      : null;

  const recoveryIsReadonly = storeHeld === null;

  const totalRows = 11;
  const changedCount = ruleKeys.filter((k) => isRuleChanged(k)).length;
  const readonlyCount = recoveryIsReadonly ? 3 : 2;

  const showRow = (kind: 'changed' | 'default' | 'action' | 'readonly'): boolean => {
    if (filter === 'all') return true;
    if (filter === 'changed') return kind === 'changed';
    return kind === 'readonly';
  };

  const checkpointRowVisible = (key: StoreRuleKey): boolean => showRow(isRuleChanged(key) ? 'changed' : 'default');

  const showCheckpointsSection = (['checkpointsEnabled', 'checkpointsMaxPerSession', 'checkpointsIncludeUntracked', 'worktreeStorageSubpath'] as const).some(checkpointRowVisible);
  const showRetentionSection = (['eventRetentionPerSession', 'sessionLogLevel'] as const).some(checkpointRowVisible);
  const showActionsSection = showRow('action') || showRow('readonly');
  const anyVisible = showCheckpointsSection || showRetentionSection || showActionsSection;

  const healthyStatus = storeHeld === null && storeStatus !== null && storeStatus.storeHealth === 'healthy' ? storeStatus : null;

  const checkpointCoverageObserved: ReactNode = healthyStatus !== null
    ? (() => {
      const covered = checkpointsEnabled === true
        ? healthyStatus.sessionCount
        : checkpointsEnabled === null
          ? healthyStatus.isolatedSessionCount
          : 0;
      return <span className="mono text-secondary">{covered} / {t('settings.sessionStoreSettings.sessionCountPluralOneOther', { sessionCount: healthyStatus.sessionCount })}</span>;
    })()
    : <span className="text-tertiary">—</span>;

  const checkpointsMeterObserved: ReactNode = healthyStatus !== null
    ? (
      <span
        className="store-ledger__meter"
        title={t('settings.sessionStoreSettings.busiestSessionHoldsMaxCheckpointsPerSessionP', { maxCheckpointsPerSession: healthyStatus.maxCheckpointsPerSession, maxCheckpoints })}
      >
        <MeterBar
          className="store-ledger__meter-bar"
          value={healthyStatus.maxCheckpointsPerSession}
          max={Math.max(1, maxCheckpoints)}
          tone={meterToneFor(healthyStatus.maxCheckpointsPerSession, maxCheckpoints)}
          label={t('settings.sessionStoreSettings.checkpointsPeakOf', { maxCheckpointsPerSession: healthyStatus.maxCheckpointsPerSession, maxCheckpoints })}
        />
        <span className="mono store-ledger__meter-label">{healthyStatus.maxCheckpointsPerSession} / {maxCheckpoints}</span>
      </span>
    )
    : <span className="text-tertiary">—</span>;

  const eventsMeterObserved: ReactNode = healthyStatus !== null
    ? eventRetention === 0
      ? <span className="mono text-secondary">{t('settings.sessionStoreSettings.unlimited', { formatCompactCount: formatCompactCount(healthyStatus.maxEventsPerSession) })}</span>
      : (
        <span
          className="store-ledger__meter"
          title={t('settings.sessionStoreSettings.busiestSessionHoldsMaxEventsPerSessionPlural', { maxEventsPerSession: healthyStatus.maxEventsPerSession, eventRetention })}
        >
          <MeterBar
            className="store-ledger__meter-bar"
            value={healthyStatus.maxEventsPerSession}
            max={eventRetention}
            tone={meterToneFor(healthyStatus.maxEventsPerSession, eventRetention)}
            label={t('settings.sessionStoreSettings.eventsPeakOf', { maxEventsPerSession: healthyStatus.maxEventsPerSession, eventRetention })}
          />
          <span className="mono store-ledger__meter-label">{formatCompactCount(healthyStatus.maxEventsPerSession)} / {formatCompactCount(eventRetention)}</span>
        </span>
      )
    : <span className="text-tertiary">—</span>;

  const logObserved: ReactNode = storeStatus !== null && storeStatus.workspaceId !== null
    ? <span className="mono text-secondary">{t('settings.sessionStoreSettings.acrossSessionLogCountPluralOneOther', { formatStoreBytes: formatStoreBytes(storeStatus.sessionLogBytes), sessionLogCount: storeStatus.sessionLogCount })}</span>
    : <span className="text-tertiary">—</span>;

  const backupObserved: ReactNode = noWorkspace
    ? <span className="text-tertiary">{t('settings.sessionStoreSettings.noWorkspaceOpen')}</span>
    : storeStatus !== null && storeStatus.workspaceId !== null
      ? <span className="mono text-secondary">{formatStoreBytes(storeStatus.storeBytes)} · {t('settings.sessionStoreSettings.sessionCountPluralOneOther', { sessionCount: storeStatus.sessionCount })}</span>
      : <span className="text-tertiary">—</span>;

  const restoreObserved: ReactNode = noWorkspace
    ? <span className="text-tertiary">{t('settings.sessionStoreSettings.noWorkspaceOpen')}</span>
    : effectiveActiveRuns > 0
      ? <span className="store-ledger__state store-ledger__state--warn"><StatusDot state="warn" />{t('settings.sessionStoreSettings.lockedActiveRuns', { effectiveActiveRuns })}</span>
      : <span className="store-ledger__state"><StatusDot state="ok" />{t('settings.sessionStoreSettings.ready0ActiveRuns')}</span>;

  const pendingTargetSentence = eff.workspaceDirty && eff.globalDirty
    ? t('settings.sessionStoreSettings.writesToWorkspaceAndGlobalConfiguration')
    : eff.globalDirty
      ? t('settings.sessionStoreSettings.writesToGlobalConfigurationOnSave')
      : t('settings.sessionStoreSettings.writesToWorkspaceConfigurationOnSave');

  const renderOrigin = (key: StoreRuleKey) => {
    const isPending = pendingAtScope(key);
    const origin = originFor(key);
    if (origin === 'default' && !isPending) return null;
    const markOrigin: ValueOrigin = origin === 'default' ? scope : origin;
    return (
      <span className={isPending ? 'store-ledger__origin is-pending' : 'store-ledger__origin'}>
        <Origin of={markOrigin} words={originWordsFor(origin, isPending)} />
      </span>
    );
  };

  return (
    <div className="settings__section store-ledger" data-testid="session-store-ledger">
      <SettingsTitle>{t('settings.sessionStoreSettings.sessionStore')}</SettingsTitle>

      {loadFailed && snapshot?.fatal ? (
        <div className="composer__error" role="alert">
          {t('settings.sessionStoreSettings.configurationCouldNotBeLoadedStore', { fatal: snapshot.fatal })}
        </div>
      ) : null}

      <div className="store-ledger__toolbar">
        <div className="store-ledger__toolbar-group">
          <span className="store-ledger__toolbar-label">{t('common.editScope')}</span>
          <SegmentedControl
            className="store-ledger__scope"
            label={t('common.editScope')}
            options={[{ value: 'workspace', label: t('common.workspace') }, { value: 'global', label: t('settings.sessionStoreSettings.global') }]}
            value={scope}
            onChange={switchScope}
          />
        </div>

        <div className="store-ledger__toolbar-group">
          <div className="store-ledger__filters" role="group" aria-label={t('settings.sessionStoreSettings.filterSettings')}>
            <DesignButton
              type="button"
              className={`store-ledger__filter${filter === 'all' ? ' is-active' : ''}`}
              aria-pressed={filter === 'all'}
              data-ledger-filter="all"
              onClick={() => setFilter('all')}
            >
              <Msg id="settings.sessionStoreSettings.all2" values={{ span: <span className="mono store-ledger__count">{totalRows}</span> }} />
            </DesignButton>
            <DesignButton
              type="button"
              className={`store-ledger__filter${filter === 'changed' ? ' is-active' : ''}`}
              aria-pressed={filter === 'changed'}
              data-ledger-filter="changed"
              onClick={() => setFilter('changed')}
            >
              <Msg id="settings.sessionStoreSettings.changed" values={{ span: <span className="mono store-ledger__count">{changedCount}</span> }} />
            </DesignButton>
            <DesignButton
              type="button"
              className={`store-ledger__filter${filter === 'readonly' ? ' is-active' : ''}`}
              aria-pressed={filter === 'readonly'}
              data-ledger-filter="readonly"
              onClick={() => setFilter('readonly')}
            >
              <Msg id="settings.sessionStoreSettings.readOnly" values={{ span: <span className="mono store-ledger__count">{readonlyCount}</span> }} />
            </DesignButton>
          </div>

          <DesignButton
            type="button"
            variant="ghost"
            size="compact"
            disabled={!canReset}
            data-testid="store-reset-defaults"
            onClick={handleReset}
          >
            {t('settings.sessionStoreSettings.resetToDefaults')}
          </DesignButton>
        </div>
      </div>

      {!anyVisible ? (
        <p className="text-tertiary store-ledger__empty" role="status">{t('settings.sessionStoreSettings.noSettingsMatchThisFilter')}</p>
      ) : null}

      {showCheckpointsSection ? (
        <section className="store-ledger__section store-ledger__section--first" aria-labelledby="store-lg-checkpoints">
          <h2 id="store-lg-checkpoints" className="store-ledger__heading">{t('settings.sessionStoreSettings.checkpoints')}</h2>
          <div className="store-ledger__table-wrap">
            <DesignTable className="store-ledger__table">
              <LedgerColGroup />
              <thead>
                <tr>
                  <th scope="col">{t('settings.sessionStoreSettings.setting')}</th>
                  <th scope="col">{t('settings.sessionStoreSettings.value')}</th>
                  <th scope="col">{t('settings.sessionStoreSettings.observed')}</th>
                  <th scope="col">{t('settings.sessionStoreSettings.origin')}</th>
                </tr>
              </thead>
              <tbody>
                {checkpointRowVisible('checkpointsEnabled') ? (
                  <tr className={pendingAtScope('checkpointsEnabled') ? 'is-modified' : undefined} data-store-rule="checkpoints.enabled">
                    <td>
                      <div className="store-ledger__setting">
                        <span>{t('common.automaticCheckpoints')}</span>
                        <Hint about={t('common.automaticCheckpoints')}>
                          <Msg id="settings.sessionStoreSettings.unsetEnablesCheckpointsOnlyInWorktree" values={{ code: <code className="mono">{t('settings.sessionStoreSettings.checkpointsEnabled')}</code> }} />
                        </Hint>
                      </div>
                    </td>
                    <td>
                      <SegmentedControl
                        className="store-ledger__segmented"
                        label={t('common.automaticCheckpoints')}
                        options={CHECKPOINTS_MODE_OPTIONS.map((opt) => ({ ...opt, disabled: !editable }))}
                        value={checkpointsModeValue(checkpointsEnabled)}
                        onChange={(next) => setRule('checkpointsEnabled', checkpointsModeFromString(next))}
                      />
                    </td>
                    <td>{checkpointCoverageObserved}</td>
                    <td>{renderOrigin('checkpointsEnabled')}</td>
                  </tr>
                ) : null}

                {checkpointRowVisible('checkpointsMaxPerSession') ? (
                  <tr className={pendingAtScope('checkpointsMaxPerSession') ? 'is-modified' : undefined} data-store-rule="checkpoints.max_per_session">
                    <td>
                      <div className="store-ledger__setting">
                        <label htmlFor="store-max-checkpoints">{t('common.checkpointsPerSession')}</label>
                        <Hint about={t('common.checkpointsPerSession')}>
                          <Msg id="settings.sessionStoreSettings.retentionLimitPerSessionMinimum1" values={{ code: <code className="mono">{'checkpoints.max_per_session'}</code>, checkpointsMaxPerSession: STORE_CONFIG_DEFAULT.checkpointsMaxPerSession }} />
                        </Hint>
                      </div>
                    </td>
                    <td>
                      <span className="store-ledger__control">
                        <DesignInput
                          id="store-max-checkpoints"
                          className="input store-ledger__num"
                          type="number"
                          min={1}
                          step={1}
                          disabled={!editable}
                          value={maxCpDraft ?? String(maxCheckpoints)}
                          onChange={(event) => {
                            const raw = event.currentTarget.value;
                            const n = Number(raw);
                            if (raw.trim() !== '' && Number.isInteger(n) && n >= 1) {
                              setMaxCpDraft(null);
                              setRule('checkpointsMaxPerSession', n);
                            } else {
                              setMaxCpDraft(raw);
                            }
                          }}
                          onBlur={() => {
                            if (maxCpDraft === null) return;
                            const n = maxCpDraft.trim() === '' ? Number.NaN : Number(maxCpDraft);
                            const clamped = Number.isFinite(n) ? Math.max(1, Math.round(n)) : 1;
                            setMaxCpDraft(null);
                            setRule('checkpointsMaxPerSession', clamped);
                          }}
                        />
                        <span className="store-ledger__unit">{t('settings.sessionStoreSettings.max')}</span>
                      </span>
                    </td>
                    <td>{checkpointsMeterObserved}</td>
                    <td>{renderOrigin('checkpointsMaxPerSession')}</td>
                  </tr>
                ) : null}

                {checkpointRowVisible('checkpointsIncludeUntracked') ? (
                  <tr className={pendingAtScope('checkpointsIncludeUntracked') ? 'is-modified' : undefined} data-store-rule="checkpoints.include_untracked">
                    <td>
                      <div className="store-ledger__setting">
                        <span>{t('common.includeUntrackedFiles')}</span>
                        <Hint about={t('common.includeUntrackedFiles')}>
                          <Msg id="settings.sessionStoreSettings.includesNonIgnoredUntrackedFilesIn" values={{ code: <code className="mono">{t('settings.sessionStoreSettings.rotaris')}</code>, code2: <code className="mono">{'checkpoints.include_untracked'}</code> }} />
                        </Hint>
                      </div>
                    </td>
                    <td>
                      <ToggleSwitch
                        checked={includeUntracked}
                        disabled={!editable}
                        label={t('common.includeUntrackedFiles')}
                        onChange={(checked) => setRule('checkpointsIncludeUntracked', checked)}
                      />
                    </td>
                    <td>
                      <span className="text-tertiary">{includeUntracked ? t('settings.sessionStoreSettings.excludesRotaris') : t('settings.sessionStoreSettings.trackedFilesOnly')}</span>
                    </td>
                    <td>{renderOrigin('checkpointsIncludeUntracked')}</td>
                  </tr>
                ) : null}

                {checkpointRowVisible('worktreeStorageSubpath') ? (
                  <tr className={pendingAtScope('worktreeStorageSubpath') ? 'is-modified' : undefined} data-store-rule="worktree_storage_subpath">
                    <td>
                      <div className="store-ledger__setting">
                        <label htmlFor="store-worktree-subpath">{t('common.worktreeStorageFolder')}</label>
                        <Hint about={t('common.worktreeStorageFolder')}>
                          <Msg id="settings.sessionStoreSettings.relativeSubfolderUnderHoldingIsolatedSession" values={{ code: <code className="mono">{t('settings.sessionStoreSettings.rotaris')}</code>, code2: <code className="mono">{'worktree_storage_subpath'}</code>, code3: <code className="mono">{STORE_CONFIG_DEFAULT.worktreeStorageSubpath}</code> }} />
                        </Hint>
                      </div>
                    </td>
                    <td>
                      <div className="store-ledger__field-stack">
                        <DesignInput
                          id="store-worktree-subpath"
                          className="input store-ledger__path"
                          type="text"
                          disabled={!editable}
                          aria-invalid={worktreeError !== null}
                          value={worktreeSubpath}
                          onChange={(event) => setRule('worktreeStorageSubpath', event.currentTarget.value)}
                        />
                        {worktreeError !== null ? (
                          <span className="store-ledger__field-error" role="alert">{t('settings.sessionStoreSettings.worktreeStorageFolder', { worktreeError })}</span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      {storeStatus !== null && !noWorkspace
                        ? <span className="mono text-secondary">{t('settings.sessionStoreSettings.active', { activeWorktrees: storeStatus.activeWorktrees })}</span>
                        : <span className="text-tertiary">—</span>}
                    </td>
                    <td>{renderOrigin('worktreeStorageSubpath')}</td>
                  </tr>
                ) : null}
              </tbody>
            </DesignTable>
          </div>
        </section>
      ) : null}

      {showRetentionSection ? (
        <section className={`store-ledger__section${!showCheckpointsSection ? ' store-ledger__section--first' : ''}`} aria-labelledby="store-lg-retention">
          <h2 id="store-lg-retention" className="store-ledger__heading">{t('settings.sessionStoreSettings.retentionAndLogs')}</h2>
          <div className="store-ledger__table-wrap">
            <DesignTable className="store-ledger__table">
              <LedgerColGroup />
              <tbody>
                {checkpointRowVisible('eventRetentionPerSession') ? (
                  <tr className={pendingAtScope('eventRetentionPerSession') ? 'is-modified' : undefined} data-store-rule="runtime.event_retention_per_session">
                    <td>
                      <div className="store-ledger__setting">
                        <label htmlFor="store-event-retention">{t('common.eventsPerSession')}</label>
                        <Hint about={t('common.eventsPerSession')}>
                          <Msg id="settings.sessionStoreSettings.maximumPersistedEventRowsPerSession" values={{ code: <code className="mono">{'runtime.event_retention_per_session'}</code>, eventRetentionPerSession: STORE_CONFIG_DEFAULT.eventRetentionPerSession }} />
                        </Hint>
                      </div>
                    </td>
                    <td>
                      <span className="store-ledger__control">
                        <DesignInput
                          id="store-event-retention"
                          className="input store-ledger__num"
                          type="number"
                          min={0}
                          step={1000}
                          disabled={!editable}
                          value={eventsDraft ?? String(eventRetention)}
                          onChange={(event) => {
                            const raw = event.currentTarget.value;
                            const n = Number(raw);
                            if (raw.trim() !== '' && Number.isInteger(n) && n >= 0) {
                              setEventsDraft(null);
                              setRule('eventRetentionPerSession', n);
                            } else {
                              setEventsDraft(raw);
                            }
                          }}
                          onBlur={() => {
                            if (eventsDraft === null) return;
                            const n = eventsDraft.trim() === '' ? Number.NaN : Number(eventsDraft);
                            const clamped = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
                            setEventsDraft(null);
                            setRule('eventRetentionPerSession', clamped);
                          }}
                        />
                        <span className="store-ledger__unit">{t('settings.sessionStoreSettings.events')}</span>
                      </span>
                    </td>
                    <td>{eventsMeterObserved}</td>
                    <td>{renderOrigin('eventRetentionPerSession')}</td>
                  </tr>
                ) : null}

                {checkpointRowVisible('sessionLogLevel') ? (
                  <tr className={pendingAtScope('sessionLogLevel') ? 'is-modified' : undefined} data-store-rule="runtime.session_log_level">
                    <td>
                      <div className="store-ledger__setting">
                        <label htmlFor="store-log-level">{t('common.sessionLogVerbosity')}</label>
                        <Hint about={t('common.sessionLogVerbosity')}>
                          <Msg id="settings.sessionStoreSettings.logThresholdWrittenToMachineLocal" values={{ code: <code className="mono">{t('settings.sessionStoreSettings.sessionLog')}</code>, code2: <code className="mono">{'runtime.session_log_level'}</code>, sessionLogLevel: STORE_CONFIG_DEFAULT.sessionLogLevel }} />
                        </Hint>
                      </div>
                    </td>
                    <td>
                      <DesignSelect
                        id="store-log-level"
                        className="input select store-ledger__select"
                        disabled={!editable}
                        options={logLevelOptionsFor(sessionLogLevel)}
                        value={sessionLogLevel}
                        onChange={(event) => setRule('sessionLogLevel', event.currentTarget.value)}
                      />
                    </td>
                    <td>{logObserved}</td>
                    <td>{renderOrigin('sessionLogLevel')}</td>
                  </tr>
                ) : null}
              </tbody>
            </DesignTable>
          </div>
        </section>
      ) : null}

      {showActionsSection ? (
        <section className={`store-ledger__section${!showCheckpointsSection && !showRetentionSection ? ' store-ledger__section--first' : ''}`} aria-labelledby="store-lg-actions">
          <h2 id="store-lg-actions" className="store-ledger__heading">{t('settings.sessionStoreSettings.storeActionsAndBindings')}</h2>
          <div className="store-ledger__table-wrap">
            <DesignTable className="store-ledger__table">
              <LedgerColGroup />
              <tbody>
                {showRow('action') ? (
                  <tr className="settings__action" data-store-action="backup">
                    <td>
                      <div className="store-ledger__setting">
                        <span>{t('settings.sessionStoreSettings.backUpSessionStore')}</span>
                        <Hint about={t('settings.sessionStoreSettings.backUpSessionStore')}>
                          {t('settings.sessionStoreSettings.exportsOneConsistentArchiveOfThis')}
                        </Hint>
                      </div>
                    </td>
                    <td>
                      <DesignButton
                        type="button"
                        variant="secondary"
                        size="compact"
                        disabled={busyAction !== null || noWorkspace}
                        title={noWorkspace ? t('settings.sessionStoreSettings.openAWorkspaceFirst') : undefined}
                        onClick={onBackup}
                      >
                        {busyAction === 'backup' ? t('settings.sessionStoreSettings.backingUp') : t('settings.sessionStoreSettings.backUpSessionStore2')}
                      </DesignButton>
                    </td>
                    <td>{backupObserved}</td>
                    <td></td>
                  </tr>
                ) : null}

                {showRow('action') ? (
                  <tr className="settings__action" data-store-action="restore">
                    <td>
                      <div className="store-ledger__setting">
                        <span>{t('settings.sessionStoreSettings.restoreSessionStore')}</span>
                        <Hint about={t('settings.sessionStoreSettings.restoreSessionStore')}>
                          {storeHeld === 'missing'
                            ? t('settings.sessionStoreSettings.theStoreIsNotInIts')
                            : storeHeld === 'corrupt'
                              ? t('settings.sessionStoreSettings.theStoreFailedItsIntegrityCheck')
                              : t('settings.sessionStoreSettings.replacesThisWorkspacesStoreWithA')}
                        </Hint>
                      </div>
                    </td>
                    <td>
                      <DesignButton
                        type="button"
                        variant="secondary"
                        size="compact"
                        disabled={busyAction !== null || restoreBlockedReason !== null}
                        title={restoreBlockedReason ?? undefined}
                        onClick={onRestore}
                      >
                        {busyAction === 'restore' ? t('settings.sessionStoreSettings.restoring') : t('settings.sessionStoreSettings.restoreSessionStore2')}
                      </DesignButton>
                    </td>
                    <td>{restoreObserved}</td>
                    <td>
                      {effectiveActiveRuns > 0 ? <Origin of="fixed" words={t('settings.sessionStoreSettings.lockedWhileARunIsActive')} /> : null}
                    </td>
                  </tr>
                ) : null}

                {showRow(recoveryIsReadonly ? 'readonly' : 'action') ? (
                  <tr data-store-binding="recovery">
                    <td>
                      <div className="store-ledger__setting">
                        <span>{t('settings.sessionStoreSettings.storeRecovery')}</span>
                        <Hint about={t('settings.sessionStoreSettings.storeRecovery')}>
                          {t('settings.sessionStoreSettings.offersStartingANewStoreOr')}
                        </Hint>
                      </div>
                    </td>
                    <td>
                      {storeHeld === 'missing' && onEstablishStore ? (
                        <div className="settings__action store-ledger__recovery-action" data-ui="settings-establish-store">
                          <DesignButton
                            type="button"
                            variant="secondary"
                            size="compact"
                            disabled={busyAction !== null}
                            onClick={onEstablishStore}
                          >
                            {busyAction === 'establish' ? t('settings.sessionStoreSettings.starting') : t('settings.sessionStoreSettings.startANewSessionStore')}
                          </DesignButton>
                          <Hint always>{t('settings.sessionStoreSettings.startsAnEmptyStoreInThat')}</Hint>
                        </div>
                      ) : storeHeld === 'corrupt' && onEstablishStore ? (
                        <div className="settings__action store-ledger__recovery-action" data-ui="settings-set-aside-store">
                          <DesignButton
                            type="button"
                            variant="secondary"
                            size="compact"
                            disabled={busyAction !== null}
                            onClick={onEstablishStore}
                          >
                            {busyAction === 'establish' ? t('settings.sessionStoreSettings.settingAside') : t('settings.sessionStoreSettings.setTheDamagedStoreAsideAnd')}
                          </DesignButton>
                          <Hint always>{t('settings.sessionStoreSettings.movesTheDamagedStoreAsideUnchanged')}</Hint>
                        </div>
                      ) : healthyStatus !== null ? (
                        <span className="text-tertiary">{t('settings.sessionStoreSettings.healthyNoRecoveryNeeded')}</span>
                      ) : (
                        <span className="text-tertiary">{noWorkspace ? t('settings.sessionStoreSettings.noWorkspaceOpen') : t('settings.sessionStoreSettings.storeNotOpen')}</span>
                      )}
                    </td>
                    <td>
                      {storeHeld === 'missing' ? (
                        <span className="store-ledger__state store-ledger__state--warn"><StatusDot state="warn" />{t('settings.sessionStoreSettings.missingStore')}</span>
                      ) : storeHeld === 'corrupt' ? (
                        <span className="store-ledger__state store-ledger__state--fail"><StatusDot state="fail" />{t('settings.sessionStoreSettings.damagedStore')}</span>
                      ) : healthyStatus !== null ? (
                        <span className="mono text-secondary">{schemaAndJournalLabel(healthyStatus)}</span>
                      ) : (
                        <span className="text-tertiary">—</span>
                      )}
                    </td>
                    <td>
                      {recoveryIsReadonly ? <Origin of="fixed" /> : null}
                    </td>
                  </tr>
                ) : null}

                {showRow('readonly') ? (
                  <tr data-store-binding="identity">
                    <td>
                      <div className="store-ledger__setting">
                        <span>{t('settings.sessionStoreSettings.workspaceIdentity')}</span>
                        <Hint about={t('settings.sessionStoreSettings.workspaceIdentity')}>
                          <Msg id="settings.sessionStoreSettings.persistentIdentifierInLinkingThisWorkspace" values={{ code: <code className="mono">{t('settings.sessionStoreSettings.rotarisWorkspaceId')}</code> }} />
                        </Hint>
                      </div>
                    </td>
                    <td>
                      <span className="mono text-secondary">{storeStatus?.workspaceId ?? '—'}</span>
                    </td>
                    <td>
                      {storeStatus !== null && storeStatus.workspaceId !== null
                        ? <span className="mono text-secondary">{t('settings.sessionStoreSettings.displacedCopies', { displacedCopies: storeStatus.displacedCopies })}</span>
                        : <span className="text-tertiary">—</span>}
                    </td>
                    <td><Origin of="fixed" /></td>
                  </tr>
                ) : null}

                {showRow('readonly') ? (
                  <tr data-store-binding="discovery">
                    <td>
                      <div className="store-ledger__setting">
                        <span>{t('settings.sessionStoreSettings.discoverySnapshot')}</span>
                        <Hint about={t('settings.sessionStoreSettings.discoverySnapshot')}>
                          <Msg id="settings.sessionStoreSettings.lockFreeSnapshotOfDiscoveredProviders" values={{ code: <code className="mono">{'project_settings.yaml'}</code> }} />
                        </Hint>
                      </div>
                    </td>
                    <td>
                      {discoverySummary !== null
                        ? <span className="text-secondary">{t('settings.sessionStoreSettings.signedInModelsPluralOneOther', { signedIn: discoverySummary.signedIn, models: discoverySummary.models })}</span>
                        : <span className="text-tertiary">{t('settings.sessionStoreSettings.readingProviders')}</span>}
                    </td>
                    <td>
                      {discoverySummary !== null
                        ? <span className="mono text-secondary">{t('settings.sessionStoreSettings.slots', { assignedSlots: discoverySummary.assignedSlots, totalSlots: discoverySummary.totalSlots })}</span>
                        : <span className="text-tertiary">—</span>}
                    </td>
                    <td><Origin of="fixed" /></td>
                  </tr>
                ) : null}
              </tbody>
            </DesignTable>
          </div>
        </section>
      ) : null}

      {pendingDiffs.length > 0 ? (
        <aside className="store-ledger__pending" aria-label={t('settings.sessionStoreSettings.pendingStoreChanges')} data-testid="store-pending-summary">
          <div className="store-ledger__pending-list">
            {pendingDiffs.map((diff) => (
              <span key={diff.key} className="store-ledger__diff">
                <strong>{diff.label}</strong>
                <span className="mono">{diff.before} → {diff.after}</span>
              </span>
            ))}
          </div>
          <span className="text-tertiary">{pendingTargetSentence}</span>
        </aside>
      ) : null}

      {message !== null ? <div className="composer__error" role="alert">{message}</div> : null}
    </div>
  );
}
