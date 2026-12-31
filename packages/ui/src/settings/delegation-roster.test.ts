import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, NOT_DELEGATION_TARGETS, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import { applyChange, pendingFrom, type PendingChange, type PendingSettings } from './config-state.js';
import { DelegationRoster, RosterRow } from './DelegationRoster.js';
import { SettingsPageContext } from './page.js';
import { RuntimeSettings } from './ConfigSettings.js';
import {
  DELEGATION_EDIT_SCOPE, DELEGATION_LAST_TARGET_REASON, delegatePressChange, delegationCyclesOf, delegationRowsOf, delegationSummaryOf, targetModeChange, targetPressChange, type DelegationRow,
} from './delegation-roster.js';

/**
 * PD-CONFIG-016 revision 2: one row per persona. Whether it delegates is the delegation tool in its DECLARED tools, an
 * empty target list means "any persona" (OQ-229), the reserved personas are neither rows nor targets (OQ-228), and every
 * act writes a whole list (REQ-CONFIG-101).
 */

const runtime = { max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask', improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto' as const, memory_diagnostics_enabled: false, sandbox_mode: 'off' as const, sandbox_writable_roots: [], sandbox_allow_network: false, network_egress_policy: 'ask' as const, network_allowed_hosts: [], network_denied_hosts: [], additional_read_only_roots: [], tool_call_timeout: 30, approval_timeout_seconds: 300 };

const role = (over: Partial<RoleView> & { readonly role: string }): RoleView => ({
  rawModel: null, modelOrigin: 'default', effectiveModel: 'gpt-4o-mini', inherited: true, builtInDefault: 'medium_model',
  rawThinking: null, thinkingOrigin: 'default', tier: null, tools: [], declaredTools: [], delegatesTo: [], toolRestrictions: {},
  coordinatorOnly: false, readOnly: false, permissionMode: null, systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null,
  permissionModeOrigin: 'default', permissionModeFallback: null, readOnlyOrigin: 'default', canPublishArtifacts: false,
  canPublishArtifactsOrigin: 'default', toolRestrictionsOrigin: 'default', purpose: null, ...over,
});

/** The four configured personas of the fixture: two delegating, two leaves, and one persona the specification reserves. */
const ROLES: RoleView[] = [
  role({ role: 'orchestrator', declaredTools: ['read_file', 'write_file', 'delegate'], coordinatorOnly: true, permissionMode: 'restricted', toolRestrictions: { tester: ['read_file'] } }),
  role({ role: 'architect', declaredTools: ['read_file'] }),
  role({ role: 'tester', declaredTools: ['read_file', 'terminal'] }),
  role({ role: 'docs-writer', declaredTools: ['read_file', 'write_file', 'delegate'], delegatesTo: ['architect'] }),
  role({ role: 'gatekeeper', declaredTools: ['read_file'] }),
];

const snapshotWith = (over: Partial<ConfigSnapshot> = {}): ConfigSnapshot => ({
  workspaceRoot: '/ws', loadOk: true, fatal: null, defaultPersona: 'orchestrator', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
  slots: [{ slot: 'large_model', value: 'gpt-4o', origin: 'default', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: null }],
  models: ['gpt-4o'], modelProviders: { 'gpt-4o': null }, imageInputModels: [], modelReasoning: { 'gpt-4o': ['low', 'high'] },
  roles: ROLES, runtime, rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
  advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT,
  injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', instructions: [], referential: [], warnings: [],
  files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
  ...over,
});

const pendingWith = (changes: readonly PendingChange[] = []): PendingSettings => changes.reduce(applyChange, pendingFrom(snapshotWith()));
const rows = (changes: readonly PendingChange[] = [], snapshot = snapshotWith()): readonly DelegationRow[] => delegationRowsOf(snapshot, pendingWith(changes));
const rowOf = (name: string, changes: readonly PendingChange[] = []): DelegationRow => rows(changes).find((r) => r.role === name)!;
const permitted = (row: DelegationRow): string[] => row.targets.filter((t) => t.permits).map((t) => t.id);

describe('PD-CONFIG-016 — the rows', () => {
  it('one per configured persona in the configuration’s order; a reserved persona is neither a row nor a target', () => {
    expect(rows().map((r) => r.role)).toEqual(['orchestrator', 'architect', 'tester', 'docs-writer']);
    for (const row of rows()) for (const target of row.targets) expect(Object.keys(NOT_DELEGATION_TARGETS)).not.toContain(target.id);
  });

  it('delegating is the tool’s presence in the DECLARED tools; no list means any persona; a stated list names its own', () => {
    expect(rows().filter((r) => r.delegating).map((r) => r.role)).toEqual(['orchestrator', 'docs-writer']);
    expect(permitted(rowOf('orchestrator'))).toEqual(['orchestrator', 'architect', 'tester', 'docs-writer']);
    expect(permitted(rowOf('docs-writer'))).toEqual(['architect']);
    expect(permitted(rowOf('tester'))).toEqual([]);
    expect(rows().map(delegationSummaryOf)).toEqual(['Any persona', 'Works alone', 'Works alone', 'architect']);
  });

  it('REQ-CONFIG-103: a target that gets fewer tools is marked', () => {
    expect(rowOf('orchestrator').targets.filter((t) => t.narrowed).map((t) => t.id)).toEqual(['tester']);
  });

  it('REQ-CONFIG-232: the loader’s cycle reports are found among errors and warnings', () => {
    expect(delegationCyclesOf(snapshotWith())).toEqual([]);
    expect(delegationCyclesOf(snapshotWith({ warnings: ['delegation cycle: a → a', 'other'] }))).toEqual(['delegation cycle: a → a']);
  });
});

describe('PD-CONFIG-016 — the acts, each writing a whole list', () => {
  it('the switch writes the DECLARED tools with the delegation tool or without it, and keeps the targets', () => {
    expect(delegatePressChange(rowOf('architect'), true)).toEqual({ kind: 'role', role: 'architect', scope: DELEGATION_EDIT_SCOPE, tools: ['read_file', 'delegate'] });
    const off = delegatePressChange(rowOf('docs-writer'), false)!;
    expect(off).toEqual({ kind: 'role', role: 'docs-writer', scope: DELEGATION_EDIT_SCOPE, tools: ['read_file', 'write_file'] });
    const row = rowOf('docs-writer', [off]);
    expect(row).toMatchObject({ delegating: false, changed: true, stated: ['architect'] });
    expect(rows([off]).map((r) => r.role)).toEqual(rows().map((r) => r.role));
    expect(rowOf('docs-writer', [off, delegatePressChange(row, true)!])).toMatchObject({ delegating: true, changed: false });
  });

  it('a persona whose only tool is delegation keeps it: an empty list would hand it its built-in tools back', () => {
    const only = { ...rowOf('docs-writer'), declaredTools: ['delegate'] };
    expect(delegatePressChange(only, false)).toBeNull();
    // A persona that had no tools at all can take its first one back.
    expect(delegatePressChange({ ...only, hadTools: false }, false)!.tools).toEqual([]);
  });

  it('“Only these” starts from every persona but the row’s own, since naming itself is a cycle; “Any persona” clears the list', () => {
    const only = targetModeChange(rowOf('orchestrator'), true)!;
    expect(only.delegatesTo).toEqual(['architect', 'tester', 'docs-writer']);
    expect(targetModeChange(rowOf('orchestrator', [only]), false)!.delegatesTo).toEqual([]);
    expect(targetModeChange(rowOf('orchestrator'), false)).toBeNull();
    expect(targetModeChange(rowOf('docs-writer'), true)).toBeNull();
  });

  it('a target’s checkbox adds or removes it, and the last one is never removed (OQ-229)', () => {
    const both = targetPressChange(rowOf('docs-writer'), 'tester')!;
    expect(both.delegatesTo).toEqual(['architect', 'tester']);
    expect(targetPressChange(rowOf('docs-writer', [both]), 'architect')!.delegatesTo).toEqual(['tester']);
    expect(targetPressChange(rowOf('docs-writer'), 'architect')).toBeNull();
  });
});

describe('PD-CONFIG-016 — the drawing', () => {
  const draw = (snapshot = snapshotWith(), disabled = false): string => renderToStaticMarkup(createElement(DelegationRoster, { snapshot, pending: pendingFrom(snapshot), disabled, onChange: () => undefined }));
  const open = (row: DelegationRow): string => renderToStaticMarkup(createElement(RosterRow, { row, open: true, onOpen: () => undefined, onChange: () => undefined, disabled: false }));

  it('each row has a named switch, and only a delegating one offers whom it may start', () => {
    const html = draw();
    expect(html).toContain('2 of 4 personas');
    expect(html.match(/role="switch"/g)).toHaveLength(4);
    expect(html).toMatch(/aria-checked="true" aria-label="orchestrator may delegate"/);
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
    expect(draw(snapshotWith(), true).match(/role="switch"[^>]*disabled=""/g)).toHaveLength(4);
  });

  it('an opened narrow row draws its targets, and says why the last one stays on', () => {
    const html = open(rowOf('docs-writer'));
    expect([...html.matchAll(/data-delegation-target="([^"]+)"/g)].map((m) => m[1])).toEqual(['orchestrator', 'architect', 'tester', 'docs-writer']);
    expect(html).toContain(DELEGATION_LAST_TARGET_REASON());
    const any = open(rowOf('orchestrator'));
    expect(any).not.toContain('data-delegation-target');
    expect(any).toContain('With fewer tools: tester.');
  });

  it('a delegation cycle in the saved configuration is an alert that names it', () => {
    const html = draw(snapshotWith({ warnings: ['delegation cycle: docs-writer → docs-writer'] }));
    expect(html).toMatch(/role="alert"[^>]*data-delegation-cycles/);
    expect(html).toContain('docs-writer → docs-writer');
  });
});

describe('PD-CONFIG-012 revision 3 — Delegation and Runs', () => {
  const settings = (part: 'delegation' | 'runs'): string => renderToStaticMarkup(createElement(SettingsPageContext.Provider, { value: { title: 'solo', explain: false } }, createElement(RuntimeSettings, {
    snapshot: snapshotWith(), pending: pendingWith(), dirty: false, loading: false, error: null, serviceAvailable: true, part,
    onChange: () => undefined, onSave: async () => ({ ok: true as const }), onDiscard: () => undefined, onSetField: async () => ({ ok: true as const }),
  })));

  it('Delegation holds the strategy, its limits and the roster; everything else about a run stands on Runs', () => {
    const delegation = settings('delegation');
    const runs = settings('runs');
    for (const own of ['data-delegation-roster', 'id="child-timeout"']) { expect(delegation).toContain(own); expect(runs).not.toContain(own); }
    for (const own of ['keep-going-label', 'cb-label', 'run-start-hint', 'diagnostics-label']) { expect(runs).toContain(own); expect(delegation).not.toContain(own); }
  });
});
