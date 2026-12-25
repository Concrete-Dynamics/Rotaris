import { formatNumber, t } from '@rotaris/i18n';
import { Msg, useWorded } from './i18n.js';
import { DictationControl, type DictationHost } from './DictationControl.js';
import { insertTranscript } from './dictation.js';
import { caretLines } from './caret-lines.js'; // PD-CHAT-018
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { DELEGATION_STRATEGY_NAMES, isBusy, PERMISSION_PRESETS, type DelegationStrategyName, type MoneyStop, resolveTheme, RUN_AGENT_ID, THEME_NAMES, type AgentRecord, type ControlOp, type ImageAttachment, type ImageAttachmentInput, PROJECT_SETUP_SEND_REASON, PROJECT_SETUP_SUBMIT_DETAIL, PROJECT_SETUP_SUBMIT_HEADLINE, type InitializationStateView, type PermissionPreset, type PlanDecision, type QuestionAnswers, type SessionRecord, type TranscriptRow, type ModelContext } from '@rotaris/contracts';
import { CONTEXT_SIZE_DEFAULT, contextSizeChip } from './context-size.js';
import { projectSidebarSection } from './settings/project-init.js'; // Part AS
import { err, ok } from '@rotaris/kernel';
import {
  clampComposerHeight, composerAfterSubmission, composerChipReason, composerPlaceholderFor, composerReclaimsFocus, COMPOSER_DEFAULT_HEIGHT, COMPOSER_MIN_HEIGHT,
  draftErrorAfterWrite, DRAFT_PUBLISH_MS, DRAFT_WRITE_MS, formatDuration, historyDown, historyKeyApplies, historyUp, modelCallStartedAt, modelChipLabel, refusalAhead,
  pausePendingAfter, reasoningLabels, reasoningChoices, runStateOf, sendRefusal,
  type DraftWriteOutcome, type HistoryWalk, type PauseScope, type RunState,
} from './composer.js';
import { RunCompress, RunHeader, RunSwitches } from './RunHeader.js';
import { annotatedModelOptions } from './model-options.js';
import { NoticeBanner } from './Notice.js';
import { useCommandContext } from './AppShell.js';
import { commandById, describeWithShortcut, detectPlatform, type KeyboardPlatform } from './commands/registry.js';
import { ClearTranscriptControl } from './slash/controls.js'; // Part AO
import { buildCatalogue, type Reachable } from './slash/catalogue.js';
import { slashRoleColours, slashTokenSplit, slashTokenState } from './slash/highlight.js';
import { COMMAND_NOT_RUN_TITLE, defaultUnavailableReason, parseSlash, slashNameToken, slashOutcomeMessage, slashPopupShouldOpen } from './slash/parse.js';
import { SlashPopup, slashRowId } from './slash/SlashPopup.js';
import type { NewSessionOptions, SlashCommand, SlashContext, SlashOutcome } from './slash/types.js';
import { AgentTree } from './AgentTree.js';
import { agentTitle, cancelOffered, entryInForce, restingView, steerOffered } from './agents.js';
import { Inspector, type PersonaEntry } from './Inspector.js';
import { useShellState } from './shell-state.js';
import { DelegationHeader, ThreadTabs, scopedRows, threadState, threadedRows, type Acknowledger, type TranscriptScope } from './TranscriptSurface.js';
import { TranscriptPane } from './transcript/TranscriptPane.js';
import { TerminalToolbarControl } from './terminal/host.js'; // Part AL2 — the slot's control (one import line; the slot rule names the slot line only, reported in the handoff)
import type { DisplayCaps } from './transcript/project.js';
import type { TrailerRow } from './transcript/types.js';
import type { TranscriptSurface } from './transcript/Row.js';
import { TodoPane, type TodoEdit } from './TodoPane.js';
import { addImageFiles, composerTokenEstimate } from './attachments.js';
import { STRATEGY_HINTS, STRATEGY_LABELS } from './strategy-labels.js';
import { fitStrip, measureStrip, STRIP_FIT_UNMEASURED, type StripDensity, type StripFit } from './strip-density.js'; // PD-CHAT-001 revision 5
import { MoneyChip, type MoneyChipProps } from './MoneySlider.js'; // PD-ORCH-021
import { PlanGate } from './PlanGate.js';
import { QuestionForm } from './QuestionStepper.js';
import './attachments.css';
import { AgentCancelConfirm } from './AgentCancelConfirm.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { bothPanelsFit, INSPECTOR_BOUNDS, INSPECTOR_DIVIDER_NAME, panelGeometry, RUN_PANEL_BOUNDS, RUN_PANEL_DIVIDER_NAME, storedPaneWidth } from './panel-widths.js';
import { Button as DesignButton, Input as DesignInput, PaneDivider, PopoverMenu, SearchableSelect as DesignSearchableSelect, SendPill as DesignSendPill, StripActionButton, TextArea as DesignTextArea, layoutContractAttributes, type SearchableOption, type UiLayoutContract } from './design-system/index.js';

// Part AA: the row helpers moved to `transcript/Row.tsx`, the ONE row renderer, and are exported from the package
// root through that module alone (`TranscriptRows.tsx` is deleted). Re-exporting them here as well would make the
// name ambiguous across two `export *` sources and silently drop it — the merge defect Parts X and Y met.

/**
 * The Workspace view's conversation surface, at the point the mechanism has
 * reached: the transcript rows the replica holds and the composer
 * (REQ-CHAT-001, -003, -004, -005, -011, -012); `user`, `agent`, `system`,
 * `tool` (REQ-CHAT-060/061) and `diff` (REQ-CHAT-050) rows, an unsettled row
 * shown as still growing; the trailer rows for pending approvals
 * (REQ-CHAT-051); the stop control of REQ-SESSION-186 while a run is busy;
 * the permission-mode selector of REQ-TOOLS-077, strictest-first, with a
 * confirmation before `autonomous`. Structure from docs/spec; language from
 * docs/design/system. Not here yet: thinking rows, folding, the display caps,
 * search, paging on scroll, the draggable divider (REQ-CHAT-010).
 */
export interface WorkspaceViewProps {
  readonly session: SessionRecord | null;
  readonly rows: readonly TranscriptRow[];
  readonly onSubmit: (text: string, attachments: readonly ImageAttachmentInput[]) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /**
   * REQ-SESSION-186: the stop control — first activation graceful, the second forces. PD-ORCH-005 clause 3: a stop
   * brings the run to rest and its unfinished agents resume on a continue, so it asks no confirmation; a forced stop is a
   * stop (PD-ORCH-005 clause 15).
   */
  readonly onStop: (force: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /**
   * REQ-MONITOR-126/127 and REQ-MONITOR-009: the confirmed cancel of the whole run — the reserved run id's, which
   * PD-ORCH-005 clause 3 keeps final; every confirmed "Cancel the run?" is that cancel (clause 15). Absent, the surface
   * offers no run-level cancel.
   */
  readonly onCancelRun?: (() => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** REQ-TOOLS-077 / REQ-MONITOR-150: forwarded to the running session; applies from the next tool call. */
  readonly onSetMode?: ((mode: PermissionPreset) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** REQ-MONITOR-009 / REQ-ORCH-133: cancel one child from the tree's run header. */
  readonly onCancelAgent?: ((id: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** For the tree's elapsed labels; the surface's own clock, never a run's. */
  readonly nowIso?: string | null | undefined;
  /** OQ-455: the microphone; absent where a window offers none. */
  readonly dictation?: DictationHost | undefined;
  /** REQ-CHAT-035/037: the queue during a run — create, edit, remove; the panel shows the session's QUEUED prompts. */
  readonly onQueue?: ((text: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  readonly onEditQueued?: ((id: string, text: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  readonly onRemoveQueued?: ((id: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** REQ-CHAT-090: the optimistic pane writes through to the source named by the published plan. */
  readonly onEditTodo?: ((edit: TodoEdit) => Promise<{ ok: true; value?: string } | { ok: false; reason: string }>) | undefined;
  /** REQ-MONITOR-123/125: pause the whole run; continue a paused session from the composer. */
  readonly onPause?: (() => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** PD-ORCH-005 clause 6: `withoutPaused` continues without the agents the rest left paused; resuming them is the default. */
  readonly onContinue?: ((opts?: { readonly withoutPaused?: boolean }) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /**
   * REQ-ORCH-153/154 (ADR-0062): the plan gate's two entries. `onPlanEdit` records the user's text and approves
   * nothing; `onPlanDecision` carries one of exactly three answers with the changes `revise` hands to the next
   * cycle. The gate draws only when both are given, so a surface with no route to the run host shows no answers it
   * cannot deliver.
   */
  readonly onPlanEdit?: ((text: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  readonly onPlanDecision?: ((decision: PlanDecision, changes: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /**
   * REQ-ORCH-152: the run-start mode, offered "both where a run is started in the desktop interface and in the
   * settings interface". This control and the start dialog's write the same key (`runtime.run_start_mode`,
   * REQ-CONFIG-476) through the same scoped per-field path; neither holds a mode of its own, so the setting is
   * persistent and one value governs whichever surface the user next starts from.
   */
  readonly runStartMode?: 'auto' | 'plan' | undefined;
  readonly onSetRunStartMode?: ((mode: 'auto' | 'plan') => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /**
   * PD-ORCH-019 clause 10 (REQ-ORCH-025: the override is "chosen in the desktop interface where the run is started"): the
   * delegation strategy the next run takes. This control and Settings write the same key (`rotaris.delegation_strategy`);
   * neither holds a strategy of its own.
   */
  readonly delegationStrategy?: DelegationStrategyName | undefined;
  readonly onSetDelegationStrategy?: ((strategy: DelegationStrategyName) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /**
   * PD-ORCH-021 clause 9: the money slider's chip — the session's stop (or the default it follows), the default, the snapshot's
   * levers, and the choice. Absent, the strip draws no chip.
   */
  readonly profile?: { names: readonly string[]; inherited: string | null; choice: string | null | undefined; choose: (value: string | null | undefined) => void } | undefined;
  readonly money?: (Omit<MoneyChipProps, 'live' | 'onChoose'> & { readonly onChoose: (stop: MoneyStop) => Promise<{ ok: true } | { ok: false; reason: string }> }) | undefined;
  /** REQ-MONITOR-133/137: steer one live agent (`run` for the entry role). */
  readonly onSteer?: ((agentId: string, text: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** REQ-MONITOR-142/144: the run header's model and reasoning switch, next-iteration changes. */
  readonly onSetModel?: ((model: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  readonly onSetReasoning?: ((level: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /**
   * OQ-188's ruling (PD-MONITOR-004 revision 2 clause 1): the wait header's keep waiting in an out-of-quota wait — a retry of the wait it
   * names (agent and attempt) on the waiting pair's key, never a switch of model (`setModel` marked `keepWaiting`).
   */
  readonly onKeepWaiting?: ((retry: { readonly model: string; readonly agent: string; readonly attempt: number }) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  readonly models?: readonly string[] | undefined;
  /** REQ-CHAT-171/172: explicit capability declarations for the model selection surface. */
  readonly imageInputModels?: readonly string[] | undefined;
  /** Part R — the inspector (REQ-MONITOR-050..067): the configured personas, the entry role's facts for the run-level agent, the compression threshold. */
  readonly personas?: readonly PersonaEntry[] | undefined;
  readonly entry?: { readonly persona: string; readonly model: string; readonly reasoning: string; readonly tools: readonly string[]; readonly rawReasoning?: string | null | undefined } | undefined;
  /** PD-CHAT-017: the levels each model offers, keyed as `models` is (`ConfigSnapshot.modelReasoning`). */
  readonly modelReasoning?: Readonly<Record<string, readonly string[]>> | undefined;
  readonly compressionThresholdPercent?: number | undefined;
  /** REQ-SHELL-073 / REQ-MONITOR-072: a tree click selects (the shared selection) and, with the preference on, the caller opens the window; `key` moves select only. */
  readonly onSelectAgent?: ((id: string | null, source?: 'click' | 'key') => void) | undefined;
  /** PD-CHAT-015: the scope the transcript opens in — the run's own conversation unless a surface says otherwise (the row proof opens on every row). */
  readonly initialScope?: TranscriptScope | undefined;
  /** REQ-SHELL-072/073, REQ-MONITOR-137: open or raise the persona window; `focusSteer` when the inspector's Steer asked for it. */
  readonly onOpenPersona?: ((agent: AgentRecord, focusSteer: boolean) => void) | undefined;
  /** REQ-LIBRARY-140 / REQ-CHAT-042 (Part X): the composer's Stash control — pushes the TRIMMED composer text and clears the composer. */
  readonly onStash?: ((text: string) => void) | undefined;
  /** REQ-LIBRARY-140: the transcript toolbar's "Apply stash (n)"; the count is live, and the control is drawn only where an opener exists. */
  readonly stashCount?: number | undefined;
  readonly onOpenStash?: (() => void) | undefined;
  /** REQ-LIBRARY-137: a prompt that was sent or queued is front-inserted into the history; nothing else is. */
  readonly onRecordPrompt?: ((text: string) => void) | undefined;
  /** REQ-CHAT-165 (Part Z): the next older span, fetched off the interface thread; false when the load failed. */
  readonly onPageOlder?: ((beforeIndex: number) => Promise<boolean>) | undefined;
  /** REQ-CHAT-165: the first recorded row is among those held, which is distinguishable from a failed load. */
  readonly reachedOldest?: boolean | undefined;
  /** REQ-CHAT-067: the tool-grouping display preference, default ON, from the desktop preference store. */
  readonly groupTools?: boolean | undefined;
  /** REQ-CHAT-166: the four display caps, from the workspace `agents.yaml` `display` section. */
  readonly displayCaps?: DisplayCaps | undefined;
  /** Part AA — REQ-CHAT-076: `http(s)` links open in the system browser through `shell.openExternal`; without an opener a link is inert (ADR-0051). */
  readonly onOpenLink?: ((href: string) => void) | undefined;
  readonly onReadAttachment?: ((attachment: ImageAttachment) => Promise<string | null>) | undefined;
  /** Part AA — REQ-CHAT-075/076: a copy or an open is acknowledged when it works and reported when it does not; this window's own stack (ADR-0049). */
  readonly onAcknowledge?: Acknowledger | undefined;
  /** Part AA — REQ-CHAT-167 (`display/showReasoning`) and REQ-CHAT-067 (`display/autoCollapseTools`), both default OFF. */
  readonly showReasoning?: boolean | undefined;
  readonly autoCollapseTools?: boolean | undefined;
  /**
   * Part AB — REQ-CHAT-008: the persisted session claims busy but no local run exists. Decided upstream by the ONE
   * liveness predicate (REQ-SESSION-171, `Sessions.list`'s `stale`), never by this view guessing from silence.
   */
  readonly needsRecovery?: boolean | undefined;
  /**
   * Part AB — REQ-CHAT-007's second limb: an unanswered project-setup prompt gates execution. **Nothing in this
   * build can set it**: the only project setup that exists is Part T's code-intelligence setup (REQ-MCP-099/112),
   * a settings-category action that gates nothing. The refusal is implemented and unreachable, and that is recorded.
   */
  readonly projectSetupPending?: boolean | undefined;
  /** Part AS — REQ-WORKSPACE-113: the nine values the Project section reads, and the one control that opens the dialog. */
  readonly initialization?: InitializationStateView | null | undefined;
  readonly onOpenProjectSetup?: (() => void) | undefined;
  /** Part AB — REQ-CHAT-009: whether the model options have arrived, which is not the same as there being any. */
  readonly modelsLoaded?: boolean | undefined;
  /**
   * Part AB — REQ-CHAT-009: the chip is labelled `mode: <name>`, and with no session loaded the name is the
   * CONFIGURED mode (REQ-CONFIG-288's "the next run starts from it"), not a placeholder — the chip chooses what
   * the next run starts with, so it must name what that would be.
   */
  readonly configuredMode?: string | undefined;
  /** Part AB — REQ-CHAT-006/009: the three chips that choose what the NEXT run starts with (Tier A, REQ-CONFIG-441). */
  /**
   * PD-CONFIG-021 clause 2: the entry role the next run starts with, where that is not `entry` (the role the transcript's agents
   * ran as): under a run profile the chips name its values, and `nextRunReason` says why none can be named or chosen. Null: the
   * profile's values are not known, and none is named. `nextRunRefusal`: the reason, where it is one a start would be refused for.
   */
  readonly nextEntry?: WorkspaceViewProps['entry'] | null;
  /** PD-MONITOR-014: the size chosen for this session (null follows the default), the default, and what each model takes. */
  readonly contextSize?: { readonly chosen: number | null; readonly configured?: number | undefined; readonly models: Readonly<Record<string, ModelContext>>;
    readonly onChoose: (size: number | null) => Promise<{ ok: true } | { ok: false; reason: string }> } | undefined;
  readonly nextRunReason?: string | null | undefined;
  readonly nextRunRefusal?: string | null | undefined;
  readonly onSetNextPersona?: ((persona: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  readonly onSetNextModel?: ((model: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  readonly onSetNextReasoning?: ((level: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** Part AB — REQ-CHAT-016: the workspace's prompt history, newest first (REQ-LIBRARY-137's list). */
  readonly history?: readonly string[] | undefined;
  /** Part AB — REQ-CHAT-014 (200 ms) and REQ-SHELL-159 (400 ms): two debounces over one keystroke stream, never chained. */
  readonly draft?: string | undefined;
  readonly onPublishDraft?: ((text: string) => void) | undefined;
  /**
   * PD-CHAT-011 (OQ-467): the store write may answer — a draft past the contract's bound is refused, and the composer then
   * raises the refusal in its error line (`draftErrorAfterWrite`). A write that answers nothing is not reported.
   */
  readonly onWriteDraft?: ((text: string) => void | Promise<DraftWriteOutcome>) | undefined;
  /** Part AB — REQ-CHAT-010 / REQ-SHELL-069: the transcript/composer divider, persisted per user under `panels/workspace/state`. */
  readonly composerHeight?: number | undefined;
  readonly onComposerHeight?: ((sizes: readonly [number, number]) => void) | undefined;
  /** PD-SHELL-017 revision 2 / REQ-SHELL-069: the Run panel's and the inspector's widths as stored per user, 0 for a folded one; and the change, to be stored. */
  readonly panelWidths?: readonly [number, number] | undefined;
  readonly onPanelWidths?: ((widths: readonly [number, number]) => void) | undefined;
  /** Part AC — REQ-CHAT-098/103 (098 superseded by PD-CHAT-002): clicking a trailer row opens the question stepper or raises the approval dialog. */
  readonly onOpenTrailer?: ((trailer: TrailerRow) => void) | undefined;
  /** PD-CONFIG-014 revision 3: the Undo on a `configure` set's transcript row. */
  readonly onUndoConfigChange?: TranscriptSurface['undoConfigChange'];
  /** PD-ORCH-019 clause 9: the workflow row's Stop. */
  readonly onStopWorkflow?: TranscriptSurface['stopWorkflow'];
  /** PD-CHAT-002: submission and cancellation callbacks for the docked question form. */
  readonly onAnswerQuestions?: ((requestId: string, answers: QuestionAnswers) => Promise<{ delivered: boolean }>) | undefined;
  readonly onCancelQuestions?: ((requestId: string) => void) | undefined;
  /**
   * Part AN — what the slash catalogue needs that this view cannot reach through its other props (REQ-CHAT-028..033,
   * REQ-CHAT-159). Every member is optional: a command whose member is absent stays LISTED and is unavailable with the
   * reason the catalogue states, so the composer never offers what the window cannot carry out (REQ-SHELL-048).
   * Nothing passes it yet — the renderer is not this part's file — and the handoff carries the ready-to-paste block.
   */
  readonly slash?: SlashHost | undefined;
  /**
   * REQ-NOTIFY-071 / ADR-0048 (the 401 note's part B): the followed session's non-modal re-authentication prompt, drawn
   * IN FLOW as the view's own row between the run header and the transcript — beside the continuing run (OQ-181), taking
   * its height from the transcript, overlaying no control. The renderer root holds the prompts and passes the one for
   * the session this view shows; `null` when none is open, and the row is then zero high.
   */
  readonly reauthPrompt?: ReactNode;
}

/** Part AN — see `WorkspaceViewProps.slash`. */
export interface SlashHost {
  readonly sideChat?: (question: string) => void; // PD-CHAT-020
  /** REQ-CHAT-159 `/theme`: the registered theme names (default: the built-in three) and the settings domain's setter. */
  readonly themes?: readonly string[] | undefined;
  readonly setTheme?: ((name: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** REQ-CHAT-159 `/logout`: the configured provider ids, in the catalog's order, and the provider domain's sign-out. */
  readonly providers?: readonly string[] | undefined;
  readonly logout?: ((provider: string) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /**
   * PD-ORCH-023 `/goal`: the goal of the session this window follows (or the one held for the session its next prompt
   * starts), and the setter that writes it; null clears. The host resolves which session, as it does for every gesture.
   */
  readonly goal?: string | null | undefined;
  readonly setGoal?: ((goal: string | null) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** REQ-CHAT-029/030 `/compress` and `/clear`: the two control ops the run host arms (Part AO). (Until 2026-10-13: "with no arm until Part AO".) */
  readonly control?: ((op: 'forceCompression' | 'clearTranscript') => Promise<{ ok: true; value?: string } | { ok: false; reason: string }>) | undefined;
  /** REQ-CHAT-031 `/new` under PD-SHELL-019: the next message starts a new session, with no dialog; `/new worktree` holds an isolated worktree for it. */
  readonly newSession?: ((options?: NewSessionOptions) => Promise<{ ok: true } | { ok: false; reason: string }>) | undefined;
  /** REQ-CHAT-031 `/resume` and `/sessions`: the session browser (REQ-SHELL-126). */
  readonly openSessions?: (() => void) | undefined;
  /** REQ-CHAT-031 `/worktree`: the worktree dialog, and whether a git service exists for this workspace. */
  readonly openWorktree?: (() => void) | undefined;
  readonly hasGit?: boolean | undefined;
  /**
   * REQ-CHAT-021's persistent notice. ADR-0049 keeps the ONE persistent notice in main and offers a renderer no command
   * to publish into it; while that command is owed, the composer draws the notice itself with the shell's own
   * `NoticeBanner` (see `runSlash`). Given this, it is routed there instead.
   */
  readonly raiseNotice?: ((notice: { readonly title: string; readonly message: string }) => void) | undefined;
  /**
   * REQ-WORKSPACE-073 (ADR-0063): force-load a skill for the current session. Answered by the run host through
   * main, so the refusal "Skills are disabled. Enable them in Settings." comes from the process that read the
   * saved configuration rather than from a projection the composer happens to hold.
   */
  readonly forceLoadSkill?: ((name: string) => Promise<{ ok: true; marked?: boolean } | { ok: false; reason: string }>) | undefined;
  /** REQ-CHAT-034: bumped after a rescan or a hand-loaded skill, so the typeable commands list exactly the rescanned set. */
  readonly skillsRevision?: number | undefined;
  /**
   * REQ-CHAT-162: `/skill <path>` — loading a skill from a typed path, on REQ-WORKSPACE-057's rules. It is also
   * where that requirement's DIRECTORY form stays reachable, since REQ-WORKSPACE-151's chooser cannot offer both
   * on Windows or Linux (OQ-59).
   */
  readonly loadSkillFile?: ((path: string) => Promise<{ ok: true; name: string; marked?: boolean } | { ok: false; reason: string }>) | undefined;
  /**
   * REQ-CHAT-162: `/skills` — the discovered skills listed into the followed session's transcript as one saved
   * system row. Main names the session; the run host writes the row through that session's own writer.
   */
  readonly listSkills?: (() => Promise<{ ok: true; count: number } | { ok: false; reason: string }>) | undefined;
}

/** REQ-CHAT-074 / REQ-SHELL-049: the search control's accessible name, the command's own label. */
export const SEARCH_TRANSCRIPT_LABEL = () => t('ui.workspaceView.searchTranscript');
/**
 * REQ-CHAT-074: the transcript toolbar's search control — the way in to the pane's search panel for a reader who does
 * not know the chord. The chord shown is the registry's own (REQ-SHELL-049), formatted for the host (REQ-SHELL-057/058).
 */
export function TranscriptSearchControl({ onOpen, platform = detectPlatform() }: { readonly onOpen: () => void; readonly platform?: KeyboardPlatform }) {
  const description = describeWithShortcut(SEARCH_TRANSCRIPT_LABEL(), commandById('transcript.search')?.shortcut, platform);
  return (
    <DesignButton type="button" className="btn btn-ghost btn-compact transcript__search-open" aria-label={SEARCH_TRANSCRIPT_LABEL()}
      aria-description={description} title={description} data-testid="transcript-search-open" onClick={onOpen}>
      <i className="ph ph-magnifying-glass" aria-hidden="true" />
    </DesignButton>
  );
}
/** REQ-LIBRARY-140: the toolbar control's exact label, with its live count. */
export function applyStashLabel(count: number): string {
  return t('ui.workspaceView.applyStash', { count });
}
/**
 * REQ-CHAT-044: an entry going into a non-empty composer is appended after one blank line; into an empty one it
 * replaces the text. Pure, so the rule is checkable without a DOM.
 */
export function composeWithStashed(current: string, incoming: string): string {
  return current === '' ? incoming : `${current}\n\n${incoming}`;
}

/**
 * REQ-CHAT-015 with REQ-CHAT-044 — defect C2-1, repaired 2026-09-11. The stored draft arrives over a command round
 * trip while a prompt loaded from the Library arrives two animation frames after the view switch, so either can land
 * first and the order is not the schedule's to promise. What this fixes is that NEITHER order discards text:
 *
 *   - into a composer nothing has touched, the draft is adopted exactly as it was stored;
 *   - into a composer holding only what an external load put there, the draft is composed BEFORE it on
 *     REQ-CHAT-044's one-blank-line terms — which is the same string the other order already produced, so the two
 *     orders stop being distinguishable to a user;
 *   - into a composer the user has typed into, the draft is NOT adopted, because that would overwrite live typing,
 *     which is the rule REQ-CHAT-015 was always read as stating and the one part of this that has not changed.
 *
 * `null` means leave the composer alone. Pure, so the order a race decides is checkable without a DOM.
 */
export function adoptDraft(current: string, loaded: string | null, draft: string | undefined): string | null {
  if (draft === undefined || draft === '') return null;
  if (current === '') return draft;
  if (loaded !== null && current === loaded) return composeWithStashed(draft, current);
  return null;
}

const NARROW_QUERY = '(max-width: 1179px)';

/** PD-SHELL-017 revision 2: the widths the two panels are stored under (`--rt-run-panel-width`, `--rt-inspector-width`); a stored 0 is a folded panel. */
export const RUN_PANEL_WIDTH = RUN_PANEL_BOUNDS.defaultSize;
export const INSPECTOR_WIDTH = INSPECTOR_BOUNDS.defaultSize;
/**
 * PD-SHELL-017 revision 2, clause 5: below this window width the two panels do not both stand beside the work — with
 * both docked the work column fell to 480 px at 1180 (the first review of the revision). The Run panel docks and the
 * inspector is the drawer on its side, until the window is this wide. The figure counts the sidebar at its minimum; a
 * sidebar the user widened leaves the Workspace under `BOTH_DOCKED_MIN_WIDTH` at this width too, and `bothPanelsFit`
 * keeps the inspector the drawer there (the review of PR 174).
 */
export const BOTH_DOCKED_FROM = 1400;
const BOTH_DOCKED_QUERY = `(max-width: ${BOTH_DOCKED_FROM - 1}px)`;

/** PD-SHELL-017: the Run panel never scrolls sideways; the live-run controls at its head are held inside it (`RunHeader.tsx`). */
const RUN_PANEL_LAYOUT = { id: 'run-panel', relations: [{ kind: 'viewport-scroll', axis: 'x', expected: false }] } satisfies UiLayoutContract;

/**
 * REQ-MONITOR-051: below 1180 px the inspector and the agents panel are overlay drawers, one open at a time.
 *
 * **The eighty-third defect, repaired 2026-09-11, and both halves of the repair are the defect.** `matchMedia`
 * returns a NEW `MediaQueryList` on every call, so building it during render gave the effect a dependency that
 * changed on every render: the listener was torn down and re-attached continuously, and a `change` delivered
 * while nothing was attached was gone. Worse, `matches` was read ONCE, to seed the state — so a lost event was
 * lost for ever. Measured: at 1000 px wide `matchMedia('(max-width: 1179px)').matches` reported `true` while the
 * component still rendered the wide layout, at the very size REQ-MONITOR-051 says the workspace must stay usable.
 * A listener armed by hand in the same window received the event, so the platform was never at fault.
 *
 * The list is now made once, and the effect RE-READS it when it attaches. The second half is what makes a missed
 * event survivable: state that is only ever written by an event cannot recover from one that never arrives.
 */
function useNarrow(media: string = NARROW_QUERY): boolean {
  const query = useMemo(() => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(media) : null), [media]);
  const [narrow, setNarrow] = useState(query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const on = () => setNarrow(query.matches);
    on();
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, [query]);
  return narrow;
}

/** REQ-CHAT-036/037: the queued messages panel, above the composer, hidden while the queue is empty. */
function QueuePanel({ prompts, onEdit, onRemove, onError }: { prompts: SessionRecord['queuedPrompts']; onEdit?: WorkspaceViewProps['onEditQueued']; onRemove?: WorkspaceViewProps['onRemoveQueued']; onError: (m: string | null) => void }) {
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  if (prompts.length === 0) return null;
  const save = async () => {
    if (!editing || !onEdit) return;
    const original = prompts.find((p) => p.id === editing.id)?.content ?? '';
    // REQ-CHAT-037: emptied text reverts; unchanged text is a no-op.
    if (editing.text.trim() === '' || editing.text === original) { setEditing(null); return; }
    const r = await onEdit(editing.id, editing.text);
    setEditing(null);
    onError(r.ok ? null : r.reason);
  };
  return (
    <section className="queue" aria-label={t('ui.workspaceView.queuedMessages')}>
      <div className="queue__head"><span>{t('ui.workspaceView.queuedMessages2', { n: prompts.length })}</span><span className="queue__hint" title={t('ui.workspaceView.sentAfterTheCurrentIterationFinishes')}>{t('ui.workspaceView.sentAfterCurrentIteration')}</span></div>
      <ul className="queue__list">
        {prompts.map((p) => (
          <li key={p.id} className="queue__row" data-prompt-id={p.id}>
            {editing?.id === p.id ? (
              <>
                <DesignInput className="input queue__editor" aria-label={t('ui.workspaceView.editQueuedMessage')} value={editing.text} onChange={(e) => setEditing({ id: p.id, text: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save(); } if (e.key === 'Escape') setEditing(null); }} />
                <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={() => { void save(); }}>{t('common.save')}</DesignButton>
              </>
            ) : (
              <>
                <span className="queue__text" title={p.content}>{p.content}</span>
                {onEdit && <DesignButton type="button" className="btn btn-ghost btn-compact" onClick={() => setEditing({ id: p.id, text: p.content })}>{t('common.edit')}</DesignButton>}
                {onRemove && <DesignButton type="button" className="btn btn-ghost btn-compact" onClick={() => { void onRemove(p.id).then((r) => onError(r.ok ? null : r.reason)); }}>{t('common.delete')}</DesignButton>}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** REQ-MONITOR-137: the steer card — a text for one live agent. */
function SteerDialog({ target, onSteer, onClose }: { target: { id: string; name: string }; onSteer: NonNullable<WorkspaceViewProps['onSteer']>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    if (text.trim() === '') { setError(t('ui.workspaceView.steeringIsUnavailableForThisRun')); return; }
    const r = await onSteer(target.id, text);
    if (r.ok) onClose(); else setError(r.reason);
  };
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog steer" role="dialog" aria-modal="true" aria-labelledby="steer-title">
        <h2 id="steer-title" className="dialog-title">{t('ui.workspaceView.steer', { name: target.name })}</h2>
        <p className="dialog-body">{t('ui.workspaceView.theTextReachesTheAgentAt')}</p>
        <DesignTextArea className="input" aria-label={t('ui.workspaceView.steeringText')} rows={3} value={text} autoFocus onChange={(e) => setText(e.currentTarget.value)} />
        {error && <p className="composer__error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <DesignButton type="button" className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</DesignButton>
          <DesignButton type="button" className="btn btn-primary" onClick={() => { void send(); }}>{t('ui.workspaceView.steer2')}</DesignButton>
        </div>
      </div>
    </div>
  );
}

/**
 * REQ-CHAT-004: the four placeholders, first condition wins, each word for word.
 *
 * **Two defects of the built version are repaired here (Part AB) and the falsified readings kept beside them.**
 * (1) String (1) read "Run active — the composer unlocks when it ends…", which is not one of the four the
 * requirement lists AND says the opposite of REQ-CHAT-006 and REQ-CHAT-156 — the composer does not lock while a
 * run is active; it queues. (2) The second condition was unreachable: both it and the first were computed from
 * `session !== null && isBusy(status)`, so a session busy with no local run took branch (1). The distinction is
 * REQ-CHAT-008's recovery condition, and it now comes in as `localRunActive` rather than being derived twice.
 */
export function composerPlaceholder(session: SessionRecord | null, localRunActive: boolean, busy = localRunActive): string {
  return composerPlaceholderFor(session !== null, localRunActive, busy);
}
/** PD-ORCH-005 clauses 6 and 19: the Continue action states how many agents will resume — the open iteration's root, which resumes with them, and every unfinished agent. */
export function resumeCountText(agents: number): string {
  return agents === 1 ? t('ui.workspaceView.m1AgentWillResume') : t('ui.workspaceView.agentsWillResume', { agents });
}

/**
 * PD-ORCH-005 clauses 3, 5, 6 and 19: what declining does — the paused agents end `cancelled`, which cannot be undone, and
 * the open iteration's task is taken up again by a new iteration's root. A count of one is the root alone, which no
 * agent record names as cancelled.
 */
export function declineText(agents: number): string {
  const others = agents - 1;
  const ended = others === 0 ? '' : t('ui.workspaceView.thePausedAgentsEndCancelledAnd', { others });
  return t('ui.workspaceView.theOpenIterationClosesAndIts', { ended });
}

const ACTION_WORDS = {
  get 'Queue'() { return t('ui.workspaceView.queue'); }, get 'Continue run'() { return t('ui.workspaceView.continueRun'); }, get 'Start run'() { return t('ui.workspaceView.startRun'); },
  get 'Stop run'() { return t('ui.workspaceView.stopRun'); }, get 'Force stop'() { return t('ui.workspaceView.forceStop'); },
};
/** REQ-CHAT-005: the primary action states the mode; `Queue` needs a LOCAL run, not merely a busy session. */
export function composerAction(session: SessionRecord | null, localRunActive: boolean): 'Queue' | 'Continue run' | 'Start run' {
  if (localRunActive) return 'Queue';
  return session ? 'Continue run' : 'Start run';
}
/** REQ-SESSION-186: the control says which of the two the next activation will do. */
export function stopLabel(stopPending: boolean): string {
  return stopPending ? t('ui.workspaceView.forceStop') : t('ui.workspaceView.stopRun');
}
/** REQ-ORCH-014: the transient status, then the classified one in its place — the category identifier exact, never colour alone. */
export function intentStatusText(intent: SessionRecord['intent']): string | null {
  if (!intent) return null;
  if (intent.phase === 'classifying') return t('ui.workspaceView.classifyingIntent');
  const extras = [
    ...(intent.carried_over ? [t('ui.workspaceView.continuedFromThePreviousRun')] : []),
    ...(intent.fallback ? [`fallback${intent.reason ? `: ${intent.reason}` : ''}`] : []),
  ];
  return t('ui.workspaceView.intent', { category: intent.category, value: extras.length > 0 ? ` (${extras.join('; ')})` : '' });
}
/**
 * `m:ss` / `h:mm:ss` of a remaining span, never negative. Part AB moved the arithmetic to `composer.ts`, where
 * REQ-CHAT-158's run-timing indicator also reads it: the two render the same shape and one implementation is
 * what stops them drifting apart.
 */
export function formatRemaining(seconds: number): string {
  return formatDuration(seconds);
}
/**
 * REQ-NOTIFY-263: the run header's wait text — the run is waiting on a provider limit; the provider and the model;
 * whether the provider is marked exhausted (REQ-NOTIFY-088); the remaining time counted down against the surface's
 * own clock, or that the run resumes only when the user decides. Every state is text as well as colour.
 */
export function waitHeaderText(wait: NonNullable<SessionRecord['wait']>, nowMs: number): { headline: string; timing: string; remainingS: number | null } {
  const headline = t('ui.workspaceView.waitingOnAProviderLimitProvider', { provider: wait.provider, model: wait.model, agent: wait.agent, exhausted: String(wait.exhausted), attempt: wait.attempt });
  if (wait.resumeAt === null) return { headline, timing: t('ui.workspaceView.resumesOnlyWhenYouDecide'), remainingS: null };
  const remainingS = Math.max(0, Math.ceil((Date.parse(wait.resumeAt) - nowMs) / 1000));
  return { headline, timing: t('ui.workspaceView.resumesAutomaticallyIn', { formatRemaining: formatRemaining(remainingS) }), remainingS };
}

/**
 * REQ-MONITOR-194 / REQ-MONITOR-303: the change-model list of the wait header. Every configured key, as the selector has
 * always listed them (which list the picker offers — REQ-MONITOR-193's same-tier candidates or REQ-NOTIFY-074's — was
 * OQ-186, ruled 2026-10-06 for this full list, `PD-MONITOR-004`); a key whose pair the session recorded out of quota (`wait.excluded`) is listed in place,
 * never hidden, with the reason as its hint. It stays choosable — no `unavailableReason`, which would grey it out — since
 * choosing it explicitly is what clears the exclusion (REQ-MONITOR-194, the run's `setEntryModel` through
 * `ResilienceMemory.clearExhausted`; in a quota wait on that very pair, a retry on it).
 */
export function waitModelOptions(models: readonly string[], excluded: readonly string[]): SearchableOption[] {
  return [{ value: '', label: t('ui.workspaceView.chooseAModel') }, ...annotatedModelOptions(models, excluded)];
}

/**
 * OQ-188's ruling (R-071, PD-MONITOR-004 revision 2): what the wait header's keep waiting does. In the wait that never auto-resumes
 * (`resumeAt` null: a pair the provider reported out of quota) it retries the waiting pair now — `setModel` with its key,
 * marked as keep waiting and naming the wait it answers by agent and attempt (`onKeepWaiting`, the run's `keepWaiting`): a
 * retry of that pair alone, its exclusion cleared (REQ-MONITOR-194/303), no override, no other parked agent moved — where a
 * key names it and the header can send one. Once a retry was sent for the wait shown (`sent`) a further press sends nothing:
 * the header stays drawn for that wait until the next snapshot, and a second send would answer a wait already resolved. In
 * the timed wait it acknowledges and sends nothing: its timer retries when the provider's interval ends (REQ-MONITOR-192,
 * REQ-NOTIFY-087), and an earlier retry would meet the same limit. Until 2026-10-06 it acknowledged in both, so an
 * out-of-quota wait stayed parked until the user changed model or cancelled; until repair round 1 the retry was a plain
 * `setModel`, which moved every other parked agent onto the waiting pair, and a double-click switched the entry model.
 */
export function keepWaitingAction(wait: NonNullable<SessionRecord['wait']>, canSend: boolean, sent: boolean): { readonly kind: 'retry'; readonly key: string; readonly agent: string; readonly attempt: number } | { readonly kind: 'sent' } | { readonly kind: 'acknowledge' } {
  if (wait.resumeAt !== null || wait.modelKey === null || !canSend) return { kind: 'acknowledge' };
  return sent ? { kind: 'sent' } : { kind: 'retry', key: wait.modelKey, agent: wait.agent, attempt: wait.attempt };
}

/**
 * The wait as the user sees it (REQ-NOTIFY-263, REQ-ORCH-091 d): the header and its exactly three choices, here and on no
 * other surface — keep waiting (`keepWaitingAction`: in the out-of-quota wait a retry of the waiting pair now, through
 * `onKeepWaiting` with its key and the wait's agent and attempt, saying "Retrying <key> now." and sending once per wait; in
 * the timed wait an acknowledgement that changes nothing), change model
 * (every configured model, pinned through `setModel`, REQ-NOTIFY-089; the pairs held out of quota annotated,
 * `waitModelOptions`, REQ-MONITOR-194/303), cancel the run — the confirmed
 * "Cancel the run?", which sends the reserved run id, the explicit cancel, never the stop (PD-ORCH-005 clause 15).
 * The countdown ticks once a second on the surface's own clock, as the Overview's runtime label does.
 */
function WaitHeader({ wait, models, onSetModel, onKeepWaiting, onCancel }: { wait: NonNullable<SessionRecord['wait']>; models: readonly string[]; onSetModel?: WorkspaceViewProps['onSetModel']; onKeepWaiting?: WorkspaceViewProps['onKeepWaiting']; onCancel?: (() => void) | undefined }) {
  const [now, setNow] = useState(() => Date.now());
  // Whether a keep-waiting retry is in flight or accepted for the wait this header was drawn for; the header remounts per
  // wait (its key at the render site), so a new wait starts clean. A ref, so two presses in one frame see the first.
  const retrySent = useRef(false);
  const [choosing, setChoosing] = useState(false);
  // The keep-waiting line: "Still waiting." for an acknowledgement, "Retrying <key> now." for a retry sent (OQ-188); null before.
  const [acknowledged, setAcknowledged] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // A new wait (or a refusal) remounts the header through its key at the render site, so the local choices start clean.
  const text = waitHeaderText(wait, now);
  return (
    <div className="wait-header" role="status" aria-live="polite" data-exhausted={wait.exhausted ? '1' : '0'} data-remaining={text.remainingS === null ? '' : String(text.remainingS)} data-agent={wait.agent}>
      <div className="wait-header__text">
        <span className="wait-header__headline">{text.headline}</span>
        <span className="wait-header__timing mono">{text.timing}</span>
        {wait.reason && <span className="wait-header__reason text-secondary">{wait.reason}</span>}
        {wait.rejection && <span className="wait-header__rejection" role="alert">{wait.rejection}</span>}
        {acknowledged && !wait.rejection && <span className="wait-header__ack text-secondary">{acknowledged}</span>}
        {error && <span className="composer__error" role="alert">{error}</span>}
      </div>
      <div className="wait-header__actions" aria-label={t('ui.workspaceView.waitChoices')}>
        <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={() => {
          setChoosing(false);
          const action = keepWaitingAction(wait, onKeepWaiting !== undefined, retrySent.current);
          if (action.kind === 'sent') return;
          if (action.kind === 'acknowledge' || onKeepWaiting === undefined) { setAcknowledged(t('ui.workspaceView.stillWaiting')); return; }
          retrySent.current = true;
          setAcknowledged(t('ui.workspaceView.retryingNow', { key: action.key }));
          void onKeepWaiting({ model: action.key, agent: action.agent, attempt: action.attempt }).then((r) => {
            setError(r.ok ? null : r.reason);
            if (!r.ok) { setAcknowledged(null); retrySent.current = false; }
          });
        }}>{t('ui.workspaceView.keepWaiting')}</DesignButton>
        {onSetModel && models.length > 0 && (choosing ? (
          <DesignSearchableSelect className="input select" ariaLabel={t('ui.workspaceView.changeModel')} value="" autoFocus
            filterPlaceholder={t('common.filterModels')}
            options={waitModelOptions(models, wait.excluded)}
            onChange={(v) => { if (v !== '') void onSetModel(v).then((r) => { setError(r.ok ? null : r.reason); setChoosing(false); }); }} />
        ) : (
          <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={() => { setAcknowledged(null); setChoosing(true); }}>{t('ui.workspaceView.changeModel')}</DesignButton>
        ))}
        {onCancel && <DesignButton type="button" className="btn btn-danger btn-compact" onClick={onCancel}>{t('common.cancelTheRun')}</DesignButton>}
      </div>
    </div>
  );
}
/*
 * REQ-CHAT-051's trailer rows were drawn here as `ApprovalTrailerRow`, appended by the view after the recorded
 * rows. They are now computed by ADR-0046 step 4 (`transcript/project.ts`, `trailerRows`) and are DisplayRows like
 * any other, which is what makes them appear identically on the whole-state and the incremental paths
 * (REQ-MONITOR-230) and searchable by REQ-CHAT-074 rather than invisible to it.
 */

/**
 * Part AB — REQ-CHAT-006/007: a control that is disabled MUST publish its reason through **both** its tooltip
 * and its accessible description; "greying the control alone does not satisfy this". One component owns both,
 * so a control cannot acquire one and not the other. The description is a `visually-hidden` element referenced
 * by `aria-describedby`, which is the form every assistive technology in use reads; `title` is the tooltip.
 *
 * PD-CHAT-001 revision 2 (the composer's docked strip, R-040 choice B): the same shell in the strip's
 * borderless form — `strip` switches the class from the chip row's `chip-control` to the strip, and the
 * pickers inside switch their own trigger shell through their `strip` prop. Test ids, reasons, values,
 * options, callbacks and enablement are untouched: the same control wearing two shells.
 */
function ChipShell({ id, label, reason, testId, children, strip = false }: { id: string; label: string; reason: string | null; testId: string; children?: ReactNode; strip?: boolean }) {
  return (
    <div className={strip ? 'strip-control' : 'chip-control'} data-testid={testId} data-disabled={reason === null ? '0' : '1'}>
      <span className="visually-hidden" id={`${id}-reason`}>{reason ?? ''}</span>
      {children ?? <span className="chip-control__label">{label}</span>}
    </div>
  );
}

/**
 * REQ-CHAT-009's selector chips. Each states the current choice and offers the alternatives through
 * the searchable picker, so a long model or persona list narrows by typing instead of scrolling.
 * A disabled chip carries the reason twice (REQ-CHAT-006/007) through `ChipShell`.
 * PD-CHAT-001's icon clause: an icon may carry the name where the spec fixes it as an accessible name, so the
 * visible `persona:` / model prefix becomes an icon and the label text rides hidden.
 * PD-CHAT-001 revision 2: `strip` renders the picker's borderless strip trigger instead of the bordered
 * chip — same value, options, reason and callback; the strip shell reads its icon and display labels here.
 */
function SelectorChip({ id, testId, label, ariaLabel, value, options, reason, onChoose, icon, stripIcon, stripLabels, stripCompact, filterPlaceholder = t('ui.workspaceView.filter'), emptyText = t('ui.workspaceView.noMatches') }: {
  id: string; testId: string; label: string; ariaLabel: string; value: string; options: readonly string[]; reason: string | null;
  onChoose: (value: string) => void; icon?: string | undefined; stripIcon?: string | undefined; stripLabels?: Readonly<Record<string, string>> | undefined;
  stripCompact?: boolean | undefined; filterPlaceholder?: string | undefined; emptyText?: string | undefined;
}) {
  return (
    <ChipShell id={id} label={label} reason={reason} testId={testId} strip={stripIcon !== undefined}>
      {stripIcon === undefined
        ? (icon !== undefined
          ? <i className={`ph ${icon} chip-control__icon`} aria-hidden="true" />
          : <label className="chip-control__label" htmlFor={id}>{label}</label>)
        : null}
      <DesignSearchableSelect
        id={id} className="input select chip-control__select" ariaLabel={ariaLabel} value={value} disabled={reason !== null}
        title={stripIcon === undefined ? reason ?? t('ui.workspaceView.chosenForTheNextRun') : stripIconTitle(ariaLabel, value, reason)} aria-describedby={`${id}-reason`}
        filterPlaceholder={filterPlaceholder} emptyText={emptyText}
        options={options.length === 0 ? [{ value: '', label: '—' }] : options.map((o) => ({ value: o, label: o }))}
        onChange={(v) => { if (v !== '') onChoose(v); }}
        strip={stripIcon === undefined ? undefined : { icon: stripIcon, labels: stripLabels, iconOnly: stripCompact === true ? true : undefined }}
      />
    </ChipShell>
  );
}

/** REQ-CHAT-007's dual channel, applied to the compact icon: the tooltip names control and choice. */
export function stripIconTitle(ariaLabel: string, valueText: string, reason: string | null): string {
  return reason ?? `${ariaLabel}: ${valueText}.`;
}

/**
 * PD-CHAT-001's value chip: the current choice visible at rest (icon + value), the alternatives in a
 * press-revealed popover. Used for the small fixed sets — reasoning effort, permission mode and the
 * run-start mode; persona and model keep `SelectorChip`, their lists too long for a menu.
 *
 * REQ-CHAT-006/007 govern unchanged: a disabled chip carries its reason through both the tooltip and
 * the accessible description, which `ChipShell` publishes and the chip references. The accessible name
 * carries the spec's wording ("Reasoning effort for the next run"); the visible value is the choice
 * alone ("High"), which is the narrowing the directive makes.
 * PD-CHAT-001 revision 2: `strip` renders the menu's borderless strip trigger instead of the bordered
 * chip — same value, options, reason and callback; the strip shell reads its icon and display labels here.
 * PD-CHAT-001 revision 3: `stripCompact` shortens the trigger to its icon behind the strip's
 * `data-compact` state — the panel still lists every option with the current choice checked, and the
 * tooltip names control and choice through `stripIconTitle`.
 */
function PopoverChip({ id, testId, ariaLabel, value, options, reason, icon, labels, hints, onChoose, strip = false, stripCompact = false, wave }: {
  id: string; testId: string; ariaLabel: string; value: string; options: readonly string[]; reason: string | null;
  icon: string; labels?: Readonly<Record<string, string>> | undefined; hints?: Readonly<Record<string, string>> | undefined;
  onChoose: (value: string) => void; strip?: boolean; stripCompact?: boolean;
  /** PD-ORCH-020 clause 8: the value whose name is drawn as a moving wave of the product's colours while it is the choice. */
  wave?: string | undefined;
}) {
  const shown = labels?.[value] ?? value;
  return (
    <ChipShell id={id} label={ariaLabel} reason={reason} testId={testId} strip={strip}>
      <PopoverMenu
        anchorRef={undefined}
        ariaLabel={ariaLabel}
        aria-describedby={`${id}-reason`}
        icon={icon}
        // The strip's trigger words the value through `labels`; the menu marks its choice by the value itself.
        value={strip ? value : shown}
        className={wave === value ? 'is-wave' : undefined}
        disabled={reason !== null}
        title={strip ? stripIconTitle(ariaLabel, shown, reason) : reason ?? t('ui.workspaceView.chosenForTheNextRun')}
        options={options.map((o) => ({ value: o, label: labels?.[o] ?? o, hint: hints?.[o] }))}
        onChoose={onChoose}
        strip={strip ? { labels, iconOnly: stripCompact ? true : undefined } : undefined}
      />
    </ChipShell>
  );
}

/*
 * Part AN: the run header — REQ-CHAT-158's timing indicator, REQ-CHAT-008's label and REQ-CHAT-078's live-run
 * selectors — moved to `RunHeader.tsx` unchanged, so Part AO can add REQ-CHAT-078's "Compress context" there.
 */

/**
 * Part AN — the active theme's name, read from the document root where `applyTheme` writes it, and re-read when it
 * changes; REQ-CHAT-027's four colours are derived from the theme's own tokens (`slashRoleColours`) and so must follow it.
 */
function useThemeName(): string {
  const read = () => (typeof document === 'undefined' ? 'rotaris-dim' : document.documentElement.dataset['theme'] ?? 'rotaris-dim');
  const [name, setName] = useState(read);
  useEffect(() => {
    if (typeof MutationObserver !== 'function' || typeof document === 'undefined') return;
    const observer = new MutationObserver(() => setName(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return name;
}

/**
 * REQ-TOOLS-077: strictest-first; `autonomous` needs an explicit confirmation; declining restores the previous
 * selection. PD-CHAT-001: the three presets open in a press-revealed popover behind one value chip instead of an
 * always-drawn segmented row; the confirmation dialog and the "enabled in EVERY run state" rule (REQ-CHAT-006)
 * govern unchanged. The visible value is the mode alone; the label text REQ-CHAT-009 fixes rides as the
 * accessible name, and the per-preset sentences stay as each option's tooltip through the popover's title.
 * PD-CHAT-001 revision 2: `strip` renders the menu's borderless strip trigger and the
 * borderless shell instead of the chip row's — same presets, dialog, values and callbacks.
 * PD-CHAT-001 revision 3: `stripCompact` shortens the trigger to its icon behind the strip's
 * `data-compact` state — the tooltip names control and choice through `stripIconTitle`, because an
 * icon alone states nothing.
 */
function ModeSelector({ current, enabled, onSetMode, strip = false, stripCompact = false }: { current: PermissionPreset | null; enabled: boolean; onSetMode: (m: PermissionPreset) => Promise<{ ok: true } | { ok: false; reason: string }>; strip?: boolean; stripCompact?: boolean }) {
  const [confirming, setConfirming] = useState<PermissionPreset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const apply = async (m: PermissionPreset) => {
    setConfirming(null);
    const r = await onSetMode(m);
    setError(r.ok ? null : r.reason);
  };
  const shown = current ?? 'default';
  return (
    <div className={strip ? 'strip-control' : 'mode chip-control'} data-testid="chip-mode" aria-label={t('common.permissionMode')}>
      <span className="visually-hidden" data-testid="chip-mode-label">{t('ui.workspaceView.mode', { current: current ?? t('ui.workspaceView.default') })}</span>
      <PopoverMenu
        ariaLabel={t('ui.workspaceView.permissionModeStrictestFirst')}
        aria-describedby="chip-mode-reason"
        icon="ph-shield-check"
        value={shown}
        title={strip ? stripIconTitle(t('common.permissionMode'), shown, null) : enabled
          ? t('ui.workspaceView.switchTheActiveRunsModeFrom')
          : t('ui.workspaceView.writeTheConfiguredPermissionModeThe')}
        options={PERMISSION_PRESETS.map((m) => ({
          value: m,
          label: m,
          hint: m === 'autonomous' ? t('ui.workspaceView.runsWithoutAsking') : m === 'ask' ? t('ui.workspaceView.asksPerToolCall') : t('ui.workspaceView.deniesByDefault'),
        }))}
        onChoose={(m) => { if (m === 'autonomous') setConfirming(m); else void apply(m as PermissionPreset); }}
        strip={strip ? { iconOnly: stripCompact ? true : undefined } : undefined}
      />
      {/* REQ-CHAT-007's dual channel: the mode chip never disables, so the description carries the tooltip's sentence. */}
      <span className="visually-hidden" id="chip-mode-reason">{enabled
        ? t('ui.workspaceView.switchTheActiveRunsModeFrom')
        : t('ui.workspaceView.writeTheConfiguredPermissionModeThe')}</span>
      {error && <span className="composer__error" role="alert">{error}</span>}
      {confirming && (
        <div className="dialog-backdrop" role="presentation">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="mode-confirm-title">
            <h2 id="mode-confirm-title" className="dialog-title">{t('ui.workspaceView.runWithoutAsking')}</h2>
            <p className="dialog-body">{t('ui.workspaceView.inAutonomousModeTheAgentRuns')}</p>
            <div className="dialog-actions">
              <DesignButton type="button" className="btn btn-secondary" autoFocus onClick={() => setConfirming(null)}>{t('ui.workspaceView.keepCurrentMode')}</DesignButton>
              <DesignButton type="button" className="btn btn-danger" onClick={() => { void apply(confirming); }}>{t('ui.workspaceView.switchToAutonomous')}</DesignButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export { STRATEGY_HINTS, STRATEGY_LABELS } from './strategy-labels.js';

export function WorkspaceView({ profile, session, rows, initialScope, onSubmit, onStop, onCancelRun, onSetMode, onCancelAgent, nowIso = null, panelWidths, onPanelWidths, onQueue, onEditQueued, onRemoveQueued, onEditTodo, onPause, onContinue, onPlanEdit, onPlanDecision, runStartMode = 'auto', onSetRunStartMode, onSteer, onSetModel, onSetReasoning, onKeepWaiting, models = [], modelReasoning = {}, imageInputModels = [], personas = [], entry, compressionThresholdPercent = 60, onSelectAgent, onOpenPersona, onStash, stashCount = 0, onOpenStash, onRecordPrompt, onPageOlder, reachedOldest = false, groupTools = true, displayCaps, onOpenLink, onReadAttachment, onAcknowledge, showReasoning = false, autoCollapseTools = false, needsRecovery = false, projectSetupPending = false, initialization = null, onOpenProjectSetup, modelsLoaded = false, configuredMode, nextEntry, nextRunReason = null, nextRunRefusal = null, onSetNextPersona, onSetNextModel, onSetNextReasoning, history = [], draft, onPublishDraft, onWriteDraft, composerHeight, onComposerHeight, onOpenTrailer, onUndoConfigChange, onAnswerQuestions, onCancelQuestions, slash, reauthPrompt = null, delegationStrategy = 'orchestrator', onSetDelegationStrategy, contextSize, money, onStopWorkflow, dictation}: WorkspaceViewProps) {
  const [sourcesFor, setSourcesFor] = useState<string | null>(null);
  const [text, setText] = useState(draft ?? '');
  // PD-CHAT-015: whose transcript is shown — the run's own conversation first. REQ-CHAT-069's "This task" needs a
  // selected agent, and without one it is the run's.
  const [scope, setScope] = useState<TranscriptScope>(initialScope ?? 'run');
  // The thread lines' row objects, held from one projection to the next so an unchanged line is the same object
  // (`threadedRows`); a cache of derived rows, never a fact the view draws from.
  const [heldThreads] = useState(() => new Map<string, TranscriptRow>());
  const [error, setError] = useState<string | null>(null);
  /** REQ-WORKSPACE-112: a keyboard refusal carries its recovery control beside the two-sentence error. */
  const [setupSubmitRefused, setSetupSubmitRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attachments, setAttachments] = useState<ImageAttachmentInput[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [stopRequested, setStopRequested] = useState(false);
  const [confirming, setConfirming] = useState<'cancelRun' | 'decline' | { agent: { id: string; name: string } } | null>(null);
  const [steering, setSteering] = useState<{ id: string; name: string } | null>(null);
  const [pausePending, setPausePending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  /**
   * REQ-CHAT-004/005/006/008 (Part AB): `busy` is what the persisted session claims; `runActive` is a run this
   * instance actually owns. They differ in exactly one case — REQ-CHAT-008's synthetic recovery state — and the
   * composer's mode, its placeholder, its primary action and its chips all read the one they mean rather than
   * both reading the same predicate, which is how the second placeholder became unreachable.
   */
  const sessionBusy = session !== null && isBusy(session.executionStatus);
  const runActive = sessionBusy && !needsRecovery;
  const runState: RunState = runStateOf(session?.executionStatus ?? null, needsRecovery);
  // REQ-MONITOR-296: the accepted pause's pending mark ends with the run that accepted it (`pausePendingAfter`). Derived
  // during render from the scope last seen, as `useElapsedTick` derives its instant, not in an effect.
  const pauseScope: PauseScope = { sessionId: session?.id ?? null, busy: sessionBusy };
  const [pauseScopeSeen, setPauseScopeSeen] = useState<PauseScope>(pauseScope);
  if (pauseScopeSeen.sessionId !== pauseScope.sessionId || pauseScopeSeen.busy !== pauseScope.busy) {
    setPauseScopeSeen(pauseScope);
    if (pausePending && !pausePendingAfter(pausePending, pauseScopeSeen, pauseScope)) setPausePending(false);
  }
  // A pending stop is one requested against the run that is still active; a new run begins from a submit, which resets it.
  const stopPending = runActive && stopRequested;
  const pending = session?.pendingApprovals ?? [];
  /** REQ-CHAT-006: one reason, shown by all three chips, published through tooltip AND accessible description. */
  const chipReason = composerChipReason(runState) ?? nextRunReason;
  const next = nextEntry === undefined ? entry : nextEntry ?? undefined;
  const ahead = refusalAhead(nextRunRefusal, runActive, error);
  /** REQ-CHAT-007: the two refusals, decided before anything is sent. */
  const refusal = sendRefusal(runState, projectSetupPending);
  // Part AS — REQ-WORKSPACE-113: derived once, read by the Project section below.
  const projectSection = initialization === null ? null : projectSidebarSection(initialization.view, initialization.labels);
  const sendReasonId = useId();
  const acceptsImages = next !== undefined && imageInputModels.includes(next.model);
  const nextReasoning = reasoningChoices(modelReasoning[next?.model ?? ''] ?? [], next?.rawReasoning ?? null);
  const attachmentReason = acceptsImages ? null : t('ui.workspaceView.theSelectedModelDoesNotDeclare');
  const estimate = composerTokenEstimate(text, attachments);

  // PD-CHAT-019: hold submission and removal while reading, so the batch cannot replace a newer draft.
  const addFiles = async (files: readonly File[]) => {
    if (!files.length) return;
    if (!acceptsImages) { setError(attachmentReason); return; }
    if (busy) { setError(t('ui.workspaceView.waitForTheCurrentOperationTo')); return; }
    setBusy(true);
    try {
      const { images, error } = await addImageFiles(attachments, files);
      setAttachments(images);
      setError(error);
    } finally { setBusy(false); }
  };

  /**
   * REQ-CHAT-016's shell recall. `null` is "not walking"; any keypress that is not Up or Down resets it, which is
   * why nothing here persists it beyond the walk. The saved draft is the text the composer held at the first Up.
   */
  const [walk, setWalk] = useState<HistoryWalk | null>(null);
  /**
   * Defect C2-1: text an external load put into an EMPTY composer, held so a draft arriving afterwards composes with
   * it instead of being dropped. State rather than a ref because the adoption below reads it DURING render, which is
   * what `react-hooks/refs` forbids of a ref and what state exists for. It needs no clearing — once the two are
   * composed the text no longer equals what was loaded, so `adoptDraft`'s branch cannot fire twice on one load.
   */
  const [loadedIntoEmpty, setLoadedIntoEmpty] = useState<string | null>(null);
  const placeCaret = useCallback((at: 'start' | 'end') => {
    const el = area.current;
    if (!el) return;
    requestAnimationFrame(() => { const pos = at === 'start' ? 0 : el.value.length; el.focus(); el.setSelectionRange(pos, pos); });
  }, []);
  const caretToEnd = useCallback(() => placeCaret('end'), [placeCaret]);

  /**
   * REQ-CHAT-014 and REQ-SHELL-159: 200 ms to application state, 400 ms to the preference store, both measured
   * from the last keystroke and neither chained to the other (ADR-0042 consequence 5). REQ-SHELL-159's four flush
   * points — focus loss, view change, workspace replacement, window close — are flushed without waiting the
   * interval out; the last two reach here as the component unmounting, which is what a view change also does.
   */
  const publishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The text as the timers will find it when they fire, maintained in an effect (a ref is not written during render).
  const latest = useRef(draft ?? '');
  useEffect(() => { latest.current = text; }, [text]);
  /**
   * PD-CHAT-011 (OQ-467): every store write goes through here, so a draft main refuses as past its bound raises the
   * refusal in the error line while the text stays past it, and a later stored write clears that refusal (and only it).
   */
  const draftRefusal = useRef<string | null>(null);
  const writeDraft = useCallback((value: string) => {
    const answer = onWriteDraft?.(value);
    if (!(answer instanceof Promise)) return;
    void answer.then((outcome) => {
      const refused = draftRefusal.current;
      if (outcome !== null) draftRefusal.current = outcome.ok ? null : outcome.reason;
      setError((current) => draftErrorAfterWrite(current, refused, outcome));
    });
  }, [onWriteDraft]);
  const flushDraft = useCallback((value?: string) => {
    if (publishTimer.current !== null) { clearTimeout(publishTimer.current); publishTimer.current = null; }
    if (writeTimer.current !== null) { clearTimeout(writeTimer.current); writeTimer.current = null; }
    // A flush caused BY a change carries the new text with it: the effect that mirrors it has not run yet.
    const now = value ?? latest.current;
    onPublishDraft?.(now);
    writeDraft(now);
  }, [onPublishDraft, writeDraft]);
  const noteKeystroke = useCallback(() => {
    if (publishTimer.current !== null) clearTimeout(publishTimer.current);
    if (writeTimer.current !== null) clearTimeout(writeTimer.current);
    publishTimer.current = setTimeout(() => { publishTimer.current = null; onPublishDraft?.(latest.current); }, DRAFT_PUBLISH_MS);
    writeTimer.current = setTimeout(() => { writeTimer.current = null; writeDraft(latest.current); }, DRAFT_WRITE_MS);
  }, [onPublishDraft, writeDraft]);
  // REQ-SHELL-159: the window closing and the workspace being replaced both end this component; the draft is flushed then.
  useEffect(() => () => { flushDraft(); }, [flushDraft]);
  /**
   * REQ-CHAT-015: the stored draft reappears character for character. It arrives after the first paint (a command
   * round trip), so it is adopted when it lands — derived during render rather than in an effect — and only into
   * a composer the user has not already typed into, because a draft that overwrote live typing would lose text.
   */
  const [seenDraft, setSeenDraft] = useState(draft);
  if (seenDraft !== draft) {
    setSeenDraft(draft);
    const adopted = adoptDraft(text, loadedIntoEmpty, draft);
    if (adopted !== null) setText(adopted);
  }

  // ── Part AN — the slash catalogue: REQ-CHAT-018..033, REQ-CHAT-159, REQ-LIBRARY-142 ──
  const commandContext = useCommandContext();
  const listId = useId();
  /** REQ-CHAT-026: Escape dismisses the popup and leaves the text as typed; it stays dismissed until the text changes. */
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const [rowIndex, setRowIndex] = useState(0);
  /** REQ-CHAT-021's persistent notice, drawn by this composer while ADR-0049 offers a renderer no way into main's slot. */
  const [commandNotice, setCommandNotice] = useState<{ readonly id: number; readonly message: string } | null>(null);
  const noticeSerial = useRef(0);
  const reachable = useMemo<Readonly<Partial<Record<Reachable, boolean>>>>(() => ({
    'start-session': slash?.newSession !== undefined,
    sessions: slash?.openSessions !== undefined,
    worktree: slash?.openWorktree !== undefined,
    // REQ-CHAT-074's panel is the pane's; `/search` runs the registry's "Search transcript", as Ctrl+F does (`openSearch`).
    search: true,
    theme: slash?.setTheme !== undefined,
    logout: slash?.logout !== undefined,
    compress: slash?.control !== undefined,
    clear: slash?.control !== undefined,
    goal: slash?.setGoal !== undefined,
  }), [slash?.newSession, slash?.openSessions, slash?.openWorktree, slash?.setTheme, slash?.logout, slash?.control, slash?.setGoal]);
  /**
   * REQ-CHAT-028: rebuilt when its inputs change — the stash (REQ-LIBRARY-142), what the host connected, the shell's
   * command context (the palette mirror runs against it). Run state, rows and the configured models are read by each
   * command's availability at the moment it is asked, so a change to those needs no rebuild.
   */
  const registry = useWorded(() => buildCatalogue({
    stashCount,
    reachable,
    runPalette: (command) => command.run(commandContext),
    paletteAvailable: (command) => command.available(commandContext),
  }), [stashCount, reachable, commandContext]);
  /**
   * REQ-CHAT-030 / REQ-CHAT-074: `/search` opens the pane's panel by running the registry's "Search transcript" — the
   * command Ctrl+F and the palette run — rather than pressing Ctrl+F at the window as it did until N71 (2026-10-13).
   */
  const openSearch = () => { commandById('transcript.search')?.run(commandContext); };
  const okOr = (r: { ok: true } | { ok: false; reason: string }): void => { if (!r.ok) throw new Error(r.reason); };
  const slashContext: SlashContext = {
    sideChat: slash?.sideChat,
    runState, rowCount: rows.length, hasGit: slash?.hasGit ?? false,
    models, personas: personas.map((p) => p.role), themes: slash?.themes ?? [...THEME_NAMES], providers: slash?.providers ?? [],
    // REQ-CHAT-032: the chip shows the new name (the next-run selection, written to configuration exactly as the chip
    // writes it) and the selection becomes the session's active model — the live run's next iteration, where one is running.
    setModel: async (name) => {
      if (!onSetNextModel) throw new Error('The model cannot be changed from this composer.');
      okOr(await onSetNextModel(name));
      if (runActive && onSetModel) okOr(await onSetModel(name));
    },
    setPersona: async (name) => { if (!onSetNextPersona) throw new Error('The persona cannot be changed from this composer.'); okOr(await onSetNextPersona(name)); },
    setTheme: async (name) => { if (!slash?.setTheme) throw new Error(defaultUnavailableReason('theme')); okOr(await slash.setTheme(name)); },
    logout: async (provider) => { if (!slash?.logout) throw new Error(defaultUnavailableReason('logout')); okOr(await slash.logout(provider)); },
    // PD-ORCH-023: read at the moment the command runs, as the run state is, so `/goal` shows the goal as it stands.
    goal: slash?.goal ?? null,
    setGoal: async (goal) => { if (!slash?.setGoal) throw new Error(defaultUnavailableReason('goal')); okOr(await slash.setGoal(goal)); },
    control: async (op: ControlOp) => {
      // PD-ORCH-005 clause 15 (REQ-CHAT-029 as narrowed): `/stop` is the stop — the Stop control's graceful first
      // activation, which brings the run to rest — and sends no text anywhere.
      if (op === 'cancel') { setStopRequested(true); const r = await onStop(false); if (!r.ok) setStopRequested(false); return r.ok ? ok(undefined) : err(r.reason); }
      if (op === 'pause') { if (!onPause) return err(t('ui.workspaceView.pauseIsUnavailableBecauseNoActive')); const r = await onPause(); if (r.ok) setPausePending(true); return r.ok ? ok(undefined) : err(r.reason); }
      if (op === 'forceCompression' || op === 'clearTranscript') {
        // Part AN: neither op has an arm in the run host until Part AO, and nothing passes `slash.control` yet, so the
        // catalogue lists both commands as unavailable (REQ-CHAT-020's default reason) and this branch is not reached
        // until the renderer connects the control — after which the run host's "unsupported" answer surfaces as `failed`.
        if (!slash?.control) return err(defaultUnavailableReason(op === 'forceCompression' ? 'compress' : 'clear'));
        const r = await slash.control(op);
        return r.ok ? ok(r.value) : err(r.reason);
      }
      return err(t('ui.workspaceView.theComposerDoesNotDispatch', { op }));
    },
    open: (dialog, options) => {
      switch (dialog) {
        case 'stash': if (!onOpenStash) throw new Error('The stash is not available in this window.'); onOpenStash(); return;
        case 'search': openSearch(); return;
        case 'start-session': if (!slash?.newSession) throw new Error(defaultUnavailableReason('new')); void slash.newSession(options).then((r) => { if (!r.ok) setError(r.reason); }); return;
        case 'sessions': if (!slash?.openSessions) throw new Error(defaultUnavailableReason('sessions')); slash.openSessions(); return;
        case 'worktree': if (!slash?.openWorktree) throw new Error(defaultUnavailableReason('worktree')); slash.openWorktree(); return;
        default: return;
      }
    },
    // REQ-LIBRARY-142 / REQ-CHAT-042: the prompt after `/stash`, trimmed, onto the top of the stash — as the Stash button does.
    stash: (prompt) => { if (!onStash) throw new Error('The stash is not available in this window.'); const trimmed = prompt.trim(); if (trimmed !== '') onStash(trimmed); },
    // REQ-CHAT-032's "Model set to <name>." is a notice: this window's transient stack where it exists (REQ-NOTIFY-013), else the composer's status line.
    notify: (message) => { if (onAcknowledge) onAcknowledge('ok', message); else setStatus(message); },
    submitAsPrompt: async (value) => { await submitPrompt(value); },
    /*
     * REQ-WORKSPACE-073 / REQ-CHAT-034 (ADR-0063): force-load for the session. The host reaches the run host,
     * which reads the SAVED configuration and answers the refusal itself — the composer never decides whether
     * skills are switched off, so a stale snapshot here cannot make the wrong claim. Without a host the command
     * fails with the reason rather than pretending to have loaded anything.
     */
    forceLoadSkill: async (name) => (slash?.forceLoadSkill ? slash.forceLoadSkill(name) : { ok: false as const, reason: t('ui.workspaceView.skillsAreNotAvailableInThis') }),
  };
  /** REQ-CHAT-021: the persistent notice, routed to the host where it can publish one, else drawn by the composer. */
  const raiseCommandNotice = (message: string) => {
    if (slash?.raiseNotice) { slash.raiseNotice({ title: COMMAND_NOT_RUN_TITLE(), message }); return; }
    noticeSerial.current += 1;
    setCommandNotice({ id: noticeSerial.current, message });
  };
  /** REQ-CHAT-024: the rows the popup shows for the text so far; REQ-CHAT-022's order. Zero rows is a closed popup. */
  const suggestions = useMemo(() => (slashPopupShouldOpen(text) ? registry.filter(slashNameToken(text)) : []), [text, registry]);
  const popupOpen = suggestions.length > 0 && dismissedFor !== text;
  const current = Math.min(rowIndex, Math.max(0, suggestions.length - 1));
  /** REQ-CHAT-027: the token's state and the four colours of the active theme, each cleared to 4.5:1 on the ground the field is painted on — the dock's (`COMPOSER_GROUND`). */
  const tokenState = useMemo(() => slashTokenState(text, registry), [text, registry]);
  const themeName = useThemeName();
  const roleColours = useMemo(() => slashRoleColours(resolveTheme(themeName)), [themeName]);
  const roleStyle = { '--slash-resolved': roleColours.resolved, '--slash-partial': roleColours.partial, '--slash-unknown': roleColours.unknown, '--slash-argument': roleColours.argument } as CSSProperties;
  const tokenSplit = slashTokenSplit(text);
  /** REQ-CHAT-026: Tab, and Enter on a row the composer does not already hold exactly — `/name ` with one trailing space, caret after it, no submit. */
  const complete = (command: SlashCommand) => {
    setText(`/${command.name} `);
    setWalk(null);
    setRowIndex(0);
    noteKeystroke();
    caretToEnd();
  };
  /** REQ-CHAT-026: Enter on the highlighted row, or a click on a row — submit when the composer already holds exactly `/name`, else complete. */
  const activate = (command: SlashCommand) => { if (text === `/${command.name}`) void submit(); else complete(command); };

  /**
   * After an awaited submission settles: focus back to the composer, unless something else took it while the
   * submission was in flight — a dialog opened meanwhile keeps it (`composerReclaimsFocus`).
   */
  const reclaimFocus = (focusAtSubmit: Element | null) => {
    if (composerReclaimsFocus({ now: document.activeElement, atSubmit: focusAtSubmit, body: document.body, composer: area.current })) area.current?.focus();
  };

  /**
   * REQ-CHAT-019/020/021/023: a recognised slash submission. The popup is hidden and the composer cleared BEFORE the
   * command runs; exactly one outcome is reported; every outcome but `not-a-command` is handled here and the text never
   * reaches an agent; a non-executed outcome restores the exact typed text with the caret at its end and raises the
   * persistent "Command not run" notice. Nothing here records to prompt history (REQ-LIBRARY-137/142).
   */
  const runSlash = async (value: string, name: string, argument: string) => {
    const focusAtSubmit = document.activeElement;
    setDismissedFor(value);
    setRowIndex(0);
    setText('');
    setWalk(null);
    setError(null);
    setStatus(null);
    setCommandNotice(null);
    flushDraft('');
    setBusy(true);
    const command = registry.lookup(name);
    let outcome: SlashOutcome;
    if (command === undefined) outcome = { kind: 'unknown', name };
    else {
      const availability = command.availability(slashContext);
      if (!availability.ok) outcome = { kind: 'unavailable', reason: availability.reason };
      else {
        try { outcome = await command.run(argument, slashContext); }
        catch (cause) { outcome = { kind: 'failed', message: cause instanceof Error ? cause.message : String(cause) }; }
      }
    }
    setBusy(false);
    if (outcome.kind === 'not-a-command') { await submitPrompt(value); return; }
    if (outcome.kind === 'executed') {
      // The composer keeps focus, unless the command opened a dialog that has already taken it (the stash dialog
      // mounts and focuses Pop between the command's resolution and this line — measured on the first execution).
      reclaimFocus(focusAtSubmit);
      return;
    }
    setText(value);
    flushDraft(value);
    caretToEnd();
    raiseCommandNotice(slashOutcomeMessage(outcome, name) ?? defaultUnavailableReason(name));
  };

  /** OQ-456: at the caret of what the composer holds now, through the path typing takes; it publishes and writes the draft and submits nothing. */
  const insertDictated = (transcript: string) => {
    const el = area.current;
    const current = el?.value ?? text;
    const { value, caret } = insertTranscript(current, el?.selectionStart ?? current.length, el?.selectionEnd ?? current.length, transcript);
    setText(value);
    setWalk(null);
    setRowIndex(0);
    noteKeystroke();
    requestAnimationFrame(() => { const now = area.current; if (now) { now.focus(); now.setSelectionRange(caret, caret); } });
  };

  // PD-CHAT-001, REQ-MONITOR-137: Steer targets the current run. Enter still queues
  // (REQ-CHAT-035). Never forward a local command or silently drop an attachment.
  const deliveryId = useId();
  const steerDraft = text.trim() !== '' && attachments.length === 0 && parseSlash(text).kind === 'prompt';
  const steerRun = async () => {
    if (!onSteer) return;
    if (!steerDraft) {
      setSteering({ id: 'run', name: t('ui.workspaceView.theRun') });
      return;
    }
    if (busy) return;
    const focusAtSubmit = document.activeElement;
    setBusy(true);
    setSetupSubmitRefused(false);
    setStatus(null);
    setError(null);
    try {
      const result = await onSteer('run', text);
      if (!result.ok) { setError(result.reason); return; }
      // The field remains editable during the round trip. Only consume the sent draft.
      if (area.current?.value === text) {
        setText('');
        setWalk(null);
        flushDraft('');
      }
      setStatus(t('ui.workspaceView.steeringInstructionSubmitted'));
    } catch {
      setError(t('ui.workspaceView.steeringIsUnavailableForThisRun2'));
    } finally {
      setBusy(false);
      reclaimFocus(focusAtSubmit);
    }
  };

  const submit = async () => {
    // REQ-CHAT-006: the text area stays editable while a submission is in flight, so a second Enter can arrive
    // before the first is answered; one submission at a time, and the text is not sent twice.
    if (busy) return;
    const value = text;
    // REQ-CHAT-003: empty or whitespace-only does nothing but return focus.
    if (value.trim().length === 0 && attachments.length === 0) { area.current?.focus(); return; }
    // Part AN — REQ-CHAT-018: a slash command is handled locally and is never queued and never sent (REQ-CHAT-023).
    const parsed = parseSlash(value);
    if (parsed.kind === 'command') { await runSlash(value, parsed.name, parsed.argument); return; }
    await submitPrompt(value);
  };
  /** The ordinary submission — a queue during a run, else a start or a continue — of `value`, which is the composer's text or a prompt file's expanded body. */
  const submitPrompt = async (value: string) => {
    const focusAtSubmit = document.activeElement;
    setSetupSubmitRefused(false);
    /*
     * REQ-CHAT-007: refused with its reason readable, and nothing sent; the typed text is untouched.
     * Part AS — REQ-WORKSPACE-112: the KEYBOARD submit path is caught separately, with its own two
     * sentences and an action that opens the setup window. The Send control is disabled for this limb,
     * so the only way to arrive here with the gate on is Ctrl+Enter, which is exactly what the
     * requirement means by "caught separately".
     */
    if (projectSetupPending) { setText(value); setSetupSubmitRefused(true); setError(`${PROJECT_SETUP_SUBMIT_HEADLINE()}. ${PROJECT_SETUP_SUBMIT_DETAIL()}`); area.current?.focus(); return; }
    if (refusal !== null) { setText(value); setError(refusal); area.current?.focus(); return; }
    setWalk(null);
    setBusy(true);
    setText('');
    setStatus(null);
    if (runActive && onQueue) {
      if (attachments.length > 0) { setBusy(false); setText(value); setError(t('ui.workspaceView.imagesCanBeSentWhenStarting')); area.current?.focus(); return; }
      // REQ-CHAT-035: during a run an ordinary submission is queued for the running session.
      const q = await onQueue(value);
      setBusy(false);
      // REQ-CHAT-017 / REQ-LIBRARY-137: recorded on a SUCCESSFUL queue and on nothing else; the head dedupe is the list's.
      if (q.ok) { setError(null); setStatus(t('ui.workspaceView.messageQueuedForTheNextIteration')); onRecordPrompt?.(value); }
      else { setText(value); setError(t('ui.workspaceView.messageCouldNotBeQueuedBecause')); }
      flushDraft(q.ok ? '' : value);
      reclaimFocus(focusAtSubmit);
      return;
    }
    setStopRequested(false);
    // ADR-0019 / R0-2: a send that throws rather than refusing still owes REQ-CHAT-012 — the text
    // comes back and the cause is raised — and must never wedge the composer busy with it cleared.
    let r: { ok: true } | { ok: false; reason: string };
    try {
      r = await onSubmit(value, attachments);
    } catch (cause) {
      r = { ok: false, reason: cause instanceof Error ? cause.message : String(cause) };
    }
    setBusy(false);
    // REQ-CHAT-012 / PD-CHAT-011: a refusal restores the typed text unchanged, raises the reason and keeps the
    // attachments; REQ-CHAT-017 / REQ-LIBRARY-137: only an accepted start or continue is recorded (`composerAfterSubmission`).
    const settled = composerAfterSubmission(value, r);
    if (settled.restore !== null) setText(settled.restore);
    setError(settled.error);
    if (settled.clearAttachments) setAttachments([]);
    if (settled.record) onRecordPrompt?.(value);
    // REQ-CHAT-014 / REQ-SHELL-159: submit is a flush point — an emptied composer empties the stored draft at once,
    // and a restored one stores exactly what was restored rather than what was typed before it.
    flushDraft(r.ok ? '' : value);
    // REQ-MONITOR-137: the run's events draw "Steer the run" before the start's reply lands here, so its dialog may
    // already hold the focus; the composer takes it back only when nothing else took it meanwhile.
    reclaimFocus(focusAtSubmit);
  };

  /** The send control's label and accessible name, by composer mode (PD-CHAT-001 revision 2, R-040).
    * Reads only `session` and `runActive`, which are declared above — never the gate or the pause below. */
  const sendAction = composerAction(session, runActive);
  const sendLabel = ACTION_WORDS[sendAction];
  const sendShortLabel = sendAction === 'Start run' ? t('ui.workspaceView.run') : sendAction === 'Continue run' ? t('ui.workspaceView.continue') : sendLabel;
  /** REQ-CHAT-042 / REQ-LIBRARY-140: the trimmed text onto the top of the stash, and the composer cleared. */
  const stash = () => {
    if (!onStash) return;
    const trimmed = text.trim();
    if (trimmed === '') { area.current?.focus(); return; }
    onStash(trimmed);
    setText('');
    setWalk(null);
    flushDraft('');
    area.current?.focus();
  };

  const stop = async () => {
    const force = stopPending;
    setStopRequested(true);
    const r = await onStop(force);
    // REQ-MONITOR-006: on a refusal the state is rolled back and the refusal named.
    if (!r.ok) { setStopRequested(false); setError(r.reason); }
  };
  // REQ-MONITOR-127: on confirmation the run is shown cancelling at once — by the renderer's `cancelRun`, through the window's
  // overlay, as from every surface (acceptance A35, OQ-165); `stopRequested` arms the stop's force. A refusal says why.
  const cancelRun = async () => {
    if (!onCancelRun) return;
    setStopRequested(true);
    const r = await onCancelRun();
    if (!r.ok) { setStopRequested(false); setError(r.reason); }
  };
  // REQ-MONITOR-296: `pausing` is shown only after the run accepted the pause.
  const pause = async () => {
    if (!onPause) return;
    const r = await onPause();
    if (r.ok) setPausePending(true); else setError(r.reason);
  };
  const continueRun = async (withoutPaused = false) => {
    if (!onContinue) return;
    const r = await onContinue(withoutPaused ? { withoutPaused: true } : undefined);
    if (!r.ok) setError(r.reason); else setError(null);
  };
  // REQ-MONITOR-064: the live descendants, by the one rule every agent surface applies.

  /**
   * REQ-CHAT-001: Enter submits, Shift+Enter inserts a newline.
   * REQ-CHAT-016: Up and Down walk the history; **every other keypress resets the walk**, which is why the reset
   * is the last statement here rather than an arm of its own — a key that is not Up or Down has already ended it,
   * whatever else it does. PD-CHAT-018 narrows where Up and Down reach the walk, and where a recall leaves the caret.
   */
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    /*
     * Part AN — REQ-CHAT-026: while the popup is showing these keys act on it and never reach the bindings below.
     * Escape dismisses and leaves the text as typed; Up and Down move the highlight and stop at the ends without
     * wrapping, and do NOT walk prompt history; Tab completes; Enter completes, or submits when the composer already
     * holds exactly `/name`. Shift+Enter falls through and inserts a newline, whose second line closes the popup
     * (REQ-CHAT-024). `preventDefault` is also what keeps the window-level Escape (REQ-SHELL-055) from acting twice.
     */
    if (popupOpen) {
      const row = suggestions[current];
      if (e.key === 'Escape') { e.preventDefault(); setDismissedFor(text); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); setRowIndex(Math.min(current + 1, suggestions.length - 1)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setRowIndex(Math.max(current - 1, 0)); return; }
      if (e.key === 'Tab' && !e.shiftKey && row) { e.preventDefault(); complete(row); return; }
      if (e.key === 'Enter' && !e.shiftKey && row) { e.preventDefault(); activate(row); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); return; }
    /*
     * PD-CHAT-018: Up walks only from the caret's top visual line and Down only from its bottom one; anywhere else the
     * key moves the caret a line and the walk stays where it is. An Up recall puts the caret at the start of the text,
     * so the next Up walks on; a Down recall puts it at the end, so the next Down does.
     */
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (!e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && historyKeyApplies(e.key, caretLines(e.currentTarget))) {
        const up = e.key === 'ArrowUp';
        const step = up ? historyUp(walk, history, text) : historyDown(walk, history, text);
        if (step.moved) {
          e.preventDefault();
          setWalk(step.walk);
          setText(step.text);
          noteKeystroke();
          placeCaret(up ? 'start' : 'end');
        }
      }
      return;
    }
    if (walk !== null) setWalk(null);
  };

  // REQ-CHAT-009: the effective mode of the loaded session, else the configured one the next run would start from.
  const mode = ((session?.permissionMode ?? configuredMode) ?? null) as PermissionPreset | null;
  // REQ-MONITOR-042 (Part R): the selection is the shell's, shared by every surface; `run` is the run-level selection.
  const selectedAgent = useShellState((st) => st.selectedAgentId);
  const selectAgentShared = useShellState((st) => st.selectAgent);
  const select = (id: string | null, source?: 'click' | 'key') => { selectAgentShared(id); onSelectAgent?.(id, source); };
  /*
   * PD-CHAT-001 revision 5 (R-141): the strip's density is what its controls fit in — `fitStrip` steps it over
   * two measurements read off the built strip, and no width threshold has a say. The observer covers the strip
   * (its width), the controls region (its content, while it fits) and the pinned actions (a run's steer, pause
   * and stop arriving); the layout effect re-measures a density the moment it is drawn, so a step poorer or
   * richer settles before the frame is painted. Revision 3 read the dock's width against 900 px and 700 px and
   * drew a strip that held more than it showed; the falsified reason is kept in `strip-density.ts`.
   */
  const stripRef = useRef<HTMLDivElement | null>(null);
  const stripControlsRef = useRef<HTMLDivElement | null>(null);
  const stripActionsRef = useRef<HTMLDivElement | null>(null);
  const [stripFit, setStripFit] = useState<StripFit>(STRIP_FIT_UNMEASURED);
  const measureStripFit = useCallback(() => {
    const controls = stripControlsRef.current;
    const actions = stripActionsRef.current;
    if (!controls || !actions) return;
    const measure = measureStrip(controls, actions);
    setStripFit((prev) => fitStrip(prev, measure));
  }, []);
  useEffect(() => {
    const observed = [stripRef.current, stripControlsRef.current, stripActionsRef.current];
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measureStripFit);
    for (const el of observed) if (el) observer.observe(el);
    return () => observer.disconnect();
  }, [measureStripFit]);
  const density: StripDensity = stripFit.density;
  useLayoutEffect(measureStripFit, [density, measureStripFit]);
  const stripTight = density !== 'full';
  const stripNarrow = density === 'narrow';
  // Memoised so the derivations below (REQ-CHAT-069's scope, PD-CHAT-005's depth) do not see a new array every render.
  const agents = useMemo(() => session?.agents ?? [], [session]);
  // PD-ORCH-005 clauses 6, 13 and 16 (OQ-98, OQ-100, OQ-101): the session rests with an iteration open — paused, left
  // `interrupted` by a crash, or in REQ-CHAT-008's recovery state, where the run-level agent presents `paused` as its
  // agents do. One predicate decides the composer's count, the run-level agent's `paused` and a paused child's Cancel,
  // so the tree, the count and the offer agree.
  const { runLevel, resting } = useMemo(() => restingView(session, entry, needsRecovery), [session, entry, needsRecovery]);
  const selected = selectedAgent === RUN_AGENT_ID ? runLevel : agents.find((a) => a.id === selectedAgent) ?? null;
  /** REQ-CHAT-088: the engine has already resolved each source; scope chooses the matching published plan. */
  const todoPlan = selected !== null && selected.id !== RUN_AGENT_ID ? session?.childTodos[selected.id] ?? session?.todo ?? null : session?.todo ?? null;
  // REQ-CHAT-069: "This task" keeps the run-owned kinds plus the selected agent's rows; with no agent selected it is
  // unavailable with that as its stated reason, so the transcript is never filtered to nothing.
  // PD-ORCH-005 clause 4 with OQ-97: the run-level agent's rows include those its roots wrote under another persona's name.
  const entryRoots = session?.entryRoots;
  // PD-CHAT-015: the run's own conversation and an agent's own transcript each draw the agents it delegated to as
  // one thread line; "All activity" is every row in the order recorded. With no agent in the run nothing is folded.
  const shownAgent = scope === 'all' ? null : scope === 'task' && selected !== null ? selected : runLevel;
  const shownRows = useMemo(() => {
    if (shownAgent === null) return rows;
    if (agents.length === 0) return shownAgent.id === RUN_AGENT_ID ? rows : scopedRows(rows, shownAgent, entryRoots);
    return threadedRows(rows, shownAgent, agents, entryRoots, heldThreads);
  }, [shownAgent, agents, rows, entryRoots, heldThreads]);
  /** PD-CHAT-015: a thread line's state and live elapsed time, by the agent's name; pressing the line shows that agent's transcript. */
  // PD-ORCH-019 clause 9: a workflow's live state for its row, read from the session's derived list.
  const workflowList = session?.workflows;
  const workflowStatusOf = useMemo(() => (agent: string, id: string) => workflowList?.find((w) => w.agent === agent && w.id === id) ?? null, [workflowList]);
  const threadStateOf = useMemo(() => {
    const byName = new Map(agents.map((a) => [a.name, a]));
    return (name: string): string | null => { const a = byName.get(name); return a === undefined ? null : threadState(a, nowIso); };
  }, [agents, nowIso]);
  const taskLabel = useMemo(() => {
    const byName = new Map(agents.map((a) => [a.name, a.givenName !== '' && a.givenName !== a.persona ? a.givenName : null]));
    return (name: string): string | null => byName.get(name) ?? null;
  }, [agents]);
  const openThread = useCallback((name: string) => {
    const a = agents.find((x) => x.name === name);
    if (a === undefined) return;
    selectAgentShared(a.id); onSelectAgent?.(a.id, 'click');
    setScope('task');
  }, [agents, onSelectAgent, selectAgentShared]);
  // REQ-MONITOR-051: below 1180 px the agents panel and the inspector are overlay drawers, mutually exclusive; choosing an agent opens the inspector's.
  const narrow = useNarrow();
  const [drawer, setDrawer] = useState<'run' | 'inspector' | null>(null);
  // PD-SHELL-017 revision 2: at a wide window each of the two panels is shown or folded by its toggle in the band, and
  // what the reader chose is remembered per user with the view's other pane sizes (REQ-SHELL-069): a width of 0 is a
  // folded panel. Below 1180 px each is a drawer, one open at a time, and nothing is remembered about a drawer.
  const [wide, setWide] = useState<readonly [boolean, boolean]>(() => [(panelWidths?.[0] ?? RUN_PANEL_WIDTH) > 0, (panelWidths?.[1] ?? INSPECTOR_WIDTH) > 0]);
  // PD-SHELL-022: the two panels' widths are the user's, dragged at their inner edges; a folded panel (stored 0) keeps the
  // width it unfolds to while the Workspace stays mounted, and the declared default after a view switch or a restart
  // (PD-SHELL-022 clause 2).
  const [panelSize, setPanelSize] = useState<readonly [number, number]>(() => [storedPaneWidth(panelWidths?.[0], RUN_PANEL_BOUNDS), storedPaneWidth(panelWidths?.[1], INSPECTOR_BOUNDS)]);
  const [seenPanels, setSeenPanels] = useState(panelWidths);
  if (seenPanels !== panelWidths) {
    setSeenPanels(panelWidths);
    if (panelWidths !== undefined) {
      setWide([panelWidths[0] > 0, panelWidths[1] > 0]);
      setPanelSize([panelWidths[0] > 0 ? storedPaneWidth(panelWidths[0], RUN_PANEL_BOUNDS) : panelSize[0], panelWidths[1] > 0 ? storedPaneWidth(panelWidths[1], INSPECTOR_BOUNDS) : panelSize[1]]);
    }
  }
  /*
   * PD-SHELL-022: the Workspace's own width, which the two panels' dividers leave `WORK_COLUMN_MIN` of. Observed rather
   * than read on a window resize, since the sidebar's divider changes it with no resize of the window — and it is what
   * says whether both panels may dock at all: under `BOTH_DOCKED_MIN_WIDTH` even both minima would break the floor.
   */
  const shell = useRef<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  useEffect(() => {
    const el = shell.current;
    if (!el) return;
    const read = () => setBoxWidth(el.clientWidth);
    read();
    if (typeof ResizeObserver !== 'function') { window.addEventListener('resize', read); return () => window.removeEventListener('resize', read); }
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const tight = useNarrow(BOTH_DOCKED_QUERY);
  // PD-SHELL-022 clause 2: wherever both minima and the work column's floor cannot be held together, the inspector is the
  // drawer, as below `BOTH_DOCKED_FROM`; the run panel stays docked and gives the work its floor (the review of PR 174).
  const inspectorDrawer = narrow || tight || !bothPanelsFit(boxWidth);
  const runShown = narrow ? drawer === 'run' : wide[0];
  const inspectorShown = inspectorDrawer ? drawer === 'inspector' : wide[1];
  const setPanels = (next: readonly [boolean, boolean], sizes: readonly [number, number] = panelSize) => { setWide(next); setPanelSize(sizes); onPanelWidths?.([next[0] ? sizes[0] : 0, next[1] ? sizes[1] : 0]); };
  const toggleRun = () => { if (narrow) setDrawer(drawer === 'run' ? null : 'run'); else setPanels([!wide[0], wide[1]]); };
  const toggleInspector = () => { if (inspectorDrawer) setDrawer(drawer === 'inspector' ? null : 'inspector'); else setPanels([wide[0], !wide[1]]); };
  // REQ-SHELL-049/050 (Part W): Ctrl+Return is the window-wide fallback submit — the registration says whether the send control is enabled.
  const registerComposer = useShellState((st) => st.registerComposer);
  const registerOverlay = useShellState((st) => st.registerOverlay);
  useEffect(() => {
    registerComposer({
      hasDraft: text.length > 0 || attachments.length > 0,
      submit: () => { void submit(); },
      enabled: !busy,
      // REQ-LIBRARY-107 through REQ-CHAT-044: append after one blank line into a non-empty composer, replace an
      // empty one, and take focus. The Library and the stash dialog reach the composer through this and nothing else.
      setText: (incoming: string) => {
        // C2-1: only a load into an EMPTY composer can be racing the stored draft's arrival. Anything else is text
        // the user wrote, which `adoptDraft` must never compose a draft over. Recorded before the update rather
        // than inside it, so the updater stays pure.
        setLoadedIntoEmpty(text === '' ? incoming : null);
        setText((current) => composeWithStashed(current, incoming));
        requestAnimationFrame(() => area.current?.focus());
      },
    });
  });
  useEffect(() => () => registerComposer(null), [registerComposer]);
  // REQ-SHELL-055 (2): window-level Escape on this view closes both compact overlay drawers; nothing to close is nothing done.
  const drawerOpen = drawer !== null;
  useEffect(() => {
    registerOverlay('drawers', inspectorDrawer ? () => { if (!drawerOpen) return false; setDrawer(null); return true; } : null);
    return () => registerOverlay('drawers', null);
  }, [registerOverlay, inspectorDrawer, drawerOpen]);
  // Part AN — REQ-CHAT-002 / REQ-SHELL-055 (1): the slash popup is the FIRST thing window-level Escape dismisses.
  useEffect(() => {
    registerOverlay('slashPopup', popupOpen ? () => { setDismissedFor(text); return true; } : null);
    return () => registerOverlay('slashPopup', null);
  }, [registerOverlay, popupOpen, text]);
  const [seenSelection, setSeenSelection] = useState(selectedAgent);
  if (seenSelection !== selectedAgent) { setSeenSelection(selectedAgent); if (inspectorDrawer && selectedAgent !== null) setDrawer('inspector'); }
  const inspectorCancel = (agent: AgentRecord) => {
    if (agent.id === RUN_AGENT_ID) { if (onCancelRun) setConfirming('cancelRun'); return; }
    setConfirming({ agent: { id: agent.id, name: agent.name } });
  };
  const inspector = (
    <Inspector session={session} rows={rows} personas={personas} runLevel={runLevel} selectedAgentId={selectedAgent} onSelect={(id) => select(id, 'click')} models={models} modelReasoning={modelReasoning}
      compressionThresholdPercent={compressionThresholdPercent} runActive={runActive} resting={resting} nowIso={nowIso}
      onSteer={(agent) => { if (onOpenPersona) onOpenPersona(agent, true); else setSteering({ id: agent.id, name: agent.name }); }}
      onCancel={inspectorCancel} onPopOut={(agent) => onOpenPersona?.(agent, false)} onSetModel={onSetModel} onSetReasoning={onSetReasoning}
      // REQ-MONITOR-052 / REQ-LIBRARY-102 (live-run finding K1): a link deep-links to the Library, which opens the artifact.
      drawer={inspectorDrawer} onClose={toggleInspector}
      onOpenArtifact={(id) => useShellState.getState().openLibrary('artifacts', id)}
      onOpenPersonaSettings={() => useShellState.getState().openSettings('personas')} />
  );
  /*
   * REQ-ORCH-153 / REQ-NOTIFY-049: a session held at the plan gate presents as paused, so the paused read takes it
   * in beside the two pause statuses. `planGate` itself is what says a DECISION is pending; it is read from the
   * store, so it is there after a restart with no run behind it.
   */
  const planGate = session?.planGate ?? null;
  /*
   * PD-ORCH-003: the session already holds an approved release, so `plan` on the chip describes the setting and
   * not what the next run will do. The chip states which of the two it is; choosing `plan` again re-arms it.
   */
  const planReleased = session?.planReleased === true;
  /*
   * PD-ORCH-002 revision 2: expanded is the state a gate OPENS in, and a further plan cycle returns it to that
   * state — a new plan is a new thing to read, so the reader does not inherit the last cycle's collapse. The state
   * lives here rather than in the gate because the workspace grid is what changes with it.
   */
  const [planCollapsed, setPlanCollapsed] = useState(false);
  const [seenPlanCycle, setSeenPlanCycle] = useState<number | null>(planGate?.cycle ?? null);
  const gateCycle = planGate?.cycle ?? null;
  if (seenPlanCycle !== gateCycle) {
    setSeenPlanCycle(gateCycle);
    setPlanCollapsed(false);
  }
  const paused = session !== null && (session.executionStatus === 'paused' || session.executionStatus === 'paused_message_limit' || session.executionStatus === 'awaiting_plan_decision');
  /**
   * PD-ORCH-005 clause 18: a session a crash left — `interrupted` after a repair, or persisted busy with no run behind it
   * (REQ-CHAT-008's recovery state) — offers the Continue action and "Continue without them" as a `paused` session does,
   * with the same count; either choice records the crash first (clause 8), in the engine. It draws no pause statement:
   * it is not paused, and its run state says so (OQ-103).
   */
  const crashLeft = session !== null && (session.executionStatus === 'interrupted' || (sessionBusy && needsRecovery));
  // PD-ORCH-005 clauses 6, 18 and 19: a session at rest states what its continue resumes — the open iteration's root and
  // every unfinished agent — on a paused session and on one a crash left. `resting` is the one predicate the count, the
  // resting root and a paused child's Cancel share (clauses 13 and 16).
  const resumable = resting && session !== null ? session.resumable : null;
  /** The send control's accessible name, by composer mode (PD-CHAT-001 revision 2, R-040). Set beside the
    * gate and the pause it reads, so no declaration order can break it again. */
  const sendName = runActive
    ? t('ui.workspaceView.queueTheMessageForTheNext')
    : planGate
      ? t('ui.workspaceView.answerThePlanFirst')
      : paused && onContinue
        ? t('ui.workspaceView.continueWithAMessage')
        : t('ui.workspaceView.controlEnterSubmitsFromAnywhereIn', { sendLabel, value: next?.persona !== undefined && next?.persona !== '' ? t('ui.workspaceView.persona', { persona: next.persona }) : '', value2: next?.model !== undefined && next?.model !== '' ? t('ui.workspaceView.model', { model: next.model }) : '' });
  const queued = session?.queuedPrompts ?? [];
  // REQ-CHAT-158: the step the run is inside now, from the newest row it produced (live one first). See `composer.ts`.
  const stepStartedAt = useMemo(() => modelCallStartedAt(rows), [rows]);

  /**
   * REQ-CHAT-010 / REQ-SHELL-069: the divider between transcript and composer. Its position is per USER, keyed
   * `workspace` (`panels/workspace/state` and `/panes`, REQ-SHELL-006), and the declared defaults are the requirement's own figures — 150 px, never below 110 px,
   * and never so tall that the transcript falls below 180 px.
   */
  const [box, setBox] = useState(720);
  const [height, setHeight] = useState(composerHeight ?? COMPOSER_DEFAULT_HEIGHT);
  const [seenHeight, setSeenHeight] = useState(composerHeight);
  if (seenHeight !== composerHeight) { setSeenHeight(composerHeight); if (composerHeight !== undefined) setHeight(composerHeight); }
  useEffect(() => {
    const measure = () => setBox(shell.current?.clientHeight ?? 720);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const [panelDrag, setPanelDrag] = useState<{ readonly which: 'run' | 'inspector'; readonly size: number } | null>(null);
  const runDocked = !narrow && runShown;
  const inspectorDocked = !inspectorDrawer && inspectorShown;
  const { drawn: drawnPanels, runBounds, inspectorBounds } = panelGeometry(panelSize, [runDocked, inspectorDocked], boxWidth, panelDrag);
  const commitPanel = (which: 'run' | 'inspector', size: number) => {
    setPanelDrag(null);
    // PD-SHELL-022 clause 2: both panels are stored as they are drawn once this one stands at `size` — the other keeps the
    // width it gave way to, after a view switch and a restart alike (the third review).
    const [run, inspector] = panelGeometry(panelSize, [runDocked, inspectorDocked], boxWidth, { which, size }).drawn;
    setPanels(wide, [which === 'run' ? size : runDocked ? run : panelSize[0], which === 'inspector' ? size : inspectorDocked ? inspector : panelSize[1]]);
  };
  const commitHeight = useCallback((value: number) => {
    const container = shell.current?.clientHeight ?? 720;
    const next = clampComposerHeight(value, container);
    setHeight(next);
    onComposerHeight?.([Math.max(0, container - next - 8), next]);
  }, [onComposerHeight]);
  const dividerDrag = useRef<{ startY: number; startHeight: number } | null>(null);
  const onDividerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    dividerDrag.current = { startY: e.clientY, startHeight: height };
    // A synthetic pointer id (a scripted click) has nothing to capture; the drag still works without the capture.
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* not capturable */ }
  };
  const onDividerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dividerDrag.current) return;
    setHeight(clampComposerHeight(dividerDrag.current.startHeight - (e.clientY - dividerDrag.current.startY), shell.current?.clientHeight ?? 720));
  };
  const onDividerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dividerDrag.current) return;
    const value = dividerDrag.current.startHeight - (e.clientY - dividerDrag.current.startY);
    dividerDrag.current = null;
    commitHeight(value);
  };
  const onDividerKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 10;
    if (e.key === 'ArrowUp') { e.preventDefault(); commitHeight(height + step); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); commitHeight(height - step); }
    else if (e.key === 'Home') { e.preventDefault(); commitHeight(box); }
    else if (e.key === 'End') { e.preventDefault(); commitHeight(COMPOSER_MIN_HEIGHT); }
  };
  return (
    <div ref={shell} style={{ ['--rt-composer-height' as string]: `${height}px`, ['--rt-run-panel-width' as string]: `${drawnPanels[0]}px`, ['--rt-inspector-width' as string]: `${drawnPanels[1]}px` }} className={`workspace workspace--run-panel${narrow ? ' workspace--narrow' : ''}${tight && !narrow ? ' workspace--tight' : ''}`} data-run-panel={runShown ? 'open' : 'closed'} data-inspector={inspectorShown ? 'open' : 'closed'} data-drawer={drawer ?? ''} data-plan-gate={planGate ? '1' : ''} data-plan-gate-collapsed={planGate && planCollapsed ? '1' : ''}>
      {/*
        * Part AB's run header, extracted to `RunHeader.tsx` by Part AN (no behaviour change): REQ-CHAT-008's run-state
        * label, REQ-CHAT-158's timing indicator, and REQ-CHAT-078's live-run selectors, which are the run header's own
        * controls and follow the OPPOSITE enablement rule to the composer's chips (REQ-CHAT-006's closing sentence).
        */}
      <RunHeader runState={runState} session={session} runActive={runActive} stepStartedAt={stepStartedAt}
        /* PD-SHELL-017 revision 2: the Run panel's toggle leads the band, on the side the panel stands; folded, it says how many agents the run holds. */
        lead={(
          <DesignButton type="button" className={`btn btn-ghost btn-compact panel-toggle run-panel-toggle${runShown ? ' is-active' : ''}`} aria-pressed={runShown} aria-label={t('ui.workspaceView.runPanel')} title={runShown ? t('ui.workspaceView.hideTheRunPanel') : t('ui.workspaceView.showTheRunPanelTheAgents')} data-testid="run-panel-toggle" onClick={toggleRun}>
            <i className="ph ph-sidebar-simple" aria-hidden="true" />{!runShown && agents.length > 0 && <span className="mono">{t('ui.workspaceView.nPluralOneOther', { n: agents.length })}</span>}
          </DesignButton>
        )}>
        {intentStatusText(session?.intent ?? null) && (
          <div className="intent-status mono" role="status" aria-live="polite" data-phase={session?.intent?.phase} title={intentStatusText(session?.intent ?? null) ?? undefined}>{intentStatusText(session?.intent ?? null)}</div>
        )}
        <div className="transcript__toolbar" role="toolbar" aria-label={t('ui.workspaceView.transcriptActions')}>
          {/* The controls' own condition is the toolbar's as it was: the renderer always passes `onOpenStash`. */}
          {(onOpenStash || agents.length > 0) && <>
            {onOpenStash && (
              <DesignButton type="button" className="btn btn-ghost btn-compact" aria-label={t('ui.workspaceView.managePromptStash')} title={t('ui.workspaceView.applyOrPopAStashedPrompt')}
                data-testid="transcript-stash" data-count={stashCount} onClick={onOpenStash}><i className="ph ph-push-pin" aria-hidden="true" /><span className="tool-label">{applyStashLabel(stashCount)}</span>{stashCount > 0 && <span className="tool-count mono" aria-hidden="true">{stashCount}</span>}</DesignButton>
            )}
            {/* Part AO — REQ-CHAT-073/082/083/084: "Clear transcript" beside "Apply stash", and the binding of the chat-controls host
              * (`slash/host.ts`) from this closure; `/compress`, `/clear` and the prompt-file commands (REQ-CHAT-160) register on
              * the catalogue's registry here. The toolbar's own condition is not widened: the renderer always passes `onOpenStash`. */}
            <ClearTranscriptControl runState={runState} rowCount={rows.length} control={slash?.control} onAcknowledge={onAcknowledge} registry={registry} configKey={personas} skillsRevision={slash?.skillsRevision} loadSkillFile={slash?.loadSkillFile} listSkills={slash?.listSkills} onError={setError} />
            {/* Part AA — REQ-CHAT-069: the scope toggle, naming the agent "This task" refers to and showing its state and live elapsed time. */}
            {/* PD-CHAT-015: the scope is the tab strip at the head of the transcript, below. */}
            {/* REQ-CHAT-074 "opened by toolbar button or Ctrl+F": the toolbar's search control runs the registry's "Search
              * transcript" (`openSearch`, REQ-SHELL-048's one vocabulary), the command Ctrl+F, the palette and `/search` run.
              * Drawn from the mockup's WORKSPACE → transcript column, where the magnifying glass sits before the terminal
              * control as a bare icon in the tertiary text colour; its tooltip and accessible description carry the
              * platform-formatted chord (REQ-SHELL-058). Until 2026-10-14 the toolbar had no search control
              * (`docs/archive/defects/the-transcript-has-no-toolbar-control-for-search.md`). */}
            <TranscriptSearchControl onOpen={openSearch} />
            {/* Part AL2 — REQ-SHELL-080/108: the toolbar's terminal control with its counts, always enabled; the counts and the opener come from the renderer's terminal host (`terminal/host.tsx`), so this view's props do not change. The toolbar renders whenever `onOpenStash` is given, which the product always gives, so the control is reachable from a cold start; the condition above is not widened. */}
            <TerminalToolbarControl />
          </>}
          {/* PD-SHELL-017 revision 2: the inspector's toggle ends the band, on the side the inspector stands. */}
          <DesignButton type="button" className={`btn btn-ghost btn-compact panel-toggle panel-toggle--end${inspectorShown ? ' is-active' : ''}`} aria-pressed={inspectorShown} aria-label={t('ui.workspaceView.inspector')} title={inspectorShown ? t('ui.workspaceView.hideTheInspector') : t('ui.workspaceView.showTheInspector')} data-testid="inspector-toggle" onClick={toggleInspector}>
            <i className="ph ph-sidebar-simple" aria-hidden="true" />
          </DesignButton>
        </div>
      </RunHeader>
      {/* REQ-NOTIFY-071 / ADR-0048: the re-authentication prompt in its own row beside the continuing run (OQ-181) — in flow,
        * so it overlays nothing; zero high while none is open. */}
      {reauthPrompt}
      {/*
        * REQ-SHELL-168: the plan gate is hosted inside THIS view and nowhere else — not a modal window, not the
        * Overview, not a notice. It is its own row of the workspace grid, ABOVE the transcript rather than inside
        * it: the transcript is a scrolling log that tail-follows, and a surface the user must answer cannot be
        * something the next published row scrolls away. The row costs no height when no gate holds; while one does,
        * PD-ORCH-002 revision 2 gives it the free space and the transcript none, until the reader collapses it.
        */}
      {planGate && onPlanEdit && onPlanDecision && (
        <PlanGate key={planGate.cycle} gate={planGate}
          onEdit={(t) => onPlanEdit(t)}
          onDecide={(d, c) => onPlanDecision(d, c)}
          collapsed={planCollapsed}
          onToggleCollapsed={() => setPlanCollapsed(!planCollapsed)}
          onOpenLink={onOpenLink} />
      )}
      <div className="transcript" role="log" aria-label={t('ui.workspaceView.transcript')} aria-live="polite">
        {/* REQ-LIBRARY-140 (Part X): the transcript toolbar and, so far, its one control — the stash opener with its live count. */}
        {session?.wait && runActive && (
          <WaitHeader key={`${session.wait.agent}:${session.wait.attempt}:${session.wait.provider}:${session.wait.model}:${session.wait.rejection ?? ''}`} wait={session.wait} models={models} onSetModel={onSetModel} onKeepWaiting={onKeepWaiting} onCancel={onCancelRun ? () => setConfirming('cancelRun') : undefined} />
        )}
        {/* Part AA — REQ-CHAT-068: above the shown transcript, and only for a CHILD agent; a root agent produces none. */}
        {/* PD-CHAT-015: whose transcript this is — the run's, one agent's, or everything in order. Drawn once the run holds an agent. */}
        {agents.length > 0 && <ThreadTabs scope={scope} agents={agents} selected={selected} nowIso={nowIso} onScope={setScope} onSelect={(id) => select(id, 'click')} />}
        {scope === 'task' && selected !== null && selected.id !== RUN_AGENT_ID && <DelegationHeader agent={selected} />}
        {/*
          * ADR-0045's recycled pool and ADR-0046's steps 4 and 5. The empty state (REQ-CHAT-073), the projection,
          * the trailer rows (REQ-CHAT-051), tail-follow (REQ-CHAT-070), the anchor (REQ-CHAT-071), "N new updates"
          * (REQ-CHAT-072), search (REQ-CHAT-074) and paging (REQ-CHAT-165) are all the pane's. Part AA's `Row` is
          * what a bound slot draws, and the pane is the surface that supplies it its services.
          */}
        <TranscriptPane
          rows={shownRows}
          running={runActive}
          groupTools={groupTools}
          caps={displayCaps}
          pendingQuestions={session?.pendingQuestions ?? []}
          pendingApprovals={pending}
          questionAgent={session?.agents[0]?.name}
          threadState={threadStateOf}
          workflowStatus={workflowStatusOf}
          onStopWorkflow={onStopWorkflow}
          onOpenThread={openThread}
          taskLabel={taskLabel}
          onPageOlder={onPageOlder}
          reachedOldest={reachedOldest}
          onFocusComposer={() => area.current?.focus()}
          showReasoning={showReasoning}
          autoCollapseTools={autoCollapseTools}
          onOpenLink={onOpenLink}
          onReadAttachment={onReadAttachment}
          onAcknowledge={onAcknowledge}
          onOpenTrailer={onOpenTrailer}
          onUndoConfigChange={onUndoConfigChange}
          nowMs={nowIso === null ? 0 : Date.parse(nowIso)}
        />
        {/* PD-CHAT-002: auto-opened interactive question form docked at the bottom of the transcript */}
        {session?.pendingQuestions?.[0] && onAnswerQuestions && onCancelQuestions && (
          <QuestionForm
            key={session.pendingQuestions[0].request_id}
            prompt={session.pendingQuestions[0]}
            onSubmit={(answers) => onAnswerQuestions(session.pendingQuestions[0]!.request_id, answers)}
            onCancel={() => onCancelQuestions(session.pendingQuestions[0]!.request_id)}
          />
        )}
      </div>
      {/*
        * PD-SHELL-017: the Run panel — one column for everything the run is: its live switches, its agents, the agent the
        * reader is looking at, its task plan and the project setup section. It stands on the right of the transcript; below
        * 1180 px (REQ-MONITOR-051 as the directive narrows it) it is an overlay drawer on the left behind the band's first toggle (revision 2: the inspector is its own panel on the right).
        */}
      {/* Below 1180 px the drawer stands over the work: a press on what it covers closes it, as Escape does. */}
      {inspectorDrawer && drawer !== null && <div className="run-panel__scrim" aria-hidden="true" onClick={() => setDrawer(null)} />}
      {inspectorShown && inspector}
      {runDocked && (
        <PaneDivider className="workspace__divider--run" label={RUN_PANEL_DIVIDER_NAME()} size={drawnPanels[0]} bounds={runBounds} side="before" testId="run-panel-divider"
          onPreview={(size) => setPanelDrag({ which: 'run', size })} onCancel={() => setPanelDrag(null)} onCommit={(size) => commitPanel('run', size)} />
      )}
      {inspectorDocked && (
        <PaneDivider className="workspace__divider--inspector" label={INSPECTOR_DIVIDER_NAME()} size={drawnPanels[1]} bounds={inspectorBounds} side="after" testId="inspector-divider"
          onPreview={(size) => setPanelDrag({ which: 'inspector', size })} onCancel={() => setPanelDrag(null)} onCommit={(size) => commitPanel('inspector', size)} />
      )}
      {runShown && (
        <aside className={`run-panel${narrow ? ' run-panel--drawer' : ''}`} aria-label={t('ui.workspaceView.runPanel')} data-testid="run-panel" {...layoutContractAttributes(RUN_PANEL_LAYOUT)}>
          <div className="run-panel__head">
            <span className="run-panel__title">{t('ui.workspaceView.run')}</span>
            <RunCompress runState={runState} runActive={runActive} />
            {/* REQ-SHELL-055 (2): the drawer also closes on Escape; this is the same act for a pointer. */}
            {narrow && <DesignButton type="button" className="btn btn-ghost btn-compact run-panel__close" aria-label={t('ui.workspaceView.closeTheRunPanel')} onClick={() => setDrawer(null)}><i className="ph ph-x" aria-hidden="true" /></DesignButton>}
          </div>
          <div className="run-panel__switches">
            <RunSwitches runState={runState} session={session} runActive={runActive} models={models} {...entryInForce(session, entry, runActive)} modelReasoning={modelReasoning} onSetModel={onSetModel} onSetReasoning={onSetReasoning} onError={setError} />
          </div>
          <section className="agents" aria-label={t('ui.workspaceView.delegation')}>
            <div className="agents__header">
              <span className="agents__title">{t('common.agents')}</span>
              <span className="agents__count mono" data-testid="agents-count" data-count={agents.length}>{t('ui.workspaceView.nPluralOneOther', { n: agents.length })}</span>
            </div>
            <AgentTree agents={agents} selected={selectedAgent} onSelect={select} nowIso={nowIso} />
            {/* PD-SHELL-017: the selected agent's two acts stand under the tree they act on, the cancel in the tone a cancel carries. */}
            <div className="agents__acts">
            {/* A paused agent is not live (PD-ORCH-005 clause 13, OQ-100): it offers no Steer, as the inspector offers none. */}
            {selected && steerOffered(selected, runActive) && onSteer && (
              <DesignButton type="button" className="btn btn-secondary btn-compact agents__cancel" title={t('ui.workspaceView.steer3', { agentTitle: agentTitle(selected) })} onClick={() => setSteering({ id: selected.id, name: agentTitle(selected) })}>{t('ui.workspaceView.steer3', { agentTitle: agentTitle(selected) })}</DesignButton>
            )}
            {/* PD-ORCH-005 clause 16: a paused child is cancellable while its session rests; a live agent while its run is active. */}
            {selected && cancelOffered(selected, runActive, resting) && onCancelAgent && (
              <DesignButton type="button" className="btn btn-danger btn-compact agents__cancel" title={t('ui.workspaceView.cancel', { agentTitle: agentTitle(selected) })} onClick={() => setConfirming({ agent: { id: selected.id, name: agentTitle(selected) } })}>{t('ui.workspaceView.cancel', { agentTitle: agentTitle(selected) })}</DesignButton>
            )}
            </div>
          </section>
          <TodoPane plan={todoPlan} onEdit={onEditTodo} onError={setError} />
          {/*
            * Part AS — REQ-WORKSPACE-113's Project section, one of exactly two places manual re-initialization is
            * exposed (the other is Settings › Project) and both opening the same dialog. It never triggers
            * automatically, and it is HIDDEN when everything is resolved or nothing applies: a section offering
            * nothing to do is worse than no section.
            */}
          {projectSection !== null && !projectSection.hidden && onOpenProjectSetup && (
            <div className="agents__project" data-testid="project-section">
              <div className="agents__header"><span className="agents__title">{t('ui.workspaceView.projectSetup')}</span></div>
              <DesignButton type="button" className="btn btn-secondary btn-compact" disabled={projectSection.disabled} title={projectSection.hint} onClick={onOpenProjectSetup} data-action="project-initialize">{projectSection.label}</DesignButton>
              {/* REQ-WORKSPACE-113's hint, word for word; its failure sentence is said as a failure is (REQ-SHELL-116, REQ-NOTIFY-005): the danger rule and a glyph beside the words. */}
              <p className="text-tertiary settings__hint" data-testid="project-section-hint">
                {projectSection.status}
                {projectSection.failure !== null && <>{' '}<span className="agents__project-failure" data-testid="project-section-failure"><i className="ph ph-warning-circle" aria-hidden="true" />{projectSection.failure}</span></>}
              </p>
            </div>
          )}
        </aside>
      )}
      <QueuePanel prompts={queued} onEdit={onEditQueued} onRemove={onRemoveQueued} onError={setError} />
      {/* REQ-CHAT-010: the divider between transcript and composer — draggable, keyboard-reachable, position persisted. */}
      <div className="composer__divider" role="separator" aria-orientation="horizontal" aria-label={t('ui.workspaceView.resizeTheComposer')} tabIndex={0}
        aria-valuemin={COMPOSER_MIN_HEIGHT} aria-valuemax={Math.max(COMPOSER_MIN_HEIGHT, box - 188)} aria-valuenow={height} data-testid="composer-divider"
        onPointerDown={onDividerDown} onPointerMove={onDividerMove} onPointerUp={onDividerUp} onKeyDown={onDividerKey} />
      <form className={`composer${planGate ? ' composer--locked' : ''}`} onSubmit={(e) => { e.preventDefault(); void submit(); }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          void addFiles([...e.dataTransfer.files]);
        }}>
        {/*
          * Part AN — REQ-CHAT-021: the persistent message titled "Command not run", not a transient. It belongs to what
          * was just typed, so the composer draws it on its own column (PD-NOTIFY-002 clause 1 leaves it standing); it
          * leaves only when dismissed or when the next slash submission replaces it.
          */}
        {commandNotice && (
          <div className="composer__notice" data-testid="composer-notice">
            <NoticeBanner severity="warning" title={COMMAND_NOT_RUN_TITLE()} message={commandNotice.message} onDismiss={() => setCommandNotice(null)} />
          </div>
        )}
        {error && (
          <div className={`composer__error${setupSubmitRefused ? ' composer__error--action' : ''}`} role="alert">
            <span>{error}</span>
            {setupSubmitRefused && projectSetupPending && onOpenProjectSetup && (
              <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={onOpenProjectSetup}>{t('ui.workspaceView.openProjectSetup')}</DesignButton>
            )}
          </div>
        )}
        {ahead !== null && <div className="composer__error" role="status" data-testid="next-run-refusal">{ahead}</div>}
        {status && !error && <div className="composer__hint" role="status">{status}</div>}
        {/*
          * Part AN — REQ-CHAT-027: the field, the highlighting overlay and the popup share one box. While the text is a
          * single-line slash command the textarea's own glyphs are transparent (its caret is not) and the overlay
          * behind the caret draws the same text with the token and the argument in their roles; otherwise the
          * textarea draws its text itself and there is no overlay at all. The four colours are the theme's, corrected
          * to the floor by `slashRoleColours`, and reach the CSS as custom properties on this box.
          */}
        {/*
          * PD-CHAT-001 revision 2 (the composer's docked strip, R-040 choice B): the field and the strip
          * share the composer's own outer contour — the textarea above, the 34 px strip below, one border
          * around both. REQ-CHAT-024's anchor ("directly above the composer at the composer's width") is
          * the same box, so the popup's geometry is unchanged. `rows` stays the requirement's own figure
          * surface (REQ-CHAT-010 fixes nothing about the visible row count); the strip, not a second chip
          * row, is what the saved height no longer has to pay for.
          */}
        {/*
          * PD-SHELL-017: what the run is waiting on the reader for stands directly above the field, where the answer is
          * typed, and does not scroll away with the transcript. It is the first pending approval's trailer
          * (REQ-CHAT-051), in the trailer's own words, and its one control opens what the trailer row opens.
          */}
        {pending[0] && onOpenTrailer && (
          <div className="composer__ask" role="status" data-testid="composer-ask" data-request-id={pending[0].request_id}>
            <i className="ph ph-shield-warning" aria-hidden="true" />
            <span className="composer__ask-text"><Msg id="ui.workspaceView.approvalNeeded" values={{ span: <span className="composer__ask-who">{pending[0].agent_id || pending[0].persona}</span>, span2: <span className="mono">{pending[0].command !== '' ? pending[0].command : pending[0].tool_name}</span> }} /></span>
            {pending.length > 1 && <span className="composer__ask-more mono">+{pending.length - 1}</span>}
            <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={() => onOpenTrailer({ sort: 'approval', requestId: pending[0]!.request_id, role: pending[0]!.agent_id || pending[0]!.persona, text: t('ui.workspaceView.approvalNeeded2', { value: pending[0]!.command !== '' ? pending[0]!.command : pending[0]!.tool_name }), approval: pending[0]! })}>{t('common.review')}</DesignButton>
          </div>
        )}
        <div className="composer__dock" data-testid="composer-dock">
        <div className="slash-field" style={roleStyle} data-testid="slash-field" data-token-state={tokenState ?? ''}>
          <DesignTextArea
            ref={area}
            onPaste={(e) => {
              if (!e.clipboardData.files.length) return;
              e.preventDefault();
              void addFiles([...e.clipboardData.files]);
            }}
            className={`input composer__input${tokenState !== null ? ' is-slash' : ''}`}
            aria-label={t('ui.workspaceView.composer')}
            /* REQ-CHAT-004: one of exactly four strings, chosen by the first condition that holds. */
            placeholder={composerPlaceholder(session, runActive, sessionBusy)}
            value={text}
            /* REQ-CHAT-024/026: the popup is a listbox the field controls; it never takes focus, the field's highlight names the row. */
            aria-autocomplete="list"
            aria-controls={popupOpen ? listId : undefined}
            aria-expanded={popupOpen}
            aria-activedescendant={popupOpen ? slashRowId(listId, current) : undefined}
            /* REQ-CHAT-006 / REQ-CHAT-156: editable in EVERY run state — a running agent never locks the user out of typing. */
            onChange={(e) => { setText(e.target.value); setWalk(null); setRowIndex(0); noteKeystroke(); }}
            onKeyDown={onKey}
            /* REQ-SHELL-159: focus loss is one of the four flush points — the write does not wait the interval out. */
            onBlur={() => flushDraft()}
            rows={2}
          />
          {tokenState !== null && (
            <div className="input composer__input slash-overlay" aria-hidden="true" data-testid="slash-overlay">
              <span className="slash-token" data-state={tokenState} data-testid="slash-token">{tokenSplit.token}</span>
              <span className="slash-argument" data-testid="slash-argument">{tokenSplit.rest}</span>
            </div>
          )}
          {popupOpen && <SlashPopup commands={suggestions} selected={current} ctx={slashContext} listId={listId} anchor={area} onHover={setRowIndex} onActivate={activate} />}
        </div>
        {session && sourcesFor === session.id && session.profileSources && <div id="run-profile-sources" className="composer__profile-sources" role="region" aria-label={t('ui.workspaceView.runProfileSources')} tabIndex={0}>
          {session.profileSources.map((line, index) => <div key={index}>{line}</div>)}
        </div>}
        <div ref={stripRef} className="composer__strip" role="toolbar" aria-label={t('ui.workspaceView.composerControls')} data-testid="composer-strip" data-compact={density}>
          <DesignInput ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={(e) => { void addFiles([...(e.currentTarget.files ?? [])]); e.currentTarget.value = ''; }} />
          {/* Revision 5 (R-141): two regions. The controls shrink and scroll inside their own box; the actions are
            * pinned at the strip's end and never leave the dock, whatever the controls hold. */}
          <div ref={stripControlsRef} className="composer__strip-controls" data-testid="composer-strip-controls">
          {/* PD-CHAT-001: the explanatory sentence rides as tooltip + accessible description; a refusal reason stays visible text.
            * Revision 2: the strip's attach is the action shell — icon only, never a sentence. */}
          <span id="attachment-capability" className="visually-hidden">{attachmentReason ?? t('ui.workspaceView.attachImagesPasteOrDropPNG')}</span>
          <StripActionButton icon="ph-paperclip" aria-label={t('ui.workspaceView.attachImages')} aria-describedby="attachment-capability" title={attachmentReason ?? t('ui.workspaceView.attachImagesPasteOrDropPNG')} disabled={!acceptsImages || busy} data-testid="composer-attach" onClick={() => fileInput.current?.click()} />
          {onSetNextPersona && (
            <SelectorChip id="chip-persona" testId="chip-persona" label={t('ui.workspaceView.persona2')} ariaLabel={t('ui.workspaceView.personaForTheNextRun')} reason={chipReason}
              stripIcon="ph-user-circle" stripCompact={stripNarrow} value={next?.persona ?? ''} options={personas.length > 0 ? personas.map((p) => p.role) : next ? [next.persona] : []}
              filterPlaceholder={t('ui.workspaceView.filterPersonas')} emptyText={t('ui.workspaceView.noMatchingPersona')}
              onChoose={(v) => { void onSetNextPersona(v).then((r) => { if (!r.ok) setError(r.reason); }); }} />
          )}
          {onSetNextModel && (
            <ChipShell id="chip-model" testId="chip-model" label={modelChipLabel(modelsLoaded, models, next?.model ?? null, nextEntry !== null)} reason={modelsLoaded ? chipReason : t('ui.workspaceView.modelOptionsAreStillLoading')} strip>
              <DesignSearchableSelect id="chip-model" className="input select chip-control__select" ariaLabel={t('ui.workspaceView.modelForTheNextRun')}
                value={next?.model && models.includes(next.model) ? next.model : ''}
                /* REQ-CHAT-009: disabled while the neutral loading label is showing, so no run starts against a model nobody chose. */
                disabled={!modelsLoaded || chipReason !== null}
                title={stripNarrow ? stripIconTitle(t('ui.workspaceView.modelForTheNextRun'), next?.model && models.includes(next.model) ? next.model : modelChipLabel(modelsLoaded, models, next?.model ?? null, nextEntry !== null), !modelsLoaded ? t('ui.workspaceView.modelOptionsAreStillLoading') : chipReason) : modelsLoaded ? chipReason ?? t('ui.workspaceView.chosenForTheNextRun') : t('ui.workspaceView.modelOptionsAreStillLoading')} aria-describedby="chip-model-reason"
                filterPlaceholder={t('common.filterModels')}
                /* REQ-MONITOR-194: a key the session holds out of quota is annotated, still choosable — the choice clears it. */
                options={[{ value: '', label: '—' }, ...annotatedModelOptions(models, session?.excludedModels ?? [])]}                onChange={(v) => { if (v !== '' && attachments.length > 0 && !imageInputModels.includes(v)) { setError(t('ui.workspaceView.doesNotDeclareImageInputSupport', { v })); return; } if (v !== '') void onSetNextModel(v).then((r) => { if (!r.ok) setError(r.reason); }); }}
                strip={{ icon: 'ph-cpu', iconOnly: stripNarrow ? true : undefined }} />
            </ChipShell>
          )}
          <span className="strip-sep" aria-hidden="true" data-testid="strip-sep" />
          {onSetNextReasoning && (
            <PopoverChip id="chip-reasoning" testId="chip-reasoning" ariaLabel={t('ui.workspaceView.reasoningEffortForTheNextRun')}
              icon="ph-brain" reason={chipReason} strip stripCompact={stripTight}
              /* PD-CHAT-017 (REQ-CHAT-009 narrowed): the selected model's own levels, after the provider default. */
              value={nextReasoning.value}
              options={nextReasoning.options}
              labels={reasoningLabels()}
              onChoose={(v) => { void onSetNextReasoning(v).then((r) => { if (!r.ok) setError(r.reason); }); }} />
          )}
          {/* PD-MONITOR-014 clause 3: usable in every run state, since a running agent takes it at its next model call. */}
          {contextSize && (() => {
            const chip = contextSizeChip(next === undefined ? undefined : contextSize.models[next.model], contextSize.chosen, contextSize.configured);
            return (
              <PopoverChip id="chip-context-size" testId="chip-context-size" ariaLabel={t('ui.workspaceView.contextSizeForThisSession')} icon="ph-arrows-out-line-horizontal" reason={null}
                strip stripCompact={stripTight} value={chip.value} options={chip.options} labels={chip.labels} hints={chip.hints}
                onChoose={(v) => { void contextSize.onChoose(v === CONTEXT_SIZE_DEFAULT ? null : Number(v)).then((r) => { if (!r.ok) setError(r.reason); }); }} />
            );
          })()}
          {/* PD-CONFIG-021: before the start, the profile to start with; afterwards the one the session holds, with its sources. */}
          {profile && (session
            ? <DesignButton type="button" className="btn btn-ghost btn-compact composer__profile-chip" title={t('ui.workspaceView.runProfileAndSources')} data-testid="active-profile"
                aria-expanded={sourcesFor === session.id} disabled={!session.profileSources?.length}
                onClick={() => setSourcesFor(sourcesFor === session.id ? null : session.id)}>{session.profileName ?? t('ui.workspaceView.standard')}</DesignButton>
            : <PopoverChip id="chip-profile" testId="chip-profile" ariaLabel={t('ui.workspaceView.runProfile')} icon="ph-stack" strip stripCompact={stripTight}
                reason={null} value={profile.choice === undefined ? '' : profile.choice ?? 'Standard'}
                labels={{ '': t('ui.workspaceView.default2', { inherited: profile.inherited ?? t('ui.workspaceView.standard') }), Standard: t('ui.workspaceView.standard') }}
                options={['', 'Standard', ...profile.names]}
                onChoose={(name) => profile.choose(name === '' ? undefined : name === 'Standard' ? null : name)} />)}
          {/* PD-ORCH-021 clauses 9 and 10: the money slider, after the reasoning chip and enabled in every run state. */}
          {money && (
            <MoneyChip stop={money.stop} following={money.following} defaultStop={money.defaultStop} levers={money.levers} live={runActive}
              onOpenDefault={money.onOpenDefault}
              onChoose={(stop) => { void money.onChoose(stop).then((r) => { if (!r.ok) setError(r.reason); }); }} />
          )}
          {/* REQ-ORCH-152: the run-start mode. It obeys the same enablement rule as its three neighbours — it
            * chooses what the NEXT run starts with, and a change made while a run is in flight takes effect only
            * for the next run (REQ-ORCH-154). PD-CHAT-001 revision 2: the strip shell, same labels and hints.
            * Revision 3: `tight` shortens the trigger to its icon — the panel keeps the released wording. */}
          {onSetRunStartMode && (
            <PopoverChip id="chip-run-start-mode" testId="chip-run-start-mode" ariaLabel={t('ui.workspaceView.runStartModeForTheNext')}
              icon="ph-play-circle" reason={chipReason} value={runStartMode} options={['auto', 'plan']} strip stripCompact={stripTight}
              labels={{ auto: t('ui.workspaceView.auto'), plan: planReleased ? t('ui.workspaceView.planFirstReleased') : t('ui.workspaceView.planFirst') }}
              /* PD-ORCH-003: the released hint names the gesture that re-arms, because choosing `plan` IS that gesture. */
              hints={{ auto: t('ui.workspaceView.startAtOnce'), plan: planReleased ? t('ui.workspaceView.approvedChooseAgainToPlanThe') : t('ui.workspaceView.planGateFirst') }}
              onChoose={(v) => { void onSetRunStartMode(v as 'auto' | 'plan').then((r) => { if (!r.ok) setError(r.reason); }); }} />
          )}
          {/* PD-ORCH-019 clause 10: the strategy of the NEXT run, beside the run-start mode and on its terms — the same
            * enablement, the same strip shell, and a change made while a run is in flight reaches the next run only. */}
          {onSetDelegationStrategy && (
            <PopoverChip id="chip-strategy" testId="chip-strategy" ariaLabel={t('ui.workspaceView.delegationStrategyForTheNextRun')}
              icon="ph-tree-structure" reason={chipReason} value={delegationStrategy} options={DELEGATION_STRATEGY_NAMES} strip stripCompact={stripTight}
              labels={STRATEGY_LABELS} hints={STRATEGY_HINTS} wave="intelligent"
              onChoose={(v) => { void onSetDelegationStrategy(v as DelegationStrategyName).then((r) => { if (!r.ok) setError(r.reason); }); }} />
          )}
          {onSetMode && <ModeSelector current={mode} enabled={runActive} onSetMode={onSetMode} strip stripCompact={stripTight} />}
          {/* REQ-LIBRARY-140 / REQ-CHAT-042: stashes whatever is typed, run or no run.
            * PD-CHAT-001 revision 2: the strip's stash is the action shell — icon only, the sentence as tooltip. */}
          {/* OQ-455: beside Attach and Stash, and like Stash enabled in every run state. It only ever inserts text. */}
          {dictation && <DictationControl host={dictation} onError={setError} onTranscript={insertDictated} />}
          {onStash && <StripActionButton icon="ph-push-pin" aria-label={t('ui.workspaceView.stashPromptForLater')} title={t('ui.workspaceView.stashPromptForLater')} data-testid="composer-stash" onClick={stash} />}
          </div>
          <div ref={stripActionsRef} className="composer__strip-actions" data-testid="composer-strip-actions">
          {/* PD-CHAT-001 revision 2: the estimate lives on the strip, so the legacy attachments row
            * below keeps only the ordered removable list — REQ-CHAT-169's own surface.
            * Revision 3: `data-estimate` mirrors the figure for the compact probe — one figure, one home. */}
          <span className="composer__estimate mono" data-lower-bound={estimate.lowerBound ? '1' : '0'} data-estimate={estimate.label} data-testid="composer-estimate-strip">{estimate.label}</span>
          {runActive && onPause && <StripActionButton icon={pausePending || session?.executionStatus === 'pausing' ? 'ph-dots-three' : 'ph-pause'} aria-label={t('ui.workspaceView.pauseTheRun')} title={t('ui.workspaceView.pauseAfterTheCurrentStep')} disabled={pausePending || session?.executionStatus === 'pausing'} onClick={() => { void pause(); }} />}
          {runActive ? (
            <>
              {/* REQ-SESSION-186's two-step stop: the hint sentence rides as tooltip + accessible description
                * (PD-CHAT-001) instead of a visible line, and the label stays the spec's own.
                * Revision 2: the stop and the queue are the strip's shells — the stop keeps its danger
                * button, the queue is the send pill in its Queue mode, so the run state the strip draws needs no
                * button family the strip does not own. PD-ORCH-005 clause 3: the stop brings the run to rest and
                * destroys nothing, so it acts at once; the confirmed, final cancel is the run-level cancel's (clause 15). */}
              <DesignButton type="button" className="btn btn-danger btn-compact" onClick={() => { void stop(); }} aria-describedby="stop-hint" title={stopPending ? t('ui.workspaceView.theStopIsPendingTheNext') : t('ui.workspaceView.stopsGracefullyASecondActivationForces')}>{stopLabel(stopPending)}</DesignButton>
              <span id="stop-hint" className="visually-hidden">{stopPending ? t('ui.workspaceView.theStopIsPendingTheNext') : t('ui.workspaceView.stopsGracefullyASecondActivationForces')}</span>
              {onSteer && (
                <DesignButton type="button" className="btn btn-secondary btn-compact" aria-label={t('ui.workspaceView.steerTheRun')}
                  title={steerDraft ? t('ui.workspaceView.sendThisMessageToTheAgent') : t('ui.workspaceView.writeAnInstructionForTheAgent')}
                  aria-describedby={deliveryId} disabled={busy && steerDraft} onClick={() => { void steerRun(); }}>{t('ui.workspaceView.steer2')}</DesignButton>
              )}
              <DesignSendPill shortLabel={t('ui.workspaceView.queue')} sendName={t('ui.workspaceView.queueTheMessageForTheNext')} disabled={busy} title={t('ui.workspaceView.queueForTheNextIterationEnter')} aria-describedby={onSteer ? deliveryId : undefined} data-testid="composer-send" />
            </>
          ) : planGate ? (
            /*
              * A DECISION TAKEN, recorded in ADR-0062 rather than read off the page. REQ-ORCH-153 says the answers
              * offered MUST be exactly three and forbids proceeding "on any default"; an open composer is a fourth
              * exit, because a typed prompt starts a new run and silently discards the pending plan. So the
              * composer's submit is locked while the gate holds and the hint names the gate as the reason and
              * points at it. The tension is with REQ-NOTIFY-050, under which `awaiting_plan_decision` presents as
              * paused and is therefore not busy: this lock is the gate's, not the status mapping's.
              */
            <DesignButton type="submit" className="btn btn-primary" disabled aria-describedby="plan-gate-hint">{t('ui.workspaceView.answerThePlanFirst')}</DesignButton>
          ) : (paused || crashLeft) && onContinue ? (
            <>
              {/* PD-ORCH-005 clause 6: both continues resume the open iteration's agents, so the count below describes
                * both — on a paused session and on one a crash left (clause 18). The strip keeps its one band
                * (PD-CHAT-001): the count and the decline stand in the notices row, and the two continues take the
                * send pill's place, so they carry short labels at every density as the pill does — `Continue` is the
                * pill's own (REQ-CHAT-005 as PD-CHAT-001 narrows it) — with the full name as accessible name and
                * tooltip. At full labels the paused strip scrolled at every density but narrow (found by phase 5's
                * second review). PD-CHAT-001 revision 4 ("The paused continues"): the continue by message reads
                * `Send`, the word of the send pill it stands in for. That revision prescribes the two continues "on a
                * paused session" only; drawing them on a crash-left one too was OQ-103's reading of clause 18's "as a
                * `paused` session does", confirmed by its ruling of 2026-10-06 (R-071) and stated by PD-ORCH-005 clause 26
                * (revision 6). */}
              <DesignButton type="button" className="btn btn-primary composer__continue" onClick={() => { void continueRun(); }} aria-label={t('ui.workspaceView.continueRun')} title={t('ui.workspaceView.continueRun')} aria-describedby={resumable ? 'composer-resume-count' : undefined}>{t('ui.workspaceView.continue')}</DesignButton>
              <DesignButton type="submit" className="btn btn-secondary composer__continue" disabled={busy} aria-label={t('ui.workspaceView.continueWithAMessage')} title={t('ui.workspaceView.continueWithAMessage')} aria-describedby={resumable ? 'composer-resume-count' : undefined}>{t('common.send')}</DesignButton>
            </>
          ) : (
            /*
              * Part AS — REQ-WORKSPACE-112: while the setup prompt is unanswered the Send control is
              * DISABLED and names its reason, on both channels REQ-CHAT-007 requires (the tooltip and the
              * accessible description — the lesson of PD-CHAT-001's first execution). Only that limb
              * disables: REQ-CHAT-007's cancelling refusal is still raised on submit, unchanged.
              * PD-CHAT-001 revision 2 (R-040 choice B): the send is the strip's short pill — the mode's
              * short label visible ("Run" / "Continue" / "Queue"), the spec's own wording as the
              * accessible name, so REQ-CHAT-005 still states the mode and the strip stays one band.
              */
            <DesignSendPill shortLabel={sendShortLabel} sendName={projectSetupPending ? PROJECT_SETUP_SEND_REASON() : sendName} disabled={busy || projectSetupPending} title={projectSetupPending ? PROJECT_SETUP_SEND_REASON() : undefined} aria-describedby={projectSetupPending ? sendReasonId : resumable ? 'composer-resume-count' : undefined} data-testid="composer-send" />
          )}
          </div>
        </div>
        </div>
        <div className="composer__attachments" data-testid="composer-attachments" hidden={attachments.length === 0}>
          {attachments.length > 0 && <ol className="composer__attachment-list">
            {attachments.map((a, i) => <li key={`${a.name}-${i}`}>
              <img alt="" src={`data:${a.mediaType};base64,${a.base64}`} />
              <span>{t('ui.workspaceView.bytes', { name: a.name, mediaType: a.mediaType, n: formatNumber(a.size) })}</span>
              <DesignButton type="button" className="btn btn-ghost" disabled={busy} aria-label={t('ui.workspaceView.remove', { name: a.name })} onClick={() => setAttachments((xs) => xs.filter((_, x) => x !== i))}>{t('ui.workspaceView.remove2')}</DesignButton>
            </li>)}
          </ol>}
        </div>
        {/*
          * PD-CHAT-001 revision 2: the strip carries the controls, so the old two-row composition
          * (`.composer__chips` first band, `.composer__actions` second) is gone. Revision 4 ("The strip"): a notice and
          * the action that belongs to it — the plan gate's hint, the pause's statement, the count of agents a continue
          * resumes and "Continue without them" — stand in this notices row below the dock.
          */}
        <div className="composer__notices">
          {runActive && onSteer && (
            <span id={deliveryId} className="composer__hint">
              {steerDraft || (text.trim() === '' && attachments.length === 0)
                ? t('ui.workspaceView.steerGuidesTheNextStepQueue')
                : t('ui.workspaceView.steerOpensASeparateInstructionFor')}
            </span>
          )}
          {projectSetupPending && <span id={sendReasonId} className="visually-hidden">{PROJECT_SETUP_SEND_REASON()}</span>}
          {planGate && <span id="plan-gate-hint" className="composer__hint">{t('ui.workspaceView.aPlanIsWaitingForYour')}</span>}
          {paused && !planGate && <span className="composer__hint">{t('ui.workspaceView.pausedRunControlsNeedTheRun')}</span>}
          {resumable && (
            /* PD-ORCH-005 clauses 6 and 19: the continue states how many agents will resume, and the Continue action
             * alone offers to continue without them — confirmed, since it ends them `cancelled` for good (clauses 3 and
             * 5); a continue by message resumes. On a session a crash left too (clause 18). */
            <div className="composer__resume" data-testid="composer-resume">
              <span id="composer-resume-count" className="composer__hint" data-testid="composer-resume-count">{resumeCountText(resumable.agents)}</span>
              {/* `resumable` is set only on a paused session or one a crash left, so the decline needs only its handler. */}
              {onContinue && (
                <>
                  <DesignButton type="button" className="btn btn-ghost btn-compact" data-testid="composer-continue-without" onClick={() => setConfirming('decline')}
                    title={declineText(resumable.agents)} aria-describedby="composer-decline-hint">{t('ui.workspaceView.continueWithoutThem')}</DesignButton>
                  <span id="composer-decline-hint" className="visually-hidden">{declineText(resumable.agents)}</span>
                </>
              )}
            </div>
          )}
        </div>
      </form>
      {confirming === 'cancelRun' && (
        <AgentCancelConfirm agent={{ id: RUN_AGENT_ID, name: t('ui.workspaceView.theRun') }} agents={session?.agents ?? []} testId="cancel-run-confirm" onCancel={() => setConfirming(null)} onConfirm={() => { setConfirming(null); void cancelRun(); }} />
      )}
      {confirming === 'decline' && resumable && (
        <ConfirmDialog title={t('ui.workspaceView.continueWithoutThem2')} body={declineText(resumable.agents)} confirmLabel={t('ui.workspaceView.continueWithoutThem')} cancelLabel={t('ui.workspaceView.keepThem')} destructive testId="decline-confirm" onCancel={() => setConfirming(null)} onConfirm={() => { setConfirming(null); void continueRun(true); }} />
      )}
      {confirming !== null && confirming !== 'cancelRun' && confirming !== 'decline' && (
        <AgentCancelConfirm agent={confirming.agent} agents={session?.agents ?? []} onCancel={() => setConfirming(null)} onConfirm={() => { const target = confirming.agent; setConfirming(null); void onCancelAgent?.(target.id).then((r) => { if (!r.ok) setError(r.reason); }); }} />
      )}
      {steering && onSteer && <SteerDialog target={steering} onSteer={onSteer} onClose={() => setSteering(null)} />}
    </div>
  );
}
