[Product directives](../directives.md) › PD-GIT-004

<a id="pd-git-004"></a>

### PD-GIT-004 — the entry agent moves its session into a Git worktree and out of it

1. **The tools.** The public tool registry carries two names more, `enter_worktree` and `exit_worktree`, declaring none of
   the three facets. `enter_worktree` takes a `branch` for a new worktree or the `path` of an existing worktree of the
   repository (not both; neither is the session's own default branch, `rotaris/session/<id>`), and an optional `prompt`.
   `exit_worktree` takes `remove` and an optional `prompt`, and is offered only to a run whose tree is a worktree. Both are
   joined to the declared set of the run's **entry agent** alone, as `switch_workspace` is (PD-WORKSPACE-012 clause 1):
   no delegated agent holds them, `read_only` removes them, a binding `tool_restrictions` list must name them, and a run
   held at the plan gate is not offered them. The permission decision is the mode's own, as for any tool with no facet.
2. **What a call does now.** Main creates the new worktree at once, through the binding path a start's isolation uses
   (REQ-GIT-010, collision-safe, under the configured worktree storage), or checks the existing one as an attach is checked
   (REQ-GIT-011), and answers the path and the branch. Nothing moves while the run goes on. A later call of the same run
   replaces an earlier one, and a tree the earlier call created is removed again.
3. **What happens at the run's end.** When the session's run ends `completed`, the session's worktree binding is replaced
   — the new worktree's, or none for the workspace's own folder — and every later run of the session works in that tree.
   The session, its conversation and its store stay. Where the call gave a `prompt`, the session continues at once with it,
   as a message that first names the tree it now works in. The move is refused while a run of the session is active, while
   its binding is being integrated (REQ-GIT-130), and, back to the workspace's folder, while another run shares that tree
   (PD-GIT-001). Any other end of the run drops the move, removes a tree it created, and says so in an `info` notice.
4. **Leaving a worktree.** With `remove`, the tree the session left is removed once the move is made, never with force: a
   tree with uncommitted changes is kept and a notice says so; the branch stays; a tree the session attached rather than
   created is never removed (REQ-GIT-002).
5. **What is not changed.** No fence, confinement or permission rule changes. A run's fence, policy, terminal and
   checkpoints are built on one tree, which is why the tree changes between runs and never under one.

**As built.** `enterWorktreeTool` / `exitWorktreeTool` (`packages/agent-tools/src/tools/worktree.ts`), joined in
`createToolPort`; the run host's asks `worktree.agentEnter` / `worktree.agentExit`, answered `worktree.agentHeld`
(`apps/desktop/src/run-host/agent-session-ports.ts`); main's coordinator `apps/desktop/src/main/agent-worktree.ts`, which binds
through `bindWorktree` (`session-start.ts`, shared with the start until PD-GIT-007) and is fed the run host's `run.result`; the run host's
`session.rebindWorktree`, `Sessions.rebindWorktree` and the store's `setSessionWorktree`.

**Why, and what it costs.** The owner asked that "the orchestrator / leading agent should be able to create worktrees and swap
to a worktree and so on. like claude does it." Claude Code's agents enter and leave a worktree in place; here the move waits
for the run's end and the session then continues, which keeps the conversation and keeps one tree per run. What it costs: the
agent's turn ends at the move; a continuation is recorded as a message in the session; and the binding REQ-GIT-022 fixed at
creation now moves between runs.

**Beside the directives that narrow the same requirement, in disjoint cases.** REQ-TOOLS-002 is narrowed by `PD-TOOLS-022` for
`advisor`, by `PD-WORKSPACE-012` for `switch_workspace`, by `PD-GIT-004` for the two worktree tools and by `PD-ORCH-025` for
`start_session`; this one for `enter_worktree` and `exit_worktree`, which the entry agent alone holds. Each names a tool the others do not.

> **Extends:** REQ-TOOLS-001
>
> **Narrows:** REQ-TOOLS-002, REQ-GIT-022

*Asked by the owner on 2026-12-08 ([R-143](../requests.md#r-143)).*

> **First execution, 2026-12-08.** **What was measured.** Unit tests: the executors (relative paths, the refusals made before
> asking, the sentences), the run host's join (the entry agent holds `enter_worktree`, `exit_worktree` only in a worktree, no
> child and no read-only entry), main's coordinator (the create, the move and the continuation at a completed end, the drop
> and the removal at any other, the replacement, the exit's removal and its refusals) and the engine's move (refused while the
> run is active and, back to the base folder, while another run shares it). **Not measured.** The built application, a call
> from a real model, Windows and macOS.
