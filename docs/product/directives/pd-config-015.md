[Product directives](../directives.md) › PD-CONFIG-015

<a id="pd-config-015"></a>

### PD-CONFIG-015 — three shipped defaults: 85 % compression, an iteration cap of 35, 25 minutes per agent

Three shipped defaults move. Each applies only where no configuration file states its key; every file-stated value keeps
governing exactly as it did, and no validation rule, range or key name changes.

1. **`compressor.threshold_percentage` SHALL ship `85`**, where REQ-CONFIG-132 fixes **60**. The figure remains the single
   authoritative default that requirement states: every surface, hint and document naming the auto-compression trigger
   names 85. It sits inside the 50–95 an editing surface offers (REQ-CONFIG-446) and inside the 1–100 the schema
   accepts, so no range moves and REQ-CONFIG-419's clamp-for-display rule is unaffected. The trigger is still resolved as
   `capacity × threshold_percentage / 100` (REQ-CONFIG-134); a conversation is now condensed closer to the model's
   capacity, so later and less often.
2. **`runtime.max_iterations` SHALL ship `35`**, where REQ-CONFIG-112 and REQ-ORCH-070 fix **20**. Key, type, validation
   and the loop behavior of REQ-ORCH-070 are unchanged; only the figure a run starts with moves. It stays independent of
   `runtime.task_consecutive_retry_limit` (REQ-CONFIG-474), which keeps its own default of 3.
3. **`runtime.child_timeout` SHALL ship `1500` seconds** — 25 minutes — where REQ-CONFIG-113, REQ-ORCH-088, REQ-NOTIFY-100
   and REQ-MONITOR-121 fix **1200**. The hard per-child wall clock, what expiry does (pause, then one retry on the
   fallback model, then fail with the report of REQ-ORCH-088's form), and the seconds-not-minutes unit every one of those
   requirements states are unchanged. `runtime.child_stall_timeout` (90 s) and `runtime.llm_response_timeout` (120 s) keep
   their defaults: a longer hard limit does not move the thresholds that decide a child is *stalled* or a model
   *unresponsive*, and conflating the three is what those requirements exist to keep apart.

**Why, and what it costs.** The owner's reading of three separate figures. **85 %**: the compression threshold's job is
to trade context for money, and at 60 % the product was condensing conversations well before the model's capacity was
near, which cuts a long run's thread of continuity earlier than a large-context model needs. **35 iterations**: a
real task in a large repository rarely finishes in 20 loop iterations, and hitting the cap mid-task costs a whole run's
redone work, while an iteration cap that is merely generous is bounded by the money slider, the child limits and
`runtime.task_consecutive_retry_limit` anyway. **25 minutes**: 1200 s was set when the observed failures were children
that looped; `PD-ORCH-004` revision 5 then made a cut-off child's work recoverable through a continuation, so the limit
is less load-bearing than it was, and the runs it actually cuts are long, coherent pieces of work — the recorded case
that led to that revision was two children cut off at 1200 s after 110 and 113 tool calls, working, whose context was
rebuilt by the parent afterwards. **What is given up:** on each axis, an unconfigured installation spends more before it
stops. A conversation is condensed later and so costs more input tokens per turn; a run may grind through 35 iterations
instead of 20; one agent may hold a model slot for 25 minutes instead of 20, which lengthens the worst case a run can
reach and therefore how long a stuck agent is worth waiting for. All three are single keys in `agents.yaml`, and all
three are reachable from the settings screen, so a user who wants the old figures has them in one edit.

Two restatements of the child-timeout figure sit in the specification's data-formats tables and name their owning
requirement beside the figure (`docs/spec/01-run-orchestration/07-data-formats.md`,
`docs/spec/19-notifications-errors-recovery/06-data-formats.md`). They are figures of convenience that defer to the
requirement by their own stated rule, and they are updated with this directive so that the record does not carry a figure
its own governing requirement contradicts.

> **Narrows:** REQ-CONFIG-112, REQ-CONFIG-113, REQ-CONFIG-132, REQ-ORCH-070, REQ-ORCH-088, REQ-NOTIFY-100, REQ-MONITOR-080, REQ-MONITOR-121, REQ-MONITOR-286

*Raised by the owner, 2026-11-30; logged as [R-139](../requests.md#r-139), asked as the second half of that request. The
compression threshold and the iteration cap were stated outright; the timeout was asked back and answered "the per-agent
hard timeout", `runtime.child_timeout`.*

**On the two narrowings this shares with earlier directives.** REQ-CONFIG-112 is already narrowed by
[`PD-ORCH-019`](pd-orch-019.md#pd-orch-019) for `max_depth`, and REQ-CONFIG-113 and REQ-ORCH-088 by
[`PD-ORCH-004`](pd-orch-004.md#pd-orch-004) for what a child does as it reaches the limit. Both cases are disjoint from
this one: those directives decide what a limit *means* and what happens at it, this one decides the figure a key ships
with, and neither states a figure. Each pair is therefore two narrowings naming each other, as OQ-237 requires.

REQ-MONITOR-080 is the third: [`PD-MONITOR-007`](pd-monitor-007.md#pd-monitor-007) narrows it for *which model* a
compressing pass follows, and this directive narrows it for the *figure* its threshold percentage ships with. The two
cases are disjoint — that directive decides which model is asked, this one decides the percentage the table of defaults
names — and the pair names each other, as OQ-237 requires. The requirement's own text is untouched and still governs
every part of it outside these two cases, including its role as the single source of the capacity. REQ-MONITOR-286 is
named here for the third figure only: the "permission mode `ask`" its toggle paragraph shows is
[`PD-TOOLS-023`](pd-tools-023.md#pd-tools-023)'s, and the note at that requirement says so.
