/* eslint-disable rotaris/requirement-citations-resolve -- the fixtures' identifiers are made up (REQ-DEMO-…), not citations */
/**
 * The effective-specification lookup over a made-up tree (`REQ-DEMO-…`): the standing the register states, the
 * governing directives with the clauses that name the requirement and no ranking among them, citations kept apart from
 * evidence, search by words, and the identifiers a path cites.
 */
import { describe, expect, it } from 'vitest';
import { findText, openSpec, parseArgs, pathText, showText } from './spec.mjs';

const SPEC = [
  '## 1. Panels',
  '',
  '- **REQ-DEMO-001** — The panel MUST open on launch.',
  '  It stays open across a restart.',
  '',
  '- **REQ-DEMO-002** — The panel MUST show a title.',
  '- **REQ-DEMO-003** — The panel MUST be square.',
  '- **REQ-DEMO-004** — *Withdrawn.* The panel MUST blink.',
  '- **REQ-DEMO-005** — The panel MUST remember its width.',
].join('\n');

const req = (n: number, withdrawn = false) => ({ id: `REQ-DEMO-00${n}`, domain: 'DEMO', file: 'demo.md', line: [3, 6, 7, 8, 9][n - 1]!, withdrawn });
const pd = (n: number, verbs: { supersedes?: string[]; narrows?: string[]; extends?: string[] }) => ({
  id: `PD-DEMO-00${n}`, domain: 'DEMO', file: `directives/pd-demo-00${n}.md`, line: 3, withdrawn: false,
  supersedes: verbs.supersedes ?? [], narrows: verbs.narrows ?? [], extends: verbs.extends ?? [],
});

const DIRECTIVES: Record<string, string> = {
  'directives/pd-demo-001.md': ['x', '', '### PD-DEMO-001 — a round title', '', '1. **Where.** REQ-DEMO-002 applies only to round panels.', '2. **Else.** Nothing.', '', '> **Narrows:** REQ-DEMO-002', '', '*Raised by the owner, 2026-12-01; logged as [R-001](../requests.md#r-001).*'].join('\n'),
  'directives/pd-demo-002.md': ['x', '', '### PD-DEMO-002 — a titleless panel', '', '> **Narrows:** REQ-DEMO-002'].join('\n'),
  'directives/pd-demo-003.md': ['x', '', '### PD-DEMO-003 — a round panel', '', '> **Supersedes:** REQ-DEMO-003'].join('\n'),
  'directives/pd-demo-004.md': ['x', '', '### PD-DEMO-004 — remembered widths', '', '> **Extends:** REQ-DEMO-005'].join('\n'),
};

const spec = openSpec({
  requirements: [req(1), req(2), req(3), req(4, true), req(5)],
  directives: [pd(1, { narrows: ['REQ-DEMO-002'] }), pd(2, { narrows: ['REQ-DEMO-002'] }), pd(3, { supersedes: ['REQ-DEMO-003'] }), pd(4, { extends: ['REQ-DEMO-005'] })],
  files: new Map([
    ['packages/ui/src/panel.ts', '// REQ-DEMO-001, REQ-DEMO-002 and PD-DEMO-004'],
    ['packages/ui/src/panel.test.ts', '// REQ-DEMO-001'],
    ['apps/desktop/scripts/panel-proof.mjs', '// REQ-DEMO-001..002'],
  ]),
  specText: () => SPEC,
  directiveText: (file) => DIRECTIVES[file] ?? '',
});

describe('spec show', () => {
  it('states a live requirement with its definition and section, and keeps citations apart from evidence', () => {
    const d = spec.show('REQ-DEMO-001')!;
    expect(d.standing).toEqual({ state: 'live', text: 'live — no directive reaches it' });
    expect(d).toMatchObject({ section: '1. Panels', file: 'docs/spec/demo.md', line: 3, definition: expect.stringContaining('stays open across') });
    expect(d.citations).toEqual({ implementation: ['packages/ui/src/panel.ts'] });
    expect(d.evidence).toEqual({ test: ['packages/ui/src/panel.test.ts'], proof: ['apps/desktop/scripts/panel-proof.mjs'] });
    const text = showText(d);
    expect(text).toContain('Citations — implementation files that name it, not proof it holds (1)');
    expect(text).toContain('Evidence — tests and proofs that name it, not a run result (1 test, 1 proof)');
  });

  it('does not present a retired domain as live or a withdrawn directive as governing', () => {
    const tree = openSpec({
      requirements: [{ ...req(1), domain: 'CLI' }, req(2)],
      directives: [{ ...pd(1, { narrows: ['REQ-DEMO-002'] }), withdrawn: true }],
      files: new Map(), specText: () => SPEC, directiveText: () => '',
    });
    expect(tree.show('REQ-DEMO-001')?.standing.state).toBe('retired');
    expect(tree.show('REQ-DEMO-002')).toMatchObject({ standing: { state: 'live' }, governing: [] });
  });

  it('lists every narrowing directive with its clause, in identifier order, and ranks none', () => {
    const d = spec.show('REQ-DEMO-002')!;
    expect(d.standing.state).toBe('narrowed');
    expect('governing' in d && d.governing.map((g) => [g.verb, g.id])).toEqual([['narrows', 'PD-DEMO-001'], ['narrows', 'PD-DEMO-002']]);
    expect('governing' in d && d.governing[0]!.clauses.map((c) => c.label)).toEqual(['clause 1 — Where.', 'disposition']);
    expect(showText(d)).toContain('this lookup ranks none');
  });

  it('says superseded, withdrawn and extended in the register\'s own terms', () => {
    expect(spec.show('REQ-DEMO-003')!.standing.text).toContain('superseded by PD-DEMO-003');
    expect(spec.show('REQ-DEMO-004')!.standing.state).toBe('withdrawn');
    expect(spec.show('REQ-DEMO-005')!.standing).toEqual({ state: 'extended', text: 'live, extended by PD-DEMO-004' });
  });

  it('shows a directive with what it reaches and who raised it, and nothing for an unknown id', () => {
    const d = spec.show('PD-DEMO-001')!;
    expect(d).toMatchObject({ kind: 'directive', headline: 'a round title', reaches: { narrows: ['REQ-DEMO-002'] }, raisedBy: expect.stringContaining('R-001') });
    expect(spec.show('REQ-DEMO-099')).toBeUndefined();
  });

  it('caps the files shown per kind unless asked for all', () => {
    const many = openSpec({
      requirements: [req(1)], directives: [],
      files: new Map(Array.from({ length: 12 }, (_, i) => [`packages/a/f${String(i).padStart(2, '0')}.ts`, '// REQ-DEMO-001'])),
      specText: () => SPEC, directiveText: () => '',
    });
    const d = many.show('REQ-DEMO-001')!;
    expect(showText(d)).toContain('… 4 more (--all)');
    expect(showText(d, { all: true })).not.toContain('more (--all)');
  });
});

describe('spec find', () => {
  it('needs every word, ranks the best match first, and puts a withdrawn requirement last', () => {
    expect(spec.find(['panel', 'title']).hits.map((h) => h.id)).toEqual(['REQ-DEMO-002', 'PD-DEMO-001', 'PD-DEMO-002']);
    expect(spec.find(['applies only']).hits.map((h) => h.id)).toEqual(['PD-DEMO-001']);
    expect(spec.find(['panel']).hits.at(-1)!.id).toBe('REQ-DEMO-004');
    expect(spec.find(['nonesuch']).total).toBe(0);
  });

  it('searches directive headings, narrows by domain and limits', () => {
    expect(spec.find(['round']).hits.map((h) => h.id)).toEqual(['PD-DEMO-001', 'PD-DEMO-003']);
    expect(spec.find(['panel'], { domain: 'other' }).total).toBe(0);
    expect(spec.find(['panel'], { limit: 2 }).hits).toHaveLength(2);
    expect(findText(spec.find(['panel'], { limit: 2 }))).toContain('2 of 8 matches for "panel" (--limit=N for more)');
  });
});

describe('spec path', () => {
  it('reads the identifiers a file cites, with what governs each', () => {
    const r = spec.forPath('packages/ui/src/panel.ts');
    expect(r.rows.map((x) => [x.id, x.citedBy, x.evidencedBy])).toEqual([['PD-DEMO-004', 1, 0], ['REQ-DEMO-001', 1, 0], ['REQ-DEMO-002', 1, 0]]);
    expect(r.rows[2]!.standing).toContain('narrowed by PD-DEMO-001, PD-DEMO-002');
  });

  it('reads a folder, counting tests and proofs as evidence, and says when nothing is scanned there', () => {
    const r = spec.forPath('./packages/ui/');
    expect(r.filesScanned).toBe(2);
    expect(r.rows.find((x) => x.id === 'REQ-DEMO-001')).toMatchObject({ citedBy: 1, evidencedBy: 1 });
    expect(pathText(spec.forPath('docs/spec'))).toContain('no file under packages/, apps/ or tools/');
  });
});

describe('spec command line', () => {
  it('reads valued flags in both forms, switches, and words', () => {
    const { words, flags } = parseArgs(['find', 'panel', '--limit', '3', '--domain=demo', '--json', '--title', 'a b']);
    expect(words).toEqual(['find', 'panel']);
    expect([...flags]).toEqual([['limit', '3'], ['domain', 'demo'], ['json', 'true'], ['title', 'a b']]);
  });
});
