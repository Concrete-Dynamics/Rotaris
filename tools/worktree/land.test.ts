// `pnpm worktree:land` — the local verification end to end against a scratch repository (real git, the heavy steps
// stubbed, the remote inspected after every case). `--pr` is `land-pr.test.ts`'s. Nothing here may push, move `main`,
// rewrite a published branch or run a proof suite.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DISABLE_ENV, HOME_ENV, readRecords } from '../dev-time/dev-time.mjs';
import { slugFor } from './git.mjs';
import { parseLandArgs, runLand } from './land.mjs';
import { ACCEPTANCE_STEP, DISPATCH_PROOF, GATE_JOB, PROOFS_JOB } from './pr.mjs';
import { expectHandoff, scratchPerTest } from './land.test-support.js';
import { addWorktree, gitOk, scratchRepo, testDeps } from './scratch.test-support.js';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'land.mjs');
const held = scratchPerTest();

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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
    const repo = (held.repo = scratchRepo());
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
