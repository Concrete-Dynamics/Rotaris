import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as React from 'react';
import { DICTATION_CONFIG_DEFAULT, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import { applyChange, isDirty, pendingFrom, savePayload, type PendingChange, type PendingSettings } from './config-state.js';
import { InstructionsFlow, type InstructionsFlowProps } from './InstructionsFlow.js';
import {
  FILE_NEEDS_PATH_REASON, INLINE_EMPTY_REASON, INSTRUCTION_STAGES, PROMPT_SOURCES,
  inlineTextChange, instructionFileCounts, promptSourceOf, promptValuesOf, skillPolicySummary, sourcePressPlan, variantsChange,
} from './instructions-flow.js';

/**
 * PD-CONFIG-017 (R-154): the Settings > Instructions flow, held to the rules the directive fixes - the six stages in
 * the assembly's own order, stage 1 alone editable, the inline prompt winning over the file (REQ-CONFIG-100 with the
 * run host's rule), an EMPTY inline prompt refused rather than stored, a prompt-file path written as a VALUE, and the
 * variants map stored with no effect claimed for it (nothing in this build reads it).
 */
const runtime = { max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask', improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto' as const, memory_diagnostics_enabled: false, sandbox_mode: 'off' as const, sandbox_writable_roots: [], sandbox_allow_network: false, network_egress_policy: 'ask' as const, network_allowed_hosts: [], network_denied_hosts: [], additional_read_only_roots: [], tool_call_timeout: 30, approval_timeout_seconds: 300 };

const role = (over: Partial<RoleView> & { readonly role: string }): RoleView => ({
  rawModel: null, modelOrigin: 'default', effectiveModel: 'gpt-4o', inherited: true, builtInDefault: 'medium_model',
  rawThinking: null, thinkingOrigin: 'default', tier: 'medium_model', tools: [], declaredTools: [], delegatesTo: [], toolRestrictions: null,
  coordinatorOnly: false, readOnly: false, permissionMode: null,
  permissionModeOrigin: 'default', permissionModeFallback: null, readOnlyOrigin: 'default', canPublishArtifacts: false,
  canPublishArtifactsOrigin: 'default', toolRestrictionsOrigin: 'default', purpose: null,
  systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null, ...over,
});

const snapshotWith = (over: Partial<ConfigSnapshot> = {}): ConfigSnapshot => ({
  workspaceRoot: '/ws', loadOk: true, fatal: null, defaultPersona: 'orchestrator', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
  slots: [{ slot: 'large_model', value: 'gpt-4o', origin: 'default', thinking: null, thinkingOrigin: 'default', follows: null, afterRemoval: null }],
  models: ['gpt-4o'], modelProviders: { 'gpt-4o': null }, imageInputModels: [], modelReasoning: { 'gpt-4o': ['low', 'high'] },
  roles: [
    role({ role: 'orchestrator', systemPrompt: 'Split every request into checkable slices.', systemPromptFile: '.rotaris/prompts/orchestrator.md', modelFamilyVariants: { claude: 'c.md' } }),
    role({ role: 'tester' }),
  ],
  runtime, rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
  advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: { 'build-ui': 'name-only' }, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT,
  injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', referential: [], warnings: [],
  instructions: [
    { id: 'workspace:AGENTS.md', name: 'AGENTS.md', path: '/ws/AGENTS.md', source: 'workspace', enabled: true },
    { id: 'global:AGENTS.md', name: 'AGENTS.md', path: '/cfg/AGENTS.md', source: 'global', enabled: true },
  ],
  files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
  ...over,
});

/**
 * A PRESS, not only a draw. The repo mounts no DOM under a test environment, so this file uses the two seams
 * `web-search-card.test.ts` opened for the same problem: the JSX runtime records every element a draw builds, so a
 * control is found by its own attribute and its own handler called, and `useState` becomes a cell store that SURVIVES
 * across draws, so the state a press wrote is what the next draw reads. A press is therefore: draw, invoke the captured
 * handler, apply the change it asked for exactly as the page does (`applyChange`), draw again - and the second markup
 * is what the user would see. Without it, this slice's navigation and selection could only be read as markup.
 */
const harness = vi.hoisted(() => {
  const elements: { props: Record<string, unknown> }[] = [];
  const cells: { initialised: boolean; value: unknown }[] = [];
  const record = (fn: unknown) => (type: unknown, props: Record<string, unknown> | null, ...rest: unknown[]) => {
    elements.push({ props: props ?? {} });
    return (fn as (...args: unknown[]) => unknown)(type, props, ...rest);
  };
  return { elements, cells, cursor: 0, record };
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
  return {
    ...real,
    // One cell per useState call, at the position the call has in one draw; a setter writes the cell, the next draw reads it.
    useState: (init: unknown) => {
      const cell = (harness.cells[harness.cursor] ??= { initialised: false, value: undefined });
      harness.cursor += 1;
      if (!cell.initialised) {
        cell.value = typeof init === 'function' ? (init as () => unknown)() : init;
        cell.initialised = true;
      }
      const set = (value: unknown) => { cell.value = typeof value === 'function' ? (value as (previous: unknown) => unknown)(cell.value) : value; };
      return [cell.value, set] as const;
    },
  };
});
beforeEach(() => { harness.elements.length = 0; harness.cells.length = 0; harness.cursor = 0; });

/** What one draw of the flow hands back: its markup, the changes it asked for, and the elements a press can reach. */
interface Drawn {
  readonly html: string;
  /** Every change the flow asked for during this draw, in the order the controls asked for it. */
  readonly changes: readonly PendingChange[];
  /** The props of the first element its predicate matches - the control a user would press. */
  readonly element: (predicate: (props: Record<string, unknown>) => boolean) => Record<string, unknown>;
}

function flow(snapshot: ConfigSnapshot, settings: PendingSettings | null, over: Partial<InstructionsFlowProps> = {}): Drawn {
  harness.elements.length = 0;
  harness.cursor = 0;
  const changes: PendingChange[] = [];
  const html = renderToStaticMarkup(createElement(InstructionsFlow, {
    snapshot, workspace: '/ws', settings, onChange: (change: PendingChange) => { changes.push(change); }, ...over,
  }));
  return {
    html,
    changes,
    element: (predicate) => {
      const found = harness.elements.find((entry) => predicate(entry.props));
      if (found === undefined) throw new Error('no element of this draw matches the predicate');
      return found.props;
    },
  };
}

const draw = (over: Partial<ConfigSnapshot> = {}, changes: readonly PendingChange[] = []): string => {
  const snapshot = snapshotWith(over);
  return flow(snapshot, changes.reduce(applyChange, pendingFrom(snapshot))).html;
};

/** A control's own handler, called the way the DOM would call it. */
const handler = (props: Record<string, unknown>, key: string): (argument: unknown) => void => props[key] as (argument: unknown) => void;
const byTestId = (id: string) => (props: Record<string, unknown>): boolean => props['data-testid'] === id;
const byLabel = (label: string) => (props: Record<string, unknown>): boolean => props['label'] === label;
const byChildren = (words: string) => (props: Record<string, unknown>): boolean => {
  const children = props['children'];
  // JSX interleaves text and expressions, so a label like "Remove zeta" arrives as an array of parts.
  return (Array.isArray(children) ? children.join('') : children) === words;
};

const chooseRole = (drawn: Drawn, role: string) => handler(drawn.element(byTestId('instr-flow-role')), 'onChange')({ target: { value: role } });
const chooseScope = (drawn: Drawn, scope: 'workspace' | 'global') => handler(drawn.element(byLabel('Edit scope')), 'onChange')(scope);
const chooseSource = (drawn: Drawn, source: string) => handler(drawn.element(byLabel('Prompt source')), 'onChange')(source);
const typePrompt = (drawn: Drawn, text: string) => handler(drawn.element(byTestId('instr-flow-prompt')), 'onChange')({ target: { value: text } });
const typeFile = (drawn: Drawn, path: string) => handler(drawn.element(byTestId('instr-flow-file')), 'onChange')({ target: { value: path } });
const typeFamily = (drawn: Drawn, family: string) => handler(drawn.element((props) => props['aria-label'] === 'New variant family'), 'onChange')({ target: { value: family } });
const press = (drawn: Drawn, words: string) => handler(drawn.element(byChildren(words)), 'onClick')(undefined);

describe('PD-CONFIG-017 - the flow draws the six stages of the prompt assembly in order', () => {
  it('names the six stages the engine builds, the reserved one included', () => {
    expect(INSTRUCTION_STAGES.map((s) => s.key)).toEqual(['role', 'playbook', 'context', 'skills', 'memory', 'statement']);
    const html = draw();
    for (const stage of INSTRUCTION_STAGES) expect(html).toContain('data-stage="' + stage.key + '"');
    const order = INSTRUCTION_STAGES.map((s) => html.indexOf('data-stage="' + s.key + '"'));
    for (let i = 1; i < order.length; i += 1) expect(order[i]!).toBeGreaterThan(order[i - 1]!);
  });

  it('names persona memory as reserved and not built, and states no size anywhere', () => {
    const html = draw();
    expect(html).toContain('data-testid="instr-flow-memory-note"');
    expect(html).toContain('Nothing in this build appends it to an agent');
    expect(html).not.toMatch(/[0-9]+\.[0-9]+\s*KB/);
    expect(html).not.toMatch(/tok\b/);
  });

  it('reads the instruction files at their own stage, with the per-file policy the page always had', () => {
    const html = draw();
    expect(html).toContain('data-testid="instructions-count"');
    expect(html).toContain('data-id="workspace:AGENTS.md"');
    expect(instructionFileCounts(snapshotWith(), undefined)).toEqual({ total: 2, off: 0 });
    expect(instructionFileCounts(snapshotWith(), { 'global:AGENTS.md': 'off' })).toEqual({ total: 2, off: 1 });
  });

  it('states the skill policy it can read and no catalogue the snapshot does not hold', () => {
    expect(skillPolicySummary(snapshotWith())).toContain('1 skill carry a load-mode policy');
    expect(skillPolicySummary(snapshotWith({ skills: { enabled: false, overrides: {}, invocation_overrides: {} } }))).toContain('switched off');
  });
});

describe('PD-CONFIG-017 - stage 1 edits the role prompt, and stage 1 alone', () => {
  it('an inline prompt wins over the file, which wins over the built-in role prompt', () => {
    expect(promptSourceOf({ systemPrompt: 'text', systemPromptFile: 'a.md' })).toBe('inline');
    expect(promptSourceOf({ systemPrompt: null, systemPromptFile: 'a.md' })).toBe('file');
    expect(promptSourceOf({ systemPrompt: null, systemPromptFile: null })).toBe('builtin');
    expect(promptSourceOf({ systemPrompt: '   ', systemPromptFile: 'a.md' })).toBe('file');
  });

  it('reads the pending edit where one exists and the file otherwise', () => {
    const snapshot = snapshotWith();
    const pending = applyChange(pendingFrom(snapshot), { kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: 'edited' });
    expect(promptValuesOf(snapshot.roles[0], pending, 'workspace').systemPrompt).toBe('edited');
    expect(promptValuesOf(snapshot.roles[0], pending, 'workspace').edited).toBe(true);
    expect(promptValuesOf(snapshot.roles[0], pending, 'global').systemPrompt).toBe('Split every request into checkable slices.');
    expect(promptValuesOf(snapshot.roles[0], pending, 'global').edited).toBe(false);
  });

  it('EMPTYING the inline text removes the key instead of storing an empty prompt', () => {
    expect(inlineTextChange('orchestrator', 'workspace', '')).toEqual({ kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: null });
    expect(inlineTextChange('orchestrator', 'workspace', '  ')).toEqual({ kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: null });
    expect(inlineTextChange('orchestrator', 'workspace', 'kept')).toEqual({ kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: 'kept' });
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const pending = applyChange(saved, inlineTextChange('orchestrator', 'workspace', ''));
    expect(savePayload(saved, pending).roles?.orchestrator?.workspace).toEqual({ unsetSystemPrompt: true });
  });

  it('refuses a press on Inline with no text, and one on File with no path, in words', () => {
    const empty = { systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null, edited: false };
    const inline = sourcePressPlan('orchestrator', 'workspace', empty, 'inline');
    expect(inline.ok).toBe(false);
    expect(inline.change).toBeNull();
    expect(inline.reason).toBe(INLINE_EMPTY_REASON);
    const file = sourcePressPlan('orchestrator', 'workspace', empty, 'file');
    expect(file.ok).toBe(false);
    expect(file.reason).toBe(FILE_NEEDS_PATH_REASON);
    expect(sourcePressPlan('orchestrator', 'workspace', { systemPrompt: 'x', systemPromptFile: 'a.md', modelFamilyVariants: null, edited: false }, 'builtin').change)
      .toEqual({ kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: null, systemPromptFile: null });
  });

  it('the drawn page shows the editor at stage 1 and the source chain, and no editor at any other stage', () => {
    const html = draw();
    expect(html).toContain('data-testid="instr-flow-prompt"');
    expect(html).toContain('data-testid="instr-flow-file"');
    expect(html).toContain('data-testid="instr-flow-role"');
    expect((html.match(/aria-label="Prompt source"/g) ?? []).length).toBe(1);
    for (const option of PROMPT_SOURCES) expect(html).toContain('>' + option.label + '<');
    expect(html).toContain('instr-flow__chain-winner');
    for (const key of ['playbook', 'memory', 'statement']) {
      const stage = html.slice(html.indexOf('data-stage="' + key + '"'), html.indexOf('data-stage="' + key + '"') + 1200);
      expect(stage).not.toContain('<textarea');
    }
  });

  it('states the relationship of the edited layer and claims no effect for the variants', () => {
    const html = draw();
    expect(html).toContain('Relationship of the edited layer');
    expect(html).toContain('Replaces');
    expect(html).toContain('.rotaris/prompts/orchestrator.md');
    expect(html).toContain('data-testid="instr-flow-variants-note"');
    expect(html).toContain('No effect is claimed for it');
  });
});

describe('PD-CONFIG-017 - the variants map is written WHOLE and no effect is claimed', () => {
  it('an edited map travels whole; an emptied one removes the key where no lower layer states one', () => {
    expect(variantsChange('orchestrator', 'workspace', [{ family: 'claude', variant: 'c.md' }], false))
      .toEqual({ kind: 'role', role: 'orchestrator', scope: 'workspace', modelFamilyVariants: { claude: 'c.md' } });
    expect(variantsChange('orchestrator', 'workspace', [{ family: '  ', variant: 'x' }], false).modelFamilyVariants).toBeNull();
    expect(variantsChange('orchestrator', 'workspace', [], true).modelFamilyVariants).toEqual({});
  });
});

describe('PD-CONFIG-017 - the flow travels through destination 1', () => {
  it('a prompt edit is carried as a role edit of the chosen scope, and an untouched form sends nothing', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const pending = applyChange(saved, { kind: 'role', role: 'tester', scope: 'global', systemPrompt: 't', systemPromptFile: 'g.md' });
    expect(savePayload(saved, pending).roles).toEqual({ tester: { global: { systemPrompt: 't', systemPromptFile: 'g.md' } } });
    expect(savePayload(saved, saved).roles).toBeUndefined();
  });
});

/*
 * WHAT A PRESS DOES, not what the markup says a press would do. Each case finds the control, calls its own handler, and
 * reads the flow drawn again from the change it asked for - the loop the page runs between the flow and `applyChange`.
 */
describe('PD-CONFIG-017 clause 3 - choosing a role navigates the flow, and the drawn flow follows', () => {
  it('the select moves the editor, the stage badge and the panel to the chosen role', () => {
    const snapshot = snapshotWith();
    const before = flow(snapshot, pendingFrom(snapshot));
    expect(before.element(byTestId('instr-flow-role'))['value']).toBe('orchestrator');
    expect(before.html).toContain('.rotaris/prompts/orchestrator.md');

    chooseRole(before, 'tester');
    const after = flow(snapshot, pendingFrom(snapshot));
    expect(after.element(byTestId('instr-flow-role'))['value']).toBe('tester');
    // the panel names the role it edits, the role the flow left is gone from the field and the panel, and stage 1 reads
    // the built-in prompt of a role that states nothing
    expect(after.html).toContain('>Role</span><span class="mono">tester</span>');
    expect(after.html).not.toContain('.rotaris/prompts/orchestrator.md');
    expect(after.html).toContain('>Built-in prompt</span>');
    expect(after.html).toContain('Empty: the built-in role prompt stands.');
  });

  it('the edit-scope control reads the layer it names, and the next press writes there', () => {
    const snapshot = snapshotWith();
    const before = flow(snapshot, pendingFrom(snapshot));
    expect(before.element(byLabel('Edit scope'))['value']).toBe('workspace');
    expect(before.html).toContain('>Written at</span><span class="mono text-secondary">workspace · /ws/.rotaris/agents.yaml');

    chooseScope(before, 'global');
    const after = flow(snapshot, pendingFrom(snapshot));
    expect(after.element(byLabel('Edit scope'))['value']).toBe('global');
    expect(after.html).toContain('>Written at</span><span class="mono text-secondary">global · /cfg/agents.yaml');

    chooseSource(after, 'builtin');
    expect(after.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'global', systemPrompt: null, systemPromptFile: null }]);
  });

  it('pressing a source writes what it keeps; with nothing named the press is refused and the refusal is what stands', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const before = flow(snapshot, saved);
    // the footer's own button is the same press as "Built in" on the control
    press(before, 'Back to the built-in prompt');
    expect(before.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: null, systemPromptFile: null }]);

    // the round trip: the change the press asked for, applied, is what the flow draws next
    const builtIn = flow(snapshot, applyChange(saved, before.changes[0]!));
    expect(builtIn.html).toContain('>Built-in prompt</span>');
    expect(builtIn.html).toContain('Unsaved change in stage 1');
    expect(builtIn.html).toContain('Empty: the built-in role prompt stands. Typing here sets an inline prompt that wins over the file.');

    // File with no path named anywhere: nothing is asked for, and the reason is what the user reads next
    chooseSource(builtIn, 'file');
    expect(builtIn.changes).toEqual([]);
    expect(builtIn.element(byLabel('Prompt source'))['value']).toBe('builtin');
    const refused = flow(snapshot, applyChange(saved, before.changes[0]!));
    expect(refused.html).toContain('data-testid="instr-flow-refusal"');
    expect(refused.html).toContain('A prompt file needs a path: type one, or choose another source.');

    // a press that does write clears the refusal it stood beside
    chooseSource(refused, 'builtin');
    expect(refused.changes).toHaveLength(1);
    expect(flow(snapshot, applyChange(saved, refused.changes[0]!)).html).not.toContain('data-testid="instr-flow-refusal"');
  });

  it('typing sets the inline prompt and emptying the field removes the key, and the stage says which of the two it is', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const typed = flow(snapshot, saved);
    typePrompt(typed, 'Reworded by the user');
    typeFile(typed, '.rotaris/prompts/orchestrator.draft.md');
    expect(typed.changes).toEqual([
      { kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: 'Reworded by the user' },
      { kind: 'role', role: 'orchestrator', scope: 'workspace', systemPromptFile: '.rotaris/prompts/orchestrator.draft.md' },
    ]);

    const editedState = typed.changes.reduce(applyChange, saved);
    const edited = flow(snapshot, editedState);
    expect(edited.html).toContain('Reworded by the user');
    expect(edited.html).toContain('Unsaved change in stage 1');
    expect(edited.html).toContain('Inline wins over the prompt file: the file named below is not read while this text stands.');
    expect(edited.html).toContain('>Replaces</span><span class="mono text-secondary">.rotaris/prompts/orchestrator.draft.md</span>');

    typePrompt(edited, '');
    expect(edited.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: null }]);
    const emptied = flow(snapshot, applyChange(editedState, edited.changes[0]!));
    expect(emptied.html).toContain('An empty inline prompt is not stored, so the file named below is read.');
    expect(emptied.html).toContain('instr-flow__chain-winner">File</span>');
    expect(emptied.html).toContain('>Replaces</span><span class="mono text-secondary">—</span>');
  });
});

/**
 * DISCARD, played through rather than assumed. What the page's own Discard does is put the saved half back whole
 * (`pending: current.saved`, apps/desktop/src/renderer/main.tsx), so a discard leaves the fields this slice writes read
 * from the file again and sends nothing. Every edit below is made by pressing the flow's own controls.
 */
describe('PD-CONFIG-017 clause 3 - Discard plays the role prompt back to the file it was read from (REQ-CONFIG-285)', () => {
  it('an inline text, a file path and a variant row survive as a pending edit, and Discard takes all three back', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const first = flow(snapshot, saved);
    typePrompt(first, 'Reworded by the user');
    typeFile(first, '.rotaris/prompts/orchestrator.draft.md');
    typeFamily(first, 'zeta');

    // the next draw reads the cells the typing wrote, and the family row is added there: the map is written WHOLE
    const typed = first.changes.reduce(applyChange, saved);
    const drafted = flow(snapshot, typed);
    press(drafted, 'Add variant');
    expect(drafted.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'workspace', modelFamilyVariants: { claude: 'c.md', zeta: '' } }]);

    const pending = drafted.changes.reduce(applyChange, typed);
    expect(isDirty(saved, pending)).toBe(true);
    expect(savePayload(saved, pending).roles).toEqual({ orchestrator: { workspace: {
      systemPrompt: 'Reworded by the user',
      systemPromptFile: '.rotaris/prompts/orchestrator.draft.md',
      modelFamilyVariants: { claude: 'c.md', zeta: '' },
    } } });

    const edited = flow(snapshot, pending);
    expect(edited.html).toContain('Unsaved change in stage 1');
    expect(edited.html).toContain('Reworded by the user');
    expect(edited.html).toContain('zeta');
    // …and a row removed again, so the variants editor's other press is played too
    press(edited, 'Remove zeta');
    expect(edited.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'workspace', modelFamilyVariants: { claude: 'c.md' } }]);

    // Discard: the saved half is put back whole, so nothing is sent and the flow reads the file again
    const discarded = saved;
    expect(isDirty(saved, discarded)).toBe(false);
    expect(savePayload(saved, discarded).roles).toBeUndefined();
    const clean = flow(snapshot, discarded);
    expect(clean.html).toContain('Stage 1 matches the file');
    expect(clean.html).not.toContain('Reworded by the user');
    expect(clean.html).not.toContain('orchestrator.draft.md');
    expect(clean.html).not.toContain('zeta');
    expect(clean.html).toContain('Split every request into checkable slices.');
    expect(clean.html).toContain('c.md');
  });
});

/**
 * THE PAGE'S OWN CLAIM, held against the runtime's rule: the run host reads the inline `system_prompt` if it is
 * non-empty, else the `system_prompt_file`, else the built-in role prompt (REQ-CONFIG-100,
 * apps/desktop/src/run-host/configuration.ts). The chain is drawn in the ORDER THE RUNTIME APPLIES, so its LAST
 * non-empty entry is the one that wins - which is what the sentence beside it has to say, in every state the editor
 * can be in.
 */
describe('PD-CONFIG-017 - the flow claims the precedence the run host applies (REQ-CONFIG-100)', () => {
  it('the chain is the resolver\'s order and names its last non-empty entry as the winner', () => {
    const html = draw();
    const chain = /<div class="instr-flow__chain">[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
    expect(PROMPT_SOURCES.map((option) => option.label)).toEqual(['Built in', 'File', 'Inline']);
    for (const label of ['Built in', 'File', 'Inline']) expect(chain).toContain(label);
    expect(chain).toContain('· in this order; the last non-empty one wins');
    expect(chain).not.toContain('the first non-empty one wins');
    // the stage-1 hint states the same order, and the resolver answers it: both keys standing, the inline prompt wins
    expect(html).toContain('an inline prompt, else the prompt file it names, else the built-in role’s prompt.');
    expect(promptSourceOf({ systemPrompt: 'text', systemPromptFile: 'a.md' })).toBe('inline');
  });

  it('each state of the editor says what the resolver does with it', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    // both keys stated: the inline prompt stands, the file is not read, and the panel names the file it replaces
    const inline = flow(snapshot, saved);
    expect(inline.html).toContain('Inline wins over the prompt file: the file named below is not read while this text stands.');
    expect(inline.html).toContain('>Replaces</span><span class="mono text-secondary">.rotaris/prompts/orchestrator.md</span>');
    // no inline prompt, a file stated: the file is what stands
    const fileStands = flow(snapshot, applyChange(saved, inlineTextChange('orchestrator', 'workspace', '')));
    expect(fileStands.html).toContain('>Prompt file</span>');
    expect(fileStands.html).toContain('An empty inline prompt is not stored, so the file named below is read.');
    expect(fileStands.html).toContain('instr-flow__chain-winner">File</span>');
    // neither stated: the built-in role prompt stands
    const builtIn = flow(snapshotWith({ roles: [role({ role: 'tester' })] }), null);
    expect(builtIn.html).toContain('>Built-in prompt</span>');
    expect(builtIn.html).toContain('Empty: the built-in role prompt stands. Typing here sets an inline prompt that wins over the file.');
    expect(builtIn.html).toContain('instr-flow__chain-winner">Built in</span>');
  });
});
