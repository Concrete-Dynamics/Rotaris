// `pnpm worktree:land` — the local verification end to end against a scratch repository (real git, the heavy steps
// stubbed, the remote inspected after every case). `--pr` is `land-pr.test.ts`'s. Nothing here may push, move `main`
// or run a proof suite; a published topic branch is only rebased locally when its remote tip is already in HEAD, and
// the origin is inspected unchanged after every case.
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
import { addWorktree, gitOk, scratchRepo, testDeps, type ScratchRepo } from './scratch.test-support.js';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'land.mjs');
const held = scratchPerTest();

/** A published branch, origin/main moved, and a first run whose red gate left its verified rebased head recorded. */
function recordedRebase(branch: string): { repo: ScratchRepo; tree: string; published: string; rebased: string } {
  const repo = (held.repo = scratchRepo());
  const tree = join(repo.base, 'wt');
  addWorktree(repo, branch, tree);
  const published = repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
  gitOk(tree, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`);
  repo.commit(repo.primary, 'main moved', { 'c.txt': 'c\n' });
  repo.push(repo.primary);
  const first = testDeps({ gate: () => ({ ok: false }) });
  expect(runLand({ argv: [], cwd: tree, deps: first.deps })).toBe(1);
  expect(first.log.join('\n')).toContain('gate is red on the rebased head');
  const rebased = gitOk(tree, 'rev-parse', 'HEAD');
  expect(rebased).not.toBe(published);
  return { repo, tree, published, rebased };
}

/** Every ref the bare origin holds, with its object. */
function originRefsOf(repo: ScratchRepo): string {
  return gitOk(repo.base, `--git-dir=${repo.origin}`, 'for-each-ref', '--format=%(refname) %(objectname)');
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

  it('rebases a published owned topic locally when its remote tip is in HEAD and recommends the same-PR lease update', () => {
    const repo = (held.repo = scratchRepo());
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/pub', tree);
    const published = repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
    repo.commit(repo.primary, 'main moved', { 'c.txt': 'c\n' });
    repo.push(repo.primary);
    const refsBefore = gitOk(repo.base, `--git-dir=${repo.origin}`, 'for-each-ref', '--format=%(refname) %(objectname)');
    const { deps, calls, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    const head = gitOk(tree, 'rev-parse', 'HEAD');
    expect(head).not.toBe(published);
    expect(gitOk(tree, 'show', 'HEAD:b.txt')).toBe('b');
    expect(gitOk(tree, 'show', 'HEAD:c.txt')).toBe('c');
    expect(repo.git(tree, 'merge-base', '--is-ancestor', repo.sha('main'), 'HEAD').status).toBe(0);
    expect(repo.sha('feat/pub')).toBe(published);
    expect(gitOk(repo.base, `--git-dir=${repo.origin}`, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(refsBefore);
    expect(calls.gate).toHaveLength(1);
    const text = log.join('\n');
    expect(text).toContain(`git push --force-with-lease=refs/heads/feat/pub:${published} origin ${head}:refs/heads/feat/pub`);
    expect(text).toContain('same branch and pull request');
    expect(text).toContain('explicit lease pinned to the verified pre-rebase remote head');
    expect(text).toContain('verified local head');
    expect(text).toContain('never a blind force');
    expect(text).toContain("an orchestrated-build bundle's branch is excluded");
    expect(text).toContain('this rewrites the published topic after the rebase');
    expect(text).not.toContain('fresh branch');
    expect(text).not.toContain('new pull request');
    expect(text).toContain('pnpm worktree:land --pr <number>');
    expectHandoff(log);
  });

  it('re-rebases a published topic when origin/main moves under verification, keeping the pinned pre-rebase head', () => {
    const repo = (held.repo = scratchRepo());
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/pub', tree);
    const published = repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
    repo.commit(repo.primary, 'main moved', { 'c.txt': 'c\n' });
    repo.push(repo.primary);
    const scratch = repo;
    const gateCalls: string[] = [];
    const { deps, calls, log } = testDeps({
      gate: (dir) => {
        gateCalls.push(dir);
        if (gateCalls.length === 1) {
          scratch.commit(scratch.primary, 'the race commit', { 'd.txt': 'd\n' });
          scratch.push(scratch.primary);
        }
        return { ok: true };
      },
    });
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(0);
    expect(gateCalls).toHaveLength(2);
    const head = gitOk(tree, 'rev-parse', 'HEAD');
    const text = log.join('\n');
    expect(text).toContain('origin/main moved under verification');
    expect(text).toContain(`git push --force-with-lease=refs/heads/feat/pub:${published} origin ${head}:refs/heads/feat/pub`);
    expect(repo.sha('feat/pub')).toBe(published);
    expect(gitOk(tree, 'show', 'HEAD:c.txt')).toBe('c');
    expect(gitOk(tree, 'show', 'HEAD:d.txt')).toBe('d');
    expect(calls.setup).toHaveLength(1);
  });

  it('verifies a published branch at HEAD and recommends a normal fast-forward push for an authorized update of the same PR', () => {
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
    const aheadText = ahead.log.join('\n');
    expect(aheadText).toContain('git push origin feat/pub (a fast-forward of the published branch, never a force)');
    expect(aheadText).toContain('same branch and pull request');
    expect(aheadText).not.toContain('--force-with-lease');
    expect(aheadText).not.toContain('this rewrites');
    expect(repo.sha('feat/pub')).toBe(head);
    // The published copy ahead of HEAD: bring it in first; unseen remote commits are never overwritten.
    const local = gitOk(tree, 'rev-parse', 'HEAD');
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
    gitOk(tree, 'reset', '-q', '--hard', head);
    const behind = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: behind.deps })).toBe(1);
    expect(behind.log.join('\n')).toContain(`origin's feat/pub (${local.slice(0, 7)}) is ahead of HEAD — bring the published commits in first (git merge --ff-only ${local})`);
    expect(behind.log.join('\n')).toContain('unseen published commits are never overwritten');
    expect(behind.calls.gate).toEqual([]);
    expect(repo.sha('feat/pub')).toBe(local);
  });

  it('fails closed when the published branch diverged from HEAD or holds a commit this clone lacks', () => {
    const repo = (held.repo = scratchRepo());
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/pub', tree);
    const published = repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
    gitOk(tree, 'commit', '-q', '--amend', '-m', 'the branch work, amended');
    const local = gitOk(tree, 'rev-parse', 'HEAD');
    const diverged = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: diverged.deps })).toBe(1);
    const text = diverged.log.join('\n');
    expect(text).toContain(`the published feat/pub (${published.slice(0, 7)}) has diverged from HEAD`);
    expect(text).toContain('unseen remote commits are never overwritten');
    expect(diverged.calls.gate).toEqual([]);
    expect(repo.sha('feat/pub')).toBe(published);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(local);
    // A remote commit this clone does not hold: another clone pushes it; the tool never overwrites it.
    const other = join(repo.base, 'other');
    gitOk(repo.base, 'clone', '-q', repo.origin, other);
    gitOk(other, 'config', 'user.name', 'Other');
    gitOk(other, 'config', 'user.email', 'other@example.invalid');
    gitOk(other, 'config', 'commit.gpgsign', 'false');
    gitOk(other, 'checkout', '-q', '-b', 'feat/pub', 'origin/feat/pub');
    const remoteOnly = repo.commit(other, 'remote only', { 'remote.txt': 'r\n' });
    gitOk(other, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
    const unknown = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: unknown.deps })).toBe(1);
    expect(unknown.log.join('\n')).toContain(`feat/pub is published at ${remoteOnly.slice(0, 7)}, which this clone does not hold`);
    expect(unknown.log.join('\n')).toContain('unseen published commits are never overwritten');
    expect(unknown.calls.gate).toEqual([]);
    expect(repo.sha('feat/pub')).toBe(remoteOnly);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(local);
  });

  it('retries a verified rebase after a red gate and a repair commit, keeping the pinned pre-rebase remote head', () => {
    const { repo, tree, published } = recordedRebase('feat/retry');
    const rebased = gitOk(tree, 'rev-parse', 'HEAD');
    expect(repo.git(tree, 'merge-base', '--is-ancestor', repo.sha('main'), rebased).status).toBe(0);
    expect(repo.sha('feat/retry')).toBe(published);
    const refsBefore = originRefsOf(repo);
    const repaired = repo.commit(tree, 'repair the gate', { 'd.txt': 'd\n' });
    const retry = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: retry.deps })).toBe(0);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(repaired);
    expect(retry.calls.gate).toHaveLength(1);
    const text = retry.log.join('\n');
    expect(text).toContain(`git push --force-with-lease=refs/heads/feat/retry:${published} origin ${repaired}:refs/heads/feat/retry`);
    expect(text).toContain('explicit lease pinned to the verified pre-rebase remote head');
    expect(text).toContain('verified local head');
    expect(text).not.toContain('fresh branch');
    expect(repo.sha('feat/retry')).toBe(published);
    expect(originRefsOf(repo)).toBe(refsBefore);
    expectHandoff(retry.log);
  });

  it('retries a verified rebase after a repair amends the rebased head, keeping the pinned pre-rebase remote head', () => {
    const { repo, tree, published } = recordedRebase('feat/amend');
    const refsBefore = originRefsOf(repo);
    writeFileSync(join(tree, 'd.txt'), 'd\n');
    gitOk(tree, 'add', 'd.txt');
    gitOk(tree, 'commit', '--amend', '-m', 'repair the gate by amend');
    const amended = gitOk(tree, 'rev-parse', 'HEAD');
    const retry = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: retry.deps })).toBe(0);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(amended);
    expect(retry.log.join('\n')).toContain(
      `git push --force-with-lease=refs/heads/feat/amend:${published} origin ${amended}:refs/heads/feat/amend`,
    );
    expect(repo.sha('feat/amend')).toBe(published);
    expect(originRefsOf(repo)).toBe(refsBefore);
  });

  it('retries a verified rebase after a manually resolved conflict, keeping the pinned pre-rebase remote head', () => {
    const repo = (held.repo = scratchRepo());
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'fix/resolve', tree);
    const published = repo.commit(tree, 'their line', { 'a.txt': 'one\nTWO\nthree\n' });
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/fix/resolve');
    repo.commit(repo.primary, 'our line', { 'a.txt': 'one\nALSO\nthree\n' });
    repo.push(repo.primary);
    const refsBefore = originRefsOf(repo);
    const first = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: first.deps })).toBe(1);
    expect(first.log.join('\n')).toContain('conflicts — aborted');
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(published);
    expect(first.calls.gate).toEqual([]);
    // Resolved manually with a rebase: both sides read, the path staged by name, then continued.
    expect(repo.git(tree, 'rebase', 'origin/main').status).not.toBe(0);
    writeFileSync(join(tree, 'a.txt'), 'one\nBOTH\nthree\n');
    gitOk(tree, 'add', 'a.txt');
    gitOk(tree, '-c', 'core.editor=true', 'rebase', '--continue');
    const resolved = gitOk(tree, 'rev-parse', 'HEAD');
    expect(resolved).not.toBe(published);
    expect(gitOk(tree, 'show', 'HEAD:a.txt')).toBe('one\nBOTH\nthree');
    const retry = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: retry.deps })).toBe(0);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(resolved);
    expect(retry.calls.gate).toHaveLength(1);
    const text = retry.log.join('\n');
    expect(text).toContain(`git push --force-with-lease=refs/heads/fix/resolve:${published} origin ${resolved}:refs/heads/fix/resolve`);
    expect(text).toContain('this rewrites the published topic after the rebase');
    expect(repo.sha('fix/resolve')).toBe(published);
    expect(originRefsOf(repo)).toBe(refsBefore);
    expectHandoff(retry.log);
  });

  it('fails closed on arbitrary divergence from a verified rebase before any retry', () => {
    const { repo, tree } = recordedRebase('feat/diverged');
    const refsBefore = originRefsOf(repo);
    const base = repo.sha('main');
    gitOk(tree, 'reset', '--hard', base);
    const divergent = repo.commit(tree, 'arbitrary work on main', { 'x.txt': 'x\n' });
    const retry = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: retry.deps })).toBe(1);
    const text = retry.log.join('\n');
    expect(text).toContain('not a descendant of the verified rebased head');
    expect(text).toContain('arbitrary divergence is never treated as a safe rebase');
    expect(retry.calls.gate).toEqual([]);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(divergent);
    expect(originRefsOf(repo)).toBe(refsBefore);
  });

  it('fails closed when a pending conflict resolution is not a rebase', () => {
    const repo = (held.repo = scratchRepo());
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'fix/notrebase', tree);
    const published = repo.commit(tree, 'their line', { 'a.txt': 'one\nTWO\nthree\n' });
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/fix/notrebase');
    repo.commit(repo.primary, 'our line', { 'a.txt': 'one\nALSO\nthree\n' });
    repo.push(repo.primary);
    const first = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: first.deps })).toBe(1);
    const refsBefore = originRefsOf(repo);
    gitOk(tree, 'commit', '--amend', '-m', 'arbitrary amended work');
    const divergent = gitOk(tree, 'rev-parse', 'HEAD');
    const retry = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: retry.deps })).toBe(1);
    const text = retry.log.join('\n');
    expect(text).toContain('cannot be shown to be a rebase of the verified head');
    expect(text).toContain('arbitrary divergence is never treated as a safe rebase');
    expect(retry.calls.gate).toEqual([]);
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(divergent);
    expect(repo.sha('fix/notrebase')).toBe(published);
    expect(originRefsOf(repo)).toBe(refsBefore);
  });

  it('fails closed when the published branch changes after a verified rebase', () => {
    const { repo, tree, published } = recordedRebase('feat/changed');
    const other = join(repo.base, 'other');
    gitOk(repo.base, 'clone', '-q', repo.origin, other);
    gitOk(other, 'config', 'user.name', 'Other');
    gitOk(other, 'config', 'user.email', 'other@example.invalid');
    gitOk(other, 'config', 'commit.gpgsign', 'false');
    gitOk(other, 'checkout', '-q', '-b', 'feat/changed', 'origin/feat/changed');
    const moved = repo.commit(other, 'remote moved after the rebase', { 'remote.txt': 'r\n' });
    gitOk(other, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/changed');
    const refsAfterMove = originRefsOf(repo);
    const unseen = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: unseen.deps })).toBe(1);
    expect(unseen.log.join('\n')).toContain(`feat/changed is published at ${moved.slice(0, 7)}, which this clone does not hold`);
    expect(unseen.log.join('\n')).toContain('unseen published commits are never overwritten');
    expect(unseen.calls.gate).toEqual([]);
    expect(originRefsOf(repo)).toBe(refsAfterMove);
    gitOk(tree, 'fetch', '-q', 'origin', 'feat/changed');
    const changed = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: changed.deps })).toBe(1);
    const text = changed.log.join('\n');
    expect(text).toContain(`origin's feat/changed moved from ${published.slice(0, 7)} to ${moved.slice(0, 7)}`);
    expect(text).toContain('unseen remote commits are never overwritten');
    expect(text).toContain('nothing pushed');
    expect(changed.calls.gate).toEqual([]);
    expect(originRefsOf(repo)).toBe(refsAfterMove);
    gitOk(repo.origin, 'update-ref', '-d', 'refs/heads/feat/changed');
    const deleted = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: deleted.deps })).toBe(1);
    const deletedText = deleted.log.join('\n');
    expect(deletedText).toContain(`origin's feat/changed is absent, while the local land provenance recorded it at ${published.slice(0, 7)}`);
    expect(deletedText).toContain('changed remote: unseen remote commits are never overwritten');
    expect(deleted.calls.gate).toEqual([]);
    expect(repo.git(repo.origin, 'show-ref', '--verify', '--quiet', 'refs/heads/feat/changed').status).toBe(1);
  });

  it('fails closed when the local land provenance belongs to another branch', () => {
    const { repo, tree, published } = recordedRebase('feat/oldname');
    const refsBefore = originRefsOf(repo);
    gitOk(tree, 'branch', '-m', 'feat/newname');
    gitOk(repo.origin, 'update-ref', 'refs/heads/feat/newname', published);
    const retry = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: retry.deps })).toBe(1);
    expect(retry.log.join('\n')).toContain('the local land provenance belongs to branch feat/oldname, not feat/newname');
    expect(retry.calls.gate).toEqual([]);
    expect(gitOk(repo.origin, 'rev-parse', 'refs/heads/feat/newname')).toBe(published);
    expect(originRefsOf(repo)).not.toBe(refsBefore); // only the new remote name was created; nothing was pushed
  });

  it('fails closed when the local land provenance belongs to another worktree', () => {
    const { repo, tree, published } = recordedRebase('feat/movedtree');
    const moved = join(repo.base, 'moved');
    gitOk(repo.primary, 'worktree', 'move', tree, moved);
    const refsBefore = originRefsOf(repo);
    const retry = testDeps();
    expect(runLand({ argv: [], cwd: moved, deps: retry.deps })).toBe(1);
    const text = retry.log.join('\n');
    expect(text).toContain(`the local land provenance belongs to worktree ${tree}, not ${moved}`);
    expect(retry.calls.gate).toEqual([]);
    expect(repo.sha('feat/movedtree')).toBe(published);
    expect(originRefsOf(repo)).toBe(refsBefore);
  });

  it('fails closed when the local land provenance belongs to another origin', () => {
    const { repo, tree, published } = recordedRebase('feat/origin');
    const second = join(repo.base, 'origin2.git');
    gitOk(repo.base, 'clone', '-q', '--bare', repo.origin, second);
    gitOk(tree, 'remote', 'set-url', 'origin', second);
    const refsBefore = gitOk(second, 'for-each-ref', '--format=%(refname) %(objectname)');
    const retry = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps: retry.deps })).toBe(1);
    const text = retry.log.join('\n');
    expect(text).toContain(`the local land provenance belongs to origin ${repo.origin}, not ${second}`);
    expect(retry.calls.gate).toEqual([]);
    expect(gitOk(second, 'rev-parse', 'refs/heads/feat/origin')).toBe(published);
    expect(gitOk(second, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(refsBefore);
  });

  it('aborts a conflicting rebase of a published topic and leaves the branch and origin untouched', () => {
    const repo = (held.repo = scratchRepo());
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'fix/pubconflict', tree);
    const published = repo.commit(tree, 'their line', { 'a.txt': 'one\nTWO\nthree\n' });
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/fix/pubconflict');
    const before = gitOk(tree, 'rev-parse', 'HEAD');
    repo.commit(repo.primary, 'our line', { 'a.txt': 'one\nALSO\nthree\n' });
    repo.push(repo.primary);
    const refsBefore = gitOk(repo.base, `--git-dir=${repo.origin}`, 'for-each-ref', '--format=%(refname) %(objectname)');
    const { deps, calls, log } = testDeps();
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    const text = log.join('\n');
    expect(text).toContain('a.txt');
    expect(text).toContain('conflicts — aborted');
    expect(text).not.toContain('git push');
    expect(gitOk(tree, 'rev-parse', 'HEAD')).toBe(before);
    expect(gitOk(tree, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('fix/pubconflict');
    expect(gitOk(tree, 'status', '--porcelain')).toBe('');
    expect(repo.sha('fix/pubconflict')).toBe(published);
    expect(gitOk(repo.base, `--git-dir=${repo.origin}`, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(refsBefore);
    expect(calls.gate).toEqual([]);
  });

  it('fails closed when the published branch moves while the gate runs and prints no handoff', () => {
    const repo = (held.repo = scratchRepo());
    const tree = join(repo.base, 'wt');
    addWorktree(repo, 'feat/pub', tree);
    const published = repo.commit(tree, 'the branch work', { 'b.txt': 'b\n' });
    gitOk(tree, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
    repo.commit(repo.primary, 'main moved', { 'c.txt': 'c\n' });
    repo.push(repo.primary);
    const other = join(repo.base, 'other');
    gitOk(repo.base, 'clone', '-q', repo.origin, other);
    gitOk(other, 'config', 'user.name', 'Other');
    gitOk(other, 'config', 'user.email', 'other@example.invalid');
    gitOk(other, 'config', 'commit.gpgsign', 'false');
    gitOk(other, 'checkout', '-q', '-b', 'feat/pub', 'origin/feat/pub');
    const { deps, log } = testDeps({
      gate: () => {
        const moved = repo.commit(other, 'remote moved during gate', { 'remote.txt': 'r\n' });
        gitOk(other, 'push', '-q', 'origin', 'HEAD:refs/heads/feat/pub');
        expect(moved).not.toBe(published);
        return { ok: true };
      },
    });
    expect(runLand({ argv: [], cwd: tree, deps })).toBe(1);
    const text = log.join('\n');
    expect(text).toContain('moved from');
    expect(text).toContain('unseen remote commits are never overwritten');
    expect(text).toContain('nothing pushed');
    expect(text).not.toContain('worktree:land: handoff');
    expect(text).not.toContain('--force-with-lease');
    expect(repo.sha('feat/pub')).not.toBe(published);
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
