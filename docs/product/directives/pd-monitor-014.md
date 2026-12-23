[Product directives](../directives.md) › PD-MONITOR-014

<a id="pd-monitor-014"></a>

### PD-MONITOR-014 — the inspector draws the context window, usage, cache and provider telemetry compactly

1. **The context block.** The inspector's Context section draws one agent's own context window (REQ-MONITOR-065) in
   the place of the ring, keeping every fact REQ-MONITOR-052 and REQ-MONITOR-281 require:
   - a header with the small uppercase label `Context window` at the left and `used / capacity · percent` at the
     right, in monospaced figures with thousands separators. An agent with no recorded reading shows
     `— / capacity · —`, an empty bar and `—` in every category whose count is unmeasured; a recorded zero reads
     `0 / capacity · 0%`, and a measured category with no tokens reads `~0`;
   - a thin horizontal stacked bar over an unused track with a colour key for each of the five categories, in this
     order and under these labels: **Messages & other**, **Workspace files**, **Tool schemas**, **Skills catalog**,
     **System instructions**. The category counts are approximations (`~N` tokens) estimated from the actual request
     composition — system prompt and context units, tool definitions, and conversation messages — at the configured
     characters-per-token ratio (REQ-MONITOR-080, REQ-MONITOR-081), never stored or invented values;
   - compact rows at the compact control height (`--rt-control-height-compact`, 24 px) with the key and label on the
     left and the right-aligned monospaced approximate count;
   - the compression threshold tick on the track (REQ-MONITOR-087), its caption, and the compression count line
     (REQ-MONITOR-281) as they stand.
2. **The actions.** The block carries a **View context** disclosure with a chevron that shows and hides the category
   rows and caption (`aria-expanded`, expanded by default), and a **Compact** action that invokes the existing manual
   context-compression command (REQ-MONITOR-090) with the same enablement, disabled reason and in-progress state as
   the Run panel's action. No control is drawn without a working action or an explicit disabled reason.
3. **Usage and cache.** Below a divider the Context block carries columns headed **Usage** and **Cache** with rows
   **Latest run** and **Session total**. Usage is input plus output tokens for the latest run and for the whole
   session; a session with no run shows `—` for Latest run, a recorded zero shows `0 tok`, and an absent usage record
   shows `—` for both rows rather than a zero. Cache is cached input
   tokens divided by the input tokens of the requests that reported cached input, clamped to 0–100 and rounded
   half-up to a whole percent (REQ-PROVIDER-127); it reads `—` when no request reported cached input or no run
   exists, and `0%` when the reported count is zero. The block is labelled session-scoped so it is never taken for
   the agent's own context meter.
4. **Provider and quota.** Below a second divider the block names the shown agent's model's provider from the
   provider list and configured model-to-provider mapping, with its connection descriptor and a plan badge only when
   a provider reports a plan. A tinted quota row shows a window label, reset detail and percentage only from an
   authorized real provider usage reading; where no such reading exists it states that quota is unavailable and why,
   with no invented percentage, value, endpoint or provider API. The authorized readings are the provider service's
   own supported subscription-usage reads (Codex and Copilot, `REQ-PROVIDER-124` and `REQ-PROVIDER-125`); its
   authorization stays inside the provider service, only the derived label, percentage and reset detail reach the
   block, and the Claude Code tool's credential is never read. Changing the shown agent or session refreshes
   every part of the block without retaining another agent's or session's figures.
5. **Preservation and access.** Every other part of the inspector — the head, persona picker, identity, meta,
   timeout, scope, model and reasoning controls, tools, artifacts, changes, cascade note, foot acts, empty state
   and drawer form — stands as REQ-MONITOR-052 and PD-SHELL-017 state it. Colour never carries a category or state
   alone: every key stands beside its label and count, and the threshold tick beside its caption. Controls are
   keyboard reachable and named, use the theme tokens and focus ring, and fit the inspector column and the 1000×680
   workspace without horizontal overflow. The block adds no inbound MCP capability (REQ-MCP-123).

**Why, and what it costs.** The inspector answered how much of an agent's context was used and nothing about what
was in it, what the session had spent or which provider and quota it ran against, so an operator had to leave the
panel to find any of it. A compact, honest block puts the real recorded figures beside the agent. What it costs: the
context ring gives way to a denser stacked form, the breakdown adds five rows and a disclosure, the store carries a
usage-metrics column for the session and latest-run figures, and providers without a real usage reading show an
explicit unavailable row rather than a figure.

> **Narrows:** REQ-MONITOR-052, REQ-MONITOR-065, REQ-MONITOR-087
> **Extends:** REQ-MONITOR-090

Its case on REQ-MONITOR-052 is the Context section's block — the ring redrawn as the stacked context, usage, cache and
provider block — disjoint from [`PD-MONITOR-011`](pd-monitor-011.md#pd-monitor-011)'s Changes section below the
artifact links; on REQ-MONITOR-065 it is the ring's empty form becoming a dash over an empty bar and a recorded zero
staying zero; on REQ-MONITOR-087 the categorical segment inks replacing the warning and failure fill while the tick
and summary ink keep the warning; and on REQ-MONITOR-090 the same manual compression offered from the inspector.

*Raised by the owner, 2026-12-22; logged as [RQ-20261222-RBX0KK](../request-records/rq-20261222-rbx0kk.md).*
