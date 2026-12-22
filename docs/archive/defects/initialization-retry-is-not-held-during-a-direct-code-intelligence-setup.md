## Initialization's Retry is not held during a direct code-intelligence setup

While a code-intelligence setup started from Settings › MCP servers is running, Settings › Initialization still offers an
enabled "Retry initialization" (or Initialize). Pressed, the initialization asks the run host for the setup, the host
refuses because one is already running, and the refusal is recorded as the initialization's last error. The reader sees a
second failure that only the timing caused. Found by reading the code while planning
[RQ-20261222-M3K8TW](../../product/request-records/rq-20261222-m3k8tw.md).

## Specs

REQ-MCP-112 refuses a second concurrent setup, and REQ-WORKSPACE-114 holds the card's button only while an initialization
runs. Nothing holds it for a setup started elsewhere, so the refusal REQ-MCP-112 requires is presented as a failure of
the workspace's initialization. [`PD-WORKSPACE-013`](../../product/directives/pd-workspace-013.md#pd-workspace-013) revision 2
holds the main control, with its reason, while a code-intelligence setup is under way.

## Relevant files

- `apps/desktop/src/run-host/mcp.ts` — refuses a setup while `state === 'running'`.
- `apps/desktop/src/main/initialization.ts` — records that refusal as a retryable failure, which becomes `lastError`.
- `packages/ui/src/settings/project-init.ts`, `ProjectSettings.tsx` — the button is disabled only from `card.buttonDisabled`, which ignores the setup status.

## Outcome — repaired 2026-12-23

`projectInitControls` (`packages/ui/src/settings/project-init.ts`) holds the main control while the setup status the page
already reads says `running`, with the reason "A setup run is already under way.", and holds Initialize and Check again
while either request is in flight. `ProjectSettings.test.ts`, "Retry is held while setup.state is running" and "Check again
and Initialize hold each other", hold it. The run host's refusal and main's recording of it are unchanged.
