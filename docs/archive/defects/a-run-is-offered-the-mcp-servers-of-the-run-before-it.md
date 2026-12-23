## A run is offered the MCP servers of the run before it

With the servers unchanged, a run whose personas carried other servers than the run before it was offered the earlier run's. The
run host remembered the discovery and each role's surface under a version it raised only when the merged `mcp_servers` changed;
`mcp_servers`, `mcp_tools` and `tools` of a persona were in neither key. So the first run of a process decided: after one that
carried `docs`, the next was offered `docs` whatever it was assigned, and could call it; after one that carried none, a server
assigned later was listed without its tools. Two runs side by side answered each other the same way.

No run profile is needed. Editing a persona's `mcp_servers` in `agents.yaml` between two runs is enough, and the file was the same
on `main` at `2d9100cb5`. Named run profiles made it an everyday case, and driving the built application with two profiles and
Standard in turn found it on 2026-12-23: the run on Standard, which assigns no server, called a tool of the first profile's server.
It stayed hidden where the runs also differed in their native tools, because the reserved names are part of the surface's key.

## Specs

REQ-MCP-061 and REQ-MCP-104 (a role is offered the servers it carries, under its grants), REQ-MCP-062 (a printed name is
callable), REQ-MCP-047 (a configuration load asks the servers again), [`PD-CONFIG-021`](../../product/directives/pd-config-021.md#pd-config-021)
clauses 1 and 4 (a run takes its own profile's assignments).

## Relevant files

- `apps/desktop/src/run-host/mcp.ts` — `prepare`, `surfaceFor`, `newConfiguration`.

## Outcome — repaired 2026-12-23

`prepare` is remembered by the servers it asks, each by REQ-MCP-047's identity, and `surfaceFor` by what the surface is resolved
from: the role's assignment and the run's own servers. The version counter is gone. Two weaknesses beside it went with it: a load
by another run no longer costs a waiting run the answers it already had, and a surface read before a server was asked is not kept.

**Tests.** `apps/desktop/src/run-host/mcp.test.ts`, "each run is offered the servers its own configuration assigns", without a profile.
`apps/desktop/src/run-host/profile-journey.test.ts`, "V1", over the run host as its process builds it and real server processes: two
profiles and Standard, one after the other and at once, for the entry role and a delegated one. All red before the repair.
