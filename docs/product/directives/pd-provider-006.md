[Product directives](../directives.md) › PD-PROVIDER-006

<a id="pd-provider-006"></a>

### PD-PROVIDER-006 — the context length a model server reports is taken over, and an agent uses it

1. **The key that is read.** Generic discovery MUST read `max_model_len` as a model's input limit where none of
   REQ-PROVIDER-078's input-limit keys yields an acceptable value, under that requirement's rule of what is acceptable.
   A payload that yields a limit without this key yields the same limit with it. A limit read from this key is a
   **served length**: what the serving engine says it was started with, not what a catalogue lists.

2. **The entries it reaches.** A `models:` entry that states no `max_input_tokens` MUST take the input limit discovery
   reported for the model it names. The model is found under REQ-CONFIG-096's candidates, in its order, among the models
   of authenticated providers, and only where the entry states no `base_url` or states the address the model was
   discovered at. The entry's `max_output_tokens` is not filled this way, because it is sent with every request. A
   stated value is never overwritten.

3. **Room for the answer.** A served length covers the prompt and the answer together. The input limit taken from it
   MUST therefore be the length less the entry's `max_output_tokens`, where the entry has one. Where that leaves nothing,
   the entry takes no limit.

4. **What the conversation is compressed against.** Where an entry's input limit came from a served length, that limit
   MUST be the capacity of REQ-CONFIG-134 and REQ-MONITOR-078, in place of the smaller of it and `default_threshold`. It
   yields to an entry's own `context_compression_threshold` and to a `compressor.default_threshold` that a configuration
   file states. For every other model both requirements govern unchanged, so a limit a catalogue lists keeps the default
   capacity as its cap.

**As built.** `packages/providers/src/discovery.ts`: `SERVED_LENGTH_KEY`, kept in the snapshot's `limits` beside
`context_window` so that the configuration can tell a served length. `packages/config/src/project-settings.ts`:
`snapshotLimitRecords` and `withReportedLimits`, applied where the merged `models:` section is read (`load.ts`) and again
for a live overlay (`resolveAgain`). A catalogue discovered before this change carries no served length until its
provider is refreshed. Tests: `discovery.test.ts` and `load.test.ts`, under this identifier.

**Why, and what it costs.** On 2026-12-22 the owner's own vLLM server reported 1,048,576 tokens for its model and
Rotaris used 265,000: the key was not one discovery read, and the entry the owner had written for the model would not
have received the figure either. Eight times that day an agent's conversation was compressed at 238,500 tokens on a
model with four times the room. The requirements state the behavioural target faithfully, so this is a directive and not
an amendment. The default capacity exists because a long prompt is slow and, on a metered endpoint, dear; clause 4 gives
that protection up for models whose server states its own length, which are typically the user's own hardware. A paid
provider that reports `max_model_len` is treated the same way, and there `compressor.default_threshold` or the entry's
`context_compression_threshold` restores the cap. Lifting the cap for every model was considered and not done: it would
have raised the cost of every long session on a metered catalogue model without anyone asking for it.

> **Narrows:** REQ-CONFIG-134, REQ-MONITOR-078
> **Extends:** REQ-PROVIDER-078, REQ-CONFIG-096

*Raised by the owner, 2026-12-22; logged as [RQ-20261222-156RRV](../request-records/rq-20261222-156rrv.md).*
