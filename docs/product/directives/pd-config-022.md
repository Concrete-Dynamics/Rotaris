[Product directives](../directives.md) › PD-CONFIG-022

<a id="pd-config-022"></a>

### PD-CONFIG-022 — an open Settings page reaches its own workspace's runs alone, and loosens none of their guards

1. **Its own workspace.** What a Settings page holds unsaved SHALL be laid on the runs of the workspace its window has open, and
   on no other's, whoever starts them: the composer, an agent, the requirements board, an ACP or inbound MCP client.
2. **What was changed.** Only a value the user changed on the page and has not saved SHALL reach a run. A value the page merely
   shows is the files' to state, as they stand when the run starts.
3. **The guards.** Four settings bound what a run may do on its own: `runtime.permission_mode`,
   `runtime.allow_outside_workspace`, `runtime.run_start_mode` and `circuit_breaker.enabled`. A page SHALL NOT leave a run less
   bounded in any of them than the configuration files state for its workspace: a wider mode, access outside the workspace, `auto`
   over `plan`, and the circuit breaker switched off wait for Save. The stricter value picked on the page governs the next run,
   saved or not; where two windows of one workspace each hold an unsaved guard, the strictest value any of them states
   governs. Beside each of the four, a change not saved says which of the two holds.
4. **Reported as started.** The mode and the model an ACP client is told a run will take SHALL be read by the path the start
   reads them by, on Standard as under a run profile, the entry role's own permission pin included. On Standard the composer and the status strip name the saved values: while
   a page of the workspace holds changes not saved, a run may be stricter in the four guards than they name, and is never looser.

**Why, and what it costs.** The run host held one set of live values for every open workspace, and a page handed over all it
showed. Measured 2026-12-23: with Settings open on one project, a run in another project whose file says `restricted` started
as `ask`, and an ACP client was told `restricted` for it. A project's mode is a protection, and one that depends on which page
stands open elsewhere protects nothing. Within one project the same page let a run write outside the workspace, skip the plan
gate or go without the loop supervisor on a switch nobody had saved, beside a status strip that named the saved value. It costs
the shortcut of trying a looser setting without saving it. The other live values set how much a run does or spends, not what it may
do unasked (the slots and their reasoning, the strategy, the money slider, the iteration cap, the delegation limits and the
per-agent timeout, keep-going, the improvement analysis, the compression threshold), and keep REQ-CONFIG-262's rule within
their own workspace.

> **Narrows:** REQ-CONFIG-262, REQ-CONFIG-263

The case narrowed, stated exhaustively. Both requirements lay the settings store's current values over a starting run: they
govern where the run's workspace is the one the page is open on, for a value changed there and not saved, and for the four
guards of clause 3 where that value is stricter than the files'. REQ-CONFIG-262's own example, a policy tightened and not saved,
stands. The composer's choices of PD-CONFIG-021 clause 1, the money slider of PD-ORCH-021 and the board's own disclosed grant
of REQ-TRACE-470 are untouched.

*Clarified 2026-12-24 ([RQ-20261224-D1JQPC](../request-records/rq-20261224-d1jqpc.md)): the strictest guard draft across the windows of one workspace governs, and the reported mode is the entry role's effective one.*

*Asked for 2026-12-23; logged as [RQ-20261223-V4ZAX3](../request-records/rq-20261223-v4zax3.md). Clause 3 widened from the mode to
the four guards the same day, before it landed ([RQ-20261223-31J4VA](../request-records/rq-20261223-31j4va.md)).*
