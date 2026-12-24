## A session's later run keeps calling a tool server as it was defined for an earlier one

A session holds one connection per MCP server **name** for as long as it lives. Where the server's definition changes between two
runs of that session (its address, command, arguments or environment), the later run is offered the tools of the new definition,
which discovery asked afresh, and its calls go to the server connected under the old one. A new session is not affected. Neither is
which servers a run may use: that is read from the run's own configuration.

Found by reading the code on 2026-12-23, while every cache of the run host was checked for carrying one run's configuration into
another; not reproduced. A run profile cannot cause it, since a profile assigns servers and never defines one.

## Specs

REQ-MCP-047 (a configuration load asks the servers again) states it for discovery. REQ-MCP-067 has one connection per server per
session and names no change of its definition.

## Relevant files

- `packages/mcp/src/sessions.ts` — `SessionConnections.connect` answers from `entries` by name and reads the description only for
  a connection it makes.
- `apps/desktop/src/run-host/mcp.ts` — `connectionsFor` keeps one `SessionConnections` per session id until the process ends.

## Outcome

Reproduced and repaired 2026-12-24. `packages/mcp/src/mcp.test.ts` connects a session to one definition, demands another
under the same name and sees the same connection (one process) returned; `packages/mcp/src/sessions.ts` now keeps the
definition on `Connected` and, when a demand names a changed one, releases the connection and establishes the new one.
