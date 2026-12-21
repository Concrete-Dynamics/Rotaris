[Product directives](../directives.md) › PD-CONFIG-019

<a id="pd-config-019"></a>

### PD-CONFIG-019 — Settings › Tools is one checklist of every tool for the chosen persona, and states the run's policy once

1. **The board.** Settings › Tools SHALL open with the tool board: a chooser for the persona whose list is drawn; **the shelf**,
   the tool names a persona can be given; **the list**, the chosen persona's tools as the screen holds them, one card each;
   and the resolution line of clause 6. The page's existing surfaces SHALL stand beneath the board as they stand —
   MCP Servers with its web search panel, the code-intelligence card and the inbound switch, Hooks, and the Plugins
   note — and no surface is moved off the page. **Where the inventory tabs stand** (REQ-CONFIG-277, REQ-TOOLS-165):
   the **Tools** tab is drawn as the board's shelf, keeping its facts as the requirement states them — every built-in
   public tool name, sorted, source `built-in`, the implementing runtime target as the description — and gaining, for
   each entry, the state of clause 4 for the chosen persona; the **Instructions** tab stands on the Instructions page,
   where PD-CONFIG-017 put it; and **Plugins** stays the page's note naming the loader that does not exist
   (REQ-TOOLS-161). The direction's three tabs are therefore one shelf and two requirements' surfaces, and this sentence
   is the disposition.
2. **The shelf.** The shelf SHALL list the public tool names this build declares — REQ-TOOLS-001's closed vocabulary, the
   count read from the contract and never written as a literal — sorted by name, and SHALL add to it no source it cannot
   read: no server's discovered tools (clause 7), no name the contract does not declare. Each entry SHALL carry its
   description as REQ-CONFIG-277 fixes it — the runtime target behind the name, or the sentence that this build registers
   no executor for it (REQ-TOOLS-004) — so the shelf remains the Tools inventory it replaces rather than a second list
   of the same names. A name the chosen persona's list holds that the contract does not declare SHALL NOT be dropped
   from that list's cards: the card states that it is not one of this build's public names and it is kept as the file
   states it (REQ-CONFIG-318's discipline).
3. **The read side: the run's policy, named as the run's.** Every fact a card states about approval, network, roots or
   limits SHALL be **the run's**, and SHALL be named as the run's in the card's own text. The board SHALL offer **no
   control** over any of them and SHALL persist nothing per tool (clause 7): they are the run's, decided when the run
   starts from the configuration, and a control here would promise a per-tool value nothing stores. The four readouts
   SHALL be: the run's approval stage (`runtime.permission_mode`, REQ-CONFIG-105/109); the run's network egress with its
   two host lists (`runtime.network_egress_policy`, `runtime.network_allowed_hosts`, `runtime.network_denied_hosts`);
   the run's roots (`runtime.sandbox_writable_roots`, `runtime.additional_read_only_roots`,
   `runtime.allow_outside_workspace`, REQ-CONFIG-468); and the run's limits (`runtime.tool_call_timeout`,
   `runtime.approval_timeout_seconds`, REQ-CONFIG-115/126, zero shown as an unlimited wait). The three fields the
   snapshot's runtime projection does not carry today — `additional_read_only_roots`, `tool_call_timeout` and
   `approval_timeout_seconds` — SHALL join it as **read fields** (`ConfigSnapshot.runtime`), so the board composes none
   of the four itself; they SHALL NOT join REQ-CONFIG-256's written-key list, which stays exactly its sixteen keys,
   because this page writes none of them. **The direction is departed from deliberately and this clause is the
   departure:** it draws the four as per-tool controls, and its own `data-info-keys` annotate every one of them with
   run-wide keys — the annotation is the reading, and the drawing contradicted it. The four are readouts at the tool
   because the tool is where a reader asks whether it may run, not because the tool owns them.
4. **The states, read and never composed.** Each shelf entry and each list card SHALL state its state for the chosen
   persona from a closed set, each member a fact **the loader or the contract already reads**, never arithmetic this page
   invents (the precedent is PD-CONFIG-016's four role facts, projected by the snapshot loader with the surface
   composing none of them):
   - **in the list** — the name is in the persona's list as the screen holds it (REQ-CONFIG-101's `tools`; the pending
     edit of clause 5 counts as the screen holds it);
   - **no executor** — the name is declared and `TOOL_IMPLEMENTATIONS` registers no executor behind it, so no agent is
     offered it (REQ-TOOLS-004); `git_commit` is the one such name in this build;
   - **set on Delegation** — `delegate`: its presence in the list is the Delegation matrix's case (PD-CONFIG-016
     clause 5), and the board states where it is set and offers no add and no removal for it;
   - **a configured server's name** — a name the list holds that the configured tool servers declare (the MCP listing's
     rows): the run treats it as a carried server with REQ-MCP-039's move-it warning, and the card says so; the name is
     removable like any other, because it is a `tools` entry and not a carry decision;
   - **not a public name** — clause 2's last sentence.
   Where a state the direction drew has **no fact behind it in this build**, the board SHALL state it nowhere, and the
   fact SHALL be **demanded as a projection of the loader — never computed in the page** — before any surface states it:
   the inert grant (REQ-MCP-058) is today a process diagnostic of the run host's own `resolvePersonaMcp` and no
   snapshot fact, so `inerte Vergabe` is drawn nowhere and the projection is demanded here rather than composed below.
   The five words the direction drew, what each would mean, and whether the surface may state them at all are raised as
   [OQ-560](../../architecture/open-questions/71-spikes-and-later-questions-38.md#oq-560), which asks it and leaves the
   ruling out of this directive. `Server sperrt` (REQ-MCP-056's `disabled_tools`) and `als Server führen` as an **act**
   need a per-server tool listing this build has none of and stay unbuilt with clause 7.
5. **The write side: one act, through the store that exists.** The board's **one** authoring act SHALL be adding or
   removing a public tool name on the chosen persona's list. The act SHALL write `personas.<role>.tools` **whole** — the
   persona's declared list (`declaredToolsOf`: the stated list, else the built-in role's declaration) plus the added
   name or minus the removed one — because REQ-CONFIG-101 replaces a capability list wholesale and a partial write would
   state a set neither the file nor the screen meant. It SHALL travel as a role edit of destination 1 at the workspace
   scope (REQ-CONFIG-417, REQ-CONFIG-256, REQ-CONFIG-259; the per-field path's own default, REQ-CONFIG-463) through the
   **existing pending store and its one Save** — no second store, no second save, no immediate write — and Discard
   SHALL restore the last saved values (REQ-CONFIG-285: global, unconditional). The addition is what a drop on the list
   does and what a keyboard activation of the entry's control does; **both SHALL produce the same pending change** — one
   function's answer, not two implementations that agree — so pointer and keyboard are one act with two inputs.
   REQ-CONFIG-464 is **narrowed** for this case: "it never edits a role's tool … lists" no longer reaches a persona's
   `tools` list, exactly as PD-CONFIG-001 narrowed the same sentence for the MCP grant fields. Everything else there
   governs verbatim: no role and no tool server is created, duplicated, renamed or removed, `custom_tools`, `mcp_servers`,
   `mcp_tools`, `tool_restrictions` and every server-side tool map stay file-edited, and the empty states still name the
   file. **The delimitation against PD-CONFIG-016's write path**: that directive's one control sets the delegation tool
   on a leaf row of the Delegation matrix and refuses demotion; this board's act is every *other* name's presence, and
   it neither sets nor clears `delegate`. The two cases are disjoint: the delegation tool's presence is the matrix's,
   every other tool's presence is this board's.
6. **The resolution line, from sources that exist.** Beneath the workbench the board SHALL state the counts it can read
   and no others: the chosen persona's declared tools (the declared list's size, as the screen holds it); the public
   names this build declares (the contract's count); how many of the declared names hold no executor; and how many tool
   servers are configured (the MCP listing's rows). It SHALL draw **no** figure of callable tools, no count of clamped
   delegations and no resolution-warning count: nothing in this build resolves a persona's callable surface for a screen,
   and a figure nothing writes is the claim this repository refuses. The direction's drawn numbers (31 cards, 13 built-in,
   14 + 2 declared, 19/24, 30 callable) match **no source**: they are departed from, and the figures drawn are the ones
   read from the contract, the snapshot and the MCP listing.
7. **What is not built, named.** This is the list, and each member is a thing the direction draws and this build does
   not: **per-tool persistence** — no configuration key per tool, no stored per-tool value (clause 3's four readouts);
   **the live listing** — the shelf draws the declared vocabulary, never a server's currently discovered tools;
   **server leadership** — nothing turns a tool name into a tool server, and REQ-MCP-039's case is stated, not offered
   **the cap writer** — no figure of delegation-clamped tools, because nothing counts them (clause 6);
   **tool names in the settings** — no edit of any tool-name-keyed map reaches this page: `mcp_tools`' per-server grant
   lists are the Personas category's (PD-CONFIG-001), `tool_restrictions` is REQ-CONFIG-103's and the Delegation page's
   readout, and a server's `disabled_tools` and `tool_name_map` are file edits, so the board writes no name into a map
   and only ever the persona's plain list. The board SHALL say in words which of these is not built, where a reader of
   the direction would look for it, rather than letting an absent control read as an oversight.
8. **Operating duties.** Every deposit SHALL have a **keyboard path**: each shelf entry's add is a control reachable by
   the tab sequence carrying an accessible name that identifies the tool and the persona (`Add <tool> to <persona>`), and
   the drag route, where drawn, is the same act's second input — the repository's own rule for a drop elsewhere
   (REQ-TRACE-484: dragging SHALL have a keyboard counterpart; REQ-TRACE-390: the move a drop makes SHALL also be
   available from the keyboard). If drag is not drawn, the control alone is the whole path and this sentence says so.
   Every card of the list SHALL carry its own **removal**, keyboard-reachable and named (`Remove <tool> from <persona>`).
   While a list edit stands unsaved, the board SHALL **name the persona** it belongs to — "unsaved: <persona>'s tool
   list" — and where the store holds list edits at more than one persona it SHALL name every persona it holds one for:
   a mark on the chosen persona's card cannot be read once the chooser moves. **The persona switch with an open change
   is answered here**: switching SHALL neither discard nor hide any list edit, because the store is keyed by role; the
   guard of REQ-CONFIG-287 does not fire — its three moments are leaving Settings, the workspace chooser and a
   user-initiated close, and the switch is Settings-to-Settings and free — and clause 8's naming keeps the edit's owner
   readable across the switch. **Discard stays global** (REQ-CONFIG-285): no per-persona discard is offered, and Save
   writes every persona's edits it holds in one payload, because there is one save bar and it cannot be split.
9. **Inbound MCP surface.** Evaluated under [R-135](../requests.md#r-135): no new command family, no `session.*`
   command and no `session.start` field is added — the writes travel as the desktop save that already exists — and no
   new configuration key is added, so `config` stays `withheld` in `packages/contracts/src/inbound-ledger.ts`
   (REQ-MCP-124).

10. **One checklist** *(revision 2, 2026-12-21; it replaces clauses 1, 2, 4, 6 and 7, clause 3's place at every card and
    clause 8's drag, add and removal controls. Clause 3's four facts, clause 5's whole-list write and clause 8's naming
    of the persona an unsaved change belongs to govern as written)*. Settings › Tools SHALL draw, for the chosen persona,
    each public tool name once, in groups by what it is for, with **one checkbox that is both its state and its act** and
    a short sentence of what the tool does. The runtime target is drawn while the page explains (`PD-CONFIG-012`
    clause 4).
    - `delegate` is a tool like any other here. Delegation writes the same list at the same scope, so the two pages
      cannot disagree. This replaces clause 5's delimitation against `PD-CONFIG-016`.
    - A name with no executor (REQ-TOOLS-004) says it is not available and is not offered; where a file lists it, it can
      be switched off.
    - A listed name that is no public tool, a tool server's name among them (REQ-MCP-039), stays visible and removable.
    - The last tool SHALL NOT be switched off, and its row says why: an empty list states nothing, so a built-in persona
      would get its built-in tools back. A persona saved with no tools can give up the first one it was given.
    - A list that is again what the configuration holds SHALL be no edit: the form is clean and Save writes nothing.
    - The run's four facts SHALL be stated once, beneath the groups, with the way to Permissions, which sets the first three but
      for the read-only folders; those and the time limits are set in the file.

**Why, and what it costs.** The owner chose the `04-entwurf` direction of `docs/design/mockup/settings-tools/`
([R-157](../requests.md#r-157)): the tool shelf on one side, the chosen persona's list on the other, arranged by
hand. The flow it serves exists end to end in the mechanism — a persona declares tools (REQ-CONFIG-101), the run host
resolves and narrows them (REQ-TOOLS-002, REQ-MCP-055..061) — and the settings screen declined to edit that list on
purpose (REQ-CONFIG-464). The flow therefore ended in a hand edit of `personas.<role>.tools`, a YAML list the user had
to find by name. The owner is overriding that boundary knowingly, for the same field PD-CONFIG-016 already narrows a
second case of.

What it costs:

- **One act, not two.** Adding is a deposit and removing is a card's own act, but both reach the user through whichever
  input they use, and both write the list whole; there is no third gesture, no per-tool setting, and no second save.
- **The list is restated when the file states none.** Adding a name to a persona whose file declares no `tools` writes
  the whole built-in declaration plus the name, and removing one writes it minus the name — the file then says what the
  persona's tools are rather than leaving them to the built-in table. It is the price of a removal that must be able to
  mean anything at all, and it is the price PD-CONFIG-016 already paid for a promotion. The card states that the change
  is unsaved until Save.
- **The run's policy is repeated at every card.** Four readouts the file holds once are drawn at each card, because the
  card is where the question is asked; the alternative — a control per tool — is what the direction drew and what
  nothing stores.
- **The numbers are fewer than drawn.** No callable figure, no clamped figure, no warning count: a reader who wants the
  full resolution reads it in the run, and the board says so rather than drawing a plausible arithmetic.
- **`delegate` has no control here.** The delegation tool is set on Delegation (PD-CONFIG-016) and this board neither
  adds nor removes it; a user who wants a leaf persona's delegation tool taken away still edits the file, as that
  directive already says.
- **The snapshot grows three read fields.** `ConfigSnapshot.runtime` carries `additional_read_only_roots`,
  `tool_call_timeout` and `approval_timeout_seconds` for readers; REQ-CONFIG-256's written-key list is untouched, so no
  new key becomes screen-writable by this change.
- **Disjoint cases on shared requirements (OQ-237).** On `REQ-CONFIG-464`, this directive makes a persona's `tools` list
  screen-edited **for every name but the delegation tool** — disjoint from PD-CONFIG-001 (the Personas category's MCP
  grant fields), PD-CONFIG-013 (`mcp_servers.web_search.url`), PD-CONFIG-015 (the per-role permission fields),
  PD-CONFIG-016 (the delegation tool's presence and `delegates_to`), PD-CONFIG-017 (the three prompt fields) and
  PD-WORKSPACE-002 (the per-file instruction switches). On `REQ-CONFIG-256` and `REQ-CONFIG-417`, the list joins
  destination 1 through the role edits those requirements already carry, which PD-CONFIG-016 established — this
  directive adds no second path and names no overlap. On `REQ-CONFIG-277` and `REQ-TOOLS-165`, the Tools inventory tab
  is drawn as the board's shelf with the chosen persona's state beside each entry, disjoint from the Instructions and
  Plugins tabs' dispositions above it.

> **Narrows:** REQ-CONFIG-464
> **Extends:** REQ-CONFIG-277, REQ-TOOLS-165

*Raised by the owner, 2026-12-13, choosing the `04-entwurf` direction of `docs/design/mockup/settings-tools/` for
Settings › Tools; logged as [R-157](../requests.md#r-157). Assigned `PD-CONFIG-019` against this branch's base
(`PD-CONFIG-018`): no other slice holds a CONFIG number. The Git slice's request row also holds `R-157` — and its
open question `OQ-560` — on `feat/ui-git`, which has not landed; whichever of the two lands second takes the next free
identifier, as this repository's landing-order rule provides. Minted by the agent that built it under the owner's
standing delegation [R-098](../requests.md#r-098).*

*Revision 2, 2026-12-21: the owner asked for the worst Settings pages to be improved, "not sticking to bad specs", and
left the choice to the agent; logged as [RQ-20261221-XRG8TY](../request-records/rq-20261221-xrg8ty.md).
The board drew every listed name twice, as a shelf entry and as a card, repeated the same four policy lines on each of
seventeen cards, and described a tool by its internal symbol. What this gives up: the drag, the list's order in the
file, which means nothing to a run, and the figures of clause 6 but the persona's own count.*
