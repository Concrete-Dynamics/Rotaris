## The Permissions tools summary keeps Delegate under read-only

For a role with `read_only: true`, Settings › Permissions still marks the Delegate channel active, although the tool
registry withholds `delegate` from a read-only role together with every write and terminal tool. The same summary counts
`artifact_write` as Write, while the registry keeps that tool for a read-only role. The page therefore states a channel the
role does not have and hides one it has. Found by reading the code while planning
[RQ-20261222-M3K8TW](../../product/request-records/rq-20261222-m3k8tw.md).

## Specs

[`PD-CONFIG-015`](../../product/directives/pd-config-015.md#pd-config-015) clause 2 makes the Tools column a summary
"reflecting declared tools and active narrowing"; read-only is such a narrowing (REQ-CONFIG-105). Revision 2 names as
withheld what the gate's read-only set leaves out.

## Relevant files

- `packages/agent-tools/src/registry.ts` — `READ_ONLY_CLASS` omits `delegate`; the `read_only` filter withholds it.
- `packages/ui/src/settings/PermissionsSettings.tsx` — the Delegate channel's `active` has no read-only term, and `WRITE_TOOLS` holds `artifact_write`.

## Outcome — repaired 2026-12-23

`toolChannelsOf` in `packages/ui/src/settings/PermissionsSettings.tsx` names the channels in words and, for a read-only
role, keeps a channel only where one of its declared tools is in the gate's read-only class, which the run host sends with
the `permissions.modes` answer (`readOnlyTools`); the others are named as withheld ("Write, Terminal, Delegate withheld").
`artifact_write` is no Write channel: it publishes, and the Publish column says so. Until the class is known a read-only
role names no channel rather than guess one. The tests are in `packages/ui/src/settings/permissions-matrix.test.ts`.
