import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

vi.mock('electron', () => ({ app: {} }));

/** PD-MCP-006 clause 1 / ADR-0069 point 1: the `--acp` branch, and its place before main's body. */
describe('the ACP bridge branch', () => {
  it('is taken for --acp among the arguments, in a packaged and in a development launch', async () => {
    const { acpModeRequested } = await import('./acp-bridge.js');
    expect(acpModeRequested(['/opt/Rotaris/rotaris', '--acp'], false)).toBe(true);
    expect(acpModeRequested(['/opt/Rotaris/rotaris', '--no-sandbox', '--acp'], false)).toBe(true);
    expect(acpModeRequested(['electron', 'out/main/index.js', '--acp'], true)).toBe(true);
    expect(acpModeRequested(['/opt/Rotaris/rotaris'], false)).toBe(false);
    expect(acpModeRequested(['/opt/Rotaris/rotaris', '/home/u/project'], false)).toBe(false);
    expect(acpModeRequested(['electron', '--acp'], true)).toBe(false);
    expect(acpModeRequested(['/opt/Rotaris/rotaris', '--acp=1'], false)).toBe(false);
  });

  it('is imported second, after the sentinel and before anything of main\'s own', () => {
    const index = readFileSync(fileURLToPath(new URL('./index.ts', import.meta.url)), 'utf8');
    const imports = index.split('\n').filter((l) => /^import /.test(l));
    expect(imports[0]).toBe("import './sentinel.js';");
    expect(imports[1]).toBe("import './acp-bridge.js';");
  });
});
