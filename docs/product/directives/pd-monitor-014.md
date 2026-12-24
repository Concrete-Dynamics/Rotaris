[Product directives](../directives.md) › PD-MONITOR-014

<a id="pd-monitor-014"></a>

### PD-MONITOR-014 — the context size: one default for every project, and one a session may hold of its own

The **context size** is how many tokens of its model's context an agent fills before its conversation is measured as full.
It is the capacity of REQ-MONITOR-078 and REQ-CONFIG-134, given one name and two places to set it.

1. **The default.** It is the configuration key `compressor.default_threshold`, shipped at 265,000, set on Settings › Runs
   under Limits, beside the compression threshold. Saving writes it to the **global** `agents.yaml`, so it holds in every
   project. Where the workspace's own file states the key, that file is written instead, since its value would hide a
   global one. The row MUST say which scope the value comes from, and an unsaved value MUST reach the next run as every
   unsaved setting does (REQ-CONFIG-262).
2. **How it resolves.** For an agent's model the size is, in this order: the session's own size (clause 3); the model's
   explicit `context_compression_threshold`; the default. The session's size and the default are never more than the
   model's maximum input where that is known. The compression trigger stays the size multiplied by the threshold
   percentage. A trigger is resolved for the model entry the agent actually calls, its provider and address included,
   because two providers may offer one model id with different maximums. A compression's recorded reason names the
   session's size where the session holds one.
3. **A session's own.** A session MAY hold a size between 8,000 and 10,000,000 tokens. It is one number for every agent of
   the session, each held to its own model's maximum. It is set and given back by one more control operation,
   `setContextSize`, live or at rest; a running agent takes it before its next model call. It is kept with the session,
   survives a restart, and is never written to a configuration file. Chosen before a session exists, it is held for the
   session the next prompt starts.
4. **The composer's control.** A chip beside the reasoning chip shows the size and stays enabled in every run state. It
   offers the default, named with the size it comes to on the selected model; the steps 32k, 64k, 128k, 200k, 265k, 400k,
   600k, 1M and 2M that are below the model's maximum; and that maximum. Where the maximum is unknown it offers every
   step. A size in force that is none of these is offered too.
5. **The meters.** Every context meter measures an agent against the size in force for its model, not against the model's
   advertised maximum, so that the meter and the compression read one figure.

**As built.** `packages/contracts/src/context-size.ts` (the range, the steps, the clamp); `packages/config/src/sections/compressor.ts`
(the ladder), `writers.ts` and `snapshot.ts` (clause 1); `sessions.context_size`, store v42; `packages/engine/src/sessions.ts`
(`setContextSize`, `compressionFor`); `apps/desktop/src/run-host/configuration.ts` (`compressionTriggerFor`); the chip,
`packages/ui/src/context-size.ts` and `WorkspaceView.tsx`.

**Why, and what it costs.** Models take from 32 thousand to over a million tokens, and the product gave every one of them the
same 265,000 with no control on any screen: a user of a million-token model could not use it, and one who wanted cheaper
turns could not ask for less. One number, clamped, was chosen over a number per model, because a session's agents call
several models and the user is deciding how much to spend on context, not describing each model; the per-model key stays
for whoever wants that. What it costs: a larger size sends more tokens with every call, and a meter that read 20 % of a
million now reads 75 % of 265,000 for the same conversation. Whether a caller of the inbound MCP surface may name a size
is left open there (`packages/contracts/src/inbound-ledger.ts`).

> **Narrows:** REQ-MONITOR-004, REQ-MONITOR-049, REQ-MONITOR-078, REQ-CONFIG-134
> **Extends:** REQ-CONFIG-256, REQ-CHAT-006

[`PD-ORCH-019`](pd-orch-019.md#pd-orch-019) also narrows REQ-MONITOR-004, by an operation of its own; the two add to one
closed list and neither touches the other's.

*Raised by the owner, 2026-12-24; logged as [RQ-20261224-2N77NV](../request-records/rq-20261224-2n77nv.md#rq-20261224-2n77nv).*
