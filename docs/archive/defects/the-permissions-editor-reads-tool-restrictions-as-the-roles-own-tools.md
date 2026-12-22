## The Permissions editor reads tool restrictions as the role's own tools

`personas.<role>.tool_restrictions` maps a child role's name to the tools that child gets when this role starts it. The
Permissions editor applies the map to the role's own declared tools and prints "Restrictions on:" as though it limited the
role itself. A reader is told that a role is narrowed when it is not, and is not told which child is. Found by reading the
code while planning [RQ-20261222-M3K8TW](../../product/request-records/rq-20261222-m3k8tw.md).

## Specs

REQ-CONFIG-103 and the engine apply each entry to the child it names.
[`PD-CONFIG-015`](../../product/directives/pd-config-015.md#pd-config-015) clause 3(e) asks for a read-only readout of the
field; revision 2 reads it as the limit of a named child.

## Relevant files

- `packages/config/src/sections/personas.ts` — the field's shape: child role name to allowed tools.
- `packages/contracts/src/config.ts` — describes the field as narrowing a named child's tools.
- `packages/engine/src/children/personas.ts` — applies an entry to the child named.
- `packages/ui/src/settings/PermissionsSettings.tsx` — applies the role's own map to its own tools and prints "Restrictions on:".

## Outcome — repaired 2026-12-23

The editor's Tool limits row in `packages/ui/src/settings/PermissionsSettings.tsx` lists each entry as the child it names
and the tools that child gets when the role starts it ("`ui-verifier` started by it gets only …", "gets no tools" for an
empty list), and says where the file sets it. Reading the engine while repairing it showed one case the note did not name:
`toolRestrictionsFor` also applies an entry naming the role itself to the role's own tools, so such an entry reads "It gets
…"; PD-CONFIG-015 revision 2 clause 3(e) now says so. The tests are in `packages/ui/src/settings/permissions-matrix.test.ts`.
