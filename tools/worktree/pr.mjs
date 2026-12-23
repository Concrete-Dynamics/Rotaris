// The pull request a branch proposes, as GitHub holds it, judged for `pnpm worktree:land --pr <n>`: the repository a
// remote URL names, the pull request's own facts, and the checks on its head. GitHub is only read — every call is
// `gh api --method GET repos/<owner>/<name>/…` through `ghReader` — and nothing of the pull request runs here.
// Each judgement answers the reasons it is not ready, in words; an empty list is the only pass, and a read that
// failed or answered a shape it did not expect is a reason, never a pass. The integration it prepares is the owner's
// rebase of a branch that already holds origin/main (docs/clean-room/agent-workflow.md), never a merge commit.
import { oneLine } from './exec.mjs';

/** The workflow whose `pull_request` run is the remote check, known by its file — a name another workflow may share. */
export const REQUIRED_WORKFLOW_PATH = '.github/workflows/ci.yml';
/** Its jobs a pull request's run must hold exactly once each, completed green: the gate (Windows) and the affected proof suites (Linux). */
export const GATE_JOB = 'gate (pnpm check)';
export const PROOFS_JOB = 'proofs (affected suites, linux-x86_64)';
// A skipped matrix job retains its unexpanded name. Only a dispatch's exact check IDs qualify.
export const PROOF_JOBS = [PROOFS_JOB, 'plan proofs', 'proof shard ${{ matrix.index }}'];
export const REQUIRED_JOBS = [GATE_JOB, PROOFS_JOB];
/**
 * The only jobs that may be skipped, by their exact names in `.github/workflows/ci.yml`: the development packages, which
 * run on `main` and a dispatch alone. Anything else skipped, or neutral, blocks.
 */
export const SKIPPABLE_JOBS = ['package (windows-x64, development)', 'package (linux-x86_64, development)'];
/**
 * The release workflow, known by its file. On a pull request that changes it (or release-publish.yml) it runs its source
 * build probe and nothing else, so the same run reports every release-only job skipped: that run's own job, read by
 * `releaseProbeEvidence`, is the only thing that admits those skips — by check id, never by name alone.
 */
export const RELEASE_WORKFLOW_PATH = '.github/workflows/release.yml';
/** The probe, by the name GitHub gives its one matrix entry; it must be green in that run. */
export const RELEASE_PROBE_JOB = 'source build probe (macos-arm64)';
/**
 * The seven jobs such a run reports skipped, by the names GitHub gives them there: dispatch-only, or needing one that is.
 * A skipped matrix job's name is never expanded, so `build` reads as written. `tools/workflows.test.ts` holds the list
 * to release.yml.
 */
export const RELEASE_ONLY_JOBS = Object.freeze([
  'guard (REQ-STARTUP-028, key set and key record)',
  'build (${{ matrix.platform }})',
  'build (linux-x86_64)',
  'manifest, signature and verification (REQ-STARTUP-032, 167, 168)',
  'draft release (REQ-STARTUP-033..035)',
  'publish (PD-STARTUP-015)',
  'overall status (REQ-STARTUP-030)',
]);
/** The app GitHub Actions reports its jobs' check runs as; a skipped package counts only from it. */
const ACTIONS_APP = 'github-actions';
/**
 * The one proof a pull request's run plans and never runs (`tools/proof-run/ci.mjs`'s `SEPARATE`): it measures the
 * installed Debian package (PD-STARTUP-013 revision 2), and a pull request builds and installs no package. Its evidence
 * is a manual dispatch of the workflow on the branch: the job below, and in it the step below, green. The step's name
 * changed on 2026-12-16 from "The AppImage's acceptance criteria (ADR-0066)", so a dispatch that measured the AppImage
 * (run 49795783363 among them) is never read as this evidence.
 */
export const DISPATCH_PROOF = 'linux-acceptance-proof';
export const ACCEPTANCE_JOB = 'package (linux-x86_64, development)';
export const ACCEPTANCE_STEP = "The installed Debian package's acceptance criteria (ADR-0066)";

/** The check run an Actions job reports as: its `check_run_url`'s id, which GitHub makes the job's own id. @param {any} job */
const checkIdOf = (job) => {
  const match = /\/check-runs\/(\d+)$/.exec(String(job?.check_run_url ?? ''));
  return match ? Number(match[1]) : Number(job?.id);
};
/** A repository path `gh api` may read: no query flags, no spaces, never another endpoint family. */
const REPO_PATH = /^repos\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+\/[^\s]+$/;

/** @param {unknown} sha */
const short = (sha) => (typeof sha === 'string' && sha !== '' ? sha.slice(0, 7) : '?');

/** GitHub's names are case-insensitive. @param {unknown} a @param {string} b */
const sameRepo = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();

/**
 * `owner/name` of a GitHub remote URL — https (a token user allowed), `git@github.com:` or `ssh://git@github.com/` —
 * or null for anything else, a local path or another host among them.
 * @param {string | null} url
 * @returns {string | null}
 */
export function githubRepoOf(url) {
  if (url === null) return null;
  const match = /^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(
    url.trim(),
  );
  return match ? `${match[1]}/${match[2]}` : null;
}

/** @typedef {(args: string[]) => import('./exec.mjs').RunResult} Gh */
/** @typedef {(path: string) => any} Read */

/**
 * The one way this tool reaches GitHub: a GET of a repository path, its answer parsed. A path outside a repository,
 * or one carrying anything `gh` could read as a flag, is refused before `gh` runs.
 * @param {Gh} gh
 * @returns {Read}
 */
export function ghReader(gh) {
  return (path) => {
    if (!REPO_PATH.test(path)) throw new Error(`refusing gh api ${path}: only a repository's own reads`);
    const r = gh(['api', '--method', 'GET', path]);
    if (r.status !== 0) throw new Error(`gh api ${path} failed: ${oneLine(r.stderr)}`);
    try {
      return JSON.parse(r.stdout);
    } catch {
      throw new Error(`gh api ${path} answered no JSON`);
    }
  };
}

/**
 * Said beside every piece of advice that would update a published topic: an orchestrated-build bundle is never such
 * a topic (docs/clean-room/agent-workflow.md). A branch name does not tell the tool which it is, so it states it.
 */
export const BUNDLE_EXCEPTION =
  "an orchestrated-build bundle's branch is excluded: never rebase it in place or force-push it; keep its verified head and use a fresh plan";

/**
 * The repair for an owned pull request topic whose branch does not hold the current base: rebase the same topic
 * branch locally and verify it first; only a verified head may update the same branch and pull request, under the
 * explicit lease that tool names pinned to the verified pre-rebase remote head — never a replacement branch or pull
 * request, never a blind force.
 */
export const REBASE_TOPIC =
  `rebase this owned pull request topic locally onto origin/main with pnpm worktree:land and verify the rebased head; only a verified head may update the same branch and pull request, under the explicit lease pinned to the verified pre-rebase remote head that tool names — no replacement branch or pull request and never a blind force (${BUNDLE_EXCEPTION})`;

/**
 * The one authorized update of a published owned topic branch whose verified rebase rewrote it: the same branch and
 * pull request, pushing exactly the verified local commit to the fully named branch, with an explicit lease pinned to
 * the verified pre-rebase remote head observed before the local rebase. Never a blind force.
 * @param {string} branch @param {string} localSha @param {string} remoteSha
 */
export function leasePush(branch, localSha, remoteSha) {
  return `git push --force-with-lease=refs/heads/${branch}:${remoteSha} origin ${localSha}:refs/heads/${branch}`;
}

/**
 * The pull request's own facts against what this tree expects: this repository on both sides (a fork's pull request
 * is never fetched or read further here), open and not a draft, against `main`, proposing this branch at this HEAD,
 * and a test merge GitHub has computed.
 * @param {any} pr the `pulls/<n>` answer
 * @param {{ repo: string, number: number, branch: string, head: string }} expected
 * @returns {string[]}
 */
export function pullRequestProblems(pr, expected) {
  const n = `#${expected.number}`;
  if (pr === null || typeof pr !== 'object') return [`GitHub answered no pull request ${n}`];
  /** @type {string[]} */
  const problems = [];
  if (pr.number !== expected.number) problems.push(`GitHub answered pull request #${String(pr.number)} for ${n}`);
  const baseRepo = pr.base?.repo?.full_name;
  const headRepo = pr.head?.repo?.full_name;
  const owned = sameRepo(headRepo, expected.repo);
  if (!sameRepo(baseRepo, expected.repo)) problems.push(`${n} belongs to ${String(baseRepo ?? 'an unnamed repository')}, not ${expected.repo} (origin)`);
  if (!owned) {
    problems.push(
      `${n} comes from ${String(headRepo ?? 'a deleted repository')} — a fork's pull request is neither fetched nor run on a developer host; it needs an isolated, approved environment`,
    );
  }
  if (pr.merged === true) problems.push(`${n} is already merged`);
  else if (pr.state !== 'open') problems.push(`${n} is ${String(pr.state)}`);
  if (pr.draft === true) problems.push(`${n} is a draft`);
  if (pr.base?.ref !== 'main') problems.push(`${n} targets ${String(pr.base?.ref)}, not main`);
  if (pr.head?.ref !== expected.branch) problems.push(`${n} proposes ${String(pr.head?.ref)}, not ${expected.branch} (this tree's branch)`);
  if (pr.head?.sha !== expected.head) {
    const mismatch = `${n}'s head is ${short(pr.head?.sha)}, this tree's HEAD is ${short(expected.head)} — the pull request and the tree must be the same commit`;
    problems.push(
      owned
        ? `${mismatch}; if this tree does not hold the pull request's remote head, bring it in first — unseen remote commits are never overwritten; verify any local rebase with pnpm worktree:land before updating (${BUNDLE_EXCEPTION})`
        : mismatch,
    );
  }
  if (pr.mergeable === false) {
    problems.push(
      owned
        ? `GitHub reports a conflict between ${n} and main — ${REBASE_TOPIC}`
        : `GitHub reports a conflict between ${n} and main — a fork's pull request is not rebased or updated on a developer host`,
    );
  } else if (pr.mergeable !== true) {
    problems.push(`GitHub has not computed whether ${n} merges yet — run again in a moment`);
  }
  if (typeof pr.merge_commit_sha !== 'string' || pr.merge_commit_sha === '') problems.push(`${n} has no test merge on GitHub`);
  return problems;
}

/**
 * A list GitHub paged, read as one page: the items, or the reason it cannot be judged.
 * @param {any} answer @param {string} field @param {string} what
 * @returns {{ items: any[], problem: string | null }}
 */
function onePage(answer, field, what) {
  const items = answer?.[field];
  if (!Array.isArray(items)) return { items: [], problem: `the ${what} answer holds no ${field}` };
  const total = answer.total_count;
  if (typeof total === 'number' && total > items.length) {
    return { items, problem: `${total} ${what}, ${items.length} read — more than one page, not judged` };
  }
  return { items, problem: null };
}

/**
 * When origin/main reached B, as GitHub saw it: the creation of the first `push` run of `main` at B — no earlier than
 * the push itself — or the reason it cannot be read.
 * @param {Read} read @param {string} repo @param {string} base
 * @returns {{ at: number | null, problem: string | null }}
 */
function landedAt(read, repo, base) {
  const runs = onePage(read(`repos/${repo}/actions/runs?event=push&branch=main&head_sha=${base}&per_page=100`), 'workflow_runs', 'push runs of main');
  const times = runs.items
    .filter((run) => run?.event === 'push' && run.head_branch === 'main' && run.head_sha === base)
    .map((run) => Date.parse(String(run.created_at)))
    .filter((time) => Number.isFinite(time));
  if (times.length === 0) {
    return { at: null, problem: runs.problem ?? `no push run of main at ${short(base)} — when origin/main reached it cannot be read, so whether the pull request's run tested it cannot be judged` };
  }
  return { at: Math.min(...times), problem: runs.problem };
}

/**
 * The checks on the head, judged — nothing missing, pending, red or unattributable passes:
 * - the newest run of every workflow for this pull request's `pull_request` event completed green; a run counts for
 *   it only when it ran on its head from this repository and names this pull request and no other (a push run, a run
 *   naming no pull request or several, never stands in);
 * - among them the run of `.github/workflows/ci.yml` — by its file, never its name — begun after origin/main reached
 *   B, naming B as the base; each of `REQUIRED_JOBS` exactly once in it, completed and green; every other job green,
 *   one of the two `SKIPPABLE_JOBS` skipped at most;
 * - every check run on the head completed green — one of `SKIPPABLE_JOBS`, reported by GitHub Actions, skipped at most —
 *   and every commit status green; a neutral or any other skipped check blocks.
 *
 * What GitHub's records cannot say is which test merge a run checked out: a run names its head (H) and its event,
 * never the merge commit (M) or its tree (T), and its `pull_requests` are computed when read, so their base is
 * today's. B is held two ways that can only block — the base the run names, and its event after B's own push run
 * (a re-run keeps both its creation time and its old test merge; a new push to the branch makes a new one). M and T
 * appear only in the run's own "The commit under test" (`tools/proof-run/ci.mjs identity`), written by the pull
 * request's own code: `worktree:land` names their comparison as the integrating person's binding check, never as proven.
 * `allowSkipped` names check runs by id that may be skipped beyond the packages: the proofs jobs of manual dispatches
 * of the workflow on this head (`dispatchEvidence`), where the proofs job is skipped by design — that job, by its id.
 * `releaseOnlySkipped` names, by id, the seven `RELEASE_ONLY_JOBS` of the one green release.yml probe run of this pull
 * request (`releaseProbeEvidence`); a check of one of those names with any other id still blocks.
 * @param {Read} read
 * @param {{ repo: string, number: number, head: string, base: string, allowSkipped?: number[], releaseOnlySkipped?: number[] }} at
 * @returns {{ problems: string[], run: { id: number, html_url: string } | null }}
 */
export function checkProblems(read, at) {
  /** @type {string[]} */
  const problems = [];
  /** @type {{ id: number, html_url: string } | null} */
  let required = null;
  /** @param {() => void} step */
  const attempt = (step) => {
    try {
      step();
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
    }
  };

  attempt(() => {
    const runs = onePage(read(`repos/${at.repo}/actions/runs?event=pull_request&head_sha=${at.head}&per_page=100`), 'workflow_runs', 'workflow runs');
    if (runs.problem !== null) problems.push(runs.problem);
    const onHead = runs.items.filter((run) => run?.event === 'pull_request' && run.head_sha === at.head && sameRepo(run.head_repository?.full_name, at.repo));
    /** @param {any} run */
    const claims = (run) => (Array.isArray(run.pull_requests) ? run.pull_requests : []);
    const mine = onHead.filter((run) => claims(run).length === 1 && claims(run)[0]?.number === at.number);
    // A run on this head naming no pull request, or this one among others, is no one's evidence — and it blocks.
    const unattributed = onHead.filter(
      (run) => !mine.includes(run) && (claims(run).length === 0 || claims(run).some((/** @type {any} */ pr) => pr?.number === at.number)),
    );
    for (const run of unattributed) {
      problems.push(
        `${String(run.name)} run ${String(run.html_url)} on ${short(at.head)} names ${claims(run).length === 0 ? 'no pull request' : `${claims(run).length} pull requests`} — it is not attributable to #${at.number} alone`,
      );
    }
    /** @type {Map<unknown, any>} */
    const newest = new Map();
    for (const run of mine) {
      const seen = newest.get(run.workflow_id);
      if (seen === undefined || Number(run.id) > Number(seen.id)) newest.set(run.workflow_id, run);
    }
    for (const run of newest.values()) {
      if (run.status !== 'completed') problems.push(`${String(run.name)} run ${String(run.html_url)} is ${String(run.status)}`);
      else if (run.conclusion !== 'success') problems.push(`${String(run.name)} run ${String(run.html_url)} concluded ${String(run.conclusion)}`);
    }
    const ci = [...newest.values()].filter((run) => run.path === REQUIRED_WORKFLOW_PATH);
    if (ci.length !== 1) {
      problems.push(
        ci.length === 0
          ? `no run of ${REQUIRED_WORKFLOW_PATH} for the pull_request event of #${at.number} on ${short(at.head)} attributable to it — the pull request's remote check has not run`
          : `${ci.length} workflows answer to ${REQUIRED_WORKFLOW_PATH} — not judged`,
      );
      return;
    }
    const run = ci[0];
    required = { id: Number(run.id), html_url: String(run.html_url) };
    const claimed = claims(run)[0]?.base?.sha;
    if (claimed !== at.base) problems.push(`run ${String(run.html_url)} names base ${short(claimed)}, not ${short(at.base)} (origin/main)`);
    const landed = landedAt(read, at.repo, at.base);
    const created = Date.parse(String(run.created_at));
    if (landed.problem !== null) problems.push(landed.problem);
    if (landed.at !== null && !(created > landed.at)) {
      problems.push(
        `run ${String(run.html_url)} began ${Number.isFinite(created) ? new Date(created).toISOString() : 'at an unread time'}, before origin/main reached ${short(at.base)} (${new Date(landed.at).toISOString()}) — it tested an older base; rebase the owned topic onto the current origin/main and verify it with pnpm worktree:land before any same-branch update under the explicit lease that tool names — a new head makes a new test merge, a re-run does not (${BUNDLE_EXCEPTION})`,
      );
    }
    const jobs = onePage(read(`repos/${at.repo}/actions/runs/${Number(run.id)}/jobs?filter=latest&per_page=100`), 'jobs', 'jobs');
    if (jobs.problem !== null) problems.push(jobs.problem);
    for (const name of REQUIRED_JOBS) {
      const found = jobs.items.filter((job) => job?.name === name);
      if (found.length !== 1) problems.push(found.length === 0 ? `no ${name} job in run ${String(run.html_url)}` : `${name} appears ${found.length} times in run ${String(run.html_url)}`);
      else if (found[0].status !== 'completed') problems.push(`${name} is ${String(found[0].status)}`);
      else if (found[0].conclusion !== 'success') problems.push(`${name} concluded ${String(found[0].conclusion)}`);
    }
    for (const job of jobs.items) {
      if (REQUIRED_JOBS.includes(job?.name)) continue;
      const settled = job?.conclusion === 'success' || (job?.conclusion === 'skipped' && SKIPPABLE_JOBS.includes(job?.name));
      if (job?.status !== 'completed') problems.push(`job ${String(job?.name)} is ${String(job?.status)}`);
      else if (!settled) problems.push(`job ${String(job.name)} concluded ${String(job.conclusion)}`);
    }
  });

  attempt(() => {
    const checks = onePage(read(`repos/${at.repo}/commits/${at.head}/check-runs?filter=latest&per_page=100`), 'check_runs', 'check runs');
    if (checks.problem !== null) problems.push(checks.problem);
    for (const check of checks.items) {
      if (check?.status !== 'completed') problems.push(`check ${String(check?.name)} is ${String(check?.status)}`);
      else if (
        !(
          check.conclusion === 'success' ||
          (check.conclusion === 'skipped' &&
            check.app?.slug === ACTIONS_APP &&
            (SKIPPABLE_JOBS.includes(check.name) ||
              (PROOF_JOBS.includes(check.name) && (at.allowSkipped ?? []).includes(Number(check.id))) ||
              (RELEASE_ONLY_JOBS.includes(check.name) && (at.releaseOnlySkipped ?? []).includes(Number(check.id)))))
        )
      ) {
        problems.push(`check ${String(check.name)}${check.app?.slug === undefined ? '' : ` (${String(check.app.slug)})`} concluded ${String(check.conclusion)}`);
      }
    }
  });

  attempt(() => {
    const statuses = onePage(read(`repos/${at.repo}/commits/${at.head}/status`), 'statuses', 'commit statuses');
    if (statuses.problem !== null) problems.push(statuses.problem);
    for (const status of statuses.items) {
      if (status?.state !== 'success') problems.push(`status ${String(status?.context)} is ${String(status?.state)}`);
    }
  });

  return { problems, run: required };
}

/**
 * The release workflow's own `pull_request` run for this pull request, when it has one (`RELEASE_WORKFLOW_PATH`): the
 * runs of that file on this head from this repository naming this pull request alone. None is no evidence and no
 * problem — a pull request that does not touch the release workflow has no probe, and admits no release-only skip.
 * Exactly one is read: completed green, naming this head and the base B; its jobs exactly `RELEASE_PROBE_JOB`, completed
 * green, and each of `RELEASE_ONLY_JOBS` once, completed skipped, every job of this run at this head. Only then are those
 * seven jobs' check run ids answered (`releaseOnlySkipped`); any other reading answers its problems and no id, so the
 * skipped checks block as before. Several such runs are ambiguous and admit nothing.
 * @param {Read} read
 * @param {{ repo: string, number: number, head: string, base: string }} at
 * @returns {{ problems: string[], run: { id: number, html_url: string } | null, releaseOnlySkipped: number[] }}
 */
export function releaseProbeEvidence(read, at) {
  /** @type {string[]} */
  const problems = [];
  /** @type {{ id: number, html_url: string } | null} */
  let run = null;
  const none = () => ({ problems, run, releaseOnlySkipped: /** @type {number[]} */ ([]) });
  try {
    const runs = onePage(read(`repos/${at.repo}/actions/runs?event=pull_request&head_sha=${at.head}&per_page=100`), 'workflow_runs', 'workflow runs');
    /** @param {any} item */
    const claims = (item) => (Array.isArray(item.pull_requests) ? item.pull_requests : []);
    const mine = runs.items.filter(
      (item) =>
        item?.event === 'pull_request' &&
        item.path === RELEASE_WORKFLOW_PATH &&
        item.head_sha === at.head &&
        sameRepo(item.head_repository?.full_name, at.repo) &&
        claims(item).length === 1 &&
        claims(item)[0]?.number === at.number,
    );
    if (mine.length === 0) {
      if (runs.problem !== null) problems.push(`${RELEASE_WORKFLOW_PATH} probe: ${runs.problem}`);
      return none();
    }
    if (runs.problem !== null || mine.length > 1) {
      problems.push(`${RELEASE_WORKFLOW_PATH} probe: ${runs.problem ?? `${mine.length} runs for #${at.number} on ${short(at.head)}`} — ambiguous, so no release-only job's skip is admitted`);
      return none();
    }
    const item = mine[0];
    run = { id: Number(item.id), html_url: String(item.html_url) };
    const where = `${RELEASE_WORKFLOW_PATH} probe ${run.html_url}`;
    if (item.status !== 'completed' || item.conclusion !== 'success') problems.push(`${where} is ${String(item.status)}, ${String(item.conclusion)}`);
    const pr = claims(item)[0];
    if (pr?.head?.sha !== at.head) problems.push(`${where} names head ${short(pr?.head?.sha)}, not ${short(at.head)}`);
    if (pr?.base?.sha !== at.base) problems.push(`${where} names base ${short(pr?.base?.sha)}, not ${short(at.base)} (origin/main)`);
    // The reported base can advance without the probe's test merge changing, just as for CI.
    const landed = landedAt(read, at.repo, at.base);
    const created = Date.parse(String(item.created_at));
    if (landed.problem !== null) problems.push(landed.problem);
    if (landed.at !== null && !(created > landed.at)) {
      problems.push(`${where} began ${Number.isFinite(created) ? new Date(created).toISOString() : 'at an unread time'}, at or before origin/main reached ${short(at.base)} — a fresh probe is required`);
    }
    const jobs = onePage(read(`repos/${at.repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`), 'jobs', 'jobs');
    if (jobs.problem !== null) problems.push(`${where}: ${jobs.problem}`);
    /** @param {string} name */
    const named = (name) => jobs.items.filter((job) => job?.name === name);
    const probe = named(RELEASE_PROBE_JOB);
    if (probe.length !== 1) problems.push(`${where} holds ${probe.length} ${RELEASE_PROBE_JOB} jobs, not one`);
    else if (probe[0].status !== 'completed' || probe[0].conclusion !== 'success') problems.push(`${where}: ${RELEASE_PROBE_JOB} is ${String(probe[0].status)}, ${String(probe[0].conclusion)}`);
    for (const name of RELEASE_ONLY_JOBS) {
      const found = named(name);
      if (found.length !== 1) problems.push(`${where} holds ${found.length} "${name}" jobs, not one`);
      else if (found[0].status !== 'completed' || found[0].conclusion !== 'skipped') problems.push(`${where}: "${name}" is ${String(found[0].status)}, ${String(found[0].conclusion)}, not skipped`);
    }
    for (const job of jobs.items) {
      if (job?.name !== RELEASE_PROBE_JOB && !RELEASE_ONLY_JOBS.includes(job?.name)) problems.push(`${where} holds a job it should not: ${String(job?.name)}`);
      if (Number(job?.run_id) !== run.id || job?.head_sha !== at.head) problems.push(`${where}: job ${String(job?.name)} is not this run's at ${short(at.head)}`);
    }
    if (problems.length > 0) return none();
    return { problems, run, releaseOnlySkipped: RELEASE_ONLY_JOBS.map((name) => checkIdOf(named(name)[0])) };
  } catch (err) {
    problems.push(`${RELEASE_WORKFLOW_PATH} probe: ${err instanceof Error ? err.message : String(err)}`);
    return none();
  }
}

/**
 * The manual dispatch that carries `DISPATCH_PROOF` for a pull request: the newest `workflow_dispatch` run of
 * `.github/workflows/ci.yml` — by its file — on this branch at this head, from this repository, completed green, with
 * `ACCEPTANCE_JOB` exactly once and green and in it `ACCEPTANCE_STEP` exactly once and green. Also answered: the check
 * run ids of every such dispatch's skipped proofs job, the one skip `checkProblems` admits beyond the packages.
 *
 * A dispatch runs on the branch head H, never on the test merge M: it holds T only when H's own tree is T, which the
 * caller checks. Its acceptance report is a person's to judge; this reads only that the step passed.
 * @param {Read} read
 * @param {{ repo: string, branch: string, head: string }} at
 * @returns {{ problems: string[], run: { id: number, html_url: string } | null, skippedProofs: number[] }}
 */
export function dispatchEvidence(read, at) {
  /** @type {string[]} */
  const problems = [];
  /** @type {number[]} */
  const skippedProofs = [];
  /** @type {{ id: number, html_url: string } | null} */
  let run = null;
  try {
    const runs = onePage(read(`repos/${at.repo}/actions/runs?event=workflow_dispatch&head_sha=${at.head}&per_page=100`), 'workflow_runs', 'dispatch runs');
    if (runs.problem !== null) problems.push(runs.problem);
    const mine = runs.items.filter(
      (item) =>
        item?.event === 'workflow_dispatch' &&
        item.path === REQUIRED_WORKFLOW_PATH &&
        item.head_sha === at.head &&
        item.head_branch === at.branch &&
        sameRepo(item.head_repository?.full_name, at.repo),
    );
    if (mine.length === 0) {
      problems.push(`no manual dispatch of ${REQUIRED_WORKFLOW_PATH} on ${at.branch} at ${short(at.head)}`);
      return { problems, run, skippedProofs };
    }
    const newest = mine.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a));
    for (const item of mine) {
      const jobs = onePage(read(`repos/${at.repo}/actions/runs/${Number(item.id)}/jobs?filter=latest&per_page=100`), 'jobs', 'jobs');
      for (const job of jobs.items) if (PROOF_JOBS.includes(job?.name) && job.conclusion === 'skipped') skippedProofs.push(checkIdOf(job));
      if (item !== newest) continue;
      run = { id: Number(item.id), html_url: String(item.html_url) };
      if (jobs.problem !== null) problems.push(jobs.problem);
      if (item.status !== 'completed') problems.push(`dispatch ${run.html_url} is ${String(item.status)}`);
      else if (item.conclusion !== 'success') problems.push(`dispatch ${run.html_url} concluded ${String(item.conclusion)}`);
      const found = jobs.items.filter((job) => job?.name === ACCEPTANCE_JOB);
      if (found.length !== 1) {
        problems.push(found.length === 0 ? `no ${ACCEPTANCE_JOB} job in dispatch ${run.html_url}` : `${ACCEPTANCE_JOB} appears ${found.length} times in dispatch ${run.html_url}`);
        continue;
      }
      if (found[0].status !== 'completed' || found[0].conclusion !== 'success') {
        problems.push(`${ACCEPTANCE_JOB} in dispatch ${run.html_url} is ${String(found[0].status)}, ${String(found[0].conclusion)}`);
      }
      const steps = (Array.isArray(found[0].steps) ? found[0].steps : []).filter((/** @type {any} */ step) => step?.name === ACCEPTANCE_STEP);
      if (steps.length !== 1) problems.push(`${ACCEPTANCE_JOB} in dispatch ${run.html_url} has ${steps.length === 0 ? 'no' : steps.length} step "${ACCEPTANCE_STEP}"`);
      else if (steps[0].status !== 'completed' || steps[0].conclusion !== 'success') {
        problems.push(`step "${ACCEPTANCE_STEP}" in dispatch ${run.html_url} is ${String(steps[0].status)}, ${String(steps[0].conclusion)}`);
      }
    }
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
  }
  return { problems, run, skippedProofs };
}
