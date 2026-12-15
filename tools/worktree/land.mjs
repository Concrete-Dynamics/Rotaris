#!/usr/bin/env node
// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
// `pnpm worktree:land` — a branch's readiness for its pull request, read locally. Since 2026-12-15 a change reaches
// `main` through one pull request alone, squash-merged by a person once its remote checks are green
// (docs/development/workflow.md); this tool no longer lands anything. It fetches origin/main and reads — it never
// pushes, rebases, merges, removes a worktree or deletes a branch, and it runs neither the gate nor a proof suite,
// however clean the tree: those are the pull request's remote checks.
//
// Without --pr it judges the branch before publication; with --pr <n> it judges the pull request GitHub holds
// (`gh api`, GET only — `pr.mjs`), its synthetic test merge, an isolated squash preview of it, and its checks.
import { resolve } from 'node:path';
import { isMainModule, oneLine } from './exec.mjs';
import * as git from './git.mjs';
import { overlapWithMain } from './overlaps.mjs';
import {
  ACCEPTANCE_JOB,
  ACCEPTANCE_STEP,
  DISPATCH_PROOF,
  REQUIRED_JOBS,
  REQUIRED_WORKFLOW_PATH,
  checkProblems,
  dispatchEvidence,
  ghReader,
  githubRepoOf,
  pullRequestProblems,
} from './pr.mjs';
import { defaultDeps, measured } from './steps.mjs';

export const USAGE = `pnpm worktree:land [--pr <number>] [--worktree=<path>]

A branch's readiness for its pull request, read locally (docs/development/workflow.md). Nothing is
pushed, rebased, merged or removed here, and no gate or proof suite runs, however clean the tree:
the pull request's remote checks run them, and a person squash-merges once they are green.

Without --pr — the branch before its pull request:
  git fetch origin main                  # B, the current base
  the tree clean, on its own branch, not main; B an ancestor of HEAD (a stale base stops: rebase
    a branch not yet published, merge origin/main into a published one — never a force)
  the published branch, if any, an ancestor of HEAD; its upstream main or itself
  verify:plan, strict, over B..HEAD      # review or an unmapped path stops — no flag stands in
  ready: the commands that publish the branch and open the pull request are printed, never run

With --pr <number> — the pull request GitHub holds, read with gh api (GET only):
  origin's repository on both sides (a fork's is not read further), open, against main,
    proposing this branch at HEAD, mergeable
  refs/pull/<n>/merge as origin holds it: parents exactly B and HEAD; T its tree
  git merge-tree B HEAD                  # the isolated squash preview: clean, and its tree is T
  verify:plan, strict, over B..merge     # a rename or a deletion names both paths
  the checks on HEAD: the run of .github/workflows/ci.yml (its file, not its name) for this pull
    request's pull_request event, naming this pull request alone, begun after main reached B;
    'gate (pnpm check)' and 'proofs (affected suites, linux-x86_64)' each exactly once and green,
    the two package jobs (exact names) skipped at most; a neutral or any other skipped check,
    and anything missing, pending, red or unattributed, blocks
  a plan naming linux-acceptance-proof, which no pull request's check runs, also needs B in HEAD,
    HEAD's tree equal to T and the newest manual dispatch of ci.yml on this branch at HEAD green,
    its 'package (linux-x86_64, development)' job once and green with the step "The AppImage's
    acceptance criteria (ADR-0066)" green; that dispatch's proofs job, skipped by design, is the one
    further skip admitted, by its check id. A person dispatches it and judges its report: it shows
    H and T, never the test merge, and approves nothing. Without --pr the duty is named.
  ready for a person's squash merge as far as GitHub's records show — they never name the test
    merge a run tested, so comparing B, H, M and T with the run's "The commit under test" is the
    merging person's binding check; run it again right before merging

Gone: --skip-proofs, --reviewed, --keep, --max-attempts. The tool no longer lands, so there is no
step to skip, confirm, keep or retry, and no bypass.

Exit codes: 0 ready · 1 not ready (each reason named) or refused · 2 usage
`;

/** The landing flags the push-to-main sequence took: refused by name, never ignored. */
const REMOVED = ['--skip-proofs', '--reviewed', '--keep', '--max-attempts'];

/**
 * @param {string[]} args
 * @returns {{ pr: number | null, worktree: string | null, help: boolean, removed: string[], unknown: string[] }}
 */
export function parseLandArgs(args) {
  const parsed = { pr: null, worktree: null, help: false, removed: [], unknown: [] };
  /** `--name=value` or `--name value`; undefined when the value is missing. */
  const valueOf = (a, name, i) => {
    if (a.startsWith(`${name}=`)) return { value: a.slice(name.length + 1), used: 0 };
    const next = args[i + 1];
    return next === undefined || next.startsWith('--') ? { value: '', used: 0 } : { value: next, used: 1 };
  };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    const name = a.replace(/=.*$/, '');
    if (a === '--help' || a === '-h') {
      parsed.help = true;
      continue;
    }
    if (REMOVED.includes(name)) {
      parsed.removed.push(name);
      if (name === '--max-attempts' && a === name && args[i + 1] !== undefined && !args[i + 1].startsWith('--')) i += 1;
      continue;
    }
    if (name === '--pr' || name === '--worktree') {
      const { value, used } = valueOf(a, name, i);
      i += used;
      if (value === '') parsed.unknown.push(`${name} (missing value)`);
      else if (name === '--worktree') parsed.worktree = value;
      else if (/^[1-9][0-9]{0,9}$/.test(value)) parsed.pr = Number(value);
      else parsed.unknown.push(`--pr (not a pull request number: ${value})`);
      continue;
    }
    parsed.unknown.push(a);
  }
  return parsed;
}

/**
 * @param {{ argv: string[], cwd?: string, deps?: import('./steps.mjs').Deps }} options
 * @returns {number} the exit code
 */
export function runLand({ argv, cwd = process.cwd(), deps = defaultDeps({ via: 'worktree:land' }) }) {
  const parsed = parseLandArgs(argv);
  if (parsed.help) {
    deps.log(USAGE);
    return 0;
  }
  if (parsed.removed.length > 0) {
    for (const flag of parsed.removed) {
      deps.error(
        `worktree:land: ${flag} is gone — worktree:land no longer pushes, gates or cleans up, so there is nothing to skip, confirm, keep or retry, and no bypass (docs/development/workflow.md)`,
      );
    }
    return 2;
  }
  if (parsed.unknown.length > 0) {
    deps.error(`worktree:land: unknown argument ${parsed.unknown.join(' ')} (known: --pr --worktree --help)`);
    return 2;
  }

  const tree = parsed.worktree !== null ? resolve(cwd, parsed.worktree) : cwd;
  const root = git.repoRoot(tree);
  if (root === null) {
    deps.error(`worktree:land: ${tree} is not inside a git repository`);
    return 1;
  }
  // The operation first: a rebase in progress leaves HEAD detached, and naming the rebase is the help the
  // operator needs (finish it or abort it), not "detached".
  const operation = git.operationInProgress(root);
  if (operation !== null) {
    deps.error(`worktree:land: a ${operation} is in progress in ${root} — finish it (or abort it), then run again`);
    return 1;
  }
  const branch = git.currentBranch(root);
  if (branch === null) {
    deps.error(`worktree:land: HEAD is detached in ${root} — run it where the branch is checked out`);
    return 1;
  }
  if (branch === 'main' || branch === 'master') {
    deps.error(`worktree:land: '${branch}' is the pull request's target, never its branch; run it in the branch's own worktree`);
    return 1;
  }
  // Trailing whitespace only: the first line's leading space is half of its status column.
  const dirty = git.porcelain(root).trimEnd();
  if (dirty !== '') {
    deps.error('worktree:land: the branch tree holds uncommitted changes — they are in no pull request:');
    const lines = dirty.split('\n');
    for (const line of lines.slice(0, 12)) deps.error(`  ${line}`);
    if (lines.length > 12) deps.error('  …');
    deps.error('  commit them, or set them aside as a patch outside the checkout, then run again');
    return 1;
  }
  if (!git.hasOrigin(root)) {
    deps.error('worktree:land: this needs an `origin` remote — the pull request is opened there');
    return 1;
  }

  deps.log('worktree:land: fetching origin/main');
  const fetch = measured({ kind: 'other', label: 'fetch', command: 'git fetch origin main', cwd: root, via: 'worktree:land' }, () =>
    git.git(['fetch', 'origin', 'main'], { cwd: root }),
  );
  if (fetch.status !== 0) {
    deps.error(`worktree:land: git fetch failed: ${oneLine(fetch.stderr)}`);
    return 1;
  }
  const base = git.revParse(root, 'origin/main');
  const head = git.revParse(root, 'HEAD');
  if (base === null || head === null) {
    deps.error(`worktree:land: cannot read ${base === null ? 'origin/main' : 'HEAD'}`);
    return 1;
  }

  /** The reasons a run is not ready, then the repair lines; a run that is not ready prints no handoff. */
  const notReady = (what, reasons, repair = []) => {
    deps.error(`worktree:land: not ready — ${what}:`);
    for (const reason of reasons) deps.error(`  - ${reason}`);
    for (const line of repair) deps.error(`  ${line}`);
    return 1;
  };

  /** verify:plan, strict: review owed or an unmapped path is a reason, and nothing stands in for resolving it. */
  const planReasons = (files) => {
    let plan;
    try {
      plan = deps.plan(files);
    } catch (err) {
      return { plan: null, reasons: [`the verification plan was not readable — ${err instanceof Error ? err.message : String(err)}`] };
    }
    const reasons = [
      ...plan.review.map((item) => `verify:plan asks for review: ${item.path} — ${item.reason}`),
      ...plan.unknown.map((path) => `verify:plan: ${path} — unmapped; name the suite it belongs to`),
    ];
    return { plan, reasons };
  };

  /** The closing report docs/development/workflow.md fixes: four labelled lines, never a fifth field. */
  const handoff = (state, beweis, open, next) => {
    deps.log('worktree:land: handoff');
    deps.log(`  Zustand: ${state}`);
    deps.log(`  Beweise: ${beweis}`);
    deps.log(`  Offen: ${open}`);
    deps.log(`  Nächster Schritt: ${next}`);
  };

  const proofsLine = (plan) =>
    plan.proofs.length > 0 ? `proof suites ${plan.proofs.join(', ')}` : 'no proof suite';

  /** The command a person runs for the dispatch; this tool never dispatches anything. */
  const dispatchCommand = `gh workflow run ${REQUIRED_WORKFLOW_PATH.replace(/^\.github\/workflows\//, '')} --ref ${branch}`;
  const dispatchDuty = `the plan names ${DISPATCH_PROOF}, which no pull request's check runs: it is owed by a manual dispatch of ${REQUIRED_WORKFLOW_PATH} on ${branch} — once the branch is published and holds origin/main, so its head's tree is the test merge's — whose ${ACCEPTANCE_JOB} job passes "${ACCEPTANCE_STEP}"; a person dispatches it (${dispatchCommand}), and pnpm worktree:land --pr <number> requires it`;

  if (parsed.pr !== null) return prReadiness(parsed.pr);
  return branchReadiness();

  /** Before the pull request: the branch, its base, its published copy and its plan. */
  function branchReadiness() {
    const what = `${branch} at ${head.slice(0, 7)} over origin/main ${base.slice(0, 7)}`;
    if (head === base || git.isAncestor(root, head, base)) {
      return notReady(what, ['HEAD is already on origin/main — the branch has nothing to propose']);
    }
    const published = git.lsRemote(root, `refs/heads/${branch}`);
    if (!published.ok) return notReady(what, [`origin did not answer for refs/heads/${branch}`]);

    if (!git.isAncestor(root, base, head)) {
      const reasons = [];
      const overlap = overlapWithMain(root, 'HEAD', base);
      reasons.push(`origin/main moved to ${base.slice(0, 7)} since this branch forked${overlap === null ? '' : ` at ${overlap.fork.slice(0, 7)}`} — the base is stale`);
      const preview = git.mergeTree(root, base, head);
      if (preview.status === 'conflict') reasons.push(`it conflicts with origin/main in ${preview.conflicts.length} file(s): ${preview.conflicts.join(', ')}`);
      else if (preview.status === 'clean') reasons.push('it merges cleanly with origin/main');
      else reasons.push(`the merge preview failed: ${preview.error}`);
      if (overlap !== null && overlap.both.length > 0) {
        reasons.push(`both sides changed ${overlap.both.join(', ')} — read them after updating: a textually clean merge can still hold two rewrites`);
      }
      const repair =
        published.sha === null
          ? ['the branch is not published yet, so it may be rewritten: git rebase origin/main, resolve by reading both sides, then run again']
          : [`the branch is published (origin ${published.sha.slice(0, 7)}), so it is never rewritten: git merge origin/main, resolve by reading both sides, then run again`];
      return notReady(what, reasons, repair);
    }

    const reasons = [];
    let next = `git push -u origin ${branch} (a normal push, never a force); gh pr create --base main --head ${branch}; then pnpm worktree:land --pr <number>`;
    if (published.sha !== null && published.sha !== head) {
      if (!git.hasCommit(root, published.sha)) {
        reasons.push(`origin's ${branch} is at ${published.sha.slice(0, 7)}, which this clone does not hold — fetch it and merge it into the branch (never a force)`);
      } else if (git.isAncestor(root, published.sha, head)) {
        next = `git push origin ${branch} (a fast-forward of the published branch, never a force); then pnpm worktree:land --pr <number>`;
      } else {
        reasons.push(
          `the published ${branch} (${published.sha.slice(0, 7)}) is not an ancestor of HEAD — published history is never rewritten: put this work on a new branch and open a new pull request`,
        );
      }
    } else if (published.sha === head) {
      next = `gh pr create --base main --head ${branch} unless its pull request is open; then pnpm worktree:land --pr <number>`;
    }
    const upstream = git.upstreamOf(root, branch);
    if (upstream !== null && upstream !== 'origin/main' && upstream !== `origin/${branch}`) {
      reasons.push(`${branch} tracks ${upstream} — its pull request's head is origin/${branch}, its target main`);
    }

    let files;
    try {
      files = git.changedPaths(root, base, head);
    } catch (err) {
      return notReady(what, [err.message]);
    }
    const { plan, reasons: planned } = planReasons(files);
    reasons.push(...planned);
    const owesDispatch = plan !== null && plan.proofs.includes(DISPATCH_PROOF);
    if (owesDispatch) deps.log(`worktree:land: ${dispatchDuty}`);
    if (reasons.length > 0) {
      const repair =
        planned.length > 0
          ? [
              "a review or an unmapped path is resolved only in the plan itself: map the path to the suites it owes in tools/verify-plan/map.mjs, then run again — until then CI's proofs job fails too, and no written reason, reviewer vote or flag turns it green",
            ]
          : [];
      return notReady(what, reasons, repair);
    }
    handoff(
      `${branch} at ${head.slice(0, 7)} is ready for a pull request against main (origin/main ${base.slice(0, 7)}, clean); nothing was pushed or rewritten`,
      `verify:plan strict over ${base.slice(0, 7)}..${head.slice(0, 7)}: ${files.length} path(s), ${proofsLine(plan)} — the pull request's remote checks run them; no gate or proof suite ran here`,
      `the publication and the pull request; the merge is a person's, once the remote checks are green${owesDispatch ? `; ${DISPATCH_PROOF} by a manual dispatch on ${branch} (above)` : ''}`,
      next,
    );
    return 0;
  }

  /** The pull request GitHub holds, its test merge, the squash preview and the checks. */
  function prReadiness(number) {
    const what = `pull request #${number} for ${branch} at ${head.slice(0, 7)}`;
    const url = git.configValue(root, 'remote.origin.url');
    const repo = githubRepoOf(url);
    if (repo === null) return notReady(what, [`origin's URL ${url ?? '(none)'} names no GitHub repository — the pull request cannot be matched to it`]);
    const read = ghReader(deps.gh);

    let pr;
    try {
      pr = read(`repos/${repo}/pulls/${number}`);
    } catch (err) {
      return notReady(what, [err.message]);
    }
    const stated = pullRequestProblems(pr, { repo, number, branch, head });
    if (stated.length > 0) return notReady(what, stated);

    // The integration refs as origin holds them now, then their objects — fetched into no ref and no FETCH_HEAD.
    const reasons = [];
    const prHead = git.lsRemote(root, `refs/pull/${number}/head`);
    const prMerge = git.lsRemote(root, `refs/pull/${number}/merge`);
    if (!prHead.ok || !prMerge.ok) return notReady(what, [`origin did not answer for refs/pull/${number}/*`]);
    if (prHead.sha !== head) reasons.push(`refs/pull/${number}/head is ${prHead.sha?.slice(0, 7) ?? 'absent'}, not HEAD ${head.slice(0, 7)}`);
    if (prMerge.sha === null) reasons.push(`refs/pull/${number}/merge is absent — GitHub has not computed the test merge`);
    else if (prMerge.sha !== pr.merge_commit_sha) {
      reasons.push(`refs/pull/${number}/merge is ${prMerge.sha.slice(0, 7)}, GitHub's answer ${String(pr.merge_commit_sha).slice(0, 7)} — it is being recomputed; run again`);
    }
    if (reasons.length > 0) return notReady(what, reasons);
    const merge = prMerge.sha;
    const fetched = git.git(['fetch', '--no-write-fetch-head', '--no-tags', '--no-recurse-submodules', 'origin', `refs/pull/${number}/merge`], { cwd: root });
    if (fetched.status !== 0 || !git.hasCommit(root, merge)) {
      return notReady(what, [`the test merge ${merge.slice(0, 7)} could not be fetched: ${oneLine(fetched.stderr)}`]);
    }

    const parents = git.commitParents(root, merge) ?? [];
    if (parents.length !== 2 || parents[0] !== base || parents[1] !== head) {
      reasons.push(
        `the test merge's parents are ${parents.map((sha) => sha.slice(0, 7)).join(' ') || '?'}, not ${base.slice(0, 7)} ${head.slice(0, 7)} (origin/main, HEAD)${parents[0] !== base ? ' — origin/main moved since GitHub computed it; run again once it has recomputed' : ''}`,
      );
    }
    const mergeTreeSha = git.treeOf(root, merge);
    const preview = git.mergeTree(root, base, head);
    if (preview.status === 'conflict') reasons.push(`the squash preview of HEAD onto origin/main conflicts in ${preview.conflicts.join(', ')}`);
    else if (preview.status === 'error') reasons.push(`the squash preview failed: ${preview.error}`);
    else if (preview.tree !== mergeTreeSha) {
      reasons.push(`the squash preview's tree ${preview.tree?.slice(0, 7)} differs from the test merge's tree ${mergeTreeSha?.slice(0, 7) ?? '?'}`);
    }

    let files = [];
    try {
      files = git.changedPaths(root, base, merge);
    } catch (err) {
      reasons.push(err.message);
    }
    const { plan, reasons: planned } = planReasons(files);
    reasons.push(...planned);

    // Every manual dispatch on this head is read: its proofs job, skipped by design, is the one skip admitted beyond
    // the packages, by its check id. Its acceptance evidence counts only when the plan owes DISPATCH_PROOF.
    const dispatch = dispatchEvidence(read, { repo, branch, head });
    const checks = checkProblems(read, { repo, number, head, base, allowSkipped: dispatch.skippedProofs });
    reasons.push(...checks.problems);
    const repair = [];
    const owesDispatch = plan !== null && plan.proofs.includes(DISPATCH_PROOF);
    if (owesDispatch) {
      const holdsBase = git.isAncestor(root, base, head);
      const headTree = git.treeOf(root, 'HEAD');
      const owed = [];
      if (!holdsBase) owed.push(`origin/main ${base.slice(0, 7)} is not in HEAD, so a dispatch on the branch would test another tree than the test merge's`);
      if (headTree !== mergeTreeSha) owed.push(`HEAD's tree ${headTree?.slice(0, 7) ?? '?'} is not the test merge's tree ${mergeTreeSha?.slice(0, 7) ?? '?'}`);
      owed.push(...dispatch.problems);
      if (owed.length > 0) {
        reasons.push(...owed.map((reason) => `${DISPATCH_PROOF}: ${reason}`));
        repair.push(
          `${DISPATCH_PROOF} runs only in ${ACCEPTANCE_JOB} of a manual dispatch, never in the pull request's checks: ${holdsBase ? '' : 'merge origin/main into the branch (a published branch is never rebased) and push it; then '}a person dispatches ${REQUIRED_WORKFLOW_PATH} on ${branch} at its pushed head (${dispatchCommand}, or Actions › CI › Run workflow on ${branch}), waits for it to finish, and runs pnpm worktree:land --pr ${number} again — this tool never dispatches`,
        );
      }
    }
    if (reasons.length > 0) return notReady(what, reasons, repair);

    const t = mergeTreeSha.slice(0, 7);
    deps.log(`worktree:land: B ${base} · H ${head} · M ${merge} · T ${mergeTreeSha}`);
    // GitHub's records name a run's head and event, never the test merge it checked out: M and T appear only in the
    // run's own "The commit under test", which the pull request's code writes. That comparison stays the person's.
    handoff(
      `#${number} is ready for a person's squash merge as far as GitHub's records show: base main at ${base.slice(0, 7)}, head ${branch} at ${head.slice(0, 7)}, test merge ${merge.slice(0, 7)}, tree ${t}`,
      `the test merge's parents are exactly origin/main and HEAD; the isolated squash preview (git merge-tree) gives its tree; verify:plan strict over ${files.length} path(s), ${proofsLine(plan)}; ${REQUIRED_WORKFLOW_PATH} run ${checks.run.html_url}, begun after main reached ${base.slice(0, 7)}, with ${REQUIRED_JOBS.join(' and ')} each once and green; no check missing, pending or red`,
      `the merge — a person's, never this tool's; binding manual check before merging: the run's "The commit under test" in both ${REQUIRED_JOBS.join(' and ')} names exactly the B, H, M and T printed above (GitHub's records cannot show which test merge a run tested), anything else blocks the merge${
        owesDispatch
          ? `; ${DISPATCH_PROOF}: dispatch ${dispatch.run.html_url} passed "${ACCEPTANCE_STEP}" on the branch head H ${head.slice(0, 7)}, whose tree is T ${t} — the identity of H and T, not of the test merge ${merge.slice(0, 7)}, and no approval: a person judges its acceptance report (linux-acceptance.json in that run's linux package evidence) before merging`
          : ''
      }; after it the squash commit must have parent ${base.slice(0, 7)} and tree ${t} (git rev-parse <sha>^ <sha>^{tree})`,
      `run pnpm worktree:land --pr ${number} again right before merging — a new base, head, tree or check voids this reading`,
    );
    return 0;
  }
}

if (isMainModule(process.argv[1], import.meta.url)) {
  process.exit(runLand({ argv: process.argv.slice(2) }));
}
