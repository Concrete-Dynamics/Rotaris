import type { AcpSurfaceState, CommandOutcome } from '@rotaris/contracts';
import type { CommandHandlers } from './context.js';

/**
 * THE ACP SURFACE'S SETTINGS COMMANDS (PD-MCP-006 clause 2; ADR-0069 point 4). `acp.status` re-reads the surface;
 * `acp.setEnabled` writes the persisted switch and binds or unbinds the owner-private endpoint (`acp-surface.ts`). The
 * token is never carried here: the owner-only endpoint record is the one place it is written.
 */
export interface AcpControl {
  readonly state: () => AcpSurfaceState;
  readonly enable: () => Promise<CommandOutcome>;
  readonly disable: () => Promise<CommandOutcome>;
}

export function acpCommands(control: AcpControl): Pick<CommandHandlers, 'acp.status' | 'acp.setEnabled'> {
  return {
    'acp.status': () => ({ ok: true, value: control.state() }),
    'acp.setEnabled': async (req) => (req.enabled ? control.enable() : control.disable()),
  };
}
