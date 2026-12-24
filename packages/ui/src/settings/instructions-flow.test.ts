import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as React from 'react';
import { DICTATION_CONFIG_DEFAULT, type ConfigSnapshot, type PlaybookCatalogue, type RoleView, type SkillRow } from '@rotaris/contracts';
import { applyChange, isDirty, pendingFrom, savePayload, type PendingChange, type PendingSettings } from './config-state.js';
import { InstructionsFlow, type InstructionsFlowProps } from './InstructionsFlow.js';
import {
  FILE_NEEDS_PATH_REASON, INLINE_EMPTY_REASON, PROMPT_SOURCES,
  inlineTextChange, promptSourceOf, promptValuesOf, sourcePressPlan, takenBack, variantsChange,
} from './instructions-flow.js';
import { findSettings } from './pages.js';

/**
 * PD-CONFIG-017 revision 2 (with PD-CONFIG-011 revision 2 §3 and PD-CONFIG-012 revision 4 §1): Settings › Instructions
 * answers first. A strip names, for the persona it selects, the parts the engine assembles in their order, each with what
 * the settings select for it and a jump to its section; the sections follow as Instruction files, Skills, Role prompt and
 * Playbook. The role prompt keeps its editor: the inline prompt winning over the file (REQ-CONFIG-100 with the run host's
 * rule), an EMPTY inline prompt refused rather than stored, a prompt-file path written as a VALUE.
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
    role({ role: 'release-captain' }),
    role({ role: 'intent-classifier' }),
  ],
  runtime, rawRuntime: { workspace: null, global: null },
  circuitBreakerEnabled: true, circuitBreakerReview: { review_mode: 'on_signal', review_interval_tool_calls: 20, review_interval_messages: 20, max_redirects: 5, escalation: 'warn', model: 'small_model' },
  advisor: { enabled: true, max_uses: 3 }, compressorThresholdPercentage: 60,
  display: { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 },
  skills: { enabled: true, overrides: {}, invocation_overrides: {} }, instructionsPolicy: { overrides: {} }, dictation: DICTATION_CONFIG_DEFAULT,
  injectAgentsMd: true, worktreeStorageSubpath: 'worktrees', delegationStrategy: 'orchestrator', referential: [], warnings: [],
  instructions: [
    { id: 'workspace:AGENTS.md', name: 'AGENTS.md', path: '/ws/AGENTS.md', source: 'workspace', enabled: true },
    { id: 'workspace:AGENTS.override.md', name: 'AGENTS.override.md', path: '/ws/AGENTS.override.md', source: 'workspace', enabled: true },
    { id: 'global:AGENTS.md', name: 'AGENTS.md', path: '/cfg/AGENTS.md', source: 'global', enabled: true },
  ],
  files: { workspace: '/ws/.rotaris/agents.yaml', global: '/cfg/agents.yaml' },
  ...over,
});

const skill = (name: string, over: Partial<SkillRow> = {}): SkillRow => ({
  name, declaredName: name, description: `The ${name} skill.`, path: `/ws/.agents/skills/${name}/SKILL.md`, directory: `/ws/.agents/skills/${name}`,
  scope: 'project', triggers: [], shadowed: [], loadMode: 'name-only', invocationMode: 'default', forcedThisSession: false, userInvocable: true, ...over,
});
const skillsProps = (over: Partial<NonNullable<InstructionsFlowProps['skills']>> = {}): NonNullable<InstructionsFlowProps['skills']> => ({
  state: { enabled: true, skills: [skill('db-migration'), skill('release-notes'), skill('lint', { loadMode: 'on' })], skipped: [] },
  listNote: null,
  onLoadMode: () => undefined, onInvocationMode: () => undefined, onEnabled: () => undefined,
  onRescan: async () => ({ ok: true as const, count: 3, skipped: 0 }), onLoadFile: async () => ({ ok: true as const, cancelled: true }),
  ...over,
});

/**
 * A PRESS, not only a draw. The repo mounts no DOM under a test environment, so this file uses the two seams
 * `web-search-card.test.ts` opened for the same problem: the JSX runtime records every element a draw builds, so a
 * control is found by its own attribute and its own handler called, and `useState` becomes a cell store that SURVIVES
 * across draws, so the state a press wrote is what the next draw reads.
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

interface Drawn {
  readonly html: string;
  readonly changes: readonly PendingChange[];
  readonly element: (predicate: (props: Record<string, unknown>) => boolean) => Record<string, unknown>;
}

function flow(snapshot: ConfigSnapshot, settings: PendingSettings | null, over: Partial<InstructionsFlowProps> = {}): Drawn {
  harness.elements.length = 0;
  harness.cursor = 0;
  const changes: PendingChange[] = [];
  const html = renderToStaticMarkup(createElement(InstructionsFlow, {
    snapshot, workspace: '/ws', settings, onChange: (change: PendingChange) => { changes.push(change); },
    skills: skillsProps(), playbooks: null, playbooksError: null, ...over,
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

const draw = (over: Partial<ConfigSnapshot> = {}, props: Partial<InstructionsFlowProps> = {}): string => {
  const snapshot = snapshotWith(over);
  return flow(snapshot, pendingFrom(snapshot), props).html;
};

const handler = (props: Record<string, unknown>, key: string): (argument: unknown) => void => props[key] as (argument: unknown) => void;
const byTestId = (id: string) => (props: Record<string, unknown>): boolean => props['data-testid'] === id;
const byLabel = (label: string) => (props: Record<string, unknown>): boolean => props['label'] === label;
const byChildren = (words: string) => (props: Record<string, unknown>): boolean => {
  const children = props['children'];
  return (Array.isArray(children) ? children.join('') : children) === words;
};

const choosePersona = (drawn: Drawn, persona: string) => handler(drawn.element(byTestId('instr-flow-role')), 'onChange')({ target: { value: persona } });
const chooseScope = (drawn: Drawn, scope: 'workspace' | 'global') => handler(drawn.element(byLabel('Edit scope')), 'onChange')(scope);
const chooseSource = (drawn: Drawn, source: string) => handler(drawn.element(byLabel('Prompt source')), 'onChange')(source);
const typePrompt = (drawn: Drawn, text: string) => handler(drawn.element(byTestId('instr-flow-prompt')), 'onChange')({ target: { value: text } });
const typeFile = (drawn: Drawn, path: string) => handler(drawn.element(byTestId('instr-flow-file')), 'onChange')({ target: { value: path } });
const typeFamily = (drawn: Drawn, family: string) => handler(drawn.element((props) => props['aria-label'] === 'New variant family'), 'onChange')({ target: { value: family } });
const press = (drawn: Drawn, words: string) => handler(drawn.element(byChildren(words)), 'onClick')(undefined);

/** The strip's five parts as drawn: each part's name and the value beside it. */
function stripOf(html: string): readonly (readonly [string, string])[] {
  const list = /<ol[^>]*aria-label="What an agent is told, in order"[^>]*>([\s\S]*?)<\/ol>/.exec(html)?.[1] ?? '';
  return [...list.matchAll(/<li[^>]*data-part="[^"]+"[^>]*>([\s\S]*?)<\/li>/g)].map((m) => {
    const name = /data-jump="[^"]+"[^>]*>([^<]*)</.exec(m[1]!)?.[1] ?? /instr-strip__fixed">([^<]*)</.exec(m[1]!)?.[1] ?? '';
    const value = /instr-strip__value[^>]*>([\s\S]*?)<\/span>/.exec(m[1]!)?.[1]?.replace(/<[^>]+>/g, '') ?? '';
    return [name.replace(/&#x27;/g, '\''), value.replace(/&#x27;/g, '\'')] as const;
  });
}

describe('PD-CONFIG-017 r2 §1 - the strip answers first', () => {
  it('the strip order', () => {
    const html = draw();
    expect(stripOf(html)).toEqual([
      ['Role prompt', 'your text'],
      ['Playbook', 'picked per task'],
      ['Instruction files', '2 selected'],
      ['Skills', '2 listed by name, 1 given in full'],
      ['Note about Rotaris\'s own folders', 'always'],
    ]);
    // the sections follow as Instruction files, Skills, Role prompt, Playbook
    const at = ['order', 'context', 'skills', 'role', 'playbook'].map((stage) => html.indexOf(`data-stage="${stage}"`));
    for (const position of at) expect(position).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < at.length; i += 1) expect(at[i]!).toBeGreaterThan(at[i - 1]!);
    // each jump names the section heading it focuses, and each heading takes focus
    for (const id of ['instr-role', 'playbooks', 'instr-files', 'instr-skills']) {
      expect(html).toContain(`data-jump="${id}"`);
      expect(html).toMatch(new RegExp(`<h2[^>]*id="${id}"[^>]*tabindex="-1"`));
    }
    expect(html).toContain('Then, when a run has them: the session goal, MCP tools and the run override.');
    // the persona select names personas by display name and opens on the default persona
    const select = flow(snapshotWith(), null).element(byTestId('instr-flow-role'));
    expect(select['value']).toBe('orchestrator');
    expect(select['aria-label']).toBe('Persona whose instructions are shown');
    expect((select['options'] as { label: string }[]).map((o) => o.label)).toEqual(['Orchestrator', 'Tester', 'release-captain', 'Intent Classifier']);
    // the REQ and PD identifiers and the six-stage chain are gone from the page
    expect(html).not.toMatch(/\b(REQ|PD)-[A-Z]+-\d+/);
    expect(html).not.toContain('instr-flow__chain');
    expect(html).not.toContain('Persona memory');
  });

  it('a jump focuses its section heading', () => {
    const focused: string[] = [];
    const heading = (id: string) => ({ focus: () => { focused.push(id); }, scrollIntoView: () => undefined });
    const drawn = flow(snapshotWith(), null);
    const jump = drawn.element((props) => props['data-jump'] === 'instr-files');
    handler(jump, 'onClick')({ currentTarget: { ownerDocument: { getElementById: heading } } });
    expect(focused).toEqual(['instr-files']);
  });

  it('the playbook value for a custom persona is "none for this persona"', () => {
    const snapshot = snapshotWith();
    const before = flow(snapshot, pendingFrom(snapshot));
    choosePersona(before, 'release-captain');
    const after = flow(snapshot, pendingFrom(snapshot));
    expect(stripOf(after.html).slice(0, 2)).toEqual([['Role prompt', 'none'], ['Playbook', 'none for this persona']]);
    // a custom persona has no built-in prompt, and the explanation says what an unreadable file then leaves
    expect(after.html).toContain('If the file cannot be read, this persona gets no prompt.');
    expect(after.html).not.toContain('If the file cannot be read, the built-in prompt is used.');
  });

  it('the then-line for a non-entry persona', () => {
    const snapshot = snapshotWith();
    const before = flow(snapshot, pendingFrom(snapshot));
    choosePersona(before, 'tester');
    const after = flow(snapshot, pendingFrom(snapshot));
    expect(after.html).toContain('Then MCP tools, when the persona is given any.');
    expect(after.html).not.toContain('the session goal');
    expect(stripOf(after.html)[0]).toEqual(['Role prompt', 'built in']);
  });

  it('the role prompt names the saved source and marks an edit unsaved, never guessing the result', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const pending = applyChange(saved, { kind: 'role', role: 'orchestrator', scope: 'global', systemPrompt: null, systemPromptFile: null });
    expect(stripOf(flow(snapshot, pending).html)[0]).toEqual(['Role prompt', 'your text · unsaved']);
    const fileOnly = snapshotWith({ roles: [role({ role: 'orchestrator', systemPromptFile: '.rotaris/prompts/o.md' })] });
    expect(stripOf(flow(fileOnly, pendingFrom(fileOnly)).html)[0]).toEqual(['Role prompt', 'file .rotaris/prompts/o.md']);
  });

  it('the skill part counts from the pending values, and says when skills are off', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const always = applyChange(saved, { kind: 'skillLoad', name: 'db-migration', value: 'on' });
    expect(stripOf(flow(snapshot, always, { skills: skillsProps({ pending: always.skills }) }).html)[3]).toEqual(['Skills', '1 listed by name, 2 given in full']);
    const manual = applyChange(saved, { kind: 'skillInvocation', name: 'db-migration', value: 'manual-only' });
    expect(stripOf(flow(snapshot, manual, { skills: skillsProps({ pending: manual.skills }) }).html)[3]).toEqual(['Skills', '1 listed by name, 1 given in full']);
    const off = applyChange(saved, { kind: 'skillsEnabled', value: false });
    expect(stripOf(flow(snapshot, off, { skills: skillsProps({ pending: off.skills }) }).html)[3]).toEqual(['Skills', 'switched off']);
    const hidden = { enabled: true, overrides: { 'db-migration': 'off', 'release-notes': 'user-invocable-only', lint: 'off' } as const, invocationOverrides: {} };
    expect(stripOf(flow(snapshot, saved, { skills: skillsProps({ pending: hidden }) }).html)[3]).toEqual(['Skills', 'none given']);
    // a session force is not a policy, so it moves nothing here
    const forced = skillsProps({ state: { enabled: true, skills: [skill('db-migration', { forcedThisSession: true })], skipped: [] } });
    expect(stripOf(flow(snapshot, saved, { skills: forced }).html)[3]).toEqual(['Skills', '1 listed by name']);
  });

  it('instruction files say when they are off for the workspace', () => {
    expect(stripOf(draw({ injectAgentsMd: false }))[2]).toEqual(['Instruction files', 'none, instruction files are off']);
    expect(stripOf(draw({ instructions: [] }))[2]).toEqual(['Instruction files', 'none selected']);
  });
});

describe('PD-CONFIG-017 r2 §1 - each instruction file states what the settings make of it', () => {
  const rowOf = (html: string, id: string): string =>
    [...html.matchAll(/<tr[^>]*data-testid="inventory-row"[^>]*>[\s\S]*?<\/tr>/g)].map((m) => m[0]).find((row) => row.includes(`data-id="${id}"`)) ?? '';
  const outcome = (row: string): string => (/data-by-settings[^>]*>([\s\S]*?)<\/td>/.exec(row)?.[1] ?? '').replace(/<[^>]+>/g, '');

  it('Used, Off and Replaced by, from the one rule the run reads', () => {
    const html = draw({ instructionsPolicy: { overrides: { 'global:AGENTS.md': 'off' } } });
    expect(html).toContain('<th>Name</th><th>Source</th><th>Path</th><th>By settings</th><th class="settings__col-toggle">Enabled</th>');
    expect(outcome(rowOf(html, 'workspace:AGENTS.md'))).toBe('Replaced by AGENTS.override.md');
    expect(outcome(rowOf(html, 'workspace:AGENTS.override.md'))).toBe('Used');
    expect(outcome(rowOf(html, 'global:AGENTS.md'))).toBe('Off');
    expect(html).toContain('<span class="mono">1</span> used · <span class="mono">1</span> replaced · <span class="mono">1</span> off');
  });

  it('By settings marks a pending switch unsaved even when instruction files are off', () => {
    const snapshot = snapshotWith({ injectAgentsMd: false });
    const pending = applyChange(pendingFrom(snapshot), { kind: 'instructionToggle', id: 'global:AGENTS.md', value: 'off' });
    const html = flow(snapshot, pending, { pending: pending.instructions.overrides }).html;
    expect(outcome(rowOf(html, 'global:AGENTS.md'))).toBe('Not used · unsaved');
    expect(outcome(rowOf(html, 'workspace:AGENTS.md'))).toBe('Not used');
    expect(html).toContain('data-testid="instructions-master-off"');
    expect(html).toContain('<span class="mono">0</span> used · instruction files are off');
  });

  it('a fatal snapshot shows the Fatal card and Not used', () => {
    const fatal = snapshotWith({ loadOk: false, fatal: '/cfg/agents.yaml at runtime.max_depth: must be a number.', roles: [] });
    const html = flow(fatal, pendingFrom(fatal)).html;
    expect(html.match(/Configuration could not be loaded/g)).toHaveLength(1);
    expect(html.indexOf('Configuration could not be loaded')).toBeLessThan(html.indexOf('data-stage="context"'));
    for (const file of fatal.instructions) expect(outcome(rowOf(html, file.id))).toBe('Not used');
    expect(html).toContain('<span class="mono">0</span> used · the configuration did not load');
    // the Skills part draws no switch and no action on a configuration that did not load (OQ-279), and reports nothing twice
    expect(html).not.toContain('data-testid="skills-enabled"');
    expect(html).not.toContain('data-testid="skills-rescan"');
    // no role was read, so no editor is drawn and no role is claimed to be missing
    expect(html).not.toContain('data-testid="instr-flow-prompt"');
    expect(html).not.toContain('No role is configured');
  });
});

describe('PD-CONFIG-017 r2 - Intent Classifier is told only its own fixed prompt', () => {
  it('intent-classifier hides the editor', () => {
    const snapshot = snapshotWith();
    const before = flow(snapshot, pendingFrom(snapshot));
    choosePersona(before, 'intent-classifier');
    const after = flow(snapshot, pendingFrom(snapshot));
    expect(after.html).toContain('Intent Classifier sorts each task before a run starts. It is told only Rotaris&#x27;s own fixed classification prompt; none of the parts on this page reach it.');
    expect(after.html).not.toContain('aria-label="What an agent is told, in order"');
    expect(after.html).not.toContain('Then MCP tools');
    expect(after.html).toContain('This persona&#x27;s prompt is fixed: Rotaris classifies tasks with its own instructions, so no text or file set here is read.');
    expect(after.html).not.toContain('data-testid="instr-flow-prompt"');
    expect(after.html).not.toContain('data-testid="instr-flow-file"');
    expect(after.html).not.toContain('aria-label="Edit scope"');
  });
});

describe('PD-CONFIG-011 r2 §3 - the playbook catalogue stands on Instructions', () => {
  const catalogue = {
    ROUTE: { routed: 'Inside the standard flow.', not_routed: 'Outside it.', entry: 'The request itself.' },
    AUTONOMY: { confirm: 'Confirm first.', proceed: 'Proceed.' },
  } as unknown as PlaybookCatalogue;

  it('the catalogue renders closed and names its slot count', () => {
    const html = draw({}, { playbooks: catalogue });
    expect(html).toMatch(/<h2[^>]*id="playbooks"/);
    expect(html).toContain('2 slots · one variant each, picked per task');
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(html).not.toMatch(/<details[^>]*open/);
    expect(html).toContain('aria-label="Slot ROUTE"');
    expect(html).toContain('3 variants');
    expect(html).toContain('Rotaris picks one variant per slot from the persona, the task type and the model tier. A file in the playbooks folder can reword a variant.');
    expect(findSettings('Playbook catalogue')[0]).toEqual({ label: 'Playbook catalogue', page: 'instructions', target: '#playbooks' });
  });

  it('a refused read says why, and only an unanswered one says it is reading', () => {
    expect(draw({}, { playbooks: null, playbooksError: 'EIO' })).toContain('The catalogue could not be read: EIO.');
    const reading = draw({}, { playbooks: null, playbooksError: null });
    expect(reading).toContain('Reading the catalogue…');
    expect(reading).not.toContain('could not be read');
  });
});

describe('PD-CONFIG-017 - the role prompt keeps its editor', () => {
  it('an inline prompt wins over the file, which wins over the built-in role prompt', () => {
    expect(promptSourceOf({ systemPrompt: 'text', systemPromptFile: 'a.md' })).toBe('inline');
    expect(promptSourceOf({ systemPrompt: null, systemPromptFile: 'a.md' })).toBe('file');
    expect(promptSourceOf({ systemPrompt: null, systemPromptFile: null })).toBe('builtin');
    expect(promptSourceOf({ systemPrompt: '   ', systemPromptFile: 'a.md' })).toBe('file');
    expect(PROMPT_SOURCES.map((option) => option.label)).toEqual(['Built in', 'File', 'Inline']);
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
    expect(inline.reason).toBe(INLINE_EMPTY_REASON());
    const file = sourcePressPlan('orchestrator', 'workspace', empty, 'file');
    expect(file.ok).toBe(false);
    expect(file.reason).toBe(FILE_NEEDS_PATH_REASON());
    expect(sourcePressPlan('orchestrator', 'workspace', { systemPrompt: 'x', systemPromptFile: 'a.md', modelFamilyVariants: null, edited: false }, 'builtin').change)
      .toEqual({ kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: null, systemPromptFile: null });
  });

  it('an edited map travels whole; an emptied one removes the key where no lower layer states one', () => {
    expect(variantsChange('orchestrator', 'workspace', [{ family: 'claude', variant: 'c.md' }], false))
      .toEqual({ kind: 'role', role: 'orchestrator', scope: 'workspace', modelFamilyVariants: { claude: 'c.md' } });
    expect(variantsChange('orchestrator', 'workspace', [{ family: '  ', variant: 'x' }], false).modelFamilyVariants).toBeNull();
    expect(variantsChange('orchestrator', 'workspace', [], true).modelFamilyVariants).toEqual({});
  });

  it('a variant added and removed again leaves the form clean and Save writes nothing for it', () => {
    const saved = pendingFrom(snapshotWith());
    const none = { systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null };
    const added = applyChange(saved, takenBack(variantsChange('tester', 'workspace', [{ family: 'claude', variant: '' }], false), none));
    expect(isDirty(saved, added)).toBe(true);
    const removed = applyChange(added, takenBack(variantsChange('tester', 'workspace', [], false), none));
    expect(isDirty(saved, removed)).toBe(false);
    expect(savePayload(saved, removed).roles).toBeUndefined();
    // Where a file states a map, clearing it is an edit, and putting it back is none.
    const stated = { ...none, modelFamilyVariants: { claude: 'c.md' } };
    const cleared = applyChange(saved, takenBack(variantsChange('tester', 'workspace', [], true), stated));
    expect(isDirty(saved, cleared)).toBe(true);
    const back = applyChange(cleared, takenBack(variantsChange('tester', 'workspace', [{ family: 'claude', variant: 'c.md' }], true), stated));
    expect(isDirty(saved, back)).toBe(false);
  });

  it('the variant rows ask what the files state, not what is pending', () => {
    const source = readFileSync(fileURLToPath(new URL('./InstructionsFlow.tsx', import.meta.url)), 'utf8');
    expect(source).toContain('variantsChange(role.role, scope, rows, role.modelFamilyVariants !== null)');
  });

  it('the head names the persona and its source, and the facts line says where Save writes and what the text replaces', () => {
    const html = draw();
    expect(html).toMatch(/Orchestrator <span class="mono">orchestrator<\/span> · your text/);
    expect(html).toContain('Your text wins over a file; a file wins over the built-in prompt. If the file cannot be read, the built-in prompt is used. Changes reach agents started after Save.');
    expect(html).toContain('/ws/.rotaris/agents.yaml');
    expect(html).toContain('Your text replaces the file');
    expect((html.match(/aria-label="Prompt source"/g) ?? []).length).toBe(1);
    expect(html).toContain('data-testid="instr-flow-variants-note"');
  });

  it('the edit-scope control reads the layer it names, and the next press writes there', () => {
    const snapshot = snapshotWith();
    const before = flow(snapshot, pendingFrom(snapshot));
    expect(before.element(byLabel('Edit scope'))['value']).toBe('workspace');
    chooseScope(before, 'global');
    const after = flow(snapshot, pendingFrom(snapshot));
    expect(after.element(byLabel('Edit scope'))['value']).toBe('global');
    expect(after.html).toContain('/cfg/agents.yaml');
    expect(after.html).not.toContain('/ws/.rotaris/agents.yaml');
    chooseSource(after, 'builtin');
    expect(after.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'global', systemPrompt: null, systemPromptFile: null }]);
  });

  it('pressing a source writes what it keeps; with nothing named the press is refused and the refusal is what stands', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const before = flow(snapshot, saved);
    chooseSource(before, 'builtin');
    expect(before.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: null, systemPromptFile: null }]);
    const builtIn = flow(snapshot, applyChange(saved, before.changes[0]!));
    expect(builtIn.html).toContain('Replaces nothing');
    expect(stripOf(builtIn.html)[0]).toEqual(['Role prompt', 'your text · unsaved']);
    chooseSource(builtIn, 'file');
    expect(builtIn.changes).toEqual([]);
    const refused = flow(snapshot, applyChange(saved, before.changes[0]!));
    expect(refused.html).toContain('data-testid="instr-flow-refusal"');
    expect(refused.html).toContain('A prompt file needs a path: type one, or choose another source.');
    chooseSource(refused, 'builtin');
    expect(refused.changes).toHaveLength(1);
    expect(flow(snapshot, applyChange(saved, refused.changes[0]!)).html).not.toContain('data-testid="instr-flow-refusal"');
  });

  it('typing sets the inline prompt and emptying the field removes the key, and the facts line follows', () => {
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
    expect(edited.html).toContain('Your text replaces the file');
    typePrompt(edited, '');
    expect(edited.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'workspace', systemPrompt: null }]);
    const emptied = flow(snapshot, applyChange(editedState, edited.changes[0]!));
    expect(emptied.html).toContain('The file replaces the built-in prompt');
  });

  it('an inline text, a file path and a variant row survive as a pending edit, and Discard takes all three back (REQ-CONFIG-285)', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const first = flow(snapshot, saved);
    typePrompt(first, 'Reworded by the user');
    typeFile(first, '.rotaris/prompts/orchestrator.draft.md');
    typeFamily(first, 'zeta');
    const typed = first.changes.reduce(applyChange, saved);
    const drafted = flow(snapshot, typed);
    press(drafted, 'Add variant');
    expect(drafted.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'workspace', modelFamilyVariants: { claude: 'c.md', zeta: '' } }]);
    const pending = drafted.changes.reduce(applyChange, typed);
    expect(isDirty(saved, pending)).toBe(true);
    const edited = flow(snapshot, pending);
    expect(stripOf(edited.html)[0]).toEqual(['Role prompt', 'your text · unsaved']);
    press(edited, 'Remove zeta');
    // The rows stand as the file states them again: that edit is taken back, and the two others stay pending.
    expect(edited.changes).toEqual([{ kind: 'role', role: 'orchestrator', scope: 'workspace', takeBack: ['modelFamilyVariants'] }]);
    const left = edited.changes.reduce(applyChange, pending).roles['orchestrator']?.workspace;
    expect(left).toEqual({ systemPrompt: 'Reworded by the user', systemPromptFile: '.rotaris/prompts/orchestrator.draft.md' });
    const clean = flow(snapshot, saved);
    expect(isDirty(saved, saved)).toBe(false);
    expect(stripOf(clean.html)[0]).toEqual(['Role prompt', 'your text']);
    expect(clean.html).not.toContain('Reworded by the user');
    expect(clean.html).not.toContain('zeta');
    expect(clean.html).toContain('Split every request into checkable slices.');
  });
});

/** The independent review of the built page (built-instructions-1, 2026-12-23), findings 1 to 5 and minors 1 to 3. */
describe('PD-CONFIG-017 r2 - the built page after review', () => {
  const buttonOf = (html: string, id: string): string => {
    const at = html.indexOf(`data-testid="${id}"`);
    return html.slice(html.lastIndexOf('<button', at), html.indexOf('</button>', at));
  };

  it('Rescan skills and Load skill file… carry their words beside their icons, and say the busy word (finding 1)', async () => {
    let answer: (value: { ok: true; count: number; skipped: number }) => void = () => undefined;
    const skills = skillsProps({ onRescan: () => new Promise((resolve) => { answer = resolve; }) });
    const first = flow(snapshotWith(), null, { skills });
    for (const [id, icon, words] of [['skills-rescan', 'ph-arrow-clockwise', 'Rescan skills'], ['skills-load-file', 'ph-file-plus', 'Load skill file…']] as const) {
      const button = buttonOf(first.html, id);
      expect(button).not.toContain('settings__glyph');
      expect(button).toContain(`<i class="ph ${icon}" aria-hidden="true"></i>${words}`);
    }
    handler(first.element(byTestId('skills-rescan')), 'onClick')(undefined);
    const busy = flow(snapshotWith(), null, { skills });
    expect(buttonOf(busy.html, 'skills-rescan')).toContain('<i class="ph ph-arrow-clockwise" aria-hidden="true"></i>Rescanning…');
    answer({ ok: true, count: 3, skipped: 0 });
    await Promise.resolve();
  });

  it('a page still reading, refused, or with no workspace says that and nothing else (finding 2)', () => {
    const only = (html: string, words: string) => {
      expect(html).toContain(words);
      for (const gone of ['No role is configured', 'No instruction files', 'data-stage="skills"', 'data-stage="playbook"', 'data-stage="context"', 'instr-strip']) expect(html).not.toContain(gone);
    };
    only(flow(null as unknown as ConfigSnapshot, null, { loading: true }).html, 'Reading the configuration…');
    only(flow(null as unknown as ConfigSnapshot, null, { loading: false, error: 'The workspace service is not running' }).html, 'The workspace service is not running');
    only(flow(null as unknown as ConfigSnapshot, null, { workspace: null, error: 'Open a workspace before reading its configuration' }).html, 'Open a workspace first.');
  });

  it('the default persona is taken once the configuration arrives, unless the person chose one (finding 2)', () => {
    flow(null as unknown as ConfigSnapshot, null, { loading: true });
    const arrived = snapshotWith({ defaultPersona: 'tester' });
    const opened = flow(arrived, pendingFrom(arrived));
    expect(opened.element(byTestId('instr-flow-role'))['value']).toBe('tester');
    choosePersona(opened, 'release-captain');
    const other = snapshotWith({ defaultPersona: 'orchestrator' });
    expect(flow(other, pendingFrom(other)).element(byTestId('instr-flow-role'))['value']).toBe('release-captain');
  });

  it('the file switches are held while the configuration did not load (finding 2)', () => {
    const fatal = snapshotWith({ loadOk: false, fatal: '/cfg/agents.yaml at runtime.max_depth: must be a number.', roles: [] });
    const drawn = flow(fatal, pendingFrom(fatal), { onToggle: () => undefined });
    expect(drawn.element(byTestId('instruction-toggle'))['disabled']).toBe(true);
    const loaded = snapshotWith();
    expect(flow(loaded, pendingFrom(loaded), { onToggle: () => undefined }).element(byTestId('instruction-toggle'))['disabled']).toBe(false);
  });

  it('an edit taken back leaves no trace, and pressing the active source does nothing (finding 3)', () => {
    const snapshot = snapshotWith();
    const saved = pendingFrom(snapshot);
    const opened = flow(snapshot, saved);
    choosePersona(opened, 'tester');
    const tester = flow(snapshot, saved);
    typePrompt(tester, 'x');
    typeFile(tester, 'a.md');
    const typed = tester.changes.reduce(applyChange, saved);
    expect(isDirty(saved, typed)).toBe(true);
    const back = flow(snapshot, typed);
    typePrompt(back, '');
    typeFile(back, '');
    const cleared = back.changes.reduce(applyChange, typed);
    expect(isDirty(saved, cleared)).toBe(false);
    expect(savePayload(saved, cleared).roles).toBeUndefined();
    expect(stripOf(flow(snapshot, cleared).html)[0]).toEqual(['Role prompt', 'built in']);
    // Built in is the tester's active source: a press on it leaves the form as it was.
    const again = flow(snapshot, saved);
    chooseSource(again, 'builtin');
    const pressed = again.changes.reduce(applyChange, saved);
    expect(isDirty(saved, pressed)).toBe(false);
    expect(savePayload(saved, pressed).roles).toBeUndefined();
    // The orchestrator's active source is Inline: pressing it leaves the form as it was too.
    choosePersona(again, 'orchestrator');
    const orchestrator = flow(snapshot, saved);
    chooseSource(orchestrator, 'inline');
    expect(isDirty(saved, orchestrator.changes.reduce(applyChange, saved))).toBe(false);
    expect(orchestrator.html).not.toContain('data-testid="instr-flow-refusal"');
  });

  it('a path keeps its file name and what is cut can be read by keyboard (finding 4)', () => {
    const html = draw();
    expect(html).toMatch(/<td class="mono text-tertiary settings__instruction-path" tabindex="0" title="\/ws\/AGENTS.md"><bdi>\/ws\/AGENTS.md<\/bdi><\/td>/);
    expect(html).toMatch(/<span class="mono text-tertiary settings__skill-path" tabindex="0" title="\/ws\/.agents\/skills\/db-migration\/SKILL.md"/);
  });

  it('the empty text field says what is used, and each playbook slot shows its caret (finding 5)', () => {
    const snapshot = snapshotWith();
    const opened = flow(snapshot, pendingFrom(snapshot));
    expect(opened.element(byTestId('instr-flow-prompt'))['placeholder']).toBeUndefined();
    choosePersona(opened, 'tester');
    expect(flow(snapshot, pendingFrom(snapshot)).element(byTestId('instr-flow-prompt'))['placeholder']).toBe('Empty: the built-in prompt is used.');
    const html = draw({}, { playbooks: { ROUTE: { routed: 'Inside.' } } as unknown as PlaybookCatalogue });
    expect(html).toMatch(/<summary><span class="mono"><i class="ph ph-caret-right" aria-hidden="true"><\/i>ROUTE<\/span>/);
  });

  it('Remove returns focus to the new family field, and a refusal points at the field it needs (minor 3)', () => {
    const snapshot = snapshotWith();
    const focused: string[] = [];
    vi.stubGlobal('document', { getElementById: (id: string) => ({ focus: () => { focused.push(id); } }) });
    const drawn = flow(snapshot, pendingFrom(snapshot));
    expect(drawn.html).toContain('id="instr-flow-new-family"');
    press(drawn, 'Remove claude');
    expect(focused).toEqual(['instr-flow-new-family']);
    choosePersona(drawn, 'tester');
    const tester = flow(snapshot, pendingFrom(snapshot));
    chooseSource(tester, 'file');
    expect(focused).toEqual(['instr-flow-new-family', 'instr-flow-file']);
    const refused = flow(snapshot, pendingFrom(snapshot));
    expect(refused.element(byTestId('instr-flow-file'))['aria-describedby']).toBe('instr-flow-refusal');
    expect(refused.html).toContain('id="instr-flow-refusal"');
    vi.unstubAllGlobals();
  });
});
