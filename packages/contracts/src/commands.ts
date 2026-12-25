import { t } from '@rotaris/i18n';
import { SideChatMessagesSchema } from './side-chat.js';
import { PAUSE_RESOLUTIONS, PausePayloadSchema, PLAN_DECISIONS, ControlRequestSchema } from './control.js';
import { CONFIG_KEY_PATH_MAX, CONFIGURE_SCOPES } from './configuration-keys.js'; // PD-CONFIG-014
import { CONFIG_SCOPES, DesktopSaveSchema, LiveStateSchema, SANDBOX_MODE_NAMES } from './config.js';
import { z } from 'zod';
import { MoneyStopSchema } from './money-slider.js'; // PD-ORCH-021
import { ContextSizeSchema } from './context-size.js'; // PD-MONITOR-014
import { SessionGoalSchema } from './goal.js'; // PD-ORCH-023
import { RunOverridesSchema } from './run-overrides.js'; // PD-CONFIG-021
import { HOOK_AGENT_IDS } from './hooks.js';
import { PROVIDER_DIALOG_MODES } from './providers.js';
import { ONBOARDING_OUTCOMES } from './onboarding.js';
import { PaneLayoutSchema } from './repository.js';
import { PromptListSchema } from './library.js';
import { ImprovementCommandSchema } from './improvements.js';
import { ImageAttachmentInputSchema } from './channels.js';
import { RequirementsCommandSchema, RequirementsRunsCommandSchema } from './requirements.js'; // Parts AK and AP
import { TERMINAL_COMMAND_SCHEMAS, TERMINAL_WINDOW_COMMAND_SCHEMAS } from './terminal.js';
import { PROMPTS_COMMAND_SCHEMAS } from './slash.js'; // Part AO
import { SKILLS_COMMAND_SCHEMAS } from './skills.js'; // ADR-0063
import { REAUTH_COMMAND_SCHEMAS } from './reauth.js'; // REQ-NOTIFY-071/078
import { PROJECT_CHAT_COMMAND_SCHEMAS } from './project-chat.js'; // PD-ORCH-024
import { AUTH_RECOVERY_COMMAND_SCHEMAS } from './auth-recovery.js'; // REQ-NOTIFY-072..080
import { DIAGNOSTICS_COMMAND_SCHEMAS } from './diagnostics.js'; // REQ-SHELL-163, REQ-STARTUP-129
import { NoticeSeveritySchema } from './notices.js'; // Part AO
import { DICTATION_AUDIO_MAX_BASE64, FREE_TEXT_MAX, jsonBounded, LIST_MAX, NAME_MAX, PATH_MAX } from './limits.js'; // OQ-467, PD-CHAT-011

/**
 * REQ-SHELL-069: the pane-layout views registered so far — the Overview's, the Git view's (REQ-GIT-153) and,
 * from Part X, the Library's, each named on the wire by its `panels/{view-key}/state` key (`PANE_LAYOUT_PREFERENCE_KEYS`,
 * since 2026-10-14). `library` is REQ-SHELL-069's rule applied without a suffix: the view key is the
 * lower-cased view name of REQ-SHELL-023, and the `{view}.{arrangement}` form is for "a view carrying more than
 * one independent multi-pane arrangement", which the Library does not — the Prompts tab's one split is the whole
 * of it (REQ-LIBRARY-106), and the other two tabs declare no divider.
 *
 * `display/groupToolCalls` is REQ-CHAT-067's tool-grouping switch, default ON — a desktop preference in the preference
 * store (REQ-CONFIG-405), explicitly NOT part of the YAML configuration surface, unlike REQ-CHAT-166's four caps.
 * Part AA registers the transcript's two display preferences, both **user-wide desktop preferences**
 * (REQ-CONFIG-405) and neither part of the YAML configuration surface: **`display/showReasoning`**, the key
 * REQ-CHAT-167 names literally, default **off**; and **`display/autoCollapseTools`** (REQ-CHAT-067), default
 * **off**. REQ-CHAT-166's four tool-content caps are NOT here — those are workspace configuration, written to
 * the `display` section of `agents.yaml`, and are Part Z's.
 *
 * Part AB adds `panels/workspace/state` (with its `panels/workspace/panes`) — REQ-CHAT-010's transcript/composer
 * divider, an ordinary multi-pane divider under REQ-SHELL-069's key rule, keyed by the lower-cased view name
 * `workspace` for the same reason the Library's is keyed `library`. Until 2026-10-14 Part AB's record was named
 * `panels/workspace`, one stored object the store's table does not list; that name is retired, never reused.
 * The **composer draft** is deliberately NOT here: REQ-SHELL-159 registers it as `workspaces/{workspace-key}/
 * composerDraft`, a key parametrised by the open workspace, and a renderer that could name the parameter could
 * name another workspace's draft — which is exactly what REQ-CHAT-015's last sentence forbids. It travels as
 * `composer.readDraft` / `composer.writeDraft` below, which carry no key at all: main derives it from the
 * workspace it has open, so the renderer cannot ask for a draft that is not its own.
 */
// Part AK2
/**
 * Spec 08 §Persisted state (Part AK′; REQ-TRACE-301): the requirements board's person-level keys, reachable from a
 * window through `prefs.get` / `prefs.set` like every other key of that table, and ONE placeholder for the
 * per-workspace fold key. `workspaces/{workspace}/requirementColumnFolds` is written literally by the renderer and
 * resolved by MAIN to `workspaces/<digest of the open workspace>/requirementColumnFolds` (REQ-TRACE-312), the same
 * discipline the composer draft takes above: a renderer names no workspace, so a fold recorded in one workspace
 * cannot be read into another (REQ-TRACE-497's "a fold made in one workspace taking effect in another").
 */
export const REQUIREMENT_FOLDS_PREFERENCE_KEY = 'workspaces/{workspace}/requirementColumnFolds';
/**
 * REQ-SHELL-069 with REQ-SHELL-006's table: a pane layout travels as one `PaneLayout` record named by its view's registered
 * `panels/{view-key}/state` key, and main reads and writes it whole across the table's three keys — that state, the view's
 * `panels/{view-key}/panes` and the one `panels/version` stamp (`PreferenceStore.readLayout` / `writeLayout`). Until
 * 2026-10-14 the record was named `panels/<view>` and stored as one object under that name, which the table does not list.
 * PD-SHELL-022 adds `panels/sidebar/state`, the open sidebar's width: one pane, keyed `sidebar`, a key that names no view.
 */
export const PANE_LAYOUT_PREFERENCE_KEYS = ['panels/overview/state', 'panels/git/state', 'panels/library/state', 'panels/workspace/state', 'panels/sidebar/state'] as const;
export const REQUIREMENTS_PREFERENCE_KEYS = ['requirements/filter/text', 'requirements/filter/epic', 'requirements/filter/source', 'requirements/filter/lifecycle', 'requirements/filter/health', 'requirements/filter/priority', 'requirements/sort', 'requirements/blocked_column', 'requirements/axis', 'requirements/fullPermissionRuns', 'requirements/fullPermissionNoticeSuppressed', 'requirements/answerWaitSeconds', REQUIREMENT_FOLDS_PREFERENCE_KEY] as const;
const PREFERENCE_COMMAND_KEYS = ['ui/reduced_motion', 'appearance/themeChosen', 'interface/language', 'interface/settingsTab', ...PANE_LAYOUT_PREFERENCE_KEYS, 'interface/agentPopout', 'interface/terminalPopout', 'interface/worktreeCleanupPrompt', 'notifications/desktop', 'display/groupToolCalls', 'display/showReasoning', 'display/autoCollapseTools', ...REQUIREMENTS_PREFERENCE_KEYS] as const;

/**
 * Channel 5: request/response. Every command returns an explicit outcome
 * value rather than throwing across the boundary, because REQ-NOTIFY-005
 * needs a headline and a detail block, which is a value (ADR-0044).
 *
 * The reconcile of REQ-MONITOR-226, the subscribe/unsubscribe of
 * REQ-SHELL-151 and the page-older-rows of REQ-SESSION-192 are all commands.
 * No sixth channel exists for reconciliation: the response is ordinary
 * traffic on channels 1 and 2.
 */
/**
 * OQ-467 (ruled 2026-11-01 under R-072): every string a command carries is bounded — free text at `FREE_TEXT_MAX`, a path,
 * URL or key at `PATH_MAX`, a name or identifier at `NAME_MAX`, a list at `LIST_MAX` items, an open-shaped payload by its
 * JSON length (`limits.ts`, which names each figure and its reason; `limits.test.ts` walks this union and fails a string
 * or a list left without one). A request past a bound is `command.malformed`, its headline naming the field and the
 * bound (`malformedHeadline`), never the value. `DICTATION_AUDIO_MAX_BASE64` (OQ-455) moved there too, since an image
 * attachment takes the same bound (PD-CHAT-011).
 */

export const CommandOutcomeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.unknown().optional() }),
  z.object({ ok: z.literal(false), code: z.string(), headline: z.string(), detail: z.string().optional() }),
]);
export type CommandOutcome = z.infer<typeof CommandOutcomeSchema>;

export const CommandRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('shell.hello') }),
  z.object({ kind: z.literal('theme.get') }),
  z.object({ kind: z.literal('theme.set'), name: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('prefs.get'), key: z.enum(PREFERENCE_COMMAND_KEYS) }),
  /** REQ-SHELL-069: a pane layout is a versioned record under `panels/`, per user. */
  z.object({ kind: z.literal('prefs.set'), key: z.enum(PREFERENCE_COMMAND_KEYS), value: z.union([z.boolean(), z.string().max(FREE_TEXT_MAX), PaneLayoutSchema]) }),
  /**
   * REQ-CHAT-015 / REQ-SHELL-159 / REQ-NOTIFY-066 (Part AB): the composer draft of the workspace this instance
   * has open. Neither command names a key or a workspace — main resolves `workspaces/{workspace-key}/composerDraft`
   * from the workspace it opened — so "a draft stored against one workspace MUST NOT appear in the composer of
   * any other workspace" holds by construction rather than by the renderer being careful. The write carries the
   * text verbatim, including the empty string, which is how a cleared composer is cleared in the store too.
   */
  z.object({ kind: z.literal('composer.readDraft') }),
  z.object({ kind: z.literal('composer.writeDraft'), text: z.string().max(FREE_TEXT_MAX) }),
  /**
   * REQ-CHAT-011: a submission with no session starts one; the text becomes row 0, kind `user`.
   * REQ-SHELL-125 / REQ-GIT-021 (Part O), PD-SHELL-019: `/new worktree` sends isolation with its branch (the id it was
   * derived from is the one main minted through `session.newId`); `attach` and `sandboxMode` remain for callers that
   * name them, never isolation and attach both (REQ-GIT-021's refusal).
   */
  z.object({ kind: z.literal('session.start'), profileName: z.string().min(1).max(100).nullable().optional(), prompt: z.string().max(FREE_TEXT_MAX), attachments: z.array(ImageAttachmentInputSchema).max(10).optional(), isolation: z.object({ branch: z.string().max(NAME_MAX).min(1) }).optional(), attach: z.object({ path: z.string().max(PATH_MAX).min(1) }).optional(), sandboxMode: z.enum(SANDBOX_MODE_NAMES).optional(), moneyStop: MoneyStopSchema.optional(), contextSize: ContextSizeSchema.optional(), goal: SessionGoalSchema.optional(), runOverrides: RunOverridesSchema.optional() }).refine((v) => v.prompt.trim() !== '' || (v.attachments?.length ?? 0) > 0, { error: () => t('contracts.commands.aPromptOrAttachmentIsRequired') }),
  /**
   * PD-SHELL-019: the id `/new worktree` derives its default branch from; main mints it and uses it for the next isolated
   * start. Answered `{sessionId, isolationRequired}`: PD-GIT-001's count for the window's workspace, above zero or
   * unreadable (REQ-GIT-119).
   */
  z.object({ kind: z.literal('session.newId') }),
  z.object({ kind: z.literal('session.list') }),
  /**
   * Part Y — the Library's Artifacts tab and its inspector (REQ-LIBRARY-108/131..136). Main relays each to the
   * run host, which owns the store and the session's files, exactly as it relays `timeline.append`.
   */
  z.object({ kind: z.literal('artifacts.list') }),
  z.object({ kind: z.literal('artifacts.body'), ref: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('artifacts.save'), ref: z.string().max(NAME_MAX).min(1), body: z.string().max(FREE_TEXT_MAX) }),
  /** REQ-LIBRARY-109..120/166..176: workspace-scoped improvement review and user-chosen exports. */
  z.object({ kind: z.literal('improvements'), command: jsonBounded(ImprovementCommandSchema) }), // OQ-467: `save-collected` carries an open-shaped artifact, held to FREE_TEXT_MAX as JSON here, at the renderer boundary only
  z.object({ kind: z.literal('improvements.export'), artifactId: z.string().max(NAME_MAX).min(1).optional() }),
  z.object({ kind: z.literal('improvements.undoReview'), id: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('improvements.start'), artifactId: z.string().max(NAME_MAX).min(1) }),
  /** PD-LIBRARY-002: the user's explicit gesture, and the only way a retrospective ever starts. */
  z.object({ kind: z.literal('improvements.retrospective') }),
  /**
   * PD-LIBRARY-002 revision 2, clause (e) (OQ-236): the improvement activity as it stands, its `retrospective_pending` that
   * of the asking window's own workspace — read by a main window as it mounts, after it has subscribed to
   * `improvement:activity`, so a window opened while a retrospective is pending draws the gesture at rest at once.
   */
  z.object({ kind: z.literal('improvements.activity') }),
  z.object({ kind: z.literal('improvements.rollbackPreview'), artifactId: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('improvements.rollback'), artifactId: z.string().max(NAME_MAX).min(1), force: z.boolean() }),
  /** REQ-MONITOR-168 / REQ-GIT-102: the repository card's reads, relayed to the workspace service (ADR-0038). */
  z.object({ kind: z.literal('repository.read') }),
  /** REQ-GIT-105: the Git view's refresh, relayed to the workspace service; a missing Git raises REQ-GIT-104's notice in main. */
  z.object({ kind: z.literal('git.read') }),
  /** REQ-GIT-110/115: the user's own worktree at the user's own path — not under `.rotaris/`. */
  z.object({ kind: z.literal('worktree.create'), branch: z.string().max(NAME_MAX).min(1), path: z.string().max(PATH_MAX).min(1) }),
  /** REQ-GIT-111/117: `force` only after Git refused for uncommitted work and the second confirmation was accepted. */
  z.object({ kind: z.literal('worktree.remove'), path: z.string().max(PATH_MAX).min(1), force: z.boolean() }),
  /** REQ-GIT-116: whether a directory exists and is non-empty, for the dialog's live message (the renderer has no filesystem). */
  z.object({ kind: z.literal('worktree.probePath'), path: z.string().max(PATH_MAX).min(1) }),
  /**
   * ADR-0039 (Part P): the checkpoints card and its restore flow. The listing reads rows only (REQ-GIT-050); the preview
   * and the restore are main's orchestration over the run host (rows, liveness) and the workspace service (Git);
   * one desktop checkpoint operation is in flight at a time (REQ-GIT-091) — a second is declined with code `checkpoint.busy`.
   */
  z.object({ kind: z.literal('checkpoints.list'), sessionId: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('checkpoints.preview'), sessionId: z.string().max(NAME_MAX).min(1), sequence: z.number().int().nonnegative() }),
  z.object({ kind: z.literal('checkpoints.restore'), sessionId: z.string().max(NAME_MAX).min(1), sequence: z.number().int().nonnegative(), force: z.boolean() }),
  z.object({ kind: z.literal('session.resume'), sessionId: z.string().max(NAME_MAX).min(1) }),
  /**
   * PD-SHELL-001 revision 3 (OQ-292, ruled 2026-10-14 under R-072): a `focus-session` notice action, pressed in any window.
   * Main reaches `workspace` — the window holding it surfaced, else one added for it — and asks THAT window, on channel 16, to
   * focus the session through its own load. An added window holds the request until its renderer reports `session.focusReady`.
   */
  z.object({ kind: z.literal('session.focusFromNotice'), sessionId: z.string().max(NAME_MAX).min(1), workspace: z.string().max(PATH_MAX).min(1) }),
  /**
   * The asking main window's renderer listens on channel 16 from now on; answered `{ sessionId }`, the focus request held for
   * it while it could not take one (a window the reach added, still loading), or null. A request is delivered once.
   */
  z.object({ kind: z.literal('session.focusReady') }),
  /** REQ-CHAT-011 again for a loaded session with no active run: append the user row. */
  z.object({ kind: z.literal('session.prompt'), sessionId: z.string().max(NAME_MAX), prompt: z.string().max(FREE_TEXT_MAX), attachments: z.array(ImageAttachmentInputSchema).max(10).optional() }).refine((v) => v.prompt.trim() !== '' || (v.attachments?.length ?? 0) > 0, { error: () => t('contracts.commands.aPromptOrAttachmentIsRequired') }),
  /** REQ-CHAT-173: thumbnail bytes are fetched on demand and never join a transcript snapshot. */
  /**
   * REQ-NOTIFY-045 / REQ-NOTIFY-030 / REQ-CHAT-173 (OQ-178): a notice's retry with a blank draft — the engine resubmits the
   * session's last submitted prompt with its images, read back from the session's directory (`Sessions.retry`), so the
   * renderer names the session and nothing else: no prompt text and no image bytes cross the boundary again.
   */
  z.object({ kind: z.literal('session.retry'), sessionId: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('session.readAttachment'), sessionId: z.string().max(NAME_MAX).min(1), path: z.string().max(PATH_MAX).min(1), digest: z.string().length(64).regex(/^[0-9a-f]{64}$/) }),
  /**
   * REQ-SESSION-110 / REQ-MONITOR-125: resolve a pause, or continue a paused session or one a crash left (PD-ORCH-005
   * clause 18). `withoutPaused` is clause 6's "continue without them": the agents the rest or the crash left end
   * `cancelled` instead of resuming.
   */
  z.object({ kind: z.literal('session.continue'), sessionId: z.string().max(NAME_MAX).min(1), action: z.enum(PAUSE_RESOLUTIONS), withoutPaused: z.boolean().optional() }),
  /**
   * REQ-ORCH-153/154 (ADR-0062): the plan gate's two entries. A session command and not a control operation —
   * the run is PARKED at the gate, so there is no live run to control and the answer must reach a session whose
   * hosting process may have exited since. `planEdit` writes the user's text and approves nothing; `planDecision`
   * carries one of exactly three answers, with the stated changes `revise` hands to the next cycle.
   */
  z.object({ kind: z.literal('session.planEdit'), sessionId: z.string().max(NAME_MAX).min(1), text: z.string().max(FREE_TEXT_MAX) }),
  z.object({ kind: z.literal('session.planDecision'), sessionId: z.string().max(NAME_MAX).min(1), decision: z.enum(PLAN_DECISIONS), changes: z.string().max(FREE_TEXT_MAX).optional() }),
  /**
   * PD-ORCH-003: re-arm the gate for a session whose approval released it. The third entry, and a session
   * command for the same reason as the other two. It is the only way back to a held gate inside a session,
   * which is what keeps the release visible rather than permanent — nothing in the run re-arms itself.
   */
  z.object({ kind: z.literal('session.planRearm'), sessionId: z.string().max(NAME_MAX).min(1) }),
  /**
   * REQ-MONITOR-194 / REQ-MONITOR-146: the composer's "Model for the next run" chose `modelKey` for the session this window
   * follows. The renderer writes the choice to the configuration first (`config.setField`); this tells the engine it was an
   * explicit choice, which clears the exclusion of the pair if the session holds it out of quota (`Sessions.chooseNextModel`).
   */
  z.object({ kind: z.literal('session.chooseNextModel'), sessionId: z.string().max(NAME_MAX).min(1), modelKey: z.string().max(NAME_MAX).min(1) }),
  /**
   * PD-CONFIG-021 clause 1: a composer choice for the next run of a session that holds a run profile, over the profile and in
   * no configuration scope. The run host holds it until a run has used it; `config.preview` shows what it comes to.
   */
  z.object({ kind: z.literal('session.overrideNextRun'), sessionId: z.string().max(NAME_MAX).min(1), runOverrides: RunOverridesSchema }),
  /** REQ-SESSION-109: a surface attached to a session paused at the limit asks main for the dialog; the dialog window reads its payload. */
  z.object({ kind: z.literal('pause.present'), payload: PausePayloadSchema }),
  z.object({ kind: z.literal('pause.payload') }),
  /** Begin following: every attach starts with a whole-session update (REQ-MONITOR-214). */
  z.object({ kind: z.literal('session.subscribe'), sessionId: z.string().max(NAME_MAX) }),
  z.object({ kind: z.literal('session.unsubscribe'), sessionId: z.string().max(NAME_MAX) }),
  /**
   * REQ-NOTIFY-031/032 with REQ-MONITOR-249/252: the window no longer shows the session — "New session" released it to run
   * on in the background — so main stops counting it as focused there. The relay subscription stays, so its background
   * notices and terminal frames still reach the window; `session.unsubscribe` is the one that drops it.
   */
  z.object({ kind: z.literal('session.release'), sessionId: z.string().max(NAME_MAX) }),
  z.object({ kind: z.literal('session.reconcile'), sessionId: z.string().max(NAME_MAX) }),
  z.object({ kind: z.literal('session.pageOlder'), sessionId: z.string().max(NAME_MAX), beforeIndex: z.number().int() }),
  /** ADR-0010 channel 1 over channel 5: the shell resolves focus to a session id before sending (ADR-0013). */
  z.object({ kind: z.literal('session.control'), request: ControlRequestSchema }),
  /**
   * PD-NOTIFY-002 — what a person does to the bell, each naming entries by identifier and none a project: the panel closed over
   * these entries (clause 8), they were removed one by one or by "Clear all" (clause 9), the acknowledgement of one was closed
   * (clause 7), or the project of a notice announced elsewhere is to be opened (clause 5), which main reads from its own entry.
   */
  z.object({ kind: z.literal('notice.read'), noticeIds: z.array(z.number().int()).max(LIST_MAX) }),
  z.object({ kind: z.literal('notice.remove'), noticeIds: z.array(z.number().int()).max(LIST_MAX) }),
  z.object({ kind: z.literal('notice.close'), noticeId: z.number().int() }),
  z.object({ kind: z.literal('notice.openProject'), noticeId: z.number().int() }),
  /**
   * PD-NOTIFY-002: the entries the asking window's bell lists, in channel 4's shape, once every publication accepted before the
   * question is applied. A window asks once, at boot, after registering for channel 4; main then announces what no window could.
   */
  z.object({ kind: z.literal('notice.list') }),
  /**
   * The updater (first-release-plan.md §4.6, 2026-09-28) — the two notice actions REQ-NOTIFY-044 named with no target
   * until now. `update.install` is `Update now` on the offer notice and `Try again` on the failure notice
   * (REQ-STARTUP-116, REQ-STARTUP-120): main holds the offer, runs REQ-STARTUP-122's sequence and reports through the
   * same notice; the renderer names no version, no asset and no URL. `update.restart` is `Restart now` on the
   * `Update installed` notice and on no other (REQ-STARTUP-121): the hand-over of the instance record to the updated
   * installation. Both are refused, never queued, while an update operation is in flight (REQ-STARTUP-114).
   */
  z.object({ kind: z.literal('update.install') }),
  z.object({ kind: z.literal('update.restart') }),
  /**
   * PD-STARTUP-008 item 1 and UD-2, REQ-STARTUP-170 (R-117): cancel the update download that is running — the
   * `cancel-update` notice action, pressed on the download notice or on the title-bar indicator (PD-SHELL-018). It carries
   * nothing: main holds the one download. It is not an update operation of REQ-STARTUP-114 and is never refused while a
   * download runs; it answers once the transfer has ended, within REQ-STARTUP-170's 2 s, or with nothing to cancel.
   */
  z.object({ kind: z.literal('update.cancel') }),
  /**
   * PD-SHELL-018 (R-117): the updater's phase as channel 17 (`update:state`) carries it, read once by a window that mounts
   * after a download started — after it subscribes, as `improvements.activity` is read — so a window opened during a
   * download draws the indicator at once.
   */
  z.object({ kind: z.literal('update.state') }),
  /**
   * PD-SHELL-020 (R-147): the updater's already-held local state for Settings › About's Updates region (channel,
   * latest version seen, check policy, last checked instant, status and available action). Makes zero network requests
   * (REQ-SHELL-139).
   */
  z.object({ kind: z.literal('update.about') }),
  /**
   * PD-STARTUP-014, PD-SHELL-018 revision 2 (OQ-556; R-117): the link-only offer's `open-release-page` action. It carries
   * nothing: main holds the page beside the offer, checks it at the press and opens it in the default browser, so no address
   * crosses from a renderer. A press with no such offer held is a log line and nothing else.
   */
  z.object({ kind: z.literal('update.openReleasePage') }),
  /** REQ-SESSION-201: main supplies the dialogs and nothing else; the work runs in the workspace service (ADR-0002 c.7). */
  z.object({ kind: z.literal('workspace.backup') }),
  z.object({ kind: z.literal('workspace.restore') }),
  /**
   * OQ-281 (ruled 2026-10-14 under R-072), REQ-SESSION-202: Settings › Project's "Start a new session store…", offered only
   * while this window's workspace holds `workspace.store-missing`. Main asks first, Cancel the default; the work is the
   * workspace service's. Carries nothing: the window names the workspace.
   */
  z.object({ kind: z.literal('workspace.establishStore') }),
  /**
   * Stage B — REQ-SHELL-021 / REQ-WORKSPACE-009: the title-bar chip's flow, raised by the window the user is
   * looking at. It carries **no folder**: main evaluates the gates, opens the native chooser and performs the
   * replacement (REQ-SHELL-017), so a renderer can neither name a workspace it was not given nor skip a gate.
   * Answered `{ cancelled: true }` for a gate that declined or a chooser the user dismissed, which REQ-SHELL-021
   * makes the same observable outcome: no window, workspace or stored preference moves.
   */
  /**
   * Stage B / Stage C. It carries no folder — main owns the gates, the chooser and the reading of every answer.
   * `newWindow` is `PD-SHELL-001`'s add route, decided by the GESTURE before the chooser opens (a native chooser
   * carries no buttons of ours, REQ-SHELL-164), and it is the whole difference between the two outcomes: with it,
   * REQ-SHELL-021's three gates are not evaluated and no window is closed.
   */
  // `general` (PD-WORKSPACE-011): the general workspace is taken as the chosen folder and no chooser is shown.
  z.object({ kind: z.literal('workspace.choose'), newWindow: z.boolean().optional(), general: z.boolean().optional() }),
  /**
   * REQ-SHELL-040 / REQ-WORKSPACE-019: the status strip's workspace-path link opens the window's workspace folder in the
   * OS file manager. The renderer names no path: main opens the folder of the window that asked, and a failure is answered
   * as a refusal naming the path, which the renderer reports through the transient error surface (REQ-SHELL-112).
   */
  z.object({ kind: z.literal('workspace.openFolder') }),
  /** REQ-SHELL-044/045: the status strip's tokens and cost — this workspace's runs so far (OQ-190's build reading, confirmed 2026-10-06 by R-071). */
  z.object({ kind: z.literal('workspace.usage') }),
  /** PD-SESSION-006 (R-149): read-only observed session-store metrics for Settings › Session store; main resolves the window's workspace. */
  z.object({ kind: z.literal('workspace.storeStatus') }),
  /**
   * Part AA — REQ-CHAT-076: an `http(s)` link in transcript text opens in the SYSTEM BROWSER. The renderer is
   * sandboxed and must never navigate (ADR-0051), so a link is an element that asks for this command; main is
   * the only process that may hand a URL to the platform. **The opening is acknowledged and a failure is
   * reported**, never passed silently, which is why it is a command with an outcome rather than a fire-and-forget
   * message. Main refuses anything that is not `http:` or `https:` — the text is model-authored, and a
   * `file:`, `javascript:` or shell scheme reaching `shell.openExternal` would execute at the reader's expense.
   */
  z.object({ kind: z.literal('shell.openExternal'), url: z.string().max(PATH_MAX).min(1) }),
  /**
   * Part AG — REQ-SHELL-142: the About page's third-party licence bundle. It is a **local** file shipped with the
   * build, so it cannot travel through `shell.openExternal`, which refuses every scheme but `http(s)` for the
   * reason stated above. The renderer names no path: main knows where the build put the bundle and answers a
   * refusal when there is none, which is the branch that reaches in a build that ships no notices file.
   */
  z.object({ kind: z.literal('shell.openThirdPartyLicenses') }),
  /**
   * REQ-CONFIG-437 with REQ-CONFIG-350/464 (B2, 2026-11-09): the guided `web_search` card NAMES the configuration
   * file and offers to open it, so step 2's file edit is two actions rather than a scavenger hunt. The command
   * carries **nothing** — the renderer names no path; main resolves the asking window's own workspace file
   * (`<workspace>/.rotaris/agents.yaml`, the very path the MCP listing reports as `configFile`) and hands it to the
   * platform opener, bounded as `shell.openThirdPartyLicenses`'s is. Opening a file authors nothing (REQ-CONFIG-464).
   */
  z.object({ kind: z.literal('shell.openConfigFile') }),
  /** REQ-TOOLS-063: the approval dialog window asks main for the request it was opened for, and how many others wait. */
  z.object({ kind: z.literal('approval.payload') }),
  /**
   * Part AC — REQ-CHAT-098/103 (098 superseded by PD-CHAT-002): the approval trailer row shares the question trailer's one click handler, and an
   * approval's modal is a separate window (ADR-0019/ADR-0048), so "re-openable while pending" means raising the
   * window that is already up. Main answers false when the named request has no open dialog — a queued request
   * cannot jump the queue (REQ-TOOLS-063 shows one at a time, oldest first).
   */
  z.object({ kind: z.literal('approval.raise'), requestId: z.string().max(NAME_MAX).min(1) }),
  /** ADR-0015: the Hooks tab (REQ-HOOKS-103..105/109/136/137) and the review dialog (REQ-HOOKS-106/107). Every read re-reads the sources (REQ-CONFIG-014). */
  z.object({ kind: z.literal('hooks.summary'), sessionId: z.string().max(NAME_MAX).optional() }),
  /**
   * ESC-34 / REQ-NOTIFY-044: `workspace` is the notice action's named workspace. Main reaches it first — the window
   * holding it surfaced, else one added for it (OQ-267) — and reviews THAT workspace's hooks; with none, the window that
   * asked (the Hooks tab's own Review control).
   */
  z.object({ kind: z.literal('hooks.review'), workspace: z.string().max(PATH_MAX).min(1).optional() }),
  z.object({ kind: z.literal('hooks.reviewPayload') }),
  z.object({ kind: z.literal('hooks.reviewDecide'), trusted: z.boolean() }),
  z.object({ kind: z.literal('hooks.clearDecision') }),
  z.object({ kind: z.literal('hooks.setToggle'), agent: z.enum(HOOK_AGENT_IDS), hookId: z.string().max(NAME_MAX).nullable(), on: z.boolean() }),
  /** REQ-ORCH-026: the built-in playbook catalogue for the settings listing. */
  z.object({ kind: z.literal('playbooks.catalogue') }),
  /** ADR-0037: Tier A through the workspace service (read, save, write a field); Tier B's live state to the run host. */
  z.object({ kind: z.literal('config.read') }),
  /**
   * PD-CONFIG-021 clause 2: the configuration the next run would start with, as `config.read`'s snapshot: a new session's under
   * the profile and choices named (`profileName` as `session.start` reads it), or `sessionId`'s under what it holds.
   */
  z.object({ kind: z.literal('config.preview'), sessionId: z.string().max(NAME_MAX).min(1).optional(), profileName: z.string().min(1).max(100).nullable().optional(), runOverrides: RunOverridesSchema.optional() }),
  z.object({ kind: z.literal('config.save'), save: DesktopSaveSchema }),
  z.object({ kind: z.literal('config.setField'), scope: z.enum(CONFIG_SCOPES).optional(), patch: jsonBounded(z.record(z.string().max(NAME_MAX), z.unknown())) }),
  /**
   * PD-CONFIG-014 revision 3 (clause 7): the Undo on a `configure` set's transcript row — the setting put back to the value
   * it held before (removed where the file did not state it), only while the file still holds the value the change wrote.
   */
  z.object({ kind: z.literal('config.undoAgentChange'), setting: z.string().min(1).max(CONFIG_KEY_PATH_MAX), scope: z.enum(CONFIGURE_SCOPES), stated: z.boolean(), before: jsonBounded(z.unknown()).optional(), after: jsonBounded(z.unknown()) }),
  z.object({ kind: z.literal('config.liveState'), state: LiveStateSchema }),
  /**
   * OQ-455..458: one recording, as the renderer's recorder wrote it, answered `{ text }`. Five minutes of the recorder's default
   * opus fit well inside the bound, so one oversized request cannot hold the one channel every kind shares.
   */
  z.object({ kind: z.literal('dictation.transcribe'), audioBase64: z.string().min(1).max(DICTATION_AUDIO_MAX_BASE64), mimeType: z.string().min(1).max(100) }),
  /**
   * PD-CONFIG-010: the dictation endpoint's bearer, as the Settings field holds it. `dictation.credential` answers the masked
   * state alone — `{ masked }`, null when nothing is stored — and never the value. `dictation.setCredential` carries the value
   * INWARD, the sanctioned pattern of `provider.signIn`/`mcp.setSecret` (ADR-0030 c.2; `CommandRequestSchema` is not one of
   * `CHANNEL_SCHEMAS`), and `dictation.clearCredential` removes it. The value takes the API-key bound the provider commands use;
   * an empty value is refused by the store with a notice, so no `.min(1)` here.
   */
  z.object({ kind: z.literal('dictation.credential') }),
  z.object({ kind: z.literal('dictation.setCredential'), value: z.string().max(PATH_MAX) }),
  z.object({ kind: z.literal('dictation.clearCredential') }),
  /** ADR-0030 / REQ-PROVIDER-140..143/147: the provider list and its actions, answered by main itself (the store lives there). No reply carries a credential. */
  z.object({ kind: z.literal('providers.list') }),
  z.object({ kind: z.literal('providers.health'), id: z.string().max(NAME_MAX).min(1) }),
  /** REQ-PROVIDER-116/117/142: open the authentication window in a mode; the window reads its payload. */
  z.object({ kind: z.literal('providers.open'), mode: z.enum(PROVIDER_DIALOG_MODES), providerId: z.string().max(NAME_MAX).optional() }),
  z.object({ kind: z.literal('provider.payload') }),
  /** The pasted key travels INWARD here and nowhere else; `openai-compatible` as providerId means a custom instance from label + URL. */
  z.object({ kind: z.literal('provider.signIn'), providerId: z.string().max(NAME_MAX).min(1), label: z.string().max(NAME_MAX).optional(), baseUrl: z.string().max(PATH_MAX).optional(), apiKey: z.string().max(PATH_MAX), replace: z.boolean().optional(), allowEmpty: z.boolean().optional(), quiet: z.boolean().optional() }),
  /**
   * REQ-PROVIDER-096/116: an interactive sign-in (device code, browser page) for the asking window's provider. It answers
   * with the flow's one outcome once the user has finished at the provider; while it waits the window reads the prompt
   * to show with `provider.authPrompt`, and `provider.authCancel` ends a pending wait early. No credential travels on any of the three.
   */
  z.object({ kind: z.literal('provider.authenticate'), providerId: z.string().max(NAME_MAX).min(1), reauthenticate: z.boolean().optional(), allowEmpty: z.boolean().optional(), quiet: z.boolean().optional() }),
  z.object({ kind: z.literal('provider.authPrompt') }),
  z.object({ kind: z.literal('provider.authCancel') }),
  /**
   * PD-WORKSPACE-010: the first-launch setup. `read` answers the facts the surface derives its step from; `chooseProject`
   * opens REQ-WORKSPACE-009's chooser for the window that asked, or takes the folder the application started in, and
   * remembers the answer; `finish` ends the setup for the installation. No request names a folder: main resolves it.
   */
  z.object({ kind: z.literal('onboarding.read') }),
  z.object({ kind: z.literal('onboarding.chooseProject'), useCurrent: z.boolean().optional(), general: z.boolean().optional() }),
  z.object({ kind: z.literal('onboarding.finish'), outcome: z.enum(ONBOARDING_OUTCOMES) }),
  z.object({ kind: z.literal('providers.save'), id: z.string().max(NAME_MAX).min(1), apiKey: z.string().max(PATH_MAX), baseUrl: z.string().max(PATH_MAX).nullable(), validate: z.boolean() }),
  z.object({ kind: z.literal('providers.validate'), id: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('providers.signOut'), id: z.string().max(NAME_MAX).min(1) }),
  /**
   * PD-PROVIDER-004: the Rotaris Cloud server — read (the stored choice, the server in force, whether the environment
   * overrides it) and set. Both are public URLs; an empty or null half is the production default.
   */
  z.object({ kind: z.literal('providers.cloudServer') }),
  z.object({ kind: z.literal('providers.setCloudServer'), apiBase: z.string().max(PATH_MAX).nullable(), issuer: z.string().max(PATH_MAX).nullable() }),
  z.object({ kind: z.literal('providers.delete'), id: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('providers.refresh'), ids: z.union([z.literal('all'), z.array(z.string().max(NAME_MAX)).max(LIST_MAX)]) }),
  /** ADR-0034 (Part S) / REQ-MCP-091/092/094/109: the MCP settings category, relayed to the run host, which holds the pipeline, the probe and the session override. */
  z.object({ kind: z.literal('mcp.list') }),
  z.object({ kind: z.literal('mcp.probe'), name: z.string().max(NAME_MAX).min(1).optional() }),
  z.object({ kind: z.literal('mcp.setEnabled'), name: z.string().max(NAME_MAX).min(1), enabled: z.boolean() }),
  /**
   * ADR-0067 / REQ-MCP-120: the inbound surface's switch, in the register of the per-server enable toggle. `inbound.setEnabled`
   * turns it on for THIS session (off by default, never persisted, revoked at quit — REQ-MCP-120) and answers the exposure
   * state with the port and the token; `inbound.status` re-reads it (a surface that mounts while the exposure is on). The
   * surface adds no configuration key: this is not an `mcp_servers` entry and not a session override.
   */
  z.object({ kind: z.literal('inbound.status') }),
  z.object({ kind: z.literal('inbound.setEnabled'), enabled: z.boolean() }),
  /**
   * PD-MCP-006 clause 2 (ADR-0069 point 4): the ACP surface's switch, beside the inbound surface's. `acp.setEnabled` writes
   * the persisted switch and binds or unbinds the owner-private endpoint; `acp.status` re-reads the state. Neither carries
   * the token, which only the endpoint record holds.
   */
  z.object({ kind: z.literal('acp.status') }),
  z.object({ kind: z.literal('acp.setEnabled'), enabled: z.boolean() }),
  z.object({ kind: z.literal('mcp.secrets'), server: z.string().max(NAME_MAX).optional() }),
  /**
   * REQ-MCP-110/111's write half: store (or replace) and delete one secret, each naming its scope (`Workspace` when
   * none is given — REQ-CONFIG-463's opening choice, the `config.setField` discipline). The value travels INWARD
   * here, the existing sanctioned pattern of `provider.signIn`/`providers.save` (ADR-0030 c.2; `CommandRequestSchema`
   * is not one of `CHANNEL_SCHEMAS`); nothing about it comes back — the answer is the masked confirmation alone
   * (REQ-MCP-081). A value or a key that is empty is refused by the store with a notice naming the requirement unmet
   * (REQ-MCP-084), so no `.min(1)` here: a malformed bound would replace that notice. The key and the server are
   * bounded as every name is; the value takes the API-key bound the provider commands use.
   */
  z.object({ kind: z.literal('mcp.setSecret'), server: z.string().max(NAME_MAX), key: z.string().max(NAME_MAX), value: z.string().max(PATH_MAX), scope: z.enum(CONFIG_SCOPES).optional() }),
  z.object({ kind: z.literal('mcp.unsetSecret'), server: z.string().max(NAME_MAX), key: z.string().max(NAME_MAX), scope: z.enum(CONFIG_SCOPES).optional() }),
  /**
   * ADR-0022 (Part AR) / REQ-SANDBOX-116, REQ-SANDBOX-129: the availability verdict the runtime
   * section's label shows, and the re-check control beside it. `recheck` discards the cached verdict
   * so a user who has just installed the launcher or lifted a namespace restriction can make the
   * product see it without restarting the application.
   */
  z.object({ kind: z.literal('confinement.status'), recheck: z.boolean().optional() }),
  /**
   * PD-CONFIG-015 revision 2 §§1, 6: Settings › Permissions' comparison of the three modes, answered `ModeComparison`. Main
   * relays it to the run host, the one process that holds the gate; it names no workspace, since the comparison reads no file.
   */
  z.object({ kind: z.literal('permissions.modes') }),
  /** ADR-0035 (Part T) / REQ-MCP-099/112: the code-intelligence project-setup action — start, cancel, or read its status; the run host runs the steps. */
  z.object({ kind: z.literal('mcp.setup'), action: z.enum(['start', 'cancel', 'status']) }),
  /**
   * ADR-0064 (Part AS) — project initialization, the five things a surface may ask of it.
   *
   * `read` is the refresh of REQ-WORKSPACE-115: the persisted section as it is on disk right now, and
   * nothing else disturbed. `resolve` is REQ-WORKSPACE-102's "Check again" — a user-requested
   * resolution that is additional to, and does not consume, the one automatic resolution per workspace
   * open. `start` re-reads the runnable list first (REQ-WORKSPACE-110), so a retry after a partly
   * successful run offers only what is outstanding. `skip` records every listed id (REQ-WORKSPACE-111),
   * and an empty list is still a skip that stamps the marker (REQ-WORKSPACE-086). `cancel` asks a live
   * run to stop; the task already under way still reaches its own conclusion (REQ-WORKSPACE-109).
   */
  z.object({ kind: z.literal('initialization.read') }),
  z.object({ kind: z.literal('initialization.resolve') }),
  z.object({ kind: z.literal('initialization.start') }),
  z.object({ kind: z.literal('initialization.skip'), ids: z.array(z.string().max(NAME_MAX)).max(LIST_MAX) }),
  z.object({ kind: z.literal('initialization.cancel') }),
  /**
   * PD-WORKSPACE-005 revision 3 (OQ-294, ruled 2026-10-14 under R-072): a project-setup banner's `open-project-init` action,
   * activated in any window. Main reaches `workspace` — the main window holding it surfaced (REQ-SHELL-161's terms), else one
   * added for it on PD-SHELL-001's add terms — and asks that window, on channel 15, to open Settings › Project; a window still
   * loading holds the request until its renderer reports `projectInit.ready`.
   */
  z.object({ kind: z.literal('projectInit.open'), workspace: z.string().max(PATH_MAX).min(1) }),
  /** The asking main window's renderer listens on channel 15 from now on; answered `{ owed }`, whether an open was held for it. */
  z.object({ kind: z.literal('projectInit.ready') }),
  /**
   * ADR-0048's window registry, first executed (Part R; REQ-SHELL-072/073/076/078, REQ-MONITOR-072/073): open or raise the
   * persona window for an agent — reuse per persona, the instance's tab selected, a raise as a request (REQ-SHELL-161);
   * `focusSteer` when the inspector's Steer opened it (REQ-MONITOR-137). An unknown agent id is a silent no-op.
   */
  z.object({ kind: z.literal('window.openPersona'), persona: z.string().max(NAME_MAX).min(1), agentId: z.string().max(NAME_MAX).min(1), focusSteer: z.boolean().optional() }),
  /** The persona window asks main what it was opened for: its persona, the session the main window follows, the tab to select. */
  z.object({ kind: z.literal('window.personaPayload') }),
  /** PD-SHELL-003: the product-drawn main-window frame. Close still enters BrowserWindow's guarded close event. */
  z.object({ kind: z.literal('window.state') }),
  z.object({ kind: z.literal('window.minimize') }),
  z.object({ kind: z.literal('window.toggleMaximize') }),
  z.object({ kind: z.literal('window.close') }),
  /**
   * R-091 (hardening §3.2 row 4; REQ-NOTIFY-001's failed-with-a-next-step, ADR-0044): the one action of the render-failure
   * boundary's fallback, "Reload this window". Main loads the SENDER's page again — any window of the application, a dialog's
   * as well as a main window's — and answers `window.gone` when the sender has no live window. Nothing on the wire names a
   * window: the sender is the window (REQ-SHELL-020).
   */
  z.object({ kind: z.literal('window.reload') }),
  /**
   * OQ-475 (ruled 2026-11-04; REQ-NOTIFY-001, REQ-NOTIFY-003, PD-MONITOR-002): an error React recovered from on its own, by
   * drawing the window's tree again. It is shown to no one — none of REQ-NOTIFY-003's three, and a notice would take a place in
   * the bell (PD-NOTIFY-002) and a run's timeline (REQ-NOTIFY-268) — so this is a renderer's LOG-ONLY path to main, the sibling
   * of `notice.report` that raises nothing: main writes ONE `warning` line and touches neither the notice store nor any
   * record. It carries the two parts `renderFailureReport` builds — the error's headline and the detail block (the window,
   * the component stack, the script stack), both redacted before they leave the renderer — and no severity: the level is
   * the ruling's, not the sender's. Not `diagnostics.`, which REQ-SHELL-163's capture owns.
   */
  z.object({ kind: z.literal('window.recovered'), error: z.string().max(FREE_TEXT_MAX).min(1), detail: z.string().max(FREE_TEXT_MAX) }),
  /**
   * ADR-0048's application modality, second execution (Part W; REQ-SHELL-051/054): a main window's application-modal
   * surface (the command palette, the keyboard help) registers itself open or closed, and main's registry disables
   * input in every other window of that main window's family for the duration. From a main window only; a persona
   * window sending it is refused.
   */
  z.object({ kind: z.literal('window.modality'), active: z.boolean() }),
  /**
   * Part U — the session browser's actions (REQ-SESSION-182). `session.repair` with no id is "repair every stale session"
   * (REQ-SESSION-060); `session.delete` is behind the browser's permanent-deletion confirmation (REQ-SESSION-166);
   * `session.export` is the four records of REQ-SESSION-199 and `session.exportTrajectory` the trajectory document, or the
   * batch wrapper for several ids in selection order (REQ-SESSION-189, REQ-EVENTS-144) — main supplies the save dialog and
   * nothing is written until a destination is chosen; `session.openLog` and `session.revealFiles` are REQ-SESSION-191's
   * other two actions over the per-session files that exist (REQ-SESSION-002). None of these is a channel.
   */
  z.object({ kind: z.literal('session.repair'), sessionId: z.string().max(NAME_MAX).min(1).optional() }),
  z.object({ kind: z.literal('session.delete'), sessionId: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('session.export'), sessionId: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('session.exportTrajectory'), sessionIds: z.array(z.string().max(NAME_MAX).min(1)).min(1).max(LIST_MAX) }),
  z.object({ kind: z.literal('session.openLog'), sessionId: z.string().max(NAME_MAX).min(1) }),
  z.object({ kind: z.literal('session.revealFiles'), sessionId: z.string().max(NAME_MAX).min(1) }),
  /**
   * Part X — the saved prompts (REQ-LIBRARY-137/138), mirroring the run host's three requests; main relays each
   * as it relays `timeline.append`, and bumps the library revision on a write (REQ-LIBRARY-105). No session id:
   * the lists belong to the workspace and outlive every session (REQ-LIBRARY-138). `remove` is required, not
   * defaulted — REQ-LIBRARY-107 makes keeping and removing two deliberate acts.
   */
  z.object({ kind: z.literal('prompts.read') }),
  z.object({ kind: z.literal('prompts.push'), list: PromptListSchema, text: z.string().max(FREE_TEXT_MAX) }),
  z.object({ kind: z.literal('prompts.take'), list: PromptListSchema, index: z.number().int().nonnegative(), remove: z.boolean() }),
  // Part AK — the requirements family (spec 08; ADR-0041) travels as ONE envelope member carrying the seam's
  // `name`-discriminated command untouched; main stamps the actor and relays it to the workspace service.
  z.object({ kind: z.literal('requirements'), command: RequirementsCommandSchema }),
  // Part AL — the live terminal's control traffic (ADR-0021, REQ-TOOLS-128, REQ-SHELL-106/107); main relays each to the run host.
  ...TERMINAL_COMMAND_SCHEMAS,
  // Part AP — the board-run coordinator's one command (spec 08 §Runs Started from the Board; ADR-0041): a launch preview, a
  // dispatch, the permanent suppression and the live board runs are main's to answer, not the workspace service's.
  RequirementsRunsCommandSchema,
  // Part AL2 — the terminal WINDOW's five commands (REQ-SHELL-080/081/108..111), answered by main's window registry.
  ...TERMINAL_WINDOW_COMMAND_SCHEMAS,
  // Part AO — REQ-CHAT-160's read of the three prompt roots (relayed to the workspace service), and `notice.report`: a
  // renderer surface raising a notice through main's store (ADR-0049 defect fifty-seven; REQ-CHAT-021 first
  // needed it). `sessionId` absent or empty means the focused run (REQ-NOTIFY-028); the record of REQ-NOTIFY-268 follows.
  ...PROMPTS_COMMAND_SCHEMAS,
  z.object({ kind: z.literal('notice.report'), severity: NoticeSeveritySchema, title: z.string().max(NAME_MAX).min(1), message: z.string().max(FREE_TEXT_MAX).optional(), detail: z.string().max(FREE_TEXT_MAX).optional(), persistent: z.boolean(), sessionId: z.string().max(NAME_MAX).optional() }),
  // ADR-0063 — portable skills (REQ-WORKSPACE-051..073, 151). None carries a workspace or a session: main names
  // the window's open workspace and the session it follows, and relays to the run host, which owns the catalog.
  ...SKILLS_COMMAND_SCHEMAS,
  // REQ-NOTIFY-071/078 (the 401 note's part B) — the non-modal re-authentication prompt's read and its two answers.
  ...REAUTH_COMMAND_SCHEMAS,
  // REQ-NOTIFY-072..080 (the 401 note's parts C and D) — the authentication recovery dialog's payload and its three answers,
  // each for the session the asking window was opened for (`auth-recovery.ts`).
  ...AUTH_RECOVERY_COMMAND_SCHEMAS,
  // REQ-SHELL-163 / REQ-STARTUP-129 — Settings › About's diagnostics card: its state, the level, the folder from the platform
  // chooser main opens, and the asking window's own run directory. None names a path or a window.
  ...DIAGNOSTICS_COMMAND_SCHEMAS,
  // PD-ORCH-024 (R-137) — the project chat's read and its one write, each for the asking window's workspace.
  ...PROJECT_CHAT_COMMAND_SCHEMAS,
  // PD-CHAT-020
  z.object({ kind: z.literal('sideChat.ask'), messages: SideChatMessagesSchema }),
  z.object({ kind: z.literal('sideChat.popOut'), channel: z.string().min(1).max(NAME_MAX) }),
]);
export type CommandRequest = z.infer<typeof CommandRequestSchema>;
export type CommandKind = CommandRequest['kind'];

/** The one frozen namespace the preload exposes (ADR-0044): an explicit method list, nothing else. */
export interface RendererBridge {
  readonly command: (req: CommandRequest) => Promise<CommandOutcome>;
  readonly onTranscriptIncrement: (fn: (p: unknown) => void) => () => void;
  readonly onSessionSnapshot: (fn: (p: unknown) => void) => () => void;
  readonly onTerminalFrame: (fn: (p: unknown) => void) => () => void;
  readonly onNotice: (fn: (p: unknown) => void) => () => void;
  /** Channel 8 (Part V): a transient acknowledgement for THIS window's stack (REQ-NOTIFY-013). */
  readonly onAcknowledgement: (fn: (p: unknown) => void) => () => void;
  readonly onThemeChanged: (fn: (p: unknown) => void) => () => void;
  readonly onLanguageChanged: (fn: (p: unknown) => void) => () => void;
  readonly onConfigChanged: (fn: (p: unknown) => void) => () => void;
  /** Part X: the library-change broadcast (REQ-LIBRARY-105) — a revision counter, so a surface that is off screen re-reads when it is next shown. */
  readonly onLibraryChanged: (fn: (p: unknown) => void) => () => void;
  /** Channel 10 (Part AK): the requirements board's generation moved (REQ-TRACE-374) — the window re-reads the board. */
  readonly onRequirementsChanged: (fn: (p: unknown) => void) => () => void;
  /** REQ-LIBRARY-125: app-wide post-run analyst queue activity. */
  readonly onImprovementActivity: (fn: (p: unknown) => void) => () => void;
  /** Channel 12 (Part AS, ADR-0064): the nine values of REQ-WORKSPACE-105 and REQ-WORKSPACE-109's live run report. */
  readonly onInitializationState: (fn: (p: unknown) => void) => () => void;
  /** Channel 13 (REQ-NOTIFY-071, ADR-0048): this window's non-modal re-authentication prompt, or null when it closes. */
  readonly onReauthPrompt: (fn: (p: unknown) => void) => () => void;
  /** Channel 14 (REQ-CHAT-167, REQ-CONFIG-403): a transcript display preference main has just stored, from whichever window wrote it. */
  readonly onDisplayChanged: (fn: (p: unknown) => void) => () => void;
  /** Channel 15 (PD-WORKSPACE-005 revisions 2 and 3, OQ-262, OQ-294): main asks THIS window, which holds or was added for the named workspace, to open Settings › Project. */
  readonly onProjectInitOpen: (fn: (p: unknown) => void) => () => void;
  /** Channel 16 (PD-SHELL-001 revision 3, OQ-292): main asks THIS window, which holds a session's workspace, to focus that session. */
  readonly onSessionFocus: (fn: (p: unknown) => void) => () => void;
  /** Channel 17 (PD-SHELL-018, R-117): the updater's phase for the title-bar indicator — downloading, ready or none. */
  readonly onUpdateState: (fn: (p: unknown) => void) => () => void;
  /** Channel 18 (PD-ORCH-024, R-137): the project chat of this window's workspace changed — a revision; the window reads the ledger again. */
  readonly onProjectChatChanged: (fn: (p: unknown) => void) => () => void;
}
export const BRIDGE_KEY = 'rotaris' as const;

/**
 * REQ-GIT-119's hint, one text for the two places that say it (PD-GIT-001): the launch dialog's locked isolation, and the
 * informational notice main raises when `session.start` forces a launch into a worktree the dialog did not show.
 */
export const ISOLATION_REQUIRED_HINT = () => t('contracts.commands.anotherRunIsAlreadyActiveSo');
