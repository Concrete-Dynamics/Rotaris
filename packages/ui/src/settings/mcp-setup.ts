import { t } from '@rotaris/i18n';
import type { McpSetupStatus, McpSetupStep } from '@rotaris/contracts';

/**
 * REQ-MCP-099 / PD-WORKSPACE-013 (R-152) — the code-intelligence setup's own action, and the two words it carries.
 *
 * The action is `mcp.setup` with `action: 'start'`. Settings › MCP servers has drawn its words inline since ADR-0035
 * ("Set up code intelligence for this workspace", and "Set up again" once the status reads `finished`). Since
 * PD-WORKSPACE-013 revision 2 Settings › Initialization presses nothing: its link to that card reads `setupHasRun` for its
 * own words, so the two surfaces cannot disagree about whether a setup has run.
 *
 * **Why the label depends on the status.** "Set up again" claims a setup that has already run. Where the status records
 * no run, the same press is the first one, and the application's own words for that case are the ones Settings › MCP servers
 * uses. A label may describe what the press will do; it may not report a run that never happened.
 *
 * **What that status is, and what it is not.** It is the run host's own: **one slot for the process**, assigned in
 * `run-host/mcp.ts`, and **not persisted** — a fresh process constructs it idle. It records that a setup ran; it does
 * not name the workspace that ran it. Nothing read here states the status as a fact of a workspace: the persisted record
 * of REQ-WORKSPACE-078 is the only workspace-scoped state there is, and where that record names the setup task it is the
 * *task* row that states it. A second open workspace reads the same slot, so a workspace with no run of its own can read
 * "Set up again"; Settings › Initialization marks that status as possibly another workspace's (`InitGrid.tsx`).
 */

/** REQ-MCP-099: the action's words once a setup has run — the restart. */
export const MCP_SETUP_AGAIN_ACTION = () => t('settings.mcpSetup.setUpAgain');
/** REQ-MCP-099: the same action's words before any setup has run — the first run, as Settings › MCP servers names it. */
export const MCP_SETUP_FIRST_ACTION = () => t('settings.mcpSetup.setUpCodeIntelligenceForThis');

/**
 * REQ-MCP-099: whether the setup status names a run at all — one under way, one that has finished, or the moment one
 * started. An `idle` status with no `startedAt` is a status nothing has happened in yet, and a status that has not
 * been read (`null`) is not a run either.
 */
export function setupHasRun(setup: McpSetupStatus | null): boolean {
  if (setup === null) return false;
  return setup.state !== 'idle' || setup.startedAt !== null;
}

/** REQ-MCP-099: what that one action is called, by what the status says has happened. */
export function setUpActionLabel(setup: McpSetupStatus | null): string {
  return setupHasRun(setup) ? MCP_SETUP_AGAIN_ACTION() : MCP_SETUP_FIRST_ACTION();
}

/**
 * REQ-MCP-099 / PD-WORKSPACE-013: whether a step has run to its end — one that succeeded and one that failed. A step
 * that never started (`pending`, `skipped-no-code`, `not-attempted`) ran nothing, and stating a time for it would be a
 * reading of a command that never ran. A step **in flight** has no time either, and for the same reason: the setup records
 * a step's `elapsedMs` only when the step ends (`packages/mcp/src/setup.ts` sets `status: 'running'` alone, and the
 * time with the outcome), so a duration drawn for a running step would be a claim the status never carries.
 */
const STEP_ENDED: Readonly<Record<McpSetupStep['status'], boolean>> = {
  pending: false,
  running: false,
  succeeded: true,
  failed: true,
  'skipped-no-code': false,
  'not-attempted': false,
};

/**
 * REQ-MCP-099 / PD-WORKSPACE-013: how long a step that ran to its end took, as the ONE reading both surfaces state it
 * from — Settings › MCP servers' own card and the Settings › Initialization raster draw the same step of the same status, so
 * they cannot disagree about whether it has a duration. `''` where the step never started, where it is still in flight,
 * or where the recorded time is zero (a zero says nothing a reader needs); nothing is estimated before a step runs, and
 * none is drawn while one runs, because the status records a step's time only with its outcome.
 */
export function stepElapsed(step: McpSetupStep): string {
  return STEP_ENDED[step.status] && step.elapsedMs !== null && step.elapsedMs > 0 ? `${(step.elapsedMs / 1000).toFixed(1)} s` : '';
}
