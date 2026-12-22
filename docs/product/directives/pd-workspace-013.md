[Product directives](../directives.md) › PD-WORKSPACE-013

<a id="pd-workspace-013"></a>

### PD-WORKSPACE-013 — Settings › Initialization answers first, then this workspace's tasks and the last setup, and sends a restart to MCP servers

*Revision 2 (2026-12-22, [RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md)) — the heading, and the clause
below in place of "The raster", "What it draws", "One row action", "An absence…" and "Where from…", which are quoted
beneath it. Where a later clause still says "the raster", it reads the two groups and the disclosure.*

**Answers first — revision 2.** Settings › Initialization SHALL open with REQ-WORKSPACE-114's card: its six states in
their order, its controls and REQ-WORKSPACE-102's surface. After a failure no control is filled, and the main control is
held, with its reason, while an initialization run or a code-intelligence setup is under way.

- Beneath it stand two named groups, each naming its source once in its head. *This workspace's tasks*: one row per task
  id the persisted record names, with its state word. *Last code-intelligence setup*: marked as possibly another
  workspace's; the three steps with their words and elapsed times, or a line that no setup has run since Rotaris started.
- Every row states its state in words. No row carries an action.
- The setup group carries one link, which opens Settings › MCP servers at the code-intelligence card and starts nothing.
- The language servers stand in a closed disclosure with REQ-MCP-118's content and no state.

> *Revision 1 said, and no longer governs:*
>
> "**The raster, beside the card.** Settings › Initialization SHALL render, below REQ-WORKSPACE-114's "Project initialization" card, a **readiness raster**: one ruled table whose rows are the units of this workspace's setup. The card is added to, never replaced — its six states, their fixed order, its two controls and the resolution-failure surface of REQ-WORKSPACE-102 stay exactly as they are, and the raster repeats no state sentence the card owns.
>
> **What it draws.** Three groups, in this order, each row carrying the unit, its state word, where the fact comes from and an action cell: 1. **Project initialization** — one row per task id the workspace's persisted `initialization:` section names (REQ-WORKSPACE-078, REQ-WORKSPACE-105), shown under its display label and reading *Completed*, *Skipped*, *Pending*, or *Running* for a task the record still owes while a run is under way. 2. **Code intelligence setup** — the three steps of the one setup this build runs, in the order REQ-MCP-099 fixes, from the setup status `mcp.setup` answers with, each with its own state word and, for a step that has run to its end — one that succeeded and one that failed alike — its recorded elapsed time (REQ-MCP-099). A step still in flight carries none: the status records a step's time only with its outcome, so a duration drawn for a running step would be a claim the status does not hold. 3. **Language servers** — the declared servers of REQ-MCP-118's disclosure, from the same status' `provisioning`, one row per declared language naming each of its packages by name, version, licence identifier and source, with the language's provisioner — the whole content REQ-MCP-118 fixes, the one further language that obtains its server by the same way without being declared included, stated with the group as the disclosure states it.
>
> **One row action, and what it is.** Exactly one row SHALL carry an action: the row of the initialization task `mcp.setup` performs, labelled **"Set up again"** where the setup status records a run and, where it records none, with the words Settings › Tools itself uses for the first run (**"Set up code intelligence for this workspace"**) — a label names what the press will do and SHALL NOT report a run that has not happened. The status a label follows is the run host's own — **one slot for the process, and not persisted** — and it names no workspace it ran for, so the raster states the label's basis beside the label itself (a run in this app run, and this press starting one for the workspace in front of the reader), and no surface reads that status as a fact of the workspace's own record. It starts `mcp.setup` with `action: 'start'` — the same press Settings › Tools already offers (REQ-MCP-099) — and it SHALL NOT open the setup dialog. **This is a new exposition and it is named here:** REQ-WORKSPACE-113 exposes manual re-initialization in exactly two places — the Workspace sidebar's Project section and Settings › Project — both opening that one dialog, and it requires that dialog to list every runnable task. The raster adds no third route to it: `initialization.start` is not reached from the raster, nothing here opens a dialog, and the card's own button remains the only `initialization.start` on the page. **It is also a second venue for one MCP action, and that is named here too:** REQ-MCP-108 makes the `mcp` settings category the one venue for MCP server management and holds the setup action there, so this directive narrows it — the category stays the one venue for enabling, disabling, probing and holding secrets for a server, and the setup's restart becomes reachable from Settings › Initialization as well. The action is held, with its condition stated in the raster's own words, while the initialization run of REQ-WORKSPACE-114 or a code-intelligence setup is under way, and likewise until the setup's own status has been read — before it has been read, neither the label nor the press may claim what has happened here (REQ-NOTIFY-008).
>
> **An absence is said in its own cell.** A unit whose state nothing records and a unit this build has no command for SHALL each carry their own words, in their own cell, as text a reader hears as well as sees, and not one mark meaning two things; neither meaning SHALL stand only in the lede above the table or in a group's own note, because a cell whose sense is written only in a footnote is empty to a reader who cannot see the table.
>
> **Where from, only where there is something to name.** A row's "where from" cell SHALL state the fact's source for a row whose fact there is; before the setup status records a run, the setup rows say so in words instead of naming a report that does not exist. Those words are the status' own emptiness and not a fact about the workspace: the status holds one slot for the run host's process, is not persisted, and names no workspace."

**What is not drawn, and why.** Each absence is a statement, so each is recorded here rather than left to a reader:

- **The setup's steps carry no action of their own.** This build runs the three steps or none; no command starts one alone.
- **The creation step in particular carries none.** REQ-MCP-099 skips creation where the project file is already present and never overwrites it, so an action on that row could mean only an overwrite. The row states that fact in words instead, and where the step was skipped for a marker already present it says so.
- **A language-server row states no state and draws no colour.** No per-language state is recorded anywhere in this build — neither persisted nor in the setup status — so "provided" or "missing" would be invented. REQ-MCP-118's disclosure is text, and the rows are that text, whole: each package's name, version, licence identifier and source, the language's provisioner, and the moment the runtime fetches them — and the one further language the disclosure names, which obtains its server by the same way without being declared, stands with the group as the disclosure states it.
- **The machine tools and the pinned tool-server packages are not drawn.** `git` and `ripgrep` and the tool-server packages of `apps/desktop/resources/setup-manifest.json`, with the package-cache warm-up beside them, have no runner in this build: machine setup and cache warm-up are not built (OQ-73, deferred by R-071; `PD-STARTUP-006`, "As built"). A row for either would draw a mechanism the build does not have, which is a shift of scope and not a drawing.

**Where the values come from.** REQ-WORKSPACE-105's nine values and the code-intelligence setup's own status, and nothing else: the raster adds no command, no channel, no persisted fact and no store column, and a unit for which the record names no state is drawn with none.

**Two sources, and neither read as the other.** The task rows read this workspace's persisted record (REQ-WORKSPACE-078); the setup and language rows read the run host's setup status. That status is **one slot for the process and is not persisted**, so it can answer for a run another open workspace started, and a record that says a task completed can stand beside a status that records no run at all (a fresh process reads an `idle` status). The raster states each source's facts as that source's own — a resolved task keeps the record's word, a step keeps the status' — and neither is drawn as the other's.

**What this directive leaves alone.** REQ-WORKSPACE-113 (the two surfaces of manual re-initialization and their one dialog), REQ-WORKSPACE-115 (what a refresh shows and what it disturbs) and `PD-STARTUP-006`'s as-built statement are read and cited here and changed by nothing here. REQ-MCP-099's steps, their budgets and their skip rules and REQ-MCP-118's disclosure are read here and drawn a second time — which is what the relation line's *Extends* records — and neither requirement's rule changes.

**Inbound MCP surface.** Evaluated under [R-135](../requests.md#r-135): no command is added, and the one the raster presses (`mcp.setup`) is the setup's own, desktop-only in the ledger (`packages/contracts/src/inbound-ledger.ts`, REQ-MCP-123/124). *Revision 2:* the page presses no `mcp.setup` at all; its link only opens Settings › MCP servers.

**Why, and what it costs.** The owner approved the raster overview for Settings › Initialization with an action on each row that has one — direction D of the eight annotated views, given on 2026-12-11. The page answered only "what does this workspace most need from me"; an operator asking "which unit stands how, and on which of them can I move something" had to read three surfaces and two of them are elsewhere (Settings › Tools for the setup's steps and the language servers). What it costs: the page carries a second reading of the same record, so a change to REQ-WORKSPACE-114's state vocabulary must be reflected in `InitGrid.tsx` as well as in `project-init.ts` — both read REQ-WORKSPACE-105's nine values and neither keeps a state of its own; and one command gains a second surface beside Settings › Tools, so a future change to what `mcp.setup` means lands on two pages.

**Why revision 2, and what it costs.** The owner asked for Initialization to be rethought and chose the first of three
drawn proposals, "Antwort zuerst". After a failure a reader went through seven lines of explanation and thirteen of
twenty-four cells that stated nothing before seeing the same task in three words, then pressed a filled Retry that
failed again at once. A Retry pressed while a setup ran on MCP servers was refused by the run host and recorded as a
second failure. The verdict now stands first, the sources are named once in the group heads, and the setup's restart
lives on MCP servers alone. What it costs: "May be from another workspace" stays a caveat, since the setup status names no
workspace; after a failure Retry is never the filled control, even where repeating would help; and a reader who restarted
the setup here goes one page further for it. REQ-MCP-108 governs in full again. **On `REQ-CONFIG-391`** the case
narrowed is the hold: the main control is held with its reason while a code-intelligence setup is under way, and
Initialize and Check again are each held while the other's request is in flight; the order, the headlines and every
other enabled or disabled state govern as written.

> **Narrows:** REQ-CONFIG-391
> **Extends:** REQ-WORKSPACE-114, REQ-MCP-099, REQ-MCP-118

*Raised by the owner, 2026-12-11, approving direction D ("Richtung 1, aber mit Aktionen je Rastereintrag"); logged as [R-152](../requests.md#r-152). Assigned `PD-WORKSPACE-013` against this branch's base, whose highest directive in this domain is `PD-WORKSPACE-012`.*

*Revision 2, 2026-12-22: the owner chose Initialization proposal 1; logged as
[RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md). The **Narrows: REQ-MCP-108** line of revision 1 is removed.*
