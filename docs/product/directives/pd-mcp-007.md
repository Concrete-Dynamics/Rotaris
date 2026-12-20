[Product directives](../directives.md) › PD-MCP-007

<a id="pd-mcp-007"></a>

### PD-MCP-007 — an external agent controls its active run

Alongside the five tools of PD-MCP-005 and PD-ORCH-024, the listener MUST serve
`rotaris_control_run`. The caller MUST supply the active handle in the open workspace and one action.
A running session accepts a request to `pause` or to `steer` the root with nonblank text.
A paused session accepts `continue` with its unfinished work intact. At the message limit
`continue` retains that limit and only an explicit `double` doubles it and resumes.
The same handle and single-run reservation MUST survive each action. The host decides acceptance.
A refusal or an unsuccessful resume MUST NOT be reported as success.

`rotaris_run_status` MUST name the available actions and distinguish ordinary, message-limit and
plan pauses. None of these actions may resolve a plan decision, question or approval, or change
permissions. A caller MUST NOT control a run waiting for input through this tool.

**Why and cost.** The controlling agent otherwise has to wait for someone to press Continue run.
The agent can now spend more model time by continuing, and can change direction mid-run.
The workspace, approval chain and sandbox remain the desktop's.

> **Narrows:** REQ-MCP-123, REQ-MCP-130

*Raised by the owner, 2026-12-20, logged as [RQ-20261220-47WJ9G](../request-records/rq-20261220-47wj9g.md).*
