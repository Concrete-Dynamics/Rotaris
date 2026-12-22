import { ACP_MAX_MESSAGE_BYTES, SESSION_START_WAIT_MS } from '@rotaris/contracts';
import { createLineFramer, millis, type Timers } from '@rotaris/kernel';
import { createBridgeConnect } from './bridge-link.js';
import { BridgeProtocol } from './bridge-protocol.js';

/**
 * THE BRIDGE'S RUNTIME (PD-MCP-006 clause 1; ADR-0069 points 1, 2 and 14): standard input framed and bounded into the
 * protocol engine, the engine's messages written to standard output one per line and NOTHING ELSE there, diagnostics on
 * standard error, the link to the running instance. It resolves with the exit status once standard input has ended and
 * everything written has been flushed — the client closing the pipe is how a bridge ends.
 */
export interface BridgeRuntimeDeps {
  readonly stdin: NodeJS.ReadableStream;
  readonly stdout: NodeJS.WritableStream;
  readonly stderr: NodeJS.WritableStream;
  readonly dataDir: string;
  readonly timers: Timers;
  readonly rules?: string | undefined;
  readonly agentVersion: string;
}

export function runAcpBridge(deps: BridgeRuntimeDeps): Promise<number> {
  return new Promise<number>((resolve) => {
    let finished = false;
    const finish = (code: number): void => {
      if (finished) return;
      finished = true;
      // The last write's callback is the flush: a status read before it would lose the final answer.
      deps.stdout.write('', () => resolve(code));
    };
    const log = (message: string): void => { deps.stderr.write(`rotaris-acp: ${message}\n`); };
    const protocol: BridgeProtocol = new BridgeProtocol({
      write: (line) => { if (!finished) deps.stdout.write(`${line}\n`); },
      agentVersion: deps.agentVersion,
      rules: deps.rules,
      log,
      connect: createBridgeConnect({
        dataDir: deps.dataDir,
        timers: deps.timers,
        welcomeMs: millis(10_000),
        // A prompt that starts a session is answered once it has started, whatever its tree takes (PD-GIT-007 clause 8).
        requestMs: millis(SESSION_START_WAIT_MS + 30_000),
        log,
        onClosed: (reason) => { log(reason); protocol.onLinkClosed(reason); },
      }),
    });
    const framer = createLineFramer({ maxBytes: ACP_MAX_MESSAGE_BYTES, onLine: (line) => protocol.onLine(line), onOversize: (n) => protocol.onOversize(n) });
    deps.stdin.on('data', (chunk: Buffer | string) => framer.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk));
    deps.stdin.on('end', () => { framer.end(); protocol.end(); finish(0); });
    deps.stdin.on('error', (cause: Error) => { log(`standard input failed: ${cause.message}`); protocol.end(); finish(1); });
    // A client that closed our output is gone: there is nobody left to answer.
    deps.stdout.on('error', () => { protocol.end(); finished = true; resolve(0); });
  });
}
