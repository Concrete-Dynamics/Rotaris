import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ImprovementArtifactRecord, ImprovementProposal } from '@rotaris/contracts';
import { layoutContractAttributes } from '../design-system/index.js';
import { ArtifactsTab } from './ArtifactsTab.js';
import { LIBRARY_LAYOUT, LIBRARY_SEARCH_NAME, LIBRARY_SEARCH_PLACEHOLDER, LibraryView } from './LibraryView.js';
import { countPromptMatches, PromptsTab } from './PromptsTab.js';
import {
  PROPOSALS_LAYOUT,
  artifactCounts,
  countProposalMatches,
  improvementArtifactMatches,
  proposalMatches,
  proposalRows,
  relativeCreatedLabel,
  rollbackLabel,
} from './ProposalsTab.js';

const proposal = (id: string, status: ImprovementProposal['status'], summary: string): ImprovementProposal => ({
  id,
  category: 'workspace_note',
  summary,
  evidence: [{ kind: 'other', text: 'Observed twice.', source_task_id: null, source_artifact_id: null, source_session_id: 'session-1' }],
  recommended_action: 'Record the observation.',
  risk: 'low',
  status,
  target_persona: null,
  proposed_verifier_section: null,
  created_at: '2026-09-14T10:00:00.000Z',
});

const record = (artifactId: string, proposals: readonly ImprovementProposal[]): ImprovementArtifactRecord => ({
  artifact: {
    artifact_id: artifactId,
    source_session_id: 'session-1',
    source_kind: 'post_run',
    source_run_type: 'task_run',
    generated_at: '2026-09-14T10:00:00.000Z',
    collector_model: 'analyst',
    proposals: [...proposals],
    considered_session_ids: [],
    notes: null,
    checkpoints: [],
    rolled_back_at: null,
  },
  versions_due: 2,
  versions_pruned: 0,
  versions_never_recorded: 0,
});

describe('Library proposal presentation', () => {
  it('flattens artifacts in stored proposal order and carries the optimistic version', () => {
    const rows = proposalRows([
      record('impart_00000001', [proposal('imp_00000001', 'pending_review', 'First'), proposal('imp_00000002', 'approved', 'Second')]),
      record('impart_00000002', [proposal('imp_00000003', 'deferred', 'Third')]),
    ]);
    expect(rows.map((row) => [row.artifactId, row.proposal.id, row.versionsDue])).toEqual([
      ['impart_00000001', 'imp_00000001', 2],
      ['impart_00000001', 'imp_00000002', 2],
      ['impart_00000002', 'imp_00000003', 2],
    ]);
  });

  it('matches the searchable proposal vocabulary and summarizes review states', () => {
    const row = proposalRows([record('impart_00000001', [proposal('imp_00000001', 'pending_review', 'Keep the release note')])])[0]!;
    expect(proposalMatches(row, 'release')).toBe(true);
    expect(proposalMatches(row, 'workspace_note')).toBe(true);
    expect(proposalMatches(row, 'pending')).toBe(true);
    expect(proposalMatches(row, 'missing')).toBe(false);
    expect(artifactCounts(record('impart_00000001', [
      proposal('imp_00000001', 'pending_review', 'First'),
      proposal('imp_00000002', 'approved', 'Second'),
      proposal('imp_00000003', 'approved', 'Third'),
    ]))).toBe('1 pending · 2 approved');
  });

  it('matches improvement artifacts on id (REQ-LIBRARY-166) and sums tab matches independent of selection (PD-LIBRARY-006)', () => {
    const records = [
      record('impart_alpha', [proposal('imp_1', 'pending_review', 'Keep alpha note')]),
      record('impart_beta', [proposal('imp_2', 'approved', 'Alpha follow-up')]),
    ];
    expect(improvementArtifactMatches(records[0]!, 'alpha')).toBe(true);
    expect(improvementArtifactMatches(records[1]!, 'alpha')).toBe(false);
    // 1 artifact matched on id + 2 proposal rows matched on summary = 3.
    expect(countProposalMatches(records, 'alpha')).toBe(3);
    expect(countProposalMatches(records, 'absent')).toBe(0);
  });

  it('uses stable compact ages and reports rollback availability', () => {
    const now = Date.parse('2026-09-15T10:00:00.000Z');
    expect(relativeCreatedLabel('2026-09-15T09:59:45.000Z', now)).toBe('now');
    expect(relativeCreatedLabel('2026-09-15T09:20:00.000Z', now)).toBe('40m');
    expect(relativeCreatedLabel('2026-09-15T05:00:00.000Z', now)).toBe('5h');
    expect(relativeCreatedLabel('2026-09-14T10:00:00.000Z', now)).toBe('1d');
    expect(rollbackLabel(record('impart_00000001', []))).toBe('no rollback point');
  });
});

describe('Library shell and PD-LIBRARY-006 match counts (REQ-LIBRARY-103, PD-LIBRARY-006)', () => {
  const renderShell = (query: string, counts?: { prompts: number; artifacts: number; proposals: number }) =>
    renderToStaticMarkup(createElement(LibraryView, {
      query,
      onQuery: () => undefined,
      ...(counts === undefined ? {} : { counts }),
      prompts: createElement('div', null, 'p'),
      artifacts: createElement('div', null, 'a'),
      proposals: createElement('div', null, 'i'),
    }));

  it('renders the three closed tabs, search field with icon, and layout contract; hides counts when query is empty', () => {
    const html = renderShell('', { prompts: 3, artifacts: 1, proposals: 0 });
    expect(html).toContain('data-ui="library-view"');
    expect(html).toContain(`aria-label="${LIBRARY_SEARCH_NAME()}"`);
    expect(html).toContain(`placeholder="${LIBRARY_SEARCH_PLACEHOLDER()}"`);
    expect(html).toContain('ph-magnifying-glass');
    expect((html.match(/data-testid="library-tab"/g) ?? []).length).toBe(3);
    expect(html).toContain('>Prompts</button>');
    expect(html).toContain('>Artifacts</button>');
    expect(html).toContain('>Improvement proposals</button>');
    expect(html).not.toContain('tab__count');
    expect(html).not.toContain('aria-description=');
    expect(JSON.parse(layoutContractAttributes(LIBRARY_LAYOUT)['data-ui-contract'] ?? 'null')).toEqual([
      { kind: 'containment', target: 'shell-primary-view' },
      { kind: 'viewport-scroll', axis: 'x', expected: false },
    ]);
  });

  it('shows exact mono match counts (0 included) beside each tab label while a query applies, keeping accessible names fixed', () => {
    const html = renderShell('alpha', { prompts: 4, artifacts: 1, proposals: 0 });
    expect(html).toContain('aria-label="Prompts"');
    expect(html).toContain('aria-description="4 matching rows"');
    expect(html).toContain('aria-label="Artifacts"');
    expect(html).toContain('aria-description="1 matching row"');
    expect(html).toContain('aria-label="Improvement proposals"');
    expect(html).toContain('aria-description="0 matching rows"');
    expect(html).toContain('<span class="tab__count mono" aria-hidden="true">4</span>');
    expect(html).toContain('<span class="tab__count mono" aria-hidden="true">1</span>');
    expect(html).toContain('<span class="tab__count mono" aria-hidden="true">0</span>');
    expect(html).not.toContain('aria-live');
  });
});

describe('Library Prompts and Artifacts List/Rules rendering (REQ-LIBRARY-106, REQ-LIBRARY-108)', () => {
  it('counts matching stash and history prompts and renders dense ruled rows preserving original indices', () => {
    expect(countPromptMatches(['Alpha stash', 'Beta stash'], ['Alpha history'], 'alpha')).toBe(2);
    const html = renderToStaticMarkup(createElement(PromptsTab, {
      query: 'alpha',
      revision: 1,
      stash: ['Beta', 'Alpha one'],
      history: ['Alpha two'],
      layout: undefined,
      onLayout: () => undefined,
      onUse: () => undefined,
    }));
    expect(html).toContain('data-index="1" data-testid="library-stash-row"');
    expect(html).toContain('>Alpha one</button>');
    expect(html).toContain('data-testid="stash-count">2</span>');
    expect(html).toContain('data-testid="history-count">1</span>');
    expect(html).toContain('aria-label="Resize the prompt stash and history columns"');
  });

  it('renders the Artifacts ruled section with its stated note, empty label, and primary inspect control', () => {
    const html = renderToStaticMarkup(createElement(ArtifactsTab, {
      query: '',
      revision: 0,
      onRead: async () => ({ ok: true as const, sessionId: null, artifacts: [], warnings: [] }),
      onInspect: () => undefined,
    }));
    expect(html).toContain('Session artifacts');
    expect(html).toContain('Everything agents published or reported in the loaded session.');
    expect(html).toContain('No artifacts have been published in this session.');
    expect(html).toContain('data-testid="library-artifacts-inspect"');
  });
});

describe('Library proposals layout contract (PD-LIBRARY-002; design README §7)', () => {
  it('publishes the same two relations it used to write by hand, as an array, through the one publisher', () => {
    const attributes = layoutContractAttributes(PROPOSALS_LAYOUT);
    expect(attributes['data-ui']).toBe('library-proposals');
    expect(JSON.parse(attributes['data-ui-contract'] ?? 'null')).toEqual([
      { kind: 'containment' },
      { kind: 'viewport-scroll', axis: 'both', expected: false },
    ]);
  });
});
