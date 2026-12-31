import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, DELEGATION_TOOL, PUBLIC_TOOL_NAMES, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import { applyChange, pendingFrom, type PendingSettings } from './config-state.js';
import { SettingsPageContext } from './page.js';
import { ToolsBoard } from './ToolsBoard.js';
import { TOOL_CATALOGUE } from './tool-catalogue.js';
import { LAST_TOOL_NOTE, TOOL_BOARD_EDIT_SCOPE } from './tools-board.js';

/**
 * PD-CONFIG-019 revision 2: the drawn page, held against the markup — one row per public tool with one checkbox that is
 * both its state and its act, the run's policy stated once and never edited here, and an unsaved change that names its
 * persona.
 */

const runtime: ConfigSnapshot['runtime'] = {
  max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask',
  improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto',
  memory_diagnostics_enabled: false, sandbox_mode: 'off', sandbox_writable_roots: ['/ws'], sandbox_allow_network: false,
  network_egress_policy: 'ask', network_allowed_hosts: ['a.example'], network_denied_hosts: [],
  additional_read_only_roots: ['/srv/read'], tool_call_timeout: 30, approval_timeout_seconds: 120,
};

const role = (over: Partial<RoleView> & { readonly role: string }): RoleView => ({
  rawModel: null, modelOrigin: 'default', effectiveModel: 'gpt-4o-mini', inherited: true, builtInDefault: 'medium_model',
  rawThinking: null, thinkingOrigin: 'default', tier: null, tools: [], declaredTools: [], delegatesTo: [], toolRestrictions: {},
  coordinatorOnly: false, readOnly: false, permissionMode: null, systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null,
  permissionModeOrigin: 'default', permissionModeFallback: null, readOnlyOrigin: 'default', canPublishArtifacts: false,
  canPublishArtifactsOrigin: 'default', toolRestrictionsOrigin: 'default', purpose: null, ...over,
});

const snapshot: ConfigSnapshot = {
  workspaceRoot: '/ws', loadOk: true, fatal: null, defaultPersona: 'coding-agent', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
  slots: [], models: [], modelProviders: {}, imageInputModels: [], modelReasoning: {},
  roles: [
    role({ role: 'coding-agent', purpose: 'runs the work', tools: ['read_file', 'terminal', DELEGATION_TOOL], declaredTools: ['read_file', 'terminal', DELEGATION_TOOL] }),
    role({ role: 'architect', tools: ['read_file'], declaredTools: ['read_file'] }),
  ],
  runtime, rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
  advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT,
  injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', instructions: [], referential: [], warnings: [],
  files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
};

const renderWith = (drawn: ConfigSnapshot, pending: PendingSettings | null = pendingFrom(drawn), explain = false): string => renderToStaticMarkup(
  createElement(SettingsPageContext.Provider, { value: { title: 'section', explain } },
    createElement(ToolsBoard, { snapshot: drawn, pending, onChange: () => undefined, serverNames: ['code_intelligence'], onOpenPermissions: () => undefined })),
);
const render = (pending: PendingSettings | null = pendingFrom(snapshot), explain = false): string => renderWith(snapshot, pending, explain);

const rowOf = (html: string, tool: string): string => new RegExp(`<li[^>]*data-tools-(?:shelf-entry|other)="${tool}"[^>]*>[\\s\\S]*?</li>`).exec(html)?.[0] ?? '';
const inputOf = (html: string, tool: string): string => /<input[^>]*>/.exec(rowOf(html, tool))?.[0] ?? '';

describe('PD-CONFIG-019 revision 2 — one checklist', () => {
  it('draws every public tool once, described in words, with one checkbox that is on where the persona has it', () => {
    const html = render();
    const names = [...html.matchAll(/data-tools-shelf-entry="([^"]+)"/g)].map((m) => m[1]!);
    expect([...names].sort()).toEqual([...PUBLIC_TOOL_NAMES].sort());
    for (const name of names) expect(rowOf(html, name)).toContain(TOOL_CATALOGUE[name as (typeof PUBLIC_TOOL_NAMES)[number]].does.replaceAll('\'', '&#x27;'));
    expect(names.filter((name) => / checked=/.test(inputOf(html, name))).sort()).toEqual(['delegate', 'read_file', 'terminal']);
    expect(names.filter((name) => / disabled=/.test(inputOf(html, name)))).toEqual(['git_commit']);
  });

  it('REQ-TOOLS-004: a tool this build cannot run says so and is not offered, but a file that lists it can drop it', () => {
    expect(rowOf(render(), 'git_commit')).toContain('not available in this build');
    const editable = renderWith({ ...snapshot, roles: [role({ role: 'coding-agent', tools: ['read_file', 'git_commit'], declaredTools: ['read_file', 'git_commit'] })] });
    expect(inputOf(editable, 'git_commit')).toMatch(/ checked=/);
    expect(inputOf(editable, 'git_commit')).not.toMatch(/ disabled=/);
  });

  it('the last tool stays on, and its row says why', () => {
    const html = renderWith({ ...snapshot, roles: [role({ role: 'coding-agent', tools: ['read_file'], declaredTools: ['read_file'] })] });
    expect(inputOf(html, 'read_file')).toMatch(/ disabled=/);
    expect(rowOf(html, 'read_file')).toContain(LAST_TOOL_NOTE());
  });

  it('a name the contract does not declare stays visible and removable, a tool server’s name among them (REQ-MCP-039)', () => {
    const names = ['read_file', 'code_intelligence', 'my_own_tool'];
    const html = renderWith({ ...snapshot, roles: [role({ role: 'coding-agent', tools: names, declaredTools: names })] });
    expect(rowOf(html, 'code_intelligence')).toContain('mcp_servers');
    expect(html).toContain('data-tools-other-state="server"');
    expect(html).toContain('data-tools-other-state="unknown"');
    expect(inputOf(html, 'my_own_tool')).not.toMatch(/ disabled=/);
  });

  it('a tool server named like a public tool does not draw that tool twice', () => {
    const html = renderToStaticMarkup(createElement(ToolsBoard, { snapshot, pending: pendingFrom(snapshot), onChange: () => undefined, serverNames: ['terminal'] }));
    expect(html.match(/data-tools-toggle="terminal"/g)).toHaveLength(1);
  });

  it('draws the checklist without its acts when no configuration is in hand', () => {
    const html = render(null);
    for (const name of PUBLIC_TOOL_NAMES) expect(inputOf(html, name)).toMatch(/ disabled=/);
  });
});

describe('PD-CONFIG-019 revision 2 — the run’s policy, once', () => {
  it('states the four facts once for all tools, with no control over them but the way to Permissions', () => {
    const html = render();
    expect([...html.matchAll(/data-tools-run-fact="([^"]+)"/g)].map((m) => m[1])).toEqual(['approval', 'egress', 'roots', 'limits']);
    const block = html.slice(html.indexOf('data-tools-run-policy'));
    expect(block).toContain('30 s per call · 120 s per question');
    expect(block).not.toMatch(/<(?:input|select)/);
    expect(block.match(/<button/g)).toHaveLength(1);
    expect(block).toContain('Open Permissions');
  });

  it('PD-CONFIG-012 clause 4: explanations and runtime targets are drawn only while the page explains', () => {
    for (const text of ['Restricted refuses, Ask asks before a call runs', '>built-in · fetchTool<']) {
      expect(render(pendingFrom(snapshot), false)).not.toContain(text);
      expect(render(pendingFrom(snapshot), true)).toContain(text);
    }
  });
});

describe('PD-CONFIG-019 clause 8 — the unsaved change names its persona', () => {
  it('names the persona a change belongs to, even when the page stands on another one, with its own undo', () => {
    const html = render(applyChange(pendingFrom(snapshot), { kind: 'role', role: 'architect', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['read_file', 'fetch'] }));
    expect(html).toContain('data-tools-unsaved-change="architect:add:fetch"');
    expect(html).toContain('aria-label="Undo: architect gains fetch"');
    expect(html).toContain('data-tools-take-back="architect:add:fetch"');
  });

  it('marks the changed row, and draws nothing unsaved while the lists stand as the file states them', () => {
    const html = render(applyChange(pendingFrom(snapshot), { kind: 'role', role: 'coding-agent', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['read_file', 'terminal', DELEGATION_TOOL, 'fetch'] }));
    expect(rowOf(html, 'fetch')).toContain('data-changed');
    expect(render()).not.toContain('data-tools-unsaved');
    expect(render()).not.toContain('data-changed');
  });
});

describe('PD-CONFIG-019 clause 1 — the chooser', () => {
  it('offers every configured persona, states which is drawn and counts its tools', () => {
    const html = render();
    expect(html).toContain('<option value="coding-agent" selected="">coding-agent — runs the work</option>');
    expect(html).toContain('<option value="architect">architect</option>');
    expect(html).toContain('3 tools on');
  });
});
