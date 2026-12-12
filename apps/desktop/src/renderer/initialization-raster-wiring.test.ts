import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * PD-WORKSPACE-013 (R-152): the Settings › Initialization readiness raster's one row action reaches this window's ONE
 * bridge, and the command it lands on is `mcp.setup` with `action: 'start'` — the press Settings › Tools offers for
 * the same setup — and never `initialization.start`, whose two surfaces and single dialog REQ-WORKSPACE-113 fixes.
 * The roots mount under Electron, so — as `web-search-wiring.test.ts` and its siblings do — what pins the wiring is
 * its source: this file follows the press's path name by name, from the raster's button through the Project page to
 * the bridge call, and holds that the command sent is that one.
 *
 * What the raster itself decides is held in the package that decides it, beside the drawing
 * (`packages/ui/src/settings/InitGrid.test.ts`, `ProjectSettings.test.ts`): which words the one action carries, the
 * condition it is held under, the press its drawn button takes, and what a refusal leaves on screen. What is pinned
 * here is that the press is the MCP category's own, that the props reach it, and that the command is `mcp.setup`.
 */
const source = (file: string): string => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
const ui = (file: string): string => readFileSync(new URL(`../../../../packages/ui/src/settings/${file}`, import.meta.url), 'utf8');

describe("the raster's one press reaches the window's bridge", () => {
  it("is handed the setup status and the mcp category's own start, and that press sends mcp.setup with action start", () => {
    const main = source('main.tsx');
    // The press is the category's own hook, taken once and not re-implemented for the raster.
    expect(main).toContain('const { setup: setupStatus, onSetupStart } = mcp;');
    expect(main).toContain('const r = await onSetupStart();');
    expect(main).toContain('setup: setupStatus, onSetUpAgain: setUpAgain,');
    // What that press sends, pinned where the hook sends it: `mcp.setup` with `action: 'start'`, and one such call.
    expect(main).toContain("const r = await bridge.command({ kind: 'mcp.setup', action: 'start' });");
    expect(main.split("'mcp.setup', action: 'start'")).toHaveLength(2);
    // The props reach the Project category, and SettingsView passes them on unchanged.
    expect(main).toContain('projectInit={projectInit /* Part AS */}');
    const view = readFileSync(new URL('../../../../packages/ui/src/SettingsView.tsx', import.meta.url), 'utf8');
    expect(view).toContain('<ProjectInitSettings {...projectInit} />');
  });

  it("opens no dialog and reaches no initialization.start — the card's own button stays the page's only one", () => {
    const grid = ui('InitGrid.tsx');
    expect(grid).toContain('data-action="init-grid-set-up-again"');
    // Every mention of `initialization.start` in these two files is prose: no line of code names it, so nothing the
    // raster presses can reach REQ-WORKSPACE-113's manual re-initialization or its dialog.
    const mentions = (text: string): string[] => text.split('\n').filter((line) => line.includes('initialization.start')).map((line) => line.trim());
    expect(mentions(grid).length).toBeGreaterThan(0);
    expect(mentions(grid).every((line) => line.startsWith('*'))).toBe(true);
    const page = ui('ProjectSettings.tsx');
    expect(mentions(page).length).toBeGreaterThan(0);
    expect(mentions(page).every((line) => line.startsWith('*'))).toBe(true);
    expect(grid).not.toContain('ProjectSetupDialog');
    expect(grid).not.toContain('onInitialize');
  });

  it("hands the raster the Project page's own press, which re-reads the record once the press has landed", () => {
    const page = ui('ProjectSettings.tsx');
    expect(page).toContain('<InitGrid state={state} setup={setup} onSetUpAgain={setUpAgain} />');
    expect(page).toContain('return await pressSetUpAgain(onSetUpAgain, onRefresh);');
    // REQ-WORKSPACE-115: the re-read is the page's own refresh, and it happens on a landing press alone.
    const derivation = page.slice(page.indexOf('export async function pressSetUpAgain'), page.indexOf('export function ProjectInitSettings'));
    expect(derivation).toContain('if (r.ok) await reRead();');
  });
});
