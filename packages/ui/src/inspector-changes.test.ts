import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTEXT_CAPACITY, RUN_AGENT_ID, type AgentRecord, type SessionRecord, type TranscriptRow } from '@rotaris/contracts';
import { DiffBlock } from './DiffBlock.js';
import { Inspector, NO_CHANGES } from './Inspector.js';
import { agentChanges, changeLines } from './agent-changes.js';
import { capDiff } from './transcript/project.js';
import { DIFF_LINE_CAP } from './transcript/constants.js';
import { DIFF_PREVIEW_LINES } from './transcript/Row.js';

/**
 * PD-MONITOR-011: the inspector's changes section. The section shows the SHOWN AGENT's changes — the diff rows it wrote,
 * attributed by `ownRow` (REQ-MONITOR-071's one rule) — and never a run's changed files, which is another question. The
 * lines are the adopted sheet's (`docs/design/system/components.css`): the three looks plus a context line that carries no
 * class, and the `+`/`-` stand in the text, so an add and a remove differ in words and not only in a wash. REQ-TRACE-417's
 * 'a modified file opens as a difference view' is not this section and is not claimed here.
 */
/** The double quote, as a value: an assertion has to read an attribute exactly as the markup writes it. */
const Q = '"';
const AT = '2026-12-12T10:00:00.000Z';
const row = (over: Partial<TranscriptRow>): TranscriptRow => ({ index: 0, kind: 'diff', settled: true, body: 'x', at: AT, ts: '10:00:00', ...over });
const agent = (over: Partial<AgentRecord>): AgentRecord => ({
  id: 'bg_00000001', name: 'coder-1', givenName: 'Coder', persona: 'coding-agent', state: 'running', presentationState: 'running', parentId: 'root:1', dependencies: [], activity: 'do it', model: 'm',
  depth: 1, background: false, category: '', spawnedAt: AT, completedAt: null, toolCalls: 1, delegationTask: 'do it', reasoning: 'medium', contextUsed: 0, contextLimit: DEFAULT_CONTEXT_CAPACITY,
  grantedTools: [], grantRecorded: true, calledTools: [], activeTools: [], delegationSessionId: null, inheritedContext: '', live: true, grantedMcp: {}, mcpServers: [], compressions: 0, interruption: null, stalledSeconds: null, timedOut: null, ...over,
});
const root = agent({ id: RUN_AGENT_ID, name: 'orchestrator', givenName: 'orchestrator', persona: 'orchestrator', parentId: '', depth: 0 });
const session = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: 's1', executionStatus: 'running', workspaceRoot: 'C:\\ws', createdAt: 'x', updatedAt: AT, historyOpen: true, truncation: { truncated: false, droppedCount: 0, cap: null, lastTrimAt: null }, agents: [], pendingApprovals: [], pendingQuestions: [],
  tokenUsage: { input: 0, output: 0 }, cost: '0', stopReason: null, runType: 'task_run', improvementArtifactIds: [], runStartedAt: AT, iterationsCompleted: 0, summary: null, permissionMode: 'ask', sandboxed: false, sandboxBackend: '', backgroundSessions: 0, intent: null, queuedPrompts: [], todo: null, childTodos: {}, messageLimit: null, pausedAtCount: null, planGate: null, planReleased: false, resumable: null,
  usageHistory: [], costLabel: { text: '', qualifier: 'unknown' }, toolCalls: { total: 0, agents: 0, byTool: [] }, worktreeBranch: null, wait: null, modelOverrides: [], excludedModels: [], compression: null, entryContext: { used: 0, limit: DEFAULT_CONTEXT_CAPACITY },
  entryTools: { resolved: [], called: [], active: [] }, artifacts: [], entryRoots: [], entryPersona: null, entryModelKey: null, entryStalledSeconds: null, entryToolCalls: null, compressions: 0, ...over,
});
const CRATE = 'docs/x.md [Created] +1 -0\n[1]+ hello';
const EDIT = 'packages/ui/src/x.ts +2 -1\n[4]- const a = 1;\n[4]+ const a = 2;\n[5] unchanged;';

describe("PD-MONITOR-011: the change a row states, as the block's lines", () => {
  it('a created file: its heading as the meta line the guideline draws, then its added line', () => {
    expect(changeLines(CRATE)).toEqual([
      { kind: 'meta', ln: '', op: '@', text: '@@ docs/x.md [Created] +1 -0 @@' },
      { kind: 'add', ln: '1', op: '+', text: 'hello' },
    ]);
  });

  it('an edit: the removed line, the added one, and a line the form does not claim kept as a context line with no class', () => {
    expect(changeLines(EDIT)).toEqual([
      { kind: 'meta', ln: '', op: '@', text: '@@ packages/ui/src/x.ts +2 -1 @@' },
      { kind: 'del', ln: '4', op: '-', text: 'const a = 1;' },
      { kind: 'add', ln: '4', op: '+', text: 'const a = 2;' },
      { kind: 'context', ln: '', op: ' ', text: '[5] unchanged;' },
    ]);
  });

  it("the row's own truncation line keeps the engine's sentence and takes the meta look", () => {
    const lines = changeLines('a.txt +51 -0\n[1]+ x\n… +1 more line, diff truncated');
    expect(lines.at(-1)).toEqual({ kind: 'meta', ln: '', op: '…', text: '… +1 more line, diff truncated' });
  });
});

describe('PD-MONITOR-011: whose changes the section draws', () => {
  it("only the shown agent's rows, and the run-level agent's by the entry persona or any root's name", () => {
    const rows = [row({ name: 'coder-1', persona: 'coding-agent', diff: CRATE }), row({ name: 'architect', persona: 'orchestrator', diff: EDIT })];
    const mine = agentChanges(rows, agent({}), []);
    expect(mine.files).toBe(1);
    expect(mine.lines.map((l) => l.text)).toEqual(['@@ docs/x.md [Created] +1 -0 @@', 'hello']);
    const run = agentChanges(rows, root, [{ name: 'architect', canonical: 'architect' }]);
    expect(run.files).toBe(1);
    expect(run.note).toBe('1 file · +2 −1');
    expect(run.lines.map((l) => l.kind)).toEqual(['meta', 'del', 'add', 'context']);
  });

  it("a file edited twice is one file and two changes; the figures are the headings' own", () => {
    const rows = [row({ name: 'coder-1', diff: CRATE }), row({ name: 'coder-1', diff: EDIT })];
    const changes = agentChanges(rows, agent({}), []);
    expect(changes.files).toBe(2);
    expect(changes.added).toBe(3);
    expect(changes.removed).toBe(1);
    expect(changes.note).toBe('2 files · +3 −1');
  });

  it('nothing changed: no lines, no figures and no note', () => {
    const changes = agentChanges([row({ name: 'other', diff: CRATE })], agent({}), []);
    expect(changes).toEqual({ lines: [], files: 0, added: 0, removed: 0, note: '' });
  });
});

describe("PD-MONITOR-011: the block draws the language's diff, in full to its cap", () => {
  const lines = changeLines('a.txt +8 -0\n' + Array.from({ length: 8 }, (_, i) => `[${i + 1}]+ line ${i + 1}`).join('\n'));
  const block = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(DiffBlock, { lines, empty: NO_CHANGES(), label: 'Changes by coder-1', testId: 'diff', ...props } as never));

  it('opens as a preview and names how many lines it holds back', () => {
    const html = block({});
    expect(html).toContain(`data-testid=${Q}diff${Q}`);
    expect(html).toContain(`data-lines=${Q}${lines.length}${Q}`);
    expect(html).toContain(`data-drawn=${Q}${DIFF_PREVIEW_LINES}${Q}`);
    expect(html).toContain(`Show ${lines.length - DIFF_PREVIEW_LINES} more lines`);
  });

  it('a change at most one line longer than the preview is drawn whole, with no disclosure', () => {
    const short = lines.slice(0, DIFF_PREVIEW_LINES + 1);
    const html = renderToStaticMarkup(createElement(DiffBlock, { lines: short, empty: NO_CHANGES(), label: 'x', testId: 'diff' }));
    expect(html).not.toContain('diff__more');
    expect(html).toContain(`data-drawn=${Q}${short.length}${Q}`);
  });

  it("past DIFF_LINE_CAP the lines left out are stated in the transcript's own words, never dropped quietly", () => {
    const many = Array.from({ length: DIFF_LINE_CAP + 10 }, (_, i) => ({ kind: 'add' as const, ln: String(i + 1), op: '+', text: `line ${i + 1}` }));
    const html = renderToStaticMarkup(createElement(DiffBlock, { lines: many, empty: NO_CHANGES(), label: 'x', testId: 'diff' }));
    // The preview is what stands; the ten lines past the cap are named in the meta line the transcript's own cap writes.
    expect(html).toContain(`data-drawn=${Q}${DIFF_PREVIEW_LINES}${Q}`);
    expect(html).toContain(`<span class=${Q}diff-op${Q} aria-hidden=${Q}true${Q}>…</span> +10 more lines, diff truncated`);
    expect(html).toContain(`Show ${DIFF_LINE_CAP - DIFF_PREVIEW_LINES} more lines`);
  });

  it("a change the row already capped is drawn whole: the cap is not applied twice and the row keeps its sentence", () => {
    // The shape a row's text arrives in (`renderDiff`): the heading, the 50 changed lines the cap allows, its sentence.
    const source = `big.ts +140 -0\n${Array.from({ length: 140 }, (_, i) => `[${i + 1}]+ line ${i + 1}`).join('\n')}`;
    const capped = changeLines(capDiff(source));
    expect(capped).toHaveLength(DIFF_LINE_CAP + 2);
    expect(capped.at(-1)).toEqual({ kind: 'meta', ln: '', op: '…', text: '… +90 more lines, diff truncated' });
    const html = renderToStaticMarkup(createElement(DiffBlock, { lines: capped, empty: NO_CHANGES(), label: 'Changes by coder-1', testId: 'diff', preview: 99 }));
    // The 90 lines the row holds back are named once, by the row itself: the block answers with no figure of its own.
    expect(html.split('more lines, diff truncated')).toHaveLength(2);
    expect(html).toContain(`<span class=${Q}diff-op${Q} aria-hidden=${Q}true${Q}>…</span>… +90 more lines, diff truncated`);
    expect(html).toContain(`data-lines=${Q}52${Q}`);
    expect(html).toContain(`data-drawn=${Q}52${Q}`);
    // Collapsed it is the transcript's own preview and its disclosure, and no claim about the whole change stands.
    const collapsed = renderToStaticMarkup(createElement(DiffBlock, { lines: capped, empty: NO_CHANGES(), label: 'x', testId: 'diff' }));
    expect(collapsed).toContain(`data-drawn=${Q}${DIFF_PREVIEW_LINES}${Q}`);
    expect(collapsed).toContain(`Show ${capped.length - DIFF_PREVIEW_LINES} more lines`);
    expect(collapsed).not.toContain('more lines, diff truncated');
  });

  it('a cap the block applies itself states the changed lines it left out, never its own lines with the heading', () => {
    const heading = { kind: 'meta' as const, ln: '', op: '@', text: '@@ a.txt +60 -0 @@' };
    const many = Array.from({ length: DIFF_LINE_CAP + 10 }, (_, i) => ({ kind: 'add' as const, ln: String(i + 1), op: '+', text: `line ${i + 1}` }));
    const html = renderToStaticMarkup(createElement(DiffBlock, { lines: [heading, ...many], empty: NO_CHANGES(), label: 'x', testId: 'diff' }));
    // 61 lines arrive and the heading is not one of the changed ones: the ten changed lines past the cap are the ten stated.
    expect(html).toContain(' +10 more lines, diff truncated');
    expect(html).not.toContain('+11 more lines');
  });

  it('the class per form, the signs in the text, and a meta line whose cells are not announced twice', () => {
    const html = block({ preview: 99 });
    expect(html).toContain(`class=${Q}diff-line is-meta${Q} data-kind=${Q}meta${Q}`);
    expect(html).toContain(`class=${Q}diff-line is-add${Q} data-kind=${Q}add${Q}`);
    expect(html).toContain('@@ a.txt +8 -0 @@');
    // A meta line's number and operator cells carry no statement of their own and are hidden from the reader.
    expect(html).toContain(`<span class=${Q}diff-ln${Q} aria-hidden=${Q}true${Q}></span><span class=${Q}diff-op${Q} aria-hidden=${Q}true${Q}>@</span>`);
    // An add keeps its operator read out: the sign, not the wash, is the statement.
    expect(html).toContain(`<span class=${Q}diff-ln${Q} aria-hidden=${Q}false${Q}>1</span><span class=${Q}diff-op${Q} aria-hidden=${Q}false${Q}>+</span>`);
    // A context line carries no class at all.
    const context = changeLines('a.txt +1 -0\n[2] kept');
    const rendered = renderToStaticMarkup(createElement(DiffBlock, { lines: context, empty: NO_CHANGES(), label: 'x', testId: 'diff' }));
    expect(rendered).toContain(`class=${Q}diff-line${Q} data-kind=${Q}context${Q}`);
  });

  it('the named empty state where nothing changed — the state the material and the adopted sheet leave unwritten', () => {
    const html = renderToStaticMarkup(createElement(DiffBlock, { lines: [], empty: NO_CHANGES(), label: 'x', testId: 'diff' }));
    expect(html).toBe(`<div class=${Q}text-secondary${Q} data-testid=${Q}diff-empty${Q}>${NO_CHANGES()}</div>`);
    expect(NO_CHANGES()).toBe('This agent has changed no file yet.');
  });
});

describe('PD-MONITOR-011: the section in the inspector', () => {
  const inspector = (rows: readonly TranscriptRow[], s: SessionRecord = session()) => renderToStaticMarkup(createElement(Inspector, {
    session: s, rows, personas: [{ role: 'orchestrator', tools: [], thinking: null, effectiveModel: 'm' }], runLevel: root, selectedAgentId: RUN_AGENT_ID, onSelect: () => undefined, models: [], compressionThresholdPercent: 60, runActive: true, resting: false, nowIso: null,
    onSteer: () => undefined, onCancel: () => undefined, onPopOut: () => undefined,
  }));

  it("stands as its own section under Artifacts, named, with the agent's own figures", () => {
    const html = inspector([row({ name: 'orchestrator', persona: 'orchestrator', diff: CRATE })], session({ entryRoots: [] }));
    expect(html).toContain(`aria-label=${Q}Changes${Q} data-testid=${Q}inspector-changes${Q} data-files=${Q}1${Q} data-added=${Q}1${Q} data-removed=${Q}0${Q}`);
    expect(html).toContain(`data-testid=${Q}inspector-changes-note${Q}> 1 file · +1 −0`);
    expect(html).toContain('@@ docs/x.md [Created] +1 -0 @@');
    expect(html).not.toContain(NO_CHANGES());
  });

  it("says so in words when the shown agent has changed nothing, and a child's changes are not the run's", () => {
    const html = inspector([row({ name: 'coder-1', persona: 'coding-agent', diff: EDIT })], session());
    expect(html).toContain(NO_CHANGES());
    expect(html).toContain(`data-files=${Q}0${Q}`);
    expect(html).not.toContain('@@ packages/ui/src/x.ts +2 -1 @@');
  });

  it("leaves the rest of the panel as it was: the artifacts link and the foot's acts are untouched", () => {
    const html = inspector([], session());
    expect(html).toContain(`data-testid=${Q}inspector-artifacts${Q}`);
    expect(html).toContain(`data-testid=${Q}inspector-cancel${Q}`);
    expect(html).toContain(`data-testid=${Q}inspector-tag${Q}`);
  });
});
