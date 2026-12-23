import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as React from 'react';
import { DICTATION_CONFIG_DEFAULT, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import type { ConfigSettingsProps } from './ConfigSettings.js';
import type { PendingChange, PendingSettings } from './config-state.js';

/**
 * PD-CONFIG-015 revision 2 — Settings › Permissions across draws, as the person uses it (the independent review
 * built-permissions-1): Reset to Ask and Reset value take their banner off the page, and the button that held the focus
 * with it (finding 4); and a page opened before the configuration is read opens the gap's row once it is (minor 3).
 * The repo mounts no DOM under a test environment, so this file uses the seams `project-init-settings.test.ts` uses: the
 * JSX runtime records every element a draw builds, so a control's own handler is called; `useState` and `useRef` are cells
 * that survive across draws; and `useEffect` bodies are run as a commit would run them.
 */
const harness = vi.hoisted(() => {
  const elements: { props: Record<string, unknown> }[] = [];
  const cells: { initialised: boolean; value: unknown }[] = [];
  const effects: (() => unknown)[] = [];
  const record = (fn: unknown) => (type: unknown, props: Record<string, unknown> | null, ...rest: unknown[]) => {
    elements.push({ props: props ?? {} });
    return (fn as (...args: unknown[]) => unknown)(type, props, ...rest);
  };
  return { elements, cells, effects, cursor: 0, record };
});
vi.mock('react/jsx-runtime', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, jsx: harness.record(real['jsx']), jsxs: harness.record(real['jsxs']) };
});
vi.mock('react/jsx-dev-runtime', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, jsxDEV: harness.record(real['jsxDEV']) };
});
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof React>();
  const cell = (init: unknown) => {
    const found = (harness.cells[harness.cursor] ??= { initialised: false, value: undefined });
    harness.cursor += 1;
    if (!found.initialised) { found.value = typeof init === 'function' ? (init as () => unknown)() : init; found.initialised = true; }
    return found;
  };
  return {
    ...real,
    useState: (init: unknown) => {
      const found = cell(init);
      return [found.value, (v: unknown) => { found.value = typeof v === 'function' ? (v as (p: unknown) => unknown)(found.value) : v; }] as const;
    },
    useRef: (init: unknown) => cell(() => ({ current: init })).value,
    useEffect: (body: () => unknown) => { harness.effects.push(body); },
  };
});
const { PermissionsSettings, RoleEditor } = await import('./PermissionsSettings.js');
const { applyChange, pendingFrom } = await import('./config-state.js');

beforeEach(() => { harness.elements.length = 0; harness.cells.length = 0; harness.cursor = 0; harness.effects.length = 0; });

function role(overrides: Partial<RoleView> & { readonly role: string }): RoleView {
  return {
    rawModel: null, modelOrigin: 'default', effectiveModel: 'gpt-4o-mini', inherited: true, builtInDefault: 'medium_model', rawThinking: null, thinkingOrigin: 'default',
    tier: 'medium_model', tools: [], declaredTools: ['read_file', 'write_file'], permissionMode: null, permissionModeOrigin: 'default', permissionModeFallback: null,
    readOnly: false, readOnlyOrigin: 'default', canPublishArtifacts: false, canPublishArtifactsOrigin: 'default', toolRestrictions: null, toolRestrictionsOrigin: 'default',
    purpose: null, delegatesTo: [], coordinatorOnly: false, systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null,
    ...overrides,
  };
}

function snapshotOf(roles: readonly RoleView[], runtimePatch: Partial<ConfigSnapshot['runtime']>, rawRuntime: ConfigSnapshot['rawRuntime']): ConfigSnapshot {
  return {
    workspaceRoot: '/ws', loadOk: true, fatal: null, defaultPersona: 'orchestrator', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
    slots: [], models: [], modelProviders: {}, imageInputModels: [], modelReasoning: {}, roles: [...roles],
    runtime: {
      max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask', permissionModeFallback: null,
      improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto',
      memory_diagnostics_enabled: false, sandbox_mode: 'workspace-write', sandbox_writable_roots: [], sandbox_allow_network: false, network_egress_policy: 'ask',
      network_allowed_hosts: [], network_denied_hosts: [], additional_read_only_roots: [], tool_call_timeout: 30, approval_timeout_seconds: 300,
      ...runtimePatch,
    },
    rawRuntime,
    circuitBreakerEnabled: true,
    circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
    advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
    display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
    skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT, injectAgentsMd: true,
    worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', instructions: [], referential: [], warnings: [],
    files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
  };
}

/** The page's two scopes as a document holds them: each radio found by its `data-mode`, each focus recorded. */
function page() {
  const focused: string[] = [];
  const body = {};
  const doc = { body, activeElement: body as unknown };
  const radio = (mode: string) => ({ isConnected: true, focus: () => { focused.push(mode); } });
  const radios: Record<string, ReturnType<typeof radio>> = { inherit: radio('inherit'), restricted: radio('restricted'), ask: radio('ask'), autonomous: radio('autonomous') };
  const scope = { querySelector: (selector: string) => radios[/data-mode="([^"]+)"/.exec(selector)?.[1] ?? ''] ?? null };
  const button = { isConnected: true, ownerDocument: doc, closest: () => scope };
  return { focused, doc, button };
}

/** One draw, then the effects a commit runs. */
function draw(element: ReturnType<typeof createElement>): { html: string; press: (match: (props: Record<string, unknown>) => boolean, event: unknown) => void } {
  harness.elements.length = 0; harness.cursor = 0; harness.effects.length = 0;
  const html = renderToStaticMarkup(element);
  for (const body of harness.effects) body();
  return { html, press: (match, event) => { (harness.elements.find((e) => match(e.props))!.props['onClick'] as (e: unknown) => void)(event); } };
}

describe('a fallback reset leaves the focus on the radio it chose, never on the document (review built-permissions-1, finding 4)', () => {
  it('Reset to Ask focuses the Ask radio once its banner is gone, and leaves focus the person moved elsewhere', () => {
    const snapshot = snapshotOf([role({ role: 'coding-agent' })], { permission_mode: 'restricted', permissionModeFallback: 'turbo' }, { workspace: { permission_mode: 'turbo' }, global: null });
    const changes: PendingChange[] = [];
    let pending: PendingSettings = pendingFrom(snapshot);
    const props = (): ConfigSettingsProps => ({
      snapshot, pending, dirty: false, loading: false, error: null, serviceAvailable: true,
      onChange: (change) => { changes.push(change); pending = applyChange(pending, change); },
      onSave: async () => ({ ok: true }), onDiscard: () => {}, onSetField: async () => ({ ok: true }),
      confinement: { available: true, backend: 'bubblewrap', reason: '', remediation: '' }, permissionModes: { state: 'reading' },
    });
    const isReset = (p: Record<string, unknown>) => p['children'] === 'Reset to Ask';

    const { focused, button } = page();
    const before = draw(createElement(PermissionsSettings, props()));
    expect(before.html).toContain('data-testid="runtime-fallback-banner"');
    before.press(isReset, { currentTarget: button });
    expect(changes).toEqual([{ kind: 'runtime', key: 'permission_mode', value: 'ask' }]);
    // The banner and its button are gone; the focus fell to the document.
    button.isConnected = false;
    const after = draw(createElement(PermissionsSettings, props()));
    expect(after.html).not.toContain('data-testid="runtime-fallback-banner"');
    expect(focused).toEqual(['ask']);
    // Only once: a later draw moves nothing.
    draw(createElement(PermissionsSettings, props()));
    expect(focused).toEqual(['ask']);

    // Focus the person moved elsewhere meanwhile stays where it is.
    pending = pendingFrom(snapshot);
    const elsewhere = page();
    elsewhere.doc.activeElement = {};
    draw(createElement(PermissionsSettings, props())).press(isReset, { currentTarget: elsewhere.button });
    elsewhere.button.isConnected = false;
    draw(createElement(PermissionsSettings, props()));
    expect(elsewhere.focused).toEqual([]);
  });

  it('Reset value focuses the role\'s Inherit radio once its banner is gone', () => {
    const docsWriter = role({ role: 'docs-writer', permissionMode: 'restricted', permissionModeOrigin: 'workspace', permissionModeFallback: 'autonomus' });
    let pending: PendingSettings = pendingFrom(snapshotOf([docsWriter], {}, { workspace: null, global: null }));
    const changes: PendingChange[] = [];
    const editor = () => createElement(RoleEditor, {
      role: docsWriter, state: pending.rolePermissions['docs-writer']!, runMode: 'ask', allowOutside: false, readOnlyTools: null,
      onChange: (change) => { changes.push(change); pending = applyChange(pending, change); }, onPinAutonomous: () => {}, onOutside: () => {},
    });

    const { focused, button } = page();
    const before = draw(editor());
    expect(before.html).toContain('data-testid="role-fallback-banner-docs-writer"');
    before.press((p) => p['data-testid'] === 'reset-fallback-docs-writer', { currentTarget: button });
    expect(changes).toEqual([{ kind: 'rolePermission', role: 'docs-writer', clearFallback: true }]);
    button.isConnected = false;
    const after = draw(editor());
    expect(after.html).not.toContain('data-testid="role-fallback-banner-docs-writer"');
    expect(after.html).toMatch(/role="radio" aria-checked="true" data-mode="inherit"/);
    expect(focused).toEqual(['inherit']);
  });
});

describe('Settings opened straight onto Permissions before the configuration is read (review built-permissions-1, minor 3)', () => {
  it('the gap\'s row stands open once the configuration arrives, as when the page is reached later, and stays the page\'s own', () => {
    const docsWriter = role({ role: 'docs-writer', permissionMode: 'restricted', permissionModeOrigin: 'workspace', permissionModeFallback: 'autonomus' });
    const snapshot = snapshotOf([role({ role: 'coding-agent' }), docsWriter], {}, { workspace: null, global: null });
    const base: Omit<ConfigSettingsProps, 'snapshot' | 'pending' | 'loading'> = {
      dirty: false, error: null, serviceAvailable: true, onChange: () => {}, onSave: async () => ({ ok: true }), onDiscard: () => {},
      onSetField: async () => ({ ok: true }), confinement: { available: true, backend: 'bubblewrap', reason: '', remediation: '' }, permissionModes: { state: 'reading' },
    };
    const loading = draw(createElement(PermissionsSettings, { ...base, snapshot: null, pending: null, loading: true }));
    expect(loading.html).toContain('Reading the configuration…');
    const loaded = draw(createElement(PermissionsSettings, { ...base, snapshot, pending: pendingFrom(snapshot), loading: false }));
    expect(loaded.html).toContain('data-role-editor="docs-writer"');
    // A reload that no longer holds the gap does not close the row under the person: it stays open until they close it.
    const fixed = snapshotOf([role({ role: 'coding-agent' }), role({ role: 'docs-writer' })], {}, { workspace: null, global: null });
    expect(draw(createElement(PermissionsSettings, { ...base, snapshot: fixed, pending: pendingFrom(fixed), loading: false })).html).toContain('data-role-editor="docs-writer"');
  });
});
