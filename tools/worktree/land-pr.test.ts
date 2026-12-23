// `pnpm worktree:land --pr <n>` — the pull request read from a fake GitHub that serves GET reads only, over a scratch
// repository (real git). Nothing here may push, move `main` or run a proof suite; `--pr` stays read-only and prints no
// push instruction: it points to local verification or to waiting, and only verification names the lease update for the
// same branch and PR pinned to the verified pre-rebase remote head.
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { runLand } from './land.mjs';
import { ACCEPTANCE_JOB, ACCEPTANCE_STEP, DISPATCH_PROOF, GATE_JOB, PROOFS_JOB, REQUIRED_WORKFLOW_PATH } from './pr.mjs';
import { expectHandoff, scratchPerTest } from './land.test-support.js';
import { addWorktree, gitIn, gitOk, scratchRepo, testDeps, type ScratchRepo } from './scratch.test-support.js';

const held = scratchPerTest();

const GITHUB_URL = 'https://github.com/Concrete-Dynamics/Rotaris.git';
const REPO = 'Concrete-Dynamics/Rotaris';
const NO_CI = `no run of ${REQUIRED_WORKFLOW_PATH} for the pull_request event`;

/** Every ref the bare origin holds, with its object: the proof that a run wrote nothing there. */
function originRefs(scratch: ScratchRepo): string {
  return gitOk(scratch.origin, 'for-each-ref', '--format=%(refname) %(objectname)');
}

/** A branch worktree with one commit of its own over the scratch repository's `main`. */
function branchWithWork(scratch: ScratchRepo, branch = 'feat/x'): string {
  const tree = join(scratch.base, 'wt');
  addWorktree(scratch, branch, tree);
  scratch.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
  return tree;
}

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
 * not the head's.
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
        { name: GATE_JOB, status: 'completed', conclusion: 'success' },
        { name: PROOFS_JOB, status: 'completed', conclusion: 'success' },
        { name: 'package (windows-x64, development)', status: 'completed', conclusion: 'skipped' },
        { name: 'package (linux-x86_64, development)', status: 'completed', conclusion: 'skipped' },
      ],
    },
    checkRuns: [
      { name: GATE_JOB, status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
      { name: PROOFS_JOB, status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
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

/** A published branch that holds origin/main, with its pull request open on the scratch "GitHub", and its answers. */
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
    job(2011, GATE_JOB, 'success'),
    job(2012, PROOFS_JOB, 'skipped'),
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

function runPr(tree: string, github: GitHubState, n = 7, planned: { proofs?: string[]; review?: Array<{ path: string; reason: string }>; unknown?: string[] } | null = null) {
  const harness = testDeps({
    gh: fakeGh(github),
    ...(planned === null ? {} : { plan: () => ({ proofs: planned.proofs ?? [], review: planned.review ?? [], unknown: planned.unknown ?? [] }) }),
  });
  const code = runLand({ argv: ['--pr', String(n)], cwd: tree, deps: harness.deps });
  return { code, ...harness, text: harness.log.join('\n') };
}

describe('worktree:land --pr — the pull request GitHub holds, read and never written', () => {
  it('reads a consistent pull request as ready for rebase integration, runs nothing and writes nothing', () => {
    const { scratch, tree, pull, github } = pullFixture();
    held.repo = scratch;
    const before = originRefs(scratch);
    const { code, calls, log, text } = runPr(tree, github);
    expect(code).toBe(0);
    expect(pull.T).toBe(gitOk(tree, 'rev-parse', 'HEAD^{tree}'));
    expect(text).toContain(`B ${pull.B} · H ${pull.H} · M ${pull.M} · T ${pull.T}`);
    expect(text).toContain('#7 is ready for rebase integration');
    expect(text).toContain('the owner or an agent may merge by rebase after all required checks and reviews pass');
    expect(text).toContain(`${GATE_JOB} and ${PROOFS_JOB} each once and green`);
    expect(text).toContain(`must sit on main with a single parent and tree ${pull.T.slice(0, 7)}`);
    expect(text).toContain('never a merge commit');
    expect(text).toContain('right before integrating');
    // What GitHub's records cannot prove is named as the person's binding check, never as proven.
    expect(text).toContain("binding manual check before it: the run's \"The commit under test\" in both");
    expect(text).toContain('names exactly the B, H, M and T printed above');
    expectHandoff(log);
    expect(calls.plan).toEqual([tree]);
    expect(calls.gate).toEqual([]);
    expect(calls.setup).toEqual([]);
    expect(calls.gh.length).toBeGreaterThan(0);
    expect(calls.gh.every((args) => args.slice(0, 3).join(' ') === 'api --method GET')).toBe(true);
    expect(originRefs(scratch)).toBe(before);
    expect(scratch.subjects('main')).toEqual(['fixture']);
    expect(gitIn(scratch.primary, 'for-each-ref', 'refs/pull').stdout.trim()).toBe('');
  });

  it('answers a second run the same, leaving no ref, worktree or branch behind', () => {
    const { scratch, tree, github } = pullFixture();
    held.repo = scratch;
    const refs = gitOk(scratch.primary, 'for-each-ref', '--format=%(refname) %(objectname)');
    const trees = gitOk(scratch.primary, 'worktree', 'list', '--porcelain');
    const first = runPr(tree, github);
    const second = runPr(tree, github);
    expect([first.code, second.code]).toEqual([0, 0]);
    expect(second.log).toEqual(first.log);
    expect(gitOk(scratch.primary, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(refs);
    expect(gitOk(scratch.primary, 'worktree', 'list', '--porcelain')).toBe(trees);
  });

  it('is not ready when origin/main moved after the test merge — it reads only and points to verification', () => {
    const { scratch, tree, pull, github } = pullFixture();
    held.repo = scratch;
    const refsBefore = originRefs(scratch);
    scratch.commit(scratch.primary, 'main moved', { 'c.txt': 'c\n' });
    scratch.push(scratch.primary);
    const refsAfterBaseMove = originRefs(scratch);
    const { code, text } = runPr(tree, github);
    expect(code).toBe(1);
    expect(text).toContain(`HEAD does not hold origin/main ${scratch.sha('main').slice(0, 7)}`);
    expect(text).toContain(`test merge's parents are ${pull.B.slice(0, 7)} ${pull.H.slice(0, 7)}`);
    expect(text).toContain('origin/main moved since GitHub computed it');
    expect(text).toContain('rebase this owned topic branch locally with pnpm worktree:land');
    expect(text).toContain('verify the rebased head first');
    expect(text).toContain('same branch and pull request');
    expect(text).toContain('explicit lease pinned to the verified pre-rebase remote head');
    expect(text).toContain('never a blind force');
    expect(text).toContain('fresh checks and review');
    expect(text).not.toContain('fresh branch');
    expect(text).not.toContain('git push');
    expect(text).not.toContain('--force-with-lease');
    expect(text).not.toContain('worktree:land: handoff');
    expect(originRefs(scratch)).toBe(refsAfterBaseMove);
    expect(originRefs(scratch)).not.toBe(refsBefore);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(pull.H);
    expect(scratch.sha('feat/x')).toBe(pull.H);
  });

  it('is not ready when the branch was published before origin/main moved — the test merge is not HEAD’s tree', () => {
    const scratch = scratchRepo();
    held.repo = scratch;
    onGitHub(scratch);
    const tree = branchWithWork(scratch);
    scratch.commit(scratch.primary, 'main moved', { 'c.txt': 'c\n' });
    scratch.push(scratch.primary);
    const pull = openPull(scratch, tree);
    const refsBefore = originRefs(scratch);
    const { code, text } = runPr(tree, greenGitHub(pull));
    expect(code).toBe(1);
    expect(text).toContain(`HEAD does not hold origin/main ${pull.B.slice(0, 7)}`);
    expect(text).toContain(`the test merge's tree ${pull.T.slice(0, 7)} is not HEAD's tree`);
    expect(text).toContain('rebase this owned topic branch locally with pnpm worktree:land');
    expect(text).not.toContain('fresh branch');
    expect(text).not.toContain('git push');
    expect(text).not.toContain('--force-with-lease');
    expect(originRefs(scratch)).toBe(refsBefore);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(pull.H);
  });

  it('is not ready when this tree’s HEAD is not the pull request’s head — points to verification, not a push', () => {
    const { scratch, tree, pull, github } = pullFixture();
    held.repo = scratch;
    const refsBefore = originRefs(scratch);
    const local = scratch.commit(tree, 'unpublished work', { 'd.txt': 'd\n' });
    const { code, text } = runPr(tree, github);
    expect(code).toBe(1);
    expect(text).toContain("this tree's HEAD is");
    expect(text).toContain('verify this head with pnpm worktree:land first');
    expect(text).toContain('same branch and pull request');
    expect(text).toContain('explicit lease pinned to the verified pre-rebase remote head');
    expect(text).toContain('never a blind force');
    expect(text).not.toContain('git push');
    expect(text).not.toContain('--force-with-lease');
    expect(text).not.toContain('worktree:land: handoff');
    expect(originRefs(scratch)).toBe(refsBefore);
    expect(scratch.sha('feat/x')).toBe(pull.H);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(local);
  });

  it('fails closed when local HEAD does not hold the pull request’s remote head', () => {
    const { scratch, tree, pull, github } = pullFixture();
    held.repo = scratch;
    const refsBefore = originRefs(scratch);
    gitOk(tree, 'reset', '--hard', pull.B);
    const { code, text } = runPr(tree, github);
    expect(code).toBe(1);
    expect(text).toContain("this tree's HEAD is");
    expect(text).toContain('unseen remote commits are never overwritten');
    expect(text).not.toContain('git push');
    expect(text).not.toContain('--force-with-lease');
    expect(text).not.toContain('worktree:land: handoff');
    expect(originRefs(scratch)).toBe(refsBefore);
    expect(scratch.sha('feat/x')).toBe(pull.H);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(pull.B);
  });

  it('is not ready on stale evidence — a run on an old head never stands for the current test merge', () => {
    const { scratch, tree, github } = pullFixture();
    held.repo = scratch;
    const H2 = scratch.commit(tree, 'new local work', { 'e.txt': 'e\n' });
    const newPull = openPull(scratch, tree);
    expect(newPull.H).toBe(H2);
    const oldRun = github.runs.find((run) => run.event === 'pull_request');
    const mainRun = github.runs.find((run) => run.event === 'push');
    const staleGithub: GitHubState = {
      ...greenGitHub(newPull),
      runs: [oldRun, mainRun].filter((run): run is Record<string, unknown> => run !== undefined),
    };
    const refsBefore = originRefs(scratch);
    const { code, text } = runPr(tree, staleGithub);
    expect(code).toBe(1);
    expect(text).toContain('no run of .github/workflows/ci.yml for the pull_request event');
    expect(text).not.toContain('worktree:land: handoff');
    expect(originRefs(scratch)).toBe(refsBefore);
    expect(scratch.sha('feat/x')).toBe(H2);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(H2);
  });

  it('is not ready when the test merge’s tree is not HEAD’s — it says to wait, not to push', () => {
    const scratch = scratchRepo();
    held.repo = scratch;
    onGitHub(scratch);
    const tree = branchWithWork(scratch);
    const B = scratch.sha('main');
    const foreignTree = gitOk(scratch.primary, 'rev-parse', `${B}^{tree}`); // the base's tree: the head's change lost
    const pull = openPull(scratch, tree, 7, foreignTree);
    const refsBefore = originRefs(scratch);
    const { code, text } = runPr(tree, greenGitHub(pull));
    expect(code).toBe(1);
    expect(text).toContain(`the test merge's tree ${pull.T.slice(0, 7)} is not HEAD's tree`);
    expect(text).toContain('wait for GitHub to recompute the test merge');
    expect(text).toContain('verify it locally with pnpm worktree:land first');
    expect(text).not.toContain('git push');
    expect(text).not.toContain('--force-with-lease');
    expect(originRefs(scratch)).toBe(refsBefore);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(pull.H);
  });

  it('is not ready on a conflict GitHub reports — points to verification, not a push — or while it has not decided', () => {
    const { scratch, tree, pull, github } = pullFixture();
    held.repo = scratch;
    const refsBefore = originRefs(scratch);
    const conflicting = runPr(tree, { ...github, pr: { ...github.pr, mergeable: false } });
    expect(conflicting.code).toBe(1);
    expect(conflicting.text).toContain('conflict');
    expect(conflicting.text).toContain('rebase the owned topic locally with pnpm worktree:land');
    expect(conflicting.text).toContain('verify the rebased head');
    expect(conflicting.text).toContain('same branch and pull request');
    expect(conflicting.text).toContain('never a blind force');
    expect(conflicting.text).not.toContain('fresh branch');
    expect(conflicting.text).not.toContain('git push');
    expect(conflicting.text).not.toContain('--force-with-lease');
    expect(originRefs(scratch)).toBe(refsBefore);
    expect(scratch.sha('feat/x')).toBe(pull.H);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(pull.H);
    const undecided = runPr(tree, { ...github, pr: { ...github.pr, mergeable: null } });
    expect(undecided.code).toBe(1);
    expect(undecided.text).toContain('not computed');
  });

  it('is not ready on a missing, pending or red check, and never counts a push run as the pull request’s', () => {
    const { scratch, tree, github } = pullFixture();
    held.repo = scratch;
    const missing = runPr(tree, { ...github, runs: [] });
    expect(missing.code).toBe(1);
    expect(missing.text).toContain(NO_CI);
    const pushOnly = runPr(tree, { ...github, runs: github.runs.map((run) => ({ ...run, event: 'push', pull_requests: [] })) });
    expect(pushOnly.code).toBe(1);
    expect(pushOnly.text).toContain(NO_CI);
    const pending = runPr(tree, { ...github, runs: github.runs.map((run) => ({ ...run, status: 'in_progress', conclusion: null })) });
    expect(pending.code).toBe(1);
    expect(pending.text).toContain('in_progress');
    const red = runPr(tree, { ...github, jobs: { 101: [{ name: GATE_JOB, status: 'completed', conclusion: 'failure' }, { name: PROOFS_JOB, status: 'completed', conclusion: 'success' }] } });
    expect(red.code).toBe(1);
    expect(red.text).toContain(`${GATE_JOB} concluded failure`);
  });

  it('is not ready without the remote proofs job green — missing or skipped — even with the gate green', () => {
    const { scratch, tree, github } = pullFixture();
    held.repo = scratch;
    const gateOnly = runPr(tree, { ...github, jobs: { 101: [{ name: GATE_JOB, status: 'completed', conclusion: 'success' }] } });
    expect(gateOnly.code).toBe(1);
    expect(gateOnly.text).toContain(`no ${PROOFS_JOB} job`);
    const skipped = runPr(tree, {
      ...github,
      jobs: { 101: [{ name: GATE_JOB, status: 'completed', conclusion: 'success' }, { name: PROOFS_JOB, status: 'completed', conclusion: 'skipped' }] },
    });
    expect(skipped.code).toBe(1);
    expect(skipped.text).toContain(`${PROOFS_JOB} concluded skipped`);
  });

  it('is not ready on a neutral or a skipped check that is not one of the two package jobs', () => {
    const { scratch, tree, github } = pullFixture();
    held.repo = scratch;
    const neutral = runPr(tree, {
      ...github,
      checkRuns: github.checkRuns.map((run) => (run.name === 'CodeQL' ? { ...run, conclusion: 'neutral' } : run)),
    });
    expect(neutral.code).toBe(1);
    expect(neutral.text).toContain('check CodeQL (github-advanced-security) concluded neutral');
    const skippedProofs = runPr(tree, { ...github, checkRuns: github.checkRuns.map((run) => (run.name === PROOFS_JOB ? { ...run, conclusion: 'skipped' } : run)) });
    expect(skippedProofs.code).toBe(1);
    expect(skippedProofs.text).toContain(`check ${PROOFS_JOB} (github-actions) concluded skipped`);
  });

  it('holds the plan strictly here too: a review or an unmapped path is a reason', () => {
    const { scratch, tree, github } = pullFixture();
    held.repo = scratch;
    const { code, text } = runPr(tree, github, 7, { unknown: ['tools/new-thing.mjs'] });
    expect(code).toBe(1);
    expect(text).toContain('tools/new-thing.mjs — unmapped');
    expect(text).toContain('tools/verify-plan/map.mjs');
  });

  it('requires a green manual dispatch when the plan names linux-acceptance-proof, and says how a person gets one', () => {
    const { scratch, tree, github } = pullFixture();
    held.repo = scratch;
    const before = originRefs(scratch);
    const { code, text, calls } = runPr(tree, github, 7, { proofs: [DISPATCH_PROOF, 'layout-proof'] });
    expect(code).toBe(1);
    expect(text).toContain(`${DISPATCH_PROOF}: no manual dispatch of ${REQUIRED_WORKFLOW_PATH} on feat/x at`);
    expect(text).toContain('gh workflow run ci.yml --ref feat/x');
    expect(text).toContain('this tool never dispatches');
    expect(calls.gh.every((args) => args.slice(0, 3).join(' ') === 'api --method GET')).toBe(true);
    expect(originRefs(scratch)).toBe(before);
  });

  it('reads the green dispatch as H and T only — never the test merge, never an approval — and leaves its report to a person', () => {
    const { scratch, tree, pull, github } = pullFixture();
    held.repo = scratch;
    const { code, text, log } = runPr(tree, withDispatch(github, pull), 7, { proofs: [DISPATCH_PROOF] });
    expect(code).toBe(0);
    expect(text).toContain(`dispatch https://github.com/${REPO}/actions/runs/201 passed "${ACCEPTANCE_STEP}"`);
    expect(text).toContain(`the dispatch ran on the branch head H ${pull.H.slice(0, 7)}, whose tree is T ${pull.T.slice(0, 7)}`);
    expect(text).toContain(`not on the test merge ${pull.M.slice(0, 7)}, and no approval`);
    expect(text).toContain('a person judges its acceptance report');
    expectHandoff(log);
  });

  it('is not ready when the dispatch’s acceptance step is red', () => {
    const { scratch, tree, pull, github } = pullFixture();
    held.repo = scratch;
    const { code, text } = runPr(tree, withDispatch(github, pull, 'failure'), 7, { proofs: [DISPATCH_PROOF] });
    expect(code).toBe(1);
    expect(text).toContain(`${DISPATCH_PROOF}: step "${ACCEPTANCE_STEP}" in dispatch`);
  });

  it('admits the dispatch’s skipped proofs job by its check id even when the plan does not need it, and no other skipped proofs check', () => {
    const { scratch, tree, pull, github } = pullFixture();
    held.repo = scratch;
    const dispatched = withDispatch(github, pull);
    expect(runPr(tree, dispatched).code).toBe(0);
    const stray = { ...github, checkRuns: [...github.checkRuns, { id: 999, name: PROOFS_JOB, status: 'completed', conclusion: 'skipped', app: { slug: 'github-actions' } }] };
    const strayRun = runPr(tree, stray);
    expect(strayRun.code).toBe(1);
    expect(strayRun.text).toContain(`check ${PROOFS_JOB} (github-actions) concluded skipped`);
  });

  it('is not ready on a namesake workflow or a run with no pull request named', () => {
    const { scratch, tree, github } = pullFixture();
    held.repo = scratch;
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
    held.repo = scratch;
    const runs = github.runs.map((run) => (run.event === 'pull_request' ? { ...run, created_at: '2026-12-15T09:00:00Z', run_attempt: 2 } : run));
    const { code, text } = runPr(tree, { ...github, runs });
    expect(code).toBe(1);
    expect(text).toContain(`before origin/main reached ${pull.B.slice(0, 7)}`);
    expect(text).toContain('verify it with pnpm worktree:land');
    expect(text).toContain('explicit lease that tool names');
    expect(text).toContain('a re-run does not');
    expect(text).not.toContain('git push');
    expect(text).not.toContain('--force-with-lease');
  });

  it('refuses a fork’s pull request before fetching anything of it, even when it conflicts', () => {
    const { scratch, tree, pull, github } = pullFixture();
    held.repo = scratch;
    const { code, text, calls } = runPr(tree, {
      ...github,
      pr: { ...github.pr, mergeable: false, head: { ...github.pr.head, repo: { full_name: 'someone/Rotaris' } } },
    });
    expect(code).toBe(1);
    expect(text).toContain('someone/Rotaris');
    expect(text).toContain('isolated, approved environment');
    expect(text).toContain("a fork's pull request is not rebased or updated on a developer host");
    expect(text).not.toContain('git push');
    expect(text).not.toContain('--force-with-lease');
    expect(gitIn(scratch.primary, 'cat-file', '-e', `${pull.M}^{commit}`).status).not.toBe(0);
    expect(calls.gh.some((args) => (args[3] ?? '').includes('/actions/'))).toBe(false);
  });

  it('refuses a pull request of another repository, against another base, or of another branch', () => {
    const { scratch, tree, github } = pullFixture();
    held.repo = scratch;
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
    held.repo = scratch;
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
