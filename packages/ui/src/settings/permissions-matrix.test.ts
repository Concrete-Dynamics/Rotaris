import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import { SettingsView } from '../SettingsView.js';
import { pendingFrom } from './config-state.js';
import type { ConfigSettingsProps } from './ConfigSettings.js';
import {
  filterPermissionRoles,
  PermissionsSettings,
  postureSummaryOf,
  roleCapabilitiesOf,
} from './PermissionsSettings.js';
import { changedFromDefaults, setupAttention } from './Setup.js';

function roleFixture(overrides: Partial<RoleView> & { readonly role: string }): RoleView {
  return {
    rawModel: null,
    modelOrigin: 'default',
    effectiveModel: 'gpt-4o-mini',
    inherited: true,
    builtInDefault: 'medium_model',
    rawThinking: null,
    thinkingOrigin: 'default',
    tier: 'medium_model',
    tools: [],
    declaredTools: ['read_file', 'grep', 'glob'],
    permissionMode: null,
    permissionModeOrigin: 'default',
    permissionModeFallback: null,
    readOnly: false,
    readOnlyOrigin: 'default',
    canPublishArtifacts: false,
    canPublishArtifactsOrigin: 'default',
    toolRestrictions: null,
    toolRestrictionsOrigin: 'default',
    purpose: null,
    delegatesTo: [],
    coordinatorOnly: false,
    systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null,
    ...overrides,
  };
}

function makeSnapshot(roles: readonly RoleView[], runtimePatch: Partial<ConfigSnapshot['runtime']> = {}): ConfigSnapshot {
  return {
    workspaceRoot: '/ws',
    loadOk: true,
    fatal: null,
    defaultPersona: 'orchestrator',
    moneySlider: { stop: 'regular', origin: 'default' },
    moneyLevers: null,
    slots: [{ slot: 'large_model', value: 'gpt-4o', origin: 'default', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: null }],
    models: ['gpt-4o', 'gpt-4o-mini'],
    modelProviders: { 'gpt-4o': null, 'gpt-4o-mini': null },
    imageInputModels: [],
    modelReasoning: {},
    roles: [...roles],
    runtime: {
      max_depth: 3,
      max_active_children: 6,
      child_timeout: 1200,
      max_iterations: 20,
      allow_outside_workspace: false,
      permission_mode: 'ask',
      permissionModeFallback: null,
      improvement_collector_enabled: true,
      improvement_collector_timeout: 60,
      retrospective_timeout: 120,
      keep_going: false,
      run_start_mode: 'auto',
      memory_diagnostics_enabled: false,
      sandbox_mode: 'workspace-write',
      sandbox_writable_roots: ['/tmp/build', '/tmp/cache'],
      sandbox_allow_network: false,
      network_egress_policy: 'ask',
      network_allowed_hosts: [],
      network_denied_hosts: [],
      additional_read_only_roots: [],
      tool_call_timeout: 30,
      approval_timeout_seconds: 300,
      ...runtimePatch,
    },
    rawRuntime: { workspace: null, global: null },
    circuitBreakerEnabled: true,
    circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
    advisor: { enabled: true, max_uses: 3 },
    compressorThresholdPercentage: 60,
    display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
    skills: { enabled: true, overrides: {}, invocation_overrides: {} },
    instructionsPolicy: { overrides: {} },
    dictation: DICTATION_CONFIG_DEFAULT,
    injectAgentsMd: true,
    worktreeStorageSubpath: 'worktrees',
    delegationStrategy: 'orchestrator',
    instructions: [],
    referential: [],
    warnings: [],
    files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
  };
}

const okOutcome = async () => ({ ok: true as const });

describe('PD-CONFIG-015 — Permissions posture matrix helpers', () => {
  it('derives the four tool capability channels and strips write/shell when read_only is enabled', () => {
    const coder = roleFixture({
      role: 'coding-agent',
      declaredTools: ['read_file', 'write_file', 'terminal', 'todo'],
    });
    const full = roleCapabilitiesOf(coder, false);
    expect(full.activeCount).toBe(4);
    expect(full.implicitReadOnly).toBe(false);
    expect(full.channels.map((c) => [c.id, c.active, c.stripped])).toEqual([
      ['read', true, false],
      ['write', true, false],
      ['shell', true, false],
      ['delegate', true, false],
    ]);

    const narrowed = roleCapabilitiesOf(coder, true);
    expect(narrowed.activeCount).toBe(2);
    expect(narrowed.channels.map((c) => [c.id, c.active, c.stripped])).toEqual([
      ['read', true, false],
      ['write', false, true],
      ['shell', false, true],
      ['delegate', true, false],
    ]);

    const analyst = roleFixture({
      role: 'codebase-analyst',
      declaredTools: ['read_file', 'grep', 'glob', 'git_read'],
    });
    const readOnlyBuiltIn = roleCapabilitiesOf(analyst, false);
    expect(readOnlyBuiltIn.activeCount).toBe(1);
    expect(readOnlyBuiltIn.implicitReadOnly).toBe(true);
  });

  it('summarises run default, confinement, overrides and fallback gaps in the top posture strip', () => {
    const roles = [
      roleFixture({ role: 'orchestrator', declaredTools: ['read_file', 'write_file', 'terminal', 'delegate'] }),
      roleFixture({ role: 'coding-agent', permissionMode: 'ask', permissionModeOrigin: 'workspace' }),
      roleFixture({ role: 'docs-writer', canPublishArtifacts: true, canPublishArtifactsOrigin: 'workspace' }),
      roleFixture({ role: 'refactorer', permissionMode: 'restricted', permissionModeOrigin: 'workspace', permissionModeFallback: 'elevated' }),
    ];
    const snapshot = makeSnapshot(roles);
    const pending = pendingFrom(snapshot);

    const summary = postureSummaryOf(
      pending.runtime,
      pending.runtimePermissionModeFallback,
      snapshot.roles,
      pending.rolePermissions,
      { available: true, backend: 'bubblewrap', reason: '', remediation: '' },
    );
    expect(summary).toMatchObject({
      modeLabel: 'Ask',
      modeStep: 2,
      runtimeFallback: null,
      confinementLabel: 'Workspace write',
      confinementTone: 'ok',
      confinementMeta: '2 roots',
      confinementFill: 72,
      fallbackCount: 1,
      overrideCount: 2,
      roleCount: 4,
    });

    expect(filterPermissionRoles(snapshot.roles, pending.rolePermissions, 'all').map((r) => r.role)).toEqual([
      'orchestrator', 'coding-agent', 'docs-writer', 'refactorer',
    ]);
    expect(filterPermissionRoles(snapshot.roles, pending.rolePermissions, 'overridden').map((r) => r.role)).toEqual([
      'coding-agent', 'docs-writer',
    ]);
    expect(filterPermissionRoles(snapshot.roles, pending.rolePermissions, 'gaps').map((r) => r.role)).toEqual([
      'refactorer',
    ]);
  });

  it('surfaces permission fallbacks in Setup attention and role permission overrides in Setup changed list', () => {
    const snapshot = makeSnapshot([
      roleFixture({ role: 'coding-agent', permissionMode: 'autonomous', permissionModeOrigin: 'workspace', readOnly: true, readOnlyOrigin: 'global' }),
      roleFixture({ role: 'refactorer', permissionMode: 'restricted', permissionModeOrigin: 'workspace', permissionModeFallback: 'elevated' }),
    ]);
    const configProps: ConfigSettingsProps = {
      snapshot,
      pending: pendingFrom(snapshot),
      dirty: false,
      loading: false,
      error: null,
      serviceAvailable: true,
      onChange: () => {},
      onSave: okOutcome,
      onDiscard: () => {},
      onSetField: okOutcome,
    };

    const attention = setupAttention({ config: configProps, storeHeld: null, providerSignedIn: true });
    expect(attention.find((item) => item.id === 'permissions-fallback')).toMatchObject({
      kind: 'waits',
      page: 'permissions',
      title: 'One permission mode fell back to restricted',
    });

    const changed = changedFromDefaults(snapshot);
    expect(changed).toContainEqual({ label: 'coding-agent: permission mode', value: 'autonomous', scope: 'workspace', page: 'permissions', code: true });
    expect(changed).toContainEqual({ label: 'coding-agent: read-only', value: 'on', scope: 'global', page: 'permissions', code: true });
    expect(changed).toContainEqual({ label: 'refactorer: permission mode', value: 'elevated → restricted', scope: 'workspace', page: 'permissions', code: true });
  });
});

describe('PD-CONFIG-015 — PermissionsSettings rendered surface and preserved proof hooks', () => {
  it('renders posture strip, roles matrix, expanded fallback editor with Reset value, and preserves existing Settings/Sandbox proof hooks', () => {
    const snapshot = makeSnapshot([
      roleFixture({ role: 'orchestrator', declaredTools: ['read_file', 'write_file', 'terminal', 'delegate'] }),
      roleFixture({ role: 'codebase-analyst', declaredTools: ['read_file', 'grep', 'glob'] }),
      roleFixture({ role: 'docs-writer', declaredTools: ['read_file', 'write_file'], canPublishArtifacts: true, canPublishArtifactsOrigin: 'workspace' }),
      roleFixture({ role: 'refactorer', declaredTools: ['read_file', 'write_file', 'terminal'], permissionMode: 'restricted', permissionModeOrigin: 'workspace', permissionModeFallback: 'elevated' }),
    ]);
    const configProps: ConfigSettingsProps = {
      snapshot,
      pending: pendingFrom(snapshot),
      dirty: false,
      loading: false,
      error: null,
      serviceAvailable: true,
      onChange: () => {},
      onSave: okOutcome,
      onDiscard: () => {},
      onSetField: okOutcome,
      confinement: { available: true, backend: 'bubblewrap', reason: '', remediation: '' },
    };

    const html = renderToStaticMarkup(createElement(PermissionsSettings, configProps));

    // Posture strip columns
    expect(html).toContain('data-testid="posture-run-default"');
    expect(html).toContain('data-testid="posture-confinement"');
    expect(html).toContain('data-testid="posture-overrides-gaps"');
    expect(html).toContain('2 of 3');
    expect(html).toContain('Workspace write');
    expect(html).toContain('1 fallback');

    // Matrix headings, filters, and expanded fallback row
    expect(html).toContain('Roles and their permissions');
    expect(html).toContain('All 4');
    expect(html).toContain('Gaps (1)');
    expect(html).toContain('data-role-detail="refactorer"');
    expect(html).toContain('data-testid="reset-fallback-refactorer"');
    expect(html).toContain('Reset value');
    expect(html).toContain('aria-label="Permission mode for refactorer"');
    expect(html).toContain('aria-label="Read-only for refactorer"');
    expect(html).toContain('aria-label="Publish artifacts for refactorer"');

    // Preserved proof selectors for settings-proof.mjs and sandbox-proof.mjs
    expect(html).toContain('aria-label="Permission mode, strictest first"');
    expect(html.match(/id="outside-label"/g)).toHaveLength(1);
    expect(html.match(/aria-labelledby="outside-label"/g)).toHaveLength(1);
    expect(html).toContain('data-testid="redaction-row"');
    expect(html).toContain('data-testid="security-policy"');
    expect(html).toContain('data-testid="sandbox-mode"');
    expect(html).toContain('data-testid="egress-policy"');

    // SettingsView routes permissions page to PermissionsSettings and shows warning glyph in sidebar
    const viewHtml = renderToStaticMarkup(createElement(SettingsView, {
      session: null,
      workspace: '/ws',
      initialCategory: 'permissions',
      config: configProps,
      onBackup: okOutcome,
      onRestore: okOutcome,
    }));
    expect(viewHtml).toContain('data-testid="permissions-posture-page"');
    expect(viewHtml).toMatch(/data-settings-page="permissions"[^>]*>Permissions<i class="ph ph-warning settings__attention"/);
  });
});

describe('PD-CONFIG-015 — runtime fallback banner and unavailable confinement posture', () => {
  it('renders the runtime fallback banner with Reset to ask and flags unavailable confinement in the posture strip', () => {
    const snapshot = makeSnapshot(
      [roleFixture({ role: 'orchestrator', declaredTools: ['read_file', 'write_file', 'terminal', 'delegate'] })],
      { permission_mode: 'restricted', permissionModeFallback: 'turbo', sandbox_mode: 'read-only', sandbox_writable_roots: [] },
    );
    const configProps: ConfigSettingsProps = {
      snapshot,
      pending: pendingFrom(snapshot),
      dirty: false,
      loading: false,
      error: null,
      serviceAvailable: true,
      onChange: () => {},
      onSave: okOutcome,
      onDiscard: () => {},
      onSetField: okOutcome,
      confinement: { available: false, backend: 'unavailable', reason: 'no backend', remediation: 'install bubblewrap' },
    };

    const html = renderToStaticMarkup(createElement(PermissionsSettings, configProps));
    expect(html).toContain('data-testid="runtime-fallback-banner"');
    expect(html).toContain('turbo');
    expect(html).toContain('Reset to ask');
    expect(html).toContain('1 of 3');
    expect(html).toContain('Read-only');
    expect(html).toContain('unavailable');
    expect(html).toContain('1 fallback');
  });
});
