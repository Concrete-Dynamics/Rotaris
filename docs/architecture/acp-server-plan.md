# The ACP server mode — the plan it was built by (issue #193)

The test-first plan behind [ADR-0069](adr/0069-the-acp-stdio-bridge-to-the-running-instance.md) and
[`PD-MCP-006`](../product/directives/pd-mcp-006.md#pd-mcp-006), written 2026-12-16 before the first line of code, on the
branch `feat/acp-server-193`. Each task names its files, the failing test written first, the command that runs it and
what green means. A task's code is written only after its test has been seen to fail.

## 1. The evidence the plan stands on

**The protocol (read 2026-12-16).** ACP v1, `protocolVersion` `1`, is the stable line; v2 is a preview, not frozen
(<https://agentclientprotocol.com/announcements/acp-v2-preview.md>). Sources, each read on that day:

| Fact | Source |
|---|---|
| version negotiation: echo a supported version, else answer the agent's latest; no error in v1 | <https://agentclientprotocol.com/protocol/v1/initialization.md> |
| stdio framing: UTF-8, `\n`-delimited, no embedded newline, nothing but ACP on stdout, logs on stderr, no size limit stated | <https://agentclientprotocol.com/protocol/v1/transports.md> |
| `session/new`, `session/load` (replays history, then answers), `session/resume` (no replay), `session/close`, `session/list`, capability-gated | <https://agentclientprotocol.com/protocol/v1/session-setup.md>, <https://agentclientprotocol.com/protocol/v1/schema.md> |
| `session/prompt` → `{stopReason}`: `end_turn`, `max_tokens`, `max_turn_requests`, `refusal`, `cancelled` | <https://agentclientprotocol.com/protocol/v1/prompt-turn.md> |
| `session/cancel`: answer the open prompt `cancelled`; the client answers its open permission requests `cancelled`; `$/cancel_request` | <https://agentclientprotocol.com/protocol/v1/cancellation.md> |
| tool calls: `tool_call`, `tool_call_update`; statuses `pending`, `in_progress`, `completed`, `failed`; kinds | <https://agentclientprotocol.com/protocol/v1/tool-calls.md> |
| `session/request_permission`: options `allow_once`, `allow_always`, `reject_once`, `reject_always`; outcome `selected` / `cancelled` | the same page |
| error codes `-32700`, `-32600`, `-32601`, `-32602`, `-32603`, `-32800`, `-32000`, `-32002` | <https://agentclientprotocol.com/protocol/v1/error.md> |
| elicitation stable since 2026-07-24: `elicitation/create`, form and url modes, client capability `elicitation.form` | <https://agentclientprotocol.com/protocol/v1/elicitation.md> |
| models are a config option (`category: model`); `session/set_model` was removed | <https://agentclientprotocol.com/protocol/v1/session-config-options.md> |
| `_meta` and `_`-prefixed extension methods; an unknown notification is ignored | <https://agentclientprotocol.com/protocol/v1/extensibility.md> |

**The SDK (read from the registry and the published tarball, 2026-12-16).** `@agentclientprotocol/sdk`, Apache-2.0, no
runtime dependencies, peer `zod` (required) and `@modelcontextprotocol/server` (optional). Newest publish 2.15.0
(2026-12-11T17:55Z, schema v1.38.0); 2.14.0 (2026-12-10), 2.13.2 (2026-12-08T11:12Z). Since 2.0.0 the client and
agent are the `client()`/`agent()` apps (`AgentSideConnection`/`ClientSideConnection` were removed). The repository's
`minimumReleaseAge` is seven days (`pnpm-workspace.yaml`), so **2.13.2 is the newest version this repository can
install today**, and it is pinned exactly, as a development dependency only (ADR-0069, "The SDK at runtime").

**The product (read from this tree, 2026-12-16).** The packaged binary's `runAsNode` fuse is off; main's log is on
stdout; the run host publishes whole rows on a 50 ms growth tick, never token deltas; an approval is presented to the
session's follower window else the active one, and `PendingApprovals` settles the first answer; `session.control`
`cancel` is the desktop Stop and leaves the session `paused`/`user_cancelled`, ready for the next `session.prompt`;
`session.attach` republishes the resident rows, events first, then its reply, on one ordered port.

## 2. Ground rules for every task

- Test first, watched failing (`pnpm vitest run <file>`), then the code, then green.
- Every new module cites `PD-MCP-006` (and the `REQ` it serves); every new message is a Zod schema in `contracts`.
- No `electron` import outside `apps/desktop/src/{main,acp-endpoint}`; no bare timers (`rotaris/no-bare-timers`).
- Commit at each green task group on the branch; `pnpm check` before each commit that touches code.

## 3. Tasks

### T1 — the wire: `packages/contracts/src/acp.ts`, `acp-link.ts`

Constants: `ACP_PROTOCOL_VERSION = 1`, `ACP_MAX_MESSAGE_BYTES = 4 MiB`, `ACP_MAX_SESSIONS = 4`,
`ACP_ERROR` (the eight codes). Schemas for the requests the bridge reads (`initialize`, `session/new|load|resume|close|list`,
`session/prompt`, `session/cancel`, `session/set_mode`, `session/set_config_option`) and the client's answers to
`session/request_permission` and `elicitation/create`. The link: `AcpLinkHelloSchema`, the welcome/refusal, one
request union (`session.new`, `session.attach`, `session.prompt`, `session.cancel`, `session.close`, `session.list`,
`session.setMode`, `session.setModel`, `permission.answer`, `question.answer`, `question.cancel`), its replies, and
the events (`transcript`, `state`, `permission.request`, `permission.withdrawn`, `turn.ended`, `session.lost`); the
endpoint⇄main envelopes.
- **Test first** `acp.test.ts`, `acp-link.test.ts`: each schema accepts the v1 example shapes and refuses a missing
  `protocolVersion`, a relative `cwd`, an unknown link kind, a hello without a token.
- **Green:** `pnpm vitest run packages/contracts/src/acp`.

### T2 — bounded framing: `packages/kernel/src/line-framer.ts`

`createLineFramer({ maxBytes, onLine, onOversize })`: splits a byte stream on `\n` (a trailing `\r` dropped), carries a
line across chunks, decodes UTF-8 only per complete line, and reports a line longer than `maxBytes` once, discarding it
up to its newline without buffering it.
- **Test first:** split across chunks, a multi-byte character split across chunks, CRLF, an empty line skipped, an
  oversize line reported and the next line still delivered, memory bounded (no buffer past `maxBytes + 1`).

### T3 — the endpoint record and the private address: `packages/platform/src/acp-endpoint.ts`

`acpEndpointAddress(dirs, pid, nonce)` reusing `instance.ts`'s socket-directory rules; `writeAcpEndpointRecord`
(owner-only through `createProtector`, staged and renamed), `readAcpEndpointRecord`, `removeAcpEndpointRecord`,
`tokensEqual` (constant time).
- **Test first:** the record round-trips; it is `0600` on POSIX; a malformed or foreign-version record reads as
  absent; `tokensEqual` refuses unequal lengths; the address is never a TCP address.

### T4 — the translation: `apps/desktop/src/main/acp/translate.ts` (pure)

`RowTracker` per session: rows → `session/update` payloads (agent text deltas from the growth of one row, thoughts,
`tool_call` on first sight, `tool_call_update` on status change, diff content), `stopReasonFor(result)`,
`permissionRequestFor(payload)`, `elicitationFor(prompt)` and `answerFor(...)`.
- **Test first:** a row that grows 3 times yields 3 deltas whose concatenation is the final body; a body rewritten (not
  a prefix) yields the rest after a reset notice-free replacement; a tool row running → ok yields one `tool_call` and one
  `completed` update with `rawInput` parsed and `rawOutput` the output; blocked → `failed`; the stop-reason table;
  approval options are exactly once / session / deny.

### T5 — the bridge's protocol engine: `apps/desktop/src/main/acp/bridge-protocol.ts` (pure over ports)

JSON-RPC dispatch over a `send(line)` port and a `link` port. `initialize` (version rule, capabilities:
`loadSession`, `sessionCapabilities {resume, close, list, systemPrompt}`, `promptCapabilities` text only,
`mcpCapabilities` none), a request before it `-32600`, unknown method `-32601`, bad params `-32602`, unknown session
`-32002`; prompt bookkeeping (one open prompt per session); `session/cancel`; the outbound permission and elicitation
requests and their withdrawal by `$/cancel_request`.
- **Test first** with the official SDK client (`client()` over in-memory streams) **and** raw lines: every case above,
  version 0 refused naming 1 (*corrected on review: answered 1, as v1's negotiation requires; ADR-0069 point 14*), version 7 answered 1, a second prompt while one is open refused, a cancel answering the
  open prompt `cancelled` once the link reports the turn's end.

### T6 — the pre-bootstrap branch: `apps/desktop/src/main/acp-bridge.ts`

`acpModeRequested(argv, defaultApp)`; the runtime: read the endpoint record, connect, hello, pipe stdin through the
framer into the engine, write stdout through one serializing writer, Chromium's profile in a private temporary
directory, `app.exit` on stdin's end.
- **Test first:** `acpModeRequested` for packaged and development argv, with `--no-sandbox` before it; a source test
  that `index.ts` imports `./acp-bridge.js` second, after `./sentinel.js`.

### T7 — the endpoint process: `apps/desktop/src/acp-endpoint/{index,server}.ts`

`createAcpEndpointServer({ listen, token, onFrame, onOpen, onClose })` over `node:net`: hello within 5 s or close,
constant-time token, frames bounded, a frame that fails its schema closes the connection, a connection id per socket.
- **Test first** on a real socket in a temporary directory: wrong token closed; no hello closed; oversize frame closed;
  two connections get distinct ids; unbind closes every connection.

### T8 — the coordinator: `apps/desktop/src/main/acp-sessions.ts`

`AcpSessions` over injected ports (run host, `startSessionRun`, open workspaces, worktree check, timeline, log, send):
the cwd rule, the four slots and the fifth refusal, ownership, first prompt through `startSessionRun` with the reserved
id, later prompts through `session.prompt` (resume first when `not-live`), cancel as `session.control cancel`, close,
attach with replay through `session.attach`, the approval forward and the answer as `answerApproval`, the question
forward, the turn's end on proof only, disconnect.
- **Test first:** four sessions in four worktrees; the fifth refused and never queued; connection B cannot prompt,
  cancel, answer or attach A's session; disconnect with a run in flight keeps the slot until `run.result`; an approval
  answered by the client wins and the desktop's later answer is refused, and the reverse; a stale approval answer is
  refused; resume after disconnect by a new connection; a desktop session refused as unknown; audit lines carry the
  client name and never the token.

### T9 — the run host's start fields (model and permission mode)

`session.start` and `session.prompt` gain optional `entryModel` and `permissionMode`; the run host applies the mode as
the run's session override before its agents are built and the model as the run's entry model before its first turn,
refusing an unknown model key. Main admits only a mode no more permissive than the workspace's (`PRESET_RANK`).
- **Test first** in `packages/engine`: a run started with `permissionMode: 'restricted'` builds its tools with that
  override; one started with an `entryModel` makes its first model call on that model; an unknown key refuses the start.

### T10 — wiring, switch and ledger

`index.ts`: fork the endpoint on `acp/enabled`, write and remove the record, the event tap for held sessions, the
approval tap, quit; `acp.status` command; `acp/enabled` preference; `inbound-ledger.ts` rows (`acp` withheld from the
MCP surface: the switch is the user's). **Test first:** a wiring source test as `inbound-wiring.test.ts` does; the
ledger test.

### T11 — the switch in Settings › MCP

`AcpSurfaceCard` beside the inbound surface card: a switch, the state (off / on, sessions *n* of 4), the invocation.
Built from `ui/src/design-system/` controls only. **Test first:** the card's render test.

### T12 — the proof: `apps/desktop/scripts/acp-proof.mjs`

The built application on a scratch profile with the scripted dialect; four worktrees of one repository; the official
SDK client spawning `electron out/main/index.js --acp` through `spawnBounded`. Scenarios: stdout carries only JSON-RPC;
initialize and the version rule; four sessions, the fifth refused; streamed agent text and a tool call; an approval
answered by the client; cross-session refusal; cancel then a second prompt; disconnect mid-approval falls back to the
desktop; load replays the history. Registered in `tools/proof-registry/registry.mjs`, mapped in
`tools/verify-plan/map.mjs`, recorded in `docs/proofs/acp-proof.md`.

### T13 — documents and views

`docs/acp.md` (what a client can reach, the handshake, the version, the worked four-worktree example), the module map,
the process view (seventh process), state ownership, the approval sequence, the reconciliation log and date.

### T14 — the gates and the review loop

`pnpm check`; `pnpm verify:plan --strict` with every unmapped path resolved in the map; `pnpm proofs:run` for the
plan's suites that run unattended here; an independent review of the diff, its findings repaired and reviewed again,
at most three rounds.
