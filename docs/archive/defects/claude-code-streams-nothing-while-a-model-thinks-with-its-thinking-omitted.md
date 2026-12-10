## Claude Code streams nothing while a model thinks with its thinking omitted

On the newest models (Claude Opus 4.7 and later, Opus 5, Sonnet 5, among them `claude-opus-5`) the Messages API's default
thinking display is `omitted`: a thinking block streams no thinking text, only its signature when it ends (public
documentation: "Adaptive thinking" and "Streaming messages", platform.claude.com). The Claude Code client
(PD-PROVIDER-002) started the external tool with `--output-format stream-json --include-partial-messages` and named no
display. Claude Code's print mode then keeps `omitted`. While the model thinks — minutes at a high effort over a long
context — the stream carried no event the client could yield, the stall watch read the agent as silent, and the run
warned `agent appears stalled` at every repeat, though the model was working.

Reported as [#170](https://github.com/Concrete-Dynamics/Rotaris/issues/170) (Windows 11, 0.1.0rc12, Claude Code 2.1.339): an
orchestrator on `claude-code/claude-opus-5` over about 55k tokens of context took about 5 and 10 minutes for two steps, with
`token_samples` flat and stall warnings from 91 s to 541 s; the same personas on other providers do not stall. Read in the
code at `146adc874`. Nothing in it is particular to Windows.

**What Claude Code offers, as observed on the installed 2.1.337 (black-box: its command line and its behaviour).**
- `--thinking-display summarized|omitted|highlights` names the display for the session. Claude Code's `--help` does not list
  it, and the public CLI reference does not document it. It is publicly reported as the remedy for this exact shape in
  anthropics/claude-code#82896 ("headless force-omits it") and anthropics/claude-agent-sdk-python#831, which shows the flag
  present since at least 2.1.111. On 2.1.337 it is accepted: a bad value is refused naming the three choices, and
  `summarized` with the rest of this client's arguments starts the session. A tool without the flag refuses it with
  `error: unknown option '--thinking-display'` and exit code 1, before it says anything.
- The setting `showThinkingSummaries` is publicly documented (code.claude.com, settings reference) for the interactive
  view. It is **no remedy here**, for two reasons. This client starts the tool with `--setting-sources ''`, so no settings
  file is read. And in print mode the tool keeps `omitted` unless the display is named for the session; the setting's
  value does not count as naming it (read from the 2.1.337 bundle). Before 2026-12-10 this note did not mention the
  setting. The commit that recorded the note says the hidden flag is "the only remedy". For print mode that stands; the
  note now says why the setting is not one.

**A second cause with the same shape.** Claude Code retries a failed API call inside the process (a 429 from a subscription
limit among them) and announces each retry as a `system` line with subtype `api_retry` (public documentation: headless
mode). The client read only `stream_event` and `result` lines, so a backoff inside the tool was minutes of silence too,
with nothing written anywhere. Whether #170's steps were thinking or retries was not established; no stream of the reported
run is available.

## Specs

- `REQ-ORCH-089`, `REQ-MONITOR-117`..`REQ-MONITOR-119`: the warning is false in effect — the model is working — though by
  their letter no model event arrived.
- `REQ-CHAT-163`: the reasoning channel had nothing to show for these steps.

## Relevant files

- `apps/desktop/src/run-host/claude-cli/client.ts` — the launch arguments in `start`; the `exit` and `system` branches of
  `stream`.
- `apps/desktop/src/run-host/claude-cli/claude-cli.test.ts` — the three cases below.

## Outcome

**Repaired 2026-12-10** (issue 170). The client starts the tool with `--thinking-display summarized` (`THINKING_DISPLAY_ARGS`);
the summary streams as `thinking_delta` events, which the client already yields as `reasoning` — a model event and output
for the stall watch, and a thinking row for REQ-CHAT-163. A process that ends before it says anything with stderr refusing
the argument (`refusedThinkingDisplay`) is ended, a warning is logged once, and the step starts again without the
argument, which this client then never sends again: an older tool works as before, with its thinking unseen. Any other
early end is the failure it was. Each `api_retry` line is logged as a warning naming its attempt, status and delay
(`apiRetryLine`); it is not made a model event, since the model is not producing anything, and it is not announced as
OQ-173's provider-limit wait, which only the run can hold. Pinned by `claude-cli.test.ts`: "REQ-ORCH-089 / REQ-CHAT-163: the
tool is asked for summarized thinking …", "a tool that refuses the display argument is started again without it, once …",
and "a retry inside the tool is logged with its status and delay …", each red against `0d821e1aa`. Not measured against a
live model: the Linux agent host's Claude Code sign-in had expired on 2026-12-10, so how often summaries arrive during a
long thinking step on `claude-opus-5` is unmeasured.
