import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, DELEGATION_TOOL, PUBLIC_TOOL_NAMES, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import { applyChange, pendingFrom, type PendingSettings } from './config-state.js';
import { SettingsPageContext } from './page.js';
import { ToolsBoard } from './ToolsBoard.js';
import { TOOL_BOARD_EDIT_SCOPE } from './tools-board.js';

/**
 * PD-CONFIG-019 (R-157): the drawn board, held against the markup — the shelf keeps REQ-CONFIG-277's facts (names
 * sorted, source `built-in`, the runtime target as description) with each entry's state beside them, every deposit has a
 * keyboard path (an Add control that is a real button, with the drag as its second input), every card of the list
 * carries its removal, the unsaved change names its persona, and the four run facts are drawn as readouts with no
 * control over any of them (REQ-CONFIG-279's "the screen signals intent; it never edits the run's policy here").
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
  slots: [], models: [], imageInputModels: [], modelReasoning: {},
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

const render = (pending: PendingSettings | null = pendingFrom(snapshot), explain = false): string => renderToStaticMarkup(
  createElement(SettingsPageContext.Provider, { value: { title: 'section', explain } },
    createElement(ToolsBoard, { snapshot, pending, onChange: () => undefined, serverNames: ['code_intelligence'] })),
);

/** The `<dl>` a card's run-policy readout stands in, by the card's name. */
function policyBlockOf(markup: string, card: string): string {
  const cardAt = markup.indexOf(`data-tools-card="${card}"`);
  const start = markup.indexOf('data-tools-run-policy', cardAt);
  const end = markup.indexOf('</dl>', start);
  return start === -1 ? '' : markup.slice(start, end);
}

describe('PD-CONFIG-019 clause 1/2 — the shelf keeps REQ-CONFIG-277’s facts', () => {
  it('lists every public name, sorted, with the runtime target as its description and `built-in` as the shelf’s source', () => {
    const html = render();
    const names = [...html.matchAll(/data-tools-shelf-entry="([^"]+)"/g)].map((m) => m[1]!);
    expect(names).toEqual([...PUBLIC_TOOL_NAMES].sort((a, b) => a.localeCompare(b)));
    expect(html).toContain('>fetchTool<');
    // REQ-TOOLS-004: the one name with no executor says so where the tab said so before.
    expect(html).toContain('Declared, with no executor registered in this build; agents are not offered it.');
    expect(html).toContain('data-tools-shelf-state="no-executor"');
  });

  it('every deposit has a keyboard path: an Add control named for the tool and the persona, the drag beside it', () => {
    const html = render();
    expect(html).toContain('aria-label="Add fetch to coding-agent"');
    expect(html).toContain('data-tools-add="fetch"');
    // The drag is the same act's second input: the entry a pointer may carry is draggable, and its Add control is a button.
    expect(html).toContain('draggable="true"');
    const entry = /<li[^>]*data-tools-shelf-entry="fetch"[^>]*>/.exec(html)?.[0] ?? '';
    expect(entry).toContain('draggable="true"');
  });

  it('the delegation tool and a name with no executor carry their state as text and offer no add (clause 4)', () => {
    const html = render();
    const delegateEntry = /<li[^>]*data-tools-shelf-entry="delegate"[^>]*>[\s\S]*?<\/li>/.exec(html)?.[0] ?? '';
    expect(delegateEntry).toContain('data-tools-shelf-state="delegation"');
    expect(delegateEntry).toContain('Set on Delegation');
    expect(delegateEntry).not.toContain('data-tools-add');
    const gitEntry = /<li[^>]*data-tools-shelf-entry="git_commit"[^>]*>[\s\S]*?<\/li>/.exec(html)?.[0] ?? '';
    expect(gitEntry).toContain('No executor');
    expect(gitEntry).not.toContain('data-tools-add');
  });
});

describe('PD-CONFIG-019 clause 4/5 — the list and its one act', () => {
  it('draws one card per name the list holds, each with its removal except the delegation tool', () => {
    const html = render();
    expect([...html.matchAll(/data-tools-card="([^"]+)"/g)].map((m) => m[1]!)).toEqual(['read_file', 'terminal', 'delegate']);
    expect(html).toContain('aria-label="Remove read_file from coding-agent"');
    expect(html).toContain('data-tools-remove="terminal"');
    const delegateCard = /<article[^>]*data-tools-card="delegate"[\s\S]*?<\/article>/.exec(html)?.[0] ?? '';
    expect(delegateCard).not.toContain('data-tools-remove');
    expect(delegateCard).toContain('Set on Delegation');
  });

  it('a configured server’s name in the list says so (REQ-MCP-039)', () => {
    const withServer = renderToStaticMarkup(createElement(SettingsPageContext.Provider, { value: { title: 'section', explain: false } },
      createElement(ToolsBoard, {
        snapshot: { ...snapshot, roles: [role({ role: 'coding-agent', tools: ['read_file', 'code_intelligence'], declaredTools: ['read_file', 'code_intelligence'] })] },
        pending: null, onChange: () => undefined, serverNames: ['code_intelligence'],
      })));
    expect(withServer).toContain('data-tools-card-state="server"');
    expect(withServer).toContain('mcp_servers');
  });
});

describe('PD-CONFIG-019 clause 3 — the four facts are readouts, named as the run’s', () => {
  it('states all four at every card, with no control over any of them', () => {
    const html = render();
    const block = policyBlockOf(html, 'read_file');
    expect(block).toContain('The run’s approval stage');
    expect(block).toContain('The run’s network egress');
    expect(block).toContain('The run’s roots');
    expect(block).toContain('The run’s limits');
    expect(block).toContain('30 s per call · 120 s per question');
    // No control stands inside the readout: the four are the run's and are never edited per tool.
    expect(block).not.toContain('<button');
    expect(block).not.toContain('<input');
    expect(block).not.toContain('<select');
  });

  it('every card carries the same run-wide facts — the card states the run’s policy, not a per-tool value', () => {
    const html = render();
    expect(policyBlockOf(html, 'read_file')).toBe(policyBlockOf(html, 'terminal'));
    expect([...html.matchAll(/data-tools-run-policy/g)]).toHaveLength(3);
  });

  it('the explanations are the page’s explained state: closed by default, drawn when the page explains', () => {
    expect(render(pendingFrom(snapshot), false)).not.toContain('Restricted refuses, Ask asks before a call runs');
    expect(render(pendingFrom(snapshot), true)).toContain('Restricted refuses, Ask asks before a call runs');
  });
});

describe('PD-CONFIG-019 clause 8 — the unsaved change names its persona', () => {
  it('names the persona a change belongs to, even when the board stands on another one', () => {
    const pending = applyChange(pendingFrom(snapshot), { kind: 'role', role: 'architect', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['read_file', 'fetch'] });
    const html = render(pending);
    expect(html).toContain('data-tools-unsaved');
    expect(html).toContain('data-tools-unsaved-change="architect:add:fetch"');
    expect(html).toContain('Unsaved: <strong>architect</strong>’s tool list — added');
    // The take-back is beside the name it changed, so one change is undone without touching the other persona's.
    expect(html).toContain('aria-label="Take back the addition of fetch to architect’s tool list"');
    expect(html).toContain('data-tools-take-back="architect:add:fetch"');
  });

  it('nothing unsaved is drawn when the lists stand as the file states them', () => {
    expect(render()).not.toContain('data-tools-unsaved');
  });
});

describe('PD-CONFIG-019 clause 1/6 — the chooser, the counts and the words for what is not built', () => {
  it('offers every configured persona and states which is drawn', () => {
    const html = render();
    expect(html).toContain('data-tools-persona');
    expect(html).toContain('<option value="coding-agent" selected="">coding-agent — runs the work</option>');
    expect(html).toContain('<option value="architect">architect</option>');
  });

  it('counts the declared list, the contract’s names, the executor-less ones and the configured servers', () => {
    const html = render();
    expect(html).toContain('data-tools-count="declared">3<');
    expect(html).toContain(`data-tools-count="public">${PUBLIC_TOOL_NAMES.length}<`);
    expect(html).toContain('data-tools-count="no-executor">0<');
    expect(html).toContain('data-tools-count="servers">1<');
    expect(html).toContain('data-tools-not-built');
  });

  it('draws its read-only half when no configuration is in hand — no add, no remove', () => {
    const html = renderToStaticMarkup(createElement(SettingsPageContext.Provider, { value: { title: 'section', explain: false } },
      createElement(ToolsBoard, { snapshot, pending: null, onChange: () => undefined, serverNames: null })));
    expect(html).toContain('data-tools-shelf-entry="fetch"');
    expect(html).not.toContain('data-tools-add');
    expect(html).not.toContain('data-tools-remove');
  });
});
