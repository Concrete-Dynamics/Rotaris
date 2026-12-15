import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

/*
 * `pnpm lint` runs three groups side by side (`pnpm dev-time parallel`): `lint:records` (the record checks),
 * `lint:ui` (the design-language checks) and `lint:eslint`. Its eslint runs with a heap bound of its own (R-079, R-091;
 * docs/archive/defects/the-ci-gates-lint-runs-out-of-javascript-heap-at-nodes-default-heap-limit.md).
 * One `eslint .` holds every type-aware program (`projectService`) and import-x/no-cycle's whole module graph at once:
 * measured 2026-11-04 at 3,945 MB after a mark-compact against Node's default limit of 4,192 MB on a 16 GB host, and on
 * CI's windows-latest runner it crossed that limit and died before a single test ran. The bound is set on the eslint
 * process itself, so the local gate and CI both carry it, and it is not left to an environment variable
 * a runner may or may not export.
 */
const repo = fileURLToPath(new URL('..', import.meta.url));
const ESLINT_BIN = 'node_modules/eslint/bin/eslint.js';
/** Twice the default limit the lint ran out at: headroom over the measured 3.9 GB, within the runner's 16 GB. */
const MIN_HEAP_MB = 8192;

const scripts = (JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
const lint = scripts['lint:eslint'] ?? '';
const inGroups = (name: string): string[] => (scripts[name] ?? '').split('&&').map((s) => s.trim());

describe('pnpm lint — the groups it runs side by side, none dropped (the gate keeps its strength)', () => {
  it('runs lint:records, lint:ui and lint:eslint, and nothing else', () => {
    expect(scripts['lint']).toMatch(/^node tools\/dev-time\/cli\.mjs run --quiet gate:lint -- node tools\/dev-time\/cli\.mjs parallel lint:records lint:ui lint:eslint$/);
  });

  it('keeps every record and UI-language check the single chain held, each in one group', () => {
    const records = [
      'node tools/check-line-endings.mjs',
      'node tools/check-conflict-markers.mjs',
      'node tools/check-request-log.mjs',
      'node tools/check-directive-register.mjs',
      'node tools/check-record-links.mjs',
      'node tools/check-doc-budget.mjs',
      'node tools/check-research-guides.mjs',
      'node tools/proof-registry/generate.mjs --check',
      'node tools/check-open-question-claims.mjs',
      'node tools/archive/migrate.mjs --check',
      'node tools/requirement-coverage/coverage.mjs --check',
    ];
    const ui = ['node tools/check-theme-colours.mjs', 'node tools/check-ui-language.mjs', 'node tools/check-plural-markers.mjs', 'node tools/check-timeline-vocabulary.mjs'];
    expect(inGroups('lint:records')).toEqual(expect.arrayContaining(records));
    expect(inGroups('lint:ui')).toEqual(expect.arrayContaining(ui));
  });

  it('writes nothing the other groups read: every check in the record and UI groups is a read-only check', () => {
    const writing = [...inGroups('lint:records'), ...inGroups('lint:ui')].filter((s) => /--write\b/.test(s));
    expect(writing).toEqual([]);
  });
});

describe('pnpm lint:eslint — eslint runs with a heap bound above its measured need (R-079, R-091)', () => {
  it('runs eslint under node with an explicit --max-old-space-size of at least 8192 MB', () => {
    const stage = /^node --max-old-space-size=(\d+) node_modules\/eslint\/bin\/eslint\.js \. --max-warnings 0$/.exec(lint);
    expect(stage, `pnpm lint:eslint: ${lint}`).not.toBeNull();
    expect(Number(stage?.[1])).toBeGreaterThanOrEqual(MIN_HEAP_MB);
  });

  it('no group runs a bare `eslint`, which would take the default heap again', () => {
    const bare = ['lint', 'lint:records', 'lint:ui', 'lint:eslint'].flatMap(inGroups).filter((s) => /^eslint\b/.test(s));
    expect(bare).toEqual([]);
  });

  it('the file it runs is eslint\'s own command-line entry, so an upgrade that moves it fails here rather than in the gate', () => {
    expect(existsSync(join(repo, ESLINT_BIN))).toBe(true);
    const manifest = JSON.parse(readFileSync(join(repo, 'node_modules/eslint/package.json'), 'utf8')) as { bin: Record<string, string> };
    expect(join('node_modules/eslint', manifest.bin['eslint'] ?? '')).toBe(join(ESLINT_BIN));
  });
});
