[Product directives](../directives.md) › PD-CONFIG-016

<a id="pd-config-016"></a>

### PD-CONFIG-016 — Settings › Delegation draws one row per persona, which switches its delegation on or off and chooses whom it may start

1. **The matrix.** Settings › Delegation SHALL open with the delegation graph drawn as a matrix: one row per configured
   persona that is not reserved and one column per delegation target, the targets being every configured persona but the
   three the specification reserves (OQ-228, `NOT_DELEGATION_TARGETS`). Those three take no part in delegation in either
   direction: they stand after the targets as three reserved columns no row can admit, and they are drawn as no row of
   their own. The rows SHALL be grouped — *Delegating personas (n)* then *Leaf personas · no delegation tool (n)* — and SHALL
   carry, each, the count of targets its list names. **Whether a row delegates is not a setting of its own**: it is the
   delegation tool's presence among the persona's DECLARED tools (REQ-TOOLS-002, the rule the run host resolves from:
   the file's `tools` where it states any, else the built-in role's declaration). A persona that declares it is a
   delegating persona; one that does not is a leaf, and the group it is drawn in is that fact and nothing else.
2. **The cell.** A cell SHALL state whether that edge exists, in one of four ways, and the legend SHALL name every one of
   them: *allowed* where the persona's target list names the column; *open* where the persona states no list at all,
   which narrows nothing (REQ-CONFIG-101 as OQ-229 rules it) and therefore admits every target; *refused* where the list
   names other personas and not this one; and *reserved* on the three columns of clause 1, for every row. A leaf row's
   cells SHALL state that the row declares no delegation tool rather than refusing. A persona's own tool narrowing of a
   named child (REQ-CONFIG-103, `tool_restrictions`) SHALL be marked on the cell it reaches and named in the legend,
   because the edge exists either way and only the child's tools differ. **The cell where a row meets its own column is
   drawn as an ordinary cell**, in whichever of those states the configuration gives it: nothing in the runtime refuses a
   delegation to the caller's own persona, and OQ-229's own cost note keeps a list naming its own persona as a
   configuration a user may hold — "for example to keep a child orchestrator" — which the loader reports as a delegation
   cycle at every load (REQ-CONFIG-232) and which therefore refuses an unattended run rather than the delegation. A
   surface states only what the runtime does, so this one asserts no rule about the diagonal. The drawn direction marks
   that cell "not permissible"; **that marking is departed from, and the departure is this sentence.**
3. **The press reads.** A press on a cell SHALL select it and SHALL write nothing: the drawn direction's own press moves
   the selection, and an edge is edited in the inspector beside the matrix (clause 4). No state of a cell SHALL disable it
   — a refused edge, a leaf's row and the diagonal are edges worth reading, and each carries its state as its accessible
   name.
4. **The inspector's one edge control, and the list it writes.** The inspector SHALL carry exactly one control that writes
   an edge. It SHALL toggle that edge and write the persona's `delegates_to` **whole** — a capability list REQ-CONFIG-101
   replaces wholesale, so a partial write of it would state a set neither the file nor the screen meant — into the selected
   scope's `agents.yaml` through the role-edit path of destination 1 (REQ-CONFIG-417, REQ-CONFIG-256), committed by Save
   and undone by Discard like every other role edit. An admitted target leaves the list; a refused one joins it; and a row
   that states no list has, on its first press, the meaning of its empty list written out in full, because a target cannot
   be taken out of a set the file never stated. **Where the press cannot mean anything, its refusal SHALL stand in the
   document as text beside the control, reachable by focus and never carried in a `title` attribute of a disabled
   control** — the parent that declares no delegation tool, a reserved column, and a press that would empty the list, which
   names the act that means it instead (the persona's delegation tool, clause 5): an empty `delegates_to` is "narrows
   nothing", not "may reach no one", so that press would hand the persona every target at once.
5. **The row's own control.** A leaf row SHALL carry, in the matrix itself, the control that sets the delegation tool — a
   control with visible text, drawn on leaf rows alone — and setting it SHALL write the persona's `tools` **whole**, the
   built-in role's declaration where the file states none, with the delegation tool among it, for the same reason as clause
   4: writing the one name alone would silently narrow the persona to it. **There is no demotion here.** Taking the
   delegation tool out of a persona whose file states no `tools` of its own would write a tool list the file never held, so
   that act stays a file edit; this control sets the tool, and states the declaration the file already held or the built-in
   declaration it stands on. A `delegates_to` the file states SHALL be left where it is by the act: an entry that then has
   no effect is the run host's own warning (OQ-229) and is not this surface's to delete.
6. **The inspector.** Selecting a row or a cell SHALL draw what the configuration holds for it, and SHALL edit one thing
   only, the edge of clause 4: no control of this pane states a persona's `tools`, because that act is clause 5's, on the
   leaf row in the matrix itself. What it draws is the selected target's declared channels (Read, Write, Terminal,
   Artifacts), its spawn alias where REQ-ORCH-034's vocabulary gives one, its resolved model, whether the edge is admitted,
   whether a tool filter is active, and the parent's own posture (may delegate, permission mode or that it inherits the
   run's, coordination-only, read-only, its declared tools' count, its alias and its model). The channel figures and the
   models are read off the target's declared tools and the snapshot and are a readout, never a control. The drawn
   direction's other inspector controls are **deliberately not built and named here**: `can_publish_artifacts`,
   `skip_auto_sibling_context` and the per-role permission switches are the Permissions page's (`PD-CONFIG-015`) and the
   Personas category's fields, and a per-target parallel limit exists in no part of the model this page reads. `read_only`
   is the one of that set the inspector does draw, as the posture readout named above and never as a control: the switch
   itself stays `PD-CONFIG-015`'s.
7. **The page's own facts.** The page SHALL state, beneath the matrix, the configuration's validity, the count of
   delegation cycles the loader reported (REQ-CONFIG-232), the spawn aliases that resolve in this configuration
   (REQ-ORCH-034, each drawn as `<alias> → <target>`), and the scope and file it writes at. Each is read off the
   snapshot; the cycle count is the loader's own report and not a second count kept here.
8. **The page's limits stay.** The delegation strategy, run-start mode, depth, fan-out, per-agent timeout, iteration cap,
   compression threshold, circuit breaker and advanced runtime card SHALL stand on the page beneath the matrix, as
   REQ-CONFIG-320's order fixes them. The matrix adds a surface; it removes none.
9. **Inbound MCP surface.** Evaluated under [R-135](../requests.md#r-135): no new command family and no new `session.*`
   command or `session.start` field is added — the writes travel as the desktop save that already exists (REQ-CONFIG-256),
   so `config` stays `withheld` in `packages/contracts/src/inbound-ledger.ts` (REQ-MCP-124).

10. **One row per persona** *(revision 2, 2026-12-21; it replaces clauses 1 to 8. What they say of the reserved personas,
    of the declared tools deciding who delegates, of the empty list, and of writing whole lists at the workspace scope
    governs as written)*. The page SHALL open with the delegation strategy, depth cap, fan-out limit and per-agent
    timeout. **Who may delegate** SHALL follow, one row per configured persona that is not reserved, in the
    configuration's order, holding its name, a switch, and in words whom it may start.
    - The switch SHALL add the delegation tool to the persona's declared tools or remove it. Removing it leaves
      `delegates_to` alone. A persona whose only tool it is keeps it, and the row says so.
    - A delegating row SHALL open to a choice between **Any persona** and **Only these**. The second starts from every
      persona but the row's own, because a persona naming itself is a delegation cycle (REQ-CONFIG-232), and draws one
      checkbox per persona. The last one that is on SHALL NOT be switched off, and the page says why (OQ-229).
    - A target that receives fewer tools (REQ-CONFIG-103) is marked. A delegation cycle in the saved configuration is
      an alert that names it.
    - A list that is again what the configuration holds SHALL be no edit: the form is clean and Save writes nothing.

**Why, and what it costs.** The owner approved the drawn direction `01-matrix-berechtigungsraster` for Settings ›
Delegation ([R-151](../requests.md#r-151)): the delegation graph itself, so an operator can read who may start whom in
one table, see a refusal and a system-locked target without reading a YAML file, and give a leaf persona its delegation
tool where they read the row. The left overview panel of that direction's earlier draft was dropped; the behaviour it
carried lives in the matrix's own rows and inspector.

**Three departures from the drawn direction are deliberate, and this is where they are named.** The diagonal (clause 2):
the drawing asserts a rule no reader of the runtime applies, so the cell is drawn as the ordinary edge it is. The row's
control (clause 5): the drawing has none, and the owner approved a checkbox that gives a leaf persona its delegation tool
and moves the row up — so it stands on leaf rows alone, with visible text, and only ever sets. The inspector's missing
controls (clause 6): the fields the drawing toggles belong to other pages. The edge itself is edited where the drawing
edits it — one control in the inspector — and a press on a cell does what the drawing's own press does: it selects.

What it costs:

- **Two capability lists become screen-edited**, and REQ-CONFIG-464's line has one more named exception: a persona's
  `tools` from the leaf row's control and its `delegates_to` from the inspector's edge control. It stays whole where it
  governs: no role is created, renamed or deleted, `custom_tools`, `mcp_servers`, `mcp_tools` and every other capability
  list remain file-edited, no tool server and no hook is authored, and the Instructions category remains an inventory
  (REQ-CONFIG-276/277).
- **A promotion writes a declaration the file did not state.** Setting the delegation tool on a built-in leaf states its
  whole tool list, because the alternative — writing one name — would narrow the persona to that name. The file then says
  what the persona's tools are rather than leaving them to the built-in table, and the row states that the change is
  unsaved.
- **No demotion, and so no list a file never held.** Removing the delegation tool stays a file edit (clause 5): the act
  would otherwise pin a persona to a restated declaration the file never carried, and it is not what the owner approved.
- **The empty list is drawn, not hidden.** A topic that reads as "no permission" in most products is here "no
  restriction" (OQ-229): the cells, the row's count, the legend and the inspector all say so, and the edge control's first
  press is what turns the meaning into a stated list. A press that would empty the list is refused rather than converting
  the persona into one that may reach everything.
- **Disjoint cases on shared requirements (OQ-237).** On `REQ-CONFIG-464`, this directive makes a persona's `tools` and
  `delegates_to` screen-edited from the Delegation matrix, disjoint from `PD-CONFIG-001` (the Personas category's MCP
  grant fields), `PD-CONFIG-013` (`mcp_servers.web_search.url`) and `PD-CONFIG-015` (the Permissions page's per-role
  `permission_mode`, `read_only` and `can_publish_artifacts`), which clause 6 declares untouched here, and disjoint from
  `PD-WORKSPACE-002` (the per-file instruction switches). On `REQ-CONFIG-256` and `REQ-CONFIG-417`, the two lists join
  destination 1 through the role edits that requirement already carries, disjoint from `PD-CONFIG-003` (the two runtime
  timeouts), `PD-CONFIG-015` (the three per-role permission fields) and `PD-WORKSPACE-002` (`instructions.overrides`).

> **Narrows:** REQ-CONFIG-464
> **Extends:** REQ-CONFIG-256, REQ-CONFIG-417

*Raised by the owner, 2026-12-12, approving the `01-matrix-berechtigungsraster` direction of
`docs/design/mockup/settings-delegation/` for Settings › Delegation; logged as [R-151](../requests.md#r-151). Assigned
`PD-CONFIG-016` against this branch's base (`PD-CONFIG-014`): `PD-CONFIG-015` is the Permissions page's, on the slice
that lands first. Minted by the agent that built it under the owner's standing delegation
[R-098](../requests.md#r-098).*

*Revision 2, 2026-12-21: the owner asked for the worst Settings pages to be improved, "not sticking to bad specs", and
left the choice to the agent; logged as [RQ-20261221-XRG8TY](../request-records/rq-20261221-xrg8ty.md).
The matrix drew 180 cells for twelve personas, eleven of whose rows said only "leaf"; a cell could be read but not
edited, and the settings most people came for began 1,000 px below it. What this gives up: who may start whom is no
longer read across all personas in one table, and the file, the scope and the spawn aliases are no longer drawn on the
page. Demotion, refused before because it restates a built-in tool list in the file, is offered now: the Tools page pays
that same price for every other tool, and a switch that only goes on is not a switch.*
