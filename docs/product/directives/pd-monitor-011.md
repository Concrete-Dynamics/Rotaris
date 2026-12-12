[Product directives](../directives.md) › PD-MONITOR-011

<a id="pd-monitor-011"></a>

### PD-MONITOR-011 — the inspector names the changes its agent made, and draws them as a diff

1. **The section.** The inspector of an agent carries one further section, below its artifact links, headed **Changes**: the changes the shown agent made, drawn as a diff. Every other part of the panel — the head, the persona picker with its instance row, the dot, the name, the meta line, the timeout line, the scope note, the context ring and its caption, the model and reasoning controls, the tool and MCP chips, the artifact links, the cascade note, the foot's three acts, the drawer form and the empty state — stands exactly as REQ-MONITOR-052 and PD-SHELL-017 state it.
2. **Where the section's data comes from.** The shown agent's own edit-diff rows (REQ-CHAT-050): the rows a turn wrote under that agent, attributed by the requirement's own rule (REQ-MONITOR-071). It is the agent's changes, never a run's, a session's or a worktree's changed-file list, and no new wiring produces it.
3. **What it draws.** The lines the adopted design language gives a diff (`docs/design/system/components.css`, `guidelines/diff-colors.html`): a context line with no class, an added and a removed line under `is-add` and `is-del`, and a meta line for the file a change belongs to — its two cells drawn as the guideline draws them (the number cell empty, the operator cell holding `@`) with the heading itself in the `@@ … @@` form. Nothing is invented beside that vocabulary: no new metric, and no second wording of a path or of a count a row already states.
4. **How much of it stands.** REQ-CHAT-050's cap governs: at most 50 changed lines are drawn, behind a preview of the first lines and the transcript's own disclosure, which names in words how many lines it holds back. Lines left out are stated, never dropped silently.
5. **What a reader who cannot see the colour is told.** The `+` and the `-` are text in the operator cell and are announced with their line, so an add and a remove differ in words and not only in a wash; the section's named empty state says in a sentence that the shown agent has changed no file yet.
6. **What the section does not do.** It does not meet REQ-TRACE-417, which is a modified file opening as a difference view from the requirements board — another surface, and unbuilt. It claims nothing about REQ-MONITOR-052's list being exhaustive of what the panel draws, and it offers no control that opens a file, a change or a diff window.

**Why, and what it costs.** REQ-MONITOR-052 counts the inspector's content one part at a time, and a surface that draws more than a settled list names is a surface a reader cannot check against the record — so the section is decided in a directive and does not arrive by accident. What a user gains: the panel says what the agent it is about actually did. Until now an agent's edits were readable only in the transcript, one row per tool call, so the panel that answered *which agent* and *what did it cost* answered nothing about the work itself. What it costs: the panel grows a section, the transcript's diff is drawn in a second place, and the language's diff colours — which stood in the design material alone — had to be adopted into the application's own sheet before the block could paint at all. The section draws a preview of a change and never the whole of a large one: a reader who wants the rest reads the row it came from.

> **Narrows:** REQ-MONITOR-052, and the panel the section stands in is the one [PD-SHELL-017](pd-shell-017.md#pd-shell-017)
> states: its clause 4 names four ruled sections, and this section is a fifth one, ruled the same way.

*Raised by the owner, 2026-12-12; logged as [R-153](../requests.md#r-153).*
