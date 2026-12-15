/**
 * `pnpm proofs:run`: one build, then the proof suites several at a time. What is held here is the part that decides —
 * the arguments, the command a proof is run by, the pool and the summary; the launches themselves are the proofs' own.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MANUAL_ONLY, PROOFS, SMOKE } from '../proof-registry/registry.mjs';
import { boundedLog, commandFor, defaultJobs, failureSignature, gatePlan, hostSplit, hostSuite, isGreen, orderByDuration, parseArgs, runPool, splitSelector, summary, systemicReds } from './run.mjs';

const root = join(import.meta.dirname, '..', '..');
const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;

describe('proofs:run — arguments', () => {
  it('reads the proofs, the plan, the jobs and the build switch, and keeps what it does not know', () => {
    expect(parseArgs(['mission-proof', 'todo-proof', '--jobs=4', '--no-build'])).toEqual({ ids: ['mission-proof', 'todo-proof'], plan: false, base: null, jobs: 4, build: false, smoke: false, full: false, reviewed: false, help: false, unknown: [] });
    expect(parseArgs(['--plan', '--base=origin/main'])).toMatchObject({ ids: [], plan: true, base: 'origin/main', jobs: null, build: true });
    expect(parseArgs(['--smoke', '--reviewed'])).toMatchObject({ smoke: true, reviewed: true });
    expect(parseArgs(['--jobs=0', '--fast']).unknown).toEqual(['--jobs=0', '--fast']);
  });

  it('keeps manual endpoints and foreign platforms out of a full host run', () => {
    expect(hostSuite('linux')).toContain('linux-acceptance-proof');
    expect(hostSuite('win32')).not.toContain('linux-acceptance-proof');
    for (const host of ['linux', 'win32', 'darwin']) {
      expect(hostSuite(host)).toContain('git-proof');
      expect(hostSuite(host).filter((id) => MANUAL_ONLY.includes(id))).toEqual([]);
    }
  });

  it('splits a scenario selector off an id, and passes it only to a proof whose registry flags read --only', () => {
    expect(splitSelector('git-proof:flow,painted')).toEqual({ id: 'git-proof', only: 'flow,painted' });
    expect(splitSelector('git-proof')).toEqual({ id: 'git-proof', only: null });
    expect(commandFor('git-proof', scripts, PROOFS, 'flow')).toEqual({ file: 'apps/desktop/scripts/git-proof.mjs', args: ['--skip-build', '--only=flow'] });
    expect(() => commandFor('mission-proof', scripts, PROOFS, 'x')).toThrow(/no scenarios to select/);
  });

  it('runs a third of the cores at once, and never none', () => {
    expect([1, 2, 4, 8, 24].map(defaultJobs)).toEqual([1, 1, 1, 2, 8]);
  });
});

describe('proofs:run — what may run, and what the plan owes first', () => {
  it('refuses nothing the registry calls automatic, and the smoke names a scenario the proof reads', () => {
    expect(MANUAL_ONLY).toEqual(['slice-proof', 'live-run']);
    expect(SMOKE).toEqual([{ id: 'git-proof', only: ['painted', 'isolated'] }]);
    for (const s of SMOKE) expect(() => commandFor(s.id, scripts, PROOFS, s.only.join(','))).not.toThrow();
  });

  it('splits the ids this host runs from the ones another host owes, by the registry platforms', () => {
    expect(hostSplit(['mission-proof', 'linux-acceptance-proof', 'portable-proof'], 'win32')).toEqual({
      hosted: ['mission-proof'],
      owed: [{ id: 'linux-acceptance-proof', platforms: ['linux'] }, { id: 'portable-proof', platforms: ['linux', 'darwin'] }],
    });
    expect(hostSplit(['portable-proof'], 'darwin').hosted).toEqual(['portable-proof']);
  });

  it('stops a plan that needs review, naming each path, until it is reviewed', () => {
    const plan = { proofs: ['git-proof'], manual: ['live-run'], review: [{ path: 'packages/contracts/src/index.ts', reason: 'shared seam' }], unknown: ['x/mystery.ts'] };
    expect(gatePlan(plan, false).problems).toEqual(['packages/contracts/src/index.ts: shared seam', 'x/mystery.ts: unmapped path']);
    expect(gatePlan(plan, true)).toEqual({ ids: ['git-proof'], problems: [], manual: ['live-run'] });
  });
});

describe('proofs:run — ordering, systemic reds and bounded logs', () => {
  it('starts the longest known proof first and an unknown one before all, keeping the given order on a tie', () => {
    expect(orderByDuration(['a', 'b', 'c', 'd'], { a: 10, b: 90, c: 10 })).toEqual(['d', 'b', 'a', 'c']);
  });

  it('reads one cause from two logs that differ in numbers and paths, and calls two alike reds, or all red, systemic', () => {
    const one = failureSignature('start\nError: Electron executable is absent: C:\\a\\b\\electron.exe\n');
    const two = failureSignature('Error: Electron executable is absent: D:\\x\\electron.exe\n');
    expect(one).toBe(two);
    expect(systemicReds(5, [{ id: 'a', signature: one }, { id: 'b', signature: two }])).toBe(true);
    expect(systemicReds(5, [{ id: 'a', signature: 'x' }, { id: 'b', signature: 'y' }])).toBe(false);
    expect(systemicReds(2, [{ id: 'a', signature: 'x' }, { id: 'b', signature: 'y' }])).toBe(true);
    expect(systemicReds(3, [{ id: 'a', signature: 'x' }])).toBe(false);
    expect(systemicReds(3, [{ id: 'a', signature: '' }, { id: 'b', signature: '' }])).toBe(false);
  });

  it('keeps the head and the tail of a long log, says what it left out, and keeps a short one whole', () => {
    const dir = mkdtempSync(join(tmpdir(), 'proof-run-'));
    try {
      const long = boundedLog(join(dir, 'long.log'), 10, 10);
      for (let i = 0; i < 10; i += 1) long.write(`line-${i}\n`);
      const text = long.end();
      expect(text.startsWith('line-0\nlin')).toBe(true);
      expect(text).toMatch(/bytes omitted/);
      expect(text.endsWith('-8\nline-9\n')).toBe(true);
      expect(readFileSync(join(dir, 'long.log'), 'utf8')).toBe(text);
      const short = boundedLog(join(dir, 'short.log'));
      short.write('only\n');
      expect(short.end()).toBe('only\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('proofs:run — the command a proof is run by', () => {
  it('is its pnpm script, told to skip the build where the registry says the script reads that flag', () => {
    expect(commandFor('mission-proof', scripts)).toEqual({ file: 'apps/desktop/scripts/mission-proof.mjs', args: ['--skip-build'] });
    expect(commandFor('todo-proof', scripts)).toEqual({ file: 'apps/desktop/scripts/todo-proof.mjs', args: [] });
  });

  it('exists for every proof the registry holds, so none can be planned and not run', () => {
    for (const proof of PROOFS) expect(() => commandFor(proof.id, scripts), proof.id).not.toThrow();
  });

  it('refuses an id the registry does not know, and one whose script is not a node script', () => {
    expect(() => commandFor('no-such-proof', scripts)).toThrow(/not a proof the registry knows/);
    expect(() => commandFor('mission-proof', { 'mission-proof': 'pnpm something' })).toThrow(/is not `node <script>.mjs`/);
  });
});

describe('proofs:run — the pool', () => {
  it('keeps at most the given number running, runs every proof, and answers in the order asked', async () => {
    let running = 0;
    let most = 0;
    const release: (() => void)[] = [];
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const done = runPool({
      ids,
      jobs: 2,
      start: (id) => new Promise((settle) => {
        running += 1;
        most = Math.max(most, running);
        release.push(() => { running -= 1; settle({ status: id === 'c' ? 1 : 0 }); });
      }),
    });
    // Two start at once; each release lets the next one in.
    for (let turn = 0; turn < ids.length; turn += 1) {
      await new Promise((r) => setImmediate(r));
      expect(running).toBeLessThanOrEqual(2);
      release.shift()!();
    }
    const results = await done;
    expect(most).toBe(2);
    expect(results.map((r) => [r.id, r.status])).toEqual([['a', 0], ['b', 0], ['c', 1], ['d', 0], ['e', 0]]);
  });

  it('a red stops nothing, and a proof that could not be started is a red of that proof', async () => {
    const started: string[] = [];
    const results = await runPool({
      ids: ['a', 'b', 'c'],
      jobs: 1,
      start: async (id) => { started.push(id); if (id === 'a') throw new Error('spawn failed'); return { status: id === 'b' ? 3 : 0, signal: null }; },
    });
    expect(started).toEqual(['a', 'b', 'c']);
    expect(results.map((r) => r.status)).toEqual([null, 3, 0]);
  });
});

describe('proofs:run — the summary', () => {
  it('names every proof with its time, and the reds again on a line of their own', () => {
    const text = summary([
      { id: 'a-proof', status: 0, signal: null, durationMs: 61_000 },
      { id: 'b-proof', status: 1, signal: null, durationMs: 30_000 },
      { id: 'c-proof', status: null, signal: 'SIGTERM', durationMs: 5_000 },
    ], 62_000);
    expect(text).toContain('green  a-proof  61s');
    expect(text).toContain('RED    b-proof  30s  (exit 1)');
    expect(text).toContain('RED    c-proof  5s  (SIGTERM)');
    expect(text).toContain('1 green, 2 red in 62s (96s one after another)');
    expect(text).toContain('proofs:run: red: b-proof, c-proof');
  });

  it('a proof red beside the others and green alone is green, and is named as one that needed the second reading', () => {
    const results = [
      { id: 'a-proof', status: 0, signal: null, durationMs: 10_000 },
      { id: 'b-proof', status: 1, signal: null, durationMs: 40_000, alone: { status: 0, signal: null, durationMs: 160_000 } },
      { id: 'c-proof', status: 1, signal: null, durationMs: 16_000, alone: { status: 1, signal: null, durationMs: 16_000 } },
    ];
    expect(results.map(isGreen)).toEqual([true, true, false]);
    const text = summary(results, 200_000);
    expect(text).toContain('green  b-proof  40s  (exit 1) beside the others; alone 160s');
    expect(text).toContain('RED    c-proof  16s  (exit 1) beside the others; alone 16s  (exit 1)');
    expect(text).toContain('2 green, 1 red in 200s');
    expect(text).toContain('proofs:run: green only alone: b-proof');
    expect(text).toContain('proofs:run: red: c-proof');
  });

  it('says nothing of reds when there are none', () => {
    expect(summary([{ id: 'a-proof', status: 0, signal: null, durationMs: 1_000 }], 1_000)).not.toContain('red:');
  });
});
