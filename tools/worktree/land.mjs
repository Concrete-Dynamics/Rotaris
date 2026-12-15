#!/usr/bin/env node
// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
// Verify a clean rebased head for a protected-branch PR. Never publish or merge.
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { isMainModule, oneLine, seconds } from './exec.mjs';
import * as git from './git.mjs';
import { overlapWithMain } from './overlaps.mjs';
import { defaultDeps, measured, needsSetup } from './steps.mjs';

export const USAGE = `pnpm worktree:land [--reviewed [extra-proof …]] [--keep] [--max-attempts=<n>] [--worktree=<path>]

The landing sequence of docs/clean-room/agent-workflow.md ("Rebase onto main, and persevere"), wrapped:

  git fetch origin main
  git rebase origin/main                 # a conflict aborts the rebase and hands back
  <a landing worktree at the rebased head, set up>
  pnpm verify:plan                       # read with --base=origin/main; --reviewed is required when it asks
  pnpm check                             # on that exact head; a red stops — it is never retried
  pnpm <the affected proof suites>       # mandatory, on the same head
  git fetch origin main                  # recheck the base before handing back the branch

The command never pushes, opens a PR or deletes the working branch. --keep retains the
detached verification tree after success. Failure leaves it for inspection.

Before the rebase the files origin/main has moved since the fork, in which this branch also works, are
named — a rebase can merge textually while both sides have rewritten the same file. \`pnpm worktree:overlaps\`
prints the same overlap across every worktree beside origin/main.

If main moves, repeat from the new base (at most --max-attempts, default 3).
--worktree names the branch tree when running from elsewhere.

Exit codes: 0 verified for review, or already on origin/main · 1 stopped, nothing pushed · 2 usage
`;

/**
 * @param {string[]} args
 * @returns {{ extra: string[], reviewed: boolean, keep: boolean, maxAttempts: number | null, worktree: string | null, help: boolean, unknown: string[] }}
 */
export function parseLandArgs(args) {
  /** @type {ReturnType<typeof parseLandArgs>} */
  const parsed = { extra: [], reviewed: false, keep: false, maxAttempts: null, worktree: null, help: false, unknown: [] };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--help' || a === '-h') {
      parsed.help = true;
      continue;
    }
    if (a === '--reviewed') {
      parsed.reviewed = true;
      continue;
    }
    if (parsed.reviewed && /^[a-z0-9][a-z0-9-]*-proof$/.test(a)) {
      parsed.extra.push(a);
      continue;
    }
    if (a === '--keep') {
      parsed.keep = true;
      continue;
    }
    if (a === '--max-attempts' || a.startsWith('--max-attempts=')) {
      let value = a.slice('--max-attempts='.length);
      if (a === '--max-attempts') {
        const next = args[i + 1];
        if (next === undefined || next.startsWith('--')) {
          parsed.unknown.push('--max-attempts (missing value)');
          continue;
        }
        value = next;
        i += 1;
      }
      parsed.maxAttempts = Number(value);
      continue;
    }
    if (a === '--worktree' || a.startsWith('--worktree=')) {
      let value = a.slice('--worktree='.length);
      if (a === '--worktree') {
        const next = args[i + 1];
        if (next === undefined || next.startsWith('--')) {
          parsed.unknown.push('--worktree (missing value)');
          continue;
        }
        value = next;
        i += 1;
      }
      if (value === '') parsed.unknown.push('--worktree (missing value)');
      else parsed.worktree = value;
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
  if (parsed.unknown.length > 0) {
    deps.error(
      `worktree:land: unknown argument ${parsed.unknown.join(' ')} (known: --reviewed --keep --max-attempts --worktree --help)`,
    );
    return 2;
  }
  if (parsed.maxAttempts !== null && (!Number.isInteger(parsed.maxAttempts) || parsed.maxAttempts < 1)) {
    deps.error('worktree:land: --max-attempts takes a whole number of 1 or more');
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

  /** The closing report `docs/clean-room/agent-workflow.md` ("The handoff") fixes: four labelled lines, never a
   * fifth field. */
  function handoff(state, beweis, open, next) {
    deps.log('worktree:land: handoff');
    deps.log(`  Zustand: ${state}`);
    deps.log(`  Beweise: ${beweis}`);
    deps.log(`  Offen: ${open}`);
    deps.log(`  Nächster Schritt: ${next}`);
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
    if (head === null) {
      deps.error('worktree:land: cannot read HEAD after the rebase');
      return 1;
    }

    let plan;
    try {
      plan = deps.plan(root);
    } catch (err) {
      deps.error(`worktree:land: the verification plan was not readable — ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }
    if (!Array.isArray(plan?.proofs) || !Array.isArray(plan.review) ||
        plan.proofs.some((id) => typeof id !== 'string' || !/^[a-z0-9-]+-proof$/.test(id))) {
      deps.error('worktree:land: invalid verification plan — cannot determine required suites');
      return 1;
    }
    const { review } = plan;
    const proofs = [...new Set([...plan.proofs, ...parsed.extra])];
    if (review.length > 0 && !parsed.reviewed) {
      deps.error('worktree:land: verify:plan asks for explicit review of these paths — read the plan, then re-run with --reviewed:');
      for (const item of review) deps.error(`  ${item.path} — ${item.reason}`);
      return 1;
    }
    deps.log(
      proofs.length > 0
        ? `worktree:land: verify:plan names ${proofs.join(', ')} for this diff`
        : 'worktree:land: verify:plan names no proof suite for this diff',
    );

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
    evidence = `gate green on ${head.slice(0, 7)} (${seconds(gateMs)})`;

    if (proofs.length > 0) {
      const startedProofs = Date.now();
      const ran = deps.proofs(landDir, proofs);
      if (!ran.ok) {
        deps.error(
          `worktree:land: ${ran.failed ?? 'a proof suite'} is red on the rebased head — nothing pushed. Its evidence is under ${join(landDir, '.proof')}`,
        );
        return 1;
      }
      evidence += `; proofs ${proofs.join(', ')} green (${seconds(Date.now() - startedProofs)})`;
      deps.log(`worktree:land: ${proofs.join(', ')} green (${seconds(Date.now() - startedProofs)})`);
    } else {
      evidence += '; no proof suite named for this diff';
    }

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
    handoff(`verified ${branch} at ${head} for review; nothing pushed`, evidence,
      kept ? `verification tree kept at ${landDir}` : 'PR review and integration',
      'Review the diff, then publish the verified branch for a PR to main. Reverify if either side changes.');
    return 0;
  }
  deps.error(`worktree:land: origin/main moved under ${maxAttempts} attempt(s) — run again`);
  return 1; // every attempt returns; this is for the reader, not the machine
}

if (isMainModule(process.argv[1], import.meta.url)) {
  process.exit(runLand({ argv: process.argv.slice(2) }));
}
