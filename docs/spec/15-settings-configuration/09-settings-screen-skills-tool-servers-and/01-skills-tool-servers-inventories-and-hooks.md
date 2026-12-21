# Settings and Configuration — Settings screen: skills, tool servers and inventories — Skills, tool servers, inventories and hooks

Part 1 of 2 of [domain 15's skills, tool servers and inventories part](../09-settings-screen-skills-tool-servers-and.md), which indexes every part. Defines REQ-CONFIG-342 – REQ-CONFIG-366 and REQ-CONFIG-464.

### Settings screen: skills, tool servers and inventories

- **REQ-CONFIG-342** — The Skills category's master switch sits in the card header, defaults to on, and carries an accessible description saying that the switch settles whether portable skills are attached to agents at the point of **creation**.
- **REQ-CONFIG-343** — The skill table has seven columns: Skill, Source, Path, Trigger, Invocation, Load, Description, which are REQ-WORKSPACE-067's columns with its per-row invocation selector drawn as a column (accepted amendment 2026-09-27, ESC-38). The description is also exposed as a tooltip. The empty state states that no portable skills were discovered.
- **REQ-CONFIG-344** — Skill policy labels differ from the persisted tokens and the persisted token is what is written. Load: displayed `on-demand` → stored `name-only`; `always` → `on`; `manual only` → `user-invocable-only`; `hidden` → `off`. Trigger: displayed `default (both)` → stored `default`; `manual only` → `manual-only`; `auto only` → `auto-only`. Persisting a display label instead of its token would produce unreadable configuration.
- **REQ-CONFIG-345** — Each skill selector carries an accessible name identifying it as that skill's invocation policy or load policy and naming the skill. A stored value outside the vocabularies of REQ-CONFIG-167 and REQ-CONFIG-168 is handled by the general rule of REQ-CONFIG-318: it is **appended to the selector's options and shown as the current selection**, never left as an empty selection and never quietly replaced by the first option. A selector therefore always displays the policy actually stored, and re-saving without touching it cannot silently rewrite a value the product does not recognize.
- **REQ-CONFIG-346** — At the minimum window size, the Trigger and Load selectors must be fully readable: their column widths are at least their natural size and **no policy name is elided**.
- **REQ-CONFIG-347** — When a skill's name collides across scopes, the Source cell is annotated with an information marker and its tooltip discloses that the workspace copy wins and lists the ignored duplicate paths, one per line.
- **REQ-CONFIG-348** — The MCP Servers category shows one row per configured server: a health indicator, the server name and transport, a description, its provenance, and an enable toggle. The health indicator pulses only while a check is in flight, and its tooltip carries the health detail or, failing that, the health word.
- **REQ-CONFIG-349** — A server's enable toggle is initialized from "enabled **and** available" and is **disabled entirely when the server is unavailable**, with a tooltip stating that the command was not found on the executable search path. Toggling a server off records both the disabled state and a marker that the value was overridden for this session, distinct from the configured value.
- **REQ-CONFIG-350** — With no servers, a compact empty state names the configuration file as the place tool servers are declared. **The screen enables and disables servers but does not create, edit or remove them**; registering a new tool server is a file edit. This is a deliberate boundary and not a gap: a tool-server declaration carries a command line or an address and is reviewed as configuration, alongside the hook commands the screen also declines to author (REQ-CONFIG-464).
  > **Narrowed by [`PD-CONFIG-013`](../../../product/directives/pd-config-013.md#pd-config-013), 2026-11-21.** The screen writes one address: the web search panel persists `mcp_servers.web_search.url`, that field of that entry alone, for the provider the user chooses. It still creates and removes no tool server, and writes no other entry's address, command line, headers or env.
- **REQ-CONFIG-464** — The settings screen **edits values; it does not author configuration objects**. It never creates, duplicates, renames or deletes a role; it never edits a role's tool, delegation, custom-tool or tool-server lists, so the Tools column stays read-only (REQ-CONFIG-338); it never creates or removes a tool server (REQ-CONFIG-350) or a lifecycle hook; and it offers no per-file switch over individual instruction files, the Instructions category remaining a read-only inventory (REQ-CONFIG-276, REQ-CONFIG-277). Each of those is a configuration-file edit, and the empty states name the file that has to be edited (REQ-CONFIG-437). The screen's own scope is the enumerable value set of REQ-CONFIG-417 destination 1 plus the immediate preferences.
  > **Narrowed by [`PD-CONFIG-001`](../../../product/directives/pd-config-001.md#pd-config-001), 2026-09-14.** "A role's
  > tool … lists" no longer reaches the role's MCP grant fields: the Personas category edits
  > `mcp_tools` (and the role's `mcp_servers` list where a carry decision moves) through the Tools
  > cell's grant editor, writing an overlay into the selected scope. Everything else here governs
  > verbatim — no role is created or removed, no server is created or removed (REQ-CONFIG-350),
  > `tools:`, `delegates_to` and `custom_tools` stay file-edited, and the write remains an overlay on
  > files the user owns (REQ-CONFIG-477), never a move into an application-owned store.

  > **Narrowed by [`PD-WORKSPACE-002`](../../../product/directives/pd-workspace-002.md#pd-workspace-002), 2026-09-21.** "No per-file switch over
  > individual instruction files" is stated here on the ground it
  > names — "the Instructions category remaining a read-only inventory (REQ-CONFIG-276, REQ-CONFIG-277)" —
  > and that directive narrows those two, so the clause stops governing with them: the Instructions
  > category edits the per-file `instructions.overrides` policy through each row's switch, writing a
  > sparse overlay into the workspace file. Everything else here governs verbatim — the category
  > still creates, renames and deletes nothing, and the empty states still name the files to edit. This case is
  > disjoint from `PD-CONFIG-001`'s above, the MCP-grant fields.
  > *(Written as a cross-reference until 2026-10-13, headed "The instruction-file clause follows", and labelled under
  > [OQ-237](../../../architecture/open-questions.md), which admits two narrowing directives on one requirement. The reason it
  > gave for naming the narrowing at REQ-CONFIG-276 and REQ-CONFIG-277 and not here no longer holds:* "The register names
  > the narrowing at REQ-CONFIG-276 and REQ-CONFIG-277 and not here, because one requirement carries one narrowing
  > directive and `PD-CONFIG-001` above already holds this one."*)*

  > **Narrowed by [`PD-CONFIG-013`](../../../product/directives/pd-config-013.md#pd-config-013), 2026-11-21.** "It never creates or removes a tool server" stands; the web search panel now writes the built-in `web_search` entry's `url` field into the selected scope, through the scoped per-field write path.
  > **Narrowed by [`PD-CONFIG-015`](../../../product/directives/pd-config-015.md#pd-config-015), 2026-12-12.** Settings › Permissions edits per-role `permission_mode`, `read_only` and `can_publish_artifacts` inline under destination 1; roles are still never created, renamed or deleted. Disjoint from `PD-CONFIG-001`, `PD-WORKSPACE-002` and `PD-CONFIG-013`.
  >
  > **Narrowed by [`PD-CONFIG-016`](../../../product/directives/pd-config-016.md#pd-config-016), 2026-12-12.** "It never edits a
  > role's tool … lists" no longer reaches a persona's `tools` and `delegates_to`: Settings › Delegation's matrix states the
  > delegation tool of a leaf persona, and its inspector states that persona's target list, each written WHOLE through
  > destination 1.
  > Everything else here governs verbatim — no role is created, duplicated, renamed or deleted, `custom_tools`, `mcp_servers`
  > and `mcp_tools` stay file-edited, no tool server and no hook is authored, and the empty states still name the file to edit.
  > This case is disjoint from `PD-CONFIG-001`'s (the MCP grant fields), `PD-CONFIG-013`'s (one tool server's address),
  > `PD-CONFIG-015`'s (the per-role permission fields) and `PD-WORKSPACE-002`'s (the per-file instruction switches) above.
  > *Revision 2, 2026-12-21: the delegation tool can also be removed, by the persona's switch.*
  >
  > **Narrowed by [`PD-CONFIG-017`](../../../product/directives/pd-config-017.md#pd-config-017), 2026-12-12.** A persona's
  > `system_prompt`, `system_prompt_file` and `model_family_variants` (`REQ-CONFIG-100`) join the screen's scope from
  > Settings › Instructions' stage 1, the inventory here being that page's third stage; every other exclusion stands verbatim.
  > Disjoint from `PD-CONFIG-001`, `PD-CONFIG-013`, `PD-CONFIG-015`, `PD-CONFIG-016` and `PD-WORKSPACE-002`.
  >
  > **Narrowed by [`PD-CONFIG-019`](../../../product/directives/pd-config-019.md#pd-config-019), 2026-12-13.** "It never edits a
  > role's tool … lists" no longer reaches a persona's `tools` list either: Settings › Tools' board adds and removes a public
  > tool name on the chosen persona's list and writes the list WHOLE at the workspace scope through destination 1. That
  > board neither adds nor removes `delegate` — the delegation tool is the Delegation matrix's case (`PD-CONFIG-016`) — and
  > every other exclusion here stands verbatim: no role, tool server or hook is created, renamed or removed, `custom_tools`,
  > `mcp_servers`, `mcp_tools` and `tool_restrictions` stay file-edited, and the empty states still name the file. Disjoint
  > from `PD-CONFIG-001`, `PD-CONFIG-013`, `PD-CONFIG-015`, `PD-CONFIG-016`, `PD-CONFIG-017` and `PD-WORKSPACE-002`.
  > *Revision 2, 2026-12-21: `delegate` is switched on the Tools page like any other name.*
  >
  > **Extended by [`PD-CONFIG-018`](../../../product/directives/pd-config-018.md#pd-config-018), 2026-12-12:** `verifier:` joins what this screen declines to author; disjoint from the directives above.

- **REQ-CONFIG-351** — The category header offers a status probe whose accessible description states that it probes every configured server. It is enabled **only when a configuration service is available**.
- **REQ-CONFIG-352** — The probe partitions servers before probing: a server that is **not available** is marked unreachable immediately with the detail that its command was not found on the executable search path, and **is never probed**; a server that is available and present in the configuration's server map is marked as checking and added to the probe set; a server that is available but absent from the map is left untouched. If the probe set ends up empty the action returns **without disabling the button**, so it stays usable when there is nothing to probe. A probe already in flight prevents a second one from starting, so repeated clicks cannot start two.
- **REQ-CONFIG-353** — Per-server results map to healthy or unreachable with the error string as detail, and a discovered tool count carried through only when it is an integer (otherwise absent). When the probe finishes, the action is re-enabled if a service still exists. The observable health vocabulary is exactly `unknown`, `checking`, `healthy`, `unreachable`.

### Settings screen: lifecycle hooks surface

- **REQ-CONFIG-354** — The hooks table shows five columns — Hook, Event, Matches, Source, Status — and is **hierarchical**: top-level rows are agent groups and child rows are individual hooks. After every rebuild the tree is fully expanded and columns are sized to content.
- **REQ-CONFIG-355** — **A hook's command is never shown in the table.** The author of a workspace hook is whoever authored the repository, so the command text is revealed only in a review dialog the user chooses to open.
- **REQ-CONFIG-356** — The command-viewing action starts disabled with a reason directing the user to select a hook, and is enabled only when **exactly one** row is selected and it carries a non-empty command. The dialog renders the command as **plain text**, never as rich text — a hook command must never be interpreted as markup.
- **REQ-CONFIG-357** — An agent group row shows the group label with an empty event and matcher, a source reading as the global runtime policy, and an empty status; it is checkable and its tooltip states that it controls that agent's hooks **for future sessions**.
- **REQ-CONFIG-358** — A hook row shows its name, event, matcher (or a phrase meaning "every matching call" when the matcher is empty), scope label and status. A hook is checkable **only when it is compatible**; an incompatible hook renders without a checkbox, and the status column's tooltip carries the compatibility reason, defaulting to a statement that it runs during future sessions.
- **REQ-CONFIG-359** — Hook status is evaluated in this precedence order and the order is load-bearing: superseded by a higher-precedence scope → superseded, naming the scope that replaced it and carrying no checkbox (REQ-CONFIG-153); not compatible → inactive with the compatibility reason; the agent group disabled → disabled by agent; the hook itself disabled → disabled; not yet allowed → blocked pending review; otherwise → active. An incompatible hook inside a disabled group therefore reports inactive, not disabled-by-agent, and a superseded hook reports superseded whatever else is true of it.
- **REQ-CONFIG-360** — Hook and group checkboxes write to an **external hook policy store immediately**: they are outside the Settings save/discard lifecycle, Save is not involved, and Discard will not undo them.
- **REQ-CONFIG-361** — A hook or group checkbox that the user changes is committed immediately (REQ-CONFIG-360). Nothing else writes: a check state that changes while the table is being repopulated, a change in any column other than the checkbox column, and a row whose identity cannot be read all leave the stored policy untouched. After the commit the table shows the value the user set, neither losing nor reversing it.
- **REQ-CONFIG-362** — The hooks surface rebuilds **only when the underlying hook summary actually changed**; rebuilding on unrelated status refreshes would discard wherever the user had scrolled to. When no configuration or no workspace is available the summary is empty.
- **REQ-CONFIG-363** — The hook summary is readable from outside the screen, recomputes lazily when nothing is cached, and always yields an empty summary rather than nothing. It must be externally invalidatable so a notification action elsewhere can force a refresh.
- **REQ-CONFIG-364** — The hooks empty state states that no compatible hooks are available and names both places hooks may be declared (the external client's global settings and the product's own configuration file). It is keyed on **hooks**, not on groups: a workspace with agent groups but no hooks still shows it.
- **REQ-CONFIG-365** — The trust status label is the status text followed by an external notice when one exists — except that a notice meaning only "the external client declares no hooks" is suppressed as noise.
- **REQ-CONFIG-366** — The workspace-hook review action is enabled only when the summary has items pending review; while disabled, the stated reason is that the workspace contributes no hooks of its own for review. Opening the review dialog is the host's responsibility; the screen only states the intent.
