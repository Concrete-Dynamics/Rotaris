[Product directives](../directives.md) › PD-CONFIG-017

<a id="pd-config-017"></a>

### PD-CONFIG-017 — Settings › Instructions answers what an agent is told, then edits a role's prompt text, its prompt-file path and its model-family variants

*Revision 2 (2026-12-22, [RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md)) — the heading and clauses 1, 2
and 9, each marked. Revision 1 is quoted where it is replaced.*

1. **What an agent is told — revision 2.** Settings › Instructions SHALL open with a line naming, for the persona it
   selects, the parts the engine assembles, in their order — role prompt, playbook, instruction files, skills, the note
   about Rotaris's own folders.
   - Each part carries what the settings select for it and a jump to its section. Then, for the entry persona, the
     session goal, MCP tools and the run override; for any other persona, MCP tools.
   - For Intent Classifier, which sorts each task before a run with Rotaris's own fixed prompt, the line says that none
     of these parts reach it.
   - The sections follow as Instruction files, Skills, Role prompt, Playbook.
   - Each instruction file states what the settings make of it — Used, Off, Replaced by {file}, Not used — and marks a
     pending switch as unsaved, whatever the outcome. It never states that a run read the file.
   - A part states only what the snapshot or the contract holds.

   > *Revision 1 said, and no longer governs:* "**The flow.** Settings › Instructions SHALL open with the six stages in the
   > order the engine assembles an agent's system prompt: **(1) the role's system prompt**, **(2) its playbook cell**,
   > **(3) the workspace context** (the instruction files of `REQ-WORKSPACE-060`), **(4) the skill catalogue and the
   > force-loaded skill bodies**, **(5) persona memory**, and **(6) the product statement with the run override** — the
   > last always-active context unit (`PD-TOOLS-012` revision 2), after which the MCP section (`REQ-MCP-101`) and the run
   > override layer (`REQ-ORCH-025`) follow the role's instructions where either applies. Each stage SHALL state only what
   > the configuration snapshot or the contract holds for it."
2. **One section edits, and it is the Role prompt section — revision 2.** The section SHALL carry the one edit surface
   this page adds, writing three fields of the role the page's line selects — `personas.<role>.system_prompt`,
   `personas.<role>.system_prompt_file` and `personas.<role>.model_family_variants` (`REQ-CONFIG-100`). No other section
   authors configuration: the Instruction files section keeps the per-file switches `PD-WORKSPACE-002` gave the
   Instructions inventory, and the Skills section keeps the skill policy `ADR-0063` gave the Skills part. For Intent
   Classifier the section offers no editor and says that no text or file set here is read.

   > *Revision 1 said, and no longer governs:* "**One stage edits, and it is stage 1.** The stage SHALL carry the one edit
   > surface this page adds, writing three fields of the role its picker selects … No other stage of the flow authors
   > configuration: stage 3 keeps the per-file switches … and stage 4 keeps the skill policy … The flow moves no control
   > and adds one."
3. **The source precedence, as the run host resolves it.** A source control SHALL offer *Built in*, *File* and *Inline*, and
   the page SHALL state the order the runtime applies: a **non-empty inline prompt wins**, else the **prompt file**, else
   the **built-in role's prompt**. *Built in* writes no prompt (both keys removed). *File* states the path and removes the
   inline prompt, and is **refused in words** where no path is stated. *Inline* keeps the text already typed, and is
   **refused in words** where there is none (clause 4).
4. **An empty inline prompt is a refusal, never a stored fallback.** The run host reads a falsy `system_prompt` as
   unstated and falls through to `system_prompt_file`, so a stored empty string would leave this page drawing *Inline*
   while the agent received the file. The surface SHALL therefore (a) refuse a press on *Inline* while the text is empty,
   stating the reason in the document, and (b) treat **emptying** the text as the act that removes the inline prompt — the
   key is deleted, the sentence says so, and the source falls back to the file or the built-in prompt. A stated
   `system_prompt` SHALL never be empty: the save payload refuses one rather than carrying it.
5. **The path is a value, not a file.** `system_prompt_file` SHALL be written as the path string the user states, relative
   to the project folder or absolute. The surface never reads, creates, copies or deletes a file it names, and says so
   beneath the field. Authoring prompt files is another act and is not this page's.
6. **`model_family_variants` is stored, and no effect is claimed for it.** The map SHALL be written WHOLE — a map a
   configuration replaces wholesale, so a partial overlay would state a map neither the file nor the screen meant — and
   the surface SHALL state that it is stored and that **no reader in this build appends a variant to a prompt**. `REQ-CONFIG-100`
   states the appending behaviour faithfully; the reader is owed and is not built, and a surface may claim only what the
   runtime does. A map the screen has emptied SHALL remove the key where no lower layer states one, and SHALL be written as
   the empty map where one does, because an empty map clears that layer's.
7. **Persistence.** The three fields join destination 1 as role edits (`REQ-CONFIG-256`, `REQ-CONFIG-417`): they defer to
   Save, revert on Discard (`REQ-CONFIG-285`), rebase per field across unrelated reloads (`REQ-CONFIG-419`), and are written
   sparsely into the scope the page's own scope control shows — the workspace file by default (`REQ-CONFIG-259`,
   `REQ-CONFIG-463`), removing a key returned to its default where no lower layer states it (`REQ-CONFIG-053`).
8. **The master switch stays a file edit.** `inject_agents_md` (`REQ-WORKSPACE-048`) is not carried as a control: the page
   keeps saying in words that injection is off and which file turns it back on, and the desktop save does not write the key
   (`REQ-CONFIG-256`). The drawn direction's own per-file switches are those of `PD-WORKSPACE-002` and are not this field.
9. **Persona memory is not drawn — revision 2.** Nothing in this build appends persona memory to a prompt, so the page
   names no part for it.

   > *Revision 1 said, and no longer governs:* "**Persona memory is named as a reserved slot.** Stage 5 SHALL state that
   > nothing in this build appends persona memory to a prompt, instead of drawing a figure or an activity mark the
   > configuration does not hold."
10. **What the drawn direction asks for and this page does not build.** Each is named rather than drawn: the effective
    footprint bar and the per-stage size and share figures (the snapshot carries no byte or token count), a *Locked* mark
    for a machine-wide instruction file (a source label, not a state the loader reports), an *In progress* mark on the edited
    stage (there is no such state), and the reload and *include file* buttons of the direction's control strip (a re-read is
    the page's own reload, and authoring a file is not this page's act).
11. **Inbound MCP surface.** Evaluated under [R-135](../requests.md#r-135): no new command family and no new `session.*`
    command or `session.start` field is added — the writes travel as the desktop save that already exists (`REQ-CONFIG-256`),
    so `config` stays `withheld` in `packages/contracts/src/inbound-ledger.ts` (`REQ-MCP-124`).

**Why, and what it costs.** The owner approved the `04-entwurf` direction of `docs/design/mockup/settings-instructions/` for
Settings › Instructions ([R-154](../requests.md#r-154)): the ordered flow of the prompt assembly, so an operator can see what an
agent is given and in what order, with the one part they can change — the role's own prompt — editable in place instead of
buried in a YAML file. The inventory the page already held becomes stage 3 of that flow; nothing it did is lost.

What it costs:

- **Three persona fields become screen-edited.** They are the first *prompt* values the desktop save writes, and
  `REQ-CONFIG-464`'s line has one more named exception beside `PD-CONFIG-015`'s and `PD-CONFIG-016`'s. Roles are still never
  created, renamed or deleted, and no other persona key moves.
- **A stored map nothing reads.** `model_family_variants` is written and no reader exists in this build; the directive says
  so and the surface claims no effect, rather than a page implying a behaviour the runtime does not have.
- **One refusal, stated.** An empty inline prompt is refused and its removal stated, because the runtime's own truthiness
  test would otherwise make the page lie about which prompt the agent receives.
- **Disjoint cases on shared requirements (OQ-237).** On `REQ-CONFIG-464`, the three prompt fields become screen-edited
  from Settings › Instructions, disjoint from `PD-CONFIG-001` (the Personas category's MCP grant fields), `PD-CONFIG-013`
  (`mcp_servers.web_search.url`), `PD-CONFIG-015` (the per-role permission fields), `PD-CONFIG-016` (a persona's `tools` and
  `delegates_to`) and `PD-WORKSPACE-002` (the per-file instruction switches). On `REQ-CONFIG-256` and `REQ-CONFIG-417`, the
  same three fields join destination 1 through the role edits those requirements already carry, disjoint from
  `PD-CONFIG-003` (the two runtime timeouts), `PD-CONFIG-006` (immediate MCP server enable), `PD-CONFIG-015`, `PD-CONFIG-016`
  and `PD-WORKSPACE-002`.

**Why revision 2, and what it costs.** The owner asked for Instructions to be rethought and chose the first of three drawn
proposals, "answers first". The instruction files began about 930 px down a 741 px pane, and nothing said that
`AGENTS.override.md` replaces `AGENTS.md`. The page now opens on what a persona is told and in what order, and each file
says what the settings make of it; whether a run could read the file the page cannot know, so it does not say. The
playbook catalogue joins the playbook it describes (`PD-CONFIG-011` revision 2, `PD-CONFIG-012` revision 4). What it
costs:

- **The page is ordered unlike the prompt**: the files and skills, which a reader changes most, stand before the role
  prompt and the playbook. The line at the top states the prompt's order, and it is the only place that does.
- **The six-stage drawing goes**, with the persona-memory stage and the side panel; their facts move to the line, the
  section heads and the role prompt's facts line.
- **A configuration that did not load** shows its error and lists the files as not used, rather than as switched on.
- **Disjoint cases on shared requirements (OQ-237).** On `REQ-CONFIG-276`, the Instructions inventory gains a column
  stating what the settings make of each file, disjoint from `PD-WORKSPACE-002`'s per-file switch column. On
  `REQ-CONFIG-277` the inventory's contents stand and this revision adds each file's outcome beside them, as
  `PD-WORKSPACE-002` and `PD-CONFIG-019` leave room for. Inbound MCP surface, under [R-135](../requests.md#r-135): no
  command is added, and `config` stays `withheld` (REQ-MCP-124).

> **Narrows:** REQ-CONFIG-464, REQ-CONFIG-276
> **Extends:** REQ-CONFIG-256, REQ-CONFIG-417, REQ-CONFIG-277

The case narrowed on REQ-CONFIG-276 (revision 2), stated exhaustively: the Instructions inventory renders a column "By
settings" beside the per-file switch, holding Used, Off, Replaced by {file} or Not used; Plugins and Tools, and the
empty state, govern as written.

*Raised by the owner, 2026-12-12, approving the `04-entwurf` direction of `docs/design/mockup/settings-instructions/` for
Settings › Instructions; logged as [R-154](../requests.md#r-154). Assigned `PD-CONFIG-017` against this branch's base
(`PD-CONFIG-016`). Minted by the agent that built it under the owner's standing delegation [R-098](../requests.md#r-098).*

*Revision 2, 2026-12-22: the owner chose Instructions proposal 1; logged as
[RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md).*
