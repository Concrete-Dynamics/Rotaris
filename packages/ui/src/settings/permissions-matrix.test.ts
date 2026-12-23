import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, type ConfigSnapshot, type ModeComparison, type RoleView } from '@rotaris/contracts';
import { SettingsView } from '../SettingsView.js';
import { applyChange, pendingFrom } from './config-state.js';
import type { ConfigSettingsProps, ModeComparisonRead } from './ConfigSettings.js';
import {
  chooseFilter,
  filterPermissionRoles,
  PermissionsSettings,
  RoleEditor,
  roleHasOverride,
  toolChannelsOf,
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

function makeSnapshot(roles: readonly RoleView[], runtimePatch: Partial<ConfigSnapshot['runtime']> = {}, rawRuntime: ConfigSnapshot['rawRuntime'] = { workspace: null, global: null }): ConfigSnapshot {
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
    rawRuntime,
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

/** The run host's answer as S7's test pins it: the gate's own verdicts for the six calls. */
const COMPARISON: ModeComparison = {
  rows: [
    { id: 'read-file', label: 'Read a file', call: 'read_file src/routes/orders.ts', verdicts: { restricted: 'allow', ask: 'allow', autonomous: 'allow' } },
    { id: 'edit-file', label: 'Edit a file', call: 'write_file src/routes/orders.ts', verdicts: { restricted: 'deny', ask: 'ask', autonomous: 'allow' } },
    { id: 'run-command', label: 'Run a command', call: 'git status', verdicts: { restricted: 'deny', ask: 'ask', autonomous: 'allow' } },
    { id: 'install-package', label: 'Install a package', call: 'pnpm add zod', verdicts: { restricted: 'ask', ask: 'ask', autonomous: 'allow' } },
    { id: 'reach-network', label: 'Reach the network', call: 'curl https://api.stripe.com/v1/charges', verdicts: { restricted: 'deny', ask: 'ask', autonomous: 'allow' } },
    { id: 'force-push', label: 'Force-push', call: 'git push --force origin main', verdicts: { restricted: 'deny', ask: 'deny', autonomous: 'deny' } },
  ],
  readOnlyTools: ['grep', 'glob', 'fetch', 'haet_read', 'read_file', 'git_read', 'artifact_read', 'artifact_list', 'artifact_write', 'advisor'],
};
const READ: ModeComparisonRead = { state: 'read', comparison: COMPARISON };

const ROLES = [
  roleFixture({ role: 'orchestrator', declaredTools: ['read_file', 'write_file', 'terminal', 'delegate', 'todo'], toolRestrictions: { 'ui-verifier': ['read_file', 'grep', 'terminal'] }, toolRestrictionsOrigin: 'workspace' }),
  roleFixture({ role: 'codebase-analyst', declaredTools: ['read_file', 'grep', 'glob'] }),
  roleFixture({ role: 'coding-agent', declaredTools: ['read_file', 'write_file', 'terminal'], permissionMode: 'autonomous', permissionModeOrigin: 'workspace' }),
  roleFixture({ role: 'docs-writer', declaredTools: ['read_file', 'write_file'], permissionMode: 'restricted', permissionModeOrigin: 'workspace', permissionModeFallback: 'autonomus' }),
];

const okOutcome = async () => ({ ok: true as const });
function propsOf(snapshot: ConfigSnapshot, modes: ModeComparisonRead | undefined = READ): ConfigSettingsProps {
  return {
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
    permissionModes: modes,
  };
}
const render = (props: ConfigSettingsProps) => renderToStaticMarkup(createElement(PermissionsSettings, props));
const visible = (html: string) => html.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('PD-CONFIG-015 revision 2 §1 — the three permission modes compared', () => {
  it('the cells render the given verdicts and mark the chosen column', () => {
    const html = render(propsOf(makeSnapshot(ROLES)));
    const cells = [...html.matchAll(/<div class="perm-cmp__v[^"]*" data-row="([^"]+)" data-mode="([^"]+)"[^>]*>(.*?)<\/div>/g)];
    expect(cells).toHaveLength(18);
    const word = { allow: 'Allowed', ask: 'Asks you', deny: 'Refused' } as const;
    for (const row of COMPARISON.rows) {
      for (const mode of ['restricted', 'ask', 'autonomous'] as const) {
        const cell = cells.find((c) => c[1] === row.id && c[2] === mode);
        expect(cell?.[3], `${row.id} under ${mode}`).toContain(word[row.verdicts[mode]]);
        expect(cell?.[3]).toContain(`<span class="visually-hidden">${mode[0]!.toUpperCase()}${mode.slice(1)}: </span>`);
        expect(cell?.[0].includes('is-chosen')).toBe(mode === 'ask');
      }
    }
    expect(visible(html)).toContain('For a fresh, attended session and a role that follows this mode and has the tool.');
  });

  it('the heads are the one radiogroup with data-mode', () => {
    const html = render(propsOf(makeSnapshot(ROLES), { state: 'reading' }));
    expect(html.match(/role="radiogroup" aria-label="Permission mode, strictest first"/g)).toHaveLength(1);
    const group = /<div class="perm-cmp__heads"[^>]*role="radiogroup" aria-label="Permission mode, strictest first"[^>]*>(.*?)<\/div><\/div>/.exec(html)?.[1] ?? '';
    const radios = [...group.matchAll(/<button[^>]*class="seg-opt perm-mode"[^>]*role="radio"[^>]*aria-checked="(true|false)"[^>]*data-mode="([^"]+)"[^>]*tabindex="(-1|0)"/g)];
    expect(radios.map((r) => [r[2], r[1], r[3]])).toEqual([['restricted', 'false', '-1'], ['ask', 'true', '0'], ['autonomous', 'false', '-1']]);
    // Until the run host answers the cells say so, and the heads stay operable.
    expect(visible(html)).toContain('Reading…');
    expect(group).not.toContain('disabled');
  });

  it('a refused comparison is said in words beneath operable heads', () => {
    const html = render(propsOf(makeSnapshot(ROLES), { state: 'refused', reason: 'the run host is not running' }));
    expect(visible(html)).toContain('The comparison could not be read: the run host is not running.');
    expect(html).toContain('data-mode="autonomous"');
  });

  it('each row explains what bounds the call and how far an approval for the session reaches', () => {
    const text = visible(render(propsOf(makeSnapshot(ROLES))));
    expect(text).toContain('Inside the workspace the mode alone decides; outside it the file tools refuse the path unless access outside the workspace allows it.');
    expect(text).toContain('An approval for the session covers this exact command line, by the same persona.');
    expect(text).toContain('A starter rule refuses it in every mode. Never asked, so it cannot be approved.');
  });

  it('the fallback banner names the global file for a global origin', () => {
    const snapshot = makeSnapshot(ROLES, { permission_mode: 'restricted', permissionModeFallback: 'turbo' }, { workspace: null, global: { permission_mode: 'turbo' } });
    const html = render(propsOf(snapshot));
    expect(visible(html)).toContain('The global configuration file sets the mode to turbo , which is not a mode. Runs start Restricted until it is fixed.');
    expect(html).toContain('Reset to Ask');
    expect(html).toMatch(/class="perm-cmp is-fallback"/);
    expect(html).toMatch(/role="radio" aria-checked="true" data-mode="restricted"/);
    const ws = render(propsOf(makeSnapshot(ROLES, { permission_mode: 'restricted', permissionModeFallback: 'turbo' }, { workspace: { permission_mode: 'turbo' }, global: null })));
    expect(visible(ws)).toContain('The workspace file sets the mode to turbo');
  });

  it('Show the other 2 sets Own mode', () => {
    const snapshot = makeSnapshot(ROLES);
    const text = visible(render(propsOf(snapshot)));
    expect(text).toContain('2 of 4 roles follow it');
    expect(text).toContain('Show the other 2');
    const pending = pendingFrom(snapshot);
    expect(chooseFilter({ filter: 'all', open: null }, 'own', snapshot.roles, pending.rolePermissions)).toEqual({ filter: 'own', open: null });
    expect(filterPermissionRoles(snapshot.roles, pending.rolePermissions, 'own', null).map((r) => r.role)).toEqual(['coding-agent', 'docs-writer']);
    // A filter chosen closes an editor whose row it leaves; one whose row it keeps stays open.
    expect(chooseFilter({ filter: 'all', open: 'orchestrator' }, 'own', snapshot.roles, pending.rolePermissions)).toEqual({ filter: 'own', open: null });
    expect(chooseFilter({ filter: 'all', open: 'coding-agent' }, 'own', snapshot.roles, pending.rolePermissions)).toEqual({ filter: 'own', open: 'coding-agent' });
  });

  it('the mode\'s explanation says what the composer\'s control does (review built-permissions-1, finding 1)', () => {
    // `session-actions.ts` `setMode`: the control writes `runtime.permission_mode` through the scoped per-field path into the
    // workspace scope (REQ-CONFIG-288, REQ-CONFIG-463), then sends it to the session in view.
    const text = visible(render(propsOf(makeSnapshot(ROLES))));
    expect(text).toContain('The composer&#x27;s mode control writes this value to the workspace file at once and switches the session in view to it.');
    expect(text).not.toContain('replaces it for that session');
  });

  it('with every role following the mode the footer offers nothing to show', () => {
    const text = visible(render(propsOf(makeSnapshot([ROLES[0]!, ROLES[1]!]))));
    expect(text).toContain('2 of 2 roles follow it');
    expect(text).not.toContain('Show the other');
  });
});

describe('PD-CONFIG-015 revision 2 §§2–3 — the roles and their permissions', () => {
  it('read-only withholds Delegate from readOnlyTools', () => {
    const orchestrator = ['read_file', 'write_file', 'terminal', 'delegate', 'todo', 'advisor'];
    expect(toolChannelsOf(orchestrator, false, COMPARISON.readOnlyTools)).toEqual({ active: ['Read', 'Write', 'Terminal', 'Delegate'], withheld: [], declared: 6 });
    expect(toolChannelsOf(['read_file', 'write_file', 'terminal', 'delegate', 'todo'], true, COMPARISON.readOnlyTools)).toEqual({ active: ['Read'], withheld: ['Write', 'Terminal', 'Delegate'], declared: 5 });
    // `artifact_write` is publishing, not Write, and the read-only class keeps it.
    expect(toolChannelsOf(['read_file', 'artifact_write'], true, COMPARISON.readOnlyTools)).toEqual({ active: ['Read'], withheld: [], declared: 2 });
    // Until the gate's class is known nothing is named withheld.
    expect(toolChannelsOf(['read_file', 'write_file'], true, null)).toEqual({ active: [], withheld: [], declared: 2 });

    const snapshot = makeSnapshot([roleFixture({ role: 'orchestrator', declaredTools: ['read_file', 'write_file', 'terminal', 'delegate'], readOnly: true, readOnlyOrigin: 'workspace' })]);
    const text = visible(render(propsOf(snapshot)));
    expect(text).toContain('Read · Write, Terminal, Delegate withheld · 4 declared');
    expect(text).toMatch(/On Workspace override/);
  });

  it('the read-only cell says read tools only from the gate\'s class, and No tools for a role with none', () => {
    const snapshot = makeSnapshot([ROLES[1]!, roleFixture({ role: 'intent-classifier', declaredTools: [] })]);
    expect(visible(render(propsOf(snapshot)))).toMatch(/Codebase Analyst codebase-analyst Inherited · Ask read tools Read · 3 declared/);
    expect(visible(render(propsOf(snapshot)))).toMatch(/intent-classifier Inherited · Ask No tools No tools/);
    expect(visible(render(propsOf(snapshot, { state: 'reading' })))).not.toContain('read tools');
  });

  it('the Publish column stands only while a role publishes', () => {
    expect(render(propsOf(makeSnapshot(ROLES)))).not.toContain('>Publish</th>');
    const publishing = makeSnapshot([...ROLES, roleFixture({ role: 'docs', canPublishArtifacts: true, canPublishArtifactsOrigin: 'workspace' })]);
    expect(render(propsOf(publishing))).toContain('>Publish</th>');
  });

  it('a Tools cell with no channel to name keeps its declared count, which a narrow pane hides only beside a channel (review built-permissions-1, minor 2)', () => {
    const snapshot = makeSnapshot([
      roleFixture({ role: 'reviewer', declaredTools: ['read_file', 'grep'], readOnly: true, readOnlyOrigin: 'workspace' }),
      roleFixture({ role: 'fetcher', declaredTools: ['fetch', 'workflow'] }),
    ]);
    const toolsOf = (html: string, role: string) => {
      const row = new RegExp(`<tr class="perm-matrix__row[^"]*" data-role="${role}"[^>]*>(.*?)</tr>`).exec(html)?.[1] ?? '';
      return [...row.matchAll(/<td>(.*?)<\/td>/g)][3]?.[1];
    };
    // While the gate's read-only class is read, a read-only role names no channel; `fetch` and `workflow` fall in none.
    const reading = render(propsOf(snapshot, { state: 'reading' }));
    expect(toolsOf(reading, 'reviewer')).toBe('<span class="perm-k">2 declared</span>');
    expect(toolsOf(reading, 'fetcher')).toBe('<span class="perm-k">2 declared</span>');
    expect(toolsOf(render(propsOf(snapshot, { state: 'refused', reason: 'no run host' })), 'reviewer')).toBe('<span class="perm-k">2 declared</span>');
    // Beside a channel the count is the part a narrow pane leaves to the editor.
    expect(toolsOf(render(propsOf(snapshot)), 'reviewer')).toBe('<span class="perm-tools perm-chan">Read</span> <span class="perm-k perm-tools__count">· 2 declared</span>');
  });

  it('Allow outside workspace says, as the mode does, when a value not yet saved counts: off from the next run, on after Save (PD-CONFIG-022; review built-permissions-1, minor 4)', () => {
    // `allow_outside_workspace` is a Tier B key (`config/src/tiers.ts`), which takes a draft where it does not loosen the files.
    const snapshot = makeSnapshot(ROLES);
    const outsideRow = (html: string) => /<div class="settings__action"><span id="outside-label">[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
    expect(outsideRow(render(propsOf(snapshot)))).toContain('Allow outside workspace');
    expect(visible(outsideRow(render(propsOf(snapshot))))).not.toContain('Not saved');
    const changed = { ...propsOf(snapshot), pending: applyChange(pendingFrom(snapshot), { kind: 'runtime', key: 'allow_outside_workspace', value: true }) };
    expect(visible(outsideRow(render(changed)))).toContain('Not saved · applies after Save');
    const open = { ...snapshot, runtime: { ...snapshot.runtime, allow_outside_workspace: true } };
    expect(visible(outsideRow(render({ ...propsOf(open), pending: applyChange(pendingFrom(open), { kind: 'runtime', key: 'allow_outside_workspace', value: false }) })))).toContain('Not saved · next run uses this');
  });

  it('a mode picked and not saved says when it counts: a stricter one from the next run, a wider one after Save (PD-CONFIG-022)', () => {
    const snapshot = makeSnapshot(ROLES);
    const head = (mode: string) => visible(/<div class="perm-modes__head">[\s\S]*?<\/div>/.exec(render({ ...propsOf(snapshot), pending: applyChange(pendingFrom(snapshot), { kind: 'runtime', key: 'permission_mode', value: mode }) }))?.[0] ?? '');
    expect(snapshot.runtime.permission_mode).toBe('ask');
    expect(head('ask')).not.toContain('Not saved');
    expect(head('restricted')).toContain('Not saved · next run uses this');
    expect(head('autonomous')).toContain('Not saved · applies after Save');
  });

  it('a role\'s name is a styled button with its display name and its identifier', () => {
    const html = render(propsOf(makeSnapshot(ROLES)));
    expect(html).toMatch(/<button[^>]*class="btn perm-matrix__trigger"[^>]*aria-expanded="false"[^>]*>.*?Codebase Analyst.*?<span class="mono perm-matrix__id">codebase-analyst<\/span>/);
  });

  describe('the table fits its pane (the lead\'s run of 2026-12-23: 1142 px wanted in a 1101 px pane, rows 150 px high at 1000×680)', () => {
    const PUBLISHING = makeSnapshot([...ROLES, roleFixture({
      role: 'release-manager', declaredTools: ['read_file', 'write_file', 'terminal', 'delegate'], readOnly: true, readOnlyOrigin: 'workspace',
      canPublishArtifacts: true, canPublishArtifactsOrigin: 'workspace',
    })]);
    const html = render(propsOf(PUBLISHING));
    const cellsOf = (role: string) => {
      const row = new RegExp(`<tr class="perm-matrix__row[^"]*" data-role="${role}"[^>]*>(.*?)</tr>`).exec(html)?.[1] ?? '';
      return [...row.matchAll(/<td>(.*?)<\/td>/g)].map((m) => m[1] ?? '');
    };

    it('a value\'s origin or qualifier stands on a line of its own under the value', () => {
      expect(cellsOf('coding-agent')[1]).toMatch(/^<span class="perm-cell__value">Autonomous<\/span><span class="perm-k perm-cell__sub"> Workspace override<\/span>$/);
      expect(cellsOf('docs-writer')[1]).toMatch(/class="[^"]*perm-cell__value[^"]*">.*Restricted<\/span><span class="perm-k perm-cell__sub"> <code class="mono">autonomus<\/code> is not a mode<\/span>$/);
      const [, , readOnly, , publish] = cellsOf('release-manager');
      expect(readOnly).toBe('<span class="perm-cell__value">On</span><span class="perm-k perm-cell__sub"> Workspace override</span>');
      expect(publish).toBe(readOnly);
    });

    it('the Tools words break only between channels, and the declared count is a part a narrow pane leaves to the editor', () => {
      const tools = cellsOf('orchestrator')[3] ?? '';
      expect([...tools.matchAll(/<span class="perm-tools perm-chan">([^<]*)<\/span>/g)].map((m) => m[1])).toEqual(['Read ·', 'Write ·', 'Terminal ·', 'Delegate']);
      expect(tools).toMatch(/<span class="perm-k perm-tools__count">· 5 declared<\/span>$/);
      expect(cellsOf('release-manager')[3]).toMatch(/<span class="perm-tools perm-chan">Read ·<\/span> <span class="perm-withheld">Write, Terminal, Delegate withheld<\/span> <span class="perm-k perm-tools__count">· 4 declared<\/span>$/);
    });

    it('the display name and the identifier are the two parts the role cell stacks when the pane is narrow', () => {
      expect(html).toMatch(/<span class="perm-matrix__role"><span class="perm-matrix__name">Codebase Analyst<\/span><span class="mono perm-matrix__id">codebase-analyst<\/span><\/span>/);
    });

    it('the matrix publishes that it is no wider than its pane, so ui-audit finds a table that is', () => {
      const contract = /data-ui="permissions-matrix" data-ui-contract="([^"]*)"/.exec(html)?.[1] ?? '[]';
      expect(JSON.parse(contract.replace(/&quot;/g, '"'))).toContainEqual({ kind: 'text-fit', axis: 'x' });
    });
  });

  it('Overridden counts every field a file states, a stated ask and a stated false included', () => {
    const askStated = roleFixture({ role: 'tester', permissionMode: 'ask', permissionModeOrigin: 'global' });
    const falseStated = roleFixture({ role: 'verifier', readOnly: false, readOnlyOrigin: 'workspace' });
    const plain = roleFixture({ role: 'planner' });
    const pending = pendingFrom(makeSnapshot([askStated, falseStated, plain]));
    expect(roleHasOverride(askStated, pending.rolePermissions['tester']!)).toBe(true);
    expect(roleHasOverride(falseStated, pending.rolePermissions['verifier']!)).toBe(true);
    expect(roleHasOverride(plain, pending.rolePermissions['planner']!)).toBe(false);
    expect(visible(render(propsOf(makeSnapshot(ROLES))))).toMatch(/All 4 Own mode 2 Overridden 3 Gaps 1/);
  });

  it('Inherit inside Own mode keeps the editor open', () => {
    const snapshot = makeSnapshot(ROLES);
    const inherited = applyChange(pendingFrom(snapshot), { kind: 'rolePermission', role: 'coding-agent', permissionMode: null });
    expect(filterPermissionRoles(snapshot.roles, inherited.rolePermissions, 'own', 'coding-agent').map((r) => r.role)).toEqual(['coding-agent', 'docs-writer']);
    expect(filterPermissionRoles(snapshot.roles, inherited.rolePermissions, 'own', null).map((r) => r.role)).toEqual(['docs-writer']);
  });
});

describe('PD-CONFIG-015 revision 2 §3 — the role editor', () => {
  const editor = (role: RoleView, change?: Parameters<typeof applyChange>[1]) => {
    const saved = pendingFrom(makeSnapshot([role]));
    const pending = change ? applyChange(saved, change) : saved;
    return renderToStaticMarkup(createElement(RoleEditor, {
      role, state: pending.rolePermissions[role.role]!, runMode: 'ask', allowOutside: false, readOnlyTools: COMPARISON.readOnlyTools,
      onChange: () => {}, onPinAutonomous: () => {}, onOutside: () => {},
    }));
  };

  it('tool limits name the child', () => {
    const text = visible(editor(ROLES[0]!));
    expect(text).toContain('ui-verifier started by it gets only read_file, grep, terminal');
    expect(text).toContain('Set in the workspace file');
    expect(visible(editor(ROLES[1]!))).toContain('Tool limits None set');
    const self = visible(editor(roleFixture({ role: 'tester', toolRestrictions: { tester: [], verifier: ['read_file'] }, toolRestrictionsOrigin: 'global' })));
    expect(self).toContain('It gets no tools');
    expect(self).toContain('verifier started by it gets only read_file');
    expect(self).toContain('Set in the global file');
  });

  it('Remove override only at workspace origin', () => {
    const role = roleFixture({ role: 'tester', permissionMode: 'ask', permissionModeOrigin: 'workspace', readOnly: true, readOnlyOrigin: 'global', canPublishArtifacts: false, canPublishArtifactsOrigin: 'workspace' });
    const html = editor(role);
    expect(html).toContain('aria-label="Remove override: mode of tester"');
    expect(html).toContain('aria-label="Remove override: publishing of tester"');
    expect(html).not.toContain('aria-label="Remove override: read-only of tester"');
    expect(visible(html)).toContain('Global override');
    const removed = editor(role, { kind: 'rolePermissionRemoval', role: 'tester', field: 'permissionMode', removed: true });
    expect(visible(removed)).toContain('Removed on Save');
    expect(removed).toContain('aria-label="Undo the removal of tester&#x27;s mode"');
    expect(removed).not.toContain('aria-label="Remove override: mode of tester"');
    // A value edited and not yet saved is not offered for removal; it says it is not saved.
    const edited = editor(role, { kind: 'rolePermission', role: 'tester', permissionMode: 'restricted' });
    expect(edited).not.toContain('aria-label="Remove override: mode of tester"');
    expect(visible(edited)).toContain('Not saved');
  });

  it('a gap names its value with Reset value and offers no removal of the mode', () => {
    const html = editor(ROLES[3]!);
    expect(html).toContain('data-testid="role-fallback-banner-docs-writer"');
    expect(visible(html)).toContain('autonomus is not a mode');
    expect(html).toContain('data-testid="reset-fallback-docs-writer"');
    expect(html).not.toContain('aria-label="Remove override: mode of docs-writer"');
    expect(html).toMatch(/role="radiogroup" aria-label="Permission mode for docs-writer"/);
    expect(visible(html)).toContain('Inherit (Ask)');
  });

  it('read-only says every MCP tool of the role is withheld, as the run host withholds them (review built-permissions-1, finding 3)', () => {
    // `run-host/tools.ts`: `withhold = mode === 'restricted' || persona.readOnly` hands no MCP tool to the surface, a reading
    // one included; an MCP tool carries no declaration, and the registry's read-only stage keeps `READ_ONLY_CLASS` alone.
    const text = visible(editor(ROLES[1]!));
    expect(text).toContain('its write, terminal and delegation tools are withheld, and so are all its MCP tools.');
    expect(text).not.toContain('mutating');
  });

  it('publishing without artifact_write says what else it needs', () => {
    const html = editor(roleFixture({ role: 'docs', canPublishArtifacts: true, canPublishArtifactsOrigin: 'workspace' }));
    expect(visible(html)).toContain('Publishing also requires artifact_write .');
  });
});

describe('PD-CONFIG-015 — what stays on the page', () => {
  it('keeps the proof hooks, the run defaults and the security policy, and SettingsView routes here', () => {
    const props = propsOf(makeSnapshot(ROLES));
    const html = render(props);
    expect(html).toContain('data-testid="permissions-posture-page"');
    expect(html.match(/id="outside-label"/g)).toHaveLength(1);
    expect(html.match(/aria-labelledby="outside-label"/g)).toHaveLength(1);
    expect(html).toContain('data-testid="redaction-row"');
    expect(html).toContain('data-testid="security-policy"');
    expect(html).toContain('data-testid="sandbox-mode"');
    expect(html).toContain('data-testid="egress-policy"');
    // The page order: the comparison, the roles, the run defaults, the security policy.
    const at = (needle: string) => html.indexOf(needle);
    expect(at('Permission mode, strictest first')).toBeLessThan(at('Roles and their permissions'));
    expect(at('Roles and their permissions')).toBeLessThan(at('Run defaults'));
    expect(at('Run defaults')).toBeLessThan(at('data-testid="security-policy"'));
    // The strip is gone.
    expect(html).not.toContain('posture-run-default');
    expect(html).not.toContain('of 3');

    const viewHtml = renderToStaticMarkup(createElement(SettingsView, { session: null, workspace: '/ws', initialCategory: 'permissions', config: props, onBackup: okOutcome, onRestore: okOutcome }));
    expect(viewHtml).toContain('data-testid="permissions-posture-page"');
  });

  it('the Setup attention for a fallback stays', () => {
    const snapshot = makeSnapshot([
      roleFixture({ role: 'coding-agent', permissionMode: 'autonomous', permissionModeOrigin: 'workspace', readOnly: true, readOnlyOrigin: 'global' }),
      roleFixture({ role: 'refactorer', permissionMode: 'restricted', permissionModeOrigin: 'workspace', permissionModeFallback: 'elevated' }),
    ]);
    const props = propsOf(snapshot);
    expect(setupAttention({ config: props, storeHeld: null, providerSignedIn: true }).find((item) => item.id === 'permissions-fallback')).toMatchObject({
      kind: 'waits', page: 'permissions', title: 'One permission mode fell back to restricted',
    });
    const changed = changedFromDefaults(snapshot);
    expect(changed).toContainEqual({ label: 'coding-agent: permission mode', value: 'autonomous', scope: 'workspace', page: 'permissions', code: true });
    expect(changed).toContainEqual({ label: 'refactorer: permission mode', value: 'elevated → restricted', scope: 'workspace', page: 'permissions', code: true });
    const viewHtml = renderToStaticMarkup(createElement(SettingsView, { session: null, workspace: '/ws', initialCategory: 'permissions', config: props, onBackup: okOutcome, onRestore: okOutcome }));
    expect(viewHtml).toMatch(/data-settings-page="permissions"[^>]*>Permissions<i class="ph ph-warning settings__attention"/);
  });
});
