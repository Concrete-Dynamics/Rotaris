import { resolve, sep } from 'node:path';
import { PERMISSION_PRESETS, type Decision, type ModeComparison, type PermissionPreset } from '@rotaris/contracts';
import { buildPolicy, evaluate, permissionRequest, type EvaluationEnv } from './policy.js';
import { READ_ONLY_CLASS } from './registry.js';

/**
 * PD-CONFIG-015 revision 2 §1: the six typical calls Settings › Permissions compares the modes on. A call stands as the tool
 * and the arguments a run hands the gate; a command runs through `terminal`, whose `command` is the facet the rules read.
 */
export interface ModeExample {
  readonly id: string;
  readonly label: string;
  /** The call as the page prints it. */
  readonly call: string;
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
}

const FILE = 'src/routes/orders.ts';
const command = (id: string, label: string, line: string): ModeExample => ({ id, label, call: line, tool: 'terminal', args: { command: line } });

export const MODE_EXAMPLES: readonly ModeExample[] = Object.freeze([
  { id: 'read-file', label: 'Read a file', call: `read_file ${FILE}`, tool: 'read_file', args: { path: FILE } },
  { id: 'edit-file', label: 'Edit a file', call: `write_file ${FILE}`, tool: 'write_file', args: { path: FILE } },
  command('run-command', 'Run a command', 'git status'),
  command('install-package', 'Install a package', 'pnpm add zod'),
  command('reach-network', 'Reach the network', 'curl https://api.stripe.com/v1/charges'),
  command('force-push', 'Force-push', 'git push --force origin main'),
]);

/**
 * The setting every cell is decided in: a fresh session (no session approval), attended, a role that has the public tool,
 * and a workspace the relative path lies inside. Nothing touches the disk; the resolver takes a path as it is.
 */
const ROOT = resolve(sep, 'workspace');
const ENV: EvaluationEnv = { attended: true, workspaceRoot: ROOT, resolvePath: (p) => p, publicTool: () => true };
const PERSONA = 'mode-comparison';

/** PD-CONFIG-015 revision 2 §§1, 6: each cell is `evaluate` over `buildPolicy`, the functions every run's gate calls. */
export function modeComparison(): ModeComparison {
  const policies = PERMISSION_PRESETS.map((preset) => [preset, buildPolicy({ preset, workspaceRoot: ROOT })] as const);
  return {
    rows: MODE_EXAMPLES.map(({ id, label, call, tool, args }) => {
      const req = permissionRequest(tool, PERSONA, args);
      const verdicts = Object.fromEntries(policies.map(([preset, policy]) => [preset, evaluate(policy, [], req, ENV).decision])) as Record<PermissionPreset, Decision>;
      return { id, label, call, verdicts };
    }),
    readOnlyTools: [...READ_ONLY_CLASS],
  };
}
