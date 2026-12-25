import { formatNumber, t } from '@rotaris/i18n';
import { Msg } from './i18n.js';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { RUN_AGENT_ID, type AgentRecord, type SessionRecord, type TranscriptRow } from '@rotaris/contracts';
import { agentArtifacts, agentDotState, agentTitle, cancelCascade, cancelOffered, cancelUnavailableReason, cascadeNote, chipStateWord, chipStates, compressionLine, followedAgent, inspectorEnablement, instanceOptions, involvedPersonas, mcpChipStates, mcpFateText, metaLine, resolvedTools } from './agents.js';
import { TimeoutLine } from './TimeoutLine.js';
import { elapsedLabel, elapsedShown } from './AgentTree.js';
import { AgentArtifactLinks } from './ArtifactLinks.js';
import { ContextRing } from './ContextRing.js';
import { DiffBlock } from './DiffBlock.js';
import { NO_CHANGES_AGAINST, agentChanges } from './agent-changes.js';
import { markMotionStart } from './motion.js';
import { Button as DesignButton, SearchableSelect as DesignSearchableSelect, StatusDot as DesignStatusDot, Tooltip as DesignTooltip } from './design-system/index.js';
import { annotatedModelOptions } from './model-options.js';
import { liveReasoningOptions } from './composer.js';
import { AGENT_STATE_WORDS } from './state-words.js';
import { personaColourToken } from './transcript/Row.js';

/**
 * REQ-MONITOR-050..067 (Part R): the per-agent inspector. One choice per persona with an agent in this run (050 as
 * PD-SHELL-017 revision 4 narrows it), the shown agent's marked; with nothing selected, the agent that wrote last, as a visible tag says
 * (053/054); the empty state (056); the dot, the name, the meta line, the ring with the threshold marked and its
 * caption (052/065); the model and reasoning controls writable for the run-level agent while a run executes with the
 * next-iteration note, otherwise two readings that say who sets them and where (057/058, revision 4), the current model always named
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
  /** PD-SHELL-017 revision 4: opens Settings › Personas, where a delegated agent's model and reasoning are set. */
  readonly onOpenPersonaSettings?: (() => void) | undefined;
}

export const FOLLOWING_TAG = () => t('ui.inspector.followingLatest');
export const PINNED_TAG = () => t('ui.inspector.pinned');
/** PD-SHELL-017 revision 4: why the two are readings here, and where they are set — by the persona, or for the next run. */
export const PER_PERSONA_NOTE = (persona: string) => t('ui.inspector.setByThePersona', { persona });
export const NO_LIVE_RUN_NOTE = () => t('ui.inspector.changeableWhileTheRunExecutes');
export const NOTHING_TO_CHOOSE_NOTE = () => t('ui.inspector.nothingToChoose');
export const NEXT_ITERATION_NOTE = () => t('ui.inspector.takesEffectFromTheNextIteration');
/** REQ-MONITOR-052 (live-run finding K1): the empty sentence — it said "this build has no artifact store", false since Part Y. */
export const NO_ARTIFACTS = () => t('ui.inspector.thisAgentHasProducedAndReceived');
/** PD-MONITOR-011: the changes section's named empty state — the one the design material and the adopted sheet state for neither. */
export const NO_CHANGES = () => t('ui.inspector.thisAgentHasChangedNoFile');

/** Revision 4: an explanation stands behind an information mark beside what it explains, opened by the pointer or by focus. */
function Info({ label, id, testId, children }: { label: string; id?: string; testId?: string; children: ReactNode }) {
  return (
    <DesignTooltip className="inspector__info" placement="bottom" content={<span id={id} data-testid={testId}>{children}</span>}>
      <span className="inspector__info-mark" role="note" tabIndex={0} aria-label={label}><i className="ph ph-info" aria-hidden="true" /></span>
    </DesignTooltip>
  );
}
/** A section's heading: its icon, its name, and what belongs on the same line. */
function Heading({ icon, name, children }: { icon: string; name: string; children?: ReactNode }) {
  return <div className="inspector__heading"><i className={`ph ${icon}`} aria-hidden="true" /><span className="card-kicker">{name}</span>{children}</div>;
}
const personaStyle = (persona: string) => ({ '--inspector-persona': `var(${personaColourToken(persona)}, var(--rt-accent-300))` }) as CSSProperties;

export function Inspector(props: InspectorProps) {
  const { session, rows, personas, runLevel, selectedAgentId, onSelect, models, modelReasoning = {}, withheldModels = [], compressionThresholdPercent, runActive, resting, nowIso, onSteer, onCancel, onPopOut, onSetModel, onSetReasoning, drawer = false, onClose, onOpenArtifact, onOpenPersonaSettings } = props;
  const agents = useMemo(() => session?.agents ?? [], [session]);
  const selected = useMemo(() => (selectedAgentId === RUN_AGENT_ID ? runLevel : agents.find((a) => a.id === selectedAgentId) ?? null), [selectedAgentId, agents, runLevel]);
  // PD-ORCH-005 clause 4 with OQ-97: the run-level agent owns the rows its roots wrote, under whichever name each carries.
  const followed = useMemo(() => (selected ? null : followedAgent(rows, agents, runLevel, session?.entryRoots)), [selected, rows, agents, runLevel, session]);
  const shown = selected ?? followed;
  const pinned = selected !== null;
  const [error, setError] = useState<string | null>(null);
  const persona = personas.find((p) => p.role === shown?.persona) ?? null;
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
  // PD-SHELL-017 revision 4: a control shows what was chosen at once, as the Run panel's does (`entrySettings`); a reading, what the agent runs on.
  const runningModel = shown?.model ?? '';
  const currentModel = (writable ? session?.entrySettings?.model : null) ?? runningModel;
  const modelOptions = useMemo(() => {
    // REQ-MONITOR-066: the current model is always an option, even when the catalogue no longer lists it.
    const list = [...models];
    if (currentModel !== '' && !list.includes(currentModel)) list.unshift(currentModel);
    return list;
  }, [models, currentModel]);
  const reasoningOptions = liveReasoningOptions(modelReasoning[currentModel] ?? []);
  const currentReasoning = shown !== null && reasoningOptions.some((o) => o.value === shown.reasoning) ? shown.reasoning : 'unset';
  // Revision 4: a control is drawn only where there is something to choose; with one entry the value is a reading.
  const modelChoosable = writable && (modelOptions.length + withheldModels.length > 1 || (session?.excludedModels ?? []).includes(currentModel));
  const reasoningChoosable = writable && reasoningOptions.length > 1;
  // PD-SHELL-017 revision 4: who has taken part in this run, a choice a persona; the shown persona's agents share one selector.
  const involved = useMemo(() => involvedPersonas(agents, runLevel), [agents, runLevel]);
  const instances = involved.find((p) => p.persona === shown?.persona)?.agents ?? [];
  const involvedCount = involved.reduce((n, p) => n + p.agents.length, 0);
  // PD-SHELL-017 revision 2: the inspector is its own panel on the right of the transcript — a head the band's height, a
  // body that scrolls, and the three acts held at its foot — and the drawer on that side below 1180 px.
  return (
    <aside className={`inspector${drawer ? ' inspector--drawer' : ''}`} aria-label={t('ui.inspector.agentInspector')} data-shown={shown?.id ?? ''} data-mode={shown ? (pinned ? 'pinned' : 'following') : 'empty'}>
      <div className="inspector__head">
        <span className="inspector__kicker">{t('ui.inspector.inspector')}</span>
        {/* Revision 4: the mode is one short tag in the head; its tooltip says what following and pinning do. */}
        <span className={`tag ${pinned ? 'tag-accent' : 'tag-neutral'} inspector__tag`} data-testid="inspector-tag" title={shown ? (pinned ? t('ui.inspector.staysOnThisAgent') : t('ui.inspector.showsWhicheverAgentWroteLast')) : undefined}>{shown ? (pinned ? PINNED_TAG() : FOLLOWING_TAG()) : t('ui.inspector.noAgent')}</span>
        {pinned && <DesignButton type="button" className="btn btn-ghost btn-compact" onClick={() => onSelect(null)} title={t('ui.inspector.dropTheSelectionThePanelReturns')}>{t('ui.inspector.unpin')}</DesignButton>}
        {onClose && <DesignButton type="button" className="btn btn-ghost btn-compact inspector__close" aria-label={drawer ? t('ui.inspector.closeTheInspector') : t('ui.inspector.hideTheInspector')} title={drawer ? t('ui.inspector.closeTheInspector') : t('ui.inspector.hideTheInspector')} onClick={onClose}><i className="ph ph-x" aria-hidden="true" /></DesignButton>}
      </div>
      <div className="inspector__scroll">
      {/*
        * PD-SHELL-017 revision 4: the agents that have taken part so far, a choice a persona with its count — bounded by the
        * personas of the run, never by its agents, and no persona that took no part is offered.
        */}
      {shown && (
        <section className="inspector__crew" aria-label={t('ui.inspector.agentsInThisRun')} data-testid="inspector-involved" data-count={involvedCount}>
          <Heading icon="ph-users-three" name={t('ui.inspector.agents')}>
            <span className="inspector__count mono">{formatNumber(involvedCount)}</span>
            <Info label={t('ui.inspector.aboutTheAgents')}>{t('ui.inspector.agentsInfo')}</Info>
          </Heading>
          <div className="inspector__who">
          {involved.map((p) => {
            const current = p.persona === shown.persona;
            return (
              <DesignButton key={p.persona} type="button" className={`btn btn-ghost btn-compact inspector__persona${current ? ' is-active' : ''}`} aria-pressed={current} data-persona={p.persona} style={personaStyle(p.persona)}
                title={t('ui.inspector.showPersonasAgents', { persona: p.persona, n: p.agents.length })}
                onClick={() => { if (!current) onSelect(p.lead.id); else if (!pinned) onSelect(shown.id); }}>
                <DesignStatusDot state={agentDotState(p.lead.presentationState)} />
                <span className="inspector__persona-name">{p.persona}</span>
                {p.agents.length > 1 && <span className="inspector__persona-count mono">{formatNumber(p.agents.length)}</span>}
              </DesignButton>
            );
          })}
          </div>
        </section>
      )}
      {/* PD-SHELL-017 revision 3: one selector, not a button an instance; revision 4: drawn only when there is a choice. */}
      {shown && instances.length > 1 && (
        <div className="inspector__instances">
          <DesignSearchableSelect className="input select" ariaLabel={t('ui.inspector.instances', { activeTab: shown.persona })} data-testid="inspector-instance" value={shown.id}
            filterPlaceholder={t('ui.inspector.filterAgents')} emptyText={t('ui.inspector.noMatchingAgent')}
            options={instanceOptions(instances, (a) => `${AGENT_STATE_WORDS[a.presentationState]}${elapsedShown(a) ? ` · ${elapsedLabel(a, nowIso)}` : ''}`, pinned ? null : shown.id)}
            onChange={(id) => { if (id !== '') onSelect(id); }} />
        </div>
      )}
      {shown ? (
        <div className="inspector__body">
          <div className="inspector__card" style={personaStyle(shown.persona)}>
          <div className="inspector__title">
            <DesignStatusDot ref={(element) => { if (element && shown.live) markMotionStart(element); }} state={agentDotState(shown.presentationState)} pulse={shown.presentationState === 'running'} />
            <span className="inspector__name" data-testid="inspector-name" title={shown.name}>{agentTitle(shown)}</span>
            <Info label={t('ui.inspector.aboutThisAgent')} testId="inspector-scope">{isRunLevel ? t('ui.inspector.scopeTheRunItselfTheEntry') : t('ui.inspector.scopeDepthBackgroundReportsTo', { depth: shown.depth, background: String(shown.background), value: shown.category ? `, ${shown.category}` : '', name: agents.find((a) => a.id === shown.parentId)?.name ?? t('ui.inspector.theRun') })}</Info>
          </div>
          <div className="inspector__meta mono" data-testid="inspector-meta">{metaLine(shown, session, elapsed)}</div>
          {/* PD-CONFIG-003 revision 3 (OQ-234): directly under the meta line, whose REQ-MONITOR-052 form stays as it is. */}
          {shown.timedOut !== null && <TimeoutLine timedOut={shown.timedOut} className="inspector__timeout text-secondary" testId="inspector-timeout" />}
          </div>
          <section className="inspector__section" aria-label={t('ui.inspector.contextWindow')}>
          <Heading icon="ph-gauge" name={t('ui.inspector.context')} />
          <div className="inspector__ring">
            <ContextRing used={shown.contextUsed} limit={shown.contextLimit} thresholdPercent={compressionThresholdPercent} size={44} label={t('ui.inspector.sContextWindow', { name: shown.name })} />
            <div className="inspector__ring-caption text-secondary">
              <div className="inspector__tokens">
                <span>{t('ui.inspector.tokensOf', { contextUsed: formatNumber(shown.contextUsed), contextLimit: formatNumber(shown.contextLimit) })}</span>
                <Info label={t('ui.inspector.aboutTheContextWindow')}>{t('ui.inspector.thisAgentsOwnContextWindowOf', { contextUsed: formatNumber(shown.contextUsed), contextLimit: formatNumber(shown.contextLimit) })} {t('ui.inspector.compressionAtOfTheLimitNot', { compressionThresholdPercent })}{shown.compressions === 0 && ` ${compressionLine(shown)}.`}</Info>
              </div>
              <div>{t('ui.inspector.compressesAt', { compressionThresholdPercent })}</div>
              {shown.compressions > 0 && <div data-testid="inspector-compressions">{compressionLine(shown)}.</div>}
            </div>
          </div>
          </section>
          <section className="inspector__section" aria-label={t('ui.inspector.modelAndReasoning')}>
          <Heading icon="ph-sliders-horizontal" name={t('ui.inspector.modelAndReasoning')}>
            <Info label={t('ui.inspector.whereTheseAreSet')} id="inspector-controls-note" testId="inspector-controls-note">{modelChoosable || reasoningChoosable ? NEXT_ITERATION_NOTE() : writable ? NOTHING_TO_CHOOSE_NOTE() : isRunLevel ? NO_LIVE_RUN_NOTE() : PER_PERSONA_NOTE(shown.persona)}</Info>
            {!isRunLevel && onOpenPersonaSettings && <DesignButton type="button" className="btn btn-ghost btn-compact inspector__persona-settings" data-testid="inspector-persona-settings" aria-label={t('ui.inspector.openPersonaSettings')} title={t('ui.inspector.openPersonaSettings')} onClick={onOpenPersonaSettings}><i className="ph ph-gear-six" aria-hidden="true" /></DesignButton>}
          </Heading>
          {/* Revision 4: one line, the model and the level; what cannot be set here is a reading, never a dead control. */}
          <dl className={`inspector__readings${modelChoosable || reasoningChoosable ? ' inspector__readings--controls' : ''}`}>
            <div className="inspector__reading">
              <dt><i className="ph ph-cpu" aria-hidden="true" /><span className="visually-hidden">{t('common.model')}</span></dt>
              {modelChoosable ? <dd><DesignSearchableSelect id="inspector-model" className="input select" ariaLabel={t('ui.inspector.agentModel')} value={currentModel} aria-describedby="inspector-controls-note" data-testid="inspector-model"
              title={currentModel === '' ? undefined : currentModel}
              filterPlaceholder={t('common.filterModels')}
              /* REQ-MONITOR-194 beside REQ-MONITOR-067: a key held out of quota is annotated and stays choosable; a withheld one is not. */
              options={[...annotatedModelOptions(modelOptions, session?.excludedModels ?? []), ...withheldModels.map((w) => ({ value: w.model, label: w.model, unavailableReason: w.reason, suffix: t('ui.inspector.withheld', { reason: w.reason }) }))]}
              /* REQ-MONITOR-194: the shown key re-chosen counts only when the session holds it out of quota — the explicit choice that clears it. */
              onChange={(v) => { if (onSetModel && v !== '' && (v !== currentModel || (session?.excludedModels ?? []).includes(v))) void onSetModel(v).then((r) => setError(r.ok ? null : r.reason)); }} /></dd>
                : <dd className="mono" data-testid="inspector-model" data-value={currentModel} title={currentModel === '' ? undefined : currentModel}>{currentModel === '' ? '—' : currentModel}</dd>}
            </div>
            <div className="inspector__reading">
              <dt><i className="ph ph-brain" aria-hidden="true" /><span className="visually-hidden">{t('common.reasoning')}</span></dt>
              {reasoningChoosable ? <dd><DesignSearchableSelect id="inspector-reasoning" className="input select" ariaLabel={t('ui.inspector.agentReasoning')} value={currentReasoning} aria-describedby="inspector-controls-note" data-testid="inspector-reasoning"
              filterPlaceholder={t('ui.inspector.filterLevels')} emptyText={t('ui.inspector.noMatchingLevel')}
              /* PD-CHAT-017: the agent's model's own levels, after the provider default — never a fixed three. */
              options={reasoningOptions}
              onChange={(v) => { if (onSetReasoning && v !== '') void onSetReasoning(v).then((r) => setError(r.ok ? null : r.reason)); }} /></dd>
                : <dd data-testid="inspector-reasoning" data-value={currentReasoning}>{reasoningOptions.find((o) => o.value === currentReasoning)?.label}</dd>}
            </div>
          </dl>
          {currentModel !== runningModel && <div className="inspector__pending" data-testid="inspector-model-pending">{t('ui.runHeader.fromTheNextIterationNowOn', { runningOn: runningModel })}</div>}
          </section>
          <div className="inspector__tools inspector__section" aria-label={t('common.tools')}>
            <Heading icon="ph-wrench" name={t('common.tools')}>{chips.length > 0 && <span className="inspector__count mono">{t('ui.inspector.ofUsed', { n: chips.filter((c) => c.state !== 'not used').length, n2: chips.length })}</span>}</Heading>
            {chips.length === 0 && <div className="chips" data-testid="inspector-chips"><span className="text-secondary">{t('ui.inspector.noToolsResolved')}</span></div>}
            {/*
              * PD-SHELL-017 clause 4 with REQ-MONITOR-062: the tools in use and used are named on one line, and the whole
              * granted set is one strip in its own order behind a disclosure. A chip never moves when its state changes —
              * the first build of the clause sorted the used chips out of the strip, which the requirement forbids.
              */}
            {chips.some((c) => c.state !== 'not used') && (
              <div className="inspector__used mono" data-testid="inspector-used">
                {chips.filter((c) => c.state !== 'not used').map((c, i) => <span key={c.name} className={`inspector__used-name${c.state === 'active' ? ' is-active' : ''}`} data-state={c.state}>{i > 0 ? ' · ' : ''}{c.name}</span>)}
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
            <Heading icon="ph-file-text" name={t('ui.inspector.artifacts')}>{links.produced.length + links.received.length === 0 && <span className="inspector__none" data-testid="inspector-artifacts-empty" title={NO_ARTIFACTS()}>{t('ui.inspector.noneYet')}</span>}</Heading>
            {links.produced.length + links.received.length > 0 && <AgentArtifactLinks produced={links.produced} received={links.received} empty={NO_ARTIFACTS()} onOpen={onOpenArtifact} testId="inspector-artifacts" />}
          </div>
          {/*
            * PD-MONITOR-011: the one section REQ-MONITOR-052's list does not name — the changes the shown agent made,
            * drawn as a diff. Not REQ-TRACE-417: that requirement is a modified file opening as a difference view, which
            * is the requirements board's surface and a link this section neither draws nor claims. The directive holds what
            * the section adds and what it leaves out, and the panel's own form stays PD-SHELL-017's.
            */}
          <section className="inspector__section inspector__diff" aria-label={t('ui.inspector.changes')} data-testid="inspector-changes" data-files={changes.files} data-added={changes.added} data-removed={changes.removed}>
            <Heading icon="ph-git-diff" name={t('ui.inspector.changes')}>{changes.files > 0 && <span className="inspector__count mono" data-testid="inspector-changes-note"> {changes.note}</span>}{changes.lines.length === 0 && <span className="inspector__none" data-testid="inspector-diff-empty" title={NO_CHANGES()}>{t('ui.inspector.noneYet')}</span>}</Heading>
            {changes.lines.length > 0 && <DiffBlock lines={changes.lines} empty={NO_CHANGES()} label={t('ui.inspector.changesBy', { name: shown.name })} testId="inspector-diff" />}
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
