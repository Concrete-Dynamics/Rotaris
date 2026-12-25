# Product directives

Behaviour decided by the product owner. **These govern over every requirement they name** — see
[`README.md`](README.md) for the precedence rule, the classification that routes a request here
rather than to an open question or an escalation, and the obligations a directive puts on the commit
that writes it.

- Identifiers: `PD-<DOMAIN>-<NNN>`, `<DOMAIN>` taken from the specification domain that owns the
  behaviour. Stable, permanent, contiguous from 1 per domain, never renumbered and never reused.
- Every directive states a **disposition** against live requirements, and every requirement it
  supersedes, narrows or extends carries a back-pointer at its own definition in `docs/spec/`.
- Parsed by `tools/symbol-artifact/generate.mjs`. A disposition naming an identifier the
  specification does not define fails `pnpm check`.

## Count

**Two hundred and one.** The count here is the number of entries below, written nowhere else so that it cannot go
stale. A **revised** directive keeps its number and does not add to it (`README.md`: "a changed
directive gets a new revision, not a new number"); `PD-CHAT-004` is at revision 4.

---

## The entries

Each directive is its own file in [`directives/`](directives/), named by its anchor (`pd-<domain>-<nnn>.md`), since
2026-10-26: this register was one file of 9,904 lines until then, and was split verbatim so that an agent can load the
directive it needs without the whole register ([the document budget](../README.md#the-document-budget)). An entry keeps
its anchor, its heading and its text; only the `---` rules that separated the entries were dropped. A new directive is
a new file of the same shape and a row in its domain's table below; a link to it reads
`directives/pd-<domain>-<nnn>.md#pd-<domain>-<nnn>`.

### CHAT

| Directive | What it decides |
|---|---|
| [PD-CHAT-001](directives/pd-chat-001.md) | the composer's selector chips open their alternatives in a press-revealed popover |
| [PD-CHAT-002](directives/pd-chat-002.md) | structured questions present an auto-opened, docked all-in-one form and a rendered transcript summary |
| [PD-CHAT-003](directives/pd-chat-003.md) | transcript row density follows the design material's compact flow |
| [PD-CHAT-004](directives/pd-chat-004.md) | an agent's uninterrupted work draws as one activity line that updates in place |
| [PD-CHAT-005](directives/pd-chat-005.md) | a row names its agent by colour, and a delegated agent's rows sit one step in |
| [PD-CHAT-006](directives/pd-chat-006.md) | a row still being written draws no animated indicator of its own |
| [PD-CHAT-007](directives/pd-chat-007.md) | every queued prompt belongs to a session |
| [PD-CHAT-008](directives/pd-chat-008.md) | the run timer counts from the newest row the run produced |
| [PD-CHAT-009](directives/pd-chat-009.md) | the user's chat controls are recorded under the chat domain's timeline words |
| [PD-CHAT-010](directives/pd-chat-010.md) | the transcript's tool-rendering verbosity is one slider with five ordered stops |
| [PD-CHAT-011](directives/pd-chat-011.md) | a composer draft or an image past the contract's bound is refused and the refusal is shown |
| [PD-CHAT-012](directives/pd-chat-012.md) | each transcript surface owns one polite live region that speaks a tool row on arrival and every row on completion, never a stream |
| [PD-CHAT-013](directives/pd-chat-013.md) | a tool call held for approval reads `waiting`, not `running` |
| [PD-CHAT-014](directives/pd-chat-014.md) | a pending question states the bound on its wait, and a timed-out question states how long it waited |
| [PD-CHAT-015](directives/pd-chat-015.md) | the transcript is the run's conversation and its threads, and a row is a turn with one left edge |
| [PD-CHAT-016](directives/pd-chat-016.md) | a skill entering an agent's context is marked in the transcript, once per agent per run |
| [PD-CHAT-017](directives/pd-chat-017.md) | a reasoning control offers the levels the selected model offers |
| [PD-CHAT-018](directives/pd-chat-018.md) | Up and Down walk the prompt history only from the composer's top and bottom lines |
| [PD-CHAT-019](directives/pd-chat-019.md) | Paste images in Workspace chat and preview attachments |
| [PD-CHAT-020](directives/pd-chat-020.md) | Workspace side chat |

### CONFIG

| Directive | What it decides |
|---|---|
| [PD-CONFIG-001](directives/pd-config-001.md) | the Personas category edits a role's MCP tool grants inline |
| [PD-CONFIG-002](directives/pd-config-002.md) | the Settings provider list shows every provider REQ-PROVIDER-140 lists |
| [PD-CONFIG-003](directives/pd-config-003.md) | the Runtime category's two timeouts: the per-agent timeout as a third delegation limit, in minutes, and the improvement analysis timeout, in seconds |
| [PD-CONFIG-004](directives/pd-config-004.md) | the Display category's Transcript heading holds the tool-verbosity slider and the reasoning switch |
| [PD-CONFIG-005](directives/pd-config-005.md) | the Models category also holds the dictation model |
| [PD-CONFIG-006](directives/pd-config-006.md) | the MCP Servers row's ON press writes `enabled` for a configured-off server, and so does the web-search panel's Save and test (revision 2) |
| [PD-CONFIG-007](directives/pd-config-007.md) | the reasoning vocabulary is what the models bring, and `off` and `xhigh` are levels |
| [PD-CONFIG-008](directives/pd-config-008.md) | the Settings category list stands under four headings |
| [PD-CONFIG-009](directives/pd-config-009.md) | the providers card draws one filled control, the add-endpoint action in its head |
| [PD-CONFIG-010](directives/pd-config-010.md) | the dictation endpoint's bearer is a stored credential, typed into the field |
| [PD-CONFIG-011](directives/pd-config-011.md) | what stands first inside a Settings category, and what stands once: providers before slots, personas grouped by the tier they follow, the playbook catalogue closed and on Instructions, a skill as one entry (revision 2) |
| [PD-CONFIG-012](directives/pd-config-012.md) | The Settings view is Setup and fifteen pages in run order, and a page is a ledger |
| [PD-CONFIG-013](directives/pd-config-013.md) | the web search panel writes the provider it is pointed at: `mcp_servers.web_search.url`, that field alone |
| [PD-CONFIG-014](directives/pd-config-014.md) | an agent changes Rotaris's own configuration through one `configure` tool: typed keys, the scoped per-field writer, authority keys always asked, the file tools closed to `.rotaris/` and `.git/` |
| [PD-CONFIG-015](directives/pd-config-015.md) | the Permissions page compares the three permission modes and presents a roles-by-permissions matrix with inline per-role permission editing (revision 2) |
| [PD-CONFIG-016](directives/pd-config-016.md) | Settings › Delegation draws one row per persona: whether it may start other agents, and which |
| [PD-CONFIG-017](directives/pd-config-017.md) | Settings › Instructions answers what an agent is told, then edits a role's `system_prompt`, its `system_prompt_file` path and its `model_family_variants` (revision 2) |
| [PD-CONFIG-018](directives/pd-config-018.md) | Settings › Review is the one view of the verification suite: the checks, the judgments and gates, and the improvement loop — and calibrating the gate is not built |
| [PD-CONFIG-019](directives/pd-config-019.md) | Settings › Tools is one checklist of every tool for the chosen persona, and states the run's policy once |
| [PD-CONFIG-020](directives/pd-config-020.md) | Settings › Models names each slot by its job, shows what it inherits, and removes a workspace override |
| [PD-CONFIG-021](directives/pd-config-021.md) | named run profiles: a run starts on a chosen bundle of models, personas, tools and instructions, over the Standard settings |
| [PD-CONFIG-022](directives/pd-config-022.md) | an open Settings page reaches its own workspace's runs alone, and loosens none of their guards |


### EVENTS

| Directive | What it decides |
|---|---|
| [PD-EVENTS-001](directives/pd-events-001.md) | one local, opt-in inbound surface may drive the running application, and nothing about how a run is started or gated changes with it |

### GIT

| Directive | What it decides |
|---|---|
| [PD-GIT-001](directives/pd-git-001.md) | isolation counts the runs that could share the launch's working tree |
| [PD-GIT-002](directives/pd-git-002.md) | the Git view is titled "Git" |
| [PD-GIT-003](directives/pd-git-003.md) | the checkpoint picker names a session by its label |
| [PD-GIT-004](directives/pd-git-004.md) | the entry agent moves its session into a Git worktree and out of it |
| [PD-GIT-005](directives/pd-git-005.md) | the Git view draws the worktree flow and its band beside the table, and mints no reset |
| [PD-GIT-006](directives/pd-git-006.md) | the Git view has a review page per session, where comments on lines go back to the session |
| [PD-GIT-007](directives/pd-git-007.md) | a new session in a Git project starts in a worktree that holds the user's uncommitted edits |
| [PD-GIT-008](directives/pd-git-008.md) | a session lands as one commit, by plain Git first and by an agent only on a conflict |

### HOOKS

| Directive | What it decides |
|---|---|
| [PD-HOOKS-001](directives/pd-hooks-001.md) | `child_completed` fires only while a run's lifecycle hooks are live |

### LIBRARY

| Directive | What it decides |
|---|---|
| [PD-LIBRARY-001](directives/pd-library-001.md) | a child report states the commands the child ran, and which of them failed |
| [PD-LIBRARY-002](directives/pd-library-002.md) | a retrospective pass reads the workspace's own session history and proposes what a user would otherwise have to teach the product by hand |
| [PD-LIBRARY-003](directives/pd-library-003.md) | an artifact's body is its document, and a person's edit of it survives and travels |
| [PD-LIBRARY-004](directives/pd-library-004.md) | a read marks the reading agent instance a consumer by its canonical name |
| [PD-LIBRARY-005](directives/pd-library-005.md) | an improvement pass whose collector failed reads as the failure it is |
| [PD-LIBRARY-006](directives/pd-library-006.md) | while the Library's query is non-empty each tab shows how many of its rows match |
| [PD-LIBRARY-007](directives/pd-library-007.md) | a child report's artifact carries the answer the child ended on |

### MCP

| Directive | What it decides |
|---|---|
| [PD-MCP-001](directives/pd-mcp-001.md) | the bundled code-intelligence server's manual tool is described in the product's own words |
| [PD-MCP-002](directives/pd-mcp-002.md) | every root an isolated run hands its MCP servers is the run's own tree |
| [PD-MCP-003](directives/pd-mcp-003.md) | a code-intelligence setup step gets 2 seconds to exit at every stop |
| [PD-MCP-004](directives/pd-mcp-004.md) | a code-intelligence symbol rename is preceded by a referencing-symbol search of the same symbol |
| [PD-MCP-005](directives/pd-mcp-005.md) | a caller of the inbound surface follows up, stops and reads the answer of its own run |
| [PD-MCP-006](directives/pd-mcp-006.md) | an ACP client drives up to four sessions of its own through a stdio bridge to the running instance |
| [PD-MCP-007](directives/pd-mcp-007.md) | an external agent controls its active run |

### MONITOR

| Directive | What it decides |
|---|---|
| [PD-MONITOR-001](directives/pd-monitor-001.md) | a cost the provider reported is carried and shown under its own qualifier |
| [PD-MONITOR-002](directives/pd-monitor-002.md) | the application log keeps `info` and above |
| [PD-MONITOR-003](directives/pd-monitor-003.md) | the run-level agent carries its own tool-call count, and the run's aggregate is the run's total |
| [PD-MONITOR-004](directives/pd-monitor-004.md) | the quota wait's model picker lists every configured model, an out-of-quota one marked, and keep waiting retries an out-of-quota wait now |
| [PD-MONITOR-005](directives/pd-monitor-005.md) | the stall watch counts the silence of the agent's own model steps, and a wait the run holds it in is not that silence |
| [PD-MONITOR-006](directives/pd-monitor-006.md) | a switch of the entry model or reasoning level from the run header holds for its own run |
| [PD-MONITOR-007](directives/pd-monitor-007.md) | helper model calls follow the session's override and stay off a model held out of quota |
| [PD-MONITOR-008](directives/pd-monitor-008.md) | Workspace compact mode's 1180 px is the view's own width, not the viewport's |
| [PD-MONITOR-009](directives/pd-monitor-009.md) | the Overview is the one monitoring view: it holds the delegation graph, its run controls and the agent activity table, and the two delegation settings leave monitoring |
| [PD-MONITOR-010](directives/pd-monitor-010.md) | the Overview's figures stand in one ruled band, and its regions are sections on the ground |
| [PD-MONITOR-011](directives/pd-monitor-011.md) | the inspector names the changes its agent made, and draws them as a diff |
| [PD-MONITOR-012](directives/pd-monitor-012.md) | the Overview shows spending over time, and the cloud balance stands in it |
| [PD-MONITOR-013](directives/pd-monitor-013.md) | the delegation tree stands in groups, the agents at work first |
| [PD-MONITOR-014](directives/pd-monitor-014.md) | the context size: one default for every project, and one a session may hold of its own |

### NOTIFY

| Directive | What it decides |
|---|---|
| [PD-NOTIFY-001](directives/pd-notify-001.md) | an acknowledgement's lifetime holds while the pointer rests on the stack |
| [PD-NOTIFY-002](directives/pd-notify-002.md) | a bell collects every notice, an acknowledgement announces it, and there is no banner |
| [PD-NOTIFY-003](directives/pd-notify-003.md) | the bell's entries are kept across restarts, for 30 days and 200 per project |
| [PD-NOTIFY-004](directives/pd-notify-004.md) | while no Rotaris window has focus, four events reach the desktop |

### ORCH

| Directive | What it decides |
|---|---|
| [PD-ORCH-001](directives/pd-orch-001.md) | loop supervision does not fire while a run is held at the plan gate |
| [PD-ORCH-002](directives/pd-orch-002.md) | the plan gate renders Markdown by default with inline editing and progressive revision feedback |
| [PD-ORCH-003](directives/pd-orch-003.md) | an approval releases the plan gate for the session, not only for the run |
| [PD-ORCH-004](directives/pd-orch-004.md) | a child cut off while making progress hands its work back to the parent |
| [PD-ORCH-005](directives/pd-orch-005.md) | a continued session resumes the agents its last run left unfinished, from their full record |
| [PD-ORCH-006](directives/pd-orch-006.md) | a coordinator granted the direct-work bundle does the work itself, and is told so |
| [PD-ORCH-007](directives/pd-orch-007.md) | the report summariser reads the child's whole task |
| [PD-ORCH-008](directives/pd-orch-008.md) | a tool call joins the saved totals as it completes |
| [PD-ORCH-009](directives/pd-orch-009.md) | an entry role that ends its turn without an answer is asked once more, and the person is told if it still writes none |
| [PD-ORCH-010](directives/pd-orch-010.md) | a child is never named after a root of its session |
| [PD-ORCH-011](directives/pd-orch-011.md) | `explicit_trivial` is a small edit, and the tie-break chooses among the plausible categories |
| [PD-ORCH-012](directives/pd-orch-012.md) | a task answers for the plan items opened since it was first taken up |
| [PD-ORCH-013](directives/pd-orch-013.md) | an explicit choice of the entry model wins over an earlier wait's override of that model |
| [PD-ORCH-014](directives/pd-orch-014.md) | the timeline and issue vocabularies name every fact the run records |
| [PD-ORCH-015](directives/pd-orch-015.md) | a root that answers with its plan open is corrected in its own conversation; a held answer is carried to the next root and announced |
| [PD-ORCH-016](directives/pd-orch-016.md) | a raw-count fallback reads four consecutive calls as evidence only when they are the same action |
| [PD-ORCH-017](directives/pd-orch-017.md) | children have no fixed model-step cap |
| [PD-ORCH-018](directives/pd-orch-018.md) | loop supervision may review progress at an interval, with configurable redirection limits |
| [PD-ORCH-019](directives/pd-orch-019.md) | a `lead` strategy: one agent that does the work, delegates when it chooses, and scripts workflows |
| [PD-ORCH-020](directives/pd-orch-020.md) | `intelligent`: the small model chooses each run's strategy from its request |
| [PD-ORCH-021](directives/pd-orch-021.md) | a money slider: five stops that choose the strategy, the model tier, the reasoning level and the child limits a user left unset |
| [PD-ORCH-022](directives/pd-orch-022.md) | a follow-up's first root carries the previous root's conversation |
| [PD-ORCH-023](directives/pd-orch-023.md) | a session goal: `/goal` sets it, the entry role is held to it, and a check sends the role back while it is unmet |
| [PD-ORCH-024](directives/pd-orch-024.md) | a project chat on the Overview spawns sessions and reports their ends |
| [PD-ORCH-025](directives/pd-orch-025.md) | outside the orchestrator strategy, the entry agent starts a separate session |
| [PD-ORCH-026](directives/pd-orch-026.md) | archive finished children and allow unlimited successive delegations |
| [PD-ORCH-027](directives/pd-orch-027.md) | a run and a month can have a limit, and reaching it pauses the run |

### PROVIDER

| Directive | What it decides |
|---|---|
| [PD-PROVIDER-001](directives/pd-provider-001.md) | the hosted connection mode is spelt `hosted-cloud`, and a provider's shared quota is a number it declares |
| [PD-PROVIDER-002](directives/pd-provider-002.md) | a Claude subscription is used through the Claude Code tool the user installed and signed in to, and the product never handles its credential |
| [PD-PROVIDER-003](directives/pd-provider-003.md) | each launch checks the signed-in providers, the Claude Code tool is connected when it is found, and its catalogue is the one the tool reports |
| [PD-PROVIDER-004](directives/pd-provider-004.md) | Rotaris Cloud is available, at the address the backend is deployed on, and the user may point it at another server |
| [PD-PROVIDER-005](directives/pd-provider-005.md) | the codex catalogue is asked as a current published Codex CLI release, and says which |
| [PD-PROVIDER-006](directives/pd-provider-006.md) | a model's context window is read at every provider that states it |

### SESSION

| Directive | What it decides |
|---|---|
| [PD-SESSION-001](directives/pd-session-001.md) | the listing record carries the three figures the sessions card shows |
| [PD-SESSION-002](directives/pd-session-002.md) | summary.md's mostly-elided artifacts are the attached artifacts a delegated agent was not given |
| [PD-SESSION-003](directives/pd-session-003.md) | an error-path tool record's arguments keep their shape, and what is never cut stays whole past 2,000 characters |
| [PD-SESSION-004](directives/pd-session-004.md) | the session log holds at most 32 MiB as one file, its oldest lines dropped |
| [PD-SESSION-005](directives/pd-session-005.md) | an unreadable restore target's lock records are reported as unreadable, not counted |
| [PD-SESSION-006](directives/pd-session-006.md) | Settings › Session store is a rules ledger editing checkpoints, retention and worktree storage per scope beside read-only store status |
| [PD-SESSION-007](directives/pd-session-007.md) | sessions are grouped by state, titled by the small model, and can be renamed, pinned and archived |

### SHELL

| Directive | What it decides |
|---|---|
| [PD-SHELL-001](directives/pd-shell-001.md) | a chosen project folder may be opened in an additional main window |
| [PD-SHELL-002](directives/pd-shell-002.md) | one window is a multi-session host: a second run starts beside the live one |
| [PD-SHELL-003](directives/pd-shell-003.md) | the main window carries one product-drawn frame on every desktop |
| [PD-SHELL-004](directives/pd-shell-004.md) | demo mode's network silence holds for the demo window, not for the process |
| [PD-SHELL-005](directives/pd-shell-005.md) | while an update downloads, its notice carries Distribution's words |
| [PD-SHELL-006](directives/pd-shell-006.md) | four tool results keep the plural marker their requirements spell |
| [PD-SHELL-007](directives/pd-shell-007.md) | the terminal's 100 ms echo is held on a host whose CPUs are not oversubscribed |
| [PD-SHELL-008](directives/pd-shell-008.md) | the status strip carries the sandbox indicator after the file-access flag |
| [PD-SHELL-009](directives/pd-shell-009.md) | closing a main window ends its own project's runs, and asks first |
| [PD-SHELL-010](directives/pd-shell-010.md) | a main window's renderer that is gone or does not answer a liveness probe cannot answer its close guard, and a guard that cannot answer allows |
| [PD-SHELL-011](directives/pd-shell-011.md) | a keyboard user moves between the main window's regions on F6 and Shift+F6 |
| [PD-SHELL-012](directives/pd-shell-012.md) | the terminal window speaks the shown terminal's output politely, only while active, at most 20 lines per update |
| [PD-SHELL-013](directives/pd-shell-013.md) | the main window opens clamped to its display's work area, each dimension on its own, and never below its minimum |
| [PD-SHELL-014](directives/pd-shell-014.md) | a persona window and the terminal window have a floor, and what each shows there |
| [PD-SHELL-015](directives/pd-shell-015.md) | six primary views: Mission is not one |
| [PD-SHELL-016](directives/pd-shell-016.md) | the navigation is a sidebar holding the views and the sessions; the window opens on the Workspace |
| [PD-SHELL-017](directives/pd-shell-017.md) | the Workspace is one header band and the transcript, between a Run panel and the inspector |
| [PD-SHELL-018](directives/pd-shell-018.md) | the title bar carries the update's progress and its ready state; the banner can open a release page |
| [PD-SHELL-019](directives/pd-shell-019.md) | "New session" opens no dialog; the next message starts the session |
| [PD-SHELL-020](directives/pd-shell-020.md) | the About page is a raster of six ruled regions, carries the Updates status and offers on-demand diagnostics capture |
| [PD-SHELL-021](directives/pd-shell-021.md) | Appearance is a band of theme plates above four bands of reach, and its panel reset is real |
| [PD-SHELL-022](directives/pd-shell-022.md) | the sidebar, the Run panel and the inspector are widened by dragging their inner edge, and the width is remembered |
| [PD-SHELL-023](directives/pd-shell-023.md) | the command palette also finds sessions, messages, changed files and artifacts |
| [PD-SHELL-024](directives/pd-shell-024.md) | the interface speaks through message catalogues, in a language chosen in Settings |

### STARTUP

| Directive | What it decides |
|---|---|
| [PD-STARTUP-001](directives/pd-startup-001.md) | releases publish for Windows only until the directive is withdrawn |
| [PD-STARTUP-002](directives/pd-startup-002.md) | a launch the product starts itself is neither the instance nor handed to it |
| [PD-STARTUP-003](directives/pd-startup-003.md) | with no version metadata the running desktop reports `dev` |
| [PD-STARTUP-004](directives/pd-startup-004.md) | the variable naming a launch's artifact decides updatability, and no child inherits it |
| [PD-STARTUP-005](directives/pd-startup-005.md) | the notices file lists the tool-server packages a build pins |
| [PD-STARTUP-006](directives/pd-startup-006.md) | the setup statement names the moments the build carries |
| [PD-STARTUP-007](directives/pd-startup-007.md) | a reviewed exception may supply the licence identifier a dependency ships the text of and does not declare |
| [PD-STARTUP-008](directives/pd-startup-008.md) | an update downloads by itself and takes effect at the next start or by `Restart now` |
| [PD-STARTUP-009](directives/pd-startup-009.md) | each hand-over has its own interval, and a holder that is live and never answers is reclaimed |
| [PD-STARTUP-010](directives/pd-startup-010.md) | the preparation warning outlasts the no-provider notice (withdrawn 2026-12-21) |
| [PD-STARTUP-011](directives/pd-startup-011.md) | a run directory carries the application log, and a window whose default base cannot be created writes under the per-user data directory |
| [PD-STARTUP-012](directives/pd-startup-012.md) | a release publishes its SBOM beside its artifacts, signed with them |
| [PD-STARTUP-013](directives/pd-startup-013.md) | a release publishes for Linux x86_64 beside Windows: the Debian package, with the AppImage deferred on Ubuntu 24.04 (revision 2) |
| [PD-STARTUP-014](directives/pd-startup-014.md) | a packaged build that cannot update itself says a newer release exists and links to it |
| [PD-STARTUP-015](directives/pd-startup-015.md) | a release is dispatched on `main` and runs to publication without a hand on it |

### TOOLS

| Directive | What it decides |
|---|---|
| [PD-TOOLS-001](directives/pd-tools-001.md) | a hard-timeout reset restores the shell's working directory and environment |
| [PD-TOOLS-002](directives/pd-tools-002.md) | the requested permission mode always applies; no unattended downgrade |
| [PD-TOOLS-003](directives/pd-tools-003.md) | the `FAILED ` marker matches in capitals only |
| [PD-TOOLS-004](directives/pd-tools-004.md) | a session approval of a file write covers that path |
| [PD-TOOLS-005](directives/pd-tools-005.md) | after one unanswered approval, a run treats the user as away |
| [PD-TOOLS-006](directives/pd-tools-006.md) | a delegated child may declare a write scope that its siblings may not write into |
| [PD-TOOLS-007](directives/pd-tools-007.md) | a `write_file` call with no operation is read as a create when its file does not exist |
| [PD-TOOLS-008](directives/pd-tools-008.md) | a todo list that itself marks two tasks in progress is refused without naming an active task |
| [PD-TOOLS-009](directives/pd-tools-009.md) | exit 1 from a diff or a search is an answer, not a failure |
| [PD-TOOLS-010](directives/pd-tools-010.md) | `send_signal SIGINT` stops a background session where the shell loses the signal |
| [PD-TOOLS-011](directives/pd-tools-011.md) | a user's own terminal action and the user's presence have their words |
| [PD-TOOLS-012](directives/pd-tools-012.md) | the code-intelligence runtime's marker directory is a hard-coded ignore component, and every agent is told what the product's own workspace directories are |
| [PD-TOOLS-013](directives/pd-tools-013.md) | a call its run cancels reads `interrupted` |
| [PD-TOOLS-014](directives/pd-tools-014.md) | a `haet_edit` miss that matches but for whitespace names the level and quotes the file's lines |
| [PD-TOOLS-015](directives/pd-tools-015.md) | a level-3 `write_file` edit carries the window's shift into `new_string` when `new_string` shares `old_string`'s indentation, and refuses when it cannot tell |
| [PD-TOOLS-016](directives/pd-tools-016.md) | a window-match `write_file` edit keeps the file's line endings and the bytes of the lines it leaves unchanged |
| [PD-TOOLS-017](directives/pd-tools-017.md) | an exact or replace-all edit keeps a CRLF file's line endings |
| [PD-TOOLS-018](directives/pd-tools-018.md) | a `write_file` insert keeps a CRLF file's line endings |
| [PD-TOOLS-019](directives/pd-tools-019.md) | a match at level 3 compares each line without its carriage return |
| [PD-TOOLS-020](directives/pd-tools-020.md) | level 3 matches blank lines by having no visible character |
| [PD-TOOLS-021](directives/pd-tools-021.md) | the approval dialog states what a session approval lets through |
| [PD-TOOLS-022](directives/pd-tools-022.md) | an agent may consult an advisor, a stronger model that reads its conversation and answers |
| [PD-TOOLS-023](directives/pd-tools-023.md) | read_file can show an agent a workspace image |

### TRACE

| Directive | What it decides |
|---|---|
| [PD-TRACE-001](directives/pd-trace-001.md) | an adoption assistant, separate from the toolchain, detects a project's requirement layout and records what it found |
| [PD-TRACE-002](directives/pd-trace-002.md) | a surveyed repository's requirements are drawn as cards in the shape an agent proposed, and its documents are written where they have a place for it |

### WORKSPACE

| Directive | What it decides |
|---|---|
| [PD-WORKSPACE-001](directives/pd-workspace-001.md) | choosing the folder that is already open offers a new session |
| [PD-WORKSPACE-002](directives/pd-workspace-002.md) | instruction files are picked up beyond the workspace and switched per file |
| [PD-WORKSPACE-003](directives/pd-workspace-003.md) | "Load skill file…" opens a file chooser |
| [PD-WORKSPACE-004](directives/pd-workspace-004.md) | the injection latency bound counts every instruction file discovery can reach |
| [PD-WORKSPACE-005](directives/pd-workspace-005.md) | a project-setup banner names the project it is about |
| [PD-WORKSPACE-006](directives/pd-workspace-006.md) | a code-intelligence setup's failure reads in these words where REQ-WORKSPACE-092 and REQ-WORKSPACE-093 give none |
| [PD-WORKSPACE-007](directives/pd-workspace-007.md) | the status strip's path link and flag explanations follow the shell domain |
| [PD-WORKSPACE-008](directives/pd-workspace-008.md) | the strip's branch item names the states in which there is no branch to show |
| [PD-WORKSPACE-009](directives/pd-workspace-009.md) | the file-access flag and the autonomous prompt state the workspace boundary per tool |
| [PD-WORKSPACE-010](directives/pd-workspace-010.md) | a first launch opens on a setup of three steps that ends in the first prompt |
| [PD-WORKSPACE-011](directives/pd-workspace-011.md) | a launch with no folder opens on the product's own general workspace |
| [PD-WORKSPACE-012](directives/pd-workspace-012.md) | the entry agent may ask for another folder as the workspace, and the user approves it |
| [PD-WORKSPACE-013](directives/pd-workspace-013.md) | Initialization answers first, then this workspace's tasks and the last setup, and sends a restart to MCP servers (revision 2) |

---
<!--
The template. Copy it, do not read it as a directive — it names no real identifier and the
generator skips it because it sits inside a comment.

### PD-CHAT-001 — the composer states the model it will start the next run with

The composer MUST display the model the **next** run will start with, as text, beside the model
selector, in every run state including while a run is active. Where the next run would start with a
model other than the one the active run is using, the composer MUST state both.

**Why, and what it costs.** A user who changes model mid-run cannot otherwise tell whether the
change took effect now or at the next run, and the two readings differ in money. The cost is a
second piece of text in a composer the design draws tight, and a state the transcript header already
carries once.

> **Supersedes:** REQ-CHAT-009
> **Narrows:** REQ-CHAT-006
> **Extends:** REQ-CHAT-078

*Raised by the owner, 2026-09-12; logged as [R-001](requests.md#r-001).*
-->
