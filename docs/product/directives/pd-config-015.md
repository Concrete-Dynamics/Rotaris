[Product directives](../directives.md) › PD-CONFIG-015

<a id="pd-config-015"></a>

### PD-CONFIG-015 — the Permissions page compares the three permission modes and presents a roles-by-permissions matrix with inline per-role permission editing

*Revision 2 (2026-12-22, [RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md)) — the heading, clause 1, and
parts of clauses 2, 3, 5 and 6, each marked. Revision 1 is quoted where it is replaced.*

1. **Permission modes compared — revision 2.**
   - Settings › Permissions SHALL open with the run default permission mode drawn as the heads of a table of six typical
     calls — read a file, edit a file, run a command, install a package, reach the network, force-push. Its cells state,
     for each preset, what the gate decides (Allowed, Asks you, Refused), computed by the gate's own evaluator for a fresh,
     attended session and a role that follows the mode and has the tool.
   - The chosen preset's column is marked. A load-time fallback stands above it, naming the file and the value, with
     Reset to Ask.
   - The footer counts the roles that follow the mode and opens the others.
   - Each row's explanation states what bounds the call beyond the mode and how far an approval for the session reaches.
     Confinement is stated by the security policy's status.

   > *Revision 1 said, and no longer governs:* "**Run posture strip.** Settings › Permissions SHALL open with a three-part
   > run posture band summarising: (a) the run default permission mode (`runtime.permission_mode`, its step among the three
   > presets and any load-time fallback); (b) confinement posture (`runtime.sandbox_mode`, writable-root count and host
   > availability); and (c) the count of roles carrying custom permission overrides or load-time fallback gaps."
2. **Roles × permissions matrix.** Beneath the posture band, the page SHALL present a filterable matrix (`All`, `Overridden`, `Gaps`) with one row per configured role and six columns: Role, Mode, Read-only, Publish, Tools (a four-channel Read/Write/Shell/Delegate summary reflecting declared tools and active narrowing), and Outside access. A role whose `permission_mode` fell back to `restricted` on load (`REQ-CONFIG-109`) SHALL stand visible as a gap naming the unrecognised value; any load-time permission-mode fallback on `runtime.permission_mode` (`REQ-TOOLS-046`) or a role (`REQ-CONFIG-109`) SHALL also surface on Setup and as the Permissions navigation entry's attention indicator (`PD-CONFIG-012` clause 7).
   *Revision 2:* the matrix stands beneath the comparison of clause 1. The filters gain **Own mode**, the roles with a mode
   of their own. The Tools column states its channels in words, Read, Write, Terminal and Delegate, and for a read-only role
   names as withheld what the gate's read-only set leaves out. The Publish column stands only while a role publishes.
3. **Inline per-role editing and fallback reset.** Selecting a role row SHALL expand an inline editor directly beneath it (at most one row open at a time) containing: (a) whenever that role holds an unresolved `permission_mode` fallback, a warning strip naming the unrecognised value with a **Reset value** action that clears the pin back to inheriting the run default; (b) a per-role mode control (`Inherit`, `Restricted`, `Ask`, `Autonomous`, confirming `Autonomous` on the terms of `REQ-CONFIG-327` / `PD-WORKSPACE-009`); (c) a `Read-only` switch (`personas.<role>.read_only`); (d) a `Publish artifacts` switch (`personas.<role>.can_publish_artifacts`); (e) a read-only readout of `personas.<role>.tool_restrictions`; and (f) the workspace-wide `Access outside workspace` switch (`runtime.allow_outside_workspace`, confirming on the terms of `REQ-CONFIG-327`).
   *Revision 2:* each of (b), (c) and (d) states its origin, and offers Remove override where the origin is the workspace,
   which says "Removed on Save" with Undo until Save. (e) reads `tool_restrictions` as what it is, the limit on the tools
   of a named child the role starts, and names that child; an entry naming the role itself limits its own tools
   (`toolRestrictionsFor`, `packages/engine/src/children/personas.ts`).

   > *Revision 1 said, and no longer governs:* "(e) a read-only readout of `personas.<role>.tool_restrictions`", read as the
   > role's own tools.
4. **Persistence.** Edits to `personas.<role>.permission_mode`, `personas.<role>.read_only` and `personas.<role>.can_publish_artifacts` join destination 1 (`REQ-CONFIG-417`): they defer to Save, revert on Discard (`REQ-CONFIG-285`), rebase per field across unrelated reloads (`REQ-CONFIG-419`), and are committed by the desktop save (`REQ-CONFIG-256`) into `<workspace>/.rotaris/agents.yaml` (`REQ-CONFIG-463`) sparsely — removing keys returned to their default when no lower layer states them, and writing explicit `null` or `false` when overriding a lower layer (`REQ-CONFIG-053`).
5. **Run defaults and security policy.** The run default permission mode (`REQ-CONFIG-324`), access outside the workspace (`REQ-CONFIG-323`), the non-interactive secret-redaction statement (`REQ-CONFIG-326`), and the six confinement and egress controls (`REQ-SANDBOX-113`–`REQ-SANDBOX-118`, `REQ-SANDBOX-129`, `REQ-SANDBOX-130`) SHALL remain operable on the Permissions page beneath the matrix.
   *Revision 2:* the run default permission mode's control is clause 1's heads, one radio group in the order strictest
   first, and no longer stands beneath the matrix.
6. **Inbound MCP surface.** Evaluated under [R-135](../requests.md#r-135): no new command family or `session.*` command is added; `config` stays `withheld` in `packages/contracts/src/inbound-ledger.ts` (`REQ-MCP-124`).
   *Revision 2:* the comparison is read by one new desktop-only command, `permissions.modes`, whose family `permissions`
   stands `withheld` in the ledger; no `session.*` command or `session.start` field is added, and `config` stays
   `withheld`.

   > *Revision 1 said, and no longer governs:* "no new command family … is added".

**Why, and what it costs.** The owner approved the `01-posture-matrix` direction for Settings › Permissions ([R-148](../requests.md#r-148)) so an operator can read the workspace's effective security posture and every role's permissions in one table, see load-time permission fallbacks immediately as gaps instead of buried log warnings, and edit or reset a role's mode, read-only flag and artifact-publishing grant inline without editing `agents.yaml` by hand.

What it costs:
- **Per-role permission writes widen the desktop save surface.** Three per-role keys (`permission_mode`, `read_only`, `can_publish_artifacts`) now write through destination 1 beside a role's `model` and `thinking`; `tools`, `delegates_to`, `tool_restrictions` and creating or deleting roles remain file-edited.
- **Role permission changes stay Tier A.** Like model and reasoning edits on Personas, per-role permission edits take effect once saved and reloaded (`REQ-CONFIG-261`) and are never widened by Tier B (`REQ-CONFIG-264`).
- **Disjoint cases on shared requirements (OQ-237).** On `REQ-CONFIG-256`, this directive adds per-role `permission_mode`, `read_only` and `can_publish_artifacts`, disjoint from `PD-WORKSPACE-002` (`instructions.overrides`) and `PD-CONFIG-003` (`runtime.child_timeout`, `runtime.improvement_collector_timeout`). On `REQ-CONFIG-320`, this directive adds the posture strip and roles × permissions matrix ahead of the Permissions page's existing controls, disjoint from `PD-CONFIG-012` (the split of Runtime across Delegation, Permissions and Review). On `REQ-CONFIG-417`, those three per-role permission fields join destination 1, disjoint from `PD-WORKSPACE-002` (instruction switches), `PD-CONFIG-003` (runtime timeouts) and `PD-CONFIG-006` (immediate MCP server enable). On `REQ-CONFIG-464`, per-role `permission_mode`, `read_only` and `can_publish_artifacts` become screen-editable values, disjoint from `PD-CONFIG-001` (per-role MCP grants), `PD-WORKSPACE-002` (per-file instruction switches) and `PD-CONFIG-013` (`mcp_servers.web_search.url`).

**Why revision 2, and what it costs.** The owner asked for Permissions to be rethought and chose the second of three
drawn proposals. The three modes stood about 860 px down the page as three words, and no screen said that Autonomous
still refuses a force-push or that Restricted only asks before a package install. The cells come from the gate's own
evaluator, not from a table typed beside it, so they cannot drift from what a run decides. Two readings were wrong as
built: the Tools summary kept Delegate under read-only, which the gate withholds, and the editor read a role's
`tool_restrictions` as its own tools, where they limit a child it starts. What it costs:

- **The cells hold for one stated case**: a fresh, attended session with the starter rules and a role that follows the mode
  and has the tool. The footer says so once; an approval already given in a session, or a role's own mode, changes the
  answer.
- **The posture strip goes.** Its three parts stand where they are answered: the mode as the chosen column, confinement in
  the security policy's status, and overrides and gaps in the footer and the filters. The "N of 3" meter is dropped; the
  strictest-first order carries it.
- **One more command crosses the process boundary.** Until the run host answers, the cells read "Reading…", and a refusal
  is stated in words while the heads stay operable.
- **On `REQ-CONFIG-320`** the case narrowed changes: the comparison and the matrix stand ahead of the run defaults and the
  security policy, and the run default mode is the comparison's heads; it stays disjoint from `PD-CONFIG-012`.

> **Narrows:** REQ-CONFIG-256, REQ-CONFIG-320, REQ-CONFIG-417, REQ-CONFIG-464
> **Extends:** REQ-CONFIG-105, REQ-CONFIG-106, REQ-CONFIG-109, REQ-CONFIG-324

*Raised by the owner, 2026-12-12, approving `01-posture-matrix`; logged as [R-148](../requests.md#r-148). Assigned `PD-CONFIG-015` against this branch's base (`PD-CONFIG-014`).*

*Revision 2, 2026-12-22: the owner chose Permissions proposal 2, the comparison of the three modes; logged as
[RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md). REQ-CONFIG-324 is extended: its control is presented
strictest first, as it requires, and gains the table it heads.*
