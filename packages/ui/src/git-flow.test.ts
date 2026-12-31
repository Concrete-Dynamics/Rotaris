import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { GitViewState, GitWorktreeRow, SessionListItemPayload } from '@rotaris/contracts';
import { GitView } from './GitView.js';
import { FLOW_DETACHED, FLOW_NO_BASE, NOT_READ, flowBranch, flowNodeSentence, worktreeBand, worktreeFlow, type FlowBinding } from './git-flow.js';

/**
 * PD-GIT-005: the worktree flow and the metrics band. The model is pure, so most of this is about the model; the last
 * block renders the surface because clause 3 is about what the surface IS — controls in named columns and an ordered
 * textual edge list, and never an absolutely positioned canvas with a decorative `aria-hidden` overlay. A unit test
 * measures the markup there: the element chosen, the role, the accessible name and the attributes passed through.
 * Pointer, keyboard and focus behaviour itself is proven against the built product, as for every other surface in this
 * package, because this repository has no DOM in vitest and a fake one would be a second opinion about a document that
 * does not exist (`design-system.test.ts` states the same rule).
 */

const row = (path: string, branch: string | null, over: Partial<GitWorktreeRow> = {}): GitWorktreeRow => ({
  path, branch, head: 'abc123', isBase: false, isActive: false, ahead: 1, behind: 0, upstreamAhead: 0,
  additions: 4, deletions: 2, files: 3, ...over,
});

const rows: GitWorktreeRow[] = [
  row('/ws', 'main', { isBase: true, isActive: true, ahead: 0, behind: 0, additions: 0, deletions: 0, files: 0 }),
  row('/ws/wt-a', 'feat/a', { additions: 12, deletions: 3, files: 5 }),
  row('/ws/wt-b', null, { ahead: null, behind: null, additions: null, deletions: null, files: null }),
];

const bindings = new Map<string, FlowBinding>([
  ['/ws/wt-a', { sessionId: 'sess-1', status: 'completed', merge: 'ready' }],
]);

describe('PD-GIT-005 — the worktree flow model', () => {
  it('puts the base tree first and then one node per worktree, in the table\'s own order', () => {
    const flow = worktreeFlow(rows, bindings);
    expect(flow.hasBase).toBe(true);
    expect(flow.nodes.map((n) => n.path)).toEqual(['/ws', '/ws/wt-a', '/ws/wt-b']);
    expect(flow.nodes.filter((n) => n.isBase).length).toBe(1);
  });

  it('draws exactly one branch per node, and the literal for a detached checkout (REQ-GIT-010, REQ-GIT-105, REQ-GIT-148)', () => {
    const flow = worktreeFlow(rows, bindings);
    expect(flow.nodes.map(flowBranch)).toEqual(['main', 'feat/a', FLOW_DETACHED()]);
    // No node holds a list of branches: the shape is one string, or null for detached.
    for (const n of flow.nodes) expect(typeof n.branch === 'string' || n.branch === null).toBe(true);
  });

  it('draws one edge per non-base node, from the base, and states the same association as sentences (REQ-TRACE-328)', () => {
    const flow = worktreeFlow(rows, bindings);
    expect(flow.edges.map((e) => [e.from, e.to])).toEqual([['/ws', '/ws/wt-a'], ['/ws', '/ws/wt-b']]);
    expect(flow.edges.every((e) => e.relation === 'based on')).toBe(true);
    expect(flow.edges[1]!.sentence).toContain('/ws/wt-b');
    expect(flow.edges[1]!.sentence).toContain(FLOW_DETACHED());
  });

  it('binds a node\'s state and merge status through the same presented values the table draws (REQ-GIT-083/109)', () => {
    const flow = worktreeFlow(rows, bindings);
    expect(flow.nodes[1]).toMatchObject({ status: 'completed', merge: 'ready', sessionId: 'sess-1', files: '+12 -3 / 5' });
    // Unbound: idle and ready, and the em dash where a figure was not read (REQ-GIT-112).
    expect(flow.nodes[2]).toMatchObject({ status: 'idle', merge: 'ready', sessionId: null, files: NOT_READ });
  });

  it('says there is no base rather than inventing an edge when no row carries it', () => {
    const flow = worktreeFlow([row('/ws/wt-a', 'feat/a')], bindings);
    expect(flow.hasBase).toBe(false);
    expect(flow.edges).toEqual([]);
    expect(flow.summary).toBe(FLOW_NO_BASE());
  });

  it('names every node in one sentence and never with a plural marker (REQ-SHELL-044)', () => {
    const flow = worktreeFlow(rows, bindings);
    const sentence = flowNodeSentence(flow.nodes[1]!);
    expect(sentence).toContain('feat/a');
    expect(sentence).toContain('/ws/wt-a');
    expect(sentence).toContain('completed · ready');
    for (const n of flow.nodes) expect(flowNodeSentence(n)).not.toMatch(/[A-Za-z]\((?:s|es|ies)\)/);
  });
});

describe('PD-GIT-005 — the metrics band', () => {
  const state = (over: Partial<GitViewState> = {}): GitViewState => ({
    workspaceRoot: '/ws', gitAvailable: true, isRepository: true, branch: 'main', detached: false,
    upstream: 'origin/main', ahead: 3, behind: 1, uncommitted: 2, additions: 6, deletions: 2, files: 3,
    baseBranch: 'main', worktrees: rows, history: [], failed: [], reads: 1, readMs: 1, ...over,
  });

  it('counts the worktrees, names the base split, and measures the base checkout against its UPSTREAM (REQ-GIT-075/105)', () => {
    const tiles = worktreeBand(state(), 4, 'sess-1');
    expect(tiles.map((t) => t.key)).toEqual(['worktrees', 'counts', 'changes', 'checkpoints']);
    expect(tiles[0]).toMatchObject({ value: '3', detail: '1 base · 2 isolated' });
    expect(tiles[1]).toMatchObject({ value: '3 / 1' });
    expect(tiles[1]!.detail).toContain('upstream');
    expect(tiles[2]).toMatchObject({ value: '+6 -2 / 3' });
    expect(tiles[3]).toMatchObject({ value: '4', detail: 'session sess-1' });
  });

  it('reads the em dash of REQ-GIT-112 where nothing was read, never a zero', () => {
    const tiles = worktreeBand(null, null, null);
    expect(tiles.every((t) => t.value === NOT_READ)).toBe(true);
    expect(tiles[3]!.detail).toBe('no session selected');
    const notRepo = worktreeBand(state({ isRepository: false, branch: null }), null, null);
    expect(notRepo[1]!.value).toBe(NOT_READ);
    expect(notRepo[2]!.value).toBe(NOT_READ);
  });
});

describe('PD-GIT-005 — the surface is a structure, not a canvas', () => {
  const never = async () => ({ ok: true as const });
  const sessions: SessionListItemPayload[] = [];

  const markup = renderToStaticMarkup(createElement(GitView, {
    workspaceRoot: '/ws',
    state: {
      workspaceRoot: '/ws', gitAvailable: true, isRepository: true, branch: 'main', detached: false,
      upstream: 'origin/main', ahead: 3, behind: 1, uncommitted: 2, additions: 6, deletions: 2, files: 3,
      baseBranch: 'main', worktrees: rows, history: [], failed: [], reads: 1, readMs: 1,
    },
    refreshing: false,
    sessions,
    layout: undefined,
    onLayout: () => undefined,
    onRefresh: () => undefined,
    onCreateWorktree: never,
    onDeleteWorktree: async () => ({ ok: true as const }),
  }));

  /** The flow region alone: the section is the left column's first region, and the worktrees card follows it. */
  const flow = markup.slice(markup.indexOf('data-testid="git-flow"'), markup.indexOf('data-testid="git-worktrees"'));
  /** Each node's control, as the opening tag the markup carries. */
  const nodeControls = flow.match(/<button[^>]*data-testid="git-flow-node-select"[^>]*>/g) ?? [];
  const ariaLabels = nodeControls.map((control) => /aria-label="([^"]+)"/.exec(control)?.[1] ?? '');

  it('draws the flow as named columns with one control per node, and the edges as an ordered list', () => {
    expect(markup).toContain('data-testid="git-flow"');
    expect(markup).toContain('data-testid="git-flow-nodes"');
    expect((flow.match(/data-testid="git-flow-column"/g) ?? [])).toHaveLength(2);
    expect(flow).toContain('>Base<');
    expect(flow).toContain('>Worktrees<');
    expect(nodeControls).toHaveLength(rows.length);
    expect(flow).toContain('<ol');
    // One edge per non-base row, each a sentence.
    expect((flow.match(/data-testid="git-flow-edge"/g) ?? [])).toHaveLength(2);
    expect(flow).toContain('data-testid="git-flow-legend"');
  });

  it('makes every node a native button that sits in the tab order and names itself in one sentence', () => {
    // The element chosen is the whole of this test's focusability claim: a browser puts `button` in the tab order and
    // activates it on Enter and Space, where a `<div onClick>` would be reachable by pointer alone. Nothing here takes
    // one out of the tab order or out of action, and each carries clause 3's sentence as its accessible name.
    expect(nodeControls).toHaveLength(rows.length);
    for (const control of nodeControls) {
      expect(control).toContain('<button');
      expect(control).toContain('type="button"');
      expect(control).not.toContain('disabled');
      expect(control).not.toContain('tabindex="-1"');
    }
    expect(ariaLabels).toHaveLength(rows.length);
    expect(ariaLabels.every((label) => label.length > 0)).toBe(true);
    expect(ariaLabels[0]).toContain('base tree at /ws');
    expect(ariaLabels[1]).toContain('/ws/wt-a');
    expect(ariaLabels[2]).toContain(FLOW_DETACHED());
  });

  it('draws no absolutely positioned canvas and no decorative hidden overlay (REQ-TRACE-328)', () => {
    expect(flow).not.toContain('<svg');
    // The nodes and the edge list are the region's own reading, never an overlay hidden from it.
    expect(flow).not.toMatch(/aria-hidden="true"[^>]*data-testid="git-flow-(nodes|edges)"/);
    // Nothing in the region is positioned by the markup: the edges are list items and the region carries no inline
    // style at all. The styling lives in shell.css, where the block's own case below reads it; a `position: absolute`
    // there is what would make a canvas of this, and that is the stylesheet's case rather than a markup string's.
    expect(flow).not.toContain('style=');
    expect(flow).toMatch(/<ol[^>]*data-testid="git-flow-edges"/);
    expect(flow).toContain('<li');
  });

  it('draws the dash of REQ-GIT-085 for a node with no session, never the em dash of REQ-GIT-112', () => {
    // This render binds no session, so every node carries REQ-GIT-085's `-`, exactly as the table's own Session cell
    // does. The em dash keeps its one meaning: the unbound worktree's unread Files figure is where it appears.
    const cells = [...flow.matchAll(/class="git-flow__session mono">([^<]*)</g)].map((match) => match[1] ?? '');
    expect(cells).toEqual(['-', '-', '-']);
    expect(cells).not.toContain('—');
    expect(flow).toMatch(/class="git-flow__files mono">—</);
  });

  it('promises nothing: every integration control is disabled, and the removal is the table\'s own dialog', () => {
    const integrate = markup.match(/data-testid="git-flow-integrate"/g) ?? [];
    expect(integrate).toHaveLength(3);
    // Each is disabled and carries one of the two texts REQ-GIT-083 fixes.
    expect((markup.match(/disabled="" title="Select one or more completed isolated session worktrees to merge\."/g) ?? []).length).toBeGreaterThan(0);
    expect(markup).toContain('data-testid="git-flow-remove"');
    expect(markup).not.toContain('git-flow-reset');
    expect(markup.toLowerCase()).not.toContain('neu aufsetzen');
  });

  it('draws the band as four named tiles', () => {
    expect(markup).toContain('data-testid="git-band"');
    expect((markup.match(/data-testid="git-band-tile"/g) ?? [])).toHaveLength(4);
  });

  it('has its own block at the end of the sheet, keyed by the one prefix', () => {
    const css = readFileSync(new URL('./shell.css', import.meta.url), 'utf8');
    const block = css.slice(css.indexOf('PD-GIT-005'));
    expect(block).toContain('.git-flow__cols');
    expect(block).toContain('.git-flow__legend');
    expect(block).toContain('.git-flow__band');
    expect(block).not.toContain('position: absolute');
    // The reserved prefixes are untouched by this change.
    expect(block).not.toMatch(/\.(perm|store|app|del|about)-/);
  });
});
