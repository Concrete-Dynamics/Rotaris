# Agent workflow — moved

**History.** This file held the clean-room era's landing workflow: a rebase onto `origin/main`, the gate and the proof
suites on the rebased head, and a fast-forward push by the agent. That process ended on 2026-12-15; `main` now changes
only by a squash-merged pull request after green remote checks.

The current workflow is [`docs/development/workflow.md`](../development/workflow.md); the rules are
[`AGENTS.md`](../../AGENTS.md). This page keeps the old address working for existing references and holds no rule of
its own. Where an older text cites a section of this file:

| Cited here as | Now |
|---|---|
| "Work on a temporary branch in a temporary worktree" | [§2 Work in a temporary worktree](../development/workflow.md#2-work-in-a-temporary-worktree) |
| "Rebase onto main, and persevere" (until 2026-10-04 "Merge back, and persevere") | [§4 Pull request and remote checks](../development/workflow.md#4-pull-request-and-remote-checks), [§5 Conflicts](../development/workflow.md#5-conflicts) |
| "Line endings are LF" | [§2](../development/workflow.md#2-work-in-a-temporary-worktree) |
| "The handoff" | [§8 The handoff](../development/workflow.md#8-the-handoff) |

The text as it stood is in git history.
