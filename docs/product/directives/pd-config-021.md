[Product directives](../directives.md) › PD-CONFIG-021

<a id="pd-config-021"></a>

### PD-CONFIG-021 — Named run profiles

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
   run has finished, a stop, a pause or a limit and the continue after it included. It holds for the profile it was
   made under: where another profile or Standard is to start the session instead, it ends and the person is told. A
   new session's choices are part of what its launch puts in force.
   Where a run left an iteration open, the next run SHALL go on as the persona that iteration opened as, whether it is
   resumed or declined, and every surface SHALL name that persona with its model. A model, reasoning or strategy chosen
   then is that persona's; another persona is refused with the reason. One chosen while the run was live, before it came
   to rest unfinished, is dropped with the model and reasoning chosen for it, and the person is told. No other choice of
   a model ends unsaid: a different persona starts on its own model, which the composer shows, and choosing the persona
   already shown changes nothing. A persona chosen for the next run that the configuration no longer has is let go with
   a notice, and the run goes on as the entry role. The choices for a session's next run are held by the running application alone.
   Closing it ends them without a notice; the composer then shows the values the next run takes without them. On Standard the chips write the workspace's
   configuration as before, and a run on Standard takes no override. A list a profile states replaces the one beneath
   it, a role's MCP servers with the inherited grants on those it leaves out.
2. **Choice.** A user SHALL be able to set a global default, override it per workspace and choose again at launch,
   including an explicit Standard. The run SHALL show its profile and the effective settings SHALL show the source
   of each value. Before a start, and between a profiled session's runs, every surface that names what the next run
   takes SHALL name the profile's effective values, and where those cannot be read it SHALL say why and offer no choice. A session SHALL be started on the profile and the
   choices the composer shows, never on a default resolved after them. Changing selection or editing a profile affects only subsequent launches. The choice and what it
   put in force SHALL be durable from the moment the session exists, before its request is classified, so neither a
   stop nor a crash can lose it. A session an agent asks for (PD-ORCH-025, PD-WORKSPACE-012) SHALL run on the asking
   session's profile, Standard included, unless one is stated for it; where that profile is gone it is refused. It takes
   the profile as it stands then, and not what was chosen in the asking session's composer. Resume SHALL retain the original profile and effective values even after rename or
   deletion, and SHALL be refused where a session is known to have had a profile whose record cannot be read. What
   the files have withdrawn since the launch (a tool, a server or its grant, a delegation target, a role, a right) is
   taken from the session and said to the person following it, and so is a server of the profile that is switched off or
   cannot be started now. A role left with nothing usable leaves the session; only the role the run starts as refuses it.
   An unchanged or widened file changes nothing.
3. **Settings** SHALL persist creation, duplication, rename, edits, deletion, import and export. The model and
   persona editors SHALL target a profile without changing inherited settings, and SHALL tell a reasoning strength
   left as configured from a stated default, so a profile can take back an inherited one. An edit stands against its
   own profile: a change elsewhere in the catalog does not cost it. With a profile as the target, Settings › Models
   and Personas SHALL say everything they derive (what a slot follows, the tier a persona stands under and what a
   tier counts, the provider a model needs) of that profile, mark each value it states with a way to take it out, and
   name the source of each it inherits. With the Standard settings as the target, a provider only a profile uses
   SHALL name that profile. A page whose values the profile runs start on states SHALL say which, and that the
   profile wins. Deleting a referenced profile requires a warning and confirmation and resets affected defaults to
   Standard, not another named profile.
4. **Protection.** Profiles and exports SHALL contain no credentials, only references. Workspace and imported
   content SHALL NOT bypass trust, hooks or permission checks. An unavailable required model, provider, login
   or tool SHALL stop a profiled launch with an actionable diagnostic before work starts, never silently
   substituting another model. Required is what the run can reach: the models of its entry role and of every role a
   delegation can lead to, their fallbacks, and the models it classifies, falls back, summarises, compresses, detects
   loops, takes advice and is analysed with, each with its login, and the servers and tools of those roles. A model an ACP
   client chose for the run is likewise required, with its login. A finding a reached role carries that removes nothing
   the run would use — a tool named twice, a grant for a server it does not carry, a delegation target no role names — is
   noted and refuses nothing, as on Standard. What the run
   cannot reach SHALL NOT stop it, whether or not a person is present, and is written to the application log. The
   diagnostic names what is missing and what needs it, and the composer SHALL show it before the start. The agents receive prompts and instructions as written; only the launch audit, a
   surface and an export mask what reads as a credential. A run is given the servers, tools, instructions and models of
   its own configuration alone, whatever ran before it or runs beside it.
5. **Automation.** ACP and inbound MCP clients SHALL be able to select a profile at launch and query it.
   Both SHALL give the names available, and an unknown one SHALL fail explicitly, naming them. An explicit Standard
   SHALL work whatever the state of the catalog. No automatic task matching, synchronization or marketplace.

**Why, and what it costs.** Different jobs need different model budgets and tool sets. A single choice avoids
repeated edits and accidental spending, at the cost of another source to explain and a launch that may refuse
to start rather than guess.

> **Extends:** REQ-CONFIG-001, REQ-CONFIG-263, REQ-SESSION-138, REQ-CHAT-006, REQ-MCP-123, REQ-MCP-124
> **Narrows:** REQ-CONFIG-246

*Clarified 2026-12-23 after an independent review: the money slider, the durable choice, withdrawal against
extension on a resume, the budget, the unmasked text and the composer's choices (clauses 1, 2 and 4); how a client learns the names (clause 5).
A second review the same day: how long a choice holds and for which profile, a replaced server list (clause 1), the profile of a
session an agent asks for, and a role or server that is gone (clause 2).
A third review the same day: the persona an open iteration goes on as, no choice of a model lost unsaid, and the choices
that end with the application (clause 1); what a session an agent asks for does not take over (clause 2).
After driving the built application the same day: what counts as required, the reason shown before the start, and a run's own
servers beside other runs (clause 4).*

*Built as `PD-CONFIG-020` on a branch cut before `main` gave that identifier to
[Settings › Models' slots](pd-config-020.md#pd-config-020), and renumbered when it was brought onto it, 2026-12-23. The same
day clause 3 gained what those pages derive, which `PD-CONFIG-020`, `PD-CONFIG-002` and `PD-CONFIG-011` had added since.*

*Clarified 2026-12-24 after the remaining review findings ([RQ-20261224-D1JQPC](../request-records/rq-20261224-d1jqpc.md)): a held choice whose persona is gone is let go with a notice, an ACP client's chosen entry model is required with its login, and harmless referential findings of a reached role are noted, not refused.*

*Raised by the owner, 2026-12-22; logged as [RQ-20261222-QBHSC4](../request-records/rq-20261222-qbhsc4.md).*
