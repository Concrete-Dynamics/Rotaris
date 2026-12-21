// `pnpm worktree:land` — the local verification end to end against a scratch repository (real git, the heavy steps
// stubbed, the remote inspected after every case), and `--pr`, the pull request read from a fake GitHub that serves
// GET reads only. Nothing here may push, move `main`, rewrite a published branch or run a proof suite.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DISABLE_ENV, HOME_ENV, readRecords } from '../dev-time/dev-time.mjs';
import { slugFor } from './git.mjs';
import { parseLandArgs, runLand } from './land.mjs';
import { ACCEPTANCE_JOB, ACCEPTANCE_STEP, DISPATCH_PROOF, GATE_JOB, PROOFS_JOB, REQUIRED_WORKFLOW_PATH } from './pr.mjs';
import { addWorktree, gitIn, gitOk, removeRepo, scratchRepo, testDeps, type ScratchRepo } from './scratch.test-support.js';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'land.mjs');

let repo: ScratchRepo | null = null;
/**
 * The wrappers run in this process and their steps record themselves (R-075), so the capture is switched off for
 * the whole file — no test may append to the operator's store. The one test that reads records sets its own home.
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

/**
 * The handoff `docs/clean-room/agent-workflow.md` ("The handoff") fixes: one heading, then exactly the four
 * labelled lines, in
 * order — and the block closes the run, so nothing follows it. Reads a recorded run's log.
 */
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

describe('worktree:land', () => {
  it('parses its arguments', () => {
    expect(parseLandArgs([])).toEqual({
      pr: null,
      keep: false,
      maxAttempts: null,
      worktree: null,
      help: false,
      removed: [],
      unknown: [],
    });
    expect(parseLandArgs(['--keep']).keep).toBe(true);
    expect(parseLandArgs(['--pr', '7']).pr).toBe(7);
    expect(parseLandArgs(['--pr=12']).pr).toBe(12);
    expect(parseLandArgs(['--pr']).unknown).toEqual(['--pr (missing value)']);
    expect(parseLandArgs(['--pr=0']).unknown).toEqual(['--pr (not a pull request number: 0)']);
    expect(parseLandArgs(['--pr', 'x7']).unknown).toEqual(['--pr (not a pull request number: x7)']);
    // The local proof run's flags are set apart by name, the proof ids --reviewed took with them.
    expect(parseLandArgs(['--reviewed', 'git-proof', 'layout-proof', '--skip-proofs'])).toMatchObject({
      removed: ['--reviewed', '--skip-proofs'],
      unknown: [],
    });
    expect(parseLandArgs(['--max-attempts=5']).maxAttempts).toBe(5);
    expect(parseLandArgs(['--max-attempts', '2']).maxAttempts).toBe(2);
    expect(parseLandArgs(['--worktree=/x/y']).worktree).toBe('/x/y');
    expect(parseLandArgs(['--worktree', 'rel']).worktree).toBe('rel');
    expect(parseLandArgs(['--max-attempts']).unknown).toEqual(['--max-attempts (missing value)']);
    expect(parseLandArgs(['--worktree=']).unknown).toEqual(['--worktree (missing value)']);
    expect(parseLandArgs(['--nope']).unknown).toEqual(['--nope']);
    expect(parseLandArgs(['--help']).help).toBe(true);
  });

  it('stops with a usage code on a malformed invocation', () => {
    const { deps, calls, log } = testDeps();
    expect(runLand({ argv: ['--max-attempts=0'], cwd: process.cwd(), deps })).toBe(2);
    expect(runLand({ argv: ['--max-attempts=x'], cwd: process.cwd(), deps })).toBe(2);
    expect(runLand({ argv: ['--nope'], cwd: process.cwd(), deps })).toBe(2);
    expect(runLand({ argv: ['--pr', 'x'], cwd: process.cwd(), deps })).toBe(2);
    expect(runLand({ argv: ['--pr', '7', '--keep'], cwd: process.cwd(), deps })).toBe(2);
    expect(runLand({ argv: ['--pr', '7', '--max-attempts=2'], cwd: process.cwd(), deps })).toBe(2);
    expect(log.join('\n')).toContain('--pr only reads the pull request');
    expect(calls.gate).toEqual([]);
    expect(calls.gh).toEqual([]);
  });

  it('rebases onto origin/main, gates the rebased head, keeps the verified branch and never publishes', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/x', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    repo.commit(repo.primary, 'main moved', { 'a.txt': 'one\ntwo\nthree\nfour\n' });
    repo.push(repo.primary);
    const landDir = join(repo.base, `primary-wt-${slugFor('feat/x')}-land`);
    const { deps, calls, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    expect(repo.subjects('main')).toEqual(['main moved', 'fixture']);
    expect(repo.git(tree, 'show', 'HEAD:b.txt').stdout).toBe('b\n');
    expect(repo.git(tree, 'show', 'HEAD:a.txt').stdout).toBe('one\ntwo\nthree\nfour\n');
    expect(calls.setup).toEqual([landDir]);
    expect(calls.plan).toEqual([tree]);
    expect(calls.gate).toEqual([landDir]);
    expect(calls.preflight).toEqual([]);
    expect(calls.gh).toEqual([]);
    const tip = repo.git(tree, 'rev-parse', 'HEAD').stdout.trim();
    const text = log.join('\n');
    expect(text).toContain(`verified feat/x at ${tip} for review; nothing pushed`);
    expect(text).toContain(`verify:plan strict against origin/main ${repo.sha('main').slice(0, 7)}: no proof suite — owed remotely, none run here`);
    // The handoff names what is still owed remotely and how it is read, and publication stays the owner's.
    expect(text).toContain(`'${GATE_JOB}' and '${PROOFS_JOB}' on its test merge`);
    expect(text).toContain('pnpm worktree:land --pr <number>');
    expect(text).toContain("publication, the owner's to authorize");
    expect(text).toContain('git push -u origin feat/x (a new branch, never a force)');
    expect(gitOk(repo.base, `--git-dir=${repo.origin}`, 'branch', '--list', 'feat/x')).toBe('');
    expectHandoff(log);
    expect(text).not.toContain('also moved since fork');
    expect(existsSync(tree)).toBe(true);
    expect(existsSync(landDir)).toBe(false);
    expect(repo.git(repo.primary, 'branch', '--list', 'feat/x').stdout.trim()).not.toBe('');
    expect(repo.git(repo.primary, 'log', '--format=%s', '-1').stdout.trim()).toBe('main moved');
  });

  it('names the files origin/main and the branch both changed, before the rebase', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'tool/overlap', tree);
    repo.commit(tree, 'the branch work', { 'a.txt': 'ONE\ntwo\nthree\n' });
    repo.commit(repo.primary, 'main moved', { 'a.txt': 'one\ntwo\nTHREE\n' });
    repo.push(repo.primary);
    const { deps, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    const text = log.join('\n');
    expect(text).toContain('origin/main also moved since fork');
    expect(text).toContain('a.txt');
    expect(text.indexOf('origin/main also moved since fork')).toBeLessThan(text.indexOf('rebase onto origin/main'));
    expect(repo.subjects('main')).toEqual(['main moved', 'fixture']);
    expect(repo.git(tree, 'show', 'HEAD:a.txt').stdout).toBe('ONE\ntwo\nTHREE\n');
  });

  it('names only the worktree that exists when --keep re-runs on a head already on origin/main', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/x', tree);
    repo.commit(repo.primary, 'main moved', { 'c.txt': 'c\n' });
    repo.push(repo.primary);
    const landDir = join(repo.base, `primary-wt-${slugFor('feat/x')}-land`);
    const tip = repo.git(tree, 'rev-parse', 'HEAD').stdout.trim();
    const { deps, calls, log } = testDeps();
    expect(runLand({ argv: ['--keep'], cwd: tree, deps })).toBe(0);
    const text = log.join('\n');
    expect(text).toContain(`HEAD ${tip.slice(0, 7)} is already on origin/main`);
    // There is no landing tree to keep and no path into nothing: the plural wording and the path are absent.
    expect(text).not.toContain('both trees');
    expect(text).not.toContain(landDir);
    expect(calls.gate).toEqual([]);
    expect(existsSync(tree)).toBe(true);
    expect(existsSync(landDir)).toBe(false);
    expect(repo.git(repo.primary, 'branch', '--list', 'feat/x').stdout.trim()).not.toBe('');
    expectHandoff(log);
  });

  it('refuses a branch tree with uncommitted changes, before any fetch or gate', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/x', tree);
    writeFileSync(join(tree, 'scratch.txt'), 'x\n');
    const { deps, calls, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    expect(log.join('\n')).toContain('uncommitted changes');
    expect(log.join('\n')).toContain('scratch.txt');
    expect(calls.gate).toEqual([]);
    expect(existsSync(tree)).toBe(true);
    expect(repo.subjects('main')).toEqual(['fixture']);
  });

  it('aborts a conflicting rebase and hands back, nothing rebased', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'fix/conflict', tree);
    repo.commit(tree, 'their line', { 'a.txt': 'one\nTWO\nthree\n' });
    const before = repo.git(tree, 'rev-parse', 'HEAD').stdout.trim();
    repo.commit(repo.primary, 'our line', { 'a.txt': 'one\nALSO\nthree\n' });
    repo.push(repo.primary);
    const { deps, calls, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    const text = log.join('\n');
    expect(text).toContain('a.txt');
    expect(text).toContain('conflicts — aborted');
    expect(repo.git(tree, 'rev-parse', 'HEAD').stdout.trim()).toBe(before);
    expect(repo.git(tree, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim()).toBe('fix/conflict');
    expect(repo.git(tree, 'status', '--porcelain').stdout.trim()).toBe('');
    expect(calls.gate).toEqual([]);
    expect(calls.plan).toEqual([]);
    expect(existsSync(join(repo.base, `primary-wt-${slugFor('fix/conflict')}-land`))).toBe(false);
    expect(repo.subjects('main')).toEqual(['our line', 'fixture']);
  });

  it('re-rebases and gates again when origin/main moves under verification', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'tool/race', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    repo.commit(repo.primary, 'main moved', { 'a.txt': 'one\ntwo\nthree\nfour\n' });
    repo.push(repo.primary);
    const scratch = repo;
    const gateCalls: string[] = [];
    const { deps, calls, log } = testDeps({
      gate: (dir) => {
        gateCalls.push(dir);
        if (gateCalls.length === 1) {
          scratch.commit(scratch.primary, 'the race commit', { 'c.txt': 'c\n' });
          scratch.push(scratch.primary);
        }
        return { ok: true };
      },
    });
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    expect(gateCalls).toHaveLength(2);
    expect(repo.subjects('main')).toEqual(['the race commit', 'main moved', 'fixture']);
    expect(log.join('\n')).toContain('origin/main moved under verification');
    expect(calls.setup).toHaveLength(1);
    expect(existsSync(tree)).toBe(true);
  });

  it('stops when origin/main moved under every permitted attempt', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'tool/race', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    const scratch = repo;
    const gateCalls: string[] = [];
    const { deps, log } = testDeps({
      gate: (dir) => {
        gateCalls.push(dir);
        if (gateCalls.length === 1) {
          scratch.commit(scratch.primary, 'the race commit', { 'c.txt': 'c\n' });
          scratch.push(scratch.primary);
        }
        return { ok: true };
      },
    });
    expect(runLand({ argv: ['--max-attempts=1'], cwd: tree, deps })).toBe(1);
    expect(gateCalls).toHaveLength(1);
    expect(log.join('\n')).toContain('moved under 1 attempt(s)');
    expect(repo.subjects('main')).toEqual(['the race commit', 'fixture']);
    expect(existsSync(tree)).toBe(true);
  });

  it('holds the plan strictly: a review or an unmapped path stops before the gate, and no flag stands in', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/x', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    const review = testDeps({
      plan: () => ({ proofs: ['layout-proof'], review: [{ path: 'package.json', reason: 'workspace scripts or pins' }], unknown: [] }),
    });
    expect(runLand({ argv: [], cwd: tree, deps: review.deps })).toBe(1);
    const text = review.log.join('\n');
    expect(text).toContain('package.json — workspace scripts or pins');
    expect(text).toContain('tools/verify-plan/map.mjs');
    expect(text).toContain('no flag or written reason stands in');
    expect(review.calls.gate).toEqual([]);
    expect(review.calls.setup).toEqual([]);
    const unmapped = testDeps({ plan: () => ({ proofs: [], review: [], unknown: ['tools/new-thing.mjs'] }) });
    expect(runLand({ argv: [], cwd: tree, deps: unmapped.deps })).toBe(1);
    expect(unmapped.log.join('\n')).toContain('tools/new-thing.mjs — unmapped');
    expect(unmapped.calls.gate).toEqual([]);
    // The planner's own unmapped review is named once, not twice.
    const both = testDeps({ plan: () => ({ proofs: [], review: [{ path: 'x.mjs', reason: 'unmapped path' }], unknown: ['x.mjs'] }) });
    expect(runLand({ argv: [], cwd: tree, deps: both.deps })).toBe(1);
    expect(both.log.filter((line) => line.includes('x.mjs'))).toHaveLength(1);
    const flagged = testDeps();
    expect(runLand({ argv: ['--reviewed', 'git-proof', 'layout-proof'], cwd: tree, deps: flagged.deps })).toBe(2);
    expect(flagged.log.join('\n')).toContain('--reviewed is gone — no proof suite runs here');
    expect(flagged.calls.gate).toEqual([]);
    expect(repo.subjects('main')).toEqual(['fixture']);
  });

  it('names the suites the plan owes as remote obligations, and runs none of them', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'tool/proofs', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    const { deps, calls, log } = testDeps({ plan: () => ({ proofs: ['layout-proof', DISPATCH_PROOF], review: [], unknown: [], manual: ['live-run'] }) });
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    expect('proofs' in deps).toBe(false);
    expect(calls.preflight).toEqual([]);
    expect(calls.gate).toHaveLength(1);
    const text = log.join('\n');
    expect(text).toContain(`verify:plan names layout-proof, ${DISPATCH_PROOF} for this diff — owed remotely by the pull request's checks, never run here`);
    expect(text).toContain(`proof suites layout-proof, ${DISPATCH_PROOF} — owed remotely, none run here`);
    expect(text).toContain('gh workflow run ci.yml --ref tool/proofs');
    expect(text).toContain(`"${ACCEPTANCE_STEP}"`);
    expect(text).toContain('live-run never automatic (AGENTS.md)');
    expectHandoff(log);
    expect(repo.subjects('main')).toEqual(['fixture']);
  });

  it('refuses the old bypass even before running the gate', () => {
    const { deps, calls } = testDeps();
    expect(runLand({ argv: ['--skip-proofs'], deps })).toBe(2);
    expect(calls.gate).toEqual([]);
  });

  it('never rewrites a published branch: it stops before a rebase that would, and on a diverged copy', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/pub', tree);
    const published = repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
    repo.commit(repo.primary, 'main moved', { 'c.txt': 'c\n' });
    repo.push(repo.primary);
    const stale = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: stale.deps })).toBe(1);
    expect(stale.log.join('\n')).toContain('the rebase would rewrite published history, which is never done');
    expect(stale.log.join('\n')).toContain('git switch -c <new-branch>');
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(published);
    expect(stale.calls.gate).toEqual([]);
    expect(repo.sha('feat/pub')).toBe(published);
    gitOk(tree, 'commit', '-q', '--amend', '-m', 'the branch work, amended');
    const diverged = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: diverged.deps })).toBe(1);
    expect(diverged.log.join('\n')).toContain(`the published feat/pub (${published.slice(0, 7)}) is not an ancestor of HEAD`);
    expect(diverged.calls.gate).toEqual([]);
    expect(repo.sha('feat/pub')).toBe(published);
  });

  it('verifies a published branch that already holds origin/main without rewriting it, and names the next step', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/pub', tree);
    const head = repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
    const atHead = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: atHead.deps })).toBe(0);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(atHead.log.join('\n')).toContain('feat/pub is published at this head: gh pr create --base main --head feat/pub unless its pull request is open');
    expect(atHead.calls.gate).toHaveLength(1);
    repo.commit(tree, 'more work', { 'd.txt': 'd\n' });
    const ahead = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: ahead.deps })).toBe(0);
    expect(ahead.log.join('\n')).toContain('git push origin feat/pub (a fast-forward of the published branch, never a force)');
    expect(repo.sha('feat/pub')).toBe(head);
    // The published copy ahead of HEAD: bring it in first, never a fresh branch and never a rewrite.
    const local = gitOk(tree, 'rev-parse', 'HEAD');
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
    gitOk(tree, 'reset', '-q', '--hard', head);
    const behind = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: behind.deps })).toBe(1);
    expect(behind.log.join('\n')).toContain(`origin's feat/pub (${local.slice(0, 7)}) is ahead of HEAD — bring the published commits in first (git merge --ff-only ${local})`);
    expect(behind.calls.gate).toEqual([]);
    expect(repo.sha('feat/pub')).toBe(local);
  });

  it('refuses a branch that changes while the detached verification tree is checked', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/x', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    const { deps, log } = testDeps({ gate: () => {
      writeFileSync(join(tree, 'in-progress.txt'), 'new work');
      return { ok: true };
    } });
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    expect(log.join('\n')).toContain('verification inputs changed');
    expect(existsSync(join(tree, 'in-progress.txt'))).toBe(true);
  });

  it('stops on a red gate on the rebased head, with nothing pushed', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/x', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    const landDir = join(repo.base, `primary-wt-${slugFor('feat/x')}-land`);
    const { deps, log } = testDeps({ gate: () => ({ ok: false }) });
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    expect(log.join('\n')).toContain('gate is red on the rebased head');
    expect(existsSync(landDir)).toBe(true);
    // A stopped run hands back its repair line, not a handoff: the handoff closes a landing that happened.
    expect(log.join('\n')).not.toContain('worktree:land: handoff');
    expect(repo.subjects('main')).toEqual(['fixture']);
    expect(existsSync(tree)).toBe(true);
  });

  it('stops when the verification plan cannot be read', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/x', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    const { deps, calls, log } = testDeps({
      plan: () => {
        throw new Error('verify:plan exited 2: origin/main did not resolve');
      },
    });
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    expect(log.join('\n')).toContain('verify:plan exited 2');
    expect(calls.gate).toEqual([]);
    expect(repo.subjects('main')).toEqual(['fixture']);
  });

  it('leaves an unrelated detached worktree at the preferred path untouched', () => {
    repo = scratchRepo();
    const tree = addWorktree(repo, 'feat/x', join(repo.base, 'wt'));
    const other = join(repo.base, 'primary-wt-feat-x-land');
    gitOk(repo.primary, 'worktree', 'add', '--detach', other, 'main');
    const before = repo.commit(other, 'independent', { 'other.txt': 'keep me\n' });
    repo.commit(tree, 'branch', { 'b.txt': 'b\n' });
    const { deps, calls } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    expect(calls.gate[0]).not.toBe(other);
    expect(gitOk(other, 'rev-parse', 'HEAD')).toBe(before);
  });

  it('leaves both trees and the branch in place under --keep', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/x', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    const landDir = join(repo.base, `primary-wt-${slugFor('feat/x')}-land`);
    const { deps, log } = testDeps();
    expect(runLand({ argv: ['--keep'], cwd: tree, deps })).toBe(0);
    expect(log.join('\n')).toContain(`verification tree kept at ${landDir}`);
    expectHandoff(log);
    expect(existsSync(tree)).toBe(true);
    expect(existsSync(landDir)).toBe(true);
    expect(repo.git(repo.primary, 'branch', '--list', 'feat/x').stdout.trim()).not.toBe('');
    expect(repo.subjects('main')).toEqual(['fixture']);
  });

  it('takes --worktree when the command runs from somewhere else', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'tool/elsewhere', tree);
    repo.commit(repo.primary, 'main moved', { 'c.txt': 'c\n' });
    repo.push(repo.primary);
    const { deps, calls } = testDeps();
    expect(runLand({ argv: [`--worktree=${tree}`], cwd: repo.primary, deps })).toBe(0);
    expect(existsSync(tree)).toBe(true);
    expect(calls.gate).toEqual([]);
    expect(repo.git(repo.primary, 'branch', '--list', 'tool/elsewhere').stdout.trim()).not.toBe('');
  });

  it('refuses a detached head, the landing branch, and a rebase in progress', () => {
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
    expect(text).toContain("'main' is where landed work lives");
    expect(text).toContain('rebase is in progress');
  });

  it('records its own steps in the development-time store, marked with the wrapper (R-075)', () => {
    repo = scratchRepo();
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'tool/recorded', tree);
    repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    const store = mkdtempSync(join(tmpdir(), 'rotaris-dev-time-store-'));
    const priorHome = process.env[HOME_ENV];
    process.env[HOME_ENV] = store;
    delete process.env[DISABLE_ENV];
    try {
      const { deps } = testDeps();
      expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
      const { records } = readRecords(store);
      expect(records.map((record) => `${record.kind}:${record.label}`)).toEqual(['other:fetch', 'rebase:onto-main', 'other:fetch']);
      expect(records.every((record) => record.via === 'worktree:land')).toBe(true);
      expect(records[0]).toMatchObject({ command: 'git fetch origin main', exitCode: 0 });
      expect(records[1]).toMatchObject({ command: 'git rebase origin/main', exitCode: 0 });
      expect(records[2]).toMatchObject({ command: 'git fetch origin main', exitCode: 0 });
      expect(records[2]?.durationMs).toBeGreaterThanOrEqual(0);
    } finally {
      if (priorHome === undefined) delete process.env[HOME_ENV];
      else process.env[HOME_ENV] = priorHome;
      process.env[DISABLE_ENV] = '1'; // the file's guard again; the afterEach restores what the shell had
      rmSync(store, { recursive: true, force: true });
    }
  });

  it('answers --help through the script itself', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('pnpm worktree:land');
  });
});

// ------------------------------------------------------------------------------------------------ --pr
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
    repo = scratch;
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

  it('is not ready when origin/main moved after the test merge — and never rebases the published branch', () => {
    const { scratch, tree, pull, github } = pullFixture();
    repo = scratch;
    scratch.commit(scratch.primary, 'main moved', { 'c.txt': 'c\n' });
    scratch.push(scratch.primary);
    const { code, text } = runPr(tree, github);
    expect(code).toBe(1);
    expect(text).toContain(`HEAD does not hold origin/main ${scratch.sha('main').slice(0, 7)}`);
    expect(text).toContain(`test merge's parents are ${pull.B.slice(0, 7)} ${pull.H.slice(0, 7)}`);
    expect(text).toContain('origin/main moved since GitHub computed it');
    expect(text).toContain('fresh branch and open a new pull request');
    expect(text).toContain('never rewritten or force-pushed');
    expect(text).not.toContain('worktree:land: handoff');
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(pull.H);
    expect(scratch.sha('feat/x')).toBe(pull.H);
  });

  it('is not ready when the branch was published before origin/main moved — the test merge is not HEAD’s tree', () => {
    const scratch = scratchRepo();
    repo = scratch;
    onGitHub(scratch);
    const tree = branchWithWork(scratch);
    scratch.commit(scratch.primary, 'main moved', { 'c.txt': 'c\n' });
    scratch.push(scratch.primary);
    const pull = openPull(scratch, tree);
    const { code, text } = runPr(tree, greenGitHub(pull));
    expect(code).toBe(1);
    expect(text).toContain(`HEAD does not hold origin/main ${pull.B.slice(0, 7)}`);
    expect(text).toContain(`the test merge's tree ${pull.T.slice(0, 7)} is not HEAD's tree`);
  });

  it('is not ready when this tree’s HEAD is not the pull request’s head — a new head', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    scratch.commit(tree, 'unpublished work', { 'd.txt': 'd\n' });
    const { code, text } = runPr(tree, github);
    expect(code).toBe(1);
    expect(text).toContain("this tree's HEAD is");
  });

  it('is not ready when the test merge’s tree is not HEAD’s', () => {
    const scratch = scratchRepo();
    repo = scratch;
    onGitHub(scratch);
    const tree = branchWithWork(scratch);
    const B = scratch.sha('main');
    const foreignTree = gitOk(scratch.primary, 'rev-parse', `${B}^{tree}`); // the base's tree: the head's change lost
    const pull = openPull(scratch, tree, 7, foreignTree);
    const { code, text } = runPr(tree, greenGitHub(pull));
    expect(code).toBe(1);
    expect(text).toContain(`the test merge's tree ${pull.T.slice(0, 7)} is not HEAD's tree`);
  });

  it('is not ready on a conflict GitHub reports, or while it has not decided', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
    const conflicting = runPr(tree, { ...github, pr: { ...github.pr, mergeable: false } });
    expect(conflicting.code).toBe(1);
    expect(conflicting.text).toContain('conflict');
    expect(conflicting.text).toContain('fresh branch');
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
    const red = runPr(tree, { ...github, jobs: { 101: [{ name: GATE_JOB, status: 'completed', conclusion: 'failure' }, { name: PROOFS_JOB, status: 'completed', conclusion: 'success' }] } });
    expect(red.code).toBe(1);
    expect(red.text).toContain(`${GATE_JOB} concluded failure`);
  });

  it('is not ready without the remote proofs job green — missing or skipped — even with the gate green', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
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
    repo = scratch;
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
    repo = scratch;
    const { code, text } = runPr(tree, github, 7, { unknown: ['tools/new-thing.mjs'] });
    expect(code).toBe(1);
    expect(text).toContain('tools/new-thing.mjs — unmapped');
    expect(text).toContain('tools/verify-plan/map.mjs');
  });

  it('requires a green manual dispatch when the plan names linux-acceptance-proof, and says how a person gets one', () => {
    const { scratch, tree, github } = pullFixture();
    repo = scratch;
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
    repo = scratch;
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
    repo = scratch;
    const { code, text } = runPr(tree, withDispatch(github, pull, 'failure'), 7, { proofs: [DISPATCH_PROOF] });
    expect(code).toBe(1);
    expect(text).toContain(`${DISPATCH_PROOF}: step "${ACCEPTANCE_STEP}" in dispatch`);
  });

  it('admits the dispatch’s skipped proofs job by its check id even when the plan does not need it, and no other skipped proofs check', () => {
    const { scratch, tree, pull, github } = pullFixture();
    repo = scratch;
    const dispatched = withDispatch(github, pull);
    expect(runPr(tree, dispatched).code).toBe(0);
    const stray = { ...github, checkRuns: [...github.checkRuns, { id: 999, name: PROOFS_JOB, status: 'completed', conclusion: 'skipped', app: { slug: 'github-actions' } }] };
    const strayRun = runPr(tree, stray);
    expect(strayRun.code).toBe(1);
    expect(strayRun.text).toContain(`check ${PROOFS_JOB} (github-actions) concluded skipped`);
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
