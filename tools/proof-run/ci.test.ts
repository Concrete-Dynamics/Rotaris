/**
 * CI's side of the proof run (`tools/proof-run/ci.mjs`, `.github/workflows/ci.yml`): the commit a job tests, the proofs
 * the pull request's job plans, and the results on the run's page. The identity is read from a real repository whose
 * merge commit stands where GitHub's `refs/pull/N/merge` does — parents base and head, in that order — so what is held
 * here is what git answers, and every way the tested commit can differ from the event's pair is a refusal. The results
 * are held to the planned ids with the runner's own verdict, over results files written here, never a real proof.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REDIRECTING } from '../build-id/build-id.mjs';
import { PAGE_LINES, SEPARATE, bounded, checkResults, ciPlan, formatIdentity, formatPlanSummary, formatResults, gitIn, githubOutputs, identity, plannerArgs, readResults } from './ci.mjs';
import { UNFINISHED } from './run.mjs';

const IDENTITY = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@invalid', '-c', 'commit.gpgsign=false'];
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !REDIRECTING.includes(k)));

let repo = '';
let shallow = '';
const commits = { B: '', H: '', M: '', T: '', C: '' };
const run = (dir: string, ...args: string[]): string => {
  const r = spawnSync('git', ['-C', dir, ...IDENTITY, ...args], { encoding: 'utf8', env: ENV });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const git = (dir: string) => gitIn(dir, ENV);

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'rotaris-ci-identity-'));
  run(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'a.txt'), 'base\n');
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', 'base');
  commits.B = run(repo, 'rev-parse', 'HEAD');
  run(repo, 'checkout', '-q', '-b', 'feature');
  writeFileSync(join(repo, 'b.txt'), 'head\n');
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', 'head');
  commits.H = run(repo, 'rev-parse', 'HEAD');
  // main moves on after the event: C is the base a later integration would be made against.
  run(repo, 'checkout', '-q', 'main');
  writeFileSync(join(repo, 'c.txt'), 'later\n');
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', 'later');
  commits.C = run(repo, 'rev-parse', 'HEAD');
  // GitHub's test merge of the event: base B, head H, in that order.
  run(repo, 'checkout', '-q', '--detach', commits.B);
  run(repo, 'merge', '-q', '--no-ff', '-m', 'Merge H into B', commits.H);
  commits.M = run(repo, 'rev-parse', 'HEAD');
  commits.T = run(repo, 'rev-parse', 'HEAD^{tree}');
  shallow = mkdtempSync(join(tmpdir(), 'rotaris-ci-shallow-'));
  execFileSync('git', ['clone', '-q', '--depth', '1', '--branch', 'main', `file://${repo.replaceAll('\\', '/')}`, shallow], { env: ENV });
});
afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(shallow, { recursive: true, force: true });
});

const pullRequest = (over: { base?: string; head?: string } = {}) => ({
  number: 7,
  pull_request: { number: 7, base: { sha: over.base ?? commits.B, ref: 'main' }, head: { sha: over.head ?? commits.H, ref: 'feature' } },
});

describe('ci identity — the commit a job tests', () => {
  it('a pull request: HEAD is the event\'s commit, the test merge of exactly its base and head, its tree named', () => {
    const read = identity({ event: 'pull_request', sha: commits.M, payload: pullRequest(), git: git(repo) });
    expect(read.reasons).toEqual([]);
    expect(read.ok).toBe(true);
    expect(read.facts).toMatchObject({ event: 'pull_request', number: 7, commit: commits.M, tree: commits.T, parents: [commits.B, commits.H], base: commits.B, head: commits.H });
    const text = formatIdentity(read);
    for (const value of [commits.M, commits.T, commits.B, commits.H]) expect(text).toContain(`\`${value}\``);
    expect(text).toMatch(/^## The commit under test/);
  });

  it('refuses when the base moved since the event: the merge\'s first parent is not the event\'s base', () => {
    const read = identity({ event: 'pull_request', sha: commits.M, payload: pullRequest({ base: commits.C }), git: git(repo) });
    expect(read.ok).toBe(false);
    expect(read.reasons.join('\n')).toMatch(/first parent/);
  });

  it('refuses when the head changed: the merge\'s second parent is not the event\'s head', () => {
    const read = identity({ event: 'pull_request', sha: commits.M, payload: pullRequest({ head: commits.C }), git: git(repo) });
    expect(read.ok).toBe(false);
    expect(read.reasons.join('\n')).toMatch(/second parent/);
  });

  it('refuses a checkout of the bare head, which is no merge, and a HEAD that is not the event\'s commit', () => {
    run(repo, 'checkout', '-q', '--detach', commits.H);
    try {
      const bare = identity({ event: 'pull_request', sha: commits.H, payload: pullRequest(), git: git(repo) });
      expect(bare.ok).toBe(false);
      expect(bare.reasons.join('\n')).toMatch(/1 parent/);
      const other = identity({ event: 'pull_request', sha: commits.M, payload: pullRequest(), git: git(repo) });
      expect(other.reasons.join('\n')).toMatch(/HEAD is .* the event's commit is/);
    } finally {
      run(repo, 'checkout', '-q', '--detach', commits.M);
    }
  });

  it('refuses a payload without its base and head', () => {
    const read = identity({ event: 'pull_request', sha: commits.M, payload: { number: 7 }, git: git(repo) });
    expect(read.ok).toBe(false);
    expect(read.reasons.join('\n')).toMatch(/names no base or head/);
  });

  it('refuses a tree that is not the commit\'s: a file the checkout does not hold', () => {
    writeFileSync(join(repo, 'stray.txt'), 'x\n');
    try {
      const read = identity({ event: 'pull_request', sha: commits.M, payload: pullRequest(), git: git(repo) });
      expect(read.ok).toBe(false);
      expect(read.reasons.join('\n')).toMatch(/not clean: \?\? stray\.txt/);
    } finally {
      rmSync(join(repo, 'stray.txt'));
    }
  });

  it('refuses a shallow clone, whose history cannot show the parents', () => {
    const head = run(shallow, 'rev-parse', 'HEAD');
    const read = identity({ event: 'push', sha: head, payload: { before: commits.B, after: head, ref: 'refs/heads/main' }, git: git(shallow) });
    expect(read.ok).toBe(false);
    expect(read.reasons.join('\n')).toMatch(/shallow/);
  });

  it('a push: HEAD is the pushed commit, its predecessor named; a mismatch refuses', () => {
    const ok = identity({ event: 'push', sha: commits.M, payload: { before: commits.B, after: commits.M, ref: 'refs/heads/main' }, git: git(repo) });
    expect(ok).toMatchObject({ ok: true, facts: { base: commits.B, head: commits.M, ref: 'refs/heads/main' } });
    const off = identity({ event: 'push', sha: commits.M, payload: { before: commits.B, after: commits.C, ref: 'refs/heads/main' }, git: git(repo) });
    expect(off.reasons.join('\n')).toMatch(/pushed commit/);
  });

  it('a dispatch names its commit and tree; an event this workflow does not run on refuses', () => {
    expect(identity({ event: 'workflow_dispatch', sha: commits.M, payload: { ref: 'refs/heads/main' }, git: git(repo) })).toMatchObject({ ok: true, facts: { tree: commits.T } });
    expect(identity({ event: 'pull_request_target', sha: commits.M, payload: pullRequest(), git: git(repo) }).ok).toBe(false);
  });
});

describe('ci plan — the proofs a pull request\'s job runs', () => {
  const planJson = (over: Record<string, unknown> = {}) => JSON.stringify({
    base: commits.B, paths: [{ path: 'packages/ui/src/git-flow.ts' }], gate: ['pnpm check'], tests: [], proofs: ['git-proof'], manual: [], views: [], areas: ['git'],
    review: [], notes: [], unknown: [], citations: { unread: 'fixture' }, ...over,
  });
  const planner = (stdout: string, status = 0) => {
    const asked: string[] = [];
    return { asked, planner: (base: string) => { asked.push(base); return { status, stdout, stderr: '' }; } };
  };
  const plan = (p: ReturnType<typeof planner>['planner'], over: Record<string, unknown> = {}) =>
    ciPlan({ event: 'pull_request', payload: pullRequest(), git: git(repo), planner: p, platform: 'linux', packageBuilt: false, ...over });

  it('plans against the event\'s base, strictly, and hands the ids and prerequisites to the next steps', () => {
    const p = planner(planJson());
    const read = plan(p.planner);
    expect(p.asked).toEqual([commits.B]);
    expect(read).toMatchObject({ ok: true, ids: ['git-proof'], prerequisites: [], base: commits.B, separate: [] });
    expect(githubOutputs(read)).toBe('ids=git-proof\nbundle=false\nseparate=\nmanual=\n');
    expect(formatPlanSummary(read)).toContain('git-proof');
    expect(formatPlanSummary(read)).not.toContain('NOT checked here');
  });

  it('the planner it runs is verify:plan with --json --strict and the base by its full id', () => {
    expect(plannerArgs(commits.B).slice(1)).toEqual(['--json', '--strict', `--base=${commits.B}`]);
    expect(plannerArgs(commits.B)[0]).toMatch(/tools[\\/]verify-plan[\\/]plan\.mjs$/);
  });

  it('a proof needing the code-intelligence bundle asks the job to install it', () => {
    const read = plan(planner(planJson({ proofs: ['code-intel-proof'] })).planner);
    expect(githubOutputs(read)).toBe('ids=code-intel-proof\nbundle=true\nseparate=\nmanual=\n');
  });

  it('a plan naming no proof is green with nothing to run', () => {
    const read = plan(planner(planJson({ paths: [{ path: 'docs/README.md' }], proofs: [], areas: [] })).planner);
    expect(read).toMatchObject({ ok: true, ids: [] });
    expect(githubOutputs(read)).toBe('ids=\nbundle=false\nseparate=\nmanual=\n');
    expect(formatPlanSummary(read)).toContain('The plan names no proof, and asks for no review.');
  });

  it('linux-acceptance-proof is set apart, never run here: the rest runs, and the page owes it by a dispatch at H with tree T', () => {
    const read = plan(planner(planJson({ proofs: ['config-proof', 'linux-acceptance-proof'] })).planner);
    expect(read).toMatchObject({ ok: true, ids: ['config-proof'], separate: ['linux-acceptance-proof'], head: commits.H, tree: commits.T, number: 7, reasons: [] });
    expect(githubOutputs(read)).toBe('ids=config-proof\nbundle=false\nseparate=linux-acceptance-proof\nmanual=\n');
    const text = formatPlanSummary(read);
    expect(text).toContain('- `config-proof`');
    expect(text).toContain('### NOT checked here — required before the merge');
    expect(text).toContain('- `linux-acceptance-proof`');
    expect(text).toContain('`workflow_dispatch`');
    expect(text).toContain(`head H \`${commits.H}\``);
    expect(text).toContain(`tree must be T \`${commits.T}\``);
    expect(text).toContain('`package (linux-x86_64, development)`');
    expect(text).toContain('"The installed Debian package\'s acceptance criteria (ADR-0066)"');
    expect(text).toContain('it measures the Debian package `pnpm package` builds, installed');
    expect(text).toContain('`pnpm worktree:land --pr 7`');
    expect(text).toContain('the merge waits');
  });

  it('set apart even where a package was built, and when it is all the plan names', () => {
    const only = plan(planner(planJson({ proofs: ['linux-acceptance-proof'] })).planner, { packageBuilt: true });
    expect(only).toMatchObject({ ok: true, ids: [], separate: ['linux-acceptance-proof'] });
    expect(githubOutputs(only)).toBe('ids=\nbundle=false\nseparate=linux-acceptance-proof\nmanual=\n');
    expect(formatPlanSummary(only)).toContain('No proof runs here: the plan names only what is checked elsewhere');
    expect(formatPlanSummary(only)).toContain('NOT checked here');
  });

  it('no other exception: a different unsupported proof still refuses the job, and the set apart is exactly one id', () => {
    expect(SEPARATE).toEqual(['linux-acceptance-proof']);
    const other = plan(planner(planJson({ proofs: ['git-proof', 'portable-proof'] })).planner, { platform: 'win32' });
    expect(other).toMatchObject({ ok: false, ids: [] });
    expect(other.reasons.join('\n')).toMatch(/portable-proof: runs to its end on linux, darwin only, not win32/);
    expect(githubOutputs(other)).toBe('ids=\nbundle=false\nseparate=\nmanual=\n');
  });

  it('refuses a set-apart proof it cannot name a head for', () => {
    const headless = plan(planner(planJson({ proofs: ['linux-acceptance-proof'] })).planner, { payload: { number: 7, pull_request: { number: 7, base: { sha: commits.B } } } });
    expect(headless.ok).toBe(false);
    expect(headless.reasons.join('\n')).toMatch(/no head commit/);
  });

  it('refuses a review, a plan against another base, and an event that is no pull request', () => {
    const review = plan(planner(planJson({ review: [{ path: 'package.json', reason: 'workspace scripts or pins' }] }), 2).planner);
    expect(review).toMatchObject({ ok: false });
    expect(review.reasons.join('\n')).toContain('package.json: workspace scripts or pins');
    const elsewhere = plan(planner(planJson({ base: commits.C })).planner);
    expect(elsewhere.reasons.join('\n')).toMatch(/not the event's base/);
    const push = plan(planner(planJson()).planner, { event: 'push', payload: { before: commits.B, after: commits.M } });
    expect(push.reasons.join('\n')).toMatch(/pull request/);
    expect(githubOutputs(review)).toBe('ids=\nbundle=false\nseparate=\nmanual=\n');
  });

  it('a manual entry the plan names is never run here, and is named for a person without failing the job', () => {
    const read = plan(planner(planJson({ proofs: ['git-proof'], manual: ['live-run'] })).planner);
    expect(read).toMatchObject({ ok: true, ids: ['git-proof'], manual: ['live-run'] });
    expect(githubOutputs(read)).toBe('ids=git-proof\nbundle=false\nseparate=\nmanual=live-run\n');
    expect(formatPlanSummary(read)).toContain('### NOT run here — manual');
    expect(formatPlanSummary(read)).toContain('- `live-run`');
  });

  it('refuses an incomplete plan, a planner that failed, and a plan naming a proof never run unattended', () => {
    expect(plan(planner('{"proofs": [').planner)).toMatchObject({ ok: false, reasons: [expect.stringMatching(/unreadable/)] });
    expect(plan(planner(JSON.stringify({ proofs: ['git-proof'] })).planner)).toMatchObject({ ok: false, reasons: [expect.stringMatching(/incomplete/)] });
    expect(plan(planner('', 1).planner)).toMatchObject({ ok: false, reasons: [expect.stringMatching(/exited 1/)] });
    expect(plan(planner(planJson({ proofs: ['ui-audit'] })).planner)).toMatchObject({ ok: false, reasons: [expect.stringMatching(/never run unattended: ui-audit/)] });
  });

  it('bounds what the page lists: a refusal with many reasons names the first and counts the rest', () => {
    const review = Array.from({ length: PAGE_LINES + 5 }, (_, i) => ({ path: `x/${i}.ts`, reason: 'unmapped path' }));
    const text = formatPlanSummary(plan(planner(planJson({ review, unknown: review.map((r) => r.path) }), 2).planner));
    expect(text).toContain('- x/0.ts: unmapped path');
    expect(text).not.toContain(`- x/${PAGE_LINES + 4}.ts`);
    expect(text).toMatch(/… \d+ more \(the step's log holds them all\)/);
    expect(bounded(['a', 'b', 'c'], 2)).toEqual(['a', 'b', '… 1 more (the step\'s log holds them all)']);
    expect(bounded(['a'], 2)).toEqual(['a']);
  });

  it('refuses to plan a tree that is not the commit\'s', () => {
    writeFileSync(join(repo, 'stray.txt'), 'x\n');
    try {
      expect(plan(planner(planJson()).planner).reasons.join('\n')).toMatch(/not clean/);
    } finally {
      rmSync(join(repo, 'stray.txt'));
    }
  });
});

describe('ci results — the run held to the ids the plan step named', () => {
  const green = (id: string) => ({ id, status: 0, signal: null, durationMs: 60_000 });
  const run = (over: Record<string, unknown> = {}) => ({ planned: ['git-proof'], interrupted: null, partial: false, owed: [], complete: true, jobs: 1, wallMs: 60_000, results: [green('git-proof')], ...over });

  it('every planned proof once, green, uninterrupted: green, with its table', () => {
    const check = checkResults(run(), ['git-proof']);
    expect(check).toEqual({ ok: true, reasons: [] });
    const text = formatResults(run(), check);
    expect(text).toContain('| `git-proof` | green | 60s |');
    expect(text).toContain('1 green in 60s, 1 at a time');
  });

  it('nothing planned and no results: green, nothing was owed', () => {
    expect(checkResults(null, [])).toEqual({ ok: true, reasons: [] });
  });

  it('no results file where a proof was planned, and an unreadable one, are not green', () => {
    expect(checkResults(null, ['git-proof'])).toMatchObject({ ok: false, reasons: [expect.stringMatching(/no results/)] });
    expect(checkResults(null, ['git-proof'], 'the results file is unreadable')).toMatchObject({ ok: false });
    expect(checkResults({ results: 'none' }, ['git-proof'])).toMatchObject({ ok: false, reasons: [expect.stringMatching(/no list of results/)] });
  });

  it('an interrupted run is not green: a partial one and an empty one alike', () => {
    const partial = checkResults(run({ planned: ['git-proof', 'directive-proof'], interrupted: 'SIGTERM' }), ['git-proof', 'directive-proof']);
    expect(partial.ok).toBe(false);
    expect(partial.reasons.join('\n')).toMatch(/interrupted by SIGTERM[\s\S]*no result for directive-proof/);
    expect(checkResults(run({ interrupted: 'SIGINT', results: [] }), ['git-proof']).ok).toBe(false);
  });

  it('a missing, a red, a repeated, an unplanned and a malformed result are each not green', () => {
    expect(checkResults(run({ planned: ['git-proof', 'layout-proof'] }), ['git-proof', 'layout-proof']).reasons).toEqual(['no result for layout-proof']);
    const red = run({ results: [{ id: 'git-proof', status: 1, signal: null, durationMs: 10_000 }] });
    expect(checkResults(red, ['git-proof']).reasons).toEqual(['red: git-proof']);
    expect(formatResults(red, checkResults(red, ['git-proof']))).toContain('| `git-proof` | RED | 10s (exit 1) |');
    expect(checkResults(run({ results: [green('git-proof'), green('git-proof')] }), ['git-proof']).reasons).toEqual(['more than one result for git-proof']);
    expect(checkResults(run({ results: [green('git-proof'), green('layout-proof')] }), ['git-proof']).reasons).toEqual(['a result for what was not planned: layout-proof']);
    expect(checkResults(run({ results: [{ id: 'git-proof', status: 0 }] }), ['git-proof']).reasons).toEqual(['a malformed result: git-proof']);
  });

  it('only an explicit null says the run was not interrupted: a missing, boolean or other value is not green', () => {
    expect(checkResults(run({ interrupted: null }), ['git-proof']).ok).toBe(true);
    const silent: Record<string, unknown> = run();
    delete silent['interrupted'];
    for (const r of [silent, run({ interrupted: false }), run({ interrupted: true }), run({ interrupted: 0 }), run({ interrupted: '' })]) {
      expect(checkResults(r, ['git-proof']), JSON.stringify(r['interrupted'])).toMatchObject({ ok: false, reasons: [expect.stringMatching(/interrupted/)] });
    }
    expect(checkResults(run({ interrupted: 'SIGTERM' }), ['git-proof'])).toMatchObject({ ok: false, reasons: [expect.stringMatching(/interrupted by SIGTERM/)] });
  });

  it('a run killed before its end (its file written mid-run) is not green, however green its results', () => {
    const check = checkResults(run({ interrupted: UNFINISHED, complete: false }), ['git-proof']);
    expect(check).toMatchObject({ ok: false, reasons: [expect.stringMatching(/did not reach its end/)] });
  });

  it('a PARTIAL run, one owing proofs to another host, or one silent on either, is not green', () => {
    expect(checkResults(run({ partial: true }), ['git-proof']).reasons).toEqual(['the run is PARTIAL (a scenario selection or the smoke): not a pass of the whole suites']);
    expect(checkResults(run({ owed: [{ id: 'portable-proof', platforms: ['linux', 'darwin'] }] }), ['git-proof']).reasons).toEqual(['owed on another host, not run: portable-proof']);
    const silent: Record<string, unknown> = run();
    delete silent['partial'];
    delete silent['owed'];
    expect(checkResults(silent, ['git-proof']).reasons).toEqual(['the results file does not say whether the run was partial', 'the results file does not say what was owed on another host']);
  });

  it('a run green in every reading that does not call itself complete is not green', () => {
    expect(checkResults(run({ complete: false }), ['git-proof']).reasons).toEqual(['the run does not call itself complete']);
  });

  it('a systemic red is named as one not re-run alone, and stays red', () => {
    const systemic = run({ planned: ['git-proof', 'layout-proof'], results: [{ id: 'git-proof', status: 1, signal: null, durationMs: 1_000, systemic: true }, { id: 'layout-proof', status: 1, signal: null, durationMs: 1_000, systemic: true }] });
    const check = checkResults(systemic, ['git-proof', 'layout-proof']);
    expect(check.reasons).toEqual(['red: git-proof, layout-proof']);
    expect(formatResults(systemic, check)).toContain('(systemic: not re-run alone)');
  });

  it('a run that planned other ids than the plan step, or does not say, is not green', () => {
    expect(checkResults(run({ planned: ['layout-proof'], results: [green('layout-proof')] }), ['git-proof']).reasons)
      .toEqual(['the run planned layout-proof, the plan step git-proof', 'no result for git-proof', 'a result for what was not planned: layout-proof']);
    const silent: Record<string, unknown> = run();
    delete silent['planned'];
    expect(checkResults(silent, ['git-proof']).reasons).toEqual(['the results file does not say what it planned']);
  });

  it('the command: exit 0 only for a whole green run, exit 1 for a missing file, a missing id or a broken file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rotaris-ci-results-'));
    const file = join(dir, 'results.json');
    const env = Object.fromEntries(Object.entries(ENV).filter(([k]) => !k.startsWith('GITHUB_')));
    const results = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, 'ci.mjs'), 'results', ...args], { encoding: 'utf8', env }).status;
    try {
      expect(results('git-proof', `--results=${file}`)).toBe(1);
      expect(results(`--results=${file}`)).toBe(0);
      writeFileSync(file, JSON.stringify(run()));
      expect(results('git-proof', `--results=${file}`)).toBe(0);
      expect(results('git-proof', 'layout-proof', `--results=${file}`)).toBe(1);
      expect(readResults(file)).toMatchObject({ problem: null });
      writeFileSync(file, '{"planned": [');
      expect(readResults(file)).toEqual({ run: null, problem: 'the results file is unreadable' });
      expect(results('git-proof', `--results=${file}`)).toBe(1);
      // An id is a plain name; anything else is a usage error, not a result.
      expect(results('git-proof;x', `--results=${file}`)).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
