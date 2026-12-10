## Claude Code streams nothing while a model thinks with its thinking omitted

On the newest models (Claude Opus 4.7 and later, Opus 5, Sonnet 5, among them `claude-opus-5`) the Messages API's default
thinking display is `omitted`: a thinking block streams no thinking text, only its signature when it ends (public
documentation: "Adaptive thinking" and "Streaming messages", platform.claude.com). The Claude Code client
(PD-PROVIDER-002) starts the external tool with `--output-format stream-json --include-partial-messages` and names no
display, so the tool asks for the default. While the model thinks — minutes at a high effort over a long context — the
stream carries no event the client can yield, the stall watch reads the agent as silent, and the run warns
`agent appears stalled` at every repeat, though the model is working.

Reported as [#170](https://github.com/Concrete-Dynamics/Rotaris/issues/170) (Windows 11, 0.1.0rc12, Claude Code 2.1.339): an
orchestrator on `claude-code/claude-opus-5` over about 55k tokens of context took about 5 and 10 minutes for two steps, with
`token_samples` flat and stall warnings from 91 s to 541 s; the same personas on other providers do not stall. Read in the
code at `146adc874`; not reproduced live (the Linux agent host's Claude Code sign-in had expired on 2026-12-10). Nothing in
it is particular to Windows.

Not repaired, because no repair is chosen yet:
- The installed tool (2.1.337) accepts `--thinking-display summarized|omitted|highlights`, which would stream summarized
  thinking as `thinking_delta` events the client already yields as `reasoning`. The flag is hidden from `claude --help`
  and absent from the public CLI reference, so this product may not rely on it without a public source, and an older
  tool would refuse it and fail every turn.
- A higher stall threshold for this provider, or a "the model is thinking" state for the watch, changes what
  REQ-MONITOR-117..119 state: a question to raise, not a repair to make here.

## Specs

- `REQ-ORCH-089`, `REQ-MONITOR-117`..`REQ-MONITOR-119`: the warning is false in effect — the model is working — though by
  their letter no model event arrived.
- `REQ-CHAT-163`: the reasoning channel has nothing to show for these steps.

## Relevant files

- `apps/desktop/src/run-host/claude-cli/client.ts` — the launch arguments in `start`, and the `thinking_delta` branch of
  `stream`.
- `packages/engine/src/children/stall.ts` — `StallWatch`.
