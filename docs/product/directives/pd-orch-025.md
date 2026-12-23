[Product directives](../directives.md) › PD-ORCH-025

<a id="pd-orch-025"></a>

### PD-ORCH-025 — outside the orchestrator strategy, the entry agent starts a separate session

1. **The tool.** The public tool registry carries a name more, `start_session`, declaring none of the three facets. It takes
   a `prompt`, the whole task, and an optional `branch`. It is joined to the declared set of the run's **entry agent** alone
   where the run is not under the `orchestrator` strategy — under `single`, `lead`, `swarm`, or the strategy `intelligent`
   chose when it chose another (PD-ORCH-020) — since the orchestrator delegates through its own tools. No delegated agent
   holds it, `read_only` removes it, a binding `tool_restrictions` list must name it, and a run held at the plan gate is not
   offered it. The permission decision is the mode's own.
2. **What a call does.** Main starts one session at once in the asking session's workspace, through the one start coordinator
   (REQ-MCP-124's), as a start made for the window holding that workspace and not by it (PD-ORCH-024 clause 3): the window
   does not follow it, and it appears in the session list as any other. It always runs in a new worktree of its own, on the
   named branch or on its own default branch, so it never shares a tree with the session that started it. The call answers
   the new session's id and branch; the new session does not see the asking conversation, and its result does not come back
   to the asking agent.
3. **Bounds.** A session an agent started cannot start another, and one session has at most three of its started sessions
   running at once. Both are kept by main for the life of the process.

**As built.** `startSessionTool` (`packages/agent-tools/src/tools/start-session.ts`), joined in `createToolPort` on the run's
override; the run host's ask `session.agentStart`, answered `session.agentStarted`; main's `apps/desktop/src/main/agent-sessions.ts`.

**Why, and what it costs.** The owner: "when the changes become huge or a separate feature, and we are not in the
orchestration strategy, the leading agent should also have a tool to create a sub-session like it works in claude code."
What it costs: a started session spends as any session does, with no approval of its own beyond the mode's; and its outcome
reaches the person through the session list, not through the agent that started it.

**Beside the directives that narrow the same requirement, in disjoint cases.** REQ-TOOLS-002 is narrowed by `PD-TOOLS-022` for
`advisor`, by `PD-WORKSPACE-012` for `switch_workspace`, by `PD-GIT-004` for the two worktree tools and by `PD-ORCH-025` for
`start_session`; this one for `start_session`, which the entry agent alone holds outside the `orchestrator` strategy. Each names a tool the others do not.

> **Extends:** REQ-TOOLS-001, REQ-ORCH-025
>
> **Narrows:** REQ-TOOLS-002

*Asked by the owner on 2026-12-08 ([R-143](../requests.md#r-143)).*

> **First execution, 2026-12-08.** **What was measured.** Unit tests: the executor, the run host's join (held under `lead` and
> `single`, not under `orchestrator`, not by a child) and main's coordinator (the start, the one-level and running bounds, a
> refusal passed on). **Not measured.** The built application, a call from a real model, Windows and macOS.

*Extended by [`PD-CONFIG-020`](pd-config-020.md#pd-config-020) clause 2, 2026-12-23: the session it starts runs on the asking session's run profile.*
