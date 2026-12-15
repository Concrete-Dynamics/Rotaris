// `pnpm worktree:land` — a branch's readiness for its pull request, end to end against a scratch repository: real
// git, GitHub answered by a fake that serves GET reads only, and the remote inspected after every case. Nothing here
// may move `main`, push, rebase, remove a worktree or run a gate or a proof suite.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DISABLE_ENV, HOME_ENV, readRecords } from '../dev-time/dev-time.mjs';
import { parseLandArgs, runLand } from './land.mjs';
import { ACCEPTANCE_JOB, ACCEPTANCE_STEP, DISPATCH_PROOF, REQUIRED_JOBS, REQUIRED_WORKFLOW_PATH } from './pr.mjs';
import { addWorktree, gitIn, gitOk, removeRepo, scratchRepo, testDeps, type ScratchRepo } from './scratch.test-support.js';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'land.mjs');
const GITHUB_URL = 'https://github.com/Concrete-Dynamics/Rotaris.git';
const REPO = 'Concrete-Dynamics/Rotaris';
const [GATE, PROOFS] = REQUIRED_JOBS as [string, string];
const NO_CI = `no run of ${REQUIRED_WORKFLOW_PATH} for the pull_request event`;

let repo: ScratchRepo | null = null;
/**
 * The wrapper runs in this process and its fetch records itself (R-075), so the capture is switched off for the
 * whole file — no test may append to the operator's store. The one test that reads records sets its own home.
 */
let priorDisable: string | undefined;
beforeEach(() => {
  priorDisable = process.env[DISABLE_ENV];
  process.env[DISABLE_ENV] = '1';
});
afterEach(() => {
  if (priorDisable === undefined) delete process.env[DISABLE_ENV];
  else process.env[DISABLE_ENV] = priorDisable;
  if (repo !== null) {
    removeRepo(repo);
    repo = null;
  }
});

/** Every ref the bare origin holds, with its object: the proof that a run wrote nothing there. */
function originRefs(scratch: ScratchRepo): string {
  return gitOk(scratch.origin, 'for-each-ref', '--format=%(refname) %(objectname)');
}

/** The handoff: one heading, then exactly the four labelled lines, closing the run. */
function expectHandoff(log: string[]): void {
  const lines = log.join('\n').split('\n');
  const at = lines.indexOf('worktree:land: handoff');
  expect(at).toBeGreaterThanOrEqual(0);
  expect(lines.slice(at)).toEqual([
    'worktree:land: handoff',
    expect.stringMatching(/^ {2}Zustand: /),
    expect.stringMatching(/^ {2}Beweise: /),
    expect.stringMatching(/^ {2}Offen: /),
    expect.stringMatching(/^ {2}Nächster Schritt: /),
  ]);
}

/** A branch worktree with one commit of its own over the scratch repository's `main`. */
function branchWithWork(scratch: ScratchRepo, branch = 'feat/x'): string {
  const tree = join(scratch.base, 'wt');
  addWorktree(scratch, branch, tree);
  scratch.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
  return tree;
}

describe('worktree:land — the arguments', () => {
  it('parses --pr, --worktree and --help, and sets the removed landing flags apart', () => {
    expect(parseLandArgs([])).toEqual({ pr: null, worktree: null, help: false, removed: [], unknown: [] });
    expect(parseLandArgs(['--pr', '12']).pr).toBe(12);
    expect(parseLandArgs(['--pr=7']).pr).toBe(7);
    expect(parseLandArgs(['--worktree=/x/y']).worktree).toBe('/x/y');
    expect(parseLandArgs(['--worktree', 'rel']).worktree).toBe('rel');
    expect(parseLandArgs(['--help']).help).toBe(true);
    expect(parseLandArgs(['--skip-proofs', '--reviewed', '--keep', '--max-attempts=3']).removed).toEqual([
      '--skip-proofs',
      '--reviewed',
      '--keep',
      '--max-attempts',
    ]);
    expect(parseLandArgs(['--max-attempts', '2']).removed).toEqual(['--max-attempts']);
    expect(parseLandArgs(['--pr']).unknown).toEqual(['--pr (missing value)']);
    expect(parseLandArgs(['--pr=0']).unknown).toEqual(['--pr (not a pull request number: 0)']);
    expect(parseLandArgs(['--pr', 'x1']).unknown).toEqual(['--pr (not a pull request number: x1)']);
    expect(parseLandArgs(['--worktree=']).unknown).toEqual(['--worktree (missing value)']);
    expect(parseLandArgs(['--force', 'main']).unknown).toEqual(['--force', 'main']);
  });

  it('refuses every removed landing flag with the usage code, before reading anything', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo);
    const before = originRefs(repo);
    for (const flag of ['--skip-proofs', '--reviewed', '--keep', '--max-attempts=3']) {
      const { deps, calls, log } = testDeps();
      expect(runLand({ argv: [flag], cwd: tree, deps })).toBe(2);
      expect(log.join('\n')).toContain(`${flag.replace(/=.*$/, '')} is gone`);
      expect(log.join('\n')).toContain('no bypass');
      expect(calls.plan).toEqual([]);
      expect(calls.gh).toEqual([]);
    }
    const { deps } = testDeps();
    expect(runLand({ argv: ['--nope'], cwd: tree, deps })).toBe(2);
    expect(runLand({ argv: ['--pr=abc'], cwd: tree, deps })).toBe(2);
    expect(originRefs(repo)).toBe(before);
  });

  it('answers --help through the script itself, naming no push to main', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('pnpm worktree:land');
    expect(r.stdout).toContain('--pr <number>');
    expect(r.stdout).toContain('docs/development/workflow.md');
    expect(r.stdout).not.toContain('HEAD:main');
  });
});

describe('worktree:land — before the pull request', () => {
  it('reads a clean branch on the current origin/main as ready, and prints — never runs — the publication', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo);
    const head = gitOk(tree, 'rev-parse', 'HEAD');
    const before = originRefs(repo);
    const worktreesBefore = gitOk(repo.primary, 'worktree', 'list', '--porcelain');
    const { deps, calls, log } = testDeps({
      plan: (files) => {
        calls.plan.push(files);
        return { proofs: ['layout-proof'], review: [], unknown: [] };
      },
    });
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    const text = log.join('\n');
    expect(calls.plan).toEqual([['b.txt']]);
    expect(calls.gh).toEqual([]);
    expect(text).toContain(`feat/x at ${head.slice(0, 7)} is ready for a pull request against main`);
    expect(text).toContain('layout-proof');
    expect(text).toContain('no gate or proof suite ran here');
    expect(text).toContain('Nächster Schritt: git push -u origin feat/x (a normal push, never a force)');
    expect(text).toContain('gh pr create --base main --head feat/x');
    expect(text).toContain('pnpm worktree:land --pr <number>');
    expectHandoff(log);
    // Nothing was published, rebased or removed.
    expect(originRefs(repo)).toBe(before);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(gitOk(repo.primary, 'worktree', 'list', '--porcelain')).toBe(worktreesBefore);
    expect(existsSync(tree)).toBe(true);
    expect(repo.subjects('main')).toEqual(['fixture']);
  });

  it('refuses a tree with uncommitted changes, before any fetch or plan', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo);
    writeFileSync(join(tree, 'scratch.txt'), 'x\n');
    const { deps, calls, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    expect(log.join('\n')).toContain('uncommitted changes');
    expect(log.join('\n')).toContain('scratch.txt');
    expect(calls.plan).toEqual([]);
    expect(existsSync(join(tree, 'scratch.txt'))).toBe(true);
  });

  it('refuses a detached head, main itself, and a rebase in progress', () => {
    repo = scratchRepo();
    const { deps, log } = testDeps();
    const detached = join(repo.base, 'detached');
    gitOk(repo.primary, 'worktree', 'add', '--detach', detached, 'main');
    expect(runLand({ argv: [], cwd: detached, deps })).toBe(1);
    expect(runLand({ argv: [], cwd: repo.primary, deps })).toBe(1);
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'fix/conflict', tree);
    repo.commit(tree, 'their line', { 'a.txt': 'one\nTWO\nthree\n' });
    repo.commit(repo.primary, 'our line', { 'a.txt': 'one\nALSO\nthree\n' });
    expect(repo.git(tree, 'rebase', 'main').status).not.toBe(0);
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    repo.git(tree, 'rebase', '--abort');
    const text = log.join('\n');
    expect(text).toContain('HEAD is detached');
    expect(text).toContain("'main' is the pull request's target");
    expect(text).toContain('rebase is in progress');
  });

  it('stops on a stale base and names the conflict, without rebasing anything', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'fix/conflict', tree);
    const head = repo.commit(tree, 'their line', { 'a.txt': 'one\nTWO\nthree\n' });
    repo.commit(repo.primary, 'our line', { 'a.txt': 'one\nALSO\nthree\n' });
    repo.push(repo.primary);
    const { deps, calls, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    const text = log.join('\n');
    expect(text).toContain('origin/main moved');
    expect(text).toContain('conflicts with origin/main in');
    expect(text).toContain('a.txt');
    expect(text).toContain('git rebase origin/main');
    expect(text).not.toContain('worktree:land: handoff');
    expect(calls.plan).toEqual([]);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(gitOk(tree, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('fix/conflict');
    expect(gitOk(tree, 'status', '--porcelain')).toBe('');
    expect(repo.subjects('main')).toEqual(['our line', 'fixture']);
  });

  it('advises a merge, never a rebase, when the stale branch is already published', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo);
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/x');
    repo.commit(repo.primary, 'main moved', { 'c.txt': 'c\n' });
    repo.push(repo.primary);
    const { deps, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    const text = log.join('\n');
    expect(text).toContain('merges cleanly');
    expect(text).toContain('git merge origin/main');
    expect(text).not.toContain('git rebase origin/main');
  });

  it('stops for the review verify:plan asks for, and for an unmapped path — no flag stands in for either', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo);
    const reviewed = testDeps({
      plan: () => ({ proofs: [], review: [{ path: 'package.json', reason: 'workspace scripts or pins' }], unknown: [] }),
    });
    expect(runLand({ argv: [], cwd: tree, deps: reviewed.deps })).toBe(1);
    expect(reviewed.log.join('\n')).toContain('package.json — workspace scripts or pins');
    expect(reviewed.log.join('\n')).toContain('not ready');
    // Only the plan's own mapping turns CI's proofs job green; a written vote is never offered as the way out.
    expect(reviewed.log.join('\n')).toContain('resolved only in the plan itself: map the path to the suites it owes in tools/verify-plan/map.mjs');
    expect(reviewed.log.join('\n')).not.toMatch(/resolved by .*reviewer vote|binds path, reason/);
    expect(runLand({ argv: ['--reviewed'], cwd: tree, deps: reviewed.deps })).toBe(2);
    const unmapped = testDeps({ plan: () => ({ proofs: [], review: [], unknown: ['b.txt'] }) });
    expect(runLand({ argv: [], cwd: tree, deps: unmapped.deps })).toBe(1);
    expect(unmapped.log.join('\n')).toContain('b.txt — unmapped');
    const unread = testDeps({
      plan: () => {
        throw new Error('the planner failed');
      },
    });
    expect(runLand({ argv: [], cwd: tree, deps: unread.deps })).toBe(1);
    expect(unread.log.join('\n')).toContain('the planner failed');
  });

  it('names a rename by both of its paths to the planner', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'tool/rename', tree);
    gitOk(tree, 'mv', 'a.txt', 'moved.txt');
    gitOk(tree, 'commit', '-q', '-m', 'move it');
    const { deps, calls } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    expect(calls.plan).toEqual([['a.txt', 'moved.txt']]);
  });

  it('stops when the published branch is not an ancestor of HEAD — published history is never rewritten', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo);
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/x');
    gitOk(tree, 'commit', '-q', '--amend', '-m', 'the branch work, rewritten');
    const before = originRefs(repo);
    const { deps, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    const text = log.join('\n');
    expect(text).toContain('is not an ancestor of HEAD');
    expect(text).toContain('new branch');
    expect(text).not.toMatch(/--force|push -f/);
    expect(originRefs(repo)).toBe(before);
  });

  it('names a normal push when the published branch is behind HEAD', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo);
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/x');
    repo.commit(tree, 'more work', { 'd.txt': 'd\n' });
    const { deps, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    expect(log.join('\n')).toContain('Nächster Schritt: git push origin feat/x (a fast-forward of the published branch, never a force)');
  });

  it('refuses an upstream that names another branch, and a branch with nothing to propose', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo);
    gitOk(tree, 'config', 'branch.feat/x.remote', 'origin');
    gitOk(tree, 'config', 'branch.feat/x.merge', 'refs/heads/release');
    const wrong = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: wrong.deps })).toBe(1);
    expect(wrong.log.join('\n')).toContain('tracks origin/release');
    const empty = join(repo.base, 'empty');
    addWorktree(repo, 'feat/empty', empty);
    const nothing = testDeps();
    expect(runLand({ argv: [], cwd: empty, deps: nothing.deps })).toBe(1);
    expect(nothing.log.join('\n')).toContain('nothing to propose');
  });

  it('names the dispatch linux-acceptance-proof owes when the plan names it, before the pull request', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo);
    const { deps, log } = testDeps({ plan: () => ({ proofs: [DISPATCH_PROOF], review: [], unknown: [] }) });
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    const text = log.join('\n');
    expect(text).toContain(`the plan names ${DISPATCH_PROOF}, which no pull request's check runs`);
    expect(text).toContain('gh workflow run ci.yml --ref feat/x');
    expect(text).toContain(`Offen: the publication and the pull request; the merge is a person's, once the remote checks are green; ${DISPATCH_PROOF} by a manual dispatch on feat/x (above)`);
    expectHandoff(log);
  });

  it('takes --worktree when the command runs from somewhere else', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo, 'tool/elsewhere');
    const { deps, log } = testDeps();
    expect(runLand({ argv: [`--worktree=${tree}`], cwd: repo.primary, deps })).toBe(0);
    expect(log.join('\n')).toContain('tool/elsewhere at');
    expect(existsSync(tree)).toBe(true);
  });

  it('records its fetch in the development-time store, marked with the wrapper (R-075)', () => {
    repo = scratchRepo();
    const tree = branchWithWork(repo, 'tool/recorded');
    const store = mkdtempSync(join(tmpdir(), 'rotaris-dev-time-store-'));
    const priorHome = process.env[HOME_ENV];
    process.env[HOME_ENV] = store;
    delete process.env[DISABLE_ENV];
    try {
      const { deps } = testDeps();
      expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
      const { records } = readRecords(store);
      expect(records.map((record) => `${record.kind}:${record.label}`)).toEqual(['other:fetch']);
      expect(records[0]).toMatchObject({ command: 'git fetch origin main', exitCode: 0, via: 'worktree:land' });
    } finally {
      if (priorHome === undefined) delete process.env[HOME_ENV];
      else process.env[HOME_ENV] = priorHome;
      process.env[DISABLE_ENV] = '1'; // the file's guard again; the afterEach restores what the shell had
      rmSync(store, { recursive: true, force: true });
    }
  });
});

interface Pull {
  n: number;
  branch: string;
  B: string;
  H: string;
  M: string;
  T: string;
}

/** The scratch origin, addressed by the GitHub URL the real one has: git rewrites it back to the bare path. */
function onGitHub(scratch: ScratchRepo): void {
  gitOk(scratch.primary, 'config', `url.${scratch.origin}.insteadOf`, GITHUB_URL);
  gitOk(scratch.primary, 'config', 'remote.origin.url', GITHUB_URL);
}

/**
 * What GitHub does when a pull request opens: the branch and `refs/pull/<n>/head` at its head, and the synthetic
 * test merge `refs/pull/<n>/merge` — parents the base and the head — computed inside the origin by `git merge-tree`,
 * so the clone holds none of it until it fetches. `tree` replaces the merge's tree, for a test merge whose tree is
 * not the squash's.
 */
function openPull(scratch: ScratchRepo, worktree: string, n = 7, tree?: string): Pull {
  const branch = gitOk(worktree, 'rev-parse', '--abbrev-ref', 'HEAD');
  const B = scratch.sha('main');
  const H = gitOk(worktree, 'rev-parse', 'HEAD');
  gitOk(worktree, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`, `HEAD:refs/pull/${n}/head`);
  const T = tree ?? gitOk(scratch.origin, 'merge-tree', '--write-tree', B, H);
  const identity = ['-c', 'user.name=GitHub', '-c', 'user.email=noreply@github.invalid'];
  const M = gitOk(scratch.origin, ...identity, 'commit-tree', T, '-p', B, '-p', H, '-m', `Merge ${H} into ${B}`);
  gitOk(scratch.origin, 'update-ref', `refs/pull/${n}/merge`, M);
  return { n, branch, B, H, M, T };
}

interface GitHubState {
  pr: Record<string, unknown> & { head: Record<string, unknown>; base: Record<string, unknown> };
  runs: Array<Record<string, unknown>>;
  jobs: Record<number, Array<Record<string, unknown>>>;
  checkRuns: Array<Record<string, unknown>>;
  statuses: Array<Record<string, unknown>>;
}

/** GitHub's answers for a pull request whose every check passed on its current base and head. */
function greenGitHub(p: Pull): GitHubState {
  return {
    pr: {
      number: p.n,
      state: 'open',
      draft: false,
      merged: false,
      mergeable: true,
      merge_commit_sha: p.M,
      html_url: `https://github.com/${REPO}/pull/${p.n}`,
      base: { ref: 'main', sha: p.B, repo: { full_name: REPO } },
      head: { ref: p.branch, sha: p.H, repo: { full_name: REPO } },
    },
    runs: [
      {
        id: 101,
        name: 'CI',
        path: REQUIRED_WORKFLOW_PATH,
        workflow_id: 1,
        event: 'pull_request',
        head_sha: p.H,
        head_repository: { full_name: REPO },
        status: 'completed',
        conclusion: 'success',
        html_url: `https://github.com/${REPO}/actions/runs/101`,
        created_at: '2026-12-15T11:00:00Z',
        pull_requests: [{ number: p.n, head: { ref: p.branch, sha: p.H }, base: { ref: 'main', sha: p.B } }],
      },
      // The push run main made when it reached B: the pull request's run began after it.
      {
        id: 50,
        name: 'CI',
        path: REQUIRED_WORKFLOW_PATH,
        workflow_id: 1,
        event: 'push',
        head_branch: 'main',
        head_sha: p.B,
        head_repository: { full_name: REPO },
        status: 'completed',
        conclusion: 'success',
        created_at: '2026-12-15T10:00:00Z',
        pull_requests: [],
      },
    ],
    jobs: {
      101: [
        { name: GATE, status: 'completed', conclusion: 'success' },
        { name: PROOFS, status: 'completed', conclusion: 'success' },
        { name: 'package (windows-x64, development)', status: 'completed', conclusion: 'skipped' },
        { name: 'package (linux-x86_64, development)', status: 'completed', conclusion: 'skipped' },
      ],
    },
    checkRuns: [
      { name: GATE, status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
      { name: PROOFS, status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
      { name: 'package (windows-x64, development)', status: 'completed', conclusion: 'skipped', app: { slug: 'github-actions' } },
      { name: 'package (linux-x86_64, development)', status: 'completed', conclusion: 'skipped', app: { slug: 'github-actions' } },
      { name: 'CodeQL', status: 'completed', conclusion: 'success', app: { slug: 'github-advanced-security' } },
    ],
    statuses: [],
  };
}

/** A `gh` that answers GET reads of the state above and refuses anything else, every call recorded. */
function fakeGh(state: GitHubState) {
  const json = (body: unknown) => ({ status: 0, stdout: JSON.stringify(body), stderr: '' });
  return (args: string[]) => {
    if (args.length !== 4 || args[0] !== 'api' || args[1] !== '--method' || args[2] !== 'GET') {
      return { status: 1, stdout: '', stderr: `the fake answers GET reads only: ${args.join(' ')}` };
    }
    const path = args[3] ?? '';
    const prefix = `repos/${REPO}/`;
    if (!path.startsWith(prefix)) return { status: 1, stdout: '', stderr: 'HTTP 404: Not Found' };
    const rest = path.slice(prefix.length);
    if (rest === `pulls/${String(state.pr.number)}`) return json(state.pr);
    if (rest.startsWith('actions/runs?')) return json({ total_count: state.runs.length, workflow_runs: state.runs });
    const jobs = /^actions\/runs\/(\d+)\/jobs\?/.exec(rest);
    if (jobs) {
      const list = state.jobs[Number(jobs[1])] ?? [];
      return json({ total_count: list.length, jobs: list });
    }
    if (/^commits\/[0-9a-f]{40}\/check-runs\?/.test(rest)) return json({ total_count: state.checkRuns.length, check_runs: state.checkRuns });
    if (/^commits\/[0-9a-f]{40}\/status$/.test(rest)) {
      return json({ state: state.statuses.length === 0 ? 'pending' : 'success', total_count: state.statuses.length, statuses: state.statuses });
    }
    return { status: 1, stdout: '', stderr: 'HTTP 404: Not Found' };
  };
}

/** A published branch with its pull request open on the scratch "GitHub", and its answers. */
function pullFixture(): { scratch: ScratchRepo; tree: string; pull: Pull; github: GitHubState } {
  const scratch = scratchRepo();
  onGitHub(scratch);
  const tree = branchWithWork(scratch);
  const pull = openPull(scratch, tree);
  return { scratch, tree, pull, github: greenGitHub(pull) };
}

/**
 * A green manual dispatch of ci.yml on the branch at H, added to GitHub's answers: its run, its jobs — the proofs job
 * skipped by design, the acceptance step in the Linux package job — and the check runs they report on H.
 */
function withDispatch(github: GitHubState, p: Pull, stepConclusion = 'success'): GitHubState {
  const app = { slug: 'github-actions' };
  const job = (id: number, name: string, conclusion: string, steps: unknown[] = []) => ({
    id,
    name,
    status: 'completed',
    conclusion,
    check_run_url: `https://api.github.com/repos/${REPO}/check-runs/${id}`,
    steps,
  });
  const jobs = [
    job(2011, GATE, 'success'),
    job(2012, PROOFS, 'skipped'),
    job(2013, 'package (windows-x64, development)', 'success'),
    job(2014, ACCEPTANCE_JOB, 'success', [{ name: ACCEPTANCE_STEP, status: 'completed', conclusion: stepConclusion, number: 9 }]),
  ];
  return {
    ...github,
    runs: [
      ...github.runs,
      {
        id: 201,
        name: 'CI',
        path: REQUIRED_WORKFLOW_PATH,
        workflow_id: 1,
        event: 'workflow_dispatch',
        head_branch: p.branch,
        head_sha: p.H,
        head_repository: { full_name: REPO },
        status: 'completed',
        conclusion: 'success',
        html_url: `https://github.com/${REPO}/actions/runs/201`,
        created_at: '2026-12-15T12:00:00Z',
        pull_requests: [],
      },
    ],
    jobs: { ...github.jobs, 201: jobs },
    checkRuns: [...github.checkRuns, ...jobs.map(({ id, name, status, conclusion }) => ({ id, name, status, conclusion, app }))],
  };
}

function runPr(tree: string, github: GitHubState, n = 7, planned: string[] | null = null) {
  const harness = testDeps({
    gh: fakeGh(github),
    ...(planned === null ? {} : { plan: () => ({ proofs: planned, review: [], unknown: [] }) }),
  });
  const code = runLand({ argv: ['--pr', String(n)], cwd: tree, deps: harness.deps });
  return { code, ...harness, text: harness.log.join('\n') };
}

describe('worktree:land --pr — the pull request GitHub holds, read and never written', () => {
  it('reads a consistent pull request as ready for a person’s squash merge, and writes nothing', () => {
    const { scratch, tree, pull, github } = pullFixture();
    repo = scratch;
    const before = originRefs(scratch);
    const { code, calls, log, text } = runPr(tree, github);
    expect(code).toBe(0);
    expect(text).toContain(`B ${pull.B} · H ${pull.H} · M ${pull.M} · T ${pull.T}`);
    expect(text).toContain(`#7 is ready for a person's squash merge`);
    expect(text).toContain('the squash commit must have parent');
    expect(text).toContain('right before merging');
    // What GitHub's records cannot prove is named as the person's binding check, never as proven.
    expect(text).toContain("binding manual check before merging: the run's \"The commit under test\" in both");
    expect(text).toContain('names exactly the B, H, M and T printed above');
    expectHandoff(log);
    expect(calls.plan).toEqual([['b.txt']]);
    expect(calls.gh.length).toBeGreaterThan(0);
    expect(calls.gh.every((args) => args.slice(0, 3).join(' ') === 'api --method GET')).toBe(true);
    expect(originRefs(scratch)).toBe(before);
    expect(scratch.subjects('main')).toEqual(['fixture']);
    expect(gitIn(scratch.primary, 'for-each-ref', 'refs/pull').stdout.trim()).toBe('');
  });

  it('answers a second run the same, leaving no ref, worktree or branch behind', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const refs = gitOk(scratch.primary, 'for-each-ref', '--format=%(refname) %(objectname)');
    const trees = gitOk(scratch.primary, 'worktree', 'list', '--porcelain');
    const first = runPr(tree, github);
    const second = runPr(tree, github);
    expect([first.code, second.code]).toEqual([0, 0]);
    expect(second.log).toEqual(first.log);
    expect(gitOk(scratch.primary, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(refs);
    expect(gitOk(scratch.primary, 'worktree', 'list', '--porcelain')).toBe(trees);
  });

  it('is not ready when origin/main moved after GitHub computed the test merge — same head, new base', () => {
    const { scratch, tree, pull, github } = pullFixture();
    repo = scratch;
    scratch.commit(scratch.primary, 'main moved', { 'c.txt': 'c\n' });
    scratch.push(scratch.primary);
    const { code, text } = runPr(tree, github);
    expect(code).toBe(1);
    expect(text).toContain(`test merge's parents are ${pull.B.slice(0, 7)} ${pull.H.slice(0, 7)}`);
    expect(text).toContain('origin/main moved');
    expect(text).not.toContain('worktree:land: handoff');
  });

  it('is not ready when this tree’s HEAD is not the pull request’s head — a new head', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    scratch.commit(tree, 'unpublished work', { 'd.txt': 'd\n' });
    const { code, text } = runPr(tree, github);
    expect(code).toBe(1);
    expect(text).toContain("this tree's HEAD is");
  });

  it('is not ready when the test merge’s tree is not the squash preview’s', () => {
    const scratch = scratchRepo();
    repo = scratch;
    onGitHub(scratch);
    const tree = branchWithWork(scratch);
    const B = scratch.sha('main');
    const foreignTree = gitOk(scratch.primary, 'rev-parse', `${B}^{tree}`); // the base's tree: the head's change lost
    const pull = openPull(scratch, tree, 7, foreignTree);
    const { code, text } = runPr(tree, greenGitHub(pull));
    expect(code).toBe(1);
    expect(text).toContain('squash preview');
    expect(text).toContain(`differs from the test merge's tree ${pull.T.slice(0, 7)}`);
  });

  it('is not ready on a conflict GitHub reports, or while it has not decided', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const conflicting = runPr(tree, { ...github, pr: { ...github.pr, mergeable: false } });
    expect(conflicting.code).toBe(1);
    expect(conflicting.text).toContain('conflict');
    const undecided = runPr(tree, { ...github, pr: { ...github.pr, mergeable: null } });
    expect(undecided.code).toBe(1);
    expect(undecided.text).toContain('not computed');
  });

  it('is not ready on a missing, pending or red check, and never counts a push run as the pull request’s', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const missing = runPr(tree, { ...github, runs: [] });
    expect(missing.code).toBe(1);
    expect(missing.text).toContain(NO_CI);
    const pushOnly = runPr(tree, { ...github, runs: github.runs.map((run) => ({ ...run, event: 'push', pull_requests: [] })) });
    expect(pushOnly.code).toBe(1);
    expect(pushOnly.text).toContain(NO_CI);
    const pending = runPr(tree, { ...github, runs: github.runs.map((run) => ({ ...run, status: 'in_progress', conclusion: null })) });
    expect(pending.code).toBe(1);
    expect(pending.text).toContain('in_progress');
    const red = runPr(tree, { ...github, jobs: { 101: [{ name: GATE, status: 'completed', conclusion: 'failure' }, { name: PROOFS, status: 'completed', conclusion: 'success' }] } });
    expect(red.code).toBe(1);
    expect(red.text).toContain(`${GATE} concluded failure`);
  });

  it('is not ready without the proofs job green — missing or skipped — even with the gate green', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const gateOnly = runPr(tree, { ...github, jobs: { 101: [{ name: GATE, status: 'completed', conclusion: 'success' }] } });
    expect(gateOnly.code).toBe(1);
    expect(gateOnly.text).toContain(`no ${PROOFS} job`);
    const skipped = runPr(tree, {
      ...github,
      jobs: { 101: [{ name: GATE, status: 'completed', conclusion: 'success' }, { name: PROOFS, status: 'completed', conclusion: 'skipped' }] },
    });
    expect(skipped.code).toBe(1);
    expect(skipped.text).toContain(`${PROOFS} concluded skipped`);
  });

  it('is not ready on a neutral or a skipped check that is not one of the two package jobs', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const neutral = runPr(tree, {
      ...github,
      checkRuns: github.checkRuns.map((run) => (run.name === 'CodeQL' ? { ...run, conclusion: 'neutral' } : run)),
    });
    expect(neutral.code).toBe(1);
    expect(neutral.text).toContain('check CodeQL (github-advanced-security) concluded neutral');
    const skippedProofs = runPr(tree, { ...github, checkRuns: github.checkRuns.map((run) => (run.name === PROOFS ? { ...run, conclusion: 'skipped' } : run)) });
    expect(skippedProofs.code).toBe(1);
    expect(skippedProofs.text).toContain(`check ${PROOFS} (github-actions) concluded skipped`);
  });

  it('requires a green manual dispatch when the plan names linux-acceptance-proof, and says how a person gets one', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const before = originRefs(scratch);
    const { code, text, calls } = runPr(tree, github, 7, [DISPATCH_PROOF, 'layout-proof']);
    expect(code).toBe(1);
    expect(text).toContain(`${DISPATCH_PROOF}: no manual dispatch of ${REQUIRED_WORKFLOW_PATH} on feat/x at`);
    expect(text).toContain('gh workflow run ci.yml --ref feat/x');
    expect(text).toContain('this tool never dispatches');
    expect(calls.gh.every((args) => args.slice(0, 3).join(' ') === 'api --method GET')).toBe(true);
    expect(originRefs(scratch)).toBe(before);
  });

  it('reads the green dispatch as H and T only — never the test merge, never an approval — and leaves its report to a person', () => {
    const { scratch, tree, pull, github } = pullFixture();
    repo = scratch;
    const { code, text, log } = runPr(tree, withDispatch(github, pull), 7, [DISPATCH_PROOF]);
    expect(code).toBe(0);
    expect(text).toContain(`dispatch https://github.com/${REPO}/actions/runs/201 passed "${ACCEPTANCE_STEP}" on the branch head H ${pull.H.slice(0, 7)}`);
    expect(text).toContain(`not of the test merge ${pull.M.slice(0, 7)}, and no approval`);
    expect(text).toContain('a person judges its acceptance report');
    expectHandoff(log);
  });

  it('is not ready when the dispatch’s acceptance step is red', () => {
    const { scratch, tree, pull, github } = pullFixture();
    repo = scratch;
    const { code, text } = runPr(tree, withDispatch(github, pull, 'failure'), 7, [DISPATCH_PROOF]);
    expect(code).toBe(1);
    expect(text).toContain(`${DISPATCH_PROOF}: step "${ACCEPTANCE_STEP}" in dispatch`);
  });

  it('is not ready for the dispatch while origin/main is not in HEAD — the branch head’s tree is not the test merge’s', () => {
    const scratch = scratchRepo();
    repo = scratch;
    onGitHub(scratch);
    const tree = branchWithWork(scratch);
    scratch.commit(scratch.primary, 'main moved', { 'c.txt': 'c\n' });
    scratch.push(scratch.primary);
    const pull = openPull(scratch, tree);
    const { code, text } = runPr(tree, withDispatch(greenGitHub(pull), pull), 7, [DISPATCH_PROOF]);
    expect(code).toBe(1);
    expect(text).toContain(`${DISPATCH_PROOF}: origin/main ${pull.B.slice(0, 7)} is not in HEAD`);
    expect(text).toContain(`is not the test merge's tree ${pull.T.slice(0, 7)}`);
    expect(text).toContain('merge origin/main into the branch (a published branch is never rebased) and push it; then a person dispatches');
  });

  it('admits the dispatch’s skipped proofs job by its check id even when the plan does not need it, and no other skipped proofs check', () => {
    const { scratch, tree, pull, github } = pullFixture();
    repo = scratch;
    const dispatched = withDispatch(github, pull);
    expect(runPr(tree, dispatched).code).toBe(0);
    const stray = { ...github, checkRuns: [...github.checkRuns, { id: 999, name: PROOFS, status: 'completed', conclusion: 'skipped', app: { slug: 'github-actions' } }] };
    const strayRun = runPr(tree, stray);
    expect(strayRun.code).toBe(1);
    expect(strayRun.text).toContain(`check ${PROOFS} (github-actions) concluded skipped`);
  });

  it('is not ready on a namesake workflow or a run with no pull request named', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const asPr = (patch: Record<string, unknown>) => github.runs.map((run) => (run.event === 'pull_request' ? { ...run, ...patch } : run));
    const namesake = runPr(tree, { ...github, runs: asPr({ path: '.github/workflows/ci-copy.yml' }) });
    expect(namesake.code).toBe(1);
    expect(namesake.text).toContain(NO_CI);
    const unattributed = runPr(tree, { ...github, runs: asPr({ pull_requests: [] }) });
    expect(unattributed.code).toBe(1);
    expect(unattributed.text).toContain('names no pull request — it is not attributable to #7 alone');
  });

  it('is not ready when the green run began before origin/main reached its base — a run of an older test merge', () => {
    const { scratch, tree, pull, github } = pullFixture();
    repo = scratch;
    const runs = github.runs.map((run) => (run.event === 'pull_request' ? { ...run, created_at: '2026-12-15T09:00:00Z', run_attempt: 2 } : run));
    const { code, text } = runPr(tree, { ...github, runs });
    expect(code).toBe(1);
    expect(text).toContain(`before origin/main reached ${pull.B.slice(0, 7)}`);
    expect(text).toContain('a re-run does not');
  });

  it('refuses a fork’s pull request before fetching anything of it', () => {
    const { scratch, tree, pull, github } = pullFixture();
    repo = scratch;
    const { code, text, calls } = runPr(tree, { ...github, pr: { ...github.pr, head: { ...github.pr.head, repo: { full_name: 'someone/Rotaris' } } } });
    expect(code).toBe(1);
    expect(text).toContain('someone/Rotaris');
    expect(text).toContain('isolated, approved environment');
    expect(gitIn(scratch.primary, 'cat-file', '-e', `${pull.M}^{commit}`).status).not.toBe(0);
    expect(calls.gh.some((args) => (args[3] ?? '').includes('/actions/'))).toBe(false);
  });

  it('refuses a pull request of another repository, against another base, or of another branch', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const otherRepo = runPr(tree, { ...github, pr: { ...github.pr, base: { ...github.pr.base, repo: { full_name: 'Concrete-Dynamics/Other' } } } });
    expect(otherRepo.code).toBe(1);
    expect(otherRepo.text).toContain(`not ${REPO}`);
    const otherBase = runPr(tree, { ...github, pr: { ...github.pr, base: { ...github.pr.base, ref: 'release' } } });
    expect(otherBase.code).toBe(1);
    expect(otherBase.text).toContain('targets release, not main');
    const otherBranch = runPr(tree, { ...github, pr: { ...github.pr, head: { ...github.pr.head, ref: 'feat/y' } } });
    expect(otherBranch.code).toBe(1);
    expect(otherBranch.text).toContain('proposes feat/y, not feat/x');
  });

  it('stops when gh fails, and when origin names no GitHub repository', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const failing = runPr(tree, github, 8);
    expect(failing.code).toBe(1);
    expect(failing.text).toContain('HTTP 404');
    gitOk(scratch.primary, 'config', 'remote.origin.url', scratch.origin);
    const local = runPr(tree, github);
    expect(local.code).toBe(1);
    expect(local.text).toContain('names no GitHub repository');
    expect(local.calls.gh).toEqual([]);
  });
});
