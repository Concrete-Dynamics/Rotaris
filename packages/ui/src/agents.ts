import { t } from '@rotaris/i18n';
import { contextPercent, DEFAULT_CONTEXT_CAPACITY, isBusy, presentationStatus, PRIMARY_VIEWS, RUN_AGENT_ID, type AgentRecord, type ConfigSnapshot, type EntryRoot, type SessionArtifactLink, type SessionRecord, type TranscriptRow, runSummaryText } from '@rotaris/contracts';
import { countNoun } from '@rotaris/kernel';
import { agentGroups, treeRows } from './agent-tree-rows.js';
import type { StatusDotState } from './design-system/core.js';
import type { SearchableOption } from './design-system/searchable-select.js';
import { PER_AGENT_TIMEOUT_LABEL, RUNTIME_CATEGORY_LABEL } from './settings/config-state.js';
import { AGENT_STATE_WORDS, RUN_STATUS_WORDS } from './state-words.js';

/**
 * The agent surfaces' pure rules (Part R): what the inspector follows (REQ-MONITOR-053), the run-level agent as a
 * surface presents it (REQ-MONITOR-057/058, REQ-MONITOR-274's pause rule), the chip states (REQ-MONITOR-060/062),
 * the cascade count (REQ-MONITOR-064), the table's order (REQ-MONITOR-036) and the noun agreement (REQ-SHELL-044).
 * Structure from docs/spec; nothing here renders.
 */

/**
 * REQ-MONITOR-063: Steer while running or waiting; Cancel while running, waiting or queued; Pop out always. A paused
 * agent's Cancel, which PD-ORCH-005 clause 16 (revision 4) makes available while its session rests, is decided by
 * `cancelOffered` before it reaches this rule, so a paused agent is offered neither here.
 */
export function inspectorEnablement(state: AgentRecord['presentationState'] | null): { steer: boolean; cancel: boolean; popOut: boolean } {
  if (state === null) return { steer: false, cancel: false, popOut: false };
  return { steer: state === 'running' || state === 'waiting', cancel: state === 'running' || state === 'waiting' || state === 'queued', popOut: true };
}

/**
 * Whether a surface offers Cancel for the shown agent: a live agent while its run is active (REQ-MONITOR-063); a `paused`
 * child while its session rests (`resting`, `runLevelResting`), since clause 16 of PD-ORCH-005 makes it cancellable then
 * — not while a run is active, when a `pausing` run is still bringing its agents to rest or a continue has not yet
 * resumed them — and never the run-level agent at rest, whose whole-iteration equivalent is clause 6's "Continue without
 * them" (OQ-101). The inspector, the Mission view and the Workspace's agents header decide by it; a persona window offers
 * Cancel always (REQ-SHELL-075(g)).
 */
export function cancelOffered(agent: Pick<AgentRecord, 'id' | 'presentationState'> | null, runActive: boolean, resting: boolean): boolean {
  if (agent === null) return false;
  if (agent.presentationState === 'paused') return resting && agent.id !== RUN_AGENT_ID;
  return runActive && inspectorEnablement(agent.presentationState).cancel;
}

/**
 * Why a surface's Cancel is not offered for the shown agent (`cancelOffered` false), one wording for the inspector and
 * the Mission view: nothing selected, which only the Mission view reaches and whose wording names the run its "Cancel
 * selection" cancels when the run row is selected (REQ-MONITOR-126); the run-level agent at rest, whose whole-iteration
 * equivalent is clause 6's "Continue without them" (PD-ORCH-005 clause 16, OQ-101); or any other agent, whose rule is
 * stated.
 */
export function cancelUnavailableReason(agent: Pick<AgentRecord, 'id' | 'presentationState'> | null): string {
  if (agent === null) return t('ui.agents.selectALiveAgentOrThe');
  if (agent.id === RUN_AGENT_ID && agent.presentationState === 'paused') return t('ui.agents.theRestingRunIsNotCancelled');
  return t('ui.agents.cancelIsEnabledWhileTheAgent');
}

/**
 * Whether the Workspace's agents header offers Steer for the selected agent: a live one — running, waiting or queued —
 * while its run is active. A paused agent is not live (PD-ORCH-005 clause 13, REQ-MONITOR-045, OQ-100), so it is offered
 * none, as the inspector offers none (`inspectorEnablement`). The header's `queued`, which the inspector's REQ-MONITOR-063
 * rule does not steer, is older than clause 13 and kept.
 */
export function steerOffered(agent: Pick<AgentRecord, 'presentationState'> | null, runActive: boolean): boolean {
  if (agent === null || !runActive) return false;
  const s = agent.presentationState;
  return s === 'running' || s === 'waiting' || s === 'queued';
}

/**
 * PD-ORCH-005 clauses 13 and 19 (OQ-100): the iteration's root resumes with its paused agents and the Continue action
 * counts it, so while the session rests with an iteration open — `paused` or `interrupted`, or in REQ-CHAT-008's
 * recovery state, which only the caller knows (`recovery`, required as `runLevelAgent`'s is, so no caller can leave
 * that state out and withhold the resting root or a paused child's Cancel) — the run-level agent presents as `paused`
 * too, the tree agreeing with the count. The one predicate for the composer's count (`WorkspaceView`'s `resumable`),
 * the resting root and a paused child's Cancel (`cancelOffered`'s `resting`, clause 16), so the three cannot drift
 * apart.
 */
export function runLevelResting(session: SessionRecord, recovery: boolean): boolean {
  const status = session.executionStatus;
  return session.resumable !== null && (status === 'paused' || status === 'interrupted' || (recovery && isBusy(status)));
}

/**
 * REQ-MONITOR-060/061 (live-run finding K1; the verifier's finding on its first repair): the run-level agent's tool set —
 * the live run's root-port resolution when there is one; else, while the agent is live, nothing (the port resolves in
 * `Run.iterate`, after the pre-flight, and a follow-up run is presented live from `starting` because it already holds
 * `runStartedAt` — the declared set stood in there until this repair, withheld tools included); else, with no live
 * instance, the persona's declared tools stand in (REQ-MONITOR-060).
 */
export function runLevelGrant(resolved: readonly string[], declared: readonly string[], live: boolean): string[] {
  if (resolved.length > 0) return [...resolved];
  return live ? [] : [...declared];
}

/**
 * REQ-MONITOR-043/057: the run itself is never a tree row, but the inspector, the Mission view and the persona
 * windows present the entry role as the run-level agent — its rows are the transcript's `agent`/`tool` rows named for
 * the entry persona or for any of the session's roots (`ownRow` with `SessionRecord.entryRoots`: a root resumed as the
 * entry role keeps its own persona's name, OQ-97). Its latest prompt reading is Part AH's `entryContext` (REQ-MONITOR-089) —
 * before that every root-level meter drew zero for a run that spawned no child, whatever the run had actually spent.
 * Its tools are `entryTools` (live-run finding K1, R-067): the set the live run's root port resolved, else — only with no
 * live instance — the entry persona's declared tools standing in (REQ-MONITOR-060, `runLevelGrant`), its called history and, while it runs, its active calls —
 * before that it drew "No tools resolved." beside a run that had made fifteen calls. Its tool-call count is the session's
 * `entryToolCalls` (REQ-MONITOR-044/052, acceptance A20, R-067): the roots' share of the persisted total plus the live root's
 * calls not counted yet — else, for a record with no projection, the total less the children's. The agent's own count, not
 * REQ-MONITOR-101's aggregate run count for the synthetic root: OQ-159 as ruled (R-071, `PD-MONITOR-003`). The total alone
 * read `0 tool calls` while the root's turn ran, since a root's calls then joined it only when its turn returned (each
 * joins as it completes since `PD-ORCH-008`).
 */
export function runLevelAgent(session: SessionRecord | null, entry: { readonly persona: string; readonly model: string; readonly reasoning: string; readonly tools: readonly string[] }, recovery: boolean): AgentRecord | null {
  if (!session || session.runStartedAt === null) return null;
  const resting = runLevelResting(session, recovery);
  // REQ-CHAT-008's recovery state with nothing to resume — a crash between iterations, or an explicit cancel accepted and
  // never carried out (OQ-103, R-067) — has no process behind its busy status: it is presented as the repair will leave
  // it (`interrupted` with nothing open, below), ended and not live, never as a live run offered Steer and Cancel.
  const busy = isBusy(session.executionStatus) && !resting && !recovery;
  const status = session.executionStatus;
  const presentationState: AgentRecord['presentationState'] = resting ? 'paused' : busy ? 'running' : status === 'completed' ? 'done' : status === 'failed' ? 'failed' : status === 'waiting' ? 'running' : 'cancelled';
  const childCalls = session.agents.reduce((n, a) => n + a.toolCalls, 0);
  return {
    id: RUN_AGENT_ID, name: entry.persona, givenName: entry.persona, persona: entry.persona, state: resting ? 'paused' : busy ? 'running' : presentationState === 'done' ? 'succeeded' : presentationState === 'failed' ? 'failed' : 'cancelled',
    presentationState, parentId: '', dependencies: [], activity: session.summary ? runSummaryText(session.summary.message) : '', model: runLevelModel(session, entry.model, busy), depth: 0, background: false, category: '',
    spawnedAt: session.runStartedAt, completedAt: busy || resting ? null : session.updatedAt, toolCalls: session.entryToolCalls ?? Math.max(0, session.toolCalls.total - childCalls), delegationTask: '',
    // REQ-MONITOR-086: the run-wide count, which the synthetic root shows (OQ-159 as ruled, R-071): the session's
    // maintained aggregate, the roots' own compressions included. Until 2026-10-02 it summed `session.agents`, which holds
    // the children alone, so a root's compressions were counted nowhere
    // (docs/archive/defects/the-inspector-and-a-persona-window-show-per-agent-metrics-without-the-compression-count.md).
    compressions: session.compressions,
    reasoning: (busy ? session.entrySettings?.reasoning : null) ?? entry.reasoning, contextUsed: session.entryContext.used, contextLimit: session.entryContext.limit > 0 ? session.entryContext.limit : DEFAULT_CONTEXT_CAPACITY, grantedTools: runLevelGrant(session.entryTools.resolved, entry.tools, busy),
    // The run-level agent's set is already `runLevelGrant`'s choice; no row records its grant (REQ-MCP-065 is per child).
    grantRecorded: false, calledTools: [...session.entryTools.called], activeTools: busy ? [...session.entryTools.active] : [], delegationSessionId: null, inheritedContext: '', live: busy,
    // Part S's evidence (REQ-MCP-065/114) is per child; the run-level agent carries none in this build.
    grantedMcp: {}, mcpServers: [],
    // PD-ORCH-005: the interruption belongs to a delegated agent's record; the synthetic run-level agent carries none.
    interruption: null,
    // REQ-MONITOR-117/119: the entry agent's own stall watch's figure, while its run is live.
    stalledSeconds: busy ? session.entryStalledSeconds : null,
    // PD-CONFIG-003 revision 3: the per-agent timeout bounds delegated agents; the run-level agent is never cut off by it.
    timedOut: null,
  };
}

/**
 * REQ-MONITOR-052 / REQ-MONITOR-066 / REQ-MONITOR-069: the model the run-level agent's Model names (the inspector's selector,
 * a persona window's read-only value) — while its run is live, the key the root's ladder cell runs on
 * (`SessionRecord.entryModelKey`), which a same-tier, unresponsive-model or pre-call move changes without touching the
 * configuration; else, or before the cell exists, the entry role's (`entryRole`: the configured key or the override in force).
 * Only the run-level agent reads it: the composer's chip and the strip's model item name what the next run starts with
 * (REQ-MONITOR-146, REQ-SHELL-043), so `entryRole` keeps its model. Until 2026-10-03 the inspector named the configured key
 * while the root ran on a candidate
 * (docs/archive/defects/the-inspector-names-the-configured-model-while-the-root-runs-on-a-same-tier-candidate.md).
 */
export function runLevelModel(session: Pick<SessionRecord, 'entryModelKey'>, entryModel: string, live: boolean): string {
  return live && session.entryModelKey !== null ? session.entryModelKey : entryModel;
}

/** The entry role as `runLevelAgent` draws it: its persona, model, reasoning and the declared tools that stand in for its grant. */
export interface EntryRole { readonly persona: string; readonly model: string; readonly reasoning: string; readonly tools: readonly string[]; /** PD-CHAT-017: the role's `thinking:` as stated, null when it states none — what the composer's reasoning chip shows. */ readonly rawReasoning?: string | null }
/**
 * The entry role as the run-level agent presents it (REQ-MONITOR-057/058): the persona the LATEST root runs or ran as —
 * while a run is live, the persona its root runs as (`SessionRecord.entryPersona`, passed as `live`); else the `persona` of
 * the transcript's last row a root authored, of any kind that names its author (`agent`, `tool`, `thinking`, `diff`: every
 * row a turn writes carries the persona and the name), no child's, preferring a row named for one of the session's roots
 * (`SessionRecord.entryRoots`, so a child's row that reaches the window before its record cannot pass for one); else
 * the configured default role the surface was handed (`configuredDefault`, `ConfigSnapshot.defaultPersona`), and only
 * with none at all — no snapshot, or a caller that predates the field — the literal `orchestrator`. Its model, reasoning
 * and declared tools (REQ-MONITOR-060's stand-in) come from the snapshot's role view, so the model and reasoning chips
 * read the role THIS fallback names; naming the wrong role there misdrew all three chips at once (see below).
 *
 * REQ-CHAT-006 / REQ-CHAT-009: the composer's three chips choose what the NEXT run starts with, so with no session and
 * no transcript they must name the role that run would start as — the configured `default_persona` (REQ-CONFIG-063)
 * — exactly as the permission-mode chip names the configured mode through `configuredMode`. A run started from this
 * window really does start as `default_persona` (the run host logs `entry <default_persona>` and the store records it as
 * the iteration's `root_persona`), so the literal `orchestrator` fallback showed a value no run would ever start with
 * and then appeared to 'jump' to the real one the moment a run began. Repaired 2026-11-08: the no-run reading was
 * `orchestrator` while the workspace stated `default_persona: architect`.
 *
 * The latest root, because the entry persona can change between runs (`default_persona` is read for every run, and
 * PD-ORCH-003 lets a plan cycle run fresh after an iteration), and the run-level agent's chips are the latest root's
 * (`entryToolsOf`: the live run's port and history, else the latest root's history): the name and the stand-in come from
 * the persona whose tools the chips show. The specification does not say which persona is drawn once the entry persona has
 * changed. The build proceeds under this with no question of its own: OQ-97's side note of 2026-10-01 records it as not
 * ruled, no requirement having been found against it, and OQ-97's own ruling does not reach it. Until 2026-10-01 the
 * FIRST root's `agent` row was read, so
 * after an iteration as `orchestrator` and a plan cycle as `reviewer` the inspector drew `orchestrator`'s tools with
 * `reviewer`'s calls marking them; the first repair read the last root's `agent` row alone, and a live root whose first
 * steps were tool calls was drawn as the previous root until its first text, and one that had written no row at all
 * until then too (the verifier's finding; docs/archive/defects/after-an-entry-persona-switch-the-run-level-agent-is-drawn-as-the-first-roots-persona.md).
 */
export function entryRole(roles: readonly Pick<ConfigSnapshot['roles'][number], 'role' | 'effectiveModel' | 'rawThinking' | 'declaredTools'>[], rows: readonly TranscriptRow[], agents: readonly Pick<AgentRecord, 'name'>[], roots: readonly Pick<EntryRoot, 'name'>[] = [], live: string | null = null, overrides: SessionRecord['modelOverrides'] = [], configuredDefault: string | null = null): EntryRole {
  const childNames = new Set(agents.map((a) => a.name));
  const rootNames = new Set(roots.map((r) => r.name));
  const candidates = rows.filter((r) => AUTHORED_KINDS.has(r.kind) && r.persona !== undefined && r.name !== undefined && !childNames.has(r.name));
  const latest = candidates.findLast((r) => rootNames.has(r.name!)) ?? candidates.at(-1);
  // REQ-CHAT-006/009 with REQ-CONFIG-063: the configured default role is the fallback, so a surface with no run and no
  // transcript names the role the NEXT run would start as. `'orchestrator'` remains only as the last resort for a caller
  // that holds no configuration at all (its own shipped default).
  const persona = live ?? latest?.persona ?? configuredDefault ?? 'orchestrator';
  const role = roles.find((r) => r.role === persona);
  // REQ-CHAT-006 / REQ-SESSION-026 / REQ-NOTIFY-089: a session-wide override of the configured key is what the next run starts
  // with, so the role names the key it runs on (`SessionRecord.modelOverrides`, already the end of the override chain).
  const configured = role?.effectiveModel ?? '';
  return { persona, model: modelInForce(configured, overrides), reasoning: role?.rawThinking ?? 'medium', rawReasoning: role?.rawThinking ?? null, tools: role?.declaredTools ?? [] };
}
/**
 * REQ-CHAT-006 / REQ-SESSION-026: the model key an agent configured on `configured` runs on — the override in force for it
 * (`SessionRecord.modelOverrides`), else the configured key itself.
 */
export function modelInForce(configured: string, overrides: SessionRecord['modelOverrides']): string {
  return overrides.find((o) => o.from === configured)?.to ?? configured;
}
/** The row kinds a turn writes under its agent's persona and name (`run/turn.ts`): the rows an agent authors. */
const AUTHORED_KINDS = new Set(['agent', 'tool', 'thinking', 'diff']);

/**
 * PD-ORCH-005 clauses 13 and 16 (OQ-100, OQ-101): what a surface drawing the run-level agent and a paused child's Cancel
 * asks, in one call — the run-level agent (`runLevelAgent`) and whether the session rests (`runLevelResting`), both from
 * the same REQ-CHAT-008 `recovery` fact, so the Workspace, the Mission view and a persona window cannot pass it to one and
 * not the other. With no entry role known the run-level agent is null, as the Workspace draws none.
 */
export function restingView(session: SessionRecord | null, entry: Parameters<typeof runLevelAgent>[1] | undefined, recovery: boolean): { readonly runLevel: AgentRecord | null; readonly resting: boolean } {
  return { runLevel: entry ? runLevelAgent(session, entry, recovery) : null, resting: session !== null && runLevelResting(session, recovery) };
}

/**
 * REQ-MONITOR-127 / REQ-MONITOR-130 (acceptance A35, OQ-165): the muted state word a surface draws for an agent. The agent
 * vocabulary (`PRESENTATION_CHILD_STATES`) has no `cancelling`, and `runLevelAgent` presents every busy status as
 * `running`, so a confirmed cancel of the run reached no word a persona window draws. The run-level agent is the run
 * (REQ-MONITOR-043), so while it is live and the shown session reads `cancelling` — a confirmed cancel's overlay, or the
 * stop's own record — its word is the run's, `cancelling`, a member of REQ-NOTIFY-048's vocabulary and no new word. A
 * child keeps the agent vocabulary: the engine settles children in the teardown, and no agent is shown cancelled by the
 * run's cancel before it does.
 */
export function agentStateLabel(agent: Pick<AgentRecord, 'id' | 'presentationState' | 'live'>, session: Pick<SessionRecord, 'executionStatus'> | null): string {
  if (agent.id === RUN_AGENT_ID && agent.live && session !== null && presentationStatus(session.executionStatus) === 'cancelling') return RUN_STATUS_WORDS.cancelling;
  return AGENT_STATE_WORDS[agent.presentationState];
}

const NOT_FOLLOWED_KINDS = new Set(['user', 'system', 'intent', 'verifier', 'diff']);

/**
 * REQ-MONITOR-071 / REQ-CHAT-069: whether `row` is `agent`'s own. A child's by its name. The run-level agent's by the entry
 * persona a surface knows it by, and by the name any of the session's roots carries (`SessionRecord.entryRoots`, PD-ORCH-005
 * clause 4 with OQ-97): a root resumed as the entry role keeps its own persona's name on its rows while the entry persona
 * is another, and matched by the entry persona alone its rows were never the run-level agent's
 * (docs/archive/defects/the-run-level-agent-is-known-by-its-entry-persona-alone.md). Never by a named row's persona: a child
 * of the entry persona writes that persona too.
 */
export function ownRow(row: TranscriptRow, agent: AgentRecord, roots: readonly EntryRoot[] = []): boolean {
  if (agent.id !== RUN_AGENT_ID) return row.name === agent.name;
  if (row.name === undefined) return row.persona === agent.persona;
  return row.name === agent.persona || roots.some((r) => r.name === row.name);
}

/**
 * REQ-MONITOR-053: with nothing selected, the agent that authored the latest row — scanning backwards past user,
 * intent, system and verifier rows and rows with unknown authorship. A row named for a child is that child; a row
 * the run-level agent owns (`ownRow`, by the entry persona or any root's name in `roots`), or one of the entry persona
 * no child is named for, is the run-level agent when one exists.
 */
export function followedAgent(rows: readonly TranscriptRow[], agents: readonly AgentRecord[], runLevel: AgentRecord | null, roots: readonly EntryRoot[] = []): AgentRecord | null {
  const byName = new Map(agents.map((a) => [a.name, a]));
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i]!;
    if (NOT_FOLLOWED_KINDS.has(row.kind)) continue;
    const name = row.name ?? '';
    if (name === '') continue;
    const child = byName.get(name);
    if (child) return child;
    if (runLevel && (ownRow(row, runLevel, roots) || row.persona === runLevel.persona)) return runLevel;
  }
  return null;
}

export type ChipState = 'active' | 'used' | 'not used';
/** The word a chip's state is drawn as; the state itself is a value the panel counts by. */
export const chipStateWord = (state: ChipState): string => (state === 'active' ? t('ui.agents.active') : state === 'used' ? t('ui.agents.used') : t('ui.agents.notUsed'));
/**
 * REQ-MONITOR-060/062: one chip per tool of the resolved set in the set's own order (the grant, else the persona's
 * declared tools), marked from the live and historical records. A state-only change leaves the list and its order
 * untouched by construction: the order is the set's, never the record's.
 */
export function chipStates(resolved: readonly string[], called: readonly string[], active: readonly string[]): { name: string; state: ChipState }[] {
  const activeSet = new Set(active);
  const calledSet = new Set(called);
  return resolved.map((name) => ({ name, state: activeSet.has(name) ? 'active' : calledSet.has(name) ? 'used' : 'not used' }));
}
/**
 * REQ-MCP-065 / REQ-MONITOR-060 (wired at the merge of Parts R and S): one chip per granted MCP tool of a server, the marks
 * matched prefix-tolerantly — a call logged under `<server>_<name>` (the collision prefix of REQ-MCP-057) still marks the
 * granted original name.
 */
export function mcpChipStates(server: string, granted: readonly string[], called: readonly string[], active: readonly string[]): { name: string; state: ChipState }[] {
  const matches = (set: readonly string[], name: string): boolean => set.includes(name) || set.includes(`${server}_${name}`);
  return granted.map((name) => ({ name, state: matches(active, name) ? 'active' : matches(called, name) ? 'used' : 'not used' }));
}
/** REQ-MCP-114: the fate of a carried server as one sentence of text (REQ-SHELL-149). */
export function mcpFateText(s: { readonly fate: 'connected' | 'dropped'; readonly reason?: string | undefined }): string {
  return s.fate === 'connected' ? t('ui.agents.connected') : s.reason ? t('ui.agents.droppedBecause', { reason: s.reason }) : t('ui.agents.dropped');
}
/**
 * REQ-MONITOR-049/060: the granted set, else the persona's declared tools stand in — but never for a LIVE run-level agent
 * (REQ-MONITOR-061; see `runLevelGrant`), whose empty set means its root port has not resolved yet, not that no grant was
 * recorded: the persona has a live instance, so REQ-MONITOR-060's stand-in does not apply, and a coordinator's declared set
 * holds the write, terminal and commit tools its policy withholds. A recorded grant is shown as it is, an empty one as no
 * native tool (`grantRecorded`, REQ-TOOLS-006): until 2026-10-01 an empty list read as no grant recorded, so a child whose
 * controls removed every native tool listed them all
 * (docs/archive/defects/a-grant-the-controls-left-empty-reads-as-no-grant-recorded.md).
 */
export function resolvedTools(agent: Pick<AgentRecord, 'id' | 'grantedTools' | 'grantRecorded' | 'live'>, declared: readonly string[]): string[] {
  if (agent.grantedTools.length > 0 || agent.grantRecorded) return [...agent.grantedTools];
  return agent.id === RUN_AGENT_ID && agent.live ? [] : [...declared];
}

/**
 * What cancelling an agent cancels with it — the set the engine ends, so the confirmation never understates it
 * (REQ-MONITOR-064/128): every descendant not yet finished, live or paused, through a finished one; for the run, its
 * every live or paused agent. Since clause 13 made a paused agent its own state rather than `queued`, a live agent's
 * cancel still ends its paused descendants (OQ-100), so counting them departs from REQ-MONITOR-064/128's "live"
 * descendants — a departure OQ-100 recorded and its ruling of 2026-10-06 confirmed (`PD-ORCH-005` clause 23, which
 * narrows REQ-MONITOR-064 and REQ-MONITOR-128). A paused child's is the same set: at rest
 * every unfinished descendant is paused, so it is the paused ones the at-rest cancel ends (PD-ORCH-005 clause 16,
 * OQ-101); while a run is still `pausing`, a persona window's cancel (REQ-SHELL-075(g)) reaches the live cancel, which
 * also ends a descendant whose in-flight call has not yet let it rest.
 */
export function cancelCascade(agents: readonly AgentRecord[], agent: Pick<AgentRecord, 'id'>): AgentRecord[] {
  const reached = (a: AgentRecord) => a.presentationState === 'paused' || a.presentationState === 'running' || a.presentationState === 'waiting' || a.presentationState === 'queued';
  if (agent.id === RUN_AGENT_ID) return agents.filter(reached);
  const out: AgentRecord[] = [];
  const walk = (parent: string) => { for (const a of agents) if (a.parentId === parent) { if (reached(a)) out.push(a); walk(a.id); } };
  walk(agent.id);
  return out;
}
/** The adjective a cascade's agents share (OQ-100): `live`, `paused`, or `live and paused` for a mix. */
export function cascadeKind(cascade: readonly Pick<AgentRecord, 'presentationState'>[]): string {
  const paused = cascade.filter((a) => a.presentationState === 'paused').length;
  return paused === 0 ? t('ui.agents.live') : paused === cascade.length ? t('ui.agents.paused') : t('ui.agents.liveAndPaused');
}

/**
 * REQ-MONITOR-126: the confirmation the run's cancel states, the one text every surface that cancels the whole run
 * shows. PD-ORCH-005 clause 3 keeps that cancel final, so "cannot be undone" stays true of it, from whichever surface asks
 * (clause 15).
 */
export const CANCEL_RUN_TEXT = () => t('ui.agents.cancellationCannotBeUndoneInThis');

/**
 * REQ-MONITOR-126 / REQ-MONITOR-128: what confirming a cancel states. For the run instance it is the run's own cancel,
 * which is final. For an agent it names that agent and gives one line per descendant cancelled with it — live, and the
 * paused ones its cancel also ends (`cancelCascade`, OQ-100 and OQ-101). The
 * Workspace and a persona window confirm through it, so the button REQ-SHELL-075(g) puts in the persona window can no
 * longer cancel unconfirmed (found by phase 5's third review).
 */
export function cancelConfirmation(agent: { readonly id: string; readonly name: string }, agents: readonly AgentRecord[]): { title: string; body: string; lines: string[]; confirmLabel: string; cancelLabel: string } {
  if (agent.id === RUN_AGENT_ID) return { title: t('ui.agents.cancelTheRun'), body: CANCEL_RUN_TEXT(), lines: [], confirmLabel: t('common.cancelTheRun'), cancelLabel: t('ui.agents.keepRunning') };
  const cascade = cancelCascade(agents, agent);
  // PD-ORCH-005 clause 16 (OQ-101): a paused child is confirmed naming it and one line per descendant cancelled with it —
  // paused at rest, and any a `pausing` run has not yet brought to rest; it is final (clause 3), and the rest of its
  // iteration still resumes.
  if (agents.find((a) => a.id === agent.id)?.presentationState === 'paused') {
    return { title: t('ui.agents.cancel', { name: agent.name }), body: cascade.length > 0 ? pausedCancelWith(cascadeKind(cascade)) : PAUSED_CANCEL_ALONE(), lines: cascade.map((a) => a.name), confirmLabel: t('ui.agents.cancel2', { name: agent.name }), cancelLabel: t('ui.agents.keepItPaused') };
  }
  return { title: t('ui.agents.cancel', { name: agent.name }), body: cascade.length > 0 ? t('ui.agents.itsDescendantsWillBeCancelledWith', { cascadeKind: cascadeKind(cascade) }) : t('ui.agents.theAgentWillBeCancelled'), lines: cascade.map((a) => a.name), confirmLabel: t('ui.agents.cancel2', { name: agent.name }), cancelLabel: t('ui.agents.keepRunning') };
}
/** PD-ORCH-005 clauses 3 and 16: what cancelling a paused child states — it will not resume; the rest of its iteration will. */
export const pausedCancelWith = (kind: ReturnType<typeof cascadeKind>): string => t('ui.agents.cancellationCannotBeUndoneTheAgent', { kind });
export const PAUSED_CANCEL_WITH = () => pausedCancelWith('paused');
export const PAUSED_CANCEL_ALONE = () => t('ui.agents.cancellationCannotBeUndoneTheAgent2');

/**
 * REQ-MONITOR-064's sentence over what cancelling cascades to (`cancelCascade`), empty when nothing does (REQ-SHELL-044's
 * noun agreement). The adjective names what is cascaded to: `live`, or — PD-ORCH-005 clauses 13 and 16, OQ-100/OQ-101 —
 * `paused`, or `live and paused` for a live agent some of whose descendants already rest.
 */
export function cascadeNote(cascade: readonly Pick<AgentRecord, 'presentationState'>[]): string {
  const count = cascade.length;
  if (count <= 0) return '';
  return t('ui.agents.cancellingCascadesToCountPluralOne', { count, cascadeKind: cascadeKind(cascade) });
}

/** REQ-MONITOR-274/276: pause is valid for the run-level selection only, while a run executes; the explanation is text. */
export const PAUSE_SELECT_RUN = () => t('ui.agents.pauseAppliesToTheWholeRun');
export const PAUSE_NO_RUN = () => t('ui.agents.pauseIsUnavailableBecauseNoActive');
export function pauseAvailability(selection: string | null, runActive: boolean, executionStatus: string | null): { enabled: boolean; reason: string } {
  if (!runActive) return { enabled: false, reason: PAUSE_NO_RUN() };
  if (selection !== RUN_AGENT_ID) return { enabled: false, reason: PAUSE_SELECT_RUN() };
  if (executionStatus === 'pausing') return { enabled: false, reason: t('ui.agents.thePauseIsInProgressThe') };
  return { enabled: true, reason: t('ui.agents.pausesTheWholeRunAfterIts') };
}

/** REQ-MONITOR-274/116 with PD-MONITOR-013: the agents in the order the tree draws them. */
export function tableOrder(agents: readonly AgentRecord[]): AgentRecord[] {
  return agentGroups(agents).flatMap((g) => g.rows.map((r) => r.agent));
}

/** PD-MONITOR-013: what a surface calls an agent — its task's title as the delegation worded it, else its canonical name. */
export function agentTitle(agent: Pick<AgentRecord, 'name' | 'givenName'>): string {
  return agent.givenName.trim() === '' ? agent.name : agent.givenName;
}

/** REQ-MONITOR-045/065/087: the ring's figures — percent of the limit, the threshold mark, the fill's band. */
export function ringFigures(used: number, limit: number, thresholdPercent: number): { percent: number; threshold: number; band: 'ok' | 'warn' | 'fail' } {
  const percent = contextPercent(used, limit);
  const threshold = Math.max(1, Math.min(100, Math.round(thresholdPercent)));
  const band = percent >= threshold ? 'fail' : percent >= threshold * 0.75 ? 'warn' : 'ok';
  return { percent, threshold, band };
}

/** REQ-SHELL-044: a count with a noun that agrees with it — the kernel's, so every package words a count one way. */
export { countNoun };

/**
 * REQ-MONITOR-050: the agents of one persona, the run-level agent first when it is that persona, the rest depth-first in
 * the order recorded. Not PD-MONITOR-013's order: a persona window draws them as tabs and falls back to the first, and
 * neither may move under a reader when an agent ends. The inspector's selector passes them through `tableOrder` itself.
 */
export function instancesOf(persona: string, agents: readonly AgentRecord[], runLevel: AgentRecord | null): AgentRecord[] {
  const own = treeRows(agents).map((r) => r.agent).filter((a) => a.persona === persona);
  return runLevel && runLevel.persona === persona ? [runLevel, ...own] : own;
}

/** One persona's part in a run: its agents, and the one a press on the persona shows. */
export interface InvolvedPersona { readonly persona: string; readonly agents: readonly AgentRecord[]; readonly lead: AgentRecord }
/**
 * PD-SHELL-017 clause 4, revision 4: the personas with an agent in this run, the run-level agent's first and the rest in the
 * tree's order (PD-MONITOR-013). The lead is a running agent where there is one, else the first in that order.
 */
export function involvedPersonas(agents: readonly AgentRecord[], runLevel: AgentRecord | null): InvolvedPersona[] {
  const byPersona = new Map<string, AgentRecord[]>();
  for (const a of [...(runLevel ? [runLevel] : []), ...tableOrder(agents)]) byPersona.set(a.persona, [...(byPersona.get(a.persona) ?? []), a]);
  return [...byPersona].map(([persona, own]) => ({ persona, agents: own, lead: own.find((a) => a.presentationState === 'running') ?? own[0]! }));
}

/**
 * PD-SHELL-017 clause 4, revision 3: the inspector's choices for one persona — `instancesOf` in the tree's order, each by its
 * title with its state (and elapsed time, `detail`) as the hint. Two agents of one title are told apart by canonical name.
 * `rechoosable` on a followed agent: choosing the row already shown is what pins it.
 */
export function instanceOptions(instances: readonly AgentRecord[], detail: (agent: AgentRecord) => string, rechoosable: string | null): SearchableOption[] {
  const runLevel = instances.filter((a) => a.id === RUN_AGENT_ID);
  const titles = instances.map(agentTitle);
  return [...runLevel, ...tableOrder(instances.filter((a) => a.id !== RUN_AGENT_ID))].map((a) => {
    const title = agentTitle(a);
    const label = titles.filter((t) => t === title).length > 1 ? `${title} (${a.name})` : title;
    return { value: a.id, label, hint: detail(a), ...(a.id === rechoosable ? { rechoosable: true } : {}) };
  });
}

/**
 * PD-SHELL-017 clause 3, revision 3: the model and reasoning the Run panel's switches show. While the run is live, what its
 * next iteration starts with (`SessionRecord.entrySettings`, an accepted switch included); else the entry role's.
 */
export function entryInForce(session: SessionRecord | null, entry: { readonly model: string; readonly rawReasoning?: string | null | undefined } | undefined, live: boolean): { readonly model: string; readonly reasoning: string | null } {
  const settings = live ? session?.entrySettings : undefined;
  return { model: settings?.model ?? (session === null ? entry?.model ?? '' : runLevelModel(session, entry?.model ?? '', live)), reasoning: settings?.reasoning ?? entry?.rawReasoning ?? null };
}

/**
 * REQ-MONITOR-071: the transcript rows an instance authored — by its name; the run-level agent's by the entry persona and
 * every name the session's roots carry (`ownRow`).
 */
export function rowsOf(rows: readonly TranscriptRow[], agent: AgentRecord, roots: readonly EntryRoot[] = []): TranscriptRow[] {
  return rows.filter((r) => !NOT_FOLLOWED_KINDS.has(r.kind) && ownRow(r, agent, roots));
}

/**
 * The names an agent's artifacts record it by: a child's canonical name; the run-level agent's entry persona and, for each
 * of the session's roots (`roots`), its persona and its canonical name — which its publishes and reads record
 * (REQ-LIBRARY-093) and which is not the entry persona for a persona the canonicaliser rewrites
 * (docs/archive/defects/the-run-level-agent-is-known-by-its-entry-persona-alone.md).
 */
function artifactNames(agent: Pick<AgentRecord, 'name'> & { readonly id?: string }, roots: readonly EntryRoot[]): string[] {
  return agent.id === RUN_AGENT_ID ? [agent.name, ...roots.flatMap((r) => [r.name, r.canonical])] : [agent.name];
}

/**
 * REQ-MONITOR-044/052/069 (live-run finding K1, R-067): an agent's artifact links — the ones it PRODUCED (the artifact's
 * producer is one of the names it is recorded by, `artifactNames`: a child's canonical name; the run-level agent's roots'
 * names, which its publishes record) and the ones it RECEIVED (one of those names among the artifact's consumers), each in
 * the session's creation order. A pure reading of the session's list, so every surface draws the same links.
 */
export function agentArtifacts(agent: Pick<AgentRecord, 'name'> & { readonly id?: string }, artifacts: readonly SessionArtifactLink[], roots: readonly EntryRoot[] = []): { readonly produced: SessionArtifactLink[]; readonly received: SessionArtifactLink[] } {
  const names = new Set(artifactNames(agent, roots));
  return { produced: artifacts.filter((a) => names.has(a.producer)), received: artifacts.filter((a) => !names.has(a.producer) && a.consumedBy.some((c) => names.has(c))) };
}
/** REQ-MONITOR-068 (live-run finding K1): the persona-wide card — every artifact any instance of the persona produced. */
export function personaArtifacts(instances: readonly (Pick<AgentRecord, 'name'> & { readonly id?: string })[], artifacts: readonly SessionArtifactLink[], roots: readonly EntryRoot[] = []): SessionArtifactLink[] {
  const names = new Set(instances.flatMap((a) => artifactNames(a, roots)));
  return artifacts.filter((a) => names.has(a.producer));
}

/**
 * REQ-ORCH-089 / REQ-MONITOR-119 (the repair of `a-stalled-child-is-never-shown-stalled.md`): the stalled badge's text — the
 * silence the agent's stall watch last found, in the elapsed figure's own form. The figure is the engine's, refreshed at
 * each evaluation, so it advances at the watch's cadence (REQ-MONITOR-117) rather than on the surface's clock; null draws
 * nothing. State is text as well as colour (REQ-SHELL-149).
 */
export function stalledText(seconds: number | null): string | null {
  // A no-break space: the figure never wraps away from its word (the live run's inspector broke `stalled` / `104s`).
  return seconds === null ? null : t('ui.agents.stalled', { seconds: String(Math.max(0, Math.floor(seconds))) });
}

/**
 * REQ-MONITOR-052/069: the meta line and the context line, the elapsed fallback an em-dash / a hyphen; a stalled agent says so.
 * Its `{state}` is `agentStateLabel`'s over the shown session (REQ-MONITOR-127/130, OQ-165's reading, ruled 2026-10-06 by R-071): the run-level agent
 * reads the run's `cancelling` while it is live and the session reads it, as a persona window does. Until 2026-10-01 the line
 * read `presentationState` alone, so beside the run header's `Cancelling…` it read `running`
 * (docs/archive/defects/the-inspector-meta-line-reads-the-run-level-agent-running-while-the-run-is-cancelling.md).
 */
/**
 * REQ-MONITOR-281 with REQ-MONITOR-086: the compression count the inspector's ring caption and a persona window's context card
 * draw beside the token and tool-call counts, labelled with its unit and on a line of its own, since REQ-MONITOR-052's meta
 * line and REQ-MONITOR-069's context line have fixed forms. The run-level agent's is the run-wide count (OQ-159's recorded
 * reading) and says so; a child's is its own.
 */
export function compressionLine(agent: AgentRecord): string {
  return `${t('ui.agents.compressionsPluralOneOther', { compressions: agent.compressions })} ${agent.id === RUN_AGENT_ID ? t('ui.agents.acrossTheRun') : t('ui.agents.ofThisAgentsContext')}`;
}

/**
 * PD-CONFIG-003 revision 3 (OQ-234): what a delegated agent cut off at its per-agent timeout shows, worded once here. The
 * tree row and the Mission-table row carry `TIMED_OUT_TAG` after the state (in the stalled tag's slot, which a terminal agent
 * never fills); the inspector, under its meta line, and the persona window's instance tab, under its state, carry
 * `timeoutLine`. The limit is the one the agent ran under, read from REQ-ORCH-088's error in its stored report
 * (`AgentRecord.timedOut`); the control's path is built from the labels Settings renders, so the two cannot drift.
 */
export const TIMED_OUT_TAG = () => t('ui.agents.timedOut');

/** The limit in words: "1 minute" or "<m> minutes" when it is a whole number of minutes, else "<N> seconds" ("1 second"). */
export function timeoutLimitText(seconds: number): string {
  if (seconds >= 60 && Number.isInteger(seconds / 60)) return t('ui.agents.secondsPluralOneOther', { seconds: seconds / 60 });
  return t('ui.agents.secondsPluralOneOther2', { seconds });
}

/** "Settings › Runtime › Per-agent timeout", from the nav rail's view label, the category's and the control's own. */
export function perAgentTimeoutPath(): string {
  const settings = PRIMARY_VIEWS.find((v) => v.id === 'settings')!.label;
  return [settings, RUNTIME_CATEGORY_LABEL(), PER_AGENT_TIMEOUT_LABEL()].join(' \u203a ');
}

/** The line: the limit, "while making progress" exactly when the report carries PD-ORCH-004's cut-off statement, and the control. */
export function timeoutLine(timedOut: NonNullable<AgentRecord['timedOut']>): string {
  return t('ui.agents.cutOffAtItsPerAgent', { timeoutLimitText: timeoutLimitText(timedOut.limitSeconds), makingProgress: String(timedOut.makingProgress), perAgentTimeoutPath: perAgentTimeoutPath() });
}

export function metaLine(agent: AgentRecord, session: Pick<SessionRecord, 'executionStatus'> | null, elapsed: string | null): string {
  const stalled = stalledText(agent.stalledSeconds);
  return `${agentStateLabel(agent, session)} · ${elapsed ?? '—'} · ${t('ui.agents.toolCalls', { toolCalls: agent.toolCalls })}${stalled === null ? '' : ` · ${stalled}`}`;
}

/**
 * REQ-SHELL-036's colour groups for an agent's presentation state (REQ-MONITOR-046's vocabulary), onto the design `StatusDot`'s
 * lifecycle family — the one mapping for every surface that draws an agent's dot (the tree, the Mission table and run row, the
 * inspector, a persona window). `running` → `run`, the only state that pulses (REQ-MONITOR-040); `waiting`, `queued` and
 * `paused` → `wait` (PD-ORCH-005 clause 13: a paused agent is the waiting family, never pulsing); `done` → `done`, so a done
 * agent is painted from `--rt-done` and no longer from `--rt-ok`, which resolves with `--rt-run` in every theme; `failed` and
 * `cancelled` → `fail`, the group REQ-MONITOR-169 counts them in; no agent → `idle`, REQ-SHELL-036's fifth group on
 * `--rt-info-500`. Until 2026-11-03 six call sites re-drew the dot by hand with five values of their own (the Overview audit of
 * 2026-11-02, item 4 and P2; `docs/archive/defects/the-agent-rows-hand-drawn-status-dot-paints-done-in-the-running-hue.md`).
 */
export function agentDotState(state: AgentRecord['presentationState'] | 'idle' | null | undefined): StatusDotState {
  switch (state) {
    case 'running': return 'run';
    case 'waiting': case 'queued': case 'paused': return 'wait';
    case 'done': return 'done';
    case 'failed': case 'cancelled': return 'fail';
    case 'idle': case null: case undefined: return 'idle';
  }
}
