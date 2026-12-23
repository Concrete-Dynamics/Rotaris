#!/usr/bin/env node
// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
// Verify a clean rebased head for a protected-branch PR, and read the pull request's remote evidence before
// integration. Never publish, merge or force-push: a published topic branch whose remote tip is already in HEAD may
// be rebased locally, its update is only recommended as the same branch and PR — a normal push when fast-forward,
// an explicit lease pinned to both the verified local commit and the verified pre-rebase remote head when the
// verified rebase rewrote it — a remote tip HEAD lacks fails closed, and no proof suite runs here — since
// 2026-12-15 the suites a change owes are its pull request's remote checks (docs/clean-room/agent-workflow.md).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { isMainModule, oneLine, seconds } from './exec.mjs';
import * as git from './git.mjs';
import { overlapWithMain } from './overlaps.mjs';
import {
  ACCEPTANCE_JOB,
  ACCEPTANCE_STEP,
  BUNDLE_EXCEPTION,
  DISPATCH_PROOF,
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
  leasePush,
  pullRequestProblems,
  releaseProbeEvidence,
} from './pr.mjs';
import { defaultDeps, measured, needsSetup } from './steps.mjs';

export const USAGE = `pnpm worktree:land [--keep] [--max-attempts=<n>] [--worktree=<path>]
pnpm worktree:land --pr <number> [--worktree=<path>]

docs/clean-room/agent-workflow.md ("Rebase onto main, and persevere"), wrapped. Nothing is pushed, merged or
force-pushed here, and no proof suite runs here: the suites a change owes are its pull request's remote
checks, read with --pr.

Without --pr — the local verification of the exact rebased head:
  git fetch origin main
  a published topic branch is rebased locally only while its remote tip is already in HEAD: when the
    published copy is ahead of HEAD, diverged from it, or not held here, it stops before the rebase
  git rebase origin/main                 # a conflict aborts the rebase and hands back
  pnpm verify:plan, held strictly        # a review or an unmapped path stops: map it in tools/verify-plan/map.mjs
  <a detached landing worktree at the rebased head, set up>
  pnpm check                             # on that exact head; a red stops — it is never retried
  git fetch origin main                  # recheck the base and the remote branch before handing back
  the verified pre-rebase remote head and verified local head are kept in the worktree's git directory so a
    retry after a failed gate or a manually resolved conflict stays safe; arbitrary divergence, a changed or
    unseen remote head, or a different branch, worktree or origin is refused
  the handoff names the suites the plan owes remotely: '${PROOFS_JOB}' on the pull
    request's test merge beside '${GATE_JOB}', and ${DISPATCH_PROOF}, when named, by a manual dispatch
  an authorized update of a published topic keeps the same branch and pull request: a fast-forward uses a
    normal push; only a verified rewrite uses an explicit lease pinned to the verified pre-rebase remote
    head and the verified local head — never a blind force, never a new branch or PR
  ${BUNDLE_EXCEPTION}

  Before the rebase the files origin/main has moved since the fork, in which this branch also works, are
  named — a rebase can merge textually while both sides have rewritten the same file. 'pnpm worktree:overlaps'
  prints the same overlap across every worktree beside origin/main. If main moves, repeat from the new base
  (at most --max-attempts, default 3). --keep retains the detached verification tree after success; a failure
  leaves it for inspection. --worktree names the branch tree when running from elsewhere.

With --pr <number> — the pull request GitHub holds, read with gh api (GET only), before integration:
  origin's repository on both sides (a fork's is not read further), open, not a draft, against main,
    proposing this branch at HEAD, mergeable
  HEAD holds origin/main (B), so rebase integration lands exactly HEAD's tree; a stale or conflicting owned
    topic is rebased locally with pnpm worktree:land and verified again; its same branch and pull request is
    updated only when authorized (normal push if fast-forward, otherwise an explicit lease pinned to the
    verified pre-rebase remote head and verified local head); a remote head not in local HEAD fails closed;
    this command only points to that verification or to waiting for a fresh test merge — it prints no push
  ${BUNDLE_EXCEPTION}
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

  const provenancePath = (() => {
    const r = git.git(['rev-parse', '--path-format=absolute', '--git-dir'], { cwd: root });
    return r.status === 0 && r.stdout.trim() !== '' ? join(resolve(r.stdout.trim()), 'rotaris-land-provenance.json') : null;
  })();
  const originKey = git.configValue(root, 'remote.origin.url');

  /**
   * The verified pre-rebase remote head and the local head it was rebased onto, kept in this worktree's git
   * directory so a retry after a failed gate or a manually resolved conflict continues without treating the
   * rebased branch as arbitrary divergence. Every field is checked against this invocation before it is trusted.
   * @typedef {{ version: 1, worktree: string, branch: string, origin: string | null, remoteHead: string, localHead: string, base: string | null, state: 'pending' | 'rebased' }} LandProvenance
   */

  /** @param {LandProvenance} record */
  function saveProvenance(record) {
    if (provenancePath === null) {
      deps.error('worktree:land: cannot locate this worktree\'s git directory to keep the verified pre-rebase head');
      return false;
    }
    try {
      writeFileSync(provenancePath, `${JSON.stringify(record, null, 2)}\n`);
      return true;
    } catch (err) {
      deps.error(`worktree:land: cannot keep the verified pre-rebase head at ${provenancePath}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  function clearProvenance() {
    if (provenancePath === null || !existsSync(provenancePath)) return;
    try {
      rmSync(provenancePath, { force: true });
    } catch (err) {
      deps.error(`worktree:land: cannot remove the stale local land provenance at ${provenancePath}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** @returns {{ record: LandProvenance | null, problem: string | null }} */
  function readProvenance() {
    if (provenancePath === null || !existsSync(provenancePath)) return { record: null, problem: null };
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(provenancePath, 'utf8'));
    } catch (err) {
      return { record: null, problem: `the local land provenance at ${provenancePath} is unreadable — inspect or remove it (${err instanceof Error ? err.message : String(err)})` };
    }
    const valid =
      parsed !== null && typeof parsed === 'object' &&
      parsed.version === 1 &&
      typeof parsed.worktree === 'string' &&
      typeof parsed.branch === 'string' &&
      (typeof parsed.origin === 'string' || parsed.origin === null) &&
      typeof parsed.remoteHead === 'string' && /^[0-9a-f]{40}$/.test(parsed.remoteHead) &&
      typeof parsed.localHead === 'string' && /^[0-9a-f]{40}$/.test(parsed.localHead) &&
      (typeof parsed.base === 'string' || parsed.base === null) &&
      (parsed.state === 'pending' || parsed.state === 'rebased');
    if (!valid) return { record: null, problem: `the local land provenance at ${provenancePath} is not a record this tool wrote — inspect or remove it` };
    return { record: parsed, problem: null };
  }

  /** @param {LandProvenance} record @returns {string | null} */
  function provenanceIdentityProblem(record) {
    if (record.branch !== branch) {
      return `the local land provenance belongs to branch ${record.branch}, not ${branch} — another branch's verified rebase never justifies this one; bring origin's ${branch} in or remove ${provenancePath}`;
    }
    if (!git.samePath(record.worktree, root)) {
      return `the local land provenance belongs to worktree ${record.worktree}, not ${root} — another worktree's verified rebase never justifies this one; bring origin's ${branch} in or remove ${provenancePath}`;
    }
    if (record.origin !== originKey) {
      return `the local land provenance belongs to origin ${record.origin ?? '(none)'}, not ${originKey ?? '(none)'} — another origin's verified rebase never justifies this one; bring origin's ${branch} in or remove ${provenancePath}`;
    }
    return null;
  }

  /** @param {LandProvenance} record @param {string} publishedSha @returns {string | null} */
  function provenanceRemoteProblem(record, publishedSha) {
    if (record.remoteHead !== publishedSha) {
      return `origin's ${branch} moved from ${record.remoteHead.slice(0, 7)} to ${publishedSha.slice(0, 7)} since the local rebase was verified — unseen remote commits are never overwritten; integrate the new remote head and run again; nothing pushed`;
    }
    if (!git.hasCommit(root, record.remoteHead)) {
      return `origin's ${branch} at ${record.remoteHead.slice(0, 7)} is not in this clone — bring the remote head in first; unseen remote commits are never overwritten`;
    }
    return null;
  }

  /** The branch's reflog, newest first. */
  function branchReflog() {
    const log = git.git(['reflog', 'show', '--format=%H%x09%gs', `refs/heads/${branch}`], { cwd: root });
    if (log.status !== 0) return [];
    return log.stdout
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => {
        const at = line.indexOf('\t');
        return { sha: line.slice(0, at), subject: at === -1 ? '' : line.slice(at + 1) };
      });
  }

  /** A manual conflict resolution completes a rebase; its reflog finish entry names the old head it replaced. */
  function rebasedManuallyFrom(record, currentHead) {
    const entries = branchReflog();
    const prefix = `rebase (finish): refs/heads/${branch} onto `;
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry.subject.startsWith(prefix)) continue;
      if (entries[i + 1]?.sha !== record.localHead) continue;
      const onto = entry.subject.slice(prefix.length).trim();
      if (!/^[0-9a-f]{40}$/.test(onto)) continue;
      if (!git.hasCommit(root, entry.sha) || !git.isAncestor(root, entry.sha, currentHead)) continue;
      if (!git.isAncestor(root, onto, currentHead)) continue;
      if (record.base !== null && !git.isAncestor(root, record.base, currentHead)) continue;
      return true;
    }
    return false;
  }

  /** A repair may amend the top commit of the verified rebased head; the reflog still shows a continuation. */
  function amendedFrom(record, currentHead) {
    const entries = branchReflog();
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry.subject.startsWith('commit (amend):')) continue;
      if (entries[i + 1]?.sha !== record.localHead) continue;
      if (git.hasCommit(root, entry.sha) && git.isAncestor(root, entry.sha, currentHead)) return true;
    }
    return false;
  }

  /** @param {LandProvenance} record @param {string} currentHead @returns {string | null} */
  function provenanceStateProblem(record, currentHead) {
    if (!git.hasCommit(root, record.localHead)) {
      return `the local land provenance names ${record.localHead.slice(0, 7)}, which this clone no longer holds — bring origin's ${branch} in again; unseen remote commits are never overwritten`;
    }
    if (currentHead === record.localHead) return null;
    if (record.state === 'rebased') {
      if (git.isAncestor(root, record.localHead, currentHead) || amendedFrom(record, currentHead)) return null;
      return `local HEAD ${currentHead.slice(0, 7)} is not a descendant of the verified rebased head ${record.localHead.slice(0, 7)} — arbitrary divergence is never treated as a safe rebase; restore the verified head or bring origin's ${branch} in, then run again`;
    }
    if (rebasedManuallyFrom(record, currentHead)) return null;
    return `local HEAD ${currentHead.slice(0, 7)} cannot be shown to be a rebase of the verified head ${record.localHead.slice(0, 7)} — arbitrary divergence is never treated as a safe rebase; resolve the conflict with a rebase or bring origin's ${branch} in, then run again`;
  }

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

  /** A published topic may be rebased locally only when its remote tip is already in HEAD. @returns {string | null} */
  function unseenRemoteProblem(published) {
    if (published.sha === null) return null;
    const at = published.sha.slice(0, 7);
    if (!git.hasCommit(root, published.sha)) {
      return `${branch} is published at ${at}, which this clone does not hold — bring the remote tip in first (git fetch origin ${branch} && git merge --ff-only FETCH_HEAD), then run again; unseen published commits are never overwritten`;
    }
    const head = git.revParse(root, 'HEAD');
    if (head === published.sha || git.isAncestor(root, published.sha, 'HEAD')) return null;
    if (git.isAncestor(root, 'HEAD', published.sha)) {
      return `origin's ${branch} (${at}) is ahead of HEAD — bring the published commits in first (git merge --ff-only ${published.sha}), then run again; unseen published commits are never overwritten`;
    }
    return `the published ${branch} (${at}) has diverged from HEAD — unseen remote commits are never overwritten; bring the remote tip into HEAD first (git fetch origin ${branch} && git rebase FETCH_HEAD), then run again`;
  }

  /** The remote tip is no longer the one whose inclusion in HEAD was verified before the local rebase. @returns {string} */
  function remoteChangedProblem(expected, current) {
    const from = expected === null ? 'absent' : expected.slice(0, 7);
    const to = current === null ? 'absent' : current.slice(0, 7);
    return `origin's ${branch} moved from ${from} to ${to} while this ran — unseen remote commits are never overwritten; integrate the new remote head and run again; nothing pushed`;
  }

  let evidence = '';
  let preRebasePublished = null;
  let publishedVerified = false;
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
      clearProvenance();
      handoff(`HEAD ${head.slice(0, 7)} is already on origin/main — nothing pushed`,
        'no gate needed', 'local branch and worktree kept', 'nothing');
      return 0;
    }

    const published = git.lsRemote(root, `refs/heads/${branch}`);
    if (!published.ok) {
      deps.error(`worktree:land: origin did not answer for refs/heads/${branch} — whether the branch is published cannot be read`);
      return 1;
    }
    if (!publishedVerified) {
      const unseen = unseenRemoteProblem(published);
      if (unseen === null) {
        if (published.sha === null) {
          const stored = readProvenance();
          if (stored.problem !== null) {
            deps.error(`worktree:land: ${stored.problem}`);
            return 1;
          }
          if (stored.record !== null && provenanceIdentityProblem(stored.record) === null) {
            deps.error(`worktree:land: origin's ${branch} is absent, while the local land provenance recorded it at ${stored.record.remoteHead.slice(0, 7)} — changed remote: unseen remote commits are never overwritten; if the branch was intentionally deleted, remove ${provenancePath} and run again; nothing pushed`);
            return 1;
          }
          clearProvenance();
        }
        preRebasePublished = published.sha;
        publishedVerified = true;
      } else {
        const headNow = git.revParse(root, 'HEAD');
        // Only a verified local rebase can move a published tip out of HEAD's ancestry; a missing, ahead or
        // unseen remote tip is never excused by a provenance record.
        const rebaseCandidate =
          published.sha !== null && headNow !== null && git.hasCommit(root, published.sha) &&
          headNow !== published.sha && !git.isAncestor(root, headNow, published.sha) && !git.isAncestor(root, published.sha, headNow);
        if (!rebaseCandidate) {
          deps.error(`worktree:land: ${unseen}`);
          return 1;
        }
        const stored = readProvenance();
        if (stored.problem !== null) {
          deps.error(`worktree:land: ${stored.problem}`);
          return 1;
        }
        if (stored.record === null) {
          deps.error(`worktree:land: ${unseen}`);
          return 1;
        }
        const identity = provenanceIdentityProblem(stored.record);
        if (identity !== null) {
          deps.error(`worktree:land: ${identity}`);
          return 1;
        }
        const remote = provenanceRemoteProblem(stored.record, published.sha);
        if (remote !== null) {
          deps.error(`worktree:land: ${remote}`);
          return 1;
        }
        const state = provenanceStateProblem(stored.record, headNow);
        if (state !== null) {
          deps.error(`worktree:land: ${state}`);
          return 1;
        }
        preRebasePublished = stored.record.remoteHead;
        publishedVerified = true;
      }
    } else if (published.sha !== preRebasePublished) {
      deps.error(`worktree:land: ${remoteChangedProblem(preRebasePublished, published.sha)}`);
      return 1;
    }

    const overlap = overlapWithMain(root);
    if (overlap !== null && overlap.both.length > 0) {
      deps.log(
        `worktree:land: origin/main also moved since fork ${overlap.fork.slice(0, 7)}, in ${overlap.both.length} file(s) this branch changes too — read them after the rebase (a textually clean merge can still hold two rewrites):`,
      );
      for (const file of overlap.both) deps.log(`  ${file}`);
    }

    if (preRebasePublished !== null) {
      const beforeHead = git.revParse(root, 'HEAD');
      const beforeBase = git.revParse(root, 'origin/main');
      if (beforeHead === null || beforeBase === null) {
        deps.error(`worktree:land: cannot read ${beforeHead === null ? 'HEAD' : 'origin/main'} before the rebase`);
        return 1;
      }
      if (!saveProvenance({
        version: 1, worktree: root, branch, origin: originKey,
        remoteHead: preRebasePublished, localHead: beforeHead, base: beforeBase, state: 'pending',
      })) return 1;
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
    if (preRebasePublished !== null) {
      if (!saveProvenance({
        version: 1, worktree: root, branch, origin: originKey,
        remoteHead: preRebasePublished, localHead: head, base, state: 'rebased',
      })) return 1;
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
    const remoteNow = git.lsRemote(root, `refs/heads/${branch}`);
    if (!remoteNow.ok) {
      deps.error(`worktree:land: origin did not answer for refs/heads/${branch} — whether the published head moved cannot be read; nothing pushed`);
      return 1;
    }
    if (remoteNow.sha !== preRebasePublished) {
      deps.error(`worktree:land: ${remoteChangedProblem(preRebasePublished, remoteNow.sha)}`);
      return 1;
    }
    const kept = parsed.keep || git.git(['worktree', 'remove', landDir], { cwd: primary }).status !== 0;
    const remote = `the pull request's remote checks — '${GATE_JOB}' and '${PROOFS_JOB}' on its test merge${owesDispatch ? `, and ${dispatchDuty}` : ''} — read by pnpm worktree:land --pr <number>`;
    const manual = Array.isArray(plan.manual) && plan.manual.length > 0 ? `; ${plan.manual.join(', ')} never automatic (AGENTS.md): an authorised run only` : '';
    const fastForward = preRebasePublished !== null && preRebasePublished !== head && git.isAncestor(root, preRebasePublished, head);
    const next =
      preRebasePublished === null
        ? `Review the diff; once publication is authorized: git push -u origin ${branch} (a new branch, never a force) and gh pr create --base main --head ${branch}; then pnpm worktree:land --pr <number>. Reverify if either side changes.`
        : preRebasePublished === head
          ? `Review the diff; ${branch} is published at this head: gh pr create --base main --head ${branch} unless its pull request is open, then pnpm worktree:land --pr <number>.`
          : fastForward
            ? `Review the diff; once authorized, keep the same branch and pull request and push the verified head with git push origin ${branch} (a fast-forward of the published branch, never a force). Wait for fresh checks and review on the new head, then run pnpm worktree:land --pr <number>. Except: ${BUNDLE_EXCEPTION}.`
            : `Review the diff; once authorized, keep the same branch and pull request and update them with ${leasePush(branch, head, preRebasePublished)} — an explicit lease pinned to the verified pre-rebase remote head ${preRebasePublished.slice(0, 7)} and the verified local head ${head.slice(0, 7)}, never a blind force; this rewrites the published topic after the rebase. Wait for fresh checks and review on the new head, then run pnpm worktree:land --pr <number>. Except: ${BUNDLE_EXCEPTION}.`;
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
    if (stated.length > 0) {
      const lower = (value) => (typeof value === 'string' ? value.toLowerCase() : '');
      const sameSource =
        lower(pr?.base?.repo?.full_name) === repo.toLowerCase() &&
        lower(pr?.head?.repo?.full_name) === repo.toLowerCase() &&
        pr?.base?.ref === 'main' &&
        pr?.head?.ref === branch &&
        pr?.state === 'open' &&
        pr?.merged !== true &&
        pr?.draft !== true;
      const earlyRepair = [];
      const remoteHead = typeof pr?.head?.sha === 'string' && pr.head.sha !== '' ? pr.head.sha : null;
      if (sameSource && pr?.mergeable === false && remoteHead !== null && git.hasCommit(root, remoteHead)) {
        earlyRepair.push(`rebase the owned topic locally with pnpm worktree:land, resolve the conflict there, and verify the rebased head; only that verified head may update the same branch and pull request (the tool names the explicit lease pinned to the verified pre-rebase remote head) — never a blind force and no replacement branch or pull request; fresh checks and review follow (${BUNDLE_EXCEPTION})`);
      } else if (sameSource && remoteHead !== null && remoteHead !== head && git.hasCommit(root, remoteHead) && git.isAncestor(root, remoteHead, head)) {
        earlyRepair.push(`verify this head with pnpm worktree:land first; only a verified head may update the same branch and pull request under the explicit lease pinned to the verified pre-rebase remote head ${remoteHead.slice(0, 7)}, never a blind force; fresh checks and review follow, then pnpm worktree:land --pr ${number} (${BUNDLE_EXCEPTION})`);
      }
      return notReady(stated, earlyRepair);
    }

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
    const holdsBase = git.isAncestor(root, base, head);
    // A rebase integration lands HEAD's own tree only when HEAD already holds the base; GitHub's test merge then has
    // that tree too, so the remote checks tested exactly what lands.
    if (!holdsBase) {
      reasons.push(`HEAD does not hold origin/main ${base.slice(0, 7)} — a rebase integration now would land a tree no check tested`);
      repair.push(`rebase this owned topic branch locally with pnpm worktree:land onto origin/main (a conflict aborts and hands back) and verify the rebased head first; only the verified head may then update the same branch and pull request under the explicit lease pinned to the verified pre-rebase remote head, never a blind force and no replacement branch or pull request; wait for fresh checks and review, then run pnpm worktree:land --pr ${number} again (${BUNDLE_EXCEPTION})`);
    }
    let staleMerge = false;
    const parents = git.commitParents(root, merge) ?? [];
    if (parents.length !== 2 || parents[0] !== base || parents[1] !== head) {
      staleMerge = true;
      reasons.push(
        `the test merge's parents are ${parents.map((sha) => sha.slice(0, 7)).join(' ') || '?'}, not ${base.slice(0, 7)} ${head.slice(0, 7)} (origin/main, HEAD)${parents[0] !== base ? ' — origin/main moved since GitHub computed it' : ''}`,
      );
    }
    const mergeTree = git.treeOf(root, merge);
    const headTree = git.treeOf(root, 'HEAD');
    if (mergeTree === null || mergeTree !== headTree) {
      staleMerge = true;
      reasons.push(`the test merge's tree ${mergeTree?.slice(0, 7) ?? '?'} is not HEAD's tree ${headTree?.slice(0, 7) ?? '?'} — the checks did not test the tree a rebase integration lands`);
    }
    if (staleMerge && holdsBase) {
      repair.push(`origin/main or GitHub's test merge is stale: wait for GitHub to recompute the test merge (a re-run does not), then run pnpm worktree:land --pr ${number} again; if the branch itself must be rebased, verify it locally with pnpm worktree:land first — only a verified head may update the same branch and pull request under the explicit lease pinned to the verified pre-rebase remote head (${BUNDLE_EXCEPTION})`);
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
