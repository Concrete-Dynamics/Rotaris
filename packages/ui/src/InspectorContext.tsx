import { useId, useState } from 'react';
import type { AgentRecord, ProviderRow, SessionRecord } from '@rotaris/contracts';
import { compressionLine } from './agents.js';
import { Button as DesignButton, Tag as DesignTag, layoutContractAttributes, type UiLayoutContract } from './design-system/index.js';
import {
  compactPending, compactState, contextBand, contextKnown, contextRows, contextSegments, contextSummary, providerTelemetry, usageRows,
} from './inspector-context.js';
import { compressNow, useChatControls } from './slash/host.js';

/**
 * PD-MONITOR-014 — the inspector's compact context, usage, cache and provider telemetry. The context meter stays
 * one agent's own window (REQ-MONITOR-065); the usage/cache group is labelled session-scoped; provider and quota
 * read the shown agent's model and the real provider list. Nothing here invents a value: an absent reading is an
 * em-dash over an empty bar, and quota without a real provider usage reading states why it is unavailable.
 */
const CONTEXT_LAYOUT = {
  id: 'inspector-context',
  relations: [{ kind: 'spacing-token', property: 'gap', token: '--rt-space-2' }],
} satisfies UiLayoutContract;
const CACHE_HINT = 'Cached input / input of requests that reported it.';
export const VIEW_CONTEXT_LABEL = 'View context';

export interface InspectorContextProps {
  readonly agent: AgentRecord;
  readonly session: SessionRecord | null;
  readonly providers: readonly ProviderRow[];
  readonly modelProviders: Readonly<Record<string, string>>;
  readonly compressionThresholdPercent: number;
}

export function InspectorContext({ agent, session, providers, modelProviders, compressionThresholdPercent }: InspectorContextProps) {
  const [expanded, setExpanded] = useState(true);
  const host = useChatControls();
  // Pending is held for the session it was asked in, so a compression still running in one session never reads as
  // `Compressing…` in the session shown after a switch (PD-MONITOR-014 clause 4: no figure retained across sessions).
  const sessionKey = session?.id ?? '';
  const [compactingFor, setCompactingFor] = useState<string | null>(null);
  const compacting = compactPending(compactingFor, sessionKey);
  const rowsId = useId();
  const compactReasonId = useId();
  const known = contextKnown(agent);
  const { percent, threshold, band } = contextBand(agent, compressionThresholdPercent);
  const summary = contextSummary(agent);
  const composition = agent.contextComposition ?? null;
  const rows = contextRows(composition);
  const segments = contextSegments(composition, agent.contextUsed, agent.contextLimit, known);
  const usage = usageRows(session);
  const provider = providerTelemetry(agent.model, modelProviders, providers);
  const compact = compactState(host, compacting);
  const limitText = agent.contextLimit.toLocaleString();
  const usedText = agent.contextUsed.toLocaleString();
  const caption = known
    ? `This agent's own context window: ${usedText} of ${limitText} tokens.`
    : `This agent's own context window: no reading yet of ${limitText} tokens.`;
  const meterText = known
    ? `${percent} % of ${limitText} used; compression at ${threshold} %`
    : `No reading yet of ${limitText} tokens; compression at ${threshold} %`;
  const activateCompact = () => {
    if (host === null || compact.disabled || compacting) return;
    const asked = sessionKey;
    setCompactingFor(asked);
    void compressNow(host).finally(() => setCompactingFor((current) => (current === asked ? null : current)));
  };
  return (
    <section className="inspector__section inspector-context" aria-label="Context window" data-testid="inspector-context" {...layoutContractAttributes(CONTEXT_LAYOUT)}>
      <div className="inspector-context__head">
        <span className="card-kicker">Context window</span>
        <span className="inspector-context__summary mono" data-testid="inspector-context-summary" data-band={band} data-known={known ? '1' : '0'}>{summary}</span>
      </div>
      <div className="inspector-context__bar" role="meter" aria-label={`${agent.name}'s context window`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? percent : 0} aria-valuetext={meterText}
        data-testid="inspector-context-bar" data-band={band} data-threshold={threshold} data-known={known ? '1' : '0'}>
        <span className="inspector-context__track" aria-hidden="true">
          {segments.map((segment) => <span key={segment.key} className={`inspector-context__seg inspector-context__color--${segment.key}`} data-segment={segment.key} style={{ width: `${segment.width}%` }} />)}
        </span>
        <span className="inspector-context__tick" aria-hidden="true" data-testid="inspector-context-threshold" style={{ left: `${threshold}%` }} />
      </div>
      <div className="inspector-context__actions">
        <DesignButton type="button" variant="ghost" size="compact" className="inspector-context__view" aria-expanded={expanded} aria-controls={expanded ? rowsId : undefined}
          iconRight={expanded ? 'ph-caret-down' : 'ph-caret-right'} onClick={() => setExpanded((value) => !value)} data-testid="inspector-context-view">{VIEW_CONTEXT_LABEL}</DesignButton>
        <DesignButton type="button" variant="ghost" size="compact" className="inspector-context__compact" data-testid="inspector-context-compact" data-pending={compacting ? '1' : '0'}
          disabled={compact.disabled} aria-disabled={compact.disabled} aria-describedby={compactReasonId} title={compact.title} onClick={activateCompact}>{compact.label}</DesignButton>
        <span id={compactReasonId} className="visually-hidden">{compact.reason}</span>
      </div>
      {expanded && (
        <div className="inspector-context__details" id={rowsId}>
          <ul className="inspector-context__rows" data-testid="inspector-context-rows">
            {rows.map((row) => (
              <li key={row.key} className="inspector-context__row" data-category={row.key}>
                <span className="inspector-context__row-label">
                  <span className={`inspector-context__key inspector-context__color--${row.key}`} aria-hidden="true" />
                  <span>{row.label}</span>
                </span>
                <span className="inspector-context__row-count mono" data-testid={`inspector-context-count-${row.key}`}>
                  <span aria-hidden="true">{row.tokenLabel}</span>
                  <span className="visually-hidden">{row.spoken}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="inspector-context__note text-tertiary" data-testid="inspector-context-note">
            {composition === null
              ? 'Estimates appear after the first model step.'
              : `Estimated at ${composition.charRatio} characters per token; header uses the provider's prompt count.`}
          </div>
          <div className="inspector-context__caption text-secondary" data-testid="inspector-context-caption">
            <div>{caption}</div>
            <div>Compression at {threshold}% of the limit. Not a session-wide figure.</div>
            <div data-testid="inspector-compressions">{compressionLine(agent)}.</div>
          </div>
        </div>
      )}
      <span className="inspector-context__divider" aria-hidden="true" />
      <div className="inspector-usage" role="group" aria-label="Usage and cache, session-scoped" data-testid="inspector-usage-rows">
        <div className="inspector-usage__head" aria-hidden="true">
          <span /><span className="card-kicker">Usage</span><span className="card-kicker">Cache</span>
        </div>
        {usage.map((row) => (
          <div key={row.label} className="inspector-usage__row" role="group" aria-label={row.label}>
            <span>{row.label}</span>
            <span className="inspector-usage__cell">
              <span className="visually-hidden">Usage: </span>
              <span className="mono inspector-usage__value" data-testid={`inspector-usage-${row.testId}`} data-known={row.usageKnown ? '1' : '0'}>{row.usage}</span>
            </span>
            <span className="inspector-usage__cell">
              <span className="visually-hidden">Cache: </span>
              <span className="mono inspector-usage__value inspector-usage__cache" data-testid={`inspector-cache-${row.testId}`} data-known={row.cacheKnown ? '1' : '0'} title={CACHE_HINT}>{row.cache}</span>
            </span>
          </div>
        ))}
      </div>
      <span className="inspector-context__divider" aria-hidden="true" />
      <div className="inspector-provider" role="group" aria-label="Provider and quota" data-testid="inspector-provider">
        <div className="inspector-provider__head">
          <div className="inspector-provider__who">
            <span className="inspector-provider__name" data-testid="inspector-provider-name">{provider.displayName}</span>
            <span className="inspector-provider__account text-tertiary" data-testid="inspector-provider-account">{provider.descriptor}</span>
          </div>
          {provider.plan !== null && (
            <span className="inspector-provider__plan-wrap">
              <span className="visually-hidden">Plan reported by {provider.displayName}: </span>
              <DesignTag kind="neutral" className="inspector-provider__plan" title={`Plan reported by ${provider.displayName}`} data-testid="inspector-provider-plan">{provider.plan}</DesignTag>
            </span>
          )}
        </div>
        <div className="inspector-provider__quota" data-state={provider.quota.state} data-testid="inspector-quota">
          {provider.quota.state === 'reported' ? provider.quota.windows.map((window) => (
            <div key={window.label} className="inspector-provider__quota-window" data-testid="inspector-quota-window">
              <div className="inspector-provider__quota-row"><span>{window.label}</span><span className="mono">{window.percent}%</span></div>
              <span className="inspector-provider__quota-track" data-state="reported" role="meter" aria-label={window.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={window.percent} aria-valuetext={`${window.percent}% used; ${window.detail}`}>
                <span className="inspector-provider__quota-fill" style={{ width: `${window.percent}%` }} />
              </span>
              <div className="inspector-provider__quota-detail text-tertiary" data-testid="inspector-quota-window-detail">{window.detail}</div>
            </div>
          )) : (
            <>
              <div className="inspector-provider__quota-row"><span>Quota window</span><span className="mono">—</span></div>
              <span className="inspector-provider__quota-track" data-state={provider.quota.state} aria-hidden="true" />
              <div className="inspector-provider__quota-detail text-tertiary" data-testid="inspector-quota-detail"><span className="inspector-provider__quota-state">Quota unavailable</span><span> — {provider.quota.detail}</span></div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
