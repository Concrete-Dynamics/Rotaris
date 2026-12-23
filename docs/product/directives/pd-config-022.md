[Product directives](../directives.md) › PD-CONFIG-022

<a id="pd-config-022"></a>

### PD-CONFIG-022 — an open Settings page reaches its own workspace's runs alone, and never widens their permission mode

1. **Its own workspace.** What a Settings page holds unsaved SHALL be laid on the runs of the workspace its window has open, and
   on no other's, whoever starts them: the composer, an agent, the requirements board, an ACP or inbound MCP client.
2. **What was changed.** Only a value the user changed on the page and has not saved SHALL reach a run. A value the page merely
   shows is the files' to state, as they stand when the run starts.
3. **The permission mode.** A page SHALL NOT give a run a wider `runtime.permission_mode` than the configuration files state for
   its workspace. A stricter mode picked on the page governs the next run, saved or not; a wider one waits for Save, and
   Settings › Permissions says which of the two holds.
4. **Reported as started.** The mode and the model a surface or a client is told a run will take SHALL be read by the path the
   start reads them by, on Standard as under a run profile.

**Why, and what it costs.** The run host held one set of live values for every open workspace, and a page handed over all it
showed. Measured 2026-12-23: with Settings open on one project, a run in another project whose file says `restricted` started
as `ask`, and an ACP client was told `restricted` for it. A project's mode is a protection, and one that depends on which page
stands open elsewhere protects nothing. It costs the shortcut of trying a wider mode without saving it. The other live values
(the slots, the limits, the loop supervisor, the compression threshold, the strategy, the money slider, access outside the
workspace) keep REQ-CONFIG-262's rule within their own workspace.

> **Narrows:** REQ-CONFIG-262, REQ-CONFIG-263

The case narrowed, stated exhaustively. Both requirements lay the settings store's current values over a starting run: they
govern where the run's workspace is the one the page is open on, for a value changed there and not saved, and for the
permission mode where that value is stricter than the files'. REQ-CONFIG-262's own example, a policy tightened and not saved,
stands. The composer's choices of PD-CONFIG-021 clause 1, the money slider of PD-ORCH-021 and the board's own disclosed grant
of REQ-TRACE-470 are untouched.

*Asked for 2026-12-23; logged as [RQ-20261223-V4ZAX3](../request-records/rq-20261223-v4zax3.md).*
