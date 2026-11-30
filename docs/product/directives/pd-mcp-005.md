[Product directives](../directives.md) › PD-MCP-005

<a id="pd-mcp-005"></a>

### PD-MCP-005 — a caller follows up, stops and reads the answer of its own run

The inbound surface gains a third run tool beside the project chat's two
([`PD-ORCH-024`](pd-orch-024.md#pd-orch-024) clause 7), five in all, and each addition here reaches only a run the same
surface started.

1. **A follow-up.** `rotaris_start_run` MUST accept an optional `run` beside its prompt: a handle an earlier call of
   the same exposure returned. The prompt then starts the next run of that handle's session, as a follow-up typed into
   that session's composer does, and the call returns a **new** handle; the session identifier is the earlier one. It
   is refused with a stated reason, and never queued, where the handle is unknown, names a start that was refused, has
   already been followed up, names a run that has not ended, or names a session of a workspace the desktop no longer
   has open. A call that names `run` MUST NOT name `goal`: the session keeps the goal it holds. The follow-up takes the
   one slot of REQ-MCP-126 exactly as a first start does.
2. **A stop.** The surface MUST offer `rotaris_stop_run`, whose only input is a handle. It asks the run that handle
   names to stop as the desktop's Stop control does, and a second call while the stop is pending forces it, as a second
   press does. It is refused where the handle is unknown or its run is not running. The stop releases nothing by
   itself: the slot is free when the run is proved ended, as before, and `rotaris_run_status` reads that end.
3. **The closing answer.** Once the run a handle names has ended, `rotaris_run_status` MUST carry `result`: the text
   the run's entry role closed with, cut to the free-text bound, and absent where the role gave none. A handle carries
   the answer of its own run alone: a later run of the same session, started at the desktop or by a follow-up, gives
   its answer to no earlier handle.

Everything else REQ-MCP-123 to REQ-MCP-130 state governs unchanged. A caller still sets no sandbox, permission,
workspace or run type; still answers no approval and no question; and still reaches no session the surface did not
start. Usage totals on a status, and a money stop and image attachments on a start, stay undecided
(`packages/contracts/src/inbound-ledger.ts`, `open`).

**Why, and what it costs.** [R-135](../requests.md#r-135) left six candidates the owner's; asked, he answered "yes you
decide for the mcp features" ([R-138](../requests.md#r-138)), and these three were the recommendation. A caller that
can start a run and read "completed" still had to ask a person what the run answered, could correct nothing without a
person typing the correction, and could halt nothing it had begun. Each addition hands a caller an act the desktop
already performs on the same run, so the run's authority is unchanged and REQ-MCP-125 still stands between a caller
and every approval. The costs: one more tool on a surface REQ-MCP-123 closed at two; the answer text of a run now crosses
the loopback surface to whoever holds the token, which the stop reason alone never did; and a follow-up shares its
session identifier with the run before it, so the coordinator holds each handle apart from its session's other runs
by proof (a follow-up's handle ignores every terminal reading until its own launch is confirmed, and an ended handle
takes an answer only from the result it was waiting for).

**First execution, 2026-11-30.** Built as stated: `InboundStartRunInputSchema.run`, `InboundStopRunInputSchema` and
`InboundRunStatusSchema.result` in `packages/contracts/src/inbound.ts`; the `inbound.stopRun` ask in
`inbound-protocol.ts`; `RunResult.answer` from the run (`packages/engine/src/run/run.ts`); the follow-up, the stop and
the answer in `apps/desktop/src/main/inbound-runs.ts`, the follow-up through the run host's `session.prompt` and the
stop through `session.control` `cancel`. Measured in unit tests with a scripted run host
(`inbound-follow-up.test.ts`): every refusal of clause 1, a follow-up whose predecessor's late terminal reading does
not end it, a stop that holds the slot until the end is proved, and an answer that reaches its own handle and no
earlier one. Not measured: the built application, a real MCP client, and a real model's closing text.

> **Narrows:** REQ-MCP-123, REQ-MCP-130

*Raised by the owner, 2026-11-30; logged as [R-138](../requests.md#r-138).*
