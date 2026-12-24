## A code-intelligence setup status can show another workspace's run

With two workspaces open, the fixture window's MCP and Initialization pages showed "Index the project: Succeeded
(73,0 s)" although its own `.serena` had not changed; at the same time the other workspace was being indexed. The
run host kept one setup status for the process without a workspace identity, so `mcp.setup` answered every window
with whatever setup had last run.

## Specs

- `REQ-MCP-099` — the setup status is the code-intelligence project setup of a workspace; a window describes its own.
  Repaired by carrying `workspaceRoot` on the status and answering another workspace with its own idle status.

## Relevant files

- `apps/desktop/src/run-host/mcp.ts` — `idleSetup`, `setupStatus`, `cancelSetup`, `startSetup`.
- `apps/desktop/src/run-host/dispatch.ts` — `mcp.setup` passes the requesting workspace root.
- `packages/contracts/src/mcp.ts` — `McpSetupStatusSchema.workspaceRoot`.
- `packages/ui/src/settings/InitGrid.tsx` — the head names this workspace's own setup.
