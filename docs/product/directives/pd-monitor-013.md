[Product directives](../directives.md) › PD-MONITOR-013

<a id="pd-monitor-013"></a>

### PD-MONITOR-013 — the delegation tree stands in groups, the agents at work first

1. **The groups.** Every surface that draws the delegation tree (the Workspace's Run panel and the Overview's graph card) SHALL draw its rows under up to three headings, in this order: **Active**, **Failed**, **Finished**, each with the number of agents beneath it. A heading with no agent is not drawn. A root row stands in one group with everything beneath it: in Active while any agent of that subtree has not ended (running, waiting, queued or paused); otherwise in Failed when its own state is failed, and in Finished when it is done or cancelled.
2. **The order.** Within a group, and among the children of any one agent, rows SHALL run: running, then waiting or queued, then paused, then ended, each row placed by the most active agent of its own subtree. Ended rows run latest to end first. Rows that tie keep the order in which they were recorded. The rows are still REQ-MONITOR-036's depth-first list, with its prefixes and depths.
3. **What follows the order.** The Overview's activity table, the inspector's agent selector and the transcript's agent tabs SHALL list agents in the same order. A persona window's instance tabs keep the order recorded: that window falls back to its first instance, and it must not turn to another agent because one ended.
4. **One tree.** The headings are names of groups inside the one tree and are not rows: they are not selected, and REQ-MONITOR-304's keys walk the rows across them as one list.
5. **The task's title.** A row's task title SHALL have the row's whole second line, the state and the elapsed time standing on the first beside the persona. Where a surface names an agent by one name (the inspector's title and selector, a persona window's tabs and title, a transcript tab, the activity table's agent column, a "Steer", "Cancel" or "Open" button), it SHALL be the task's title as the delegation worded it, with the canonical name where there is no title; the inspector's and the persona window's titles and the table's cell carry the canonical name as their tooltip.

**Why, and what it costs.** The owner, on a run of eleven agents: "agents are lost, not grouped or sorted". The tree listed them as they were spawned, so the one agent still running stood last, under ten that had ended; nine of the eleven rows began with the same persona, and the title that told them apart was cut to about 25 characters by the state beside it. The inspector listed the same nine by canonical name (`App-shell--main--app--input--net-session--solo--vite-config`), a wrapped button each, and the transcript's tabs read `coding-agent` nine times. What it costs: a row moves when its agent ends, so a place in the list is no longer a memory of when the agent was started; the selection moves with its row.

> **Narrows:** REQ-MONITOR-036

Its case is the order of siblings and the headings between root rows; the rows, prefixes and depths of that requirement stand.

*Raised by the owner, 2026-12-22; logged as [RQ-20261221-ED9BDM](../request-records/rq-20261221-ed9bdm.md).*
