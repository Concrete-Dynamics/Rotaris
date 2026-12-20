[Product directives](../directives.md) › PD-CHAT-020

<a id="pd-chat-020"></a>

### PD-CHAT-020 — Workspace side chat

1. `/btw` opens or restores a side panel. An optional question fills its composer. A separate conversation uses the workspace model without tools, steering, queueing or writing to the main transcript.
2. Collapse keeps the conversation and draft. Pop out moves the same chat into a separate window. Dock or close that window to bring it back. Close side chat clears it.
3. Fork into new session carries the exchange into an editable new session prompt through the existing New session flow. The user sends it. Existing runs continue. The chat is local to the window and withheld from inbound MCP (REQ-MCP-123).

> **Extends:** REQ-CHAT-028

*Requested by the owner in [RQ-20261220-DQ17Z8](../request-records/rq-20261220-dq17z8.md).*

**First execution, 2026-12-20.** An overlay initially kept the Workspace geometry unchanged but hid Send.
The dock now shares the width on wide screens. Loading a fork immediately after New session appeared
sufficient because its promise had resolved. The desktop drive found the scheduled clear still ran
two frames later, so the fork loads after that reset and preserves an existing main draft by refusing
to overwrite it.
