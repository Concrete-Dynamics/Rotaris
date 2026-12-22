# Process view — seven processes and what crosses each boundary

One Electron instance (SR-1; ADR-0055's claim), seven kinds of process (ADR-0002, amended by ADR-0067 for the inbound
listener and by ADR-0069 for the ACP endpoint), and, outside the instance, the `rotaris --acp` bridges an ACP client spawns.
The side chat (PD-CHAT-020) belongs to one main renderer. Main opens its optional child with the
same sandbox and a fresh channel name. A BroadcastChannel carries panel actions and display state
between those renderers. Only the owner asks main for a tool-free turn through `sideChat.ask`.
Main supplies the workspace root to the run host and returns the answer without creating a session.

Every message crossing a
boundary is a Zod schema in `packages/contracts/src/` — `commands.ts` (renderer ↔ main), `channels.ts`
(main → renderer, eleven named channels), `process-protocol.ts` (main ↔ run host, main ↔ workspace service,
and the service's narrow asks back to main), `inbound-protocol.ts` (main ↔ the inbound listener), `acp-link.ts` (a bridge ↔ the ACP endpoint ↔ main).

| Read this section when you are | Section |
|---|---|
| asking which process may do a thing at all | [What each process owns](02-process-view/01-what-each-process-owns.md#what-each-process-owns) |
| adding or changing a message, a command or a channel | [Message families](02-process-view/02-message-families.md#message-families) |
| reaching into a live run from outside it | [The control channel](02-process-view/06-the-control-channel-adr-0010-1-across-the.md#the-control-channel-adr-0010-1-across-the-boundaries) |
| touching what the run host publishes internally | [The wire bus](02-process-view/07-the-wire-bus-adr-0010-2-stays-in-the-run-host.md#the-wire-bus-adr-0010-2-stays-in-the-run-host) |
| writing, reading or relocating a file | [Files and directories on disk](02-process-view/08-files-and-directories-on-disk.md#files-and-directories-on-disk) |

The ordered edit path for a new command, channel or message is [`04-seams.md`](04-seams.md); who owns a fact
once it exists is [`05-state-ownership.md`](05-state-ownership.md).

**The one addition since the five kinds above: the inbound listener (ADR-0067; REQ-MCP-119..130, 2026-11-25).** The
product serves one loopback MCP surface for external agents from a `utilityProcess` of its own
(`apps/desktop/src/inbound-listener/`), forked from the one shipped binary as the run host is. It holds **no** session
lock and **no** session store: it binds `127.0.0.1` and, where the platform supplies it, `::1` on an ephemeral port,
keeps the per-exposure bearer token main minted (shown once, never logged), checks every request's `Host` and `Origin`
against loopback, and offers exactly five tools: `rotaris_start_run`, `rotaris_run_status`, `rotaris_stop_run`
([`PD-MCP-005`](../../product/directives/pd-mcp-005.md#pd-mcp-005)) and the project chat's `rotaris_project_chat_post` and
`rotaris_project_chat_read` ([`PD-ORCH-024`](../../product/directives/pd-orch-024.md#pd-orch-024)). It speaks to **main**
in main's own terms and never to the run host or a workspace service directly; every start it asks for goes through
main's one start coordinator (`main/session-start.ts`), the same one the desktop composer uses, so the workspace fence
and the run-host admission are shared (REQ-MCP-124), and the single externally started run's slot is held in main, not
in the listener (REQ-MCP-126). Its wire is `packages/contracts/src/inbound-protocol.ts`; its ownership sits in the
sixth row the parts' table would carry, and the process count is six rather than five (ADR-0002, amended by ADR-0067) —
seven since 2026-12-16 with the ACP endpoint, below.

```mermaid
flowchart LR
  subgraph rendererWin["Renderer processes (sandboxed, contextIsolation)"]
    R["main window<br/>role = main"]
    RA["approval window<br/>role = approval"]
    RP["pause window<br/>role = pause"]
    RAR["authentication recovery window<br/>role = auth-recovery, at most one<br/>560 px, modal over the session's window"]
    RH["hook-review window<br/>role = hook-review"]
    RPR["provider window<br/>role = provider"]
    RPE["persona windows<br/>role = persona, one per persona<br/>own replica; hide on close"]
    RT["terminal window<br/>role = terminal, one per main window<br/>own display registry; destroyed on close"]
  end
  P["preload<br/>window.rotaris = { command, on… }"]
  M["main<br/>windows · dialog queue · notices<br/>UpdateRelay · preferences · theme<br/>credential store · provider sign-in · discovery<br/>capture seams"]
  RHst["run host<br/>utilityProcess, one per instance<br/>Sessions · Runs · tools · hooks<br/>configuration per run start"]
  WS["workspace service<br/>utilityProcess, one per open workspace<br/>identifier · store open/migrate<br/>backup · restore · config Tier A"]
  IL["inbound listener<br/>utilityProcess, one per instance<br/>loopback MCP surface (streamable HTTP)<br/>ephemeral port · bearer token (ADR-0067)"]
  DB[("workspace.db<br/>SQLite, WAL<br/>%LOCALAPPDATA%/rotaris/data/workspaces/&lt;id&gt;/")]
  FILES[["agents.yaml · models.yml<br/>global: %LOCALAPPDATA%/rotaris/rotaris/<br/>workspace: &lt;ws&gt;/.rotaris/"]]
  PREFS[["preferences.json<br/>ROTARIS_PREFERENCES_ROOT →<br/>config home (Linux) → per-user"]]
  TOKENS[["tokens/&lt;provider_id&gt;.json (+ .lock)<br/>%LOCALAPPDATA%/rotaris/data/<br/>protected: owner + SYSTEM only"]]
  SNAP[["project_settings.yaml<br/>%LOCALAPPDATA%/rotaris/rotaris/<br/>the discovery snapshot (layer 3)"]]
  MODEL(("model endpoint<br/>base_url · leased bearer or api_key_env"))
  DISC(("provider catalog endpoint<br/>&lt;base&gt;/models"))
  PTY(("shell (node-pty)"))

  R -- "ipcRenderer.invoke(command)" --> P
  RA --> P
  RP --> P
  RH --> P
  RPR --> P
  RPE --> P
  RT --> P
  P -- "CHANNEL.command<br/>CommandRequest / CommandOutcome" --> M
  M -- "transcript:increment · session:snapshot<br/>terminal:frames · notice:current<br/>acknowledgement:publish · library:changed<br/>requirements:changed · improvement:activity<br/>initialization:state · reauth:prompt<br/>theme:changed · config:changed<br/>display:changed · project-init:open<br/>session:focus · update:state<br/>project-chat:changed<br/>session-lists:changed" --> P
  M -- "RunHostRequest → ProcessReply<br/>ProcessEvent ←<br/>credentials.lease ask ← · credentials.leased →" --> RHst
  M -- "WorkspaceServiceRequest → ProcessReply<br/>ServiceAsk ← (forwarded to the run host)" --> WS
  M -- "InboundListenerRequest → InboundListenerReply<br/>inbound.startRun / inbound.runStatus<br/>inbound.chatPost / inbound.chatRead ask ← (answered here)" --> IL
  RHst --> DB
  WS --> DB
  RHst -- "loadConfiguration per run start" --> FILES
  RHst -- "layer 3 of every load" --> SNAP
  WS -- "read · save · setField, then load again" --> FILES
  WS --> SNAP
  M --> PREFS
  M -- "save · delete under the adjacent lock" --> TOKENS
  M -- "upsert · remove under the adjacent lock" --> SNAP
  M -- "sign-in · validate · health" --> DISC
  M -- "update check: GET releases/latest, 10 s, once per window shown<br/>then SHA256SUMS.txt · .sig · the one asset, redirects followed" --> FEED
  RHst --> MODEL
  RHst --> PTY
  FEED(("the release feed<br/>api.github.com/repos/Concrete-Dynamics/Rotaris/releases/latest<br/>and the release's asset URLs (302 → a storage host)"))
```

**The runtime's own requests: none (REQ-STARTUP-160, REQ-SHELL-005; 2026-09-28).** Electron and Chromium add no host
of their own to the ones the product reaches, so every host the application reaches is one the product itself asks
for. The diagram draws only some of those — the agent's fetch tool and a remote MCP server, for two, reach hosts it
does not show — so it is not the list of them. Electron's built-in spellchecker would add one — a Hunspell dictionary
from `redirector.gvt1.com`, requested while each session is built — so main registers `app.on('session-created')`
before `app.whenReady()` and empties that session's dictionary list and turns its spellchecker off there
(`main/runtime-requests.ts`; a failure there is logged at `error`, naming REQ-STARTUP-160); no switch and nothing later
prevents the download. `pnpm updater-proof` holds the built application to zero connections at a proxy sink from launch
to first paint and an orderly quit — that interval is measured; later in a session is not. Whether a text field is
spell-checked at all is OQ-93.

**Before main, on the portable alone: the launcher stub (ADR-0054 P4, REQ-STARTUP-165; 2026-10-23).** The Windows
portable is `apps/desktop/launcher`'s stub with the `win-unpacked` tree appended, so its launch is one process more than
an installed launch, and that process runs before any of ours exists. It reads nothing but its own identity token, the
per-user data directory and the marker of `<data>\prepared\<token>\` — `%LOCALAPPDATA%\rotaris\data\prepared\` on
Windows, never the roaming profile and never beside the artifact — and on any doubt places the payload there again
(`.incomplete-…`, committed by displacing a damaged tree to `.stale-…` and renaming). It then starts
`<token>\Rotaris.exe` with every argument it was given and `ROTARIS_PORTABLE_ARTIFACT` naming the artifact, removes
preparations of other tokens that nothing runs from, and **exits**: main is no child of a process that waits, and nothing
holds the artifact, so REQ-STARTUP-125's rename-aside works while the application runs. Where no preparation can be made,
the stub places the payload for that run (`<data>\prepared\.run-…`, else the temporary directory), records
`outcome run-scoped` and the root in that tree's marker, waits for the application and removes the tree — the one case it
stays. Main reads that marker beside `process.execPath` before its first window and raises REQ-STARTUP-165 (c)'s warning
from the post-show activation (`main/preparation-notice.ts`, since 2026-10-31;
`../../archive/defects/a-portable-that-could-make-no-preparation-starts-without-the-notice-req-startup-165-c-requires.md`). Off
Windows the stub (`pnpm portable-proof`) waits for the application in every case and returns its status.

**The second addition: the ACP endpoint, and the bridges outside the instance (ADR-0069; PD-MCP-006, 2026-12-16).** An
ACP client (an editor, an agent host, a script) spawns `rotaris --acp`: the one shipped binary, whose pre-bootstrap branch
(`main/acp-bridge.ts`, imported second, after the sentinel) holds main's body behind a top-level `await`, so the process
claims no instance, opens no window and writes nothing but ACP to its stdout. That **bridge** speaks ACP v1 on its standard
streams and the product's own link (`packages/contracts/src/acp-link.ts`) to the running instance. It reads
`<data>/acp/endpoint.json` (owner-only) for the address and the per-exposure token, and connects to the **ACP endpoint**, a
`utilityProcess` of its own (`apps/desktop/src/acp-endpoint/`), forked when the user switches ACP on: it listens on an
owner-private Unix socket (`0600`, in `XDG_RUNTIME_DIR` or a `0700` temporary directory) or a named pipe — never a port —
compares the hello's token in constant time, bounds every frame at 4 MiB, validates it, and relays only validated requests
to main. It holds no lock, store or session. Main's coordinator (`main/acp-sessions.ts`) holds the four-session cap, which
connection holds which session, and every act: a first prompt through `startSessionRun` as a background start for the window
holding the workspace, later prompts as `session.prompt`, a cancel as `session.control cancel`, an approval answer as
`answerApproval`. For PD-MCP-006 revision 2, the source build also emits `acp-headless.js`, a Node entry
that reads optional launch rules and runs the same bridge. The Linux launcher places the normal host under
Xvfb. Both bridges use the same endpoint. A holder negotiating forms may receive and settle pending questions
through the existing session controls. Main taps the run host's events (rows, snapshots, `run.result`, `approval.present`/`close`) for the sessions
it created and relays them to the holder.

```mermaid
flowchart LR
  CL(("ACP client")) -- "ACP v1, ndjson on stdio" --> BR["rotaris --acp or Node acp-headless.js<br/>stdio bridge"]
  BR -- "reads owner-only" --> REC[["&lt;data&gt;/acp/endpoint.json<br/>address · token"]]
  BR -- "acp-link frames<br/>hello+token first, ≤ 4 MiB" --> EP["ACP endpoint<br/>utilityProcess, forked on switch-on<br/>private socket / pipe, no port"]
  EP -- "AcpEndpointToMain (validated)<br/>opened · frame · closed" --> M2["main<br/>AcpSessions: cap of 4, ownership"]
  M2 -- "deliver · drop" --> EP
  M2 -- "session.start (startSessionRun) · session.prompt<br/>session.control · session.attach · session.resume" --> RH2["run host"]
  RH2 -- "publish.increment · publish.snapshot · run.result<br/>approval.present · approval.close" --> M2
```

## Parts

Since 2026-10-26 the rest of this document is in [`02-process-view/`](02-process-view/), moved verbatim and in order so that one
part loads without the rest ([the document budget](../../README.md#the-document-budget)). Every anchor kept its text; a link to
one now names its part.

| Part | What it holds |
|---|---|
| [01](02-process-view/01-what-each-process-owns.md) | What each process owns |
| [02](02-process-view/02-message-families.md) | Message families |
| [03](02-process-view/03-message-families-2.md) | Message families *(continued, from "Checkpoints (Part P; ADR-0039's first execution).")* |
| [04](02-process-view/04-message-families-3.md) | Message families *(continued, from "The improvement artifact store (ADR-0061; REQ-LIBRARY-002/036/042..058).")* |
| [05](02-process-view/05-message-families-4.md) | Message families *(continued, from "initialization.*` (Part AS, ADR-0064).")* |
| [05b](02-process-view/05-message-families-5.md) | Message families *(continued, from "The surveyed shape (PD-TRACE-002; REQ-ADOPT-031..052; 2026-11-21).")* |
| [06](02-process-view/06-the-control-channel-adr-0010-1-across-the.md) | The control channel (ADR-0010 #1) across the boundaries |
| [07](02-process-view/07-the-wire-bus-adr-0010-2-stays-in-the-run-host.md) | The wire bus (ADR-0010 #2) stays in the run host |
| [08](02-process-view/08-files-and-directories-on-disk.md) | Files and directories on disk |
