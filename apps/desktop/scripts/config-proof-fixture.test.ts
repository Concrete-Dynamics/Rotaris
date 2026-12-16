/**
 * config-proof's runtime-save scenario, as the pull request's Linux proof job found it wrong (2026-12-16), held on the
 * script's text so it does not return unseen: the capture seam matched Save at a box measured once, the "No model provider
 * is authenticated yet" notice moved the save bar 23 ms later, and the press 1 ms after that was logged "clicked" while the
 * file stayed unwritten — the Discard scenario's defect
 * (`docs/archive/defects/config-proofs-discard-leaves-the-save-status-unsaved.md`). The scenario is now driven as Discard
 * is: each press the driver's settled click confirmed landed, each step waiting for the state the one before produced.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SCRIPT = readFileSync(join(import.meta.dirname, 'config-proof.mjs'), 'utf8');
const RUNTIME = SCRIPT.slice(SCRIPT.indexOf('// 1. Settings → Runtime:'), SCRIPT.indexOf('// 2. Settings → Models:'));
const DISCARD = SCRIPT.slice(SCRIPT.indexOf('// 3. Discard:'), SCRIPT.indexOf('// 4. The composer'));

describe('config-proof\'s runtime-save presses only what has held still, and waits for what each press produced', () => {
  it('is a driven launch, not a captured one with timed clicks', () => {
    expect(RUNTIME.length).toBeGreaterThan(0);
    expect(RUNTIME).toContain('await startApp({ root: s1.root, workspace: s1.workspace');
    expect(RUNTIME).not.toContain('ROTARIS_CAPTURE_CLICKS');
    expect(RUNTIME).not.toMatch(/await launch\('runtime-save'/);
    // No clock stands in for a state: no sleep, no timer, no appointment.
    expect(RUNTIME).not.toMatch(/setTimeout|sleep\(|@\d/);
  });

  it('presses Permissions, the switch, Yes and Save through `clickLanded`, in that order, each after the state it needs', () => {
    const steps = [
      'clickLanded(d1, \'.settings__categories .nav-list__item\', { text: \'Permissions\'',
      'await until(readRuntime, (r) => r?.outside === \'false\'',
      'clickLanded(d1, OUTSIDE',
      'await until(readRuntime, (r) => r?.confirming === true',
      'clickLanded(d1, YES, { text: \'Yes\'',
      'r?.outside === \'true\' && r?.status === \'Unsaved changes\' && r?.save !== null',
      'clickLanded(d1, SAVE, { text: \'Save\'',
      'await until(readRuntime, (r) => r?.status === \'All changes saved\'',
    ];
    let at = -1;
    for (const step of steps) {
      const next = RUNTIME.indexOf(step, at + 1);
      expect(next, step).toBeGreaterThan(at);
      at = next;
    }
    expect(RUNTIME.match(/\bd1\.click\(/g) ?? []).toEqual([]);
    expect(RUNTIME).toContain('presses: { permissions: category, toggle, yes, save }');
    expect(RUNTIME).toContain('if (receipt.landed !== true) throw new Error(`runtime-save: the press');
  });

  it('keeps every file, screenshot and log check, and the evidence whatever ends the launch', () => {
    for (const check of [
      'if (!ws1.includes(\'  allow_outside_workspace: true\\n\'))',
      'if (!ws1.includes(\'# workspace configuration\\nruntime:\\n  # the workspace states two keys and inherits the rest\\n  permission_mode: ask\\n  max_depth: 2\\n\'))',
      'if (!ws1.includes(\'rotaris:\\n  delegation_strategy: single\\n\'))',
      'if (readFileSync(s1.globalFile, \'utf8\') !== GLOBAL)',
      'if (!/configuration saved/.test(log1))',
      'if (stopped1.screenshot !== \'taken\')',
      'if (stopped1.overran)',
      'stopped1 = await stopApp(driven1, { screenshot: join(output, \'runtime-save.png\') });',
      'writeFileSync(join(output, \'runtime-save.log\'), readFileSync(driven1.logFile, \'utf8\'));',
    ]) expect(RUNTIME, check).toContain(check);
    // The evidence is written in `finally`, so a failed step still leaves its log and picture.
    expect(RUNTIME.indexOf('} finally {')).toBeLessThan(RUNTIME.indexOf('stopped1 = await stopApp('));
  });

  it('Discard keeps the same settled pattern', () => {
    expect(DISCARD).toContain('clickLanded(d3, DISCARD, { text: \'Discard\'');
    expect(DISCARD).not.toContain('ROTARIS_CAPTURE_CLICKS');
  });
});
