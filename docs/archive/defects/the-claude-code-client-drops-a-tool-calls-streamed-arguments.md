## The Claude Code client drops a tool call's streamed arguments

`ClaudeCliModelClient.stream` (PD-PROVIDER-002, `apps/desktop/src/run-host/claude-cli/client.ts`) reads the external tool's
`--include-partial-messages` stream and yields one `tool-input` part when a `tool_use` block starts. The block's
`input_json_delta` pieces that follow re-arm only the client's own idle bound and are forwarded as nothing. So a step that
streams a long tool call — a `write_file` of a converted document — is, above the client, silent from the call's start until
the message ends: the stall watch warns `… appears stalled: no model event or token for N seconds` and writes a `stall`
issue while the model streams at full speed, and REQ-CHAT-164's ten seconds mark the live row stalled. It is the shape
[`a-child-streaming-a-long-tool-call-is-reported-stalled.md`](a-child-streaming-a-long-tool-call-is-reported-stalled.md)
repaired for the HTTP adapter on 2026-10-07; the Claude Code client, which is not built on that adapter, was not part of
that repair.

Reported as [#170](https://github.com/Concrete-Dynamics/Rotaris/issues/170) (Windows 11, 0.1.0rc12, Claude Code 2.1.339):
a `coding-agent` child on `claude-code/claude-opus-5` converting an EPUB to Markdown was warned stalled at 91, 182, 272 and
181 s with no tool running. Confirmed in the code at `146adc874`: the new case in `claude-cli.test.ts` failed before the
change, reading one `tool-input` where the stream carried a start and four argument pieces. The cause is the client's, not
the platform's: the line reading in `launch.ts` is the same on every platform.

## Specs

- `REQ-ORCH-089`, `REQ-MONITOR-118`/`REQ-MONITOR-119`: a stall is "no model event or token" for the threshold; an argument
  piece is both.
- `REQ-NOTIFY-112`: the stuck condition is a child that "produced no output" for the window; streamed arguments are output.
- `REQ-CHAT-164`: the indicator states "the model is not producing output".

## Relevant files

- `apps/desktop/src/run-host/claude-cli/client.ts` — `ClaudeCliModelClient.stream`: the `content_block_delta` branch.
- `apps/desktop/src/run-host/claude-cli/claude-cli.test.ts` — the regression case.
- `packages/engine/src/children/stall.ts` — `OUTPUT_EVENTS`, which already counts `tool-input`.

## Outcome

**Repaired 2026-12-10** (#170). The client yields a `tool-input` part for each `input_json_delta` piece of the `tool_use` block
being read, beside the one at the block's start; the call itself still arrives once, whole, from the bridge, so nothing is
assembled from the pieces. Nothing above the client changed: `DefaultAgentBackend`, the stall watch and the step's sink
already treat `tool-input` as a model event and as output. Pinned by `claude-cli.test.ts`, "REQ-ORCH-089 / REQ-NOTIFY-112 /
REQ-CHAT-164: each piece of a tool call's streamed arguments is a `tool-input` part, so a long call is not silent (issue 170)".
The other half of #170 — a turn on a model whose thinking the stream omits — stays open as
[`claude-code-streams-nothing-while-a-model-thinks-with-its-thinking-omitted.md`](../../defects/claude-code-streams-nothing-while-a-model-thinks-with-its-thinking-omitted.md).
