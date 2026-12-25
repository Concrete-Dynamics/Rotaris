import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * PD-WORKSPACE-013 revision 2: Settings › Initialization sends no `mcp.setup` at all. The setup's restart lives on Settings ›
 * MCP servers alone, and the Initialization page's one link only opens that page at the code-intelligence card. The roots
 * mount under Electron, so — as `web-search-wiring.test.ts` and its siblings do — what pins the wiring is its source.
 *
 * What the page itself draws and holds is tested beside it (`packages/ui/src/settings/InitGrid.test.ts`,
 * `ProjectSettings.test.ts`, `setup-attention.test.ts`).
 */
const source = (file: string): string => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
const ui = (file: string): string => readFileSync(new URL(`../../../../packages/ui/src/${file}`, import.meta.url), 'utf8');
/** The lines that are code, not prose: a comment may name a command it does not send. */
const code = (text: string): string => text.split('\n').filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line)).join('\n');

describe('Settings › Initialization starts no code-intelligence setup', () => {
  it('no Initialization source sends mcp.setup, and the one start is the MCP servers card\'s', () => {
    for (const file of ['settings/InitGrid.tsx', 'settings/ProjectSettings.tsx', 'settings/project-init.ts']) {
      expect(code(ui(file))).not.toContain('mcp.setup');
      expect(code(ui(file))).not.toContain('onSetupStart');
    }
    const main = source('main.tsx');
    expect(main.split("'mcp.setup', action: 'start'")).toHaveLength(2);
    expect(main).not.toContain('onSetUpAgain');
    expect(main).toContain("const r = await bridge.command({ kind: 'mcp.setup', action: 'start' });");
  });

  it('the link opens the code-intelligence card on MCP servers', () => {
    const view = ui('SettingsView.tsx');
    expect(view).toContain("<ProjectInitSettings {...projectInit} onOpenMcpSetup={() => openSetupItem('mcp', t('settings.pages.codeIntelligence'))} />");
    expect(ui('settings/pages.ts')).toContain("{ get label() { return t('settings.pages.codeIntelligence'); }, page: 'mcp', target: '[data-mcp-setup]' }");
  });

  it('the setup status is read again when an initialization run ends, since that run may have run the setup', () => {
    const main = source('main.tsx');
    expect(main).toContain('const mcp = useMcp(init.state?.view.running === true);');
    expect(main).toContain('useEffect(() => { queueMicrotask(() => { void readSetup(); }); }, [readSetup, initRunning]);');
  });

  it('Refresh reads the record and the setup\'s status, and every answer and refusal reaches the page (review built-initialization-1, findings 1 and 2)', () => {
    const main = code(source('main.tsx'));
    // Refresh reads both, and answers with the record's read.
    expect(main).toContain('const { onRefresh: readRecord } = init;');
    expect(main).toContain('const { readSetup, setupError } = mcp;');
    expect(main).toContain('onRefresh: async () => { const [read] = await Promise.all([readRecord(), readSetup()]); return read; },');
    // Refresh and Check again answer their refusals instead of dropping them.
    expect(main).toContain("onRefresh: useCallback(() => send({ kind: 'initialization.read' }), [send]),");
    expect(main).toContain("onCheckAgain: useCallback(() => send({ kind: 'initialization.resolve' }), [send]),");
    // A refused first read, and a refused status read, are kept for the page to say.
    expect(main).toContain('else setError(refusal(r));');
    expect(main).toContain('else setSetupError(refusal(r));');
    // With no workspace the page is not drawn, so SettingsView says to open one.
    expect(main).toContain('projectInit={workspace === null ? undefined : projectInit /* Part AS */}');
  });
});
