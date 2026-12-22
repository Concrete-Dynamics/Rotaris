import { describe, expect, it, vi } from 'vitest';
import { globSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Mock hygiene, as `vitest.config.ts` sets it (R-091, hardening F1): nothing a test stubs outlives it. The first case
 * stubs an environment variable and a global, spies on a method and calls a mock; the second, which runs after it in
 * the same file, finds each undone. Without `restoreMocks`, `clearMocks`, `unstubEnvs` and `unstubGlobals` every
 * assertion of the second case fails, which is how a stub left in one test once reached the next unseen.
 */

const target = { answer: (): number => 42 };
const recorder = vi.fn();
const ENV = 'ROTARIS_TEST_MOCK_HYGIENE';
const GLOBAL = '__rotarisTestMockHygiene';

describe('mock hygiene between the tests of one file (vitest.config.ts)', () => {
  it('stubs, spies and calls', () => {
    vi.stubEnv(ENV, 'stubbed');
    vi.stubGlobal(GLOBAL, 'stubbed');
    vi.spyOn(target, 'answer').mockReturnValue(7);
    recorder('called');
    expect(process.env[ENV]).toBe('stubbed');
    expect((globalThis as Record<string, unknown>)[GLOBAL]).toBe('stubbed');
    expect(target.answer()).toBe(7);
    expect(recorder).toHaveBeenCalledTimes(1);
  });

  it('finds every stub undone, every spy restored and every call cleared', () => {
    expect(process.env[ENV]).toBeUndefined();
    expect(GLOBAL in globalThis).toBe(false);
    expect(target.answer()).toBe(42);
    expect(vi.isMockFunction(target.answer)).toBe(false);
    expect(recorder).not.toHaveBeenCalled();
  });
});

/**
 * A suite started by `git rebase --exec` or a hook inherits GIT_DIR, which `git -C <scratch>` obeys over its own folder:
 * on 2026-12-22 the fixtures' commits and pushes went to this repository and its remote. The configuration drops the
 * redirecting variables before a worker starts.
 */
describe('no test inherits the repository of an enclosing git process (vitest.config.ts)', () => {
  it('loading the configuration drops every redirecting variable', async () => {
    const { REDIRECTING } = await import('./build-id/build-id.mjs');
    for (const name of REDIRECTING) vi.stubEnv(name, '/nowhere');
    vi.resetModules();
    await import('../vitest.config.js');
    expect(REDIRECTING).toContain('GIT_DIR');
    expect(REDIRECTING.filter((name) => process.env[name] !== undefined)).toEqual([]);
  });
});

/**
 * CI's gate runs the suite once, as `pnpm test:coverage` (.github/workflows/ci.yml, 2026-12-15): that run stands for
 * `pnpm check`'s test stage only while it is the same run with coverage on — the same wrapper, the same `vitest run`, no
 * filter, no other flag — and while the floor it fails below is held where the plan of that day measured it. The floor
 * only rises: a figure below these is a lowered gate.
 */
describe('the measured run is the test stage plus coverage (package.json, vitest.config.ts)', () => {
  it('test:coverage is test with --coverage and nothing else', async () => {
    const scripts = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: Record<string, string> }).scripts;
    const test = /^node tools\/dev-time\/cli\.mjs run --quiet gate:test -- (vitest run)$/.exec(scripts['test'] ?? '');
    const measured = /^node tools\/dev-time\/cli\.mjs run --quiet other:test-coverage -- (vitest run) --coverage$/.exec(scripts['test:coverage'] ?? '');
    expect(test?.[1], scripts['test']).toBe('vitest run');
    expect(measured?.[1], scripts['test:coverage']).toBe(test?.[1]);
  });

  it('the floor is at least lines 75, functions 64, branches 64, statements 71, and fails a run below it', async () => {
    const { default: config } = await import('../vitest.config.js');
    const thresholds = (config as { test?: { coverage?: { thresholds?: Record<string, unknown> } } }).test?.coverage?.thresholds ?? {};
    expect(thresholds['lines']).toBeGreaterThanOrEqual(75);
    expect(thresholds['functions']).toBeGreaterThanOrEqual(64);
    expect(thresholds['branches']).toBeGreaterThanOrEqual(64);
    expect(thresholds['statements']).toBeGreaterThanOrEqual(71);
    expect(thresholds['perFile']).toBeUndefined();
  });
});

/**
 * Three projects (`vitest.config.ts`): the unit suites in shared workers, every other parallel file isolated, and the
 * real-process suites after both, one file at a time on a host with fewer than eight cores and half the cores' worth
 * above that (`realProcessWorkers`). What is held here is the split, read from the files on disk: a file in no project
 * would never run, one in two would run twice, and a file that replaces modules in a shared worker may test the
 * module it meant to replace.
 */
describe('every test file belongs to exactly one project (vitest.config.ts)', () => {
  interface Project { test: { name: string; include: string[]; exclude: string[]; isolate?: boolean; fileParallelism?: boolean; maxWorkers?: number; sequence?: { groupOrder?: number } } }
  const root = fileURLToPath(new URL('..', import.meta.url));
  const skip = (name: string): boolean => ['node_modules', 'dist', 'out'].includes(name);
  const filesOf = (patterns: readonly string[]): string[] => globSync([...patterns], { cwd: root, exclude: skip }).map((f) => f.replaceAll('\\', '/'));
  const projectsOf = async (): Promise<Project[]> => {
    const { default: config } = await import('../vitest.config.js');
    return (config as { test?: { projects?: Project[] } }).test?.projects ?? [];
  };
  const collected = (p: Project): string[] => {
    const out = new Set(filesOf(p.test.exclude.filter((e) => !e.startsWith('**/'))));
    return [...new Set(filesOf(p.test.include))].filter((f) => !out.has(f)).sort();
  };

  it('collects every test file on disk once: none left out, none twice', async () => {
    const projects = await projectsOf();
    expect(projects.map((p) => p.test.name)).toEqual(['shared', 'parallel', 'real-process']);
    const all = filesOf(['packages/**/*.test.ts', 'apps/**/*.test.ts', 'tools/**/*.test.ts']).sort();
    expect(all.length).toBeGreaterThan(700);
    expect(projects.flatMap(collected).sort()).toEqual(all);
  });

  it('shares a worker only between files that replace no module', async () => {
    const { replacesModules } = await import('../vitest.config.js');
    const [shared, parallel, real] = (await projectsOf()) as [Project, Project, Project];
    expect([shared, parallel, real].map((p) => p.test.isolate ?? true)).toEqual([false, true, true]);
    expect(collected(shared).filter((f) => replacesModules(readFileSync(join(root, f), 'utf8')))).toEqual([]);
    expect(collected(parallel)).toContain('packages/platform/src/instance-order.test.ts');
    for (const call of ["vi.mock('node:fs')", 'vi.doMock("./x.js")', 'vi.hoisted(() => 1)', 'vi.resetModules()', "vi\n  .mock('./x.js')"]) expect(replacesModules(call), call).toBe(true);
    for (const call of ['vi.fn()', "vi.spyOn(fs, 'x')", 'vi.mocked(f)', 'navi.mockery()']) expect(replacesModules(call), call).toBe(false);
  });

  /*
   * A shared worker evaluates a module once. A helper imported from another test file brings that file's tests along the
   * first time and nothing the second, and so does a support module that registers a hook as it loads: 13 tests of
   * `packages/hooks` came and went with the order of the files, every run green (2026-12-22).
   */
  it('lets no test file import another, and no support module of a shared suite register a hook as it loads', () => {
    const importing = filesOf(['packages/**/*.test.ts', 'apps/**/*.test.ts', 'tools/**/*.test.ts'])
      .filter((f) => /^(?:import|export)\b[^;]*\bfrom\s+['"]\.{1,2}\/[^'"]*\.test\.(?:js|ts)['"]/m.test(readFileSync(join(root, f), 'utf8')));
    expect(importing).toEqual([]);
    const registering = filesOf(['packages/**/*.test-support.ts', 'apps/desktop/src/**/*.test-support.ts'])
      .filter((f) => /^(?:before|after)(?:Each|All)\(|^(?:describe|it|test)\b[.(]/m.test(readFileSync(join(root, f), 'utf8')));
    expect(registering).toEqual([]);
  });

  it('is what the overlapped gate runs, each project once (tools/dev-time)', async () => {
    const { GATE_OVERLAP, TEST_PARTS } = await import('./dev-time/dev-time.mjs');
    const parts = GATE_OVERLAP.flat().filter((name) => name.startsWith('test'));
    expect(parts).toEqual(Object.keys(TEST_PARTS));
    expect(parts.flatMap((name) => TEST_PARTS[name] ?? []).sort()).toEqual((await projectsOf()).map((p) => p.test.name).sort());
    // The suites that read what the host has done run with nothing beside them, and last.
    expect(GATE_OVERLAP.at(-1)).toEqual(['test-real-process']);
  });

  it('runs the real-process suites after the others, and every listed path names a file', async () => {
    const { REAL_PROCESS_SUITES, realProcessWorkers, unitWorkers } = await import('../vitest.config.js');
    for (const pattern of REAL_PROCESS_SUITES) expect(filesOf([pattern]).length, pattern).toBeGreaterThan(0);
    const [shared, parallel, real] = (await projectsOf()) as [Project, Project, Project];
    expect(real.test.include).toEqual([...REAL_PROCESS_SUITES]);
    // One file at a time below eight cores (the hosted runners' four among them), half the cores above.
    expect([1, 2, 4, 7].map(realProcessWorkers)).toEqual([1, 1, 1, 1]);
    expect([8, 16, 24].map(realProcessWorkers)).toEqual([4, 8, 12]);
    const workers = realProcessWorkers(availableParallelism());
    expect(real.test.maxWorkers).toBe(workers);
    expect(real.test.fileParallelism).toBe(workers > 1);
    expect([1, 4, 7, 8, 24].map(unitWorkers)).toEqual([undefined, undefined, undefined, 4, 12]);
    for (const p of [shared, parallel]) expect(real.test.sequence?.groupOrder ?? 0).toBeGreaterThan(p.test.sequence?.groupOrder ?? 0);
  });
});
