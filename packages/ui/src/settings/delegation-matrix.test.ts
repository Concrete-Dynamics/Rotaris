import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, NOT_DELEGATION_TARGETS, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import { applyChange, pendingFrom, type PendingChange, type PendingSettings } from './config-state.js';
import { DelegationInspector, DelegationMatrix, DelegationStatusStrip } from './DelegationMatrix.js';
import { SettingsPageContext } from './page.js';
import { RuntimeSettings } from './ConfigSettings.js';
import { DELEGATION_EDIT_SCOPE, DELEGATION_LAST_TARGET_REASON, DELEGATION_LEAF_REASON, DELEGATION_LEGEND, DELEGATION_RESERVED_REASON, delegationMatrixOf, delegationStatusOf, edgePressChange, edgePressPlan, edgeStateWords, rowOf, toolPressChange } from './delegation-matrix.js';

/**
 * PD-CONFIG-016 (R-151): the matrix the approved direction 1 draws, held to the rules the directive fixes — the groups
 * come from the delegation tool's presence in a role's DECLARED tools, the columns from the configuration minus the
 * three personas OQ-228 reserves, an empty target list is drawn as "narrows nothing" (OQ-229) rather than as a refusal,
 * the diagonal is drawn as the ordinary cell it is because the runtime admits a self-target, a cell press READS an edge
 * (the inspector's one control writes it), and the tool list a promotion writes is written WHOLE.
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
  slots: [{ slot: 'large_model', value: 'gpt-4o', origin: 'default', thinking: null }],
  models: ['gpt-4o'], imageInputModels: [], modelReasoning: { 'gpt-4o': ['low', 'high'] },
  roles: ROLES, runtime, rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
  advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT,
  injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', instructions: [], referential: [], warnings: [],
  files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
  ...over,
});

const TARGET_IDS = ['orchestrator', 'architect', 'tester', 'docs-writer'];

const pendingWith = (changes: readonly PendingChange[] = []): PendingSettings => changes.reduce(applyChange, pendingFrom(snapshotWith()));
const view = (changes: readonly PendingChange[] = []) => delegationMatrixOf(snapshotWith(), pendingWith(changes));

/** The characters the renderer escapes in a text node, escaped the same way, so rendered words can be looked up. */
function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;');
}

/**
 * The element that CARRIES `words` as its own text, with the opening tag it stands on — read the way a browser reads
 * the rendered document, and `null` where no element carries them (what a `title`-only notice would give).
 */
function carrierOf(markup: string, words: string): { readonly tag: string; readonly attrs: string } | null {
  const quoted = escaped(words).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`<([a-z][a-z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>${quoted}</`, 'i').exec(markup);
  return found === null ? null : { tag: (found[1] ?? '').toLowerCase(), attrs: found[2] ?? '' };
}

/** Whether a key reaches that element: in its document's tab order, and not a dead control. */
function reachableByFocus(element: { readonly tag: string; readonly attrs: string }): boolean {
  if (/(?:^|\s)disabled(?:\s|=|$)/i.test(element.attrs)) return false;
  const tab = /tabindex="(-?\d+)"/i.exec(element.attrs)?.[1];
  if (tab !== undefined) return Number(tab) >= 0;
  return ['button', 'input', 'select', 'textarea'].includes(element.tag) || (element.tag === 'a' && /(?:^|\s)href=/i.test(element.attrs));
}

/** The edge control's own element: the `label` the design system wraps its checkbox in. */
function edgeControlOf(markup: string): string {
  return /<label[^>]*class="[^"]*del-edge[^"]*"[^>]*>[\s\S]*?<\/label>/.exec(markup)?.[0] ?? '';
}

describe('PD-CONFIG-016 — the columns, the locked block and the counts', () => {
  it('a reserved persona is never a target: it stands among the three reserved columns, in the contract’s own order', () => {
    const m = view();
    expect(m.targets.map((t) => t.id)).toEqual(TARGET_IDS);
    expect(m.locked.map((l) => l.id)).toEqual(Object.keys(NOT_DELEGATION_TARGETS));
    expect(m.counts).toEqual({ delegating: 2, leaves: 2, locked: 3 });
  });

  it('the two groups are the delegation tool’s presence in the DECLARED tools, and nothing else', () => {
    const m = view();
    expect(m.delegating.map((r) => r.role)).toEqual(['orchestrator', 'docs-writer']);
    expect(m.leaves.map((r) => r.role)).toEqual(['architect', 'tester']);
  });
});

describe('PD-CONFIG-016 — what a cell states', () => {
  it('an empty target list narrows nothing (OQ-229): every target is open, never refused', () => {
    const row = rowOf(view(), 'orchestrator')!;
    expect(row.open).toBe(true);
    expect(row.listed).toBe(0);
    expect(row.cells.map((c) => c.state)).toEqual(['open', 'open', 'open', 'open']);
    expect(row.cells.every((c) => c.permits)).toBe(true);
  });

  it('REQ-CONFIG-232 / OQ-229: the diagonal is a cell like any other, because a self-target is one the runtime admits', () => {
    // The drawn direction marks the cell where a row meets its own column as "not permissible". No reader of the runtime
    // refuses a self-target, and OQ-229's cost note keeps a list naming its own persona as a configuration a user may
    // hold (reported as a delegation cycle at load), so the surface states the edge the runtime has.
    const open = rowOf(view(), 'orchestrator')!;
    expect(open.cells.find((c) => c.target === 'orchestrator')!.state).toBe('open');
    expect(open.cells.find((c) => c.target === 'orchestrator')!.permits).toBe(true);
    const stated = rowOf(view([{ kind: 'role', role: 'docs-writer', scope: DELEGATION_EDIT_SCOPE, delegatesTo: ['docs-writer'] }]), 'docs-writer')!;
    expect(stated.cells.find((c) => c.target === 'docs-writer')!.state).toBe('allowed');
    // No state or word anywhere claims a rule the runtime does not enforce.
    expect(DELEGATION_LEGEND.some((e) => e.label === 'Itself')).toBe(false);
    expect(DELEGATION_LEGEND.some((e) => e.description.includes('does not delegate to itself'))).toBe(false);
  });

  it('a stated list names its targets and refuses the rest, its own column among them', () => {
    const row = rowOf(view(), 'docs-writer')!;
    expect(row.open).toBe(false);
    expect(row.listed).toBe(1);
    expect(row.cells.map((c) => [c.target, c.state])).toEqual([['orchestrator', 'gap'], ['architect', 'allowed'], ['tester', 'gap'], ['docs-writer', 'gap']]);
  });

  it('a leaf row delegates to no one: every cell says so rather than refusing', () => {
    const row = rowOf(view(), 'tester')!;
    expect(row.cells.every((c) => c.state === 'leaf' && !c.permits)).toBe(true);
  });

  it('REQ-CONFIG-103: the parent’s tool filter is marked on the cell it reaches, allowed or open alike', () => {
    const row = rowOf(view(), 'orchestrator')!;
    expect(row.cells.find((c) => c.target === 'tester')?.narrowed).toBe(true);
    expect(row.cells.find((c) => c.target === 'architect')?.narrowed).toBe(false);
    expect(view().targets.find((t) => t.id === 'tester')?.channels).toEqual({ read: 1, write: 0, terminal: 1, delegate: 0, artifacts: 0 });
  });

  it('the inspector’s state words name the three cases the cells can carry', () => {
    const row = rowOf(view(), 'docs-writer')!;
    expect(edgeStateWords(row, 'architect')).toBe('Allowed');
    expect(edgeStateWords(row, 'tester')).toBe('Refused · not in its target list');
    expect(edgeStateWords(rowOf(view(), 'orchestrator')!, 'tester')).toBe('Allowed · no target list stated, which narrows nothing');
    expect(edgeStateWords(row, 'gatekeeper')).toBe('Reserved persona — not a delegation target');
    expect(edgeStateWords(rowOf(view(), 'tester')!, 'architect')).toBe('Leaf parent — it declares no delegation tool');
  });
});

describe('PD-CONFIG-016 — the inspector’s one edge control writes the whole list', () => {
  it('a press on an open row writes the effective list in full, minus the target that was pressed', () => {
    const row = rowOf(view(), 'orchestrator')!;
    const plan = edgePressPlan(row, TARGET_IDS, 'architect');
    expect(plan.ok).toBe(true);
    expect(plan.delegatesTo).toEqual(['orchestrator', 'tester', 'docs-writer']);
    expect(edgePressChange(row, TARGET_IDS, 'architect')).toEqual({ kind: 'role', role: 'orchestrator', scope: DELEGATION_EDIT_SCOPE, delegatesTo: ['orchestrator', 'tester', 'docs-writer'] });
  });

  it('a press on a refused cell adds the target to the stated list', () => {
    const row = rowOf(view(), 'docs-writer')!;
    expect(edgePressPlan(row, TARGET_IDS, 'tester').delegatesTo).toEqual(['architect', 'tester']);
  });

  it('the last admitted target is never removed: an empty list is "narrows nothing", not "may reach no one"', () => {
    const row = rowOf(view(), 'docs-writer')!;
    const plan = edgePressPlan(row, TARGET_IDS, 'architect');
    expect(plan.ok).toBe(false);
    expect(plan.reason).toBe(DELEGATION_LAST_TARGET_REASON);
    expect(edgePressChange(row, TARGET_IDS, 'architect')).toBeNull();
  });

  it('a leaf’s cell and a reserved column are refused in words rather than silently', () => {
    const leaf = rowOf(view(), 'tester')!;
    expect(edgePressPlan(leaf, TARGET_IDS, 'architect').reason).toBe(DELEGATION_LEAF_REASON);
    const row = rowOf(view(), 'docs-writer')!;
    expect(edgePressPlan(row, TARGET_IDS, 'gatekeeper').reason).toBe(DELEGATION_RESERVED_REASON);
  });
});

describe('PD-CONFIG-016 — the row’s own control states the declaration, never one name', () => {
  it('setting the delegation tool writes the role’s DECLARED tools with it among them', () => {
    const row = rowOf(view(), 'architect')!;
    expect(toolPressChange(row)).toEqual({ kind: 'role', role: 'architect', scope: DELEGATION_EDIT_SCOPE, tools: ['read_file', 'delegate'] });
  });

  it('the control sets and does not remove: a persona that already declares the tool states the same list', () => {
    // There is no demotion here. Removing the delegation tool of a persona whose file states only its built-in
    // declaration would write a tool list the file never held, so that act stays a file edit and the control stands on a
    // leaf row alone (the row it is drawn on has no checkbox at all).
    const row = rowOf(view(), 'docs-writer')!;
    expect(toolPressChange(row).tools).toEqual(['read_file', 'write_file', 'delegate']);
  });

  it('a pending promotion moves the row into the delegating group and marks it, unsaved', () => {
    const m = view([toolPressChange(rowOf(view(), 'architect')!)]);
    const row = rowOf(m, 'architect')!;
    expect(row.delegating).toBe(true);
    expect(row.toolChange).toBe('set');
    expect(m.delegating.map((r) => r.role)).toEqual(['orchestrator', 'architect', 'docs-writer']);
    expect(m.counts).toEqual({ delegating: 3, leaves: 1, locked: 3 });
  });

  it('a pending target-list edit is what the cells read, so a change is drawn at once', () => {
    const change = edgePressChange(rowOf(view(), 'docs-writer')!, TARGET_IDS, 'tester')!;
    const row = rowOf(view([change]), 'docs-writer')!;
    expect(row.stated).toEqual(['architect', 'tester']);
    expect(row.cells.find((c) => c.target === 'tester')?.state).toBe('allowed');
  });
});

describe('PD-CONFIG-016 — the page’s own facts: validity, cycles, aliases and the scope', () => {
  it('the aliases are REQ-ORCH-034’s, narrowed to the targets the configuration holds', () => {
    const status = delegationStatusOf(snapshotWith({ roles: [...ROLES, role({ role: 'coding-agent', declaredTools: ['read_file'] })] }));
    expect(status.aliases).toEqual([{ alias: 'coder', target: 'coding-agent' }]);
    expect(delegationStatusOf(snapshotWith()).aliases).toEqual([]);
  });

  it('the loader’s own delegation-cycle report is counted, and a referential error leaves the configuration invalid', () => {
    expect(delegationStatusOf(snapshotWith())).toMatchObject({ valid: true, cycles: 0 });
    const status = delegationStatusOf(snapshotWith({ referential: ['delegation cycle: orchestrator → orchestrator'], loadOk: true }));
    expect(status.cycles).toBe(1);
    expect(status.valid).toBe(false);
  });

  it('the strip states the three facts and the scope the page writes at', () => {
    const markup = renderToStaticMarkup(createElement(DelegationStatusStrip, { snapshot: snapshotWith({ roles: [...ROLES, role({ role: 'coding-agent', declaredTools: ['read_file'] })] }) }));
    expect(markup).toContain('Configuration valid');
    expect(markup).toContain('0 delegation cycles');
    expect(markup).toContain('Aliases: coder → coding-agent');
    expect(markup).toContain('Scope: workspace');
    expect(markup).toContain('/ws/.rotaris/agents.yaml');
    const cycles = renderToStaticMarkup(createElement(DelegationStatusStrip, { snapshot: snapshotWith({ referential: ['delegation cycle: a → b → a'] }) }));
    expect(cycles).toContain('Configuration has errors');
    expect(cycles).toContain('1 delegation cycle');
  });
});

describe('PD-CONFIG-016 — the page draws the matrix and keeps its limits', () => {
  const render = () => renderToStaticMarkup(createElement(DelegationMatrix, {
    snapshot: snapshotWith(), pending: pendingWith(), disabled: false, onChange: () => undefined,
  }));

  it('the groups, the counts, the reserved columns and every legend entry are drawn', () => {
    const markup = render();
    expect(markup).toContain('Delegating personas (2)');
    expect(markup).toContain('Leaf personas · no delegation tool (2)');
    expect(markup).toContain('2 delegating · 2 leaves · 3 reserved');
    expect(markup).toContain('gatekeeper');
    for (const entry of DELEGATION_LEGEND) expect(markup).toContain(entry.label);
    // A row the file leaves open says so rather than showing a bare count.
    expect(markup).toContain('>all<');
  });

  it('the tool’s control stands on a LEAF row alone and carries visible text, not a title', () => {
    const markup = render();
    expect(markup.match(/>Delegate</g)).toHaveLength(2);
    // …once per leaf row of the fixture, and the two delegating rows carry none.
    expect(markup).toContain('Delegate</span>');
    expect(markup).not.toContain('aria-label="Set the delegation tool on');
  });

  it('a cell carries its state as its accessible name, and the raw key stands only in the explanation', () => {
    const markup = render();
    expect(markup).toContain('orchestrator → tester: allowed (no target list stated, which narrows nothing), with a tool filter');
    // The rule the page follows: a file key is named behind the info control and nowhere a label is read.
    const labels = [...markup.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1] ?? '');
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.every((l) => !l.includes('delegates_to') && !l.includes('tool_restrictions'))).toBe(true);
    expect(markup).toContain('personas.&lt;role&gt;.delegates_to');
  });

  it('PD-CONFIG-016 clause 5: every reason stands in the document as text, not in a title of a dead control', () => {
    // Drawn on a real page the explanations are closed behind their own control, which is what makes the reason
    // reachable by focus; a part mounted alone shows every explanation at once. Both carry the words in the document.
    const markup = renderToStaticMarkup(createElement(SettingsPageContext.Provider, { value: { title: 'page', explain: false } },
      createElement(DelegationMatrix, { snapshot: snapshotWith(), pending: pendingWith(), disabled: false, onChange: () => undefined })));
    // The legend, the column heads and the reserved personas are named in the document, so each is reachable by text and
    // by focus rather than by a title attribute alone.
    for (const entry of DELEGATION_LEGEND) expect(markup).toContain(entry.description);
    expect(markup).toContain('is a delegation target; it delegates itself');
    expect(markup).toContain('a persona the product runs itself (verification-gate authoring)');
    expect(markup).toContain('Explanation of');
    expect(markup).not.toMatch(/title="A role does not delegate to itself"/);
  });

  it('PD-CONFIG-016 clause 6: the edge’s refusal stands in the inspector as text beside its control', () => {
    const inspector = (selected: { readonly row: string; readonly target: string | null }) => renderToStaticMarkup(createElement(DelegationInspector, {
      snapshot: snapshotWith(), view: view(), selected, disabled: false, onChange: () => undefined,
    }));
    const last = inspector({ row: 'docs-writer', target: 'architect' });
    expect(last).toContain(DELEGATION_LAST_TARGET_REASON);
    expect(last).toContain('Delegation admitted');
    expect(last).toContain('disabled');
    expect(inspector({ row: 'tester', target: 'architect' })).toContain(DELEGATION_LEAF_REASON);
    expect(inspector({ row: 'docs-writer', target: 'gatekeeper' })).toContain(DELEGATION_RESERVED_REASON);
    // The admitted edge carries the control and no refusal.
    const admitted = inspector({ row: 'orchestrator', target: 'tester' });
    expect(admitted).not.toContain(DELEGATION_LAST_TARGET_REASON);
    expect(admitted).toContain('Delegation admitted');
  });

  it('PD-CONFIG-016 clause 4: every reason is reachable by focus, because the control it explains is dead', () => {
    // This repository mounts no DOM under its test environment (`confirm-dismissal.test.ts` states why), so
    // reachability is read off the document the renderer builds: what a key reaches is the element that CARRIES the
    // reason as its own text and stands in the tab order. The case fails if that stop goes, or if the words move into a
    // `title` of the disabled control — the route clause 4 forbids, which no key can follow.
    const inspector = (selected: { readonly row: string; readonly target: string | null }) => renderToStaticMarkup(createElement(DelegationInspector, {
      snapshot: snapshotWith(), view: view(), selected, disabled: false, onChange: () => undefined,
    }));
    const cases: readonly { readonly selected: { readonly row: string; readonly target: string }; readonly words: string }[] = [
      // The press on the last admitted target: the case that had no reason any key could reach.
      { selected: { row: 'docs-writer', target: 'architect' }, words: DELEGATION_LAST_TARGET_REASON },
      { selected: { row: 'tester', target: 'architect' }, words: DELEGATION_LEAF_REASON },
      { selected: { row: 'docs-writer', target: 'gatekeeper' }, words: DELEGATION_RESERVED_REASON },
    ];
    for (const { selected, words } of cases) {
      const markup = inspector(selected);
      // The control the reason stands beside takes no focus at all, so the reason needs a carrier of its own.
      expect(edgeControlOf(markup)).toContain('disabled');
      expect(edgeControlOf(markup)).not.toContain(words);
      const carrier = carrierOf(markup, words);
      expect(carrier).not.toBeNull();
      expect(carrier!.attrs).toContain('role="note"');
      expect(reachableByFocus(carrier!)).toBe(true);
      // …and it stands in no `title`, where a keyboard could never reach it.
      for (const title of markup.matchAll(/title="([^"]*)"/g)) expect(title[1] ?? '').not.toContain(words);
    }
    // An admitted edge is the contrast: its control is live, and no refusal stands beside it.
    const admitted = inspector({ row: 'orchestrator', target: 'tester' });
    expect(edgeControlOf(admitted)).not.toContain('disabled');
    expect(carrierOf(admitted, DELEGATION_LAST_TARGET_REASON)).toBeNull();
  });

  it('REQ-CONFIG-424: with no configuration service every control is disabled', () => {
    const markup = renderToStaticMarkup(createElement(DelegationMatrix, {
      snapshot: snapshotWith(), pending: pendingWith(), disabled: true, onChange: () => undefined,
    }));
    expect(markup).toContain('disabled');
  });

  it('the page holds the matrix above the limits it always had (REQ-CONFIG-320)', () => {
    const markup = renderToStaticMarkup(createElement(RuntimeSettings, {
      snapshot: snapshotWith(), pending: pendingWith(), dirty: false, loading: false, error: null, serviceAvailable: true,
      onChange: () => undefined, onSave: async () => ({ ok: true as const }), onDiscard: () => undefined, onSetField: async () => ({ ok: true as const }),
      part: 'delegation',
    }));
    expect(markup).toContain('2 delegating · 2 leaves · 3 reserved');
    const starts = markup.indexOf('Delegating personas (2)');
    expect(starts).toBeGreaterThan(-1);
    for (const heading of ['Starting', 'Limits', 'Stopping', 'Advanced runtime']) {
      expect(markup.indexOf(`>${heading}<`)).toBeGreaterThan(starts);
    }
  });
});
