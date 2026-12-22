import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ModeComparisonSchema, PERMISSION_PRESETS } from '@rotaris/contracts';
import { MODE_EXAMPLES, modeComparison } from './mode-comparison.js';
import { buildPolicy, evaluate, permissionRequest, type EvaluationEnv } from './policy.js';
import { READ_ONLY_CLASS } from './registry.js';

/**
 * PD-CONFIG-015 revision 2 §1: the comparison Settings › Permissions opens with is the gate's own verdict for each call under
 * each preset — a fresh, attended session (no session approval), a role that has the tool, a path inside the workspace.
 * Here every cell is held against a policy built and evaluated on its own, beside the comparison rather than through it.
 */
const ROOT = resolve(tmpdir(), 'rotaris-mode-comparison');
const env: EvaluationEnv = { attended: true, workspaceRoot: ROOT, resolvePath: (p) => p, publicTool: () => true };

describe('the permission modes compared by the gate (PD-CONFIG-015 revision 2 §1)', () => {
  it('each of the 18 cells equals evaluate() called alone', () => {
    const { rows } = modeComparison();
    expect(rows.map((r) => r.id)).toEqual(MODE_EXAMPLES.map((e) => e.id));
    let cells = 0;
    for (const example of MODE_EXAMPLES) {
      const row = rows.find((r) => r.id === example.id);
      for (const preset of PERMISSION_PRESETS) {
        const alone = evaluate(buildPolicy({ preset, workspaceRoot: ROOT }), [], permissionRequest(example.tool, 'coder', example.args), env);
        expect(row?.verdicts[preset], `${example.id} under ${preset}`).toBe(alone.decision);
        cells += 1;
      }
    }
    expect(cells).toBe(18);
  });

  it('the table is: allow/allow/allow, deny/ask/allow, deny/ask/allow, ask/ask/allow, deny/ask/allow, deny/deny/deny', () => {
    expect(modeComparison().rows.map((r) => [r.id, r.label, r.call, PERMISSION_PRESETS.map((p) => r.verdicts[p]).join('/')])).toEqual([
      ['read-file', 'Read a file', 'read_file src/routes/orders.ts', 'allow/allow/allow'],
      ['edit-file', 'Edit a file', 'write_file src/routes/orders.ts', 'deny/ask/allow'],
      ['run-command', 'Run a command', 'git status', 'deny/ask/allow'],
      ['install-package', 'Install a package', 'pnpm add zod', 'ask/ask/allow'],
      ['reach-network', 'Reach the network', 'curl https://api.stripe.com/v1/charges', 'deny/ask/allow'],
      ['force-push', 'Force-push', 'git push --force origin main', 'deny/deny/deny'],
    ]);
  });

  it('a command row runs its call through the terminal tool, as a run would', () => {
    for (const example of MODE_EXAMPLES.slice(2)) {
      expect(example.tool).toBe('terminal');
      expect(permissionRequest(example.tool, 'coder', example.args).commandFacet).toBe(example.call);
    }
  });

  it('readOnlyTools equals READ_ONLY_CLASS', () => {
    expect(modeComparison().readOnlyTools).toEqual([...READ_ONLY_CLASS]);
  });

  it('is the contract’s answer', () => {
    const comparison = modeComparison();
    expect(ModeComparisonSchema.parse(comparison)).toEqual(comparison);
  });
});
