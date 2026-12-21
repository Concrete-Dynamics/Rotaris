#!/usr/bin/env node
// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
// Verify a clean rebased head for a protected-branch PR, and read the pull request's remote evidence before
// integration. Never publish, merge, force or rewrite a published branch; never run a proof suite — since
// 2026-12-15 the suites a change owes are its pull request's remote checks (docs/clean-room/agent-workflow.md).
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { isMainModule, oneLine, seconds } from './exec.mjs';
import * as git from './git.mjs';
import { overlapWithMain } from './overlaps.mjs';
import {
  ACCEPTANCE_JOB,
  ACCEPTANCE_STEP,
  DISPATCH_PROOF,
  FRESH_BRANCH,
  GATE_JOB,
  PROOFS_JOB,
  RELEASE_ONLY_JOBS,
  RELEASE_PROBE_JOB,
  RELEASE_WORKFLOW_PATH,
  REQUIRED_JOBS,
  REQUIRED_WORKFLOW_PATH,
  checkProblems,
  dispatchEvidence,
  ghReader,
  githubRepoOf,
  pullRequestProblems,
  releaseProbeEvidence,
} from './pr.mjs';
import { defaultDeps, measured, needsSetup } from './steps.mjs';

export const USAGE = `pnpm worktree:land [--keep] [--max-attempts=<n>] [--worktree=<path>]
pnpm worktree:land --pr <number> [--worktree=<path>]

docs/clean-room/agent-workflow.md ("Rebase onto main, and persevere"), wrapped. Nothing is pushed, merged,
forced or rewritten once published, and no proof suite runs here: the suites a change owes are its pull
request's remote checks, read with --pr.

Without --pr — the local verification of the exact rebased head:
  git fetch origin main
  a published branch is never rewritten: it stops before a rebase that would change published commits,
    and when the published copy is not an ancestor of HEAD
  git rebase origin/main                 # a conflict aborts the rebase and hands back
  pnpm verify:plan, held strictly        # a review or an unmapped path stops: map it in tools/verify-plan/map.mjs
  <a detached landing worktree at the rebased head, set up>
  pnpm check                             # on that exact head; a red stops — it is never retried
  git fetch origin main                  # recheck the base before handing back the branch
  the handoff names the suites the plan owes remotely: '${PROOFS_JOB}' on the pull
    request's test merge beside '${GATE_JOB}', and ${DISPATCH_PROOF}, when named, by a manual dispatch

  Before the rebase the files origin/main has moved since the fork, in which this branch also works, are
  named — a rebase can merge textually while both sides have rewritten the same file. 'pnpm worktree:overlaps'
  prints the same overlap across every worktree beside origin/main. If main moves, repeat from the new base
  (at most --max-attempts, default 3). --keep retains the detached verification tree after success; a failure
  leaves it for inspection. --worktree names the branch tree when running from elsewhere.

With --pr <number> — the pull request GitHub holds, read with gh api (GET only), before integration:
  origin's repository on both sides (a fork's is not read further), open, not a draft, against main,
    proposing this branch at HEAD, mergeable
  HEAD holds origin/main (B), so rebase integration lands exactly HEAD's tree; a stale branch is
    verified again on a fresh branch with a new pull request — a published branch is never rewritten
  refs/pull/<n>/merge as origin holds it (M, fetched into no ref): parents exactly B and HEAD, its tree T HEAD's
  verify:plan, held strictly, in this tree
  the checks on HEAD: the run of ${REQUIRED_WORKFLOW_PATH} (its file, not its name) for this pull request's
    pull_request event, naming this pull request alone, begun after main reached B; '${GATE_JOB}' and
    '${PROOFS_JOB}' each exactly once and green, the two package jobs skipped at most; a
    neutral or any other skipped check, and anything missing, pending, red or unattributed, blocks
  a pull request that touches the release workflow also has its ${RELEASE_WORKFLOW_PATH} run: exactly one for
    this pull request on HEAD naming B, green, its '${RELEASE_PROBE_JOB}' green and its ${RELEASE_ONLY_JOBS.length}
    release-only jobs skipped — those ${RELEASE_ONLY_JOBS.length} skipped checks pass by that run's check ids alone
  a plan naming ${DISPATCH_PROOF}, which no pull request's check runs, also needs the newest manual
    dispatch of ci.yml on this branch at HEAD green, its '${ACCEPTANCE_JOB}' job once and
    green with the step "${ACCEPTANCE_STEP}" green; a person dispatches it and
    judges its report
  ready for rebase integration as far as GitHub's records show — they never name the test merge
    a run tested, so comparing B, H, M and T with the run's "The commit under test" stays a person's binding
    check; run it again right before integrating

Gone: --reviewed and --skip-proofs. No proof suite runs here, so there is none to add or to skip.

Exit codes: 0 verified for review, already on origin/main, or ready · 1 stopped or not ready, each reason named · 2 usage
`;

/** The flags of the local proof run: refused by name, never ignored. */
const REMOVED = ['--reviewed', '--skip-proofs'];

/** The one repair for a review or an unmapped path: the plan itself, never a flag or a written reason. */
const MAP_REPAIR = `a review or an unmapped path is resolved only in the plan: map the path to the suites it owes in tools/verify-plan/map.mjs, commit, and run again — the pull request's '${PROOFS_JOB}' job fails on it too, and no flag or written reason stands in`;

/**
 * @param {string[]} args
 * @returns {{ pr: number | null, keep: boolean, maxAttempts: number | null, worktree: string | null, help: boolean, removed: string[], unknown: string[] }}
 */
export function parseLandArgs(args) {
  /** @type {ReturnType<typeof parseLandArgs>} */
  const parsed = { pr: null, keep: false, maxAttempts: null, worktree: null, help: false, removed: [], unknown: [] };
  /** `--name=value` or `--name value`; '' when the value is missing. */
  const valueOf = (a, name, i) => {
    if (a.startsWith(`${name}=`)) return { value: a.slice(name.length + 1), used: 0 };
    const next = args[i + 1];
    return next === undefined || next.startsWith('--') ? { value: '', used: 0 } : { value: next, used: 1 };
  };
  let afterReviewed = false;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    // The proof ids `--reviewed` used to take are refused with it, not named again as unknown.
    if (afterReviewed && /^[a-z0-9][a-z0-9-]*-proof$/.test(a)) continue;
    afterReviewed = false;
    if (a === '--help' || a === '-h') {
      parsed.help = true;
      continue;
    }
    if (REMOVED.includes(a)) {
      parsed.removed.push(a);
      afterReviewed = a === '--reviewed';
      continue;
    }
    if (a === '--keep') {
      parsed.keep = true;
      continue;
    }
    const name = a.replace(/=.*$/, '');
    if (name === '--max-attempts' || name === '--worktree' || name === '--pr') {
      const { value, used } = valueOf(a, name, i);
      i += used;
      if (value === '') parsed.unknown.push(`${name} (missing value)`);
      else if (name === '--max-attempts') parsed.maxAttempts = Number(value);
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
        `worktree:land: ${flag} is gone — no proof suite runs here: the pull request's '${PROOFS_JOB}' job runs what verify:plan names, so there is none to add or to skip (docs/clean-room/agent-workflow.md). ${MAP_REPAIR}`,
      );
    }
    return 2;
  }
  if (parsed.unknown.length > 0) {
    deps.error(
      `worktree:land: unknown argument ${parsed.unknown.join(' ')} (known: --pr --keep --max-attempts --worktree --help)`,
    );
    return 2;
  }
  if (parsed.maxAttempts !== null && (!Number.isInteger(parsed.maxAttempts) || parsed.maxAttempts < 1)) {
    deps.error('worktree:land: --max-attempts takes a whole number of 1 or more');
    return 2;
  }
  if (parsed.pr !== null && (parsed.keep || parsed.maxAttempts !== null)) {
    deps.error('worktree:land: --pr only reads the pull request; --keep and --max-attempts belong to the local verification');
    return 2;
  }
  const maxAttempts = parsed.maxAttempts ?? 3;

  const tree = parsed.worktree !== null ? resolve(cwd, parsed.worktree) : cwd;
  const root = git.repoRoot(tree);
  if (root === null) {
    deps.error(`worktree:land: ${tree} is not inside a git repository`);
    return 1;
  }
  const primary = git.primaryRoot(tree);
  if (primary === null) {
    deps.error('worktree:land: cannot resolve the primary checkout');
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
    deps.error(`worktree:land: HEAD is detached in ${root} — land where the branch is checked out`);
    return 1;
  }
  if (branch === 'main' || branch === 'master') {
    deps.error(`worktree:land: '${branch}' is where landed work lives; run land in the branch's own worktree`);
    return 1;
  }
  const dirty = git.porcelain(root).trim();
  if (dirty !== '') {
    deps.error('worktree:land: the branch tree holds uncommitted changes — land never stashes:');
    const lines = dirty.split('\n');
    for (const line of lines.slice(0, 12)) deps.error(`  ${line}`);
    if (lines.length > 12) deps.error('  …');
    deps.error('  commit them, or set them aside as a patch outside the checkout, then run again');
    return 1;
  }
  if (!git.hasOrigin(root)) {
    deps.error('worktree:land: this needs an `origin` remote — to read the current base');
    return 1;
  }

  /** The closing report `docs/clean-room/agent-workflow.md` ("The handoff") fixes: four labelled lines, never a
   * fifth field. */
  function handoff(state, beweis, open, next) {
    deps.log('worktree:land: handoff');
    deps.log(`  Zustand: ${state}`);
    deps.log(`  Beweise: ${beweis}`);
    deps.log(`  Offen: ${open}`);
    deps.log(`  Nächster Schritt: ${next}`);
  }

  /** verify:plan, held strictly as the pull request's proofs job holds it: a review or an unmapped path is a reason. */
  function readPlan(dir) {
    let plan;
    try {
      plan = deps.plan(dir);
    } catch (err) {
      return { plan: null, reasons: [`the verification plan was not readable — ${err instanceof Error ? err.message : String(err)}`] };
    }
    if (!Array.isArray(plan?.proofs) || !Array.isArray(plan.review) || !Array.isArray(plan.unknown) ||
        plan.proofs.some((id) => typeof id !== 'string' || !/^[a-z0-9-]+-proof$/.test(id))) {
      return { plan: null, reasons: ['invalid verification plan — cannot determine the suites the change owes'] };
    }
    const reasons = [
      ...plan.review.map((item) => `verify:plan asks for review: ${item.path} — ${item.reason}`),
      ...plan.unknown
        .filter((path) => !plan.review.some((item) => item.path === path))
        .map((path) => `verify:plan: ${path} — unmapped; name the suite it belongs to`),
    ];
    return { plan, reasons };
  }

  const proofsLine = (plan) => (plan.proofs.length > 0 ? `proof suites ${plan.proofs.join(', ')}` : 'no proof suite');
  /** The command a person runs for the dispatch; this tool never dispatches anything. */
  const dispatchCommand = `gh workflow run ${REQUIRED_WORKFLOW_PATH.replace(/^\.github\/workflows\//, '')} --ref ${branch}`;
  const dispatchDuty = `${DISPATCH_PROOF} by a manual dispatch of ${REQUIRED_WORKFLOW_PATH} on the published ${branch} at this head (${dispatchCommand}), whose '${ACCEPTANCE_JOB}' job passes "${ACCEPTANCE_STEP}" and whose report a person reads`;

  if (parsed.pr !== null) return prReadiness(parsed.pr);

  const preferred = join(dirname(primary), `${basename(primary)}-wt-${git.slugFor(branch)}-land`);
  const landDir = existsSync(preferred) ? `${preferred}-${randomUUID().slice(0, 8)}` : preferred;
  let verifiedTreeHead = null;

  /** The landing worktree at the rebased head, re-installed when it has no dependencies yet. */
  function ensureLandingTree(head) {
    if (verifiedTreeHead === null) {
      const add = git.git(['worktree', 'add', '--detach', landDir, head], { cwd: primary });
      if (add.status !== 0) {
        deps.error(`worktree:land: git worktree add failed: ${oneLine(add.stderr)}`);
        return false;
      }
      deps.log(`worktree:land: landing tree at ${landDir}`);
    } else {
      if (git.revParse(landDir, 'HEAD') !== verifiedTreeHead || git.currentBranch(landDir) !== null || git.porcelain(landDir).trim()) {
        deps.error(`worktree:land: refusing to overwrite a changed verification tree: ${landDir}`);
        return false;
      }
      const moved = git.git(['checkout', '--detach', head], { cwd: landDir });
      if (moved.status !== 0) {
        deps.error(`worktree:land: cannot move the landing tree to ${head.slice(0, 7)}: ${oneLine(moved.stderr)}`);
        return false;
      }
    }
    const at = git.revParse(landDir, 'HEAD');
    if (at !== head) {
      deps.error(`worktree:land: the landing tree is at ${at === null ? '?' : at.slice(0, 7)}, not ${head.slice(0, 7)}`);
      return false;
    }
    verifiedTreeHead = head;
    if (needsSetup(landDir)) {
      deps.log(`worktree:land: setting up the landing tree (pnpm install --prefer-offline, electron's dist/)`);
      const setup = deps.setup(landDir);
      if (!setup.ok) {
        deps.error(`worktree:land: the landing tree's setup stopped at ${setup.step ?? 'a step'} — ${landDir} stays for a second try`);
        return false;
      }
    }
    return true;
  }

  /** A published branch is never rewritten: the reason it would be, or null. @returns {string | null} */
  function rewriteOfPublished(published) {
    if (published.sha === null) return null;
    const at = published.sha.slice(0, 7);
    const fresh = `put this work on a fresh branch (git switch -c <new-branch>), run pnpm worktree:land there, and open a new pull request for it`;
    if (!git.hasCommit(root, published.sha)) {
      return `${branch} is published at ${at}, which this clone does not hold — fetch it (git fetch origin ${branch}) and run again; published history is never rewritten`;
    }
    if (git.isAncestor(root, 'HEAD', published.sha) && git.revParse(root, 'HEAD') !== published.sha) {
      return `origin's ${branch} (${at}) is ahead of HEAD — bring the published commits in first (git merge --ff-only ${published.sha}), then run again`;
    }
    if (!git.isAncestor(root, published.sha, 'HEAD')) {
      return `the published ${branch} (${at}) is not an ancestor of HEAD — published history is never rewritten or force-pushed: ${fresh}`;
    }
    if (!git.isAncestor(root, 'origin/main', 'HEAD')) {
      return `${branch} is published (origin ${at}) and origin/main moved since it forked — the rebase would rewrite published history, which is never done: ${fresh}`;
    }
    return null;
  }

  let evidence = '';
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    deps.log(`worktree:land: fetching origin/main (attempt ${attempt} of ${maxAttempts})`);
    const fetch = measured({ kind: 'other', label: 'fetch', command: 'git fetch origin main', cwd: root, via: 'worktree:land' }, () =>
      git.git(['fetch', 'origin', 'main'], { cwd: root }),
    );
    if (fetch.status !== 0) {
      deps.error(`worktree:land: git fetch failed: ${oneLine(fetch.stderr)}`);
      return 1;
    }

    if (git.isAncestor(root, 'HEAD', 'origin/main')) {
      const head = git.revParse(root, 'HEAD');
      if (head === null) {
        deps.error('worktree:land: cannot read HEAD');
        return 1;
      }
      handoff(`HEAD ${head.slice(0, 7)} is already on origin/main — nothing pushed`,
        'no gate needed', 'local branch and worktree kept', 'nothing');
      return 0;
    }

    const published = git.lsRemote(root, `refs/heads/${branch}`);
    if (!published.ok) {
      deps.error(`worktree:land: origin did not answer for refs/heads/${branch} — whether the branch is published cannot be read`);
      return 1;
    }
    const rewrite = rewriteOfPublished(published);
    if (rewrite !== null) {
      deps.error(`worktree:land: ${rewrite}`);
      return 1;
    }

    const overlap = overlapWithMain(root);
    if (overlap !== null && overlap.both.length > 0) {
      deps.log(
        `worktree:land: origin/main also moved since fork ${overlap.fork.slice(0, 7)}, in ${overlap.both.length} file(s) this branch changes too — read them after the rebase (a textually clean merge can still hold two rewrites):`,
      );
      for (const file of overlap.both) deps.log(`  ${file}`);
    }

    deps.log('worktree:land: rebase onto origin/main');
    const rebase = measured({ kind: 'rebase', label: 'onto-main', command: 'git rebase origin/main', cwd: root, via: 'worktree:land' }, () =>
      git.git(['rebase', 'origin/main'], { cwd: root, stdio: 'inherit' }),
    );
    if (rebase.status !== 0) {
      const conflicted = git
        .git(['diff', '--name-only', '--diff-filter=U'], { cwd: root })
        .stdout.split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      git.git(['rebase', '--abort'], { cwd: root });
      if (conflicted.length > 0) {
        deps.error(
          'worktree:land: the rebase conflicts — aborted, nothing rebased. Resolve by reading both sides (docs/clean-room/agent-workflow.md, "Rebase onto main, and persevere", names the five shapes), then run again:',
        );
        for (const file of conflicted) deps.error(`  ${file}`);
      } else {
        deps.error(`worktree:land: the rebase stopped — aborted, nothing rebased: ${oneLine(rebase.stderr)}`);
      }
      return 1;
    }
    const head = git.revParse(root, 'HEAD');
    const base = git.revParse(root, 'origin/main');
    if (head === null || base === null) {
      deps.error(`worktree:land: cannot read ${head === null ? 'HEAD' : 'origin/main'} after the rebase`);
      return 1;
    }

    const { plan, reasons: planned } = readPlan(root);
    if (planned.length > 0) {
      deps.error('worktree:land: verify:plan cannot name every suite this change owes — stopped before the gate:');
      for (const reason of planned) deps.error(`  - ${reason}`);
      if (plan !== null) deps.error(`  ${MAP_REPAIR}`);
      return 1;
    }
    const owesDispatch = plan.proofs.includes(DISPATCH_PROOF);
    deps.log(
      plan.proofs.length > 0
        ? `worktree:land: verify:plan names ${plan.proofs.join(', ')} for this diff — owed remotely by the pull request's checks, never run here`
        : 'worktree:land: verify:plan names no proof suite for this diff',
    );
    if (owesDispatch) deps.log(`worktree:land: the plan names ${DISPATCH_PROOF}, which no pull request's check runs: it is owed by ${dispatchDuty}`);

    if (!ensureLandingTree(head)) return 1;
    deps.log(`worktree:land: pnpm check on ${head.slice(0, 7)} (in ${landDir})`);
    const started = Date.now();
    const gate = deps.gate(landDir);
    if (!gate.ok) {
      deps.error(
        `worktree:land: the gate is red on the rebased head (after ${seconds(Date.now() - started)}) — nothing pushed. Repair it in ${root}, commit, and run again`,
      );
      return 1;
    }
    const gateMs = Date.now() - started;
    deps.log(`worktree:land: the gate is green on ${head.slice(0, 7)} (${seconds(gateMs)})`);
    evidence = `gate green on ${head.slice(0, 7)} (${seconds(gateMs)}) in a detached tree at the exact rebased head; verify:plan strict against origin/main ${base.slice(0, 7)}: ${proofsLine(plan)} — owed remotely, none run here`;

    const refresh = measured({ kind: 'other', label: 'fetch', command: 'git fetch origin main', cwd: root, via: 'worktree:land' }, () =>
      git.git(['fetch', 'origin', 'main'], { cwd: root }),
    );
    if (refresh.status !== 0) {
      deps.error(`worktree:land: cannot recheck origin/main: ${oneLine(refresh.stderr)}`);
      return 1;
    }
    if (git.currentBranch(root) !== branch || git.revParse(root, 'HEAD') !== head ||
        git.revParse(landDir, 'HEAD') !== head || git.currentBranch(landDir) !== null ||
        git.porcelain(root).trim() || git.porcelain(landDir).trim()) {
      deps.error('worktree:land: verification inputs changed — inspect the trees and run again');
      return 1;
    }
    if (!git.isAncestor(root, 'origin/main', head)) {
      deps.log(`worktree:land: origin/main moved under verification (attempt ${attempt} of ${maxAttempts})`);
      continue;
    }
    const kept = parsed.keep || git.git(['worktree', 'remove', landDir], { cwd: primary }).status !== 0;
    const remote = `the pull request's remote checks — '${GATE_JOB}' and '${PROOFS_JOB}' on its test merge${owesDispatch ? `, and ${dispatchDuty}` : ''} — read by pnpm worktree:land --pr <number>`;
    const manual = Array.isArray(plan.manual) && plan.manual.length > 0 ? `; ${plan.manual.join(', ')} never automatic (AGENTS.md): an authorised run only` : '';
    const next =
      published.sha === null
        ? `Review the diff; once publication is authorized: git push -u origin ${branch} (a new branch, never a force) and gh pr create --base main --head ${branch}; then pnpm worktree:land --pr <number>. Reverify if either side changes.`
        : published.sha === head
          ? `Review the diff; ${branch} is published at this head: gh pr create --base main --head ${branch} unless its pull request is open, then pnpm worktree:land --pr <number>.`
          : `Review the diff; once authorized: git push origin ${branch} (a fast-forward of the published branch, never a force); then pnpm worktree:land --pr <number>.`;
    handoff(`verified ${branch} at ${head} for review; nothing pushed`, evidence,
      `${kept ? `verification tree kept at ${landDir}; ` : ''}publication, the owner's to authorize; then ${remote}${manual}; after all required checks and reviews pass, the owner or an agent may merge by rebase — never a merge commit`,
      next);
    return 0;
  }
  deps.error(`worktree:land: origin/main moved under ${maxAttempts} attempt(s) — run again`);
  return 1; // every attempt returns; this is for the reader, not the machine

  /** The pull request GitHub holds, its test merge and the checks on its head — read, never written. */
  function prReadiness(number) {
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
    const what = `pull request #${number} for ${branch} at ${head.slice(0, 7)}`;
    /** The reasons a reading is not ready, then the repair lines; a reading that is not ready prints no handoff. */
    const notReady = (reasons, repair = []) => {
      deps.error(`worktree:land: not ready — ${what}:`);
      for (const reason of reasons) deps.error(`  - ${reason}`);
      for (const line of repair) deps.error(`  ${line}`);
      return 1;
    };

    const url = git.configValue(root, 'remote.origin.url');
    const repo = githubRepoOf(url);
    if (repo === null) return notReady([`origin's URL ${url ?? '(none)'} names no GitHub repository — the pull request cannot be matched to it`]);
    const read = ghReader(deps.gh);
    let pr;
    try {
      pr = read(`repos/${repo}/pulls/${number}`);
    } catch (err) {
      return notReady([err.message]);
    }
    const stated = pullRequestProblems(pr, { repo, number, branch, head });
    if (stated.length > 0) return notReady(stated);

    // The integration refs as origin holds them now, then the test merge's objects — fetched into no ref and no FETCH_HEAD.
    const reasons = [];
    const prHead = git.lsRemote(root, `refs/pull/${number}/head`);
    const prMerge = git.lsRemote(root, `refs/pull/${number}/merge`);
    if (!prHead.ok || !prMerge.ok) return notReady([`origin did not answer for refs/pull/${number}/*`]);
    if (prHead.sha !== head) reasons.push(`refs/pull/${number}/head is ${prHead.sha?.slice(0, 7) ?? 'absent'}, not HEAD ${head.slice(0, 7)}`);
    if (prMerge.sha === null) reasons.push(`refs/pull/${number}/merge is absent — GitHub has not computed the test merge`);
    else if (prMerge.sha !== pr.merge_commit_sha) {
      reasons.push(`refs/pull/${number}/merge is ${prMerge.sha.slice(0, 7)}, GitHub's answer ${String(pr.merge_commit_sha).slice(0, 7)} — it is being recomputed; run again`);
    }
    if (reasons.length > 0) return notReady(reasons);
    const merge = prMerge.sha;
    const fetched = git.git(['fetch', '--no-write-fetch-head', '--no-tags', '--no-recurse-submodules', 'origin', `refs/pull/${number}/merge`], { cwd: root });
    if (fetched.status !== 0 || !git.hasCommit(root, merge)) {
      return notReady([`the test merge ${merge.slice(0, 7)} could not be fetched: ${oneLine(fetched.stderr)}`]);
    }

    const repair = [];
    // A rebase integration lands HEAD's own tree only when HEAD already holds the base; GitHub's test merge then has
    // that tree too, so the remote checks tested exactly what lands.
    if (!git.isAncestor(root, base, head)) {
      reasons.push(`HEAD does not hold origin/main ${base.slice(0, 7)} — a rebase integration now would land a tree no check tested`);
      repair.push(`${FRESH_BRANCH[0].toUpperCase()}${FRESH_BRANCH.slice(1)}.`);
    }
    const parents = git.commitParents(root, merge) ?? [];
    if (parents.length !== 2 || parents[0] !== base || parents[1] !== head) {
      reasons.push(
        `the test merge's parents are ${parents.map((sha) => sha.slice(0, 7)).join(' ') || '?'}, not ${base.slice(0, 7)} ${head.slice(0, 7)} (origin/main, HEAD)${parents[0] !== base ? ' — origin/main moved since GitHub computed it' : ''}`,
      );
    }
    const mergeTree = git.treeOf(root, merge);
    const headTree = git.treeOf(root, 'HEAD');
    if (mergeTree === null || mergeTree !== headTree) {
      reasons.push(`the test merge's tree ${mergeTree?.slice(0, 7) ?? '?'} is not HEAD's tree ${headTree?.slice(0, 7) ?? '?'} — the checks did not test the tree a rebase integration lands`);
    }

    const { plan, reasons: planned } = readPlan(root);
    reasons.push(...planned);
    if (planned.length > 0 && plan !== null) repair.push(MAP_REPAIR);

    // Every manual dispatch on this head is read: its proofs job, skipped by design, is the one skip admitted beyond
    // the packages, by its check id. Its acceptance evidence counts only when the plan owes DISPATCH_PROOF.
    const dispatch = dispatchEvidence(read, { repo, branch, head });
    // A pull request touching the release workflow has its probe run there; its release-only jobs, skipped by design,
    // are admitted by that run's own check ids when the run reads exactly as it must, and otherwise block.
    const probe = releaseProbeEvidence(read, { repo, number, head, base });
    reasons.push(...probe.problems);
    const checks = checkProblems(read, { repo, number, head, base, allowSkipped: dispatch.skippedProofs, releaseOnlySkipped: probe.releaseOnlySkipped });
    reasons.push(...checks.problems);
    const owesDispatch = plan !== null && plan.proofs.includes(DISPATCH_PROOF);
    if (owesDispatch && dispatch.problems.length > 0) {
      reasons.push(...dispatch.problems.map((reason) => `${DISPATCH_PROOF}: ${reason}`));
      repair.push(
        `${DISPATCH_PROOF} runs only in ${ACCEPTANCE_JOB} of a manual dispatch, never in the pull request's checks: a person dispatches ${REQUIRED_WORKFLOW_PATH} on ${branch} at its pushed head (${dispatchCommand}, or Actions › CI › Run workflow on ${branch}), waits for it to finish, and runs pnpm worktree:land --pr ${number} again — this tool never dispatches`,
      );
    }
    if (reasons.length > 0) return notReady(reasons, repair);

    const t = mergeTree.slice(0, 7);
    deps.log(`worktree:land: B ${base} · H ${head} · M ${merge} · T ${mergeTree}`);
    // GitHub's records name a run's head and event, never the test merge it checked out: M and T appear only in the
    // run's own "The commit under test", which the pull request's code writes. That comparison stays the person's.
    handoff(
      `#${number} is ready for rebase integration as far as GitHub's records show: base main at ${base.slice(0, 7)}, head ${branch} at ${head.slice(0, 7)}, test merge ${merge.slice(0, 7)}, tree ${t}; nothing was pushed, merged or rewritten`,
      `HEAD holds origin/main and is the pull request's head; the test merge's parents are exactly origin/main and HEAD, its tree HEAD's; verify:plan strict: ${proofsLine(plan)}; ${REQUIRED_WORKFLOW_PATH} run ${checks.run.html_url}, begun after main reached ${base.slice(0, 7)}, with ${REQUIRED_JOBS.join(' and ')} each once and green; no check missing, pending or red${probe.run === null ? '' : `; ${RELEASE_WORKFLOW_PATH} probe ${probe.run.html_url} green, its ${RELEASE_ONLY_JOBS.length} release-only jobs skipped by design`}${owesDispatch ? `; ${DISPATCH_PROOF}: dispatch ${dispatch.run.html_url} passed "${ACCEPTANCE_STEP}"` : ''}; the local gate on this head is its local verification's (pnpm worktree:land, or a reviewer's verifiedHead), not rerun here`,
      `the owner or an agent may merge by rebase after all required checks and reviews pass, never a merge commit; binding manual check before it: the run's "The commit under test" in both ${REQUIRED_JOBS.join(' and ')} names exactly the B, H, M and T printed above (GitHub's records cannot show which test merge a run tested), anything else blocks it${
        owesDispatch
          ? `; ${DISPATCH_PROOF}: the dispatch ran on the branch head H ${head.slice(0, 7)}, whose tree is T ${t} — not on the test merge ${merge.slice(0, 7)}, and no approval: a person judges its acceptance report (linux-acceptance.json in that run's linux package evidence) before integrating`
          : ''
      }; after it the integrated head must sit on main with a single parent and tree ${t} (git rev-list --parents -n 1 <sha>; git rev-parse <sha>^{tree})`,
      `run pnpm worktree:land --pr ${number} again right before integrating — a new base, head, tree or check voids this reading`,
    );
    return 0;
  }
}

if (isMainModule(process.argv[1], import.meta.url)) {
  process.exit(runLand({ argv: process.argv.slice(2) }));
}
