# ADR-0069 — An ACP client drives up to four sessions of the running instance through a stdio bridge and an owner-private endpoint

- **Status:** accepted, 2026-12-16 — the owner approved the stdio-bridge design and the two departures from ADR-0067 that day; the design decisions listed under "What the owner ruled, and what the implementer decided" are the implementer's, open to the owner.
- **Date:** 2026-12-16
- **Origin:** issue #193; [RQ-20261216-S40P20](../../product/request-records/rq-20261216-s40p20.md), classified a
  directive before code: [`PD-MCP-006`](../../product/directives/pd-mcp-006.md#pd-mcp-006).
- **Depends on:** ADR-0002 (process topology), ADR-0017 (the permission policy), ADR-0019 (approvals and the presenter
  capability), ADR-0044 (the IPC contract), ADR-0055 (the instance claim), ADR-0067 (the loopback MCP surface).
- **Requirements:** `REQ-MCP-119`, `REQ-MCP-125`, `REQ-MCP-126`, `REQ-EVENTS-178`, `REQ-STARTUP-002`, `REQ-STARTUP-015`,
  `REQ-STARTUP-161` and `REQ-TOOLS-059`, each narrowed by `PD-MCP-006`; `REQ-EVENTS-081`, `REQ-EVENTS-098`,
  `REQ-SESSION-080`, `REQ-SESSION-083`, `REQ-CONFIG-126`, `REQ-TOOLS-177`, `REQ-GIT-021`, `REQ-MONITOR-251` and
  `REQ-SHELL-150`, which govern unchanged.
- **Plan:** [`../acp-server-plan.md`](../acp-server-plan.md) — the TDD plan this record was built by.

## Context

Issue #193 asks for the other direction of the product's agent story: an external agent host (an editor, a coding agent
CLI, a script) starts the product's sessions, sends prompt turns, watches the tool calls stream back, answers a
permission prompt and collects the result — over the **Agent Client Protocol** (ACP), stdio only, with no network
listener. The worked case is a host with four worktrees on one machine opening one session per worktree.

ADR-0067 opened one inbound surface, MCP over loopback HTTP, and closed three doors this request needs open: it offers
no `stdio` transport (a foreign agent spawning the application would meet its hand-over, `REQ-STARTUP-161`), approvals
are answered at the desktop and never by the caller (point 5, `REQ-MCP-125`), and one external run is active at a time
(point 6, `REQ-MCP-126`). On 2026-12-16 the owner approved, after this design was laid out, exactly two departures:
an **attached ACP client may answer the tool approval prompts of its own sessions within the workspace's existing
rights, and on disconnect the existing policy applies**; and **up to four isolated ACP sessions may be active at once,
in total**. The approved shape: reuse the existing desktop engine through a stdio bridge, no new network service, no
bypass of and no change to the MCP surface's authority.

**The protocol, as measured on 2026-12-16** (sources in the plan, §1). ACP v1 (`protocolVersion` `1`) is the stable
line; v2 is a preview and not frozen. The client spawns the agent and speaks newline-delimited JSON-RPC 2.0 on its
stdin/stdout; the agent writes nothing else to stdout. `initialize` negotiates the version (the agent echoes the
client's version when it supports it, else answers its own latest; it does not error), then `session/new`,
`session/prompt`, `session/cancel` and `session/update` are the baseline, and `session/load`, `session/resume`,
`session/close`, `session/list`, `session/set_mode`, `session/set_config_option`, `session/request_permission` and
`elicitation/create` are stable and capability-gated. The official TypeScript SDK is `@agentclientprotocol/sdk`
(Apache-2.0, no runtime dependencies); 2.15.0 is the newest publish (2026-12-11, schema v1.38.0), and the
repository's seven-day supply-chain window admits 2.13.2 (2026-12-08) as the newest installable version.

Three facts of this codebase fixed the shape. The packaged binary has the `runAsNode` fuse off (`electron-builder.yml`),
so the product cannot run a plain Node child from its own executable. Main's application log writes to standard output
(`app-log.ts`), so no ordinary start may share a process with a protocol stream. And main presents every approval of a
session to a desktop window (the window following it, else the active one, `ownerOfSession`), and the run host's
`PendingApprovals` settles the **first** answer and refuses every later one (ADR-0019) — so a second answerer needs no
new waiting mechanism.

## Decision

**1. The entry is `rotaris --acp`, a pre-bootstrap branch of the one shipped binary.** `main/acp-bridge.ts` is the
second module main imports, after `sentinel.ts`. When `--acp` is on the command line it takes the process: it holds
main's own top level behind a top-level `await` that never resolves, so main's body — the instance claim, the data
directory, the log on stdout, every window — never runs. The process claims no instance (it is neither of
`REQ-STARTUP-161`'s two outcomes, `PD-MCP-006` clause 1), opens no window, points Chromium's profile at a private
temporary directory it removes at exit, and ends when standard input ends. It is the shipped executable, not a second
one (`REQ-STARTUP-002`), and `--acp` is the one argument it adds to the executable's vocabulary (`REQ-STARTUP-015`).

**2. The bridge terminates ACP and holds no authority.** It speaks ACP v1 on stdio — every byte it writes to stdout is
one JSON-RPC message and a newline, its diagnostics go to stderr — and translates to the product's own **link
protocol** (`packages/contracts/src/acp-link.ts`, Zod, versioned by `CONTRACT_SCHEMA_VERSION`). Everything a session
does is decided inside the running instance; a process that speaks the link protocol directly gets exactly what the
bridge gets. The bridge is a translator and a convenience, never a boundary.

**3. The binding is local and authenticated; there is no network listener.** The running instance serves the link on
an **owner-private local endpoint**: a Unix domain socket in a directory only the user can enter (`XDG_RUNTIME_DIR`,
else a `0700` temporary directory), or a Windows named pipe — the same address rules as the instance hand-over
(`@rotaris/platform` `instance.ts`), never a TCP or HTTP port. Switching ACP on mints a **per-exposure token** (32 random
bytes) and writes an **endpoint record**, `<data>/acp/endpoint.json`, holding the address and the token and protected
owner-only by the product's one protection adapter (`0600` on POSIX, the owner-only ACL on Windows, both read back).
The bridge reads that record and presents the token in its first frame; the endpoint compares it in constant time,
allows five seconds for it, and closes a connection whose first frame is anything else. Switching off or quitting
deletes the record and revokes the token. The token is never logged and never written into a session record. Reading
an owner-only file is what proves the caller is the user; the token binds the connection to the exposure in force.

**4. Off by default, switched on by the user, and the switch persists.** A preference, `acp/enabled` (default `false`,
owner main), shown in Settings › Tools, under the inbound surface's switch. Unlike ADR-0067's switch it persists across launches:
issue #193 asks for a configuration switch, a host that spawns `rotaris --acp` per worktree must not depend on a click
after every launch, and the endpoint is neither reachable from another machine nor from a browser. Nothing turns it on
by itself.

**5. The endpoint lives in a `utilityProcess` of its own; the authority stays in main and the run host.** The endpoint
process (`apps/desktop/src/acp-endpoint/`) is forked from the one shipped binary when ACP is switched on, as the inbound
listener is (ADR-0067 point 7, whose reasons hold here unchanged): it holds the socket and the token, splits and bounds
frames, parses and validates every frame, and relays only validated envelopes to main. It holds no session lock, no
store and no session. Main's coordinator (`main/acp-sessions.ts`) holds the four-session cap, which connection holds
which session, and every act: a first prompt goes through `startSessionRun` (`session-start.ts`), the coordinator the
desktop composer and the MCP surface share, so the workspace fence, the run-host admission and the forced isolation of
`REQ-MONITOR-251` are the desktop's; a later prompt is the desktop's `session.prompt`; a cancel is the desktop's Stop.
The run host keeps every lock and the only right to write a session (`REQ-EVENTS-098`, `REQ-SESSION-083`). This adds one
more process kind to ADR-0002, as ADR-0067 did (its decision counts each as an entry beside the four; the process view
counts seven kinds with main and the renderers).

**6. A session's directory is one the user already opened.** `session/new` and `session/load|resume` name a `cwd`. It
must be the root of a workspace open in a desktop window, or an existing worktree of such a workspace's repository,
which `REQ-GIT-021`'s attach check confirms; anything else is refused. A session of the root itself is placed in an
isolated worktree whenever another run shares that tree (`REQ-MONITOR-251`, `PD-GIT-001`). The client reaches the
directories the user opened and the trees of their repositories, no others.

**7. Four sessions at most, refused rather than queued, released only on proof.** An ACP session takes a slot when it
is created or attached and holds it while its connection holds it **or** its run has not been proved ended. A fifth
request is refused with a stated reason and never queued. A slot is freed only by a positive proof — the run's terminal
result or status, the run host's exit — never by an observation (the lesson `inbound-runs.ts` records in ten rounds).
The session's open **turn** is the one thing that follows a run the surface launched. A launch whose answer proves
nothing (no reply within the bound, or an answer that does not say whether a run was born) answers the client's prompt
with that and keeps its turn open, detached, until a proof closes it: the run's result, the launch's late definite
refusal, or — once the launch itself has answered — the run host's word that the session has no run (`session.resume`
answers `resumed` with no result and no park seen since, or `no-session`), asked when the launch answers and again at
each prompt, close, disconnect and request that meets the cap. The session takes no other prompt meanwhile, so no result
is read as another launch's, and a cancel asked for during such a launch is sent the moment its run shows. Two limits are
known and accepted: a launch whose answer never arrives (the run host stays silent, or the link evicts its late-reply
hook, `ProcessLink` keeping 32) holds its slot until the run host exits; and "after the launch was sent" is main's
reading, so a DESKTOP run of the same session whose end is still in flight when the host takes the request is not told
apart from this launch's, for no reply or result names its run.

**8. Own sessions only.** A connection addresses only the sessions it holds. `session/load` and `session/resume` reach
only sessions the ACP surface created in this application's lifetime and no live connection holds; a desktop session,
an MCP-surface session and another connection's session are refused alike, with the same answer as an unknown id. The
session's events reach only the connection that holds it.

**9. Approvals: the desktop presents as before; the attached client may answer first.** The approval of an ACP session
is queued on a desktop window exactly as today. The connection that holds the session **also** receives it as
`session/request_permission`, with the three answers the desktop dialog offers and nothing else: `once` (`allow_once`),
`session` (`allow_always`, named "Allow for this session" — ADR-0017's in-memory session grant, never written to a
file) and `deny` (`reject_once`). The answer travels as the desktop's own `answerApproval`; `PendingApprovals` settles the
first answer and refuses the rest, `approval.close` withdraws the desktop dialog, and the bridge withdraws a client
request the desktop answered with `$/cancel_request`. A client's answer is accepted only for a pending approval of a
session that connection holds. On disconnect the forwarded copies are dropped and the existing policy governs: the
desktop dialog, `REQ-CONFIG-126`'s timeout and `REQ-TOOLS-177`'s teardown, unchanged. An unattended run's headless denial
(ADR-0019) is unchanged too: a client is not a presenter. No approval is shortened, skipped or approved because a client
is attached.

**10. Questions stay the desktop's until OQ-562 is ruled.** The owner's ruling reaches tool approvals; a run's questions
(`ask_questions`) are `REQ-MCP-125`'s other half, and whether the client may answer them is
[OQ-562](../../archive/architecture/open-questions/72-spikes-and-later-questions-39.md#oq-562). Until it is ruled, a held session's question is
presented at the desktop as before, its client is told the run waits for an answer there, and a client's answer is
refused. The client path is built and tested, switched off in main: a question as `elicitation/create` in form mode for a
client that advertised `elicitation.form`, one enum or string field per step; an accepted form the desktop's
`answerQuestion`, a declined one `cancelQuestions`; first settle wins.

**Revision, 2026-12-20 (PD-MCP-006 revision 2).** The owner settled point 10 in favour of forms. Main checks
the holder’s negotiated capability on delivery and response. For point 1 a source build now also emits a Node
bridge sharing the same link. A private virtual display keeps the host’s existing presenter and lifetime on Linux.
Point 12 gains a launch-time rules file for per-turn instructions and the ACP mode config option.

**11. Turns, streaming and cancellation.** The rows the run host already publishes are the stream: an `agent` row's
growth becomes `agent_message_chunk` deltas, `thinking` becomes `agent_thought_chunk`, a `tool` row becomes
`tool_call` then `tool_call_update` (`running` → `in_progress`, `ok` → `completed`, `failed`/`blocked` → `failed`), with
the tool name, its raw input and its output; a `diff` row becomes diff content on its call. A prompt is answered when
the run's end is proved: `end_turn` for a completed run, `max_turn_requests` for the message, iteration or time limit or a
repetition the run stopped on,
`cancelled` after `session/cancel`, a JSON-RPC error carrying the reason for a failed run. `session/cancel` is the
desktop's Stop; the session stays and takes the next prompt, which continues it (`PD-ORCH-005`). A park that waits for a
person (the plan gate, the message-limit pause) keeps the prompt open and says so as a message.

**12. Model, permission mode and instructions are chosen within the workspace's configuration.** The session's model is
a `configOptions` select over the workspace's configured model keys; the permission mode is an ACP mode over the
presets **no more permissive** than the workspace's configured one (`PRESET_RANK`, ADR-0017's own ordering); both are
applied by the run host at the start of the session's next run (a run in flight keeps what it started with), read again
against the workspace at every run so a lowered ceiling is never exceeded, and never written to configuration. The
choice is kept as the client made it and held under each run's ceiling, so a ceiling lowered and raised again gives the
choice back and never more; when the workspace cannot be read, the chosen mode is still sent, and the engine installs no
mode more permissive than the one the run would start in (`chosenWithin`, `sessions.ts`). A chosen
mode is a mode change, audited as one (`REQ-TOOLS-076`, `REQ-TOOLS-082`). A relaunch the DESKTOP makes — a plan approved
at its gate, a run continued past the message limit — is the desktop's act and takes the configured mode and model. The client's
`systemPrompt` (append mode, text) becomes the session goal (`PD-ORCH-023`), the product's one per-session instruction.
The client's `mcpServers` are not connected: the session uses the servers the workspace configured.

**13. Every act is auditable.** Main logs each connection, session start, attach, prompt, cancel, close, approval answer
and refusal with the client's self-declared name and version, never the token. The session's timeline gets a `notice`
whose actor is `acp`, naming the client, for its start, its load or resume, a prompt that carries a choice of point 12,
and each approval its client answered — the vocabulary the product already writes, no new event type. The client's name is what the
client says it is, and is recorded as that.

**14. Errors, versions and bounds.** The bridge supports protocol version `1`, echoes it, and answers `1` to any other
request, newer or older, as the v1 negotiation requires; the client decides. *Corrected 2026-12-16 on review: this read
"and refuses an older one with `-32602` naming `1`". The reason is falsified by the source this ADR cites: v1's
initialization page says "If the Agent supports the requested version, it MUST respond with the same version. Otherwise,
the Agent MUST respond with the latest version it supports", one rule for older and newer, with the client to close the
connection if it cannot speak the answer.* A request before `initialize` is
`-32600`, an unknown method `-32601`, bad parameters `-32602`, an unknown or foreign session `-32002` (resource not
found), a failed run `-32603` with its reason. The product's own refusals take codes outside the ranges JSON-RPC and ACP
reserve, each with its words: `-31001` four sessions are active, `-31002` the product refused the act, `-31003` the
instance is unreachable or ACP is off, `-31004` a turn is already open. A message is bounded at 4 MiB on stdin and on the link; a longer stdin line is answered with `-32600` and
discarded, a longer link frame ends the connection. An unknown notification is ignored.

## What the owner ruled, and what the implementer decided

The owner ruled on 2026-12-16, after the design was laid out: an attached ACP client may answer tool approval prompts
within existing workspace rights, with the existing policy on disconnect (point 9); up to four concurrently active
isolated ACP sessions in total (point 7); the existing desktop engine reused through a stdio bridge, no new network
service, no bypass of and no change to the MCP surface's authority (points 1 to 6). The rest is the implementer's, inside
the scope issue #193 asked for: the persisted switch (point 4), the model and mode choice and their ceiling, and
instructions as the session goal (point 12), questions kept at the desktop pending OQ-562 (point 10), the audit's shape
(point 13), the error codes and bounds (point 14).

## Alternatives considered and rejected

**A TCP or HTTP listener for ACP** — rejected by the owner's approval and by ADR-0067's own reasoning; a port is
reachable by every local process and a browser, a private socket is not.

**The bridge as a plain Node child** (`ELECTRON_RUN_AS_NODE`) — impossible: the fuse is off in the packaged build, and
turning it on would hand every local process a Node interpreter signed as the product.

**The endpoint in main** — smaller, but it puts the parsing of untrusted frames on the process that holds the 100 ms
interface budget, the reason ADR-0067 point 7 kept its listener out of main.

**Answering approvals only at the client while one is attached** — rejected: it would remove the desktop from a run it
still governs, and a client that vanishes mid-prompt would leave the wait answerable by nobody.

**The SDK at runtime** — the protocol subset is small and its framing must be bounded and its errors exact; a runtime
dependency would add a release input for little. The SDK is a development dependency instead: the conformance tests
validate every message the bridge writes against its schema, and the proof drives the built application with its
client.

## Consequences

The exclusion of `REQ-EVENTS-178` is narrowed a second time, to this surface. The attack surface grows by one local
endpoint, off until switched on, owner-private, token-bound, with four sessions at most and nothing beyond what a run
of the user's own may do. Each `rotaris --acp` process is a full Electron browser process without a window; a host
that opens four sessions over one connection pays for one. The Windows portable cannot be the bridge (its launcher
exits); the installed `Rotaris.exe --acp` is expected to be, and is unmeasured. Nothing on the MCP surface changes: its slot, its tools and its
desktop-only approvals stand.

## First execution, 2026-12-16

Built on `feat/acp-server-193` as decided. [`pnpm acp-proof`](../../proofs/acp-proof.md) drove the built application with
the official ACP client through six `rotaris --acp` bridges against the scripted dialect, on Linux under Xvfb: 23 of 23
checks passed. Three things the build taught, none a departure from the decision. **A turn ends on its run's own
`run.result`, never on a snapshot's ended status** (point 11 as written): the terminal write publishes the status first, and
reading it as the end would let the previous run's late result end the next turn; the one exception is a park the desktop
cancels without relaunching, which has no result in flight. **The first answer of an approval needs no new mechanism**
(point 9 as written): `PendingApprovals` settles the first and refuses the rest, measured with the dialog's own button after
the client went. **An unconfirmed launch keeps its turn, not a session-wide mark** (point 7 as written): the first build
closed the turn and held the slot in a flag, and three review rounds found the next prompt reading the earlier run's
result as its own, or a late refusal lost during a retry; the turn now stays open, detached, until its proof. Not measured: Windows, a packaged binary, a real model, an elicitation. The development host refuses
Electron's namespace sandbox, so these runs launched with Chromium's sandbox DISABLED and are diagnostics only
([the note](../../defects/a-proof-host-that-refuses-electrons-namespace-sandbox-passes-preflight.md)); the proof keeps the
sandbox, and its measurement of record is CI's sandboxed Linux runner.

## Revisit if

- the owner rules OQ-562, or changes the cap, the persistence of the switch, or who may answer;
- ACP v2 leaves preview and a client needs it;
- the product gains a per-session model or permission store, which would replace point 12's carriage;
- a measurement contradicts the 100 ms budget, stdout's purity on a platform, or the endpoint's privacy.
