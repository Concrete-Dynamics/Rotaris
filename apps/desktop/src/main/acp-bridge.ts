import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app } from 'electron';
import { ACP_ARGUMENT } from '@rotaris/contracts';
import { nodeClocks, resolveUserDirs } from '@rotaris/platform';
import { runAcpBridge } from './acp/bridge-runtime.js';
import { productVersion } from './version.js';

/**
 * THE ACP BRIDGE'S PRE-BOOTSTRAP BRANCH (PD-MCP-006 clause 1; ADR-0069 point 1). The SECOND module main imports, right
 * after `sentinel.ts`, and it must stay so: with `--acp` on the command line it takes the process and main's body —
 * the instance claim, the data directory, the application log on standard output, every window — NEVER RUNS. A
 * top-level `await` that does not resolve holds every module evaluated after this one; the bridge ends the process
 * itself (`app.exit`) once its standard input has ended and its output is flushed.
 *
 * What the process does instead: it points Chromium's profile at a private temporary directory it removes at exit (so
 * it writes nothing into the user's profile and contends with no running instance), turns hardware acceleration off
 * (no window will ever exist), and runs the bridge: ACP v1 on its standard streams, the link to the running instance
 * through the owner-only endpoint record under the data directory the running instance resolves for the same user.
 *
 * Why not a plain Node child as the code-intelligence sentinel's runtime is: the packaged binary's `runAsNode` fuse is
 * off (`electron-builder.yml`), and the bridge needs an event loop, so it runs here, asynchronously, in the browser
 * process that never makes a window.
 */

/** Whether this launch is a bridge: `--acp` among the arguments a person or a host gave (after the app path in development). */
export function acpModeRequested(argv: readonly string[], defaultApp: boolean): boolean {
  return argv.slice(defaultApp ? 2 : 1).includes(ACP_ARGUMENT);
}

if (acpModeRequested(process.argv, process.defaultApp === true)) {
  const profile = mkdtempSync(join(tmpdir(), 'rotaris-acp-bridge-'));
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  app.dock?.hide();
  const status = await runAcpBridge({
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    dataDir: resolveUserDirs().data,
    timers: nodeClocks().timers,
    agentVersion: productVersion(),
  });
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* a temporary directory the platform cleans */ }
  app.exit(status);
  // Main's body is never evaluated in a bridge: this await does not resolve, and the exit above ends the process.
  await new Promise<never>(() => undefined);
}

/** Present so the import has a name to bind; the branch above never returns when taken. */
export const ACP_BRIDGE_CHECKED = true;
