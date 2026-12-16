import { AcpMainToEndpointSchema, CONTRACT_SCHEMA_VERSION, type AcpEndpointReply, type AcpEndpointToMain } from '@rotaris/contracts';
import type { AcpEndpointServer } from './server.js';

/**
 * THE ENDPOINT PROCESS'S HANDLING OF MAIN (PD-MCP-006; ADR-0069 point 5): the three requests main makes of it — bind the
 * owner-private address with this exposure's token, unbind, read the state — and the frames main hands it for one
 * connection, or the order to close one. Pure over the server and the post port, so it is driven in a test with no
 * Electron and no socket. A message that is not one of main's is dropped with one line, never guessed at.
 */
export interface AcpEndpointHostDeps {
  readonly server: AcpEndpointServer;
  readonly post: (message: AcpEndpointToMain) => void;
  readonly log: (message: string) => void;
}

export interface AcpEndpointHost {
  /** Applies one message from main; answers whether it was one. */
  readonly apply: (raw: unknown) => Promise<boolean>;
}

export function createAcpEndpointHost(deps: AcpEndpointHostDeps): AcpEndpointHost {
  const state = (): AcpEndpointReply => ({ kind: 'acp.state', ...deps.server.state() });
  // Binds and unbinds are applied in the order they arrive, so a quick off-on cannot interleave two binds.
  let chain: Promise<unknown> = Promise.resolve();
  return {
    apply: async (raw: unknown): Promise<boolean> => {
      const parsed = AcpMainToEndpointSchema.safeParse(raw);
      if (!parsed.success) { deps.log('acp endpoint: a message from main was not one of its own and was dropped'); return false; }
      const m = parsed.data;
      if ('deliver' in m) { deps.server.deliver(m.deliver.connection, m.deliver.frame); return true; }
      if ('drop' in m) { deps.server.drop(m.drop.connection, m.drop.reason); return true; }
      const { id, request } = m;
      const run = chain.then(async (): Promise<AcpEndpointReply> => {
        switch (request.kind) {
          case 'acp.bind':
            try {
              await deps.server.bind(request.address, request.token);
              return state();
            } catch (cause) {
              return { kind: 'refused', code: 'acp.bind-failed', headline: 'The ACP endpoint could not be bound', detail: cause instanceof Error ? cause.message : String(cause) };
            }
          case 'acp.unbind':
            await deps.server.unbind();
            return state();
          case 'acp.state':
            return state();
        }
      });
      chain = run.then(() => undefined, () => undefined);
      const reply = await run;
      deps.post({ v: CONTRACT_SCHEMA_VERSION, id, reply });
      return true;
    },
  };
}
