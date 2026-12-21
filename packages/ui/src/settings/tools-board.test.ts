import { describe, expect, it } from 'vitest';
import { DICTATION_CONFIG_DEFAULT, DELEGATION_TOOL, PUBLIC_TOOL_NAMES, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import { applyChange, pendingFrom, type PendingChange, type PendingSettings } from './config-state.js';
import {
  DELEGATION_TOOL_NOTE, listChanges, NO_EXECUTOR_NOTE, runPolicyOf, secondsPhrase, takeBackToolChange, toolCardsOf, toolCountsOf,
  toolPressChange, toolShelfOf, TOOL_BOARD_EDIT_SCOPE, unsavedListEdits,
} from './tools-board.js';

/**
 * PD-CONFIG-019 (R-157): the board's data, held to the rules the directive fixes — the shelf is the contract's closed
 * vocabulary with each entry's state read and never composed, the list's cards state what the contract, the snapshot and
 * the MCP listing hold, the four run facts are the RUN's (with `0` an unlimited wait and nothing stored per tool), and
 * the one act writes the persona's list WHOLE whether it came from a keyboard or a pointer.
 */

/** PD-CONFIG-019: the runtime projection, the three read fields (REQ-CONFIG-468/115/126) among it. */
const runtime: ConfigSnapshot['runtime'] = {
  max_depth: 3, max_active_children: 6, child_timeout: 1200, max_iterations: 20, allow_outside_workspace: false, permission_mode: 'ask',
  improvement_collector_enabled: true, improvement_collector_timeout: 60, retrospective_timeout: 120, keep_going: false, run_start_mode: 'auto',
  memory_diagnostics_enabled: false, sandbox_mode: 'off', sandbox_writable_roots: ['/ws'], sandbox_allow_network: false,
  network_egress_policy: 'ask', network_allowed_hosts: ['a.example', 'b.example'], network_denied_hosts: ['c.example'],
  additional_read_only_roots: ['/srv/read'], tool_call_timeout: 30, approval_timeout_seconds: 120,
};

const role = (over: Partial<RoleView> & { readonly role: string }): RoleView => ({
  rawModel: null, modelOrigin: 'default', effectiveModel: 'gpt-4o-mini', inherited: true, builtInDefault: 'medium_model',
  rawThinking: null, thinkingOrigin: 'default', tier: null, tools: [], declaredTools: [], delegatesTo: [], toolRestrictions: {},
  coordinatorOnly: false, readOnly: false, permissionMode: null, systemPrompt: null, systemPromptFile: null, modelFamilyVariants: null,
  permissionModeOrigin: 'default', permissionModeFallback: null, readOnlyOrigin: 'default', canPublishArtifacts: false,
  canPublishArtifactsOrigin: 'default', toolRestrictionsOrigin: 'default', purpose: null, ...over,
});

/** The coding agent's list as a FILE states it, so nothing falls back to the built-in declaration. */
const ROLES: RoleView[] = [
  role({ role: 'coding-agent', tools: ['read_file', 'terminal', 'delegate'], declaredTools: ['read_file', 'terminal', 'delegate'] }),
  role({ role: 'architect', tools: ['read_file', 'write_file'], declaredTools: ['read_file', 'write_file'] }),
];

const snapshotWith = (over: Partial<ConfigSnapshot> = {}): ConfigSnapshot => ({
  workspaceRoot: '/ws', loadOk: true, fatal: null, defaultPersona: 'coding-agent', moneySlider: { stop: 'regular', origin: 'default' }, moneyLevers: null,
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

const pendingWith = (changes: readonly PendingChange[] = []): PendingSettings => changes.reduce(applyChange, pendingFrom(snapshotWith()));

describe('PD-CONFIG-019 clause 3 — the run’s policy, read and never controlled', () => {
  it('states four facts, every one of them named as the run’s — the direction’s own annotation made the rule', () => {
    const facts = runPolicyOf(snapshotWith());
    expect(facts.map((f) => f.id)).toEqual(['approval', 'egress', 'roots', 'limits']);
    for (const fact of facts) expect(fact.label.startsWith('The run’s ')).toBe(true);
    expect(facts.find((f) => f.id === 'approval')!.value).toBe('Ask');
    expect(facts.find((f) => f.id === 'egress')!.value).toBe('Ask · 2 allowed · 1 denied');
    expect(facts.find((f) => f.id === 'roots')!.value).toBe('1 writable · 1 read-only · outside refused');
    expect(facts.find((f) => f.id === 'limits')!.value).toBe('30 s per call · 120 s per question');
  });

  it('REQ-CONFIG-126/REQ-TOOLS-055: a `0` wait reads as no deadline, never as “0 seconds”', () => {
    expect(secondsPhrase(0)).toBe('no deadline');
    expect(secondsPhrase(300)).toBe('300 s');
    const facts = runPolicyOf(snapshotWith({ runtime: { ...runtime, approval_timeout_seconds: 0, tool_call_timeout: 5, additional_read_only_roots: [] } }));
    expect(facts.find((f) => f.id === 'limits')!.value).toBe('5 s per call · no deadline per question');
    expect(facts.find((f) => f.id === 'roots')!.value).toBe('1 writable · 0 read-only · outside refused');
  });

  it('an unrecognised stored stage is drawn as `restricted` — the requirement’s own fallback, not the raw word', () => {
    const facts = runPolicyOf(snapshotWith({ runtime: { ...runtime, permission_mode: 'sudo' } }));
    expect(facts.find((f) => f.id === 'approval')!.value).toBe('Restricted');
  });
});

describe('PD-CONFIG-019 clause 2 — the shelf', () => {
  it('is the contract’s closed vocabulary, sorted, with the count read and never written as a literal', () => {
    const shelf = toolShelfOf(snapshotWith(), pendingWith(), 'coding-agent');
    expect(shelf.publicNames).toBe(PUBLIC_TOOL_NAMES.length);
    expect(shelf.entries.map((e) => e.name)).toEqual([...PUBLIC_TOOL_NAMES].sort((a, b) => a.localeCompare(b)));
  });

  it('each entry’s state is what the persona’s list holds and what the contract registers', () => {
    const shelf = toolShelfOf(snapshotWith(), pendingWith(), 'coding-agent');
    const state = (name: string) => shelf.entries.find((e) => e.name === name)!;
    expect(state('read_file').state).toBe('listed');
    expect(state('read_file').addable).toBe(false);
    expect(state('fetch').state).toBe('addable');
    expect(state('fetch').addable).toBe(true);
    // REQ-TOOLS-004: `git_commit` is declared and no executor is registered for it — the shelf says so and offers no add.
    expect(state('git_commit').state).toBe('no-executor');
    expect(state('git_commit').addable).toBe(false);
    expect(state('git_commit').description).toBe(NO_EXECUTOR_NOTE);
    // PD-CONFIG-016: the delegation tool is the matrix’s case; the shelf states it and offers no add.
    expect(state(DELEGATION_TOOL).state).toBe('delegation');
    expect(state(DELEGATION_TOOL).addable).toBe(false);
    expect(state(DELEGATION_TOOL).descriptionText).toBe(DELEGATION_TOOL_NOTE);
  });

  it('a pending edit moves an entry’s state without touching the contract’s facts', () => {
    const shelf = toolShelfOf(snapshotWith(), pendingWith([{ kind: 'role', role: 'coding-agent', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['read_file', 'terminal', 'delegate', 'fetch'] }]), 'coding-agent');
    expect(shelf.entries.find((e) => e.name === 'fetch')!.state).toBe('listed');
    expect(shelf.entries.find((e) => e.name === 'fetch')!.description).toBe('fetchTool');
  });
});

describe('PD-CONFIG-019 clause 4 — the list’s cards', () => {
  it('one card per name the list holds, in the file’s order, only `delegate` without its removal', () => {
    const cards = toolCardsOf(snapshotWith(), pendingWith(), 'coding-agent', []);
    expect(cards.map((c) => c.name)).toEqual(['read_file', 'terminal', 'delegate']);
    expect(cards.map((c) => c.removable)).toEqual([true, true, false]);
    expect(cards.find((c) => c.name === 'delegate')!.note).toBe(DELEGATION_TOOL_NOTE);
    expect(cards.every((c) => c.added === false)).toBe(true);
  });

  it('REQ-MCP-039: a configured server’s name in the list says so — the run carries it as a server and warns', () => {
    const card = toolCardsOf(snapshotWith(), pendingWith(), 'coding-agent', ['code_intelligence']).find((c) => c.name === 'delegate');
    expect(card!.state).toBe('delegation');
    const withServer = toolCardsOf(
      snapshotWith({ roles: [role({ role: 'coding-agent', tools: ['read_file', 'code_intelligence'], declaredTools: ['read_file', 'code_intelligence'] })] }),
      pendingWith(), 'coding-agent', ['code_intelligence'],
    );
    expect(withServer.find((c) => c.name === 'code_intelligence')!.state).toBe('server');
    expect(withServer.find((c) => c.name === 'code_intelligence')!.note).toContain('mcp_servers');
  });

  it('REQ-CONFIG-318’s discipline: a name the contract does not declare stays, marked, and is never dropped quietly', () => {
    const cards = toolCardsOf(
      snapshotWith({ roles: [role({ role: 'coding-agent', tools: ['read_file', 'my_hand_written_tool'], declaredTools: ['read_file', 'my_hand_written_tool'] })] }),
      pendingWith(), 'coding-agent', [],
    );
    expect(cards.map((c) => c.name)).toEqual(['read_file', 'my_hand_written_tool']);
    expect(cards.find((c) => c.name === 'my_hand_written_tool')!.state).toBe('unknown');
    expect(cards.find((c) => c.name === 'my_hand_written_tool')!.note).toContain('never drops it');
  });

  it('a name reached through an unsaved edit carries the unsaved mark', () => {
    const cards = toolCardsOf(snapshotWith(), pendingWith([{ kind: 'role', role: 'coding-agent', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['read_file', 'terminal', 'delegate', 'fetch'] }]), 'coding-agent', []);
    expect(cards.find((c) => c.name === 'fetch')!.added).toBe(true);
    expect(cards.find((c) => c.name === 'read_file')!.added).toBe(false);
  });
});

describe('PD-CONFIG-019 clause 5 — the one act', () => {
  it('writes the persona’s list WHOLE, and the keyboard and the pointer make the same change', () => {
    const listed = ['read_file', 'terminal', 'delegate'];
    const keyboard = toolPressChange('coding-agent', listed, { kind: 'add', tool: 'fetch' });
    const pointer = toolPressChange('coding-agent', listed, { kind: 'add', tool: 'fetch' });
    expect(keyboard).toEqual({ kind: 'role', role: 'coding-agent', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['read_file', 'terminal', 'delegate', 'fetch'] });
    expect(pointer).toEqual(keyboard);
    // REQ-CONFIG-101: the list is replaced wholesale — the change carries every name, not the addition alone.
    expect(keyboard!.tools).toHaveLength(4);
  });

  it('a removal writes the rest of the list, and neither route touches `delegate` (PD-CONFIG-016’s case)', () => {
    expect(toolPressChange('coding-agent', ['read_file', 'terminal'], { kind: 'remove', tool: 'read_file' })!.tools).toEqual(['terminal']);
    expect(toolPressChange('coding-agent', ['read_file', DELEGATION_TOOL], { kind: 'remove', tool: DELEGATION_TOOL })).toBeNull();
    expect(toolPressChange('coding-agent', ['read_file'], { kind: 'add', tool: DELEGATION_TOOL })).toBeNull();
  });

  it('a press that means nothing writes nothing: adding a name the list already holds', () => {
    expect(toolPressChange('coding-agent', ['read_file'], { kind: 'add', tool: 'read_file' })).toBeNull();
  });
});

describe('PD-CONFIG-019 clause 6 — the counts, from sources that exist', () => {
  it('states the declared list, the contract’s count, the executor-less names and the configured servers', () => {
    const counts = toolCountsOf(snapshotWith(), pendingWith(), 'coding-agent', ['web_search', 'browser', 'code_intelligence']);
    expect(counts).toEqual({ declared: 3, publicNames: PUBLIC_TOOL_NAMES.length, withoutExecutor: 0, servers: 3 });
  });

  it('counts an executor-less name the list holds, and says `null` while the server read has not arrived', () => {
    const counts = toolCountsOf(
      snapshotWith({ roles: [role({ role: 'coding-agent', tools: ['read_file', 'git_commit'], declaredTools: ['read_file', 'git_commit'] })] }),
      pendingWith(), 'coding-agent', null,
    );
    expect(counts.withoutExecutor).toBe(1);
    expect(counts.servers).toBeNull();
  });
});

describe('PD-CONFIG-019 clause 8 — the unsaved change, and the persona it names', () => {
  it('names every persona whose list the store holds an edit for, with the names added and removed', () => {
    const pending = pendingWith([
      { kind: 'role', role: 'coding-agent', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['read_file', 'terminal', 'delegate', 'fetch'] },
      { kind: 'role', role: 'architect', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['write_file'] },
    ]);
    expect(unsavedListEdits(pending, ROLES)).toEqual([
      { persona: 'coding-agent', added: ['fetch'], removed: [] },
      { persona: 'architect', added: [], removed: ['read_file'] },
    ]);
  });

  it('an edit that leaves the list as the file states it is no change at all', () => {
    const pending = pendingWith([{ kind: 'role', role: 'coding-agent', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['read_file', 'terminal', 'delegate'] }]);
    expect(unsavedListEdits(pending, ROLES)).toEqual([]);
  });
});

describe('PD-CONFIG-019 clause 8 — taking one change back', () => {
  it('re-inserts a removed name with every other change still standing', () => {
    const pending = pendingWith([{ kind: 'role', role: 'coding-agent', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['terminal', 'delegate', 'fetch'] }]);
    expect(listChanges(['read_file', 'terminal', 'delegate'], ['terminal', 'delegate', 'fetch'])).toEqual({ added: ['fetch'], removed: ['read_file'] });
    // Taking the addition back keeps the removal; taking the removal back keeps the addition.
    expect(takeBackToolChange('coding-agent', snapshotWith(), pending, { kind: 'add', tool: 'fetch' })!.tools).toEqual(['terminal', 'delegate']);
    expect(takeBackToolChange('coding-agent', snapshotWith(), pending, { kind: 'remove', tool: 'read_file' })!.tools).toEqual(['read_file', 'terminal', 'delegate', 'fetch']);
  });

  it('takes back the last change of a list to exactly the file’s own list', () => {
    const pending = pendingWith([{ kind: 'role', role: 'coding-agent', scope: TOOL_BOARD_EDIT_SCOPE, tools: ['read_file', 'terminal', 'delegate', 'fetch'] }]);
    expect(takeBackToolChange('coding-agent', snapshotWith(), pending, { kind: 'add', tool: 'fetch' })!.tools).toEqual(['read_file', 'terminal', 'delegate']);
  });

  it('a change the list does not hold is not taken back', () => {
    expect(takeBackToolChange('coding-agent', snapshotWith(), pendingWith(), { kind: 'add', tool: 'fetch' })).toBeNull();
    expect(takeBackToolChange('coding-agent', snapshotWith(), pendingWith(), { kind: 'remove', tool: 'fetch' })).toBeNull();
  });
});
