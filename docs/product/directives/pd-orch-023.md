[Product directives](../directives.md) › PD-ORCH-023

<a id="pd-orch-023"></a>

### PD-ORCH-023 — a project chat on the Overview spawns sessions and reports their ends

Each workspace MUST have one project chat. The person states work in plain language, a coordinator routes each ask into
sessions of their own, the person can open any of them, and the chat reports each one when its run ends.

1. **The ledger.** The chat is one ordered ledger per workspace, kept in the workspace store and owned by the run host.
   An entry is an `ask` (the person's words, at most 16,000 characters), a `reply` (the coordinator's words), a `spawn`
   (one session an ask became), a `report` (a session's end) or a `notice` (something the chat itself has to say). The
   ledger keeps its newest 500 entries. A surface is told that it moved by a revision on a channel of its own
   (`project-chat:changed`) and reads it again.
2. **The coordinator routes and does no work.** An ask is routed by one bounded request (20 s) to the small model
   (ADR-0036's slot, REQ-ORCH-010's structured-output ladder), which is offered no tool and reads no file. It is told
   the ask, the ledger's last twelve exchanges and, by title and state alone, the sessions the chat started. It answers
   actions: start a session under a title (at most 80 characters) and a prompt, or reply. At most four sessions are
   taken from one ask. Its answer is untrusted model output read by one reader that keeps what holds and drops the
   rest. Where the request cannot be made, fails, times out or holds no usable action, the ask becomes one session
   under its own words and the ledger says why.
3. **A spawn is an ordinary session.** Each one is started through the one start coordinator that every other start
   uses, so the workspace fence, the run host's admission, forced isolation and the permission and sandbox model apply
   unchanged. A spawn carries a title and a prompt and nothing that would make it a stronger run. It is started in the
   background: no window is switched to it, and the person opens it from the chat or from the session list.
4. **A bound and a visible queue.** At most three sessions the chat started run at once in a workspace. A spawn beyond
   that waits `queued` in the ledger and starts, oldest first, as places free. At most twenty spawns wait at once; an
   ask that would pass that figure queues none of its sessions and is answered with a notice. A spawn whose start is
   refused is marked `refused` with the reason. What was left queued starts when the workspace is next opened.
5. **Every session the chat started is reported.** When the run host publishes a run's terminal result for such a
   session, the ledger gains a `report` naming the session, its status, its stop reason, its summary (at most 2,000
   characters) and its cost. The report is written from that result and costs no model request. The ledger's entries
   outlive the sessions they name: deleting a session removes nothing from the chat.
6. **The surface.** The Overview draws the chat as a card that leads its left column and stands above the onboarding
   empty state once a provider is authenticated: the sessions in flight with their live state, the ledger, and a
   composer. A started spawn and a report open their session through the Overview's own session switcher.
7. **The external surface.** The inbound MCP surface gains `rotaris_project_chat_post` (an ask's text and nothing
   else) and `rotaris_project_chat_read` (no argument). Both act on the workspace the desktop has open and answer the
   ledger. An ask posted this way is held to clauses 1 to 5 exactly as one typed at the desktop, and approvals and
   questions stay with the person at the desktop (REQ-MCP-125).

**Why, and what it costs.** The owner: "i also want some sort of project chat just like claudes projects at the main
dashboard. this chats purpose is to spawn sessions to implement features. the user can just say whatever he likes
implemented and an own session is spawned which he can also switch over to. after the session is done, the project chat
reports it. should be like a cockpit." Asked where it should live, the owner chose the Overview. Later the same day:
"also make sure that the MCP functionality of Rotaris stays up to date in case some new features should be exposed as a
tool or arg", which is clause 7. The cost is one small-model request per ask, one more table in the store (migration
39), up to three more sessions running at once than the person started by hand, and two more tools on a surface that
stays off until the person turns it on.

**Left for later, by name.** The parallel bound is a fixed figure and has no Settings key. The chat sends nothing to a
session after starting it. A spawn carries no goal; the session goal of the parallel `/goal` work can be passed once
both have landed.

REQ-MONITOR-165 is extended in that the project chat card leads the left column and stands above the onboarding empty
state. REQ-MCP-123 is extended in that the surface serves four tools, the two of the run and the two of the project
chat, and no fifth. REQ-MCP-126 is narrowed in that its one-run slot and its refusal to queue govern
`rotaris_start_run`; a session an external ask becomes through the project chat is under clause 4's bound and queue.
REQ-SESSION-080 stands: a session the chat started is a run of the one lifecycle.

**First execution, 2026-11-29.** Built as stated. Measured in the built application with the scripted model: one ask
typed into the card became a reply and two sessions, both ran at once (the second in a worktree of its own, as forced
isolation requires), the card showed both in flight, and both were reported `completed` with their stop reason. Measured
in unit tests: the routing's fallbacks, the bound of three with the queue draining oldest first, the refusal and
hold-in-doubt paths, the report after a restart, and both MCP tools through the listener's pure core. Three findings
are in the register. Not measured: a real model's routing, the MCP tools from an external client over the socket, and
a queue past three sessions in the built application.

> **Extends:** REQ-MONITOR-165, REQ-MCP-123
> **Narrows:** REQ-MCP-126
