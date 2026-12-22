# Reconciliation log — what each change did to the views

The views themselves say what is true now. This file is the chain of *what changed when*, moved out of
`README.md` on 2026-09-16 so that consulting a view before a change costs a page rather than a chapter.

Nothing here is deleted: every entry is the one the change that made it wrote, in the order it was written,
newest first. `docs/architecture/first-executions.md` and `codebase.md` hold the same history from the build's
side; this one is the views' side of it.

The entries from 2026-09-16 (the navigation pass) to 2026-10-13 were written in `README.md` and moved here verbatim on
2026-10-13 (fin41), less the navigation pass's closing line ("Everything reconciled before this date is in
reconciliation-log.md"), which here would point at itself. Since then each change writes its entry at the top of this file and moves only the date in
`README.md` (its maintenance rule, item 2); since 2026-12-15 only a change that moved what a view describes does.

Last reconciled with the code: **2026-12-22**

**PD-ORCH-027, a run's limits (store v41).** Runtime §2 gains a section (what counts, the 80 percent notice, the pause, the
plan gate), §5 the control `setRunLimits`, §7 `sessions.run_limits`. New: `engine/src/run/run-limits.ts`,
`contracts/src/run-limits.ts`. A continued run now has the host's notice channel.

Last reconciled with the code: **2026-12-21**

**PD-ORCH-018 / REQ-ORCH-052 / REQ-ORCH-106.** Runtime §4 and state ownership record the shared cancellation
callback. Runtime §4 also covers how a child supervisor's explicit abort fails the iteration and session.

**PD-ORCH-026.** Runtime §6 records when completed executions release tool ports and how teardown closes those still active.

**Component view, worktree wrappers.** The owner or an agent may rebase-merge a green PR after required
reviews and manual checks pass. `worktree:land --pr` still only reads the evidence.

Last reconciled with the code: **2026-12-21**

**PD-ORCH-018 / REQ-ORCH-088 / REQ-ORCH-133.** Runtime §3 separates classification from delivery: rest and landing discard
late verdicts without spending the fallback's redirects, a cancelled child's verdict cannot pause its siblings,
and a refused pause is not an abort.

Last reconciled with the code: **2026-12-20**

**PD-ORCH-018 revision 2.** Runtime §3 records the per-agent redirect limit and the default chat warning in both modes.

**PD-ORCH-026.** Runtime §4 separates the scheduling set from archived child history and removes the total cap.

**Concurrent live terminals (REQ-TOOLS-127, REQ-SHELL-104/106, 2026-12-20).** The process view records
session-qualified foreground stream ids for frames, rows and controls. A second session no longer discards
the first session's running terminal. No new command or inbound exposure.

**Headless ACP and form answers (PD-MCP-006 revision 2, 2026-12-20).** The process and state views add the
Node bridge, launch rules and virtual display. The approval sequence includes form negotiation and settlement.

**PD-CHAT-020.** Process view records the side chat child window, its owning renderer and the tool-free run-host request.

**PD-TOOLS-023.** Runtime §3 records how a fenced image reaches the next model step.

Last reconciled with the code: **2026-12-16**

**The ACP server mode (issue #193, PD-MCP-006, ADR-0069, 2026-12-16).** The process view counts seven process kinds — the
ACP endpoint is the seventh, a `utilityProcess` forked when ACP is switched on — and draws the `rotaris --acp` bridges an
ACP client spawns outside the instance, the owner-only endpoint record, the link (`acp-link.ts`) and main's coordinator.
State ownership gains the ACP sessions and the cap (main), the endpoint's socket and token (the endpoint), a bridge's ACP
state (the bridge), the persisted switch `acp/enabled` and the endpoint record. The approval sequence states that an
ACP client may answer its own session's approval first while the dialog stays the desktop's. New messages:
`acp.status`/`acp.setEnabled` (renderer → main), `permissionMode`/`entryModel` on the run host's `session.start` and
`session.prompt`. The inbound MCP surface is unchanged; its ledger withholds the `acp` family.

**Repository infrastructure.** The component view records local PR preparation (the gate on the rebased head, no
proof suite, no publication), the affected proof suites as the pull request's remote check that `worktree:land --pr`
reads, one CI coverage run and rotating local timings. Orchestrated bundles also stop locally and require confirmed
PR integration before resuming. A change that leaves the views as they were writes no entry here. No product
process, dependency or inbound MCP change.

**Money slider (R-159, PD-ORCH-021).** The composer reserves the popover height across stops. The shared panel still limits it to available space. No command, state ownership or inbound MCP change.

**Windows Roslyn provisioning (R-160, 2026-12-14).** The process view records the bundled provider's
short staging directory, serialized retry and publication. No new setup step, run gate or inbound command.

**The panel reset also writes the sidebar's declared layout (R-156; [`PD-SHELL-022`](../../product/directives/pd-shell-022.md#pd-shell-022) revision 2; `REQ-SHELL-070` extended; 2026-12-13).** Nothing in the views disagrees: the key `panels/sidebar/state` was already registered in `platform`'s `PREFERENCE_KEYS`, `PANE_LAYOUT_VIEWS` and the contracts' pane-layout allow-list, and the sidebar's own drag already wrote it (PD-SHELL-022 clause 1, 2026-12-10), so the reset reaches it through the same `prefs.set` it already used. `packages/ui/src/pane-defaults.ts` now declares the sidebar's one-pane layout (`SIDEBAR_WIDTH.defaultSize`, the constant its own `PaneDivider` reads) and writes it beside the four views' layouts — the Workspace's refused-read rule untouched, since the sidebar carries no collapsed state — and `apps/desktop/src/renderer/main.tsx` adds `panels/sidebar/state` to `PANE_LAYOUT_KEYS` and moves the mounted sidebar with the other in-memory setters. No package, allowed edge, process, message kind, channel, command, store column or owner of a fact changed; the inbound surface is unchanged (`prefs` stays `withheld`, `REQ-MCP-123`). PD-SHELL-022 revision 2 corrects its cost paragraph in place, with the replaced sentence quoted beside its replacement, and `REQ-SHELL-070`'s back-pointer gains the extension.

Last reconciled with the code: **2026-12-12**

**The Git view draws the worktree flow and a metrics band beside the worktrees table ([R-158](../../product/requests.md#r-158), [`PD-GIT-005`](../../product/directives/pd-git-005.md#pd-git-005), narrowing `REQ-GIT-076` and `REQ-GIT-077`; 2026-12-12).** `packages/ui/src/git-flow.ts` (new: the pure flow model — one node per worktree, one branch each, the base tree as the root, one edge per non-base node, and the band's four named figures) and `packages/ui/src/GitView.tsx` (the band above the body, the `git-flow` region as the left column's first region; the nodes are buttons in named columns with an ordered textual edge list, the integration control the header's own disabled `Merge selected`, the removal the table's own two-step dialog, and no control for any reset); `packages/ui/src/shell.css` gains one block at its end under `.git-flow`. The table of `REQ-GIT-076/077` is unchanged and stays. No process, message kind, channel, command, store column, preference key, package edge or owner of a fact changed, and no inbound MCP surface is involved: `worktree.*` stays desktop-only and `git.view` is unchanged.

**Settings › Instructions draws the prompt assembly as a six-stage flow, editing a role's prompt at stage 1 (R-154; [`PD-CONFIG-017`](../../product/directives/pd-config-017.md#pd-config-017); `REQ-CONFIG-464` narrowed, `REQ-CONFIG-256` and `REQ-CONFIG-417` extended; 2026-12-12).** `04-seams/08-8-a-drawn-surface.md`: `settings/InstructionsFlow.tsx` (with `settings/instructions-flow.ts`, its model) replaces the bare inventory as the page's part and embeds `InstructionsSettings` at stage 3 and `SkillsSettings` at stage 4; stage 1 edits `personas.<role>.{system_prompt, system_prompt_file, model_family_variants}` (`REQ-CONFIG-100`) through destination 1's role edits (`config.ts`, `preferences.ts`, `snapshot.ts`, `writers.ts`, `config-state.ts`), at the scope its own control shows. No new process, channel, command, store table or package edge; `config` stays `withheld` in `packages/contracts/src/inbound-ledger.ts` (`REQ-MCP-124`). Sheets: `packages/ui/src/shell.css` (`.instr-flow__*`). Patterns: no byte or token figure is drawn (the snapshot carries none), persona memory is named as reserved, and `model_family_variants` is stored with no effect claimed (nothing reads it).

**The inspector's changes section draws the changes the shown agent made, as a diff (R-153; [`PD-MONITOR-011`](../../product/directives/pd-monitor-011.md#pd-monitor-011); `REQ-MONITOR-052` narrowed; 2026-12-12).** `04-seams/08-8-a-drawn-surface.md`: the section is drawn from the shown agent's own edit-diff rows (`packages/ui/src/agent-changes.ts`, which attributes them by `ownRow`, REQ-MONITOR-071's one rule) through a presentational `DiffBlock` (`packages/ui/src/DiffBlock.tsx`) built on the adopted diff rules alone; `Inspector.tsx` gains the section below the artifact links and nothing else about the panel moves. `shell.css` adopts the language's `--rt-diff-*` tokens, which stood in the design material alone — a diff drawn in the product rendered colourless — each declared as a token or a mix of one at 10 %. No package, allowed edge, process, message kind, channel, command, store column or fact ownership changed; the inbound surface is unchanged (`monitor` stays `withheld`, REQ-MCP-123). REQ-TRACE-417 (a modified file opens as a difference view) is not met by this section and stays open on the requirements board.

**Settings › Initialization gains a readiness raster beside REQ-WORKSPACE-114's card (R-152; [`PD-WORKSPACE-013`](../../product/directives/pd-workspace-013.md#pd-workspace-013); `REQ-WORKSPACE-114`, `REQ-MCP-099` and `REQ-MCP-118` extended, `REQ-MCP-108` narrowed; 2026-12-12).** `packages/ui/src/settings/InitGrid.tsx` (new) reads REQ-WORKSPACE-105's nine values and the code-intelligence setup's status and draws one row per unit — the task ids the persisted `initialization:` section names, the setup's three steps, and REQ-MCP-118's declared language servers — with one row action, the setup's restart (("Set up again")) through `mcp.setup`, which is the single action that gains a second venue and the reason the directive narrows `REQ-MCP-108`. `01-component-view/03-where-the-responsibilities-sit.md`: the project-initialization row's UI side names `settings/InitGrid.tsx` and the row's contracts half names the one task id in `contracts/mcp.ts`. Nothing else in the views disagrees: the page's own seam (`04-seams/08-8-a-drawn-surface.md`, "A Settings page") already fixes where a part is drawn, placed and named, and the messages the raster reads (`initialization.read`, `mcp.setup`) are unchanged. `packages/contracts/src/mcp.ts` gains `CODE_INTELLIGENCE_SETUP_TASK_ID`, the one id main's coordinator and the raster both decide from. No package, allowed edge, process, message kind, channel, command, store column or owner of a fact changed, and no persisted fact was added.

**Settings › Session store rebuilt as a Rules Ledger with per-scope write-back for checkpoints, retention and worktree storage and read-only store telemetry (R-149; [`PD-SESSION-006`](../../product/directives/pd-session-006.md#pd-session-006); `REQ-CONFIG-256` and `REQ-CONFIG-259` narrowed, `REQ-SESSION-200`, `REQ-SESSION-201` and `REQ-CONFIG-463` extended; 2026-12-12).** `02-process-view/05-message-families-5.md`: renderer → main → workspace-service gains read-only `workspace.storeStatus` (`packages/contracts/src/store-status.ts`, `packages/store/src/status.ts`, `StoreDal.storeMetrics`), combined in main with `storeRefusal` and `runs.active` without opening a held missing or corrupt store; `ConfigSnapshot` gains `storeConfig` (`resolved`, `workspace`, `global`) and `DesktopSave` gains optional per-scope `store` edits (`packages/config/src/{snapshot,writers}.ts`). UI: `packages/ui/src/settings/SessionStoreSettings.tsx`, `config-state.ts`, `pages.ts`, `Setup.tsx`, `SettingsView.tsx`, `shell.css`, and `apps/desktop/src/renderer/main.tsx`. Inbound MCP ledger (`packages/contracts/src/inbound-ledger.ts`): `workspace.storeStatus` stays `withheld` (`REQ-MCP-124`). No new process, channel, store table or package edge.

**Settings › Permissions adopts the Posture Matrix (`01-posture-matrix`) with inline per-role editing (R-148; [`PD-CONFIG-015`](../../product/directives/pd-config-015.md#pd-config-015); 2026-12-12).** `04-seams/08-8-a-drawn-surface.md`: `PermissionsSettings.tsx` draws the run posture strip, roles × permissions matrix and inline row editor above run defaults and `SecurityPolicy`; `config.ts`, `preferences.ts`, `snapshot.ts`, `writers.ts` and `config-state.ts` carry per-role permission fields and fallback diagnostics through `config.save`. `inbound-ledger.ts` evaluated (withheld, REQ-MCP-124).

**Settings › Appearance is drawn as one band of theme plates above four bands of reach, and its panel reset writes the declared defaults (R-150; [`PD-SHELL-021`](../../product/directives/pd-shell-021.md#pd-shell-021); `REQ-SHELL-133` narrowed, `REQ-CONFIG-400` and `REQ-SHELL-070` extended, [`PD-CONFIG-012`](../../product/directives/pd-config-012.md#pd-config-012) extended; 2026-12-12).** `02-process-view/05-message-families-4.md`: channel 14's `display:changed` announcement is stated to carry its three transcript keys alone — `interface/terminalPopout` (`REQ-SHELL-109`'s terminal auto-open, which the terminal window's own `window.terminalAutoOpen` also writes) and `interface/worktreeCleanupPrompt` (`REQ-GIT-135`'s post-merge prompt, `REQ-CONFIG-405`'s default **on**) are written from Settings › Appearance through the same `prefs.set` and read where each acts, so no live window is told of either. No package, allowed edge, process, message kind, channel, command, store column or fact ownership changed: the page regroups `REQ-CONFIG-400`'s Interface controls with `REQ-CONFIG-403/472`'s display controls under the reach each has, `REQ-SHELL-133`'s control becomes a `radiogroup` of one plate per registered theme whose figures are read from each theme's own registered tokens (`packages/ui/src/settings/appearance-figures.ts`), and `REQ-SHELL-070`'s reset writes each view's own declared layout to the `panels/{view}/state` keys of `REQ-SHELL-069` (`packages/ui/src/pane-defaults.ts`), asking the store for the Workspace's record at the press, so a boot whose read answered nothing cannot have the reset write widths over a collapsed side panel's stored `0`. The two preference keys were already in the allow-list and reach a renderer here; the inbound surface is unchanged (the `prefs` family stays `withheld`, `REQ-MCP-123`).

Last reconciled with the code: **2026-12-11**

**Library and Settings › Instructions adopt the List/Rules dense rule-table view and wire PD-LIBRARY-006 tab match counts (`REQ-LIBRARY-103..109`, `REQ-LIBRARY-166`, [`PD-LIBRARY-006`](../../product/directives/pd-library-006.md#pd-library-006), [`PD-CONFIG-011`](../../product/directives/pd-config-011.md#pd-config-011), [`PD-CONFIG-012`](../../product/directives/pd-config-012.md#pd-config-012), [`PD-WORKSPACE-002`](../../product/directives/pd-workspace-002.md#pd-workspace-002); 2026-12-11).** `packages/ui/src/design-system/navigation.tsx` (`Tabs` gains optional `count`, `accessibleName`, `description`, `dataTab`, `testId`), `packages/ui/src/library/{LibraryView,PromptsTab,ArtifactsTab,ProposalsTab}.tsx`, `packages/ui/src/settings/{SkillsSettings,Inventories}.tsx`, `packages/ui/src/shell.css`, and `apps/desktop/src/renderer/main.tsx` (`Library` reads per-tab counts while a query applies). Library retains `REQ-LIBRARY-103`'s three closed tabs and Skills/Instructions remain on Settings › Instructions (`PD-CONFIG-012`). No package, allowed edge, process, message kind, channel, command, store column or fact ownership changed; `docs/design/briefs/library.md` records the pass.

**Settings › About rebuilt as a twelve-column raster of ruled regions with Updates status and immediate diagnostics snapshot capture (R-147; [`PD-SHELL-020`](../../product/directives/pd-shell-020.md#pd-shell-020); `REQ-SHELL-163` and `REQ-STARTUP-130` narrowed, `REQ-SHELL-138` extended; 2026-12-11).** `02-process-view/05-message-families-5.md`: `update.about` answers the updater's already-held local state with zero network requests (`REQ-SHELL-139`). `02-process-view/05-message-families-4.md`: `diagnostics.*` gains a fifth command, `diagnostics.capture`, writing a bounded content-free snapshot (`snapshots/NNNN-manual-capture.json`, schema 3) into the window's active run directory or an exclusive on-demand run directory when continuous capture is off/inactive, and `diagnostics.openRunDirectory` opens either. `02-process-view/08-files-and-directories-on-disk.md`: documents `snapshots/NNNN-manual-capture.json` and on-demand run directories. `05-state-ownership/01-volatile.md`: records `updater.ts`'s `lastCheckedAt`/`lastFeedVersion` and `DiagnosticsCaptures`'s per-window `lastCapture`. Inbound MCP ledger (`packages/contracts/src/inbound-ledger.ts`): `update` and `diagnostics` stay `withheld` (`REQ-MCP-123`). No new process, channel, store table or package edge.

Last reconciled with the code: **2026-12-10**

**The sidebar, the Run panel and the inspector are widened by dragging their inner edge (R-156; [`PD-SHELL-022`](../../product/directives/pd-shell-022.md#pd-shell-022); #171; 2026-12-10).** `02-process-view/02-message-families.md`: `prefs.get/set` carries one more pane layout, `panels/sidebar/state` (one pane, the open sidebar's width, under the key `sidebar`, which names no view), and the stale "two for every view today" is dropped: `PANE_LAYOUT_PANES` holds four for the Workspace and one for the sidebar (the file stands at its 32 KiB budget). No process, message family or owner changes: the widths travel by `prefs.set` like every layout, the renderer draws them (`AppShell`, `WorkspaceView`), and the three dividers are the design system's new `PaneDivider` (`packages/ui/src/design-system/pane-divider.tsx`).

**The Claude Code client asks for summarized thinking and logs the tool's retries (REQ-ORCH-089, REQ-MONITOR-117..119, REQ-CHAT-163 unchanged; issue 170; 2026-12-10).** `03-runtime-view/04-3-inside-a-turn-runturn-one-agent-conversation.md`: `ClaudeCliModelClient` starts the tool with `--thinking-display summarized`, starts it again without the argument when an older tool refuses it, and logs each `api_retry` line as a warning (`docs/archive/defects/claude-code-streams-nothing-while-a-model-thinks-with-its-thinking-omitted.md`). No process, message, store column or owner of a fact changed.

**The Claude Code client forwards a tool call's streamed arguments (REQ-ORCH-089, REQ-NOTIFY-112, REQ-CHAT-164 unchanged; #170; 2026-12-10).** `03-runtime-view/04-3-inside-a-turn-runturn-one-agent-conversation.md`: `ClaudeCliModelClient.stream` yields a `tool-input` part per `input_json_delta` piece, as the HTTP adapter has since 2026-10-07, so a long `write_file` on `claude-code/*` is no longer reported stalled (`docs/archive/defects/the-claude-code-client-drops-a-tool-calls-streamed-arguments.md`). No process, message, store column or owner of a fact changed.

Last reconciled with the code: **2026-12-09**

**A whole-workspace `grep` no longer holds the run host (REQ-TOOLS-138..141 unchanged; 2026-12-09).** `03-runtime-view/04-3-inside-a-turn-runturn-one-agent-conversation.md`: `walkFiles` reads through `node:fs/promises` in batches, so `grep` and `glob` leave the loop free for the other sessions and for main's requests; a 49.5 s walk had failed a session switch with "no reply to session.resume within 10000 ms" (`docs/archive/defects/a-whole-workspace-grep-blocks-the-run-hosts-event-loop.md`).

Last reconciled with the code: **2026-12-08**

**New session opens at once, and the lead agent moves into a worktree or starts a session of its own (R-143; [`PD-SHELL-019`](../../product/directives/pd-shell-019.md#pd-shell-019), [`PD-GIT-004`](../../product/directives/pd-git-004.md#pd-git-004), [`PD-ORCH-025`](../../product/directives/pd-orch-025.md#pd-orch-025); 2026-12-08).** `04-seams/04-4-a-tool.md`: `enter_worktree`, `exit_worktree` and `start_session` join the entry agent's tools beside `switch_workspace`, with the mode's ruling. `02-process-view/05-message-families-5.md`: the asks `worktree.agentEnter/agentExit` (answered `worktree.agentHeld`) and `session.agentStart` (answered `session.agentStarted`), and main's request `session.rebindWorktree`. `05-state-ownership/01-volatile.md`: main's held worktree moves and agent-started sessions. The start-session dialog is gone; `/new worktree [branch]` is the typed isolated start.

Last reconciled with the code: **2026-12-03**

**The entry agent asks for another folder as the workspace (R-140; [`PD-WORKSPACE-012`](../../product/directives/pd-workspace-012.md#pd-workspace-012); REQ-TOOLS-001 and REQ-SHELL-021 extended; 2026-12-03).** `04-seams/04-4-a-tool.md`: a tool the entry agent alone holds, whose port is an ask of main. `02-process-view/05-message-families-4.md`: the run host's ask `workspace.agentSwitch`, answered `workspace.agentSwitchHeld`. `05-state-ownership/01-volatile.md`: the held change is main's, per session, dropped by any result but `completed`. Main carries it out at `run.result` through `MainWindows.switchFrom` (REQ-SHELL-021's gates) and starts the new workspace's session through `startSessionRun`. No renderer command, channel, store change or process.

Last reconciled with the code: **2026-12-02**

**A launch with no folder opens the general workspace (R-139; [`PD-WORKSPACE-011`](../../product/directives/pd-workspace-011.md#pd-workspace-011); REQ-SHELL-010 (c), REQ-STARTUP-041 (c), REQ-WORKSPACE-007/083 narrowed; 2026-12-02).** `06-sequences/01-1-launch-to-a-painted-main-window.md`: `resolveStartup`'s last branch is the general workspace, `dataLayout(...).generalWorkspace`, made by main at start. `02-process-view/02-message-families.md`: `workspace.choose` and `onboarding.chooseProject` carry `general`, `shell.hello` answers `general`, and `onboarding.read` answers `general` and `startedIn`. Main owns which folder it is (`MainWindows.isGeneral`); the renderer only draws "No project". The initialization coordinator starts background tasks at an open only where `holdsRepository` answers true. No store change, no new process, no new channel.

**The composer strip fits what it holds (R-141; `PD-CHAT-001` revision 5; 2026-12-02).** No view changes: the density is a renderer-local step over the built strip's own measurements (`packages/ui/src/strip-density.ts`); no command, channel, preference or store column moves.


Last reconciled with the code: **2026-11-30**

**A `lead` root's delegations are admitted against its own plan (PD-TOOLS-006 revision 6, REQ-ORCH-028, PD-ORCH-019; 2026-11-29; `../../archive/defects/a-lead-roots-delegation-naming-its-own-todo-item-is-refused-as-if-it-kept-no-list.md`).** `Run.todoPlanFor`'s root branch hands `admitTodoItem` and `openServedItemsOf` the root's own `agentTodo` instead of `coordinatorPlan()`, which is null for a root that does not coordinate; `listWritten` is unchanged, so (d) stays the coordinator's. `03-runtime-view/08-4-children-adr-0012-2.md`'s admission paragraph follows. No package, edge, process, channel, command, store table or fact ownership changed; the coordinator's gating of the task (REQ-ORCH-029, REQ-ORCH-075) still reads `coordinatorPlan()`.

Last reconciled with the code: **2026-12-02**

**The inbound surface serves a follow-up, a stop and the closing answer (R-138; [`PD-MCP-005`](../../product/directives/pd-mcp-005.md#pd-mcp-005); 2026-11-30).** Process view: the listener offers five tools (three of the run, two of the project chat) and its wire gains the `inbound.stopRun` ask. No new module and no new edge. Changed: `contracts/src/inbound.ts` (`run` on a start, `InboundStopRunInputSchema`, `result` on a status), `inbound-protocol.ts` (`InboundAnswer`), `RunResultSchema.answer` and `engine` `RunResult.answer`, `main/inbound-runs.ts` (a follow-up through `session.prompt`, a stop through `session.control`; a follow-up's handle ignores terminal readings until its launch is confirmed), `main/start-refusal.ts` (`isDefiniteFollowUpRefusal`). The ledger moves three rows from `open` to `served`.

---

Last reconciled with the code: **2026-11-29**

**A project chat on the Overview spawns sessions and reports their ends (R-137; [`PD-ORCH-024`](../../product/directives/pd-orch-024.md#pd-orch-024); 2026-11-29).** Process view: the run host gains the four `projectChat.*` requests and owns the ledger and the routing; main gains the chat coordinator, channel 18 `project-chat:changed` and the listener's two chat asks; the diagram's two edges say so. Runtime view §7 gains `project_chat_entries` (v40). Seams §2 counts eighteen channels. State ownership gains the ledger (durable, run host) and main's map of the sessions the chat started (volatile). New: `contracts/src/project-chat.ts`, `engine/src/project-chat/`, `run-host/project-chat.ts`, `main/{project-chat,inbound-project-chat}.ts`, `main/commands/project-chat.ts`, `ui/src/ProjectChat.tsx`. Changed: `session-start.ts` (`background`), `contracts/src/{inbound,inbound-protocol,inbound-ledger}.ts` and `inbound-listener/surface.ts` (four tools), `OverviewView.tsx`.

---

Last reconciled with the code: **2026-11-29**
**A session goal (R-136; [`PD-ORCH-023`](../../product/directives/pd-orch-023.md#pd-orch-023); store v39; 2026-11-29).** `03-runtime-view/02-2-the-loop-and-one-iteration.md` gains one paragraph (the goal layer, the goal check as the root's second follow-up), `14-7-the-store-the-run-writes-2.md` one row (`sessions.goal`). New: `contracts/src/goal.ts`, `engine/src/run/goal.ts` (`SessionGoalPort`, the texts), `engine/src/intent/goal-check.ts` (`checkGoal`). Changed: `CONTROL_OPS` gains `setGoal`; `session.start` (command, run-host request, inbound ask) and `rotaris_start_run` gain an optional `goal`; `SessionRecord.goal`; `runWithChildren`'s `followUp` may answer a promise; the slash catalogue gains `goal`.

**The inbound surface has a ledger (R-135; 2026-11-29).** Seams §1 gains stop 1b. New: `contracts/src/inbound-ledger.ts`, one disposition per command family, `session.*` command and `session.start` field, total over `CommandRequestSchema`. The surface itself is unchanged.

---


## Older entries

Until 2026-10-26 every entry stood in this one file, 3,697 lines by then. The entries before 2026-10-16 were moved
verbatim, in their order, into the numbered parts below so that this log stays inside
[the document budget](../../README.md#the-document-budget): the newest entries here, the rest one hop away. A part is
numbered oldest first; when the entries above outgrow the budget, the oldest of them move, in order, into a new part
with the next number, and its row goes at the top of this table.

| Part | "Last reconciled" dates it carries | Its newest entry |
|---|---|---|
| [32](reconciliation-log/32.md) | 2026-11-25, 2026-11-24 | The product opens one loopback MCP surface for external agents (ADR-0067; REQ-MCP-119..130; 2026-11-25) |
| [31](reconciliation-log/31.md) | 2026-11-24 | `intelligent` (R-131; [`PD-ORCH-020`](../../product/directives/pd-orch-020.md#pd-orch-020); 2026-11-24) |
| [30](reconciliation-log/30.md) | 2026-11-21 | The capture seam's select step says when it chose nothing (2026-11-21) … |
| [29](reconciliation-log/29.md) | 2026-11-20 | A provider signs in by its own flow, and the lease renews (R-111; ADR-0030's third execution; … |
| [28](reconciliation-log/28.md) | 2026-11-17 | The start-of-conversation marker is drawn in the first row's slot (R-102; 2026-11-17) … |
| [27](reconciliation-log/27.md) | 2026-11-12 | The dictation endpoint's bearer is a stored credential, typed into the Settings field (`PD-CONFIG-010`; … |
| [26](reconciliation-log/26.md) | 2026-11-09 | The guided `Set up web search` card gains a step bar, one info disclosure and a … |
| [25](reconciliation-log/25.md) | 2026-11-09, 2026-11-08 | The stored secrets gain their write side: `secrets.yaml` is written by the workspace service, at mode `0600`, and a successful write reloads the run host's resolution (REQ-MCP-084/110/111, REQ-CONFIG-216/217/442; ADR-0034 part S's owed half, 2026-11-09). |
| [24](reconciliation-log/24.md) | 2026-11-06, 2026-11-05 | The run host's one live state is taken down when the window that published it lets go (REQ-CONFIG-262 with REQ-CONFIG-288/REQ-CONFIG-328, REQ-TOOLS-071/077, REQ-SHELL-020; 2026-11-08, `docs/defects/a-settings-screens-live-state-outlives-the-screen-and-overrides-a-durable-write.md`). |
| [23](reconciliation-log/23.md) | 2026-11-04 | The restore never opens a target that failed its check (hrda, OQ-477 ruled 2026-11-04 under R-072; REQ-SESSION-201; 2026-11-04). |
| [22](reconciliation-log/22.md) | 2026-11-03 | The session log holds at most 32 MiB as one file (`PD-SESSION-004`, OQ-465; 2026-11-03, hardening D2). |
| [21](reconciliation-log/21.md) | 2026-11-02 | One set of web preferences for every window, and the device and display-media handlers (R-091 bundle A2; Electron security checklist 3 to 6, 8 to 10; OQ-459, OQ-466; 2026-11-02). |
| [20](reconciliation-log/20.md) | 2026-11-01 | Main's application log runs through the redaction pass (REQ-TOOLS-171, PD-MONITOR-002; 2026-11-01, … |
| [19](reconciliation-log/19.md) | 2026-10-31 | The run host answers `workspace.opened` before it warms the skill catalogue, off its loop (OQ-386 point 1, … |
| [18](reconciliation-log/18.md) | 2026-10-29 | The requirements adoption assistant (domain 22, PD-TRACE-001, R-088; 2026-10-29). |
| [17](reconciliation-log/17.md) | — | The notices generator's reviewed exceptions resolved (O-3, O-11, OQ-74, OQ-75; 2026-10-23). |
| [16](reconciliation-log/16.md) | — | The release feed names `Concrete-Dynamics/Rotaris` (O-5 re-ruled by R-078, REQ-STARTUP-105; 2026-10-21). |
| [15](reconciliation-log/15.md) | — | A retrospective's refusals as built under PD-LIBRARY-002 revision 6 (OQ-363; 2026-10-20). |
| [14](reconciliation-log/14.md) | 2026-10-19, 2026-10-18 | The handoff — one closing shape (2026-10-19). |
| [13](reconciliation-log/13.md) | 2026-10-16 | Windows MCP shutdown preserves the runner until its server closes (R-074, REQ-MCP-066/067/113). |
| [12](reconciliation-log/12.md) | 2026-10-15, 2026-10-14 | A Windows ARM64 development tree's bundle is the win32-x64 one (the Windows ARM64 session; OQ-401, the … |
| [11](reconciliation-log/11.md) | 2026-10-13 | `focus-session` reaches the session where it lives (PD-SHELL-001 revision 3, OQ-292; fin44, … |
| [10](reconciliation-log/10.md) | — | An exact or replace-all edit keeps a CRLF file's line endings (PD-TOOLS-017, OQ-254; fin38). |
| [09](reconciliation-log/09.md) | — | A tool call's streamed arguments are model events (REQ-ORCH-089, REQ-ORCH-090, REQ-NOTIFY-112, … |
| [08](reconciliation-log/08.md) | — | The instruction files close before whatever the prompt carries next (REQ-WORKSPACE-043, REQ-WORKSPACE-047, … |
| [07](reconciliation-log/07.md) | — | The re-authentication prompt follows the focused session and covers no window control (REQ-NOTIFY-030, … |
| [06](reconciliation-log/06.md) | — | A todo edit at rest and the quit's terminal record hold the lock (ADR-0005, REQ-EVENTS-098, REQ-CHAT-090, … |
| [05](reconciliation-log/05.md) | — | A failing layout contract is filed under `CONTRACT` in the evidence pack (R-067). |
| [04](reconciliation-log/04.md) | — | The handoff's artifact is the root's own (`PD-ORCH-005` revision 4 clause 20, 2026-09-28, R-065). |
| [03](reconciliation-log/03.md) | — | REQ-CHAT-055's measurement round: the transcript projects once per change, not once per render … |
| [02](reconciliation-log/02.md) | — | One instruction-file set, two readers (defect round, 2026-09-22). |
| [01](reconciliation-log/01.md) | 2026-09-16 | A cost the provider reported (`PD-MONITOR-001`) |
