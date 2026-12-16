import { CONTRACT_SCHEMA_VERSION, ACP_ENDPOINT_KIND, type AcpEndpointToMain } from '@rotaris/contracts';
import { millis } from '@rotaris/kernel';
import { nodeClocks, superviseUtilityProcess } from '@rotaris/platform';
import { createAcpEndpointHost } from './host.js';
import { createAcpEndpointServer } from './server.js';

/**
 * THE ACP ENDPOINT — a `utilityProcess` of its own (PD-MCP-006; ADR-0069 point 5, the seventh process kind beside the
 * inbound listener of ADR-0067). Forked from the one shipped binary when the user switches ACP on, it holds three things:
 * the owner-private socket or pipe, this exposure's token, and the connections that presented it. It splits, bounds,
 * parses and validates every frame a bridge sends and relays only validated requests to main; it holds NO session lock,
 * NO store and NO session, and decides nothing a session does — main's coordinator does (`main/acp-sessions.ts`).
 *
 * R-091: the first thing it starts is how it ends when nothing else ends it, as every utility process of the instance.
 */
superviseUtilityProcess({
  process,
  name: 'acp endpoint',
  logError: (message) => { process.parentPort.postMessage({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'log', level: 'error', message } }); },
  timers: nodeClocks().timers,
});

const port = process.parentPort;
const post = (message: AcpEndpointToMain): void => { port.postMessage(message); };
const log = (message: string, level: 'info' | 'warn' = 'info'): void => { post({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'log', level, message } }); };

const server = createAcpEndpointServer({
  timers: nodeClocks().timers,
  helloMs: millis(5_000),
  log,
  onOpen: (connection, hello) => { post({ v: CONTRACT_SCHEMA_VERSION, opened: { connection, client: hello.client, elicitation: hello.elicitation } }); },
  onFrame: (connection, frame) => { post({ v: CONTRACT_SCHEMA_VERSION, frame: { connection, id: frame.id, request: frame.request } }); },
  onClose: (connection, reason) => { post({ v: CONTRACT_SCHEMA_VERSION, closed: { connection, reason } }); },
});

const host = createAcpEndpointHost({ server, post, log });

port.on('message', (event: { data: unknown }) => {
  void host.apply(event.data).catch((error: unknown) => { log(`acp endpoint: a message from main failed: ${error instanceof Error ? error.message : String(error)}`, 'warn'); });
});

post({ v: CONTRACT_SCHEMA_VERSION, event: { kind: 'ready', process: ACP_ENDPOINT_KIND, pid: process.pid } });
