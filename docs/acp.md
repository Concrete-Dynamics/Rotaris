# ACP server mode — driving Rotaris sessions from an agent host

Rotaris can be driven by an **ACP client**: an editor, a coding agent CLI or a script that speaks the
[Agent Client Protocol](https://agentclientprotocol.com) to the agents it spawns. The client starts `rotaris --acp`,
talks ACP on that process's standard streams, and the process carries every request to the Rotaris that is already
running on the desktop. Decided by [`PD-MCP-006`](product/directives/pd-mcp-006.md#pd-mcp-006) and
[ADR-0069](architecture/adr/0069-the-acp-stdio-bridge-to-the-running-instance.md); issue #193.

## Switch it on

Settings › MCP servers › **Agent Client Protocol (ACP)**. The switch is off in every build, and Rotaris remembers it until
you turn it off. While it is on, the card shows how many hosts are connected and how many of the four sessions are active.

Rotaris must be running, with the project open in a window. `rotaris --acp` never starts a window of its own: with
Rotaris not running, or ACP off, the client's `initialize` is answered with an error that says so.

## Headless Linux host and Node bridge

Use a source checkout with Node 24, pnpm and the normal desktop dependencies. The host needs Xvfb and
xauth on Linux. Build once from the repository root.

```sh
pnpm install
node node_modules/electron/install.js
pnpm code-intel:bundle
pnpm build
```

Open the workspace interactively once under the account that will run the host. Finish setup, configure
a model, review the permission preset, enable ACP and quit Rotaris. Then start **one host** under that
same account, with the same home and XDG directories. Leave it running while clients connect.

```sh
apps/desktop/scripts/acp-host.sh /work/app
```

The host runs the normal Electron app on a private virtual X display. It keeps the usual instance lock
and permission dialogs. Starting it while Rotaris is already running can hand the workspace to that
instance. If you already have the project open on your desktop, skip the host command.

For each client, launch the **Node bridge** below from the same user profile. It needs no display. Keep the
build directory intact for its shared modules. The installed binary still uses `rotaris --acp`.

```sh
node /opt/Rotaris/apps/desktop/out/main/acp-headless.js --rules-file /etc/rotaris/review.md
```

The optional file contains plain language instructions, for example “Review only the changed files.
Report test results before suggesting a patch.” Use an absolute path to a trusted regular UTF-8 file
outside the workspace. An invalid, empty or oversized file (over 64 KiB) stops startup. The bridge reads
it once and prepends it to **each** user prompt, including after load or resume. Restart the bridge to
change it. Rules are visible to the model and in history, so omit secrets. They guide the model. Enforce
access limits with workspace permissions, the sandbox and a stricter session mode.

### OpenClaw and acpx

Add an [acpx custom agent](https://github.com/openclaw/acpx/blob/main/docs/custom-agents.md) to
`~/.acpx/config.json` on the machine running the client. Merge it with any agents already configured.
Replace both paths and ensure the client can find Node 24.

```json
{
  "agents": {
    "rotaris": {
      "argv": ["node", "/opt/Rotaris/apps/desktop/out/main/acp-headless.js", "--rules-file", "/etc/rotaris/review.md"]
    }
  }
}
```

From the open project root, try `acpx rotaris exec "Summarize this project"`. For
[OpenClaw’s acpx backend](https://docs.openclaw.ai/tools/acp-agents-setup), allow `rotaris` in
`acp.allowedAgents` and select it as the ACP agent ID, for example `/acp spawn rotaris --cwd /work/app`.
Use the backend's normal permission policy. In a headless deployment choose a finite approval timeout
and a client-side turn deadline. A client without form support can leave a question waiting on the
virtual display. Cancel the turn if nobody can answer. Other frameworks can use the same executable
and argument vector with newline-delimited ACP v1 on stdin and stdout.

## What a client can reach, and what it cannot

| A client can | A client cannot |
|---|---|
| open a session in the **root of a project open in Rotaris**, or in an **existing Git worktree** of such a project | work in any other directory; name `additionalDirectories` |
| hold **four sessions at most**, counted across every client; a fifth is refused at once, never queued | reach a session another client holds, a session started at the desktop, or one the MCP surface started |
| send prompts (text, and resource links as references), watch the agent's text, reasoning and tool calls stream back | send images or audio; ask Rotaris to use the client's file system, terminal or MCP servers |
| answer the **approvals of its own sessions** with exactly the desktop's three answers — allow once, allow for this session, deny | write a permission rule or change a setting; approvals still appear at the desktop too |
| answer or decline questions in its own session if it advertised `clientCapabilities.elicitation.form: {}` | answer without form support or replace an answer already taken at the desktop |
| name, at `session/new`, the [**run profile**](#run-profiles) a session starts on, or Standard; read which one a session holds | change a session's profile afterwards; create, edit or delete a profile |
| choose, per session, a **model the project configures** and a **permission mode no more permissive** than the project's | choose a model the project does not configure, or a more permissive mode; start a provider; read a credential |
| give a session instructions (`systemPrompt`, append mode), which Rotaris holds as the session's goal | override the agent's own instructions |
| cancel a turn (the desktop's Stop), close, list, load or resume the sessions ACP created | delete a session |

A session's run is an ordinary run: the same permission gate, sandbox, workspace fence and forced isolation
(`REQ-MONITOR-251`: a session in the project root while another run shares it is placed in a worktree of its own), and the
same history. It appears in the desktop's session list, where you can watch, stop, answer or continue it. When the client
goes away, its runs go on under the desktop's own policy: its approvals wait for you at the desktop, the configured
approval timeout applies, and nothing is approved because a client left.

## How the connection is made

```
ACP client ──stdio──▶ rotaris --acp (the bridge)
                          │ reads <data>/acp/endpoint.json (owner-only)
                          ▼
                 owner-private socket or named pipe ──▶ the ACP endpoint (a utility process of the running Rotaris)
                                                                   │ validated requests only
                                                                   ▼
                                                    main: the four sessions, ownership, the desktop's start/prompt/stop
```

Switching ACP on writes `<data>/acp/endpoint.json` (`<data>` is `~/.local/share/rotaris` on Linux,
`%LOCALAPPDATA%\rotaris\data` on Windows), readable by your user alone, holding the address of a private socket or pipe
and a fresh token. The bridge presents that token first; switching ACP off deletes the file and forgets the token. No TCP
or HTTP port is opened, and no token is ever logged.

Rotaris logs every connection and act with the client's self-declared name, and writes a session's start, a load or
resume, and each approval its client answered to that session's timeline as a notice whose actor is `acp`.

## The protocol

**Version.** ACP protocol version **1**. A client asking for version 1 gets 1; a client asking for a newer one is answered
1, as the v1 negotiation requires, and so is a client asking for an older one: ACP v1 has the agent answer its latest
version whenever it does not support the one asked for, and the client closes the connection if it cannot speak it. A
`protocolVersion` that is not an integer is `-32602`.

**Capabilities** answered at `initialize`: `loadSession: true`; `sessionCapabilities`: `list`, `resume`, `close`,
`systemPrompt` (append); `promptCapabilities`: text only; `mcpCapabilities`: none; no `authMethods`. The `agentInfo` is
`{ name: "rotaris", title: "Rotaris", version: <the product's version> }`.

| Method | What Rotaris does |
|---|---|
| `initialize` | negotiates the version, connects to the running Rotaris |
| `session/new` | holds a slot for a session in `cwd`; returns its id, its modes (presets no more permissive than the project's) and config options for `mode` and configured `model` choices, and its [run profile](#run-profiles) |
| `session/prompt` | the first prompt starts the session's first run; a later one continues the session. Answered when the run ends: `end_turn`, `max_turn_requests` (an iteration, message or time limit, or a repetition the run stopped on), `cancelled`, or an error carrying the reason. A prompt whose run Rotaris could not confirm is answered `-31003` (`cancelled`, if the client had cancelled it); the session then takes no other prompt (`-31004`) until Rotaris has proved that run ended or never ran, and says so when it has. `session/close` stops such a run when it shows, and frees the session once Rotaris finds none |
| `session/cancel` | the desktop's Stop; the open prompt is answered `cancelled`. A run parked at the desktop (plan gate, message-limit pause) is cancelled through that park's own cancel |
| `session/load` | takes a session ACP created that no client holds, replays its history (the rows the session keeps resident), then answers |
| `session/resume` | the same, without the replay |
| `session/close` | cancels an open turn, then gives the session up; a run still going keeps its slot until it ends |
| `session/list` | the sessions ACP created that no other client holds |
| `session/set_mode`, `session/set_config_option` (`model` or `mode`) | the choice applies to the session's next run, held under the project's settings as read at every run (lowered and raised again, they give the choice back, never more); when the project cannot be read, the mode still goes and the run holds it under the project's; a relaunch the desktop makes (a plan approved at its gate) takes the project's own |
| `session/update` (to the client) | `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `user_message_chunk` (replay), `current_mode_update` |
| `session/request_permission` (to the client) | an approval of the session; the desktop presents it too, and the first answer wins. One the desktop answered first is withdrawn with `$/cancel_request` |
| `elicitation/create` (to the client) | A flat form for a pending question. Accept with the requested fields or decline to dismiss the question. Cancelling the form leaves the desktop to answer. The first answer wins. A desktop answer withdraws the form via `$/cancel_request`. |

### Run profiles

A [named run profile](product/directives/pd-config-020.md#pd-config-020) is a set of run settings kept under Settings › Models. A
client names one in `session/new`, under `_meta.rotaris`:

```json
{ "cwd": "/work/app", "mcpServers": [], "_meta": { "rotaris": { "profileName": "Local" } } }
```

| `profileName` | The session starts on |
|---|---|
| left out | the project's default profile, else your global default, else Standard |
| a name | that profile; upper and lower case count |
| `null` | Standard, whatever the defaults are |

The answer to `session/new`, `session/load` and `session/resume` carries what the session holds and what a new session could ask
for: `_meta.rotaris.profileName` (`null` for Standard) and `_meta.rotaris.availableProfiles`. `session/list` does not state a
profile. The modes and the `model` choices returned are the profile's.

A session keeps its profile for life, also when the profile is renamed or deleted later. To use another one, open another session.
An unknown name is `-31002` with the available names in the message; a value that is neither a name of 1 to 100 characters nor
`null` is `-32602`. A profile that names a model, a sign-in or an MCP server its run could reach and cannot have is `-31002` too, and
the message says what to do in Settings; nothing is started on another model instead.

**Errors.**

| Code | When |
|---|---|
| `-32700` | the line is not JSON |
| `-32600` | not a JSON-RPC message, a request before `initialize`, or a line longer than 4 MiB (discarded) |
| `-32601` | an unknown method (an unknown notification is ignored) |
| `-32602` | bad parameters (a `protocolVersion` that is not an integer among them), a mode more permissive than the project's, a model it does not configure |
| `-32002` | a session this connection does not hold — unknown and someone else's answer alike |
| `-32603` | the run failed; the message says why |
| `-31001` | four ACP sessions are already active |
| `-31002` | Rotaris refused the act and says why (a directory no open project holds, a start the run host refused, an unknown run profile, or one that cannot be used now) |
| `-31003` | Rotaris is not running, ACP is off, or the connection to it ended |
| `-31004` | a prompt turn is already open in this session |

Nothing but ACP messages, one per line, is written to the bridge's standard output; diagnostics go to standard error.

## A worked example: four worktrees

A host keeps four worktrees of one repository and wants one Rotaris session in each. Open the repository in Rotaris,
switch ACP on, then:

```sh
git worktree add ../app-t1 -b fix-1 && git worktree add ../app-t2 -b fix-2   # and t3, t4
```

```js
// node four-worktrees.mjs — @agentclientprotocol/sdk 2.x
import { spawn } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import { client, methods, ndJsonStream } from '@agentclientprotocol/sdk';

const bridge = spawn('rotaris', ['--acp'], { stdio: ['pipe', 'pipe', 'inherit'] });
const stream = ndJsonStream(Writable.toWeb(bridge.stdin), Readable.toWeb(bridge.stdout));
const app = client({ name: 'four-worktrees' })
  .onNotification(methods.client.session.update, ({ params }) => console.log(params.sessionId, params.update.sessionUpdate))
  .onRequest(methods.client.session.requestPermission, () => ({ outcome: { outcome: 'selected', optionId: 'once' } }));
const { agent } = app.connect(stream);

await agent.request(methods.agent.initialize, { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'four-worktrees', version: '1.0.0' } });
const trees = ['/work/app-t1', '/work/app-t2', '/work/app-t3', '/work/app-t4'];
const sessions = await Promise.all(trees.map((cwd) => agent.request(methods.agent.session.new, { cwd, mcpServers: [] })));
const ends = await Promise.all(sessions.map(({ sessionId }) =>
  agent.request(methods.agent.session.prompt, { sessionId, prompt: [{ type: 'text', text: 'Fix the failing unit test in this worktree.' }] })));
console.log(ends.map((e) => e.stopReason));   // [ 'end_turn', … ] — the diffs are in each worktree
bridge.stdin.end();                            // the bridge ends with its input
```

An editor that configures agents by command takes `rotaris` with the argument `--acp` (in development:
`electron apps/desktop/out/main/index.js --acp`). The Linux AppImage and
the Debian package's `rotaris` take the argument as the development entry does (unmeasured as packaged). On Windows, use
the installed `Rotaris.exe --acp`: the portable's launcher exits once it has started the application and cannot carry a
client's standard streams. Neither Windows nor a packaged build is measured yet.

## Evidence

[`pnpm acp-proof`](proofs/acp-proof.md) drives the built application with the official ACP client through real
`rotaris --acp` bridges, against the scripted model: the four-worktree scenario, the fifth session refused, isolation, a
streamed turn whose approval the client answers, cancel, a client that goes mid-approval, load and resume, and stdout that
carries nothing but JSON-RPC.
