import { installedProductVersion, nodeClocks, resolveUserDirs } from '@rotaris/platform';
import { runAcpBridge } from './bridge-runtime.js';
import { readHostRules } from './host-rules.js';

// PD-MCP-006 revision 2. This source-build entry must never import Electron or start a second coordinator.
async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') {
    process.stderr.write('Usage: node acp-headless.js [--rules-file /absolute/path/to/rules.md]\n');
    return 0;
  }
  const rules = readHostRules(args);
  return runAcpBridge({
    stdin: process.stdin, stdout: process.stdout, stderr: process.stderr,
    dataDir: resolveUserDirs().data, timers: nodeClocks().timers,
    agentVersion: installedProductVersion(import.meta.dirname), rules,
  });
}

process.exitCode = await main().catch((error: unknown) => {
  process.stderr.write(`rotaris-acp: ${error instanceof Error ? error.message : 'startup failed'}\n`);
  return 1;
});
