// The pull request's judgement, alone: the repository a remote URL names, the pull request's own facts, and the
// checks on its head — GitHub's answers scripted, every read a GET.
import { describe, expect, it } from 'vitest';
import {
  ACCEPTANCE_JOB,
  ACCEPTANCE_STEP,
  BUNDLE_EXCEPTION,
  DISPATCH_PROOF,
  PROOFS_JOB,
  PROOF_JOBS,
  REBASE_TOPIC,
  RELEASE_ONLY_JOBS,
  RELEASE_PROBE_JOB,
  RELEASE_WORKFLOW_PATH,
  REQUIRED_JOBS,
  REQUIRED_WORKFLOW_PATH,
  SKIPPABLE_JOBS,
  checkProblems,
  dispatchEvidence,
  ghReader,
  githubRepoOf,
  leasePush,
  pullRequestProblems,
  releaseProbeEvidence,
} from './pr.mjs';

const REPO = 'Concrete-Dynamics/Rotaris';
const B = 'b'.repeat(40);
const H = 'a'.repeat(40);
const M = 'c'.repeat(40);

describe('githubRepoOf', () => {
  it('reads owner/name from the URL forms GitHub hands out, and nothing else', () => {
    expect(githubRepoOf('https://github.com/Concrete-Dynamics/Rotaris.git')).toBe(REPO);
    expect(githubRepoOf('https://github.com/Concrete-Dynamics/Rotaris')).toBe(REPO);
    expect(githubRepoOf('https://x-access-token@github.com/Concrete-Dynamics/Rotaris.git')).toBe(REPO);
    expect(githubRepoOf('git@github.com:Concrete-Dynamics/Rotaris.git')).toBe(REPO);
    expect(githubRepoOf('ssh://git@github.com/Concrete-Dynamics/Rotaris.git')).toBe(REPO);
    expect(githubRepoOf('/tmp/origin.git')).toBeNull();
    expect(githubRepoOf('https://github.com.evil.example/Concrete-Dynamics/Rotaris.git')).toBeNull();
    expect(githubRepoOf('https://gitlab.com/Concrete-Dynamics/Rotaris.git')).toBeNull();
    expect(githubRepoOf(null)).toBeNull();
  });
});

describe('ghReader', () => {
  it('reads a repository path with GET and nothing else', () => {
    const calls: string[][] = [];
    const read = ghReader((args) => {
      calls.push(args);
      return { status: 0, stdout: '{"ok":true}', stderr: '' };
    });
    expect(read(`repos/${REPO}/pulls/7`)).toEqual({ ok: true });
    expect(calls).toEqual([['api', '--method', 'GET', `repos/${REPO}/pulls/7`]]);
    expect(() => read('graphql')).toThrow(/only a repository's own reads/);
    expect(() => read(`repos/${REPO}/pulls/7 -f x=1`)).toThrow(/only a repository's own reads/);
    expect(calls).toHaveLength(1);
  });

  it('turns a failed call or an answer that is not JSON into an error naming the path', () => {
    expect(() => ghReader(() => ({ status: 1, stdout: '', stderr: 'gh: HTTP 404: Not Found\n' }))(`repos/${REPO}/pulls/9`)).toThrow(
      `gh api repos/${REPO}/pulls/9 failed: gh: HTTP 404: Not Found`,
    );
    expect(() => ghReader(() => ({ status: 0, stdout: '<html>', stderr: '' }))(`repos/${REPO}/pulls/9`)).toThrow('answered no JSON');
  });
});

describe('pullRequestProblems', () => {
  const pr = {
    number: 7,
    state: 'open',
    draft: false,
    merged: false,
    mergeable: true,
    merge_commit_sha: M,
    base: { ref: 'main', sha: B, repo: { full_name: REPO } },
    head: { ref: 'feat/x', sha: H, repo: { full_name: REPO } },
  };
  const expected = { repo: REPO, number: 7, branch: 'feat/x', head: H };

  it('finds nothing in an open pull request of this branch at HEAD, against main', () => {
    expect(pullRequestProblems(pr, expected)).toEqual([]);
    expect(pullRequestProblems(pr, { ...expected, repo: 'concrete-dynamics/rotaris' })).toEqual([]);
  });

  it('names a closed, merged, draft or undecided pull request, and one without a test merge', () => {
    expect(pullRequestProblems({ ...pr, state: 'closed' }, expected).join('\n')).toContain('#7 is closed');
    expect(pullRequestProblems({ ...pr, merged: true, state: 'closed' }, expected).join('\n')).toContain('already merged');
    expect(pullRequestProblems({ ...pr, draft: true }, expected).join('\n')).toContain('a draft');
    expect(pullRequestProblems({ ...pr, mergeable: null }, expected).join('\n')).toContain('not computed');
    // A conflict keeps the same topic branch and pull request, but points to verification before any update.
    const conflict = pullRequestProblems({ ...pr, mergeable: false }, expected).join('\n');
    expect(conflict).toContain(REBASE_TOPIC);
    expect(REBASE_TOPIC).toContain('pnpm worktree:land');
    expect(REBASE_TOPIC).toContain('verify the rebased head');
    expect(REBASE_TOPIC).toContain('same branch and pull request');
    expect(REBASE_TOPIC).toContain('never a blind force');
    expect(REBASE_TOPIC).not.toContain('fresh branch');
    expect(REBASE_TOPIC).not.toContain('--force-with-lease');
    expect(REBASE_TOPIC).toContain(BUNDLE_EXCEPTION);
    expect(BUNDLE_EXCEPTION).toContain('never rebase it in place or force-push it');
    expect(BUNDLE_EXCEPTION).toContain('keep its verified head and use a fresh plan');
    expect(conflict).not.toContain('git push');
    expect(pullRequestProblems({ ...pr, merge_commit_sha: null }, expected).join('\n')).toContain('no test merge');
    expect(pullRequestProblems(null, expected)).toEqual(['GitHub answered no pull request #7']);
  });

  it('gives a fork no local rebase or push advice', () => {
    const fork = pullRequestProblems(
      { ...pr, mergeable: false, head: { ...pr.head, repo: { full_name: 'someone/Rotaris' } } },
      expected,
    ).join('\n');
    expect(fork).toContain('someone/Rotaris');
    expect(fork).toContain("a fork's pull request is not rebased or updated on a developer host");
    expect(fork).not.toContain('git push');
    expect(fork).not.toContain('--force-with-lease');
  });

  it('names a head mismatch without advising a push that could overwrite unseen remote commits', () => {
    const mismatch = pullRequestProblems({ ...pr, head: { ...pr.head, sha: 'd'.repeat(40) } }, expected).join('\n');
    expect(mismatch).toContain("this tree's HEAD is");
    expect(mismatch).toContain('unseen remote commits are never overwritten');
    expect(mismatch).toContain('verify any local rebase with pnpm worktree:land before updating');
    expect(mismatch).not.toContain('git push');
    expect(mismatch).not.toContain('--force-with-lease');
  });
});

describe('leasePush', () => {
  it('pins the verified local commit and the verified remote head in an explicit lease', () => {
    const local = '1'.repeat(40);
    const remote = '2'.repeat(40);
    expect(leasePush('feat/x', local, remote)).toBe(
      `git push --force-with-lease=refs/heads/feat/x:${remote} origin ${local}:refs/heads/feat/x`,
    );
  });
});

/** A reader over scripted answers, keyed by the path before its query. */
function reader(answers: Record<string, unknown>) {
  const paths: string[] = [];
  const read = (path: string) => {
    paths.push(path);
    const key = path.replace(/\?.*$/, '');
    if (!(key in answers)) throw new Error(`gh api ${path} failed: HTTP 404: Not Found`);
    return answers[key];
  };
  return { read, paths };
}

const [GATE, PROOFS] = REQUIRED_JOBS as [string, string];
const [PACKAGE_WINDOWS, PACKAGE_LINUX] = SKIPPABLE_JOBS as [string, string];
/** A check run as `commits/<sha>/check-runs` answers it: an Actions job's, unless another app is named. */
const check = (name: string, conclusion: string | null = 'success', status = 'completed', app = 'github-actions') => ({ name, status, conclusion, app: { slug: app } });

const prRun = (over: Record<string, unknown> = {}) => ({
  id: 101,
  name: 'CI',
  path: REQUIRED_WORKFLOW_PATH,
  workflow_id: 1,
  event: 'pull_request',
  head_sha: H,
  head_repository: { full_name: REPO },
  status: 'completed',
  conclusion: 'success',
  html_url: `https://github.com/${REPO}/actions/runs/101`,
  created_at: '2026-12-15T11:00:00Z',
  pull_requests: [{ number: 7, head: { sha: H }, base: { ref: 'main', sha: B } }],
  ...over,
});

/** The push run `main` made when it reached B: when origin/main got there, as GitHub saw it. */
const mainRun = (over: Record<string, unknown> = {}) => ({
  id: 50,
  name: 'CI',
  path: REQUIRED_WORKFLOW_PATH,
  workflow_id: 1,
  event: 'push',
  head_branch: 'main',
  head_sha: B,
  head_repository: { full_name: REPO },
  status: 'completed',
  conclusion: 'success',
  created_at: '2026-12-15T10:00:00Z',
  pull_requests: [],
  ...over,
});

/** The runs answer — one key serves both queries (the reader drops the query), so it holds both kinds. */
const runsAnswer = (...runs: unknown[]) => ({ [`repos/${REPO}/actions/runs`]: { total_count: runs.length, workflow_runs: runs } });

const job = (name: string, conclusion: string | null = 'success', status = 'completed') => ({ name, status, conclusion });
const jobsAnswer = (...list: unknown[]) => ({ [`repos/${REPO}/actions/runs/101/jobs`]: { total_count: list.length, jobs: list } });
const checksAnswer = (...list: unknown[]) => ({ [`repos/${REPO}/commits/${H}/check-runs`]: { total_count: list.length, check_runs: list } });

function green(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...runsAnswer(mainRun(), prRun()),
    ...jobsAnswer(job(GATE), job(PROOFS), job(PACKAGE_WINDOWS, 'skipped'), job(PACKAGE_LINUX, 'skipped')),
    // What a pull request's head carries on GitHub: the CI jobs, the packages skipped, CodeQL's analysis and its result.
    ...checksAnswer(
      check(GATE),
      check(PROOFS),
      check(PACKAGE_WINDOWS, 'skipped'),
      check(PACKAGE_LINUX, 'skipped'),
      check('analyze (javascript-typescript)'),
      check('CodeQL', 'success', 'completed', 'github-advanced-security'),
    ),
    [`repos/${REPO}/commits/${H}/status`]: { state: 'pending', total_count: 0, statuses: [] },
    ...over,
  };
}

const judge = (answers: Record<string, unknown>) => checkProblems(reader(answers).read, { repo: REPO, number: 7, head: H, base: B });
const problemsOf = (answers: Record<string, unknown>) => judge(answers).problems.join('\n');
const NO_CI = `no run of ${REQUIRED_WORKFLOW_PATH} for the pull_request event of #7`;

describe('checkProblems', () => {
  it('passes the ci.yml run of this pull request alone, on its base, both required jobs green, packages skipped', () => {
    expect(REQUIRED_JOBS).toEqual(['gate (pnpm check)', 'proofs (affected suites, linux-x86_64)']);
    const { read, paths } = reader(green());
    const judged = checkProblems(read, { repo: REPO, number: 7, head: H, base: B });
    expect(judged.problems).toEqual([]);
    expect(judged.run?.html_url).toBe(`https://github.com/${REPO}/actions/runs/101`);
    expect(paths[0]).toBe(`repos/${REPO}/actions/runs?event=pull_request&head_sha=${H}&per_page=100`);
    expect(paths).toContain(`repos/${REPO}/actions/runs?event=push&branch=main&head_sha=${B}&per_page=100`);
    expect(paths).toContain(`repos/${REPO}/actions/runs/101/jobs?filter=latest&per_page=100`);
  });

  it('reads the newest run of each workflow, so a re-run green after a red counts', () => {
    const older = prRun({ id: 90, conclusion: 'failure' });
    expect(judge(green(runsAnswer(mainRun(), older, prRun()))).problems).toEqual([]);
    const newerRed = prRun({ id: 120, conclusion: 'failure', html_url: 'run-120' });
    expect(problemsOf(green(runsAnswer(mainRun(), prRun(), newerRed)))).toContain('concluded failure');
  });

  it('names a missing run; a push run, a fork run or a workflow only named CI never stands in for it', () => {
    expect(problemsOf(green(runsAnswer(mainRun())))).toContain(NO_CI);
    expect(problemsOf(green(runsAnswer(mainRun(), prRun({ event: 'push', pull_requests: [] }))))).toContain(NO_CI);
    expect(problemsOf(green(runsAnswer(mainRun(), prRun({ head_sha: M }))))).toContain(NO_CI);
    expect(problemsOf(green(runsAnswer(mainRun(), prRun({ head_repository: { full_name: 'someone/Rotaris' } }))))).toContain(NO_CI);
    const namesake = problemsOf(green(runsAnswer(mainRun(), prRun({ path: '.github/workflows/lookalike.yml' }))));
    expect(namesake).toContain(NO_CI);
  });

  it('accepts a run only when it names this pull request and no other — empty or shared attribution blocks', () => {
    const empty = problemsOf(green(runsAnswer(mainRun(), prRun({ pull_requests: [] }))));
    expect(empty).toContain('names no pull request — it is not attributable to #7 alone');
    expect(empty).toContain(NO_CI);
    const shared = problemsOf(
      green(runsAnswer(mainRun(), prRun({ pull_requests: [{ number: 7, base: { sha: B } }, { number: 8, base: { sha: B } }] }))),
    );
    expect(shared).toContain('names 2 pull requests — it is not attributable to #7 alone');
    expect(shared).toContain(NO_CI);
    const another = problemsOf(green(runsAnswer(mainRun(), prRun({ pull_requests: [{ number: 8, head: { sha: H }, base: { sha: B } }] }))));
    expect(another).toContain(NO_CI);
    expect(another).not.toContain('not attributable');
  });

  it('names a pending or red run', () => {
    expect(problemsOf(green(runsAnswer(mainRun(), prRun({ status: 'queued', conclusion: null }))))).toContain('is queued');
    expect(problemsOf(green(runsAnswer(mainRun(), prRun({ conclusion: 'cancelled' }))))).toContain('concluded cancelled');
  });

  it('holds each required job to exactly one completed green run: missing, skipped, red, pending or doubled blocks', () => {
    expect(problemsOf(green(jobsAnswer(job(GATE))))).toContain(`no ${PROOFS} job`);
    expect(problemsOf(green(jobsAnswer(job(PROOFS))))).toContain(`no ${GATE} job`);
    expect(problemsOf(green(jobsAnswer(job(GATE), job(PROOFS, 'skipped'))))).toContain(`${PROOFS} concluded skipped`);
    expect(problemsOf(green(jobsAnswer(job(GATE, 'skipped'), job(PROOFS))))).toContain(`${GATE} concluded skipped`);
    expect(problemsOf(green(jobsAnswer(job(GATE), job(PROOFS, 'failure'))))).toContain(`${PROOFS} concluded failure`);
    expect(problemsOf(green(jobsAnswer(job(GATE), job(PROOFS, null, 'in_progress'))))).toContain(`${PROOFS} is in_progress`);
    expect(problemsOf(green(jobsAnswer(job(GATE), job(GATE), job(PROOFS))))).toContain(`${GATE} appears 2 times`);
  });

  it('lets the two package jobs, by their exact names, be skipped and no other job', () => {
    expect(SKIPPABLE_JOBS).toEqual(['package (windows-x64, development)', 'package (linux-x86_64, development)']);
    expect(judge(green(jobsAnswer(job(GATE), job(PROOFS), job(PACKAGE_WINDOWS, 'skipped')))).problems).toEqual([]);
    expect(problemsOf(green(jobsAnswer(job(GATE), job(PROOFS), job('audit', 'skipped'))))).toContain('job audit concluded skipped');
    expect(problemsOf(green(jobsAnswer(job(GATE), job(PROOFS), job('package (macos-arm64, development)', 'skipped'))))).toContain(
      'job package (macos-arm64, development) concluded skipped',
    );
    expect(problemsOf(green(jobsAnswer(job(GATE), job(PROOFS), job(PACKAGE_LINUX, 'neutral'))))).toContain(`job ${PACKAGE_LINUX} concluded neutral`);
    expect(problemsOf(green(jobsAnswer(job(GATE), job(PROOFS), job('package (linux-x86_64, development)', 'failure'))))).toContain(
      'concluded failure',
    );
    expect(problemsOf(green(jobsAnswer(job(GATE), job(PROOFS), job('other', null, 'in_progress'))))).toContain('job other is in_progress');
  });

  it('names a run that began before origin/main reached B — a re-run keeps its time and its old test merge', () => {
    expect(problemsOf(green(runsAnswer(mainRun(), prRun({ created_at: '2026-12-15T09:59:59Z', run_attempt: 2 }))))).toContain(
      `before origin/main reached ${B.slice(0, 7)} (2026-12-15T10:00:00.000Z)`,
    );
    const stale = problemsOf(green(runsAnswer(mainRun(), prRun({ created_at: '2026-12-15T10:00:00Z' }))));
    expect(stale).toContain('it tested an older base');
    expect(stale).toContain('verify it with pnpm worktree:land');
    expect(stale).toContain('explicit lease that tool names');
    expect(stale).toContain('a re-run does not');
    expect(stale).not.toContain('git push');
    expect(stale).not.toContain('--force-with-lease');
    expect(problemsOf(green(runsAnswer(mainRun(), prRun({ created_at: undefined }))))).toContain('began at an unread time');
  });

  it('cannot judge the base without the push run of main at B, and names a base the run names otherwise or not at all', () => {
    expect(problemsOf(green(runsAnswer(prRun(), mainRun({ head_sha: M }))))).toContain(`no push run of main at ${B.slice(0, 7)}`);
    expect(problemsOf(green(runsAnswer(prRun(), mainRun({ head_branch: 'feat/x' }))))).toContain('no push run of main');
    expect(problemsOf(green(runsAnswer(mainRun(), prRun({ pull_requests: [{ number: 7, head: { sha: H }, base: { sha: M } }] }))))).toContain(
      `names base ${M.slice(0, 7)}, not ${B.slice(0, 7)}`,
    );
    expect(problemsOf(green(runsAnswer(mainRun(), prRun({ pull_requests: [{ number: 7, head: { sha: H } }] }))))).toContain('names base ?');
  });

  it('blocks a neutral check, a skipped one that is not a package job of GitHub Actions, and a red or pending one', () => {
    const checks = (...list: unknown[]) => green(checksAnswer(...list));
    expect(problemsOf(checks(check('CodeQL', 'neutral', 'completed', 'github-advanced-security')))).toContain(
      'check CodeQL (github-advanced-security) concluded neutral',
    );
    expect(problemsOf(checks(check('analyze (javascript-typescript)', 'skipped')))).toContain('check analyze (javascript-typescript) (github-actions) concluded skipped');
    expect(problemsOf(checks(check('package (windows-x64)', 'skipped')))).toContain('check package (windows-x64) (github-actions) concluded skipped');
    expect(problemsOf(checks(check(PACKAGE_WINDOWS, 'skipped', 'completed', 'some-app')))).toContain(`check ${PACKAGE_WINDOWS} (some-app) concluded skipped`);
    expect(problemsOf(checks({ name: PACKAGE_WINDOWS, status: 'completed', conclusion: 'skipped' }))).toContain(`check ${PACKAGE_WINDOWS} concluded skipped`);
    expect(judge(checks(check(PACKAGE_WINDOWS, 'skipped'), check(PACKAGE_LINUX, 'skipped'))).problems).toEqual([]);
    expect(problemsOf(checks(check('quality', 'action_required', 'completed', 'quality-app')))).toContain('check quality (quality-app) concluded action_required');
    expect(problemsOf(checks(check('quality', null, 'queued')))).toContain('check quality is queued');
  });

  it('blocks a red or pending commit status', () => {
    const status = (statuses: unknown[]) => green({ [`repos/${REPO}/commits/${H}/status`]: { state: 'x', total_count: statuses.length, statuses } });
    expect(problemsOf(status([{ context: 'ext', state: 'failure' }]))).toContain('status ext is failure');
    expect(problemsOf(status([{ context: 'ext', state: 'pending' }]))).toContain('status ext is pending');
    expect(judge(status([{ context: 'ext', state: 'success' }])).problems).toEqual([]);
  });

  it('refuses to judge a list longer than the one page it read, or an answer of the wrong shape', () => {
    expect(problemsOf(green({ [`repos/${REPO}/actions/runs`]: { total_count: 101, workflow_runs: [mainRun(), prRun()] } }))).toContain(
      '101 workflow runs, 2 read',
    );
    expect(problemsOf(green({ [`repos/${REPO}/commits/${H}/check-runs`]: { total_count: 150, check_runs: [] } }))).toContain('150 check runs, 0 read');
    expect(problemsOf(green({ [`repos/${REPO}/actions/runs`]: { nope: true } }))).toContain('no workflow_runs');
  });

  it('turns a failed read into a problem, never a pass', () => {
    const answers = green();
    delete answers[`repos/${REPO}/commits/${H}/status`];
    expect(problemsOf(answers)).toContain('HTTP 404');
  });
});

/** A manual dispatch of ci.yml on the branch at H, as `actions/runs?event=workflow_dispatch` answers it. */
const dispatchRun = (over: Record<string, unknown> = {}) => ({
  id: 201,
  name: 'CI',
  path: REQUIRED_WORKFLOW_PATH,
  workflow_id: 1,
  event: 'workflow_dispatch',
  head_branch: 'feat/x',
  head_sha: H,
  head_repository: { full_name: REPO },
  status: 'completed',
  conclusion: 'success',
  html_url: `https://github.com/${REPO}/actions/runs/201`,
  created_at: '2026-12-15T12:00:00Z',
  pull_requests: [],
  ...over,
});
const step = (name: string, conclusion = 'success') => ({ name, status: 'completed', conclusion, number: 1 });
const dispatchJob = (id: number, name: string, conclusion = 'success', steps: unknown[] = []) => ({
  id,
  name,
  status: 'completed',
  conclusion,
  check_run_url: `https://api.github.com/repos/${REPO}/check-runs/${id}`,
  steps,
});
/** The dispatch's jobs: the gate green, the proofs skipped by design, both packages built, the acceptance step green. */
const dispatchJobs = (runId = 201, over: unknown[] | null = null) => ({
  [`repos/${REPO}/actions/runs/${runId}/jobs`]: {
    jobs: over ?? [
      dispatchJob(runId * 10 + 1, REQUIRED_JOBS[0] ?? ''),
      dispatchJob(runId * 10 + 2, PROOFS_JOB, 'skipped'),
      dispatchJob(runId * 10 + 3, 'package (windows-x64, development)'),
      dispatchJob(runId * 10 + 4, ACCEPTANCE_JOB, 'success', [step('Build the AppImage'), step(ACCEPTANCE_STEP)]),
    ],
  },
});
const evidence = (answers: Record<string, unknown>) => dispatchEvidence(reader(answers).read, { repo: REPO, branch: 'feat/x', head: H });

describe('dispatchEvidence', () => {
  it('reads the newest ci.yml dispatch on the branch at H: run green, the acceptance job once and green, its step green', () => {
    expect(DISPATCH_PROOF).toBe('linux-acceptance-proof');
    expect(ACCEPTANCE_JOB).toBe('package (linux-x86_64, development)');
    expect(ACCEPTANCE_STEP).toBe("The installed Debian package's acceptance criteria (ADR-0066)");
    const { read, paths } = reader({ ...runsAnswer(dispatchRun()), ...dispatchJobs() });
    const got = dispatchEvidence(read, { repo: REPO, branch: 'feat/x', head: H });
    expect(got).toEqual({ problems: [], run: { id: 201, html_url: `https://github.com/${REPO}/actions/runs/201` }, skippedProofs: [2012] });
    expect(paths[0]).toBe(`repos/${REPO}/actions/runs?event=workflow_dispatch&head_sha=${H}&per_page=100`);
  });

  it('admits only skipped proof jobs from the dispatch by check id', () => {
    const jobs = PROOF_JOBS.map((name, i) => dispatchJob(10 + i, name, 'skipped'));
    jobs.push(dispatchJob(99, 'unexpected', 'skipped'));
    expect(evidence({ ...runsAnswer(dispatchRun()), ...dispatchJobs(201, jobs) }).skippedProofs).toEqual([10, 11, 12]);
  });

  it('takes the check id from check_run_url, the id the check run carries', () => {
    const job = { ...dispatchJob(5, PROOFS_JOB, 'skipped'), check_run_url: `https://api.github.com/repos/${REPO}/check-runs/77` };
    expect(evidence({ ...runsAnswer(dispatchRun()), ...dispatchJobs(201, [job]) }).skippedProofs).toEqual([77]);
  });

  it('finds no dispatch in another workflow, on another branch or head, from a fork, or of another event', () => {
    for (const other of [
      dispatchRun({ path: '.github/workflows/release.yml' }),
      dispatchRun({ head_branch: 'main' }),
      dispatchRun({ head_sha: M }),
      dispatchRun({ head_repository: { full_name: 'someone/Rotaris' } }),
      dispatchRun({ event: 'push' }),
    ]) {
      const got = evidence({ ...runsAnswer(other), ...dispatchJobs() });
      expect(got.problems).toEqual([`no manual dispatch of ${REQUIRED_WORKFLOW_PATH} on feat/x at ${H.slice(0, 7)}`]);
      expect(got.skippedProofs).toEqual([]);
    }
  });

  it('judges the newest dispatch alone, and admits every dispatch’s skipped proofs job by its id', () => {
    const got = evidence({
      ...runsAnswer(dispatchRun({ id: 150 }), dispatchRun({ id: 201, conclusion: 'failure' })),
      ...dispatchJobs(150),
      ...dispatchJobs(201),
    });
    expect(got.problems.join('\n')).toContain('concluded failure');
    expect(got.skippedProofs).toEqual([1502, 2012]);
    expect(evidence({ ...runsAnswer(dispatchRun({ status: 'in_progress', conclusion: null })), ...dispatchJobs() }).problems.join('\n')).toContain('is in_progress');
  });

  it('names a missing, doubled or red acceptance job, and a missing or red acceptance step', () => {
    const run = runsAnswer(dispatchRun());
    const ok = [step(ACCEPTANCE_STEP)];
    expect(evidence({ ...run, ...dispatchJobs(201, [dispatchJob(1, PROOFS_JOB, 'skipped')]) }).problems.join('\n')).toContain(`no ${ACCEPTANCE_JOB} job`);
    expect(
      evidence({ ...run, ...dispatchJobs(201, [dispatchJob(1, ACCEPTANCE_JOB, 'success', ok), dispatchJob(2, ACCEPTANCE_JOB, 'success', ok)]) }).problems.join('\n'),
    ).toContain(`${ACCEPTANCE_JOB} appears 2 times`);
    expect(evidence({ ...run, ...dispatchJobs(201, [dispatchJob(1, ACCEPTANCE_JOB, 'skipped', ok)]) }).problems.join('\n')).toContain('is completed, skipped');
    expect(evidence({ ...run, ...dispatchJobs(201, [dispatchJob(1, ACCEPTANCE_JOB, 'success', [step('Build the AppImage')])]) }).problems.join('\n')).toContain(
      `has no step "${ACCEPTANCE_STEP}"`,
    );
    // A dispatch from before 2026-12-16 measured the AppImage under the old step name; green or red, it is not this evidence.
    expect(evidence({ ...run, ...dispatchJobs(201, [dispatchJob(1, ACCEPTANCE_JOB, 'success', [step("The AppImage's acceptance criteria (ADR-0066)")])]) }).problems.join('\n')).toContain(
      `has no step "${ACCEPTANCE_STEP}"`,
    );
    expect(evidence({ ...run, ...dispatchJobs(201, [dispatchJob(1, ACCEPTANCE_JOB, 'success', [step(ACCEPTANCE_STEP, 'failure')])]) }).problems.join('\n')).toContain(
      `step "${ACCEPTANCE_STEP}" in dispatch https://github.com/${REPO}/actions/runs/201 is completed, failure`,
    );
    expect(evidence({ ...run, ...dispatchJobs(201, [dispatchJob(1, ACCEPTANCE_JOB, 'success', [step(ACCEPTANCE_STEP, 'skipped')])]) }).problems.join('\n')).toContain(
      'is completed, skipped',
    );
  });

  it('turns a failed read into a problem', () => {
    expect(evidence({}).problems.join('\n')).toContain('HTTP 404');
  });
});

describe('checkProblems — the dispatch’s skipped proofs job', () => {
  const proofsCheck = (id: number, app = 'github-actions') => ({ id, name: PROOFS_JOB, status: 'completed', conclusion: 'skipped', app: { slug: app } });
  const at = (allowSkipped: number[]) => ({ repo: REPO, number: 7, head: H, base: B, allowSkipped });

  it('admits exactly the check ids it is given, as the proofs job of GitHub Actions, and nothing else skipped', () => {
    const answers = green(checksAnswer(check(GATE), check(PROOFS), proofsCheck(2012)));
    expect(checkProblems(reader(answers).read, at([2012])).problems).toEqual([]);
    expect(checkProblems(reader(answers).read, at([])).problems.join('\n')).toContain(`check ${PROOFS_JOB} (github-actions) concluded skipped`);
    expect(checkProblems(reader(answers).read, at([2013])).problems.join('\n')).toContain('concluded skipped');
    const otherApp = green(checksAnswer(check(GATE), check(PROOFS), proofsCheck(2012, 'some-app')));
    expect(checkProblems(reader(otherApp).read, at([2012])).problems.join('\n')).toContain(`check ${PROOFS_JOB} (some-app) concluded skipped`);
    const otherName = green(checksAnswer(check(GATE), check(PROOFS), { ...proofsCheck(2012), name: GATE }));
    expect(checkProblems(reader(otherName).read, at([2012])).problems.join('\n')).toContain(`check ${GATE} (github-actions) concluded skipped`);
  });
});

describe('releaseProbeEvidence — the release workflow\'s own pull_request run admits its seven skipped jobs, by id', () => {
  const RELEASE_URL = `https://github.com/${REPO}/actions/runs/301`;
  const releaseRun = (over: Record<string, unknown> = {}) =>
    prRun({ id: 301, name: 'Release source build probe (7/merge)', path: RELEASE_WORKFLOW_PATH, workflow_id: 2, html_url: RELEASE_URL, ...over });
  const IDS = RELEASE_ONLY_JOBS.map((_, i) => 3010 + i);
  const releaseJob = (name: string, conclusion: string | null, id: number, over: Record<string, unknown> = {}) => ({
    id, name, status: 'completed', conclusion, run_id: 301, head_sha: H, check_run_url: `https://api.github.com/repos/${REPO}/check-runs/${id}`, ...over,
  });
  const allJobs = () => [releaseJob(RELEASE_PROBE_JOB, 'success', 3000), ...RELEASE_ONLY_JOBS.map((name, i) => releaseJob(name, 'skipped', IDS[i]!))];
  const releaseJobs = (list: unknown[] = allJobs()) => ({ [`repos/${REPO}/actions/runs/301/jobs`]: { total_count: list.length, jobs: list } });
  const skippedChecks = (ids: number[] = IDS) => RELEASE_ONLY_JOBS.map((name, i) => ({ id: ids[i], name, status: 'completed', conclusion: 'skipped', app: { slug: 'github-actions' } }));
  const headChecks = (release: unknown[] = skippedChecks()) =>
    checksAnswer(check(GATE), check(PROOFS), check(PACKAGE_WINDOWS, 'skipped'), check(PACKAGE_LINUX, 'skipped'), check(RELEASE_PROBE_JOB), ...release);
  const withProbe = (over: Record<string, unknown> = {}) => green({ ...runsAnswer(mainRun(), prRun(), releaseRun()), ...releaseJobs(), ...headChecks(), ...over });
  const at = { repo: REPO, number: 7, head: H, base: B };
  const probeOf = (answers: Record<string, unknown>) => releaseProbeEvidence(reader(answers).read, at);
  /** What `worktree:land --pr` adds up: the probe's own problems, then the checks judged with the ids it admits. */
  const landing = (answers: Record<string, unknown>) => {
    const probe = probeOf(answers);
    return [...probe.problems, ...checkProblems(reader(answers).read, { ...at, releaseOnlySkipped: probe.releaseOnlySkipped }).problems];
  };

  it('names the release workflow\'s probe and its seven release-only jobs exactly; CI\'s skippable jobs stay the two packages', () => {
    expect(RELEASE_WORKFLOW_PATH).toBe('.github/workflows/release.yml');
    expect(RELEASE_PROBE_JOB).toBe('source build probe (macos-arm64)');
    expect(RELEASE_ONLY_JOBS).toHaveLength(7);
    expect(SKIPPABLE_JOBS).toEqual(['package (windows-x64, development)', 'package (linux-x86_64, development)']);
  });

  it('admits the seven skips of the one green probe run of this pull request, on its head and base, by their check ids', () => {
    const probe = probeOf(withProbe());
    expect(probe).toEqual({ problems: [], run: { id: 301, html_url: RELEASE_URL }, releaseOnlySkipped: IDS });
    expect(landing(withProbe())).toEqual([]);
  });

  it('without that evidence the seven skipped checks block, as before', () => {
    expect(checkProblems(reader(withProbe()).read, at).problems).toEqual(RELEASE_ONLY_JOBS.map((name) => `check ${name} (github-actions) concluded skipped`));
  });

  it('a pull request without a probe run reads no evidence and no problem, and its checks are judged as before', () => {
    expect(probeOf(green())).toEqual({ problems: [], run: null, releaseOnlySkipped: [] });
    expect(landing(green())).toEqual([]);
    // A release-only name skipped with no probe run behind it is not admitted.
    expect(landing(green(headChecks()))).toEqual(RELEASE_ONLY_JOBS.map((name) => `check ${name} (github-actions) concluded skipped`));
  });

  it('admits nothing, and says why, when the run is red, unfinished, on another head or base, ambiguous, or unreadable', () => {
    const cases: [string, Record<string, unknown>, RegExp][] = [
      ['a stale probe despite a current base claim', runsAnswer(mainRun(), prRun(), releaseRun({ created_at: '2026-12-15T09:59:59Z' })), /before origin\/main reached/],
      ['an unreadable probe date', runsAnswer(mainRun(), prRun(), releaseRun({ created_at: null })), /at an unread time/],
      ['a red probe run', runsAnswer(mainRun(), prRun(), releaseRun({ conclusion: 'failure' })), /probe .*runs\/301 is completed, failure/],
      ['an unfinished probe run', runsAnswer(mainRun(), prRun(), releaseRun({ status: 'in_progress', conclusion: null })), /is in_progress, null/],
      ['another base', runsAnswer(mainRun(), prRun(), releaseRun({ pull_requests: [{ number: 7, head: { sha: H }, base: { sha: 'd'.repeat(40) } }] })), /names base ddddddd, not bbbbbbb/],
      ['another head named', runsAnswer(mainRun(), prRun(), releaseRun({ pull_requests: [{ number: 7, head: { sha: 'e'.repeat(40) }, base: { sha: B } }] })), /names head eeeeeee, not aaaaaaa/],
      ['two probe runs', runsAnswer(mainRun(), prRun(), releaseRun(), releaseRun({ id: 302 })), /2 runs for #7 on aaaaaaa — ambiguous/],
      ['more runs than one page', { [`repos/${REPO}/actions/runs`]: { total_count: 500, workflow_runs: [mainRun(), prRun(), releaseRun()] } }, /more than one page, not judged — ambiguous/],
      ['an unreadable job list', {}, /probe: gh api .*runs\/301\/jobs.* failed/],
      ['a paged job list', { [`repos/${REPO}/actions/runs/301/jobs`]: { total_count: 9, jobs: allJobs() } }, /9 jobs, 8 read/],
    ];
    for (const [name, over, problem] of cases) {
      const answers = withProbe(over);
      if (name === 'an unreadable job list') delete answers[`repos/${REPO}/actions/runs/301/jobs`];  // the read fails
      const probe = probeOf(answers);
      expect(probe.releaseOnlySkipped, name).toEqual([]);
      expect(probe.problems.join('\n'), name).toMatch(problem);
      expect(landing(answers).join('\n'), name).toContain('concluded skipped');
    }
  });

  it('admits nothing when the run\'s jobs are not exactly the green probe and the seven skipped jobs of this run at this head', () => {
    const swap = (name: string, change: Record<string, unknown> | null) =>
      allJobs().flatMap((j) => (j.name === name ? (change === null ? [] : [{ ...j, ...change }]) : [j]));
    const [GUARD, BUILD] = RELEASE_ONLY_JOBS as unknown as [string, string];
    const cases: [string, unknown[], RegExp][] = [
      ['a red probe job', swap(RELEASE_PROBE_JOB, { conclusion: 'failure' }), /source build probe \(macos-arm64\) is completed, failure/],
      ['no probe job', swap(RELEASE_PROBE_JOB, null), /holds 0 source build probe \(macos-arm64\) jobs, not one/],
      ['two probe jobs', [...allJobs(), releaseJob(RELEASE_PROBE_JOB, 'success', 3001)], /holds 2 source build probe/],
      ['a release-only job that ran', swap(GUARD, { conclusion: 'success' }), /"guard \(REQ-STARTUP-028, key set and key record\)" is completed, success, not skipped/],
      ['a release-only job missing', swap(BUILD, null), /holds 0 "build \(\$\{\{ matrix\.platform \}\}\)" jobs, not one/],
      ['a job the run should not hold', [...allJobs(), releaseJob('build (macos-arm64)', 'skipped', 3099)], /holds a job it should not: build \(macos-arm64\)/],
      ['a job of another run', swap(GUARD, { run_id: 999 }), /job guard .* is not this run's at aaaaaaa/],
      ['a job at another head', swap(GUARD, { head_sha: 'e'.repeat(40) }), /is not this run's at aaaaaaa/],
    ];
    for (const [name, jobs, problem] of cases) {
      const answers = withProbe(releaseJobs(jobs));
      const probe = probeOf(answers);
      expect(probe.releaseOnlySkipped, name).toEqual([]);
      expect(probe.problems.join('\n'), name).toMatch(problem);
      expect(landing(answers).length, name).toBeGreaterThan(probe.problems.length);
    }
  });

  it('a run that is not this pull request\'s alone, or comes from a fork, is no probe of it, and its skips block', () => {
    for (const run of [
      releaseRun({ pull_requests: [{ number: 7, head: { sha: H }, base: { sha: B } }, { number: 8, head: { sha: H }, base: { sha: B } }] }),
      releaseRun({ pull_requests: [{ number: 8, head: { sha: H }, base: { sha: B } }] }),
      releaseRun({ head_repository: { full_name: 'someone/Rotaris' } }),
      releaseRun({ event: 'push' }),
      releaseRun({ path: '.github/workflows/release-publish.yml' }),
    ]) {
      const answers = withProbe(runsAnswer(mainRun(), prRun(), run));
      expect(probeOf(answers).releaseOnlySkipped, JSON.stringify(run)).toEqual([]);
      expect(landing(answers).join('\n'), JSON.stringify(run)).toContain('concluded skipped');
    }
  });

  it('binds each admitted skip to its id, its name and GitHub Actions: another id, name or app still blocks', () => {
    const otherIds = withProbe(headChecks(skippedChecks(IDS.map((id) => id + 100))));
    expect(landing(otherIds)).toEqual(RELEASE_ONLY_JOBS.map((name) => `check ${name} (github-actions) concluded skipped`));
    const gateBehindAnId = withProbe(headChecks([...skippedChecks(), { id: IDS[0], name: GATE, status: 'completed', conclusion: 'skipped', app: { slug: 'github-actions' } }]));
    expect(landing(gateBehindAnId)).toEqual([`check ${GATE} (github-actions) concluded skipped`]);
    const otherApp = withProbe(headChecks(skippedChecks().map((c, i) => (i === 0 ? { ...c, app: { slug: 'some-app' } } : c))));
    expect(landing(otherApp)).toEqual([`check ${RELEASE_ONLY_JOBS[0]} (some-app) concluded skipped`]);
    const neutral = withProbe(headChecks(skippedChecks().map((c, i) => (i === 0 ? { ...c, conclusion: 'neutral' } : c))));
    expect(landing(neutral)).toEqual([`check ${RELEASE_ONLY_JOBS[0]} (github-actions) concluded neutral`]);
  });
});
