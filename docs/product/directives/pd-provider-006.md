[Product directives](../directives.md) › PD-PROVIDER-006

<a id="pd-provider-006"></a>

### PD-PROVIDER-006 — a model's context window is read at every provider that states it

The maximum input of a model is what the context size ([PD-MONITOR-014](pd-monitor-014.md#pd-monitor-014)) is held to and
offered up to, so discovery MUST read it wherever a provider states it.

1. **Claude Code.** After the tool has listed its models ([PD-PROVIDER-003](pd-provider-003.md#pd-provider-003) clause 1),
   the same process is asked for each model's window: it is made the process's model, and once that is answered the tool is
   asked what its context holds. An answer that names another model is no answer about this one. The whole reading ends
   after 20 seconds with what was read. A model whose window was not read is recorded at 200,000.
   The product sends no prompt, but the tool itself checks each switch with one short request to that model on the user's
   subscription. A window therefore MUST be read once: it is recorded with the model it was read for, a later check does not
   ask again, and two names of one model are asked about once. An alias the tool has moved to another model is asked about
   again, and connecting the provider reads all of them afresh, because a plan may change them. A model the tool refuses to
   switch to is asked about again at the next check. A launch under the verification driver never asks.
2. **What a catalogue states.** After REQ-PROVIDER-078's input-limit keys, discovery reads `max_model_len`,
   `max_context_length` and `inputTokenLimit`. The Codex catalogue states two figures: the limit recorded is the larger of
   `context_window` and `max_context_window`, the most the model takes. OpenAI's own catalogue states none, so the build's
   known-limits table carries its current models, and they are filled from it when the endpoint is OpenAI's.
3. **What a server states elsewhere.** Where a model of an OpenAI-compatible endpoint still has no limit, the server is
   asked by its own documented read-only call, at the catalogue's origin and with the catalogue's key: LM Studio
   (`GET /api/v0/models`, the loaded length before the maximum), llama.cpp (`GET /props`, only where it lists one model)
   and Ollama (`POST /api/show` per model, once `GET /api/tags` has answered; `num_ctx` before the model's own length).
   The calls share one bound of 5 seconds and never fail a discovery: a limit not learned stays unknown.
4. **Configured models.** A `models:` entry that states no `max_input_tokens` takes the one its provider reported, found by
   REQ-CONFIG-096's candidate order, before that requirement's table is read. A stated value is never replaced.

**As built.** `packages/providers/src/flows/claude-code.ts` and `apps/desktop/src/main/claude-code-tool.ts` (clause 1);
`discovery.ts`, `discovery-strategies.ts`, `limits.data.ts` (clause 2); `context-window.ts` (clause 3);
`packages/config/src/project-settings.ts` (clause 4).

**Why, and what it costs.** Every Claude Code model was recorded at 200,000 while the tool gives most of them a million, and a
model of a local server usually had no limit at all. Measured 2026-12-25 against Claude Code 2.1.358: of 14 models, ten have a
million, two have 200,000, and two are refused without usage credits. That measurement also disproved this feature's first
reason: the switch was taken to be free because it carries no prompt, and the tool's own log showed a request to
`/v1/messages` for each, which is why clause 1 reads a window once. The two requests are also not answered in the order they
are sent; asked together, all but the first model kept the fallback. What it costs: connecting Claude Code takes some nine
seconds longer and one short request per model, and OpenAI's figures in the table go stale as models are added.

> **Narrows:** REQ-PROVIDER-076
> **Extends:** REQ-PROVIDER-078, REQ-CONFIG-096

[`PD-PROVIDER-005`](pd-provider-005.md#pd-provider-005) also narrows REQ-PROVIDER-076: it changes the version the catalogue is
asked as, this directive which of its two limits is recorded.

*Raised by the owner, 2026-12-24; logged as [RQ-20261224-2N77NV](../request-records/rq-20261224-2n77nv.md#rq-20261224-2n77nv).*
