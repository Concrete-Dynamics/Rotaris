[Product directives](../directives.md) › PD-CONFIG-020

<a id="pd-config-020"></a>

### PD-CONFIG-020 — Named run profiles

1. **Standard** SHALL retain today's configuration and launch behaviour without migration or rewriting either
   configuration scope. A named profile SHALL supply partial run settings: model slots, personas, prompts,
   reasoning, tool and MCP assignments, permission mode, delegation and shared instructions. Window and display
   preferences remain independent. Omitted values inherit. Explicit run overrides win over the profile, which
   wins over workspace, global and built-in values in that order. Existing discovery remains in its usual place.
2. **Choice.** A user SHALL be able to set a global default, override it per workspace and choose again at launch,
   including an explicit Standard. The run SHALL show its profile and the effective settings SHALL show the source
   of each value. Changing selection or editing a profile affects only subsequent launches. Resume SHALL retain
   the original profile and effective values even after rename or deletion, subject to current access controls.
3. **Settings** SHALL persist creation, duplication, rename, edits, deletion, import and export. The model and
   persona editors SHALL target a profile without changing inherited settings. Deleting a referenced profile
   requires a warning and confirmation and resets affected defaults to Standard, not another named profile.
4. **Protection.** Profiles and exports SHALL contain no credentials, only references. Workspace and imported
   content SHALL NOT bypass trust, hooks or permission checks. An unavailable required model, provider, login
   or tool SHALL stop a profiled launch with an actionable diagnostic before work starts, never silently
   substituting another model.
5. **Automation.** ACP and inbound MCP clients SHALL be able to select a profile at launch and query it.
   An unknown profile SHALL fail explicitly. No automatic task matching, synchronization or marketplace.

**Why, and what it costs.** Different jobs need different model budgets and tool sets. A single choice avoids
repeated edits and accidental spending, at the cost of another source to explain and a launch that may refuse
to start rather than guess.

> **Extends:** REQ-CONFIG-001, REQ-SESSION-138, REQ-MCP-123, REQ-MCP-124

*Raised by the owner, 2026-12-22; logged as [RQ-20261222-QBHSC4](../request-records/rq-20261222-qbhsc4.md).*
