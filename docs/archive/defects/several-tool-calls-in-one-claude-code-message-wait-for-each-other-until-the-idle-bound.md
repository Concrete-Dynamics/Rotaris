## Several tool calls in one Claude Code message wait for each other until the idle bound

A `claude-code` model that asks for two or more tools in one message hangs its run. Claude Code sends the calls of one message to
a tool server one after another, the next once the one before it is answered, unless the server declares the tool read-only
(`readOnlyHint`). `ClaudeCliModelClient.stream` (`apps/desktop/src/run-host/claude-cli/client.ts`) ended a step only when every
call of the message stood at the bridge, and answered the first only with the next step. The first call waited for the step's
end, the step for the second call, and the second for the first one's answer, until the step's own idle bound failed it.

Measured 2026-12-23 with Claude Code 2.1.356 on Linux, three `read_file` calls in one message: the first request reached the
bridge while the message was still streaming, no other came in the 25 s after `message_stop`, and the step failed with "no
stream activity".

## Specs

- `PD-PROVIDER-002` clause 3: the bridge "hands each call to the run loop and answers it with the loop's result".
- ADR-0026's fourth execution: the client is a `ModelClient`, whose step is one assistant message with all its calls.

## Relevant files

- `apps/desktop/src/run-host/claude-cli/client.ts` — `ClaudeCliModelClient.stream` and its `Session`.
- `apps/desktop/src/run-host/claude-cli/tool-bridge.ts` — the bridge, which never ordered or held a call and is unchanged.
- `apps/desktop/src/run-host/claude-cli/claude-cli.test.ts` — "several tool calls in one message, sent one after another".

## Outcome

**Repaired 2026-12-23.** The step ends on the calls the message names, with the arguments Claude Code itself read from it (its
`assistant` lines, which come before `message_stop`), so the run loop has them all, in the message's order, whichever have
reached the bridge. Nothing is answered before the loop has decided on it: the next step gives each waiting call its own result
and keeps the results of calls still to come, each handed over as its call arrives. A turn that ends or is aborted drops them,
and a late call is answered as a failure. A message that did not end to use tools (cut short at its length) is taken only once
Claude Code sends one of its calls, and never the call it was cut off in. No tool is declared read-only for this: the hint would be untrue of a tool that writes, and
would let Claude Code run such calls side by side.

Run for real on the same three calls after the repair: all three in one step, answered in turn within 12 ms, and the turn
finished on the same process with the three contents.

Found in review of the repair the same day, before it landed: taking calls from the message took calls Claude Code refuses itself.
A tool named without the bridge's prefix (`write_file` for `mcp__rotaris__write_file`) was run while the model was told "No such
tool available", and run again when it corrected itself; so was a call whose arguments were cut off or no JSON. Only calls to
the bridge's tools count now, without those two; a cut call Claude Code sends all the same is answered as a failure. Shown with
Claude Code 2.1.356 against a scripted endpoint, both ways ("a call Claude Code refuses itself", the same test file).
