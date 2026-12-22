## Persona Tools cell does not open the MCP grant editor

Settings → Personas renders Tools as a comma-separated list or an em dash. The cell has no focusable control or activation handler, so the existing grants cannot be inspected or edited from this table. Found by reading the current rendering; this note does not claim that existing grants are lost at runtime.

Since [`PD-CONFIG-011`](../product/directives/pd-config-011.md#pd-config-011) revision 2 (2026-12-22) there is no Tools column: the cell is the tool line under the persona's identifier, drawn only where the files state a list. It stays inert, so the gap this note records is unchanged.

## Specs

[PD-CONFIG-001](../product/directives/pd-config-001.md#pd-config-001) requires a per-persona grant editor in the Tools cell. [PD-CONFIG-019](../product/directives/pd-config-019.md#pd-config-019) distinguishes those grants from the Tools page. The Models and Personas presentation pass retains the existing Tools data and does not change grant behavior.

## Relevant files

- [`packages/ui/src/settings/ConfigSettings.tsx`](../../packages/ui/src/settings/ConfigSettings.tsx) — `PersonasSettings` renders `r.tools` as text.
