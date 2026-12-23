[Product directives](../directives.md) › PD-CONFIG-020

<a id="pd-config-020"></a>

### PD-CONFIG-020 — Named run profiles

1. **Standard** SHALL retain today's configuration and launch behaviour without migration or rewriting either
   configuration scope. A named profile SHALL supply partial run settings: model slots, personas, prompts,
   reasoning, tool and MCP assignments, permission mode, delegation and shared instructions. Window and display
   preferences remain independent. Omitted values inherit. Explicit run overrides win over the profile, which
   wins over workspace, global and built-in values in that order. Existing discovery remains in its usual place.
   A value the profile states is **set** in PD-ORCH-021 clause 2's sense: no stop of the money slider moves it, a
   role standing on a model slot the profile states included, and the preview names the profile as its source. The
   shared instructions stand after the instruction files and take their room in the budget before them.
   Under a profile, a choice in the composer's persona, model, reasoning or strategy chip, or through `/model` or
   `/persona`, is an override for the next run alone: it is written to no configuration scope, and lasts until that
   run has finished. A new session's choices are part of what its launch puts in force. On Standard the chips write
   the workspace's configuration as before.
2. **Choice.** A user SHALL be able to set a global default, override it per workspace and choose again at launch,
   including an explicit Standard. The run SHALL show its profile and the effective settings SHALL show the source
   of each value. Before a start, and between a profiled session's runs, every surface that names what the next run
   takes SHALL name the profile's effective values, and where those cannot be read it SHALL say why and offer no choice. Changing selection or editing a profile affects only subsequent launches. The choice and what it
   put in force SHALL be durable from the moment the session exists, before its request is classified, so neither a
   stop nor a crash can lose it. Resume SHALL retain the original profile and effective values even after rename or
   deletion, and SHALL be refused where a session is known to have had a profile whose record cannot be read. What
   the files have withdrawn since the launch (a tool, a server or its grant, a delegation target, a right) is taken
   from the session and said; it refuses only where nothing usable is left. An unchanged or widened file changes nothing.
3. **Settings** SHALL persist creation, duplication, rename, edits, deletion, import and export. The model and
   persona editors SHALL target a profile without changing inherited settings, and SHALL tell a
   reasoning strength left as configured from a stated default, so a profile can take back an inherited one. An edit
   stands against its own profile: a change elsewhere in the catalog does not cost it. Deleting a referenced profile
   requires a warning and confirmation and resets affected defaults to Standard, not another named profile.
4. **Protection.** Profiles and exports SHALL contain no credentials, only references. Workspace and imported
   content SHALL NOT bypass trust, hooks or permission checks. An unavailable required model, provider, login
   or tool SHALL stop a profiled launch with an actionable diagnostic before work starts, never silently
   substituting another model. The agents receive prompts and instructions as written; only the launch audit, a
   surface and an export mask what reads as a credential.
5. **Automation.** ACP and inbound MCP clients SHALL be able to select a profile at launch and query it.
   Both SHALL give the names available, and an unknown one SHALL fail explicitly, naming them. An explicit Standard
   SHALL work whatever the state of the catalog. No automatic task matching, synchronization or marketplace.

**Why, and what it costs.** Different jobs need different model budgets and tool sets. A single choice avoids
repeated edits and accidental spending, at the cost of another source to explain and a launch that may refuse
to start rather than guess.

> **Extends:** REQ-CONFIG-001, REQ-CONFIG-263, REQ-SESSION-138, REQ-CHAT-006, REQ-MCP-123, REQ-MCP-124

*Clarified 2026-12-23 after an independent review: the money slider, the durable choice, withdrawal against
extension on a resume, the budget, the unmasked text and the composer's choices (clauses 1, 2 and 4); how a client learns the names (clause 5).*

*Raised by the owner, 2026-12-22; logged as [RQ-20261222-QBHSC4](../request-records/rq-20261222-qbhsc4.md).*
