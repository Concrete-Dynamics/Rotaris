/**
 * settings-proof's fixture, held where the pull request's Linux proof job found it stale (PR #202, 2026-12-16): its Tools
 * step counted twenty-two rows of the read-only inventory (`[data-testid="inventory-row"]`), which PD-CONFIG-019 (R-157)
 * had replaced with the tool board, so it read zero rows and stopped. Three readings keep that from returning unseen:
 *
 * - the step reads the board's own attributes, every one of which `ToolsBoard.tsx` draws, and asks the capture for each
 *   selector it reads — a selector read but never probed answers `[]` and fails as a wrong count, not as a stale fixture;
 * - its expectations are the contract's, imported from source as Node's type stripping runs them, never a literal count or
 *   a hard-coded no-executor name: `git_commit` is that name while `TOOL_IMPLEMENTATIONS` says so, and no longer;
 * - the step's own assertions, run over the board as React draws it for a default-persona snapshot, pass, and fail on a
 *   stale count or a stale executor state. Every Settings page the proof opens is a page the view offers.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_ROLE_NAMES, DELEGATION_TOOL, DICTATION_CONFIG_DEFAULT, PUBLIC_TOOL_NAMES, TOOL_IMPLEMENTATIONS, declaredToolsOf,
  type ConfigSnapshot, type RoleView,
} from '@rotaris/contracts';
import { pendingFrom } from '../../../packages/ui/src/settings/config-state.js';
import { SettingsPageContext } from '../../../packages/ui/src/settings/page.js';
import { SETTINGS_PAGES } from '../../../packages/ui/src/settings/pages.js';
import { ToolsBoard } from '../../../packages/ui/src/settings/ToolsBoard.js';

const REPO = resolve(import.meta.dirname, '..', '..', '..');
const SCRIPT = readFileSync(join(REPO, 'apps', 'desktop', 'scripts', 'settings-proof.mjs'), 'utf8');
const BOARD = readFileSync(join(REPO, 'packages', 'ui', 'src', 'settings', 'ToolsBoard.tsx'), 'utf8');
/** The Tools step: from its launch to the next launch's. */
const TOOLS_STEP = SCRIPT.slice(SCRIPT.indexOf('const tools = await launch(\'tools\''), SCRIPT.indexOf('const noFiles = await launch('));
const TOOL_BOARD_PROBES = /const TOOL_BOARD_PROBES = (\[[\s\S]*?\n\]);/.exec(SCRIPT)?.[1] ?? '';
const probesOf = (literal: string): string[] => [...literal.matchAll(/'([^']+)'/g)].map((m) => m[1] as string);

describe('settings-proof reads Settings › Tools as PD-CONFIG-019\'s board', () => {
  it('reads the board, never the retired inventory, and writes no count or tool name of its own', () => {
    expect(TOOLS_STEP.length).toBeGreaterThan(0);
    expect(TOOLS_STEP).not.toContain('inventory-row');
    expect(TOOLS_STEP).not.toMatch(/(?:!==|===)\s*\d{2}\b/);
    expect(TOOLS_STEP).not.toMatch(/'(?:git_commit|configure|advisor|workflow)'/);
    for (const name of ['PUBLIC_TOOL_NAMES', 'TOOL_IMPLEMENTATIONS', 'DELEGATION_TOOL', 'declaredToolsOf']) expect(TOOLS_STEP).toContain(name);
  });

  it('reads only attributes ToolsBoard draws, and asks the capture for every selector it reads', () => {
    const attributes = new Set([...TOOLS_STEP.matchAll(/data-tools-[a-z-]+/g), ...TOOL_BOARD_PROBES.matchAll(/data-tools-[a-z-]+/g)].map((m) => m[0]));
    expect(attributes.size).toBeGreaterThan(5);
    for (const attribute of attributes) expect(BOARD, attribute).toContain(attribute);
    const probed = probesOf(TOOL_BOARD_PROBES);
    expect(TOOLS_STEP).toContain('ROTARIS_CAPTURE_PROBE: [...PROBES, ...TOOL_BOARD_PROBES]');
    const read = [...TOOLS_STEP.matchAll(/(?:rows|first|text)\(tools\.probes, '([^']+)'\)/g)].map((m) => m[1] as string);
    expect(read.length).toBeGreaterThan(5);
    for (const selector of read) expect(probed, selector).toContain(selector);
  });

  it('imports the contract from source, and Node loads those modules as the proof runs them', () => {
    const specifiers = [...SCRIPT.matchAll(/^import \{[^}]*\} from '(\.\.\/\.\.\/\.\.\/packages\/contracts\/src\/[a-z-]+\.ts)';$/gm)].map((m) => m[1] as string);
    expect(specifiers).toEqual(['../../../packages/contracts/src/tools.ts', '../../../packages/contracts/src/roles.ts']);
    const urls = specifiers.map((s) => new URL(s, `file://${join(REPO, 'apps', 'desktop', 'scripts')}/`).href);
    const probe = `const [t, r] = await Promise.all(${JSON.stringify(urls)}.map((u) => import(u))); console.log(JSON.stringify({ names: t.PUBLIC_TOOL_NAMES, none: Object.keys(t.TOOL_IMPLEMENTATIONS).filter((k) => t.TOOL_IMPLEMENTATIONS[k] === null), delegate: r.DELEGATION_TOOL, orchestrator: r.declaredToolsOf('orchestrator', []) }));`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', probe], { cwd: REPO, encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    // The same declarations the product reads through the package: one contract, two ways in.
    expect(JSON.parse(run.stdout)).toEqual({
      names: [...PUBLIC_TOOL_NAMES], none: PUBLIC_TOOL_NAMES.filter((n) => TOOL_IMPLEMENTATIONS[n] === null), delegate: DELEGATION_TOOL, orchestrator: [...declaredToolsOf('orchestrator', [])],
    });
  });

  it('opens only Settings pages the view offers', () => {
    const opened = [...SCRIPT.matchAll(/openCategory\('([^']+)'/g)].map((m) => m[1] as string);
    expect(new Set(opened)).toEqual(new Set(['About', 'Tools', 'Instructions', 'Appearance', 'Delegation', 'Personas', 'Permissions']));
    const labels = SETTINGS_PAGES.map((page) => page.label);
    for (const label of opened) expect(labels, label).toContain(label);
  });
});

// ── The step's own assertions over the board as React draws it ───────────────────────────────────────────────────────

const runtime: ConfigSnapshot['runtime'] = {
  max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask',
  improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto',
  memory_diagnostics_enabled: false, sandbox_mode: 'off', sandbox_writable_roots: [], sandbox_allow_network: false,
  network_egress_policy: 'ask', network_allowed_hosts: [], network_denied_hosts: [],
  additional_read_only_roots: [], tool_call_timeout: 0, approval_timeout_seconds: 0,
};
/** A built-in role as a launch with no `personas:` section reads it: no stated list, the built-in declaration. */
const role = (name: string): RoleView => ({
  role: name, rawModel: null, modelOrigin: 'default', effectiveModel: 'scripted', inherited: true, builtInDefault: 'large_model',
  rawThinking: null, thinkingOrigin: 'default', tier: null, tools: [], declaredTools: [...declaredToolsOf(name, [])], delegatesTo: [], toolRestrictions: {},
  coordinatorOnly: false, readOnly: false, permissionMode: null, systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null,
  permissionModeOrigin: 'default', permissionModeFallback: null, readOnlyOrigin: 'default', canPublishArtifacts: false,
  canPublishArtifactsOrigin: 'default', toolRestrictionsOrigin: 'default', purpose: null,
});
const snapshot: ConfigSnapshot = {
  workspaceRoot: '/general-workspace', loadOk: true, fatal: null, defaultPersona: 'orchestrator', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
  slots: [], models: [], imageInputModels: [], modelReasoning: {},
  roles: BUILT_IN_ROLE_NAMES.map(role),
  runtime, rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
  advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT,
  injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', instructions: [], referential: [], warnings: [],
  files: { workspace: '/general-workspace/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
};

interface Node { readonly tag: string; readonly attributes: Record<string, string>; text: string; readonly children: Node[] }
/** React's static markup as a tree: each element's attributes and text content, which is what the capture's probe logs. */
function parse(markup: string): Node {
  const root: Node = { tag: '#root', attributes: {}, text: '', children: [] };
  const open: Node[] = [root];
  const decode = (s: string): string => s.replace(/&quot;/g, '"').replace(/&#x27;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  for (const m of markup.matchAll(/<(\/?)([a-zA-Z0-9]+)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g)) {
    if (m[5] !== undefined) { for (const node of open) node.text += decode(m[5]); continue; }
    if (m[1] === '/') { open.pop(); continue; }
    const attributes = Object.fromEntries([...(m[3] ?? '').matchAll(/([^\s=>/]+)(?:="([^"]*)")?/g)].map((a) => [a[1] as string, decode(a[2] ?? '')]));
    const node: Node = { tag: (m[2] as string).toLowerCase(), attributes, text: '', children: [] };
    open[open.length - 1]?.children.push(node);
    if (m[4] !== '/' && !['input', 'br', 'img', 'hr'].includes(node.tag)) open.push(node);
  }
  return root;
}
const every = (node: Node): Node[] => [node, ...node.children.flatMap(every)];
/** What `capture: probe <selector>` would log for an attribute selector: text, `data-*` attributes, and a select's value. */
function probe(root: Node, selector: string): unknown[] {
  const m = /^\[([a-z-]+)(?:="([^"]*)")?\]$/.exec(selector);
  if (m === null) return [];
  const [, name = '', value] = m;
  return every(root).filter((n) => n.attributes[name] !== undefined && (value === undefined || n.attributes[name] === value)).map((n) => ({
    text: n.text.trim(), fontSize: '14px',
    ...(n.tag === 'select' ? { value: every(n).find((o) => o.tag === 'option' && o.attributes['selected'] !== undefined)?.attributes['value'] ?? '' } : {}),
    data: Object.fromEntries(Object.entries(n.attributes).filter(([k]) => k.startsWith('data-'))),
  }));
}

type Probes = Record<string, readonly { readonly text: string }[]>;
/** Runs the proof's Tools step, verbatim, with `launch` answering from the drawn board and the contract as given. */
async function runToolsStep(contract: { names: readonly string[]; implementations: Readonly<Record<string, string | null>> }): Promise<Record<string, unknown>> {
  const root = parse(renderToStaticMarkup(createElement(SettingsPageContext.Provider, { value: { title: 'section', explain: false } },
    createElement(ToolsBoard, { snapshot, pending: pendingFrom(snapshot), onChange: () => undefined, serverNames: ['code_intelligence', 'web_search'] }))));
  const probes: Record<string, unknown[]> = {};
  const launch = async (_name: string, _workspace: unknown, _local: unknown, _preferences: unknown, extra: Record<string, string>) => {
    for (const selector of (extra['ROTARIS_CAPTURE_PROBE'] ?? '').split(';;')) probes[selector] = probe(root, selector);
    return { log: `capture: wait for ${extra['ROTARIS_CAPTURE_WAIT'] ?? ''} satisfied after 1 ms`, probes };
  };
  const helpers = {
    launch, openCategory: (label: string) => ({ ROTARIS_CAPTURE_SETTINGS: label }), local: '', preferences: '', PROBES: [],
    rows: (p: Probes, s: string) => p[s] ?? [], first: (p: Probes, s: string) => (p[s] ?? [])[0] ?? null, text: (p: Probes, s: string) => (p[s] ?? []).map((r) => r.text),
    results: {} as Record<string, unknown>, PUBLIC_TOOL_NAMES: contract.names, TOOL_IMPLEMENTATIONS: contract.implementations, DELEGATION_TOOL, declaredToolsOf,
  };
  const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (...args: string[]) => (...values: unknown[]) => Promise<Record<string, unknown>>;
  const step = new AsyncFunction(...Object.keys(helpers), `const TOOL_BOARD_PROBES = ${TOOL_BOARD_PROBES};\n${TOOLS_STEP}\nreturn results;`);
  return step(...Object.values(helpers));
}

describe('settings-proof\'s Tools step over the board as drawn', () => {
  const contract = { names: PUBLIC_TOOL_NAMES, implementations: TOOL_IMPLEMENTATIONS };

  it('passes, reading the contract\'s names sorted, the default persona\'s list and the counts the board can read', async () => {
    const results = await runToolsStep(contract);
    const declared = declaredToolsOf('orchestrator', []);
    expect(results['tools']).toMatchObject({
      shelf: PUBLIC_TOOL_NAMES.length, sorted: true, persona: 'orchestrator', cards: declared.length,
      states: { delegation: [DELEGATION_TOOL], 'no-executor': PUBLIC_TOOL_NAMES.filter((n) => TOOL_IMPLEMENTATIONS[n] === null).sort((a, b) => a.localeCompare(b)) },
      counts: { declared: String(declared.length), public: String(PUBLIC_TOOL_NAMES.length), servers: '2' },
    });
  });

  it('fails on a stale count: a contract of twenty-two names is not the board\'s', async () => {
    await expect(runToolsStep({ ...contract, names: PUBLIC_TOOL_NAMES.slice(0, 22) })).rejects.toThrow(/not the contract's 22 public names sorted/);
  });

  it('fails on a stale executor state: the board and the contract disagree about a name\'s executor', async () => {
    // Either direction, so the counterfactual survives the day the last name without an executor gains one.
    const declared = declaredToolsOf('orchestrator', []);
    const addable = PUBLIC_TOOL_NAMES.find((n) => n !== DELEGATION_TOOL && TOOL_IMPLEMENTATIONS[n] !== null && !declared.includes(n)) as string;
    await expect(runToolsStep({ ...contract, implementations: { ...TOOL_IMPLEMENTATIONS, [addable]: null } })).rejects.toThrow(new RegExp(`${addable}=addable \\(owed no-executor\\)`));
    const withoutExecutor = PUBLIC_TOOL_NAMES.find((n) => TOOL_IMPLEMENTATIONS[n] === null);
    if (withoutExecutor !== undefined) {
      await expect(runToolsStep({ ...contract, implementations: { ...TOOL_IMPLEMENTATIONS, [withoutExecutor]: 'anExecutor' } })).rejects.toThrow(new RegExp(`${withoutExecutor}=no-executor \\(owed addable\\)`));
    }
  });
});
