import { t } from '@rotaris/i18n';
import { Msg } from './i18n.js';
import type { HookAgentId, HookRow, HooksSummary } from '@rotaris/contracts';
import { SettingsTitle, Hint } from './settings/page.js';
import { Button as DesignButton, Checkbox as DesignCheckbox, EmptyState as DesignEmptyState, Table as DesignTable, Tag as DesignTag } from './design-system/index.js';

/**
 * Settings → Hooks (REQ-HOOKS-103..105, REQ-HOOKS-109, REQ-HOOKS-136, REQ-HOOKS-137; REQ-CONFIG-354..359):
 * the hierarchical `Lifecycle hooks` table — one row per owning agent, that agent's hooks beneath —
 * with name, event, matcher, source and status; the trust summary in the closed four-statement
 * vocabulary (REQ-NOTIFY-227/228); the review, clear and re-read controls; the invocations of the
 * session being looked at. No command text anywhere on this surface (REQ-HOOKS-102, REQ-CONFIG-355):
 * the review dialog the user opens is the only place one is displayed. Structure from the
 * specification; language from the design system (`.table`, `.tag-*`, `.empty-state`, `.btn-*`).
 */
export interface HooksSettingsProps {
  readonly summary: HooksSummary | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRefresh: () => void;
  readonly onReview: () => void;
  readonly onClear: () => void;
  readonly onToggle: (agent: HookAgentId, hookId: string | null, on: boolean) => void;
}

const AGENT_LABELS: Record<HookAgentId, string> = { rotaris: 'Rotaris', get 'claude-code'() { return t('ui.hooksSettings.claudeCode'); } };
const STATUS_TAG: Record<HookRow['status'], string> = { superseded: 'tag-neutral', inactive: 'tag-neutral', get 'disabled by agent'() { return 'tag-outline'; }, disabled: 'tag-outline', get 'blocked — not reviewed'() { return 'tag-wait'; }, active: 'tag-done' };

/** REQ-NOTIFY-227: exactly one of the four statements. */
export function trustStatement(s: HooksSummary): string {
  const n = s.declaredCount;
  const hooks = n === 1 ? t('ui.hooksSettings.m1Hook') : t('ui.hooksSettings.hooks', { n });
  switch (s.status) {
    case 'none': return t('ui.hooksSettings.thisWorkspaceDeclaresNoHooksOf');
    case 'review': return t('ui.hooksSettings.thisWorkspaceDeclaresThatNPlural', { hooks, n });
    case 'trusted': return t('ui.hooksSettings.thisWorkspacesNPluralOneOther', { hooks, n });
    case 'refused': return t('ui.hooksSettings.thisWorkspacesNPluralOneOther2', { hooks, n });
  }
}

export function HooksSettings({ summary, loading, error, onRefresh, onReview, onClear, onToggle }: HooksSettingsProps) {
  const agents: HookAgentId[] = ['rotaris', 'claude-code'];
  return (
    <div className="settings__section hooks">
      <SettingsTitle>{t('ui.hooksSettings.hooks2')}</SettingsTitle>
      <p className="text-secondary settings__lede">{t('ui.hooksSettings.processesStartedByAHookCan')}</p>
      <p className="text-secondary settings__lede">
        <Msg id="ui.hooksSettings.aHookIsAShellCommand" values={{ code: <code className="mono">{' '}{t('ui.hooksSettings.agentsYaml')}</code> }} />
      </p>
      {error && <div className="composer__error" role="alert">{error}</div>}
      {summary?.loadError ? <div className="composer__error" role="alert">{t('ui.hooksSettings.theHookConfigurationCouldNotBe', { loadError: summary.loadError })}</div> : null}

      <h2 className="settings__heading">{t('ui.hooksSettings.workspaceTrust')}</h2>
      {summary ? (
        <>
          <p className="hooks__summary" data-status={summary.status}>{trustStatement(summary)}</p>
          {summary.status === 'review' && (
            <div className="notice notice--warning hooks__pending" role="status">
              <span className="notice__glyph" aria-hidden="true">!</span>
              <div className="notice__text"><span className="notice__headline">{t('ui.hooksSettings.unreviewedWorkspaceHooks')}</span><span className="text-secondary">{t('ui.hooksSettings.workspaceHooksRunShellCommandsSupplied')}</span></div>
            </div>
          )}
          <div className="settings__actions hooks__actions">
            <div className="settings__action">
              <DesignButton type="button" className="btn btn-primary" disabled={loading || summary.declaredCount === 0} onClick={onReview} aria-description={t('ui.hooksSettings.opensADialogShowingEachCommand')}>{t('ui.hooksSettings.reviewWorkspaceHooks')}</DesignButton>
              <Hint>{summary.declaredCount === 0 ? t('ui.hooksSettings.nothingToReviewThisWorkspaceDeclares') : t('ui.hooksSettings.theOnlyPlaceAHookCommand')}</Hint>
            </div>
            {summary.decisionStored && (
              <div className="settings__action">
                <DesignButton type="button" className="btn btn-secondary" disabled={loading} onClick={onClear} aria-description={t('ui.hooksSettings.removesTheStoredDecisionTheWorkspaces')}>{t('ui.hooksSettings.clearTheStoredDecision')}</DesignButton>
                <Hint>{t('ui.hooksSettings.reAppliesTheGateAtOnce')}</Hint>
              </div>
            )}
            <div className="settings__action">
              <DesignButton type="button" className="btn btn-secondary" disabled={loading} onClick={onRefresh} aria-description={t('ui.hooksSettings.reReadsTheHookSourcesAnd')}>{loading ? t('common.reading') : t('ui.hooksSettings.reReadHookSources')}</DesignButton>
              <Hint>{t('ui.hooksSettings.startsNoHookAndChangesNo')}</Hint>
            </div>
          </div>
        </>
      ) : (
        <p className="text-secondary">{loading ? t('ui.hooksSettings.readingTheHookSources') : t('ui.hooksSettings.openAWorkspaceToSeeIts')}</p>
      )}

      <h2 className="settings__heading">{t('ui.hooksSettings.lifecycleHooks')}</h2>
      {summary && summary.rows.length > 0 ? (
        <DesignTable className="table hooks__table" aria-label={t('ui.hooksSettings.lifecycleHooks')} role="treegrid">
          <thead>
            <tr><th scope="col">{t('ui.hooksSettings.hook')}</th><th scope="col">{t('ui.hooksSettings.event')}</th><th scope="col">{t('ui.hooksSettings.matches')}</th><th scope="col">{t('common.source')}</th><th scope="col">{t('common.status')}</th></tr>
          </thead>
          <tbody>
            {agents.map((agent) => {
              const rows = summary.rows.filter((r) => r.agent === agent);
              if (rows.length === 0 && agent === 'claude-code') return null;
              const agentChecked = rows.every((r) => !r.checkable || r.checked) && rows.some((r) => r.checkable);
              return [
                <tr key={agent} className="hooks__agent" role="row" aria-level={1} aria-expanded="true">
                  <td>
                    <label className="hooks__check">
                      <DesignCheckbox className="check" checked={rows.length === 0 ? true : agentChecked} disabled={rows.length === 0} onChange={(e) => onToggle(agent, null, e.currentTarget.checked)} title={t('ui.hooksSettings.controlsSHooksForFutureSessions', { agentLabels: AGENT_LABELS[agent] })} aria-label={t('ui.hooksSettings.hooksForFutureSessions', { agentLabels: AGENT_LABELS[agent] })} />
                      <strong>{AGENT_LABELS[agent]}</strong>
                    </label>
                  </td>
                  <td /><td /><td className="text-secondary">{t('ui.hooksSettings.globalRuntimePolicy')}</td><td />
                </tr>,
                ...rows.map((r) => (
                  <tr key={r.id} className="hooks__row" role="row" aria-level={2}>
                    <td className="hooks__name">
                      {r.checkable ? (
                        <label className="hooks__check">
                          <DesignCheckbox className="check" checked={r.checked} onChange={(e) => onToggle(agent, r.id, e.currentTarget.checked)} title={t('ui.hooksSettings.takesEffectForRunsStartedAfterwards')} aria-label={t('ui.hooksSettings.forFutureSessions', { name: r.name })} />
                          <span>{r.name}</span>
                        </label>
                      ) : <span className="hooks__name--static">{r.name}</span>}
                    </td>
                    <td className="mono">{r.event}</td>
                    <td className="mono">{r.matcher === '' ? <span className="text-secondary">{t('ui.hooksSettings.everyMatchingCall')}</span> : r.matcher}</td>
                    <td className="text-secondary">{r.sourceLabel}</td>
                    <td><span className={`tag ${STATUS_TAG[r.status]}`} title={r.statusReason} aria-description={r.statusReason}>{r.status}</span></td>
                  </tr>
                )),
              ];
            })}
          </tbody>
        </DesignTable>
      ) : (
        <DesignEmptyState className="empty-state">
          <span className="empty-state-title">{t('ui.hooksSettings.noHooksAreDeclared')}</span>
          <span className="empty-state-hint"><Msg id="ui.hooksSettings.declareThemUnderInYourGlobal" values={{ code: <code className="mono">{t('ui.hooksSettings.hooks3')}</code>, code2: <code className="mono">{t('ui.hooksSettings.agentsYaml')}</code>, code3: <code className="mono">{t('ui.hooksSettings.rotarisAgentsYaml')}</code> }} /></span>
        </DesignEmptyState>
      )}
      <p className="text-secondary settings__hint settings__lede">{t('ui.hooksSettings.aCheckboxClearedHereTakesEffect')}</p>

      <h2 className="settings__heading">{t('ui.hooksSettings.invocationsInThisSession')}</h2>
      {summary && summary.invocations.length > 0 ? (
        <ol className="hooks__invocations">
          {summary.invocations.map((inv, i) => (
            <li key={`${inv.hookId}-${i}`} className="hooks__invocation">
              <div className="hooks__invocation-head">
                <span className="hooks__invocation-name">{inv.name}</span>
                <span className="mono text-secondary">{inv.event}{inv.toolName ? ` · ${inv.toolName}` : ''}</span>
                {inv.withheld ? <DesignTag kind="wait">{t('ui.hooksSettings.withheld', { reason: inv.reason })}</DesignTag> : (
                  <>
                    <span className="mono text-secondary">{t('ui.hooksSettings.exitMs', { exitCode: inv.exitCode, durationMs: inv.durationMs })}</span>
                    {inv.timedOut && <DesignTag kind="fail">{t('ui.hooksSettings.timedOut')}</DesignTag>}
                    {inv.blocked && <DesignTag kind="run">{t('ui.hooksSettings.stoppedTheCall')}</DesignTag>}
                    {inv.switchedOff && <DesignTag kind="neutral">{t('ui.hooksSettings.switchedOffAfterThis')}</DesignTag>}
                  </>
                )}
              </div>
              {(inv.stdout !== '' || inv.stderr !== '') && (
                <details className="hooks__output">
                  <summary>{t('ui.hooksSettings.output')}</summary>
                  {inv.stdout !== '' && <pre className="mono hooks__stream" aria-label={t('ui.hooksSettings.standardOutput')}>{inv.stdout}</pre>}
                  {inv.stderr !== '' && <pre className="mono hooks__stream hooks__stream--err" aria-label={t('ui.hooksSettings.standardError')}>{inv.stderr}</pre>}
                </details>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <DesignEmptyState className="empty-state"><span className="empty-state-title">{t('ui.hooksSettings.noHookHasRunInThis')}</span><span className="empty-state-hint">{t('ui.hooksSettings.invocationsAppearHereAsTheyHappen')}</span></DesignEmptyState>
      )}
    </div>
  );
}
