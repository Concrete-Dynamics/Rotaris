## Initialization keeps a stale setup status after its run

The renderer reads the `mcp.setup` status when it mounts and polls it only while that status says `running`. An
initialization run that performs the setup does not make the renderer read it again, so after the run ends Settings ›
Initialization's setup rows can still show the status from before it: no setup, or the previous outcome. Found by reading
the code while planning [RQ-20261222-M3K8TW](../../product/request-records/rq-20261222-m3k8tw.md).

## Specs

[`PD-WORKSPACE-013`](../../product/directives/pd-workspace-013.md#pd-workspace-013) draws the setup's steps "from the setup
status `mcp.setup` answers with"; a status read before the run is not that answer, and the rows then state as the last
setup one that is no longer the last.

## Relevant files

- `apps/desktop/src/renderer/main.tsx` — reads the setup status on mount and polls only while `setup.state === 'running'`.
- `packages/ui/src/settings/InitGrid.tsx` — draws the setup rows from that status.

## Outcome — repaired 2026-12-23

`useMcp` in `apps/desktop/src/renderer/main.tsx` takes whether this window's initialization run is under way and reads the
setup status at mount and again whenever that changes, so the run's end brings its outcome. The source pin is in
`apps/desktop/src/renderer/initialization-raster-wiring.test.ts`.
