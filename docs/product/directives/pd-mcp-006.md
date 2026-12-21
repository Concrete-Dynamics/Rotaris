[Product directives](../directives.md) › PD-MCP-006

<a id="pd-mcp-006"></a>

### PD-MCP-006 — an ACP client drives up to four sessions of its own through a stdio bridge to the running instance

**Revision 2, 2026-12-20**, [RQ-20261220-J0XRYF](../request-records/rq-20261220-j0xryf.md).

A second inbound surface, beside the loopback MCP surface of `REQ-MCP-119` and never instead of it: the **Agent Client
Protocol** (ACP, protocol version 1) over the standard streams of a bridge the client spawns. `REQ-MCP-120` to
`REQ-MCP-130` state the MCP surface's own terms — its transport, its token, its five tools, its listener — and do not
reach this one, except where this directive names them: `REQ-MCP-125` and `REQ-MCP-126` bound who answers an external
caller's run and how many such runs may be active, and the owner ruled both for ACP.

1. **The bridge — revision 2.** Started as `rotaris --acp`, the one shipped executable MUST act as a bridge to the running instance
   and as nothing else: it MUST NOT become or hand over to an instance, MUST open no window, MUST write nothing to its
   standard output but ACP messages, one per line, and MUST end when its standard input ends. It is neither of
   `REQ-STARTUP-161`'s two outcomes and no second instance; `--acp` is the one argument it adds to the executable's
   vocabulary (`REQ-STARTUP-015`), and the closure of `REQ-STARTUP-002` admits this mode beside the surface
   [`PD-EVENTS-001`](pd-events-001.md#pd-events-001) admits, and nothing else. A launch the product starts itself stays
   [`PD-STARTUP-002`](pd-startup-002.md#pd-startup-002)'s; the two cases do not meet.
   A source build MUST also offer the same stdio bridge under Node without a display. The Linux host MAY run
   on a private virtual display with the same opt-in, workspace and lifecycle. No other executable is installed.
   > Revision 1 said, and no longer governs as the only launch path: “Started as `rotaris --acp`, the one shipped executable MUST act as a bridge to the running instance”.

2. **Off until the user switches it on.** The surface MUST be off in every build until the user switches it on in
   Settings, and MAY stay on across launches until switched off. While it is off, a bridge MUST answer `initialize` with
   an error that says how to switch it on.
3. **A local, authenticated binding and no listener.** The running instance MUST serve the bridge on an endpoint only
   the same user can reach — a Unix domain socket in a private directory or a named pipe — and on no TCP, UDP or HTTP
   port. A connection MUST present the token of the current exposure first and is closed otherwise; the token MUST be
   kept where only the user can read it and MUST be written to no log and no session record.
4. **The user's directories and the desktop's run.** A session's working directory MUST be the root of a workspace open
   in the desktop, or an existing worktree of its repository; any other is refused. A session's runs MUST be ordinary
   runs of the one lifecycle (`REQ-SESSION-080`), started, prompted and stopped through the paths the desktop uses, under
   the same gate, sandbox, workspace fence and forced isolation, and MUST leave the history every run leaves
   (`REQ-EVENTS-081`). The surface MUST NOT write configuration, connect MCP servers the client names, read a credential
   or reach a session it did not create.
5. **Four sessions, never queued.** At most **four** ACP sessions MAY be active at once, across every connection. A
   session is active from its creation or attachment until its connection no longer holds it **and** its run is proved
   ended. A fifth request MUST be refused with a stated reason and MUST NOT be queued. `REQ-MCP-126`'s one-run slot keeps
   governing the MCP surface; [`PD-ORCH-024`](pd-orch-024.md#pd-orch-024)'s project chat keeps its own clause 4; the three
   cases do not meet.
6. **Own sessions only.** A connection MUST reach only the sessions it holds. A session the ACP surface created MAY be
   loaded or resumed by a later connection while no other connection holds it; a session started anywhere else MUST NOT
   be reached.
7. **The attached client may answer its own session's tool approvals and questions — revision 2.** While a connection holds a session, every
   approval that session raises MUST still be presented at the desktop as `REQ-MCP-125` and `REQ-TOOLS-059` require, and
   MAY also be answered by that client, with exactly the answers the desktop offers for it — once, for this session,
   deny — and never with an answer that writes a rule or a setting. The first answer MUST win and every later one MUST be
   refused. When the connection ends, the existing policy MUST apply unchanged: the desktop's dialog, the configured
   timeout and the teardown. Under the owner’s OQ-562 ruling, a holder advertising
   `elicitation.form` MAY answer or decline its session’s questions. The desktop still presents them. The first
   answer MUST win. Cancellation of the form or disconnect leaves the question at the desktop. Other clients
   MUST receive a notice instead.
   > Revision 1 said, and no longer governs: “A run's **questions** stay the desktop's: the client is told that the run waits for an answer there, and its answer is refused ([OQ-562](../../archive/architecture/open-questions/72-spikes-and-later-questions-39.md#oq-562) asks whether the client may answer them too).”
8. **Within the workspace's configuration — revision 2.** A client MAY choose, for its session's next run, a model the workspace
   configures and a permission mode no more permissive than the workspace's configured one, and MAY give the session
   instructions, which the session holds as its goal. A chosen mode is a mode change, audited as every one is
   (`REQ-TOOLS-076`, `REQ-TOOLS-082`). Nothing a client chooses is written to configuration.
   The Node bridge MUST accept explicit framework rules as text prepended to each prompt, including after
   load or resume. Both bridges MUST expose mode as a config option with the same ceiling as `session/set_mode`.
   > Revision 1 said, and no longer governs as the only instruction channel: “MAY give the session instructions, which the session holds as its goal.”

9. **Auditable.** Every connection and every act on a session MUST be recorded in the application log, and a session's
   start, its load or resume, a prompt that carries a choice of clause 8, and each approval its client answered MUST be
   recorded on the session's timeline — each naming the client as it named itself.

**Revision 2 rationale.** Frameworks can launch a light bridge and supply rules even without system prompt
support. Those instructions enter history and consume context. A Linux server still needs the desktop runtime
and a configured profile. A client trusted to answer questions can influence the run’s content. These launch
and instruction choices are the implementer’s. Inbound MCP gains no authority or command.

**Why, and what it costs.** Issue #193: someone who runs several coding agents in parallel cannot hand a task to a
session from the agent that holds the context, and the MCP surface was built so that it could not be the answer — it
starts one run, cannot answer what it started, and cannot be spawned. ACP is the protocol editors and agent hosts
already speak to agents they spawn. The costs: `REQ-MCP-119`'s "exactly one inbound surface" and its refusal of `stdio`
no longer hold for this case; a client — a program, not a person — may now settle an approval, so the user trusts the
host they connect; four runs may spend the user's model budget at once; and each bridge is a full browser process
without a window. The decision is recorded in
[ADR-0069](../../architecture/adr/0069-the-acp-stdio-bridge-to-the-running-instance.md).

**What the owner ruled, and what the implementer decided.** The owner ruled on 2026-12-16, after the design was laid
out: an attached ACP client may answer tool approval prompts within existing workspace rights, and on disconnect the
existing policy applies (clause 7's approvals); up to four concurrently active isolated ACP sessions in total (clause 5);
and the design — the existing desktop engine reused through a stdio bridge, no new network service, no bypass of and no
change to the MCP surface's authority (clauses 1, 3 and 4). Everything else is the implementer's, inside the scope the
issue asked for, and open to the owner's correction: that the switch persists across launches (clause 2; issue #193 asks
for "a flag or config key"), the model and mode a client may choose and their ceiling (clause 8; the issue asks for
"model, permission mode"), instructions held as the session goal (clause 8), questions kept at the desktop pending
OQ-562 (clause 7), and the audit's shape (clause 9).

**First execution, 2026-12-16.** Built as stated: the bridge `apps/desktop/src/main/acp-bridge.ts` and its engine in
`main/acp/`, the endpoint `apps/desktop/src/acp-endpoint/`, the coordinator `main/acp-sessions.ts`, the switch in
Settings › Tools, and `permissionMode`/`entryModel` on the run host's `session.start` and `session.prompt` for clause 8.
Measured in the built application by [`acp-proof`](../../proofs/acp-proof.md) with the official ACP client, in one
launch on Linux: clauses 1, 3 (the owner-only record, no token in any log), 4 (the directory rule), 5, 6, 7's approvals
and their desktop fallback, and 8's choices and ceiling. Covered by unit tests only: clause 2's persistence across
launches, clause 9's timeline entries, the question gate. Not measured: Windows, macOS, a packaged binary, a real model.

> **Narrows:** REQ-MCP-119, REQ-MCP-125, REQ-MCP-126, REQ-EVENTS-178, REQ-STARTUP-002, REQ-STARTUP-015, REQ-STARTUP-161, REQ-TOOLS-059

*Raised by the owner, 2026-12-16; logged as [RQ-20261216-S40P20](../request-records/rq-20261216-s40p20.md).*
