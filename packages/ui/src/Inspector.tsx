import { formatNumber, t } from '@rotaris/i18n';
import { Msg } from './i18n.js';
import { useMemo, useState } from 'react';
import { RUN_AGENT_ID, type AgentRecord, type SessionRecord, type TranscriptRow } from '@rotaris/contracts';
import { agentArtifacts, agentDotState, agentTitle, cancelCascade, cancelOffered, cancelUnavailableReason, cascadeNote, chipStateWord, chipStates, compressionLine, followedAgent, inspectorEnablement, instanceOptions, instancesOf, mcpChipStates, mcpFateText, metaLine, resolvedTools } from './agents.js';
import { TimeoutLine } from './TimeoutLine.js';
import { elapsedLabel, elapsedShown } from './AgentTree.js';
import { AgentArtifactLinks } from './ArtifactLinks.js';
import { ContextRing } from './ContextRing.js';
import { DiffBlock } from './DiffBlock.js';
import { NO_CHANGES_AGAINST, agentChanges } from './agent-changes.js';
import { markMotionStart } from './motion.js';
import { Button as DesignButton, SearchableSelect as DesignSearchableSelect, StatusDot as DesignStatusDot } from './design-system/index.js';
import { PopoverMenu } from './design-system/overlays.js';
import { annotatedModelOptions } from './model-options.js';
import { liveReasoningOptions } from './composer.js';
import { AGENT_STATE_WORDS } from './state-words.js';

/**
 * REQ-MONITOR-050..067 (Part R): the per-agent inspector. One tab per configured persona (050); the selected
 * agent's persona tab and instance (050); with nothing selected, the agent that wrote last, as a visible tag says
 * (053/054); the empty state (056); the dot, the name, the meta line, the ring with the threshold marked and its
 * caption (052/065); the model and reasoning controls writable for the run-level agent while a run executes with the
 * next-iteration note, otherwise disabled with the per-persona note (057/058), the current model always named
 * (066), withheld models listed with their reason (067); the scope note; the tool chips in the resolved set's own
 * order marked active/used/not used (060/061/062) — the run-level agent's from `entryTools` since live-run finding K1;
 * artifact links, produced and received, each opening the artifact (052, K1: `SessionRecord.artifacts`); the cascade note
 * (064); Steer, Cancel and Pop out on the SHOWN agent with 063's enablement and 055's naming. Structure from
 * docs/spec; language from docs/design/system. The MCP heading per server (060's second half, REQ-MCP-065/114) was
 * wired at the merge of Parts R and S from the record's `mcpServers` and `grantedMcp`.
 */
export interface PersonaEntry {
  readonly role: string;
  readonly tools: readonly string[];
  readonly thinking: string | null;
  readonly effectiveModel: string;
}
export interface InspectorProps {
  readonly session: SessionRecord | null;
  readonly rows: readonly TranscriptRow[];
  readonly personas: readonly PersonaEntry[];
  readonly runLevel: AgentRecord | null;
  readonly selectedAgentId: string | null;
  readonly onSelect: (id: string | null) => void;
  readonly models: readonly string[];
  /** PD-CHAT-017: the levels each model offers (`ConfigSnapshot.modelReasoning`); a model it does not name offers the provider default alone. */
  readonly modelReasoning?: Readonly<Record<string, readonly string[]>> | undefined;
  /** REQ-MONITOR-067: models the provider withholds, with its reason; empty in this build (no provider reports one). */
  readonly withheldModels?: readonly { readonly model: string; readonly reason: string }[] | undefined;
  readonly compressionThresholdPercent: number;
  readonly runActive: boolean;
  /**
   * PD-ORCH-005 clause 16 (OQ-101): the session rests with an iteration open (`runLevelResting`, which only the caller can
   * ask, since REQ-CHAT-008's recovery state is the renderer's to know) — when a `paused` child offers Cancel.
   */
  readonly resting: boolean;
  readonly nowIso: string | null;
  readonly onSteer: (agent: AgentRecord) => void;
  readonly onCancel: (agent: AgentRecord, cascade: number) => void;
  readonly onPopOut: (agent: AgentRecord) => void;
  readonly onSetModel?: ((model: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  readonly onSetReasoning?: ((level: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** REQ-MONITOR-051: drawn as an overlay drawer below 1180 px. */
  readonly drawer?: boolean | undefined;
  /** PD-SHELL-017 revision 2: folds the panel (a wide window) or closes the drawer (a narrow one); the band's toggle does the same. */
  readonly onClose?: (() => void) | undefined;
  /** REQ-MONITOR-052 / REQ-LIBRARY-102 (live-run finding K1): follow an artifact link — the caller opens the artifact. */
  readonly onOpenArtifact?: ((id: string) => void) | undefined;
}

export const FOLLOWING_TAG = () => t('ui.inspector.followingTrackingWhicheverAgentWroteLast');
export const PINNED_TAG = () => t('ui.inspector.pinnedBySelection');
export const PER_PERSONA_NOTE = () => t('ui.inspector.modelAndReasoningAreSetPer');
export const NEXT_ITERATION_NOTE = () => t('ui.inspector.takesEffectFromTheNextIteration');
/** REQ-MONITOR-052 (live-run finding K1): the empty sentence — it said "this build has no artifact store", false since Part Y. */
export const NO_ARTIFACTS = () => t('ui.inspector.thisAgentHasProducedAndReceived');
/** PD-MONITOR-011: the changes section's named empty state — the one the design material and the adopted sheet state for neither. */
export const NO_CHANGES = () => t('ui.inspector.thisAgentHasChangedNoFile');

export function Inspector(props: InspectorProps) {
  const { session, rows, personas, runLevel, selectedAgentId, onSelect, models, modelReasoning = {}, withheldModels = [], compressionThresholdPercent, runActive, resting, nowIso, onSteer, onCancel, onPopOut, onSetModel, onSetReasoning, drawer = false, onClose, onOpenArtifact } = props;
  const agents = useMemo(() => session?.agents ?? [], [session]);
  const selected = useMemo(() => (selectedAgentId === RUN_AGENT_ID ? runLevel : agents.find((a) => a.id === selectedAgentId) ?? null), [selectedAgentId, agents, runLevel]);
  // PD-ORCH-005 clause 4 with OQ-97: the run-level agent owns the rows its roots wrote, under whichever name each carries.
  const followed = useMemo(() => (selected ? null : followedAgent(rows, agents, runLevel, session?.entryRoots)), [selected, rows, agents, runLevel, session]);
  const shown = selected ?? followed;
  const pinned = selected !== null;
  // REQ-MONITOR-050: the tab follows the shown agent's persona (derived during render when the shown agent changes); a tab chosen by hand stays until an agent is chosen.
  const [tab, setTab] = useState<string | null>(null);
  const [seenShown, setSeenShown] = useState<string | null>(shown?.id ?? null);
  if ((shown?.id ?? null) !== seenShown) { setSeenShown(shown?.id ?? null); if (shown) setTab(shown.persona); }
  const activeTab = tab ?? shown?.persona ?? personas[0]?.role ?? null;
  const [error, setError] = useState<string | null>(null);
  const persona = personas.find((p) => p.role === (shown?.persona ?? activeTab)) ?? null;
  const enablement = inspectorEnablement(shown?.presentationState ?? null);
  const isRunLevel = shown !== null && shown.id === RUN_AGENT_ID;
  const writable = isRunLevel && runActive && shown?.live === true;
  const cascade = shown ? cancelCascade(agents, shown) : [];
  // PD-ORCH-005 clause 16: a paused child offers Cancel while its session rests; a live agent while its run is active.
  const cancellable = cancelOffered(shown, runActive, resting);
  const chips = shown ? chipStates(resolvedTools(shown, persona?.tools ?? []), shown.calledTools, shown.activeTools) : [];
  const elapsed = shown && elapsedShown(shown) ? elapsedLabel(shown, nowIso) : null;
  const links = shown ? agentArtifacts(shown, session?.artifacts ?? [], session?.entryRoots) : { produced: [], received: [] };
  // PD-MONITOR-011: the shown agent's own changes, from the diff rows its turns wrote (`ownRow`, REQ-MONITOR-071's one attribution rule).
  const changes = useMemo(() => (shown ? agentChanges(rows, shown, session?.entryRoots) : NO_CHANGES_AGAINST), [shown, rows, session]);
  const currentModel = shown?.model ?? '';
  const modelOptions = useMemo(() => {
    // REQ-MONITOR-066: the current model is always an option, even when the catalogue no longer lists it.
    const list = [...models];
    if (currentModel !== '' && !list.includes(currentModel)) list.unshift(currentModel);
    return list;
  }, [models, currentModel]);
  const instances = activeTab ? instancesOf(activeTab, agents, runLevel) : [];
  const shownHere = shown !== null && instances.some((a) => a.id === shown.id);
  // PD-SHELL-017 revision 2: the inspector is its own panel on the right of the transcript — a head the band's height, a
  // body that scrolls, and the three acts held at its foot — and the drawer on that side below 1180 px.
  return (
    <aside className={`inspector${drawer ? ' inspector--drawer' : ''}`} aria-label={t('ui.inspector.agentInspector')} data-shown={shown?.id ?? ''} data-mode={shown ? (pinned ? 'pinned' : 'following') : 'empty'}>
      <div className="inspector__head">
        <span className="inspector__kicker">{t('ui.inspector.inspector')}</span>
        {pinned && <DesignButton type="button" className="btn btn-ghost btn-compact" onClick={() => onSelect(null)} title={t('ui.inspector.dropTheSelectionThePanelReturns')}>{t('ui.inspector.unpin')}</DesignButton>}
        {onClose && <DesignButton type="button" className="btn btn-ghost btn-compact inspector__close" aria-label={drawer ? t('ui.inspector.closeTheInspector') : t('ui.inspector.hideTheInspector')} title={drawer ? t('ui.inspector.closeTheInspector') : t('ui.inspector.hideTheInspector')} onClick={onClose}><i className="ph ph-x" aria-hidden="true" /></DesignButton>}
      </div>
      <div className="inspector__scroll">
      {/* What the panel is showing and why: the mode, then the persona and its instances on one line. */}
      <div className="inspector__mode">
        <span className={`tag ${pinned ? 'tag-accent' : 'tag-neutral'} inspector__tag`} data-testid="inspector-tag">{shown ? (pinned ? PINNED_TAG() : FOLLOWING_TAG()) : t('ui.inspector.noAgent')}</span>
      </div>
      <div className="inspector__who">
      {/*
        * Density review 2026-09-13: the persona strip drew one 32 px `.tab` per configured persona, and a
        * twelve-persona configuration wrapped it into four rows — 161 px of chrome before any content. The
        * mockup draws no tab grid at all; the picker is PD-CHAT-001's press-revealed popover, which keeps
        * REQ-MONITOR-050's "one selector per configured persona" (the grouping is the persona set, not a
        * tab-strip widget) and carries PopoverMenu's own keyboard model in place of REQ-SHELL-152's strip
        * rule.
        */}
      <div className="inspector__picker" data-testid="inspector-picker">
        <PopoverMenu
          ariaLabel={t('common.persona')}
          icon="ph-users-three"
          value={activeTab ?? '—'}
          title={t('ui.inspector.groupTheInspectorByPersona')}
          options={personas.map((p) => ({ value: p.role, label: p.role }))}
          onChoose={(role) => setTab(role)}
        />
      </div>
      {/* PD-SHELL-017: a persona's one instance, already pinned, is named by the title below and is not offered again. */}
      {activeTab && !(pinned && instances.length === 1 && instances[0]?.id === shown?.id) && (
        <div className="inspector__instances">
          {/* PD-SHELL-017 revision 3: one selector, not a button an instance — nine wrapped buttons pushed the agent itself off the panel. */}
          {instances.length === 0 ? <span className="text-secondary">{t('ui.inspector.noInstanceOfInThisRun', { activeTab })}</span> : (
            <DesignSearchableSelect className="input select" ariaLabel={t('ui.inspector.instances', { activeTab })} data-testid="inspector-instance" value={shownHere ? shown.id : ''}
              filterPlaceholder={t('ui.inspector.filterAgents')} emptyText={t('ui.inspector.noMatchingAgent')}
              options={[...(shownHere ? [] : [{ value: '', label: t('ui.inspector.chooseFromNPluralOneOther', { n: instances.length }) }]), ...instanceOptions(instances, (a) => `${AGENT_STATE_WORDS[a.presentationState]}${elapsedShown(a) ? ` · ${elapsedLabel(a, nowIso)}` : ''}`, pinned ? null : shown?.id ?? null)]}
              onChange={(id) => { if (id !== '') onSelect(id); }} />
          )}
        </div>
      )}
      </div>
      {shown ? (
        <div className="inspector__body">
          <div className="inspector__title">
            <DesignStatusDot ref={(element) => { if (element && shown.live) markMotionStart(element); }} state={agentDotState(shown.presentationState)} pulse={shown.presentationState === 'running'} />
            <span className="inspector__name" data-testid="inspector-name" title={shown.name}>{agentTitle(shown)}</span>
          </div>
          <div className="inspector__meta mono" data-testid="inspector-meta">{metaLine(shown, session, elapsed)}</div>
          {/* PD-CONFIG-003 revision 3 (OQ-234): directly under the meta line, whose REQ-MONITOR-052 form stays as it is. */}
          {shown.timedOut !== null && <TimeoutLine timedOut={shown.timedOut} className="inspector__timeout text-secondary" testId="inspector-timeout" />}
          <div className="inspector__scope text-secondary" data-testid="inspector-scope">
            {isRunLevel ? t('ui.inspector.scopeTheRunItselfTheEntry') : t('ui.inspector.scopeDepthBackgroundReportsTo', { depth: shown.depth, background: String(shown.background), value: shown.category ? `, ${shown.category}` : '', name: agents.find((a) => a.id === shown.parentId)?.name ?? t('ui.inspector.theRun') })}
          </div>
          <section className="inspector__section" aria-label={t('ui.inspector.contextWindow')}>
          <span className="card-kicker">{t('ui.inspector.context')}</span>
          <div className="inspector__ring">
            <ContextRing used={shown.contextUsed} limit={shown.contextLimit} thresholdPercent={compressionThresholdPercent} size={44} label={t('ui.inspector.sContextWindow', { name: shown.name })} />
            <div className="inspector__ring-caption text-secondary">
              <div>{t('ui.inspector.thisAgentsOwnContextWindowOf', { contextUsed: formatNumber(shown.contextUsed), contextLimit: formatNumber(shown.contextLimit) })}</div>
              <div>{t('ui.inspector.compressionAtOfTheLimitNot', { compressionThresholdPercent })}</div>
              <div data-testid="inspector-compressions">{compressionLine(shown)}.</div>
            </div>
          </div>
          </section>
          <section className="inspector__section" aria-label={t('ui.inspector.modelAndReasoning')}>
          <span className="card-kicker">{t('ui.inspector.modelAndReasoning')}</span>
          <div className="inspector__controls">
            <label className="field-label" htmlFor="inspector-model">{t('common.model')}</label>
            <DesignSearchableSelect id="inspector-model" className="input select" ariaLabel={t('ui.inspector.agentModel')} value={currentModel} disabled={!writable} aria-describedby="inspector-controls-note" data-testid="inspector-model"
              title={currentModel === '' ? undefined : currentModel}
              filterPlaceholder={t('common.filterModels')}
              /* REQ-MONITOR-194 beside REQ-MONITOR-067: a key held out of quota is annotated and stays choosable; a withheld one is not. */
              options={[...annotatedModelOptions(modelOptions, session?.excludedModels ?? []), ...withheldModels.map((w) => ({ value: w.model, label: w.model, unavailableReason: w.reason, suffix: t('ui.inspector.withheld', { reason: w.reason }) }))]}
              /* REQ-MONITOR-194: the shown key re-chosen counts only when the session holds it out of quota — the explicit choice that clears it. */
              onChange={(v) => { if (onSetModel && v !== '' && (v !== currentModel || (session?.excludedModels ?? []).includes(v))) void onSetModel(v).then((r) => setError(r.ok ? null : r.reason)); }} />
            <label className="field-label" htmlFor="inspector-reasoning">{t('common.reasoning')}</label>
            <DesignSearchableSelect id="inspector-reasoning" className="input select" ariaLabel={t('ui.inspector.agentReasoning')} value={(modelReasoning[currentModel] ?? []).includes(shown.reasoning) ? shown.reasoning : 'unset'} disabled={!writable} aria-describedby="inspector-controls-note" data-testid="inspector-reasoning"
              filterPlaceholder={t('ui.inspector.filterLevels')} emptyText={t('ui.inspector.noMatchingLevel')}
              /* PD-CHAT-017: the agent's model's own levels, after the provider default — never a fixed three. */
              options={liveReasoningOptions(modelReasoning[currentModel] ?? [])}
              onChange={(v) => { if (onSetReasoning && v !== '') void onSetReasoning(v).then((r) => setError(r.ok ? null : r.reason)); }} />
            <span id="inspector-controls-note" className="text-secondary inspector__note" data-testid="inspector-controls-note">{writable ? NEXT_ITERATION_NOTE() : PER_PERSONA_NOTE()}</span>
          </div>
          </section>
          <div className="inspector__tools inspector__section" aria-label={t('common.tools')}>
            <span className="card-kicker">{t('common.tools')}{chips.length > 0 && <span className="inspector__count mono">{' '}{t('ui.inspector.ofUsed', { n: chips.filter((c) => c.state !== 'not used').length, n2: chips.length })}</span>}</span>
            {chips.length === 0 && <div className="chips" data-testid="inspector-chips"><span className="text-secondary">{t('ui.inspector.noToolsResolved')}</span></div>}
            {/*
              * PD-SHELL-017 clause 4 with REQ-MONITOR-062: the tools in use and used are named on one line, and the whole
              * granted set is one strip in its own order behind a disclosure. A chip never moves when its state changes —
              * the first build of the clause sorted the used chips out of the strip, which the requirement forbids.
              */}
            {chips.length > 0 && (
              <div className="inspector__used mono" data-testid="inspector-used">
                {chips.filter((c) => c.state !== 'not used').length === 0 ? '—' : chips.filter((c) => c.state !== 'not used').map((c, i) => <span key={c.name} className={`inspector__used-name${c.state === 'active' ? ' is-active' : ''}`} data-state={c.state}>{i > 0 ? ' · ' : ''}{c.name}</span>)}
              </div>
            )}
            {chips.length > 0 && (
              <details className="inspector__unused" data-testid="inspector-all-tools">
                <summary>{t('ui.inspector.allTools', { n: chips.length })}</summary>
                <div className="chips" data-testid="inspector-chips">
                  {chips.map((c) => <span key={c.name} className={`tag chip chip--${c.state.replace(' ', '-')}`} data-tool={c.name} data-state={c.state}>{c.name} <span className="chip__state">{chipStateWord(c.state)}</span></span>)}
                </div>
              </details>
            )}
            {shown.mcpServers.map((srv) => (
              <div key={srv.name} className="inspector__mcp" role="group" aria-label={t('ui.inspector.mCPServer', { name: srv.name })} data-mcp-server={srv.name} data-fate={srv.fate}>
                <span className="card-kicker"><Msg id="ui.inspector.mCPServer2" values={{ name: srv.name, span: <span className="text-secondary">· {srv.transport} · {srv.origin} · {mcpFateText(srv)}</span> }} /></span>
                <div className="chips">
                  {(shown.grantedMcp[srv.name] ?? []).length === 0 && <span className="text-secondary">{t('ui.inspector.noToolsGranted')}</span>}
                  {mcpChipStates(srv.name, shown.grantedMcp[srv.name] ?? [], shown.calledTools, shown.activeTools).map((c) => <span key={c.name} className={`tag chip chip--${c.state.replace(' ', '-')}`} data-tool={c.name} data-state={c.state}>{c.name} <span className="chip__state">{chipStateWord(c.state)}</span></span>)}
                </div>
              </div>
            ))}
          </div>
          <div className="inspector__artifacts inspector__section" aria-label={t('ui.inspector.artifacts')} data-testid="inspector-artifacts" data-produced={links.produced.length} data-received={links.received.length}>
            <span className="card-kicker">{t('ui.inspector.artifacts')}</span>
            <AgentArtifactLinks produced={links.produced} received={links.received} empty={NO_ARTIFACTS()} onOpen={onOpenArtifact} testId="inspector-artifacts" />
          </div>
          {/*
            * PD-MONITOR-011: the one section REQ-MONITOR-052's list does not name — the changes the shown agent made,
            * drawn as a diff. Not REQ-TRACE-417: that requirement is a modified file opening as a difference view, which
            * is the requirements board's surface and a link this section neither draws nor claims. The directive holds what
            * the section adds and what it leaves out, and the panel's own form stays PD-SHELL-017's.
            */}
          <section className="inspector__section inspector__diff" aria-label={t('ui.inspector.changes')} data-testid="inspector-changes" data-files={changes.files} data-added={changes.added} data-removed={changes.removed}>
            <span className="card-kicker">{t('ui.inspector.changes')}{changes.files > 0 && <span className="inspector__count mono" data-testid="inspector-changes-note"> {changes.note}</span>}</span>
            <DiffBlock lines={changes.lines} empty={NO_CHANGES()} label={t('ui.inspector.changesBy', { name: shown.name })} testId="inspector-diff" />
          </section>
          {error && <div className="composer__error" role="alert">{error}</div>}
        </div>
      ) : (
        <div className="inspector__body inspector__body--empty" data-testid="inspector-empty">
          <div className="inspector__title"><DesignStatusDot state="idle" /><span className="inspector__name">—</span></div>
          <div className="text-secondary">{t('ui.inspector.noAgentIsSelectedAndNo')}</div>
          <div className="inspector__ring"><ContextRing used={0} limit={1} thresholdPercent={compressionThresholdPercent} label={t('ui.inspector.noAgentsContextWindow')} /></div>
          <div className="inspector__actions">
            <DesignButton type="button" className="btn btn-secondary btn-compact" disabled>{t('ui.inspector.steer')}</DesignButton>
            <DesignButton type="button" className="btn btn-danger btn-compact" disabled>{t('common.cancel')}</DesignButton>
            <DesignButton type="button" className="btn btn-secondary btn-compact" disabled>{t('ui.inspector.popOut')}</DesignButton>
          </div>
        </div>
      )}
      </div>
      {shown && (
        <div className="inspector__foot">
          {/* The cascade note stands with the act it is about (the first review of revision 2: it was stranded under Artifacts). */}
          <div className="inspector__cascade" data-testid="inspector-cascade" aria-live="polite">{cascadeNote(cascade)}</div>
          <div className="inspector__actions">
          <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={!enablement.steer || !runActive} title={enablement.steer && runActive ? t('ui.inspector.steerThroughItsPersonaWindow', { name: shown.name }) : t('ui.inspector.steerIsEnabledWhileTheAgent')} onClick={() => onSteer(shown)}>{t('ui.inspector.steer')}</DesignButton>
          <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={!enablement.popOut} onClick={() => onPopOut(shown)}>{t('ui.inspector.popOut')}</DesignButton>
          <span className="inspector__foot-gap" />
          <DesignButton type="button" className="btn btn-danger btn-compact" data-testid="inspector-cancel" disabled={!cancellable} title={cancellable ? t('ui.inspector.cancel', { name: shown.name }) : cancelUnavailableReason(shown)} onClick={() => onCancel(shown, cascade.length)}>{t('common.cancel')}</DesignButton>
          </div>
        </div>
      )}
    </aside>
  );
}
