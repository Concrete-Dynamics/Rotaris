# Seams — what to touch, in what order, to add one of the things this product adds most often — 6. A notice or an acknowledgement

Part 6 of 8 of [the seams](../04-seams.md), which indexes every part.

## 6. A notice or an acknowledgement

Two vocabularies, both closed. Widening either is a decision, not an edit.

| # | File | What lands here |
|---|---|---|
| 1 | `packages/contracts/src/notices.ts` | `NOTICE_SEVERITIES` (persistent) and `ACKNOWLEDGEMENT_KINDS` (transient) are closed enumerations |
| 2 | `apps/desktop/src/main/notices.ts`, `notice-windows.ts` | the entries and their serialised chain; which window lists and announces one |
| 3 | channel `notice:list` or `acknowledgement:publish` | persistent versus transient |
| 4 | `packages/ui/src/NotificationBell.tsx`, `Acknowledgements.tsx` | the surface |

Invariants:

- **A notice is an entry of one list** (PD-NOTIFY-002, since 2026-12-22; until then one slot, in which each replaced the
  last). `NoticeStore.report` adds it, or raises the count of an unsettled entry with the same severity, title, project and
  session. The bell draws the list; an acknowledgement announces an entry once, and an error's stays until it is closed.
- **Say whose it is.** `project` is the workspace root, `null` for a notice of no project, and left out it is the project of
  the window whose command is being answered (`commandProject` in `index.ts`). A window lists its own project's and those of none.
- **A lasting condition says so and says when it ends.** `condition: true` keeps the entry open whatever the user closes, and
  the code that found the condition calls `resolve` when it finds it ended. A condition nobody resolves stays open for good.
- **The desktop is told by main alone** (PD-NOTIFY-004): `main/desktop-notifications.ts` hears each published error, each
  session snapshot, each `run.result` and the updater's phase, and speaks only while no window has focus. A notice at `error`
  reaches the desktop by being published; nothing calls for it.
- **A routine success is no notice**: it is `raiseTransient` alone, in the window it was done in (clause 13).
- **An update in place** (REQ-SHELL-118): `NoticeStore.update(noticeId, patch)` changes the entry with that id on the same
  serialised chain and answers false when it was removed. A patch that raises the severity to `warning` or `error`, or renames
  a notice at that severity, is recorded first (REQ-NOTIFY-268). Only the updater's one entry uses it; its `Publication` says
  whether a transition is announced again (PD-SHELL-005 revision 4), and a removed entry comes back for a shown failure alone.
- **The meter is the notice's own field** (`progress`, REQ-NOTIFY-043, since 2026-11-21): a whole percent drawn by
  `NotificationBell.tsx` as a `MeterBar` under the message; only the update's download face sets it, and it leaves with the notice.
- **Removing the entry records a waved-off version from the update OFFER alone** (UD-3, OQ-552): `updater.noticeDismissed` writes
  `updates/dismissedVersion` only when the notice is in its offer face; the download, ready and failure faces only hide.
- **A disabled action carries its reason.** `action.disabled` in `packages/contracts/src/notices.ts` is the
  accessible description REQ-SHELL-118 requires; its presence is the disabled state, and the entry renders the
  control disabled with that text as its description. There is no disabled action without a reason.
- **A notice about a workspace's store is main's, raised from the open's answer** (`openWorkspaceInner`, since 2026-10-14):
  `workspace.opened`'s `cutRestore` becomes one info notice (OQ-266), and a refused store (`workspace.store-missing`,
  `workspace.store-displaced`, and since 2026-11-01 `workspace.store-corrupt`, hardening C1, whose notice opens Settings › Project like
  `store-missing`'s since OQ-477, 2026-11-04, `RESOLVED_IN_PROJECT_SETTINGS`) an
  error notice whose headline and detail are the workspace service's own words, held for the
  listing to answer with (REQ-SESSION-202). An identifier that cannot be read (`workspace.identifier-unreadable`, its
  words in `workspace-service/identifier-refusal.ts`, which examines the path where the read produced nothing, so a file
  not permitted, an empty one, a folder in its place and a folder that cannot be entered each say only what was found), and a workspace path or `.rotaris` that is a file
  (`workspace.not-a-folder`, `workspace-service/not-a-folder.ts`, asked before the identifier is read), are held and raised
  the same way, once while held and with no action (REQ-SESSION-197; since 2026-10-31). A hold that replaces another for the
  same root resolves the notice it held (`holdOpenRefusal`). Every word is decided in `main/store-notice.ts`
  (`cutRestoreNotice`, `storeRefusalOf`, `workspaceRefusalOf`, `storeRefusalNotice`, `holdOpenRefusal`; pure, pinned by its
  test), which `openWorkspaceInner` only raises. A new condition of the open follows the same path: a refusal code in the
  workspace service, and a set in `main/store-notice.ts` — `STORE_REFUSALS` for the store's place, `WORKSPACE_REFUSALS` for
  the workspace itself.
- **A notice raised at two sites is built by one composer** (since 2026-10-14, OQ-293). The unreviewed-hooks notice
  (REQ-NOTIFY-224) is raised in the open slot of `openWorkspaceInner` and from a run's `notice.publish`; both go through
  `hooksReviewNotice(root, notice)` in `main/hooks-review-notice.ts` (the open slot by `hooksReviewOpenReport`, the run's by
  `runNoticeReport` in `main/run-notice.ts`), which names the project on PD-WORKSPACE-005's rule (`main/project-name.ts`,
  shared with the project-setup banners): title `{headline}: {name}`, the requirement's sentence as the message, the folder
  opening the detail. A notice the run host publishes is mapped to the store's input in `runNoticeReport` alone, and the
  action vocabulary main raises from in `recoveryFor` (`main/notice-recovery.ts`); an action naming a workspace takes the
  root on the event (`workspaceRoot`), never the focused window's, where the event carries one; a `hooks.review` notice that
  carries none is raised with the engine's words and no action (2026-10-14, fin45).
- **A notice about the launch itself is read before the window and raised after the show** (since 2026-10-31,
  REQ-STARTUP-165 (c)). The one such notice is the portable's "could not prepare itself": main reads the launcher stub's
  `.rotaris-preparation` beside `process.execPath` in its pre-window phase and holds the finding (ADR-0055 phase −1), and
  `postShowActivation` in `index.ts` raises it with `report`, at warning, keyed `startup.preparation.run-scoped` so a second
  window does not raise it again, beside the update check. Every word, and every outcome that stays silent, is decided in
  `main/preparation-notice.ts` (pure, pinned by its test); its words stay clear of REQ-STARTUP-166's workspace-storage
  warning, which uses the same surface and severity.
- A renderer that must raise a persistent notice sends `notice.report` — it does not draw one. That missing
  entry for a renderer was defect fifty-seven.
- **A window's own failure to draw is a renderer's notice too** (since 2026-11-04, R-091, hardening §3.2 row 4). Every root is
  made by `createReportingRoot` (`apps/desktop/src/renderer/render-failure.tsx`): wrapped in `RenderFailureBoundary`
  (`packages/ui/src/design-system/patterns.tsx`), whose fallback is the language's empty state with one action, "Reload this
  window" (`window.reload`, §1), and created with React's `onCaughtError` and `onUncaughtError`, each sending ONE
  `notice.report` at `error` (`renderFailureReport`: the failure's plain headline; the error, the window, the component stack
  and the script stack in `detail`, redacted and bounded; at most five per document). The boundary reports nothing itself —
  React calls the root's option for every error a boundary catches — so an error is reported once. Main writes the line at
  the notice's own level (`notice from the renderer: …`, `commands/shell.ts`). A new root is made the same way; a bare
  `createRoot` in the renderer is a window that goes blank on a throw.
- **An error React recovered from is no notice** (OQ-475, ruled 2026-11-04). `onRecoverableError` — React drew the tree again
  and nothing was lost — sends `window.recovered` (§1), never `notice.report`: it is none of REQ-NOTIFY-003's three, a notice
  would ask for attention in the bell and write a redraw into a run's timeline (REQ-NOTIFY-268).
  Main writes ONE `warning` line (`commands/windows.ts`) and nothing else. Its dedupe set and its cap of five per document
  (`RENDER_RECOVERED_LINES_MAX`) are its own, so a fault React keeps recovering from never spends the failures' budget. A
  renderer asks main for a log line by that sibling path; it still raises a persistent notice only by asking main.
- A transient acknowledgement may carry **exactly one** action, from a closed one-member type.
- **An action is dispatched in one place**, `dispatchNoticeAction` in `apps/desktop/src/renderer/main.tsx`; a member
  whose target is not built is logged there and nothing else. `cancel-update` relays `update.cancel`, from the entry and the
  title-bar indicator alike (REQ-SHELL-115); `open-release-page` (PD-SHELL-018 revision 2, OQ-556) relays
  `update.openReleasePage` since the plan's Stage 3 (2026-11-21, PD-STARTUP-014): main holds the page beside the link-only
  offer, checks it again at the press (`checkReleasePage`, `updater/feed.ts`) and opens it through the bounded
  `shell.openExternal`; a press with no such offer held is one log line, and a failed opening is REQ-SHELL-040's transient
  error from main, so the arm itself shows nothing. A new member whose target lives in main takes the same shape: a
  parameterless command, the value held where the notice was raised, never an address or a path from the window. `retry-run` has its target since 2026-10-02 (REQ-NOTIFY-045,
  `retryRun` in `apps/desktop/src/renderer/session-actions.ts`, reading the draft the composer last published through
  `composerDraft` in `shell.ts`); no failure notice carries it yet (OQ-178). A blank draft is the engine's to retry
  (`session.retry`, `Sessions.retry`, since 2026-10-02): the last submitted prompt is read over every row with
  `lastSubmittedPrompt` — the one reading the continue, the plan decision and the authentication restarts share — and its
  images are read back by path and digest, so an action never resubmits from what a window happens to hold.

---
